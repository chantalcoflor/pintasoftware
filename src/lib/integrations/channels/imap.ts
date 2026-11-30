import "server-only";

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

import { db } from "@/lib/db";
import { env, isImapConfigured } from "@/lib/env";
import { saveGenerated } from "@/lib/uploads";
import { emailThreadId, isWebsiteNotification, stripQuotedReply } from "@/modules/inbox/rules";
import { ingestInbound } from "@/modules/inbox/service";

/**
 * Poll the shared mailbox (every 2 minutes by cron). New mail since the last UID becomes
 * inbox messages, threaded by References / In-Reply-To / Message-ID; quoted history is
 * stripped and attachments are kept. The website's own notifications are ignored.
 */
export async function pollMailbox() {
  if (!isImapConfigured()) return { skipped: true };
  const e = env();
  const client = new ImapFlow({ host: e.IMAP_HOST, port: 993, secure: true, auth: { user: e.IMAP_USER!, pass: e.IMAP_PASSWORD! }, logger: false });
  const cursor = await db.syncCursor.findUnique({ where: { name: "imap.inbox" } });
  let lastUid = Number(cursor?.cursor ?? 0);
  let count = 0;
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const range = lastUid ? `${lastUid + 1}:*` : "1:*";
      const since = lastUid ? undefined : new Date(Date.now() - 2 * 86_400_000);
      for await (const msg of client.fetch(since ? { since } : { uid: range }, { uid: true, source: true }, { uid: true })) {
        if (msg.uid <= lastUid || !msg.source) continue;
        lastUid = Math.max(lastUid, msg.uid);
        const mail = await simpleParser(msg.source);
        const from = mail.from?.value[0];
        const fromText = mail.from?.text ?? "";
        if (!from?.address || from.address.toLowerCase() === e.IMAP_USER!.toLowerCase() || isWebsiteNotification(fromText, mail.subject ?? "")) continue;
        const messageId = (mail.messageId ?? `${msg.uid}@imap`).replace(/[<>]/g, "");
        const threadId = emailThreadId({ messageId: mail.messageId, inReplyTo: mail.inReplyTo, references: mail.references });
        const attachments = [];
        for (const a of mail.attachments.slice(0, 10)) {
          if (a.size > 10 * 1024 * 1024) continue;
          try {
            const up = await saveGenerated(a.content, { name: a.filename ?? "attachment", mime: a.contentType, ownerId: null, folder: "inbox/email" });
            attachments.push({ name: a.filename ?? "attachment", mimeType: a.contentType, uploadId: up.id });
          } catch {
            /* unsupported type: skipped */
          }
        }
        // Replies thread onto the conversation keyed by the first message id
        const existing = threadId ? await db.conversation.findFirst({ where: { channel: "EMAIL", externalThreadId: threadId } }) : null;
        await ingestInbound({
          channel: "EMAIL",
          externalThreadId: existing?.externalThreadId ?? threadId ?? messageId,
          externalId: messageId,
          customer: { name: from.name || null, email: from.address },
          subject: mail.subject ?? null,
          body: stripQuotedReply(mail.text ?? "") || "(no text)",
          attachments,
          at: mail.date ?? new Date(),
          createLead: !existing,
        });
        count++;
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  await db.syncCursor.upsert({ where: { name: "imap.inbox" }, create: { name: "imap.inbox", lastSyncedAt: new Date(), cursor: String(lastUid) }, update: { lastSyncedAt: new Date(), cursor: String(lastUid), lastError: null } });
  return { count };
}
