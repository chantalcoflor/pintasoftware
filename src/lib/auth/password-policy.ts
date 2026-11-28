/**
 * Password policy: at least 12 characters, at least 3 of upper / lower / digit /
 * symbol, not a common password, and not equal to (or containing) the email or username.
 */
const COMMON = new Set([
  "password",
  "password1",
  "password123",
  "123456789012",
  "qwertyuiop12",
  "iloveyou1234",
  "welcome12345",
  "admin1234567",
  "letmein12345",
  "changeme1234",
  "passw0rd1234",
  "p@ssw0rd1234",
  "coverall1234",
  "coverall2026",
  "pinta1234567",
  "pintapinta12",
  "qwerty123456",
  "abc123456789",
  "111111111111",
  "000000000000",
  "password2026",
  "password2025",
  "Password123!",
  "Welcome2026!",
  "Coverall123!",
  "Admin@123456",
]);

export interface PasswordPolicyResult {
  ok: boolean;
  errors: string[];
}

export function checkPasswordPolicy(
  password: string,
  context: { email?: string | null; username?: string | null } = {},
): PasswordPolicyResult {
  const errors: string[] = [];
  if (password.length < 12) errors.push("Use at least 12 characters.");
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 3) errors.push("Mix at least three of: lowercase, uppercase, numbers, symbols.");
  const lower = password.toLowerCase();
  if (COMMON.has(password) || COMMON.has(lower)) errors.push("That password is too common.");
  const email = context.email?.toLowerCase();
  const username = context.username?.toLowerCase();
  const localPart = email?.split("@")[0];
  if (
    (email && (lower === email || lower.includes(email))) ||
    (username && username.length >= 3 && lower.includes(username)) ||
    (localPart && localPart.length >= 4 && lower.includes(localPart))
  ) {
    errors.push("Don't use your email or username in your password.");
  }
  return { ok: errors.length === 0, errors };
}
