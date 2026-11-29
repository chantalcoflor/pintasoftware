import { UserX } from "lucide-react";

/** Shown on self-service pages when the signed-in account has no employee (201) record. */
export function NotLinked({ title }: { title: string }) {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="bg-card flex max-w-lg gap-3 rounded-xl border p-5 text-sm">
        <UserX className="text-muted-foreground mt-0.5 size-5 shrink-0" />
        <p>
          Your account isn&apos;t linked to an employee record, so there&apos;s nothing to show here. If you should have one, ask HR to
          link your login to your 201 file.
        </p>
      </div>
    </div>
  );
}
