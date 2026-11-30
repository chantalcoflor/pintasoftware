import "server-only";

import nodemailer from "nodemailer";

import { company } from "@/config/company";
import { env, isEmailConfigured, isMessengerConfigured, isViberConfigured, isWhatsAppConfigured } from "@/lib/env";

/**
 * Outbound adapters per channel. Each returns the provider's message id. A channel whose
 * environment variables are blank throws ChannelNotConfigured (the UI hides those channels).
 */

export class ChannelNotConfigured extends Error {
  constructor(channel: string) {
    super(`${channel} isn't connected yet. Ask IT to add its credentials.`);
  }
}

export class ChannelSendError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

const GRAPH = "https://graph.facebook.com/v21.0";

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const err = (json?.error as { message?: string } | undefined)?.message ?? `HTTP ${res.status}`;
    throw new ChannelSendError(err, res.status >= 400 && res.status < 500 && res.status !== 429);
  }
  return json ?? {};
}

export interface OutboundMessage {
  to: string; // phone (WhatsApp), PSID (Messenger), user id (Viber), email address
  text?: string;
  template?: { name: string; language: string; params?: string[] };
  /** Email only */
  subject?: string;
  inReplyTo?: string | null;
  references?: string[];
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
}

export async function sendWhatsApp(m: OutboundMessage): Promise<string> {
  if (!isWhatsAppConfigured()) throw new ChannelNotConfigured("WhatsApp");
  const e = env();
  const body = m.template
    ? {
        messaging_product: "whatsapp",
        to: m.to.replace(/^\+/, ""),
        type: "template",
        template: {
          name: m.template.name,
          language: { code: m.template.language },
          components: m.template.params?.length ? [{ type: "body", parameters: m.template.params.map((text) => ({ type: "text", text })) }] : undefined,
        },
      }
    : { messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "text", text: { body: m.text ?? "", preview_url: true } };
  const r = await postJson(`${GRAPH}/${e.WHATSAPP_PHONE_NUMBER_ID}/messages`, body, { Authorization: `Bearer ${e.WHATSAPP_TOKEN}` });
  return ((r.messages as Array<{ id: string }> | undefined)?.[0]?.id ?? "") as string;
}

export async function sendMessenger(m: OutboundMessage, opts: { humanAgent?: boolean } = {}): Promise<string> {
  if (!isMessengerConfigured()) throw new ChannelNotConfigured("Messenger");
  const e = env();
  const body = {
    recipient: { id: m.to },
    message: { text: m.text ?? "" },
    // Outside the 24-hour window, Meta allows the HUMAN_AGENT tag for a live person's reply within 7 days
    ...(opts.humanAgent ? { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" } : { messaging_type: "RESPONSE" }),
  };
  const r = await postJson(`${GRAPH}/me/messages?access_token=${encodeURIComponent(e.MESSENGER_PAGE_TOKEN!)}`, body);
  return String(r.message_id ?? "");
}

export async function sendViber(m: OutboundMessage, senderName = company.brandName): Promise<string> {
  if (!isViberConfigured()) throw new ChannelNotConfigured("Viber");
  const r = await postJson(
    "https://chatapi.viber.com/pa/send_message",
    { receiver: m.to, type: "text", text: m.text ?? "", sender: { name: senderName } },
    { "X-Viber-Auth-Token": env().VIBER_BOT_TOKEN! },
  );
  if (r.status !== 0) throw new ChannelSendError(String(r.status_message ?? "Viber refused the message"), r.status !== 10);
  return String(r.message_token ?? "");
}

/** Customer email from the shared mailbox, threaded with In-Reply-To / References. */
export async function sendCustomerEmail(m: OutboundMessage): Promise<string> {
  if (!isEmailConfigured()) throw new ChannelNotConfigured("Email");
  const e = env();
  const transport = nodemailer.createTransport({ host: e.SMTP_HOST, port: e.SMTP_PORT, secure: e.SMTP_PORT === 465, auth: { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } });
  const info = await transport.sendMail({
    from: `${company.brandName} <${e.SMTP_USER}>`,
    to: m.to,
    subject: m.subject ?? `Your inquiry with ${company.brandName}`,
    text: m.text ?? "",
    inReplyTo: m.inReplyTo ?? undefined,
    references: m.references?.length ? m.references : undefined,
    attachments: m.attachments,
  });
  return String(info.messageId ?? "").replace(/[<>]/g, "");
}

export function channelConfigured(channel: string): boolean {
  switch (channel) {
    case "WHATSAPP":
      return isWhatsAppConfigured();
    case "MESSENGER":
      return isMessengerConfigured();
    case "VIBER":
      return isViberConfigured();
    case "EMAIL":
    case "WEBSITE_FORM":
      return isEmailConfigured();
    default:
      return false;
  }
}
