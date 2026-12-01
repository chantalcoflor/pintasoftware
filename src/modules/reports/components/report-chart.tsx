"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { ReportChart as Chart } from "../types";

/** Brand-safe series colors (teal, orange, ink, then muted tones). */
const COLORS = ["#0b5d5c", "#fd6600", "#0b2131", "#7aa6a5", "#f2a46b", "#5b6b78", "#b84a00", "#3d8b89"];
const peso = (c: number) => (c / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });

export function ReportChart({ chart, rows, title }: { chart: Chart; rows: Array<Record<string, string | number | null>>; title: string }) {
  if (!rows.length) return null;
  const fmt = (v: unknown) => (chart.money ? peso(Number(v)) : Number(v).toLocaleString("en-PH"));
  const summary = rows
    .slice(0, 12)
    .map((r) => `${r[chart.x]}: ${chart.series.map((s) => `${s.label} ${fmt(r[s.key] ?? 0)}`).join(", ")}`)
    .join("; ");
  const axis = { tick: { fill: "var(--muted-foreground)", fontSize: 12 }, axisLine: false, tickLine: false };
  const tooltip = <Tooltip formatter={(v) => fmt(v)} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }} />;
  return (
    <div className="h-72 w-full" role="img" aria-label={`${title}. ${summary}`}>
      <ResponsiveContainer width="100%" height="100%">
        {chart.type === "pie" ? (
          <PieChart>
            <Pie data={rows} dataKey={chart.series[0]!.key} nameKey={chart.x} outerRadius="80%" isAnimationActive={false} label={(p: { name?: string }) => String(p.name ?? "")}>
              {rows.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            {tooltip}
          </PieChart>
        ) : chart.type === "line" ? (
          <LineChart data={rows} margin={{ left: 8, right: 16, top: 8, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
            <XAxis dataKey={chart.x} {...axis} />
            <YAxis tickFormatter={(v: number) => fmt(v)} width={chart.money ? 90 : 48} {...axis} />
            {tooltip}
            <Legend />
            {chart.series.map((s, i) => (
              <Line key={s.key} dataKey={s.key} name={s.label} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={rows} margin={{ left: 8, right: 16, top: 8, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
            <XAxis dataKey={chart.x} {...axis} interval={0} tickFormatter={(v: string) => (String(v).length > 14 ? `${String(v).slice(0, 13)}…` : String(v))} />
            <YAxis tickFormatter={(v: number) => fmt(v)} width={chart.money ? 90 : 48} {...axis} />
            {tooltip}
            {chart.series.length > 1 ? <Legend /> : null}
            {chart.series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={COLORS[i % COLORS.length]} stackId={chart.stacked ? "a" : undefined} radius={chart.stacked ? 0 : [4, 4, 0, 0]} isAnimationActive={false} />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
