/**
 * Demo dataset for training sessions (Stage 14). FICTIONAL data only, and only into a database
 * whose name contains "demo" (e.g. pinta_demo); it refuses anything else.
 *
 *   1. Create an empty database, e.g. pinta_demo, and point DATABASE_URL at it
 *   2. npm run db:deploy          (creates the tables)
 *   3. npm run db:seed-demo       (this script)
 *
 * Makes: 60 fictional employees with dev logins linked to them, 3 months of clock-ins and
 * timesheets, 6 computed, approved and paid payroll runs (through Pinta's own payroll engine),
 * 200 leads with customers across every source and stage, and inbox conversations.
 */
import { execSync } from "node:child_process";

import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/demo/i.test(new URL(url).pathname)) throw new Error("Refusing: DATABASE_URL must point at a database whose name contains 'demo'. Demo data never goes into a real Pinta database.");

  console.info("1/4 Reference data and 60 fictional employees…");
  execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env: { ...process.env, PINTA_DEMO: "1" } });

  // App services (payroll engine, timesheets) are loaded after the seed so they see the data
  const { db } = await import("../src/lib/db");
  const { addDays, getCutoff, toManilaYmd, manilaDateTime } = await import("../src/lib/dates");
  const { generateTimesheets } = await import("../src/modules/timekeeping/service");
  const payroll = await import("../src/modules/payroll/service");
  const { rng } = await import("../prisma/seed/demo");
  const rand = rng(7);

  const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@pinta.cppmi.local" } });
  const emps = await db.employee.findMany({ where: { employeeNo: { startsWith: "DEMO-" } }, select: { id: true, dateHired: true } });

  // 2. Three months of punches, Monday to Saturday, with some lateness, overtime and absences
  const today = toManilaYmd();
  const start = addDays(today, -91);
  console.info(`2/4 Attendance ${start} to ${addDays(today, -1)}…`);
  if ((await db.attendanceLog.count({ where: { employee: { employeeNo: { startsWith: "DEMO-" } } } })) === 0) {
    for (let day = start; day < today; day = addDays(day, 1)) {
      if (new Date(`${day}T00:00:00Z`).getUTCDay() === 0) continue;
      const rows = [];
      for (const e of emps) {
        if (e.dateHired.toISOString().slice(0, 10) > day || rand() < 0.04) continue; // ~4% absent
        const late = rand() < 0.12 ? Math.floor(rand() * 25) + 1 : 0;
        const ot = rand() < 0.15 ? 60 + Math.floor(rand() * 3) * 30 : 0;
        const inAt = new Date(manilaDateTime(day, "07:00").getTime() + (late - 5) * 60_000);
        const outAt = new Date(manilaDateTime(day, "16:00").getTime() + (ot + Math.floor(rand() * 10)) * 60_000);
        rows.push({ employeeId: e.id, timestamp: inAt, type: "IN" as const, source: "KIOSK" as const }, { employeeId: e.id, timestamp: outAt, type: "OUT" as const, source: "KIOSK" as const });
      }
      await db.attendanceLog.createMany({ data: rows });
      await generateTimesheets(day);
    }
  }

  // 3. Six cut-offs, computed by the engine, approved and paid
  console.info("3/4 Payroll: six cut-offs…");
  const codes: string[] = [];
  for (let d = addDays(today, -95); codes.length < 6 && d < today; d = addDays(d, 1)) {
    const c = getCutoff(d);
    if (!codes.includes(c.code) && c.end < today) codes.push(c.code);
  }
  for (const code of codes) {
    const existing = await db.payrollRun.findFirst({ where: { period: { code }, isCurrent: true } });
    if (existing) continue;
    const run = await payroll.createRun(code, "COMPLIANT", admin.id);
    await payroll.computeRun(run.id, admin.id);
    await payroll.approveRun(run.id, admin.id);
    await payroll.markPaid(run.id, admin.id);
    console.info(`   ${code} paid`);
  }

  // 4. 200 leads across sources and stages, each with a customer
  console.info("4/4 200 leads…");
  if ((await db.lead.count({ where: { reference: { startsWith: "LD-DEMO-" } } })) === 0) {
    const SOURCES = ["WEBSITE", "WHATSAPP", "MESSENGER", "VIBER", "EMAIL", "PHONE", "WALK_IN", "AGENT"] as const;
    const STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"] as const;
    const TYPES = ["SITE_INSPECTION", "QUOTATION", "CONTACT", "GENERAL"] as const;
    const PLACES = ["Imus, Cavite", "Dasmariñas, Cavite", "Calamba, Laguna", "Sta. Rosa, Laguna", "Antipolo, Rizal", "Quezon City", "Pasig City", "Batangas City"];
    for (let i = 1; i <= 200; i++) {
      const status = STATUSES[Math.floor(rand() * STATUSES.length)]!;
      const name = `Demo Customer ${String(i).padStart(3, "0")}`;
      const customer = await db.customer.create({ data: { name, emails: [`demo${i}@example.com`], phones: [`+63917${String(2000000 + i * 37).slice(-7)}`], tags: ["demo"], address: PLACES[i % PLACES.length] } });
      await db.lead.create({
        data: {
          reference: `LD-DEMO-${String(i).padStart(4, "0")}`,
          type: TYPES[i % TYPES.length]!,
          source: SOURCES[Math.floor(rand() * SOURCES.length)]!,
          status,
          customerId: customer.id,
          name,
          email: `demo${i}@example.com`,
          message: "Demo inquiry: roof and wall waterproofing.",
          approxAreaSqm: 50 + Math.floor(rand() * 400),
          valueCentavos: 2_000_000 + Math.floor(rand() * 30_000_000),
          lostReason: status === "LOST" ? ["Price", "Chose another supplier", "Project postponed"][i % 3] : null,
          createdAt: new Date(Date.now() - Math.floor(rand() * 90) * 86_400_000),
        },
      });
    }
  }
  // 5. Inbox: a conversation for every fifth lead, some answered, some waiting
  if ((await db.conversation.count({ where: { externalThreadId: { startsWith: "demo-" } } })) === 0) {
    const CH: Record<string, "WHATSAPP" | "MESSENGER" | "VIBER" | "EMAIL" | "WEBSITE_FORM"> = { WHATSAPP: "WHATSAPP", MESSENGER: "MESSENGER", VIBER: "VIBER", EMAIL: "EMAIL" };
    const leads = await db.lead.findMany({ where: { reference: { startsWith: "LD-DEMO-" }, status: { in: ["NEW", "CONTACTED", "QUALIFIED"] } }, take: 40 });
    const asks = ["Magkano po ang roof paint para sa 120 sqm?", "Do you waterproof concrete roof decks? Leaks near the drain.", "Can someone inspect our warehouse roof this week?", "Ano po ang kulay available ng elastomeric paint?", "Need a quotation for a 2-storey house exterior."];
    for (const [i, l] of leads.entries()) {
      if (i % 5 !== 0 && i > 8) continue;
      const channel = CH[l.source] ?? "WEBSITE_FORM";
      const at = new Date(Date.now() - (i + 1) * 3_600_000);
      await db.conversation.create({
        data: {
          channel,
          externalThreadId: `demo-${l.reference}`,
          customerId: l.customerId,
          leadId: l.id,
          subject: `${l.reference} · inquiry`,
          status: "OPEN",
          lastInboundAt: at,
          lastMessageAt: at,
          firstResponseDueAt: new Date(at.getTime() + 2 * 3_600_000),
          unreadCount: 1,
          messages: { create: [{ direction: "IN", channel, body: asks[i % asks.length]!, sentAt: at }] },
        },
      });
    }
  }
  await db.$disconnect();
  console.info("Demo data ready. Sign in with the development logins (README); everything here is fictional.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
