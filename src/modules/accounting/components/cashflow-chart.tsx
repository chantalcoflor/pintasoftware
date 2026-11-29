"use client";

import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const peso = (c: number) => (c / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Revenue vs expenses per month (bars) with the payroll-cost trend (line). Centavos in. */
export function CashflowChart({ data }: { data: Array<{ month: string; revenue: number; expenses: number; payroll: number }> }) {
  const rows = data.map((d) => ({ ...d, label: MON[Number(d.month.slice(5)) - 1] }));
  return (
    <div className="h-72 w-full" role="img" aria-label={`Revenue, expenses and payroll by month: ${rows.map((r) => `${r.label} revenue ${peso(r.revenue)}, expenses ${peso(r.expenses)}, payroll ${peso(r.payroll)}`).join("; ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ left: 8, right: 16, top: 8, bottom: 4 }}>
          <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
          <XAxis dataKey="label" tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v: number) => peso(v)} width={90} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip
            formatter={(v) => peso(Number(v))}
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }}
          />
          <Legend />
          <Bar dataKey="revenue" name="Revenue" fill="#0b5d5c" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="expenses" name="Expenses" fill="#fd6600" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Line dataKey="payroll" name="Payroll cost" stroke="#0b2131" strokeWidth={2} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
