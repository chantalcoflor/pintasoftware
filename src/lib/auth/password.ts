import "server-only";

import argon2 from "argon2";

export { checkPasswordPolicy, type PasswordPolicyResult } from "./password-policy";

/** argon2id with OWASP-recommended parameters (19 MiB, t=2, p=1). */
export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

/** Constant-ish work for unknown users so timing doesn't reveal which logins exist. */
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummyHash ??= hashPassword("pinta-dummy-password-for-timing");
  await verifyPassword(await dummyHash, plain);
}
