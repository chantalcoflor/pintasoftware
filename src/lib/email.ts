import "server-only";

import nodemailer from "nodemailer";

import { company } from "@/config/company";
import { env, isEmailConfigured } from "@/lib/env";

export interface MailInput {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
}

/**
 * Send an e-mail now. When SMTP isn't configured (local dev) the message is
 * printed to the server console instead, so flows like password reset still work.
 */
export async function sendMail(input: MailInput): Promise<{ delivered: boolean }> {
  const subject = input.subject.startsWith("Pinta") ? input.subject : `Pinta: ${input.subject}`;
  if (!isEmailConfigured()) {
    console.info(
      `\n[email not configured — would send]\nTo: ${[input.to].flat().join(", ")}\nSubject: ${subject}\n\n${input.text}\n`,
    );
    return { delivered: false };
  }
  const e = env();
  const transport = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_PORT === 465,
    auth: { user: e.SMTP_USER, pass: e.SMTP_PASSWORD },
  });
  await transport.sendMail({
    from: e.SMTP_FROM,
    to: input.to,
    subject,
    text: `${input.text}\n\n— Pinta · ${company.legalName}`,
    html: input.html,
    headers: input.headers,
    attachments: input.attachments,
  });
  return { delivered: true };
}
