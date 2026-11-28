import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SessionUser } from "@/lib/auth/session";

/** Temporary role home (Stage 3). Stage 4 replaces it with the full dashboards. */
export function RoleHome({
  user,
  title,
  items,
}: {
  user: SessionUser;
  title: string;
  items: string[];
}) {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">{user.roleLabel}</p>
        <h1 className="text-3xl font-bold">
          Magandang araw, {user.name?.split(" ")[0] ?? user.username}
        </h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>
            You&apos;re signed in. Your dashboard is being built; these are the areas you&apos;ll
            have:
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2">
            {items.map((i) => (
              <li key={i} className="rounded-lg bg-muted px-3 py-2 text-sm">
                {i}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted-foreground">
            {user.permissions.size} permissions on this account.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
