import { LogOut } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { PintaLogo } from "@/components/brand/pinta-logo";
import { FlashToasts } from "@/components/common/denied-toast";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions";
import { requireUser } from "@/lib/auth/permissions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-card/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link href={user.homePath} aria-label="Pinta home">
            <PintaLogo />
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden text-right text-sm sm:block">
              <div className="font-medium">{user.name}</div>
              <div className="text-xs text-muted-foreground">{user.roleLabel}</div>
            </div>
            <ThemeToggle />
            <form action={logoutAction}>
              <Button
                variant="ghost"
                size="icon"
                type="submit"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut />
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <Suspense>
        <FlashToasts />
      </Suspense>
    </div>
  );
}
