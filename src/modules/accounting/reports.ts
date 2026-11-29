/** Financial statements from posted journal lines. Pure; amounts in centavos. */

export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";

export interface AccountRef {
  id: string;
  code: string;
  name: string;
  type: AccountType;
}

export interface PostedLine {
  accountId: string;
  date: string; // YYYY-MM-DD
  debit: number;
  credit: number;
  entryNumber?: string;
  memo?: string;
}

/** Debit-normal accounts grow with debits; the rest with credits. */
export const debitNormal = (t: AccountType) => t === "ASSET" || t === "EXPENSE";

export function trialBalance(accounts: AccountRef[], lines: PostedLine[], from?: string, to?: string) {
  const rows = accounts.map((a) => {
    const mine = lines.filter((l) => l.accountId === a.id && (!from || l.date >= from) && (!to || l.date <= to));
    const debit = mine.reduce((s, l) => s + l.debit, 0);
    const credit = mine.reduce((s, l) => s + l.credit, 0);
    const net = debit - credit;
    return { ...a, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
  });
  const used = rows.filter((r) => r.debit || r.credit);
  const total = used.reduce((t, r) => ({ debit: t.debit + r.debit, credit: t.credit + r.credit }), { debit: 0, credit: 0 });
  return { rows: used, total, balanced: total.debit === total.credit };
}

function balance(a: AccountRef, lines: PostedLine[]) {
  const d = lines.filter((l) => l.accountId === a.id).reduce((s, l) => s + l.debit - l.credit, 0);
  return debitNormal(a.type) ? d : -d;
}

export function incomeStatement(accounts: AccountRef[], lines: PostedLine[], from: string, to: string) {
  const inRange = lines.filter((l) => l.date >= from && l.date <= to);
  const revenue = accounts.filter((a) => a.type === "REVENUE").map((a) => ({ ...a, amount: balance(a, inRange) })).filter((r) => r.amount);
  const expenses = accounts.filter((a) => a.type === "EXPENSE").map((a) => ({ ...a, amount: balance(a, inRange) })).filter((r) => r.amount);
  const totalRevenue = revenue.reduce((s, r) => s + r.amount, 0);
  const totalExpenses = expenses.reduce((s, r) => s + r.amount, 0);
  return { revenue, expenses, totalRevenue, totalExpenses, netIncome: totalRevenue - totalExpenses };
}

/** As of a date; profit to date shows as current earnings inside equity. */
export function balanceSheet(accounts: AccountRef[], lines: PostedLine[], asOf: string) {
  const upTo = lines.filter((l) => l.date <= asOf);
  const section = (t: AccountType) => accounts.filter((a) => a.type === t).map((a) => ({ ...a, amount: balance(a, upTo) })).filter((r) => r.amount);
  const assets = section("ASSET");
  const liabilities = section("LIABILITY");
  const equity = section("EQUITY");
  const earnings = accounts.filter((a) => a.type === "REVENUE").reduce((s, a) => s + balance(a, upTo), 0) - accounts.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + balance(a, upTo), 0);
  const totalAssets = assets.reduce((s, r) => s + r.amount, 0);
  const totalLiabilities = liabilities.reduce((s, r) => s + r.amount, 0);
  const totalEquity = equity.reduce((s, r) => s + r.amount, 0) + earnings;
  return { assets, liabilities, equity, currentEarnings: earnings, totalAssets, totalLiabilities, totalEquity, balanced: totalAssets === totalLiabilities + totalEquity };
}

/** General ledger for one account with a running balance (in the account's normal direction). */
export function generalLedger(account: AccountRef, lines: PostedLine[], from: string, to: string) {
  const mine = lines.filter((l) => l.accountId === account.id).sort((a, b) => a.date.localeCompare(b.date) || (a.entryNumber ?? "").localeCompare(b.entryNumber ?? ""));
  const sign = debitNormal(account.type) ? 1 : -1;
  const opening = mine.filter((l) => l.date < from).reduce((s, l) => s + sign * (l.debit - l.credit), 0);
  let run = opening;
  const rows = mine
    .filter((l) => l.date >= from && l.date <= to)
    .map((l) => {
      run += sign * (l.debit - l.credit);
      return { ...l, balance: run };
    });
  return { opening, rows, closing: run };
}

/** Receivable/payable aging buckets by days past due. */
export function aging(items: Array<{ dueDate: string; open: number }>, today: string) {
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 };
  for (const i of items) {
    if (i.open <= 0) continue;
    const late = days(i.dueDate, today);
    if (late <= 0) buckets.current += i.open;
    else if (late <= 30) buckets.d1_30 += i.open;
    else if (late <= 60) buckets.d31_60 += i.open;
    else if (late <= 90) buckets.d61_90 += i.open;
    else buckets.d90 += i.open;
  }
  return buckets;
}

/** Remittance due date for a month's contributions (rules are a setting: [CONFIRM] with the accountant). */
export function remittanceDue(month: string, rule: number | "EOM"): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const day = rule === "EOM" ? last : Math.min(rule, last);
  return `${ny}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Journal export for the accountant's system (generic CSV; [CONFIRM] QuickBooks / Xero layout). */
export function journalCsv(rows: Array<{ number: string; date: string; memo: string; code: string; account: string; debit: number; credit: number }>) {
  const cell = (v: string) => {
    const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const money = (c: number) => (c ? (c / 100).toFixed(2) : "");
  return ["Entry,Date,Memo,Account code,Account,Debit,Credit", ...rows.map((r) => [r.number, r.date, cell(r.memo), r.code, cell(r.account), money(r.debit), money(r.credit)].join(","))].join("\n");
}
