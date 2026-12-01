import { describe, expect, it } from "vitest";

import { redact } from "./node";

describe("error log redaction", () => {
  it("strips e-mails, phones, government IDs, account numbers and tokens", () => {
    const s = redact("Failed for ana.cruz@example.com 09171234567 SSS 34-1234567-8 TIN 123-456-789-000 acct 001234567890 token abcdefghijklmnopqrstuvwxyz0123456789ABCD");
    expect(s).toBe("Failed for [email] [phone] SSS [id] TIN [id] acct [number] token [token]");
  });

  it("keeps ordinary messages readable", () => {
    expect(redact("Payroll run 2026-06-A could not be approved")).toBe("Payroll run 2026-06-A could not be approved");
  });
});
