import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

import { company } from "@/config/company";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatManila, toManilaYmd } from "@/lib/dates";
import { saveGenerated } from "@/lib/uploads";

import { renderMergeFields } from "./merge";

/** Built-in templates. HR can override the body in DocumentTemplate (same key). */
export const DEFAULT_TEMPLATES: Record<
  string,
  { name: string; title: string; docType: "MEMO" | "EVALUATION" | "OTHER"; body: string }
> = {
  COE: {
    name: "Certificate of Employment",
    title: "CERTIFICATE OF EMPLOYMENT",
    docType: "OTHER",
    body: `This is to certify that {{employee.fullName}} has been employed with {{company.legalName}} as {{position}} in the {{department}} department since {{dateHired}}{{separationClause}}.

This certification is issued upon the request of {{employee.salutationName}} for {{purpose}}.

Issued this {{todayLong}} at {{company.city}}, {{company.province}}, Philippines.`,
  },
  NOTICE_OF_REGULARIZATION: {
    name: "Notice of Regularization",
    title: "NOTICE OF REGULARIZATION",
    docType: "EVALUATION",
    body: `Dear {{employee.salutationName}},

We are pleased to inform you that you have satisfactorily completed your probationary employment as {{position}}. Effective {{effectiveDateLong}}, you are a regular employee of {{company.legalName}}.

Your rights and benefits as a regular employee take effect on the same date. All other terms of your employment remain the same.

Congratulations, and thank you for your hard work.`,
  },
  NOTICE_OF_NON_REGULARIZATION: {
    name: "Notice of Non-Regularization",
    title: "NOTICE OF NON-REGULARIZATION",
    docType: "EVALUATION",
    body: `Dear {{employee.salutationName}},

This is to inform you that, based on the evaluation of your performance against the standards made known to you at the time of your engagement, you did not meet the requirements for regularization as {{position}}.

Reasons: {{reason}}

Accordingly, your probationary employment will end on {{probationEndLong}}. Please coordinate with HR for your clearance and final pay.

This notice is served on {{noticeDateLong}}.`,
  },
  MEMO: {
    name: "Memo",
    title: "MEMORANDUM",
    docType: "MEMO",
    body: `TO: {{employee.fullName}} ({{employee.employeeNo}})
FROM: Human Resources
DATE: {{todayLong}}
SUBJECT: {{subject}}

{{message}}`,
  },
};

// A Buffer, not a path: react-pdf reads "C:\…" paths as URLs on Windows and fails to fetch them.
const LOGO = { data: readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "public", "brand", "logo-horizontal.png")), format: "png" as const };

