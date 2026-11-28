import { BrandPanel } from "@/components/auth/brand-panel";
import { PintaLogo } from "@/components/brand/pinta-logo";
import { company } from "@/config/company";

import pkg from "../../../package.json";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:p-3">
      <main className="flex min-h-dvh flex-col px-6 py-8 sm:px-10 lg:min-h-0 lg:px-14 xl:px-20">
        <header>
          <PintaLogo className="-ml-3 h-16" />
        </header>
        <div className="flex flex-1 items-center py-12">
          <div className="mx-auto w-full max-w-[400px]">{children}</div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <span>
            © {new Date().getFullYear()} {company.shortName} · Pinta v{pkg.version}
          </span>
          <a
            className="underline-offset-4 hover:text-foreground hover:underline"
            href={`mailto:${company.contact.email}?subject=Pinta%20sign-in%20help`}
          >
            Need help? Contact IT
          </a>
        </footer>
      </main>
      <BrandPanel />
    </div>
  );
}
