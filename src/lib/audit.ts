import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requestMeta } from "@/lib/request";

export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "READ_SENSITIVE"
  | "LOGIN"
  | "LOGIN_FAILED"
  | "LOCKOUT"
  | "LOGOUT"
  | "PASSWORD_CHANGE"
  | "PASSWORD_RESET_REQUEST"
  | "PASSWORD_RESET"
  | "TWO_FACTOR_ENABLED"
  | "TWO_FACTOR_FAILED"
  | "EXPORT"
  | "APPROVE"
  | "REJECT"
  | (string & {});

/** Fields never written into audit snapshots. */
const REDACT = new Set([
  "passwordHash",
  "twoFactorSecret",
  "tinEnc",
  "sssEnc",
  "philhealthEnc",
  "pagibigEnc",
  "bankAccountEnc",
  "kioskPinHash",
  "tokenHash",
  "calendarFeedTokenHash",
]);

function redact(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (k, v: unknown) => {
      if (REDACT.has(k)) return v == null ? v : "[redacted]";
      if (v instanceof Uint8Array) return "[bytes]";
      if (typeof v === "bigint") return v.toString();
      return v;
    }),
  ) as Prisma.InputJsonValue;
}

export interface AuditInput {
  actorId?: string | null;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

/** Write an AuditLog row. Pass `tx` to write inside a transaction. */
export async function audit(input: AuditInput, tx: Prisma.TransactionClient = db): Promise<void> {
  const meta = await requestMeta();
  await tx.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      before: redact(input.before),
      after: redact(input.after),
      ip: meta.ip,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
    },
  });
}