const s = StyleSheet.create({
  page: {
    paddingTop: 42,
    paddingBottom: 56,
    paddingHorizontal: 56,
    fontSize: 11,
    fontFamily: "Helvetica",
    color: "#0b2131",
    lineHeight: 1.55,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    borderBottomWidth: 1.2,
    borderBottomColor: "#fd6600",
    paddingBottom: 10,
    marginBottom: 28,
  },
  logo: { height: 34 },
  headerText: { fontSize: 8, color: "#5b6b78", textAlign: "right", lineHeight: 1.4 },
  title: {
    fontSize: 14,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
    letterSpacing: 1,
    marginBottom: 22,
  },
  para: { marginBottom: 10, textAlign: "justify" },
  sign: { marginTop: 48, width: 220 },
  signLine: {
    borderTopWidth: 0.8,
    borderTopColor: "#0b2131",
    paddingTop: 4,
    fontFamily: "Helvetica-Bold",
  },
  small: { fontSize: 9, color: "#5b6b78" },
  footer: {
    position: "absolute",
    bottom: 26,
    left: 56,
    right: 56,
    fontSize: 7.5,
    color: "#94acbc",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  ack: { marginTop: 36, fontSize: 9.5 },
});

function Letter({
  title,
  body,
  signatory,
  refNo,
  ack,
}: {
  title: string;
  body: string;
  signatory: string;
  refNo: string;
  ack: boolean;
}) {
  return (
    <Document title={title} author="Pinta" creator="Pinta" producer="Pinta">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
          <Image src={LOGO} style={s.logo} />
          <Text style={s.headerText}>
            {company.legalName}
            {"\n"}
            {company.address.full}
            {"\n"}
            {company.contact.landlines.join(" · ")} · {company.contact.email}
          </Text>
        </View>
        <Text style={s.title}>{title}</Text>
        {body.split(/\n{2,}/).map((p, i) => (
          <Text key={i} style={s.para}>
            {p}
          </Text>
        ))}
        <View style={s.sign}>
          <Text style={s.signLine}>{signatory}</Text>
          <Text style={s.small}>Human Resources, {company.shortName}</Text>
        </View>
        {ack ? (
          <View style={s.ack}>
            <Text>Received by: ______________________________ Date: ______________</Text>
          </View>
        ) : null}
        <View style={s.footer} fixed>
          <Text>Generated by Pinta · {refNo}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/** Render a template for an employee, store the PDF in the 201 file, and return the upload id. */
export async function generateHrDocument(input: {
  templateKey: string;
  employeeId: string;
  actorId: string;
  extra?: Record<string, string>;
}): Promise<string> {
  const def = DEFAULT_TEMPLATES[input.templateKey];
  if (!def) throw new Error(`Unknown template ${input.templateKey}`);
  const [override, emp, actor] = await Promise.all([
    db.documentTemplate.findUnique({ where: { key: input.templateKey } }),
    db.employee.findUniqueOrThrow({
      where: { id: input.employeeId },
      include: { position: true, department: true },
    }),
    db.user.findUnique({ where: { id: input.actorId }, select: { name: true } }),
  ]);
  const today = toManilaYmd();
  const long = (ymd?: string | null) => (ymd ? formatManila(ymd, "MMMM d, yyyy") : "");
  const extra = input.extra ?? {};
  const fullName = [
    emp.firstName,
    emp.middleName ? `${emp.middleName.charAt(0)}.` : null,
    emp.lastName,
    emp.suffix,
  ]
    .filter(Boolean)
    .join(" ");
  const sepYmd = emp.separationDate?.toISOString().slice(0, 10);
  const values: Record<string, string> = {
    "employee.fullName": fullName.toUpperCase(),
    "employee.salutationName":
      `${emp.sex === "FEMALE" ? "Ms." : emp.sex === "MALE" ? "Mr." : ""} ${emp.lastName}`.trim(),
    "employee.employeeNo": emp.employeeNo,
    position: emp.position?.title ?? "employee",
    department: emp.department.name,
    dateHired: long(emp.dateHired.toISOString().slice(0, 10)),
    separationClause: sepYmd ? ` until ${long(sepYmd)}` : " up to the present",
    todayLong: long(today),
    "company.legalName": company.legalName,
    "company.city": company.address.city,
    "company.province": company.address.province,
    purpose: extra.purpose || "whatever legal purpose it may serve",
    effectiveDateLong: long(extra.effectiveDate),
    probationEndLong: long(extra.probationEnd),
    noticeDateLong: long(extra.noticeDate),
    reason: extra.reason ?? "",
    subject: extra.subject ?? "",
    message: extra.message ?? "",
  };
  const body = renderMergeFields(override?.body ?? def.body, values);
  const refNo = `${input.templateKey}-${emp.employeeNo}-${today.replace(/-/g, "")}`;
  const pdf = await renderToBuffer(
    <Letter
      title={def.title}
      body={body}
      signatory={actor?.name ?? "HR Officer"}
      refNo={refNo}
      ack={input.templateKey !== "COE"}
    />,
  );
  const fileName = `${def.name} - ${emp.lastName} ${emp.firstName} - ${today}.pdf`;
  const upload = await saveGenerated(Buffer.from(pdf), {
    name: fileName,
    mime: "application/pdf",
    ownerId: input.actorId,
    folder: `201/${emp.id}`,
  });
  await db.employeeDocument.create({
    data: { employeeId: emp.id, type: def.docType, title: def.name, uploadId: upload.id },
  });
  await audit({
    actorId: input.actorId,
    action: "CREATE",
    entity: "EmployeeDocument",
    entityId: upload.id,
    after: { template: input.templateKey },
  });
  return upload.id;
}
