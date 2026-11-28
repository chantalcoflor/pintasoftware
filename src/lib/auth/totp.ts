import "server-only";

import { authenticator } from "otplib";
import QRCode from "qrcode";

import { company } from "@/config/company";
import { decryptField, encryptField } from "@/lib/crypto";

authenticator.options = { window: 1 };

export function newTotpSecret(): { secret: string; encrypted: Uint8Array<ArrayBuffer> } {
  const secret = authenticator.generateSecret();
  return { secret, encrypted: encryptField(secret) };
}

export async function totpQrDataUrl(secret: string, account: string): Promise<string> {
  const uri = authenticator.keyuri(
    account,
    `${company.productName} (${company.shortName})`,
    secret,
  );
  return QRCode.toDataURL(uri, { margin: 1, width: 220 });
}

export function verifyTotp(code: string, encryptedSecret: Uint8Array): boolean {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  return authenticator.check(clean, decryptField(encryptedSecret));
}
