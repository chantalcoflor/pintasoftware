"use server";

import { z } from "zod";

import { company } from "@/config/company";
import { requirePermission } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatPHP } from "@/lib/money";
import { rateLimit } from "@/lib/rate-limit";
import { fillCanned } from "@/modules/inbox/canned";

import { askClaude } from "./claude";
import { intentsFor, matchIntent } from "./intents";

export interface AssistantAnswer {
  ok: boolean;
  error?: string;
  answer?: string;
  /** "pinta" = answered from Pinta's data here; "claude" = worded by Claude from data that may leave Pinta */
  source?: "pinta" | "claude";
}

/** Words that mean HR, payroll or 201 data: those questions are never sent outside Pinta. */
const PRIVATE = /\b(salar(y|ies)|payslips?|pay ?rates?|wages?|201|sss|phil ?health|pag-?ibig|tin\b|bank|government id|loans?|cash advance|13th month|deductions?|tax(es)?|disciplin|memo|evaluation|medical)\b/i;

async function settings() {
  const rows = await db.setting.findMany({ where: { key: { in: ["assistant.enabled", "assistant.useClaude"] } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value === true;
  return { enabled: get("assistant.enabled"), useClaude: get("assistant.useClaude") };
}

async function log(userId: string, prompt: string, response: string) {
  await db.assistantPrompt.create({ data: { userId, prompt: prompt.slice(0, 4000), response: response.slice(0, 8000) } });
}

/** Catalog facts (public product data from the website) for questions and reply drafts. */
async function productFacts(text: string) {
  const products = await db.product.findMany({ where: { isActive: true }, include: { variants: { select: { sku: true, name: true, priceCentavos: true, unit: true } } }, take: 200 });
  const t = text.toLowerCase();
  const hits = products.filter((p) => (p.code && t.includes(p.code.toLowerCase())) || t.includes(p.name.toLowerCase()));
  return hits.slice(0, 5).map((p) => {
    const colors = Array.isArray(p.colors) ? (p.colors as Array<{ name?: string }>).map((c) => c.name).filter(Boolean).join(", ") : "";
    return `${p.name}${p.code ? ` (${p.code})` : ""}: ${p.category ?? "paint"}; sold per ${p.unit}${p.coverageSqmPerUnit ? `; covers about ${p.coverageSqmPerUnit} m² per ${p.unit} per coat` : ""}${colors ? `; colors: ${colors}` : ""}; ${p.isAvailable ? "available" : "currently unavailable"}${p.variants.length ? `; prices: ${p.variants.map((v) => `${v.name} ${v.priceCentavos === null ? "price on request" : formatPHP(v.priceCentavos)}`).join(", ")}` : ""}${p.code ? `. Technical data sheet: ${company.contact.website.replace(/\/+$/, "")}/docs/tds/${p.code}.pdf` : ""}`;
  });
}

function capabilities(user: SessionUser) {
  return intentsFor(user).map((i) => `• ${i.example}`).join("\n");
}

/** Answers only from Pinta data this user may see. Every prompt is logged. */
export async function askAction(question: string): Promise<AssistantAnswer> {
  const { user } = await requirePermission("assistant.use");
  const s = await settings();
  if (!s.enabled) return { ok: false, error: "The assistant is turned off. IT can turn it on in Settings." };
  const q = z.string().trim().min(2, "Ask a question.").max(1000).safeParse(question);
  if (!q.success) return { ok: false, error: q.error.issues[0]?.message };
  if (!(await rateLimit(`assistant:${user.id}`, 30, 10 * 60_000))) return { ok: false, error: "Too many questions; wait a few minutes." };

  const intent = matchIntent(user, q.data);
  if (intent) {
    const answer = await intent.answer(user);
    await log(user.id, q.data, answer);
    return { ok: true, answer, source: "pinta" };
  }

  // Not a question Pinta answers directly. Claude may word an answer, but only from data that can leave Pinta.
  if (s.useClaude && !PRIVATE.test(q.data)) {
    const facts: string[] = [];
    for (const i of intentsFor(user).filter((x) => !x.localOnly)) facts.push(`## ${i.example}\n${await i.answer(user)}`);
    if (user.permissions.has("crm.view") || user.permissions.has("inbox.view")) facts.push(...(await productFacts(q.data)).map((p) => `## Product\n${p}`));
    const reply = await askClaude(
      `You are the Pinta assistant inside ${company.legalName}'s internal system (${company.brandName}: protective coatings and painting services in the Philippines). Answer ONLY from the facts below; they are everything this staff member may see. If the facts don't contain the answer, say so in one sentence and suggest where in Pinta to look. Be brief and use plain, simple English. Never invent numbers, prices or names.`,
      `Facts from Pinta (as of now):\n\n${facts.join("\n\n") || "(none)"}\n\nQuestion: ${q.data}`,
    );
    if (reply) {
      await log(user.id, q.data, `[claude] ${reply}`);
      return { ok: true, answer: reply, source: "claude" };
    }
  }
  const answer = `I can answer questions like:\n${capabilities(user) || "• (none for your role yet)"}${PRIVATE.test(q.data) ? "\n\nPay, payroll and 201 questions are answered only from these built-in questions; ask HR for anything else." : ""}`;
  await log(user.id, q.data, answer);
  return { ok: true, answer, source: "pinta" };
}

/** A draft reply for an inbox conversation. The agent must read and edit it before sending. */
export async function suggestReplyAction(conversationId: string): Promise<AssistantAnswer> {
  const { user } = await requirePermission("inbox.reply");
  const s = await settings();
  if (!s.enabled) return { ok: false, error: "The assistant is turned off. IT can turn it on in Settings." };
  if (!(await rateLimit(`assistant:${user.id}`, 30, 10 * 60_000))) return { ok: false, error: "Too many requests; wait a few minutes." };
  const conv = await db.conversation.findUnique({
    where: { id: z.string().min(5).parse(conversationId) },
    include: { customer: { select: { name: true } }, lead: { select: { reference: true } }, messages: { where: { isInternalNote: false }, orderBy: { sentAt: "desc" }, take: 12, select: { direction: true, body: true } } },
  });
  if (!conv) return { ok: false, error: "Conversation not found." };
  const thread = [...conv.messages].reverse();
  const lastIn = [...thread].reverse().find((m) => m.direction === "IN")?.body ?? "";
  const name = conv.customer?.name ?? "";
  const firstName = name.split(/\s+/)[0] ?? "";
  const facts = await productFacts(thread.map((m) => m.body ?? "").join("\n"));

  let draft: string | null = null;
  let source: "pinta" | "claude" = "pinta";
  if (s.useClaude) {
    draft = await askClaude(
      `You draft replies for ${company.brandName} (${company.legalName}), a protective-coatings manufacturer and applicator in the Philippines. Write the next reply to the customer on ${conv.channel.toLowerCase()}: warm, short, plain English (the customer may also write in Filipino; answer in the language they use). Use ONLY the product facts given; never invent prices, stock or dates; if something is unknown, say a teammate will confirm. Offer a free site inspection when the customer describes a project. Office: ${company.contact.mobiles[0]}, ${company.contact.email}. Output only the message text.`,
      `Product facts:\n${facts.join("\n") || "(none mentioned)"}\n\nConversation so far (oldest first):\n${thread.map((m) => `${m.direction === "IN" ? "Customer" : "Us"}: ${m.body ?? "[attachment]"}`).join("\n")}`,
    );
    if (draft) source = "claude";
  }
  if (!draft) {
    // Pinta-only draft: the best-matching canned reply, else a polite holding reply with any product facts
    const canned = await db.cannedReply.findMany({ where: { OR: [{ channel: null }, { channel: conv.channel }] } });
    const words = new Set(lastIn.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
    const best = canned.map((c) => ({ c, score: c.title.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length + c.body.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length * 0.2 })).sort((a, b) => b.score - a.score)[0];
    draft =
      best && best.score >= 1
        ? fillCanned(best.c.body, { name, firstName, reference: conv.lead?.reference ?? "" })
        : `Hi ${firstName || "there"}, thank you for messaging ${company.brandName}!${facts.length ? `\n\n${facts.join("\n")}` : ""}\n\nA teammate will get back to you shortly with the details. If you have a project, we can also schedule a free site inspection.`;
  }
  await log(user.id, `[inbox draft] conversation ${conv.id}`, `[${source}] ${draft}`);
  return { ok: true, answer: draft, source };
}
