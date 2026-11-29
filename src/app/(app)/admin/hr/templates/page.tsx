import type { Metadata } from "next";

import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { TemplateEditor } from "@/modules/hr/components/small-forms";
import { DEFAULT_TEMPLATES } from "@/modules/hr/documents";
import { mergeFieldsIn } from "@/modules/hr/merge";

export const metadata: Metadata = { title: "Document templates" };

export default async function TemplatesPage() {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/templates" });
  const overrides = await db.documentTemplate.findMany();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Document templates</h1>
        <p className="text-sm text-muted-foreground">
          Wording for the Certificate of Employment, notices and memos. Generate them from an
          employee&apos;s profile; the PDF is saved to their 201 file.
        </p>
      </div>
      {Object.entries(DEFAULT_TEMPLATES).map(([key, t]) => {
        const body = overrides.find((o) => o.key === key)?.body ?? t.body;
        return (
          <Card key={key}>
            <CardContent className="py-5">
              <TemplateEditor
                // Remount when the saved text changes (e.g. after "Reset to default")
                key={body}
                templateKey={key}
                name={t.name}
                body={body}
                fields={mergeFieldsIn(t.body)}
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
