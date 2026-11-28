import { BrandPanel } from "@/components/auth/brand-panel";
import { company } from "@/config/company";

import pkg from "../../../package.json";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <BrandPanel />
      <main className="flex flex-1 flex-col px-6 py-10 md:px-12">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
          {children}
        </div>
        <footer className="mx-auto mt-10 flex w-full max-w-sm flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>Pinta v{pkg.version}</span>
          <a
            className="underline-offset-4 hover:text-foreground hover:underline"
            href={`mailto:${company.contact.email}?subject=Pinta%20sign-in%20help`}
          >
            Need help? Contact IT
          </a>
        </footer>
      </main>
    </div>
  );
}
