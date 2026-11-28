import { formatManila } from "@/lib/dates";

function greeting() {
  const h = Number(formatManila(new Date(), "H"));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function DashboardHeader({
  name,
  subtitle,
  actions,
}: {
  name: string | null;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {formatManila(new Date(), "EEEE, MMMM d, yyyy")}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {greeting()}, {name?.split(" ")[0] ?? "there"}
        </h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {actions ? <div className="flex gap-2">{actions}</div> : null}
    </div>
  );
}
