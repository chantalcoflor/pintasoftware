import { Hammer } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

/** Placeholder for areas that later build stages fill in. */
export function ComingSoon({ path, home }: { path: string; home: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
        <Hammer className="size-5" />
      </div>
      <h1 className="mt-4 text-xl font-semibold">This part of Pinta is being built</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        <code className="rounded bg-muted px-1.5 py-0.5">{path}</code> arrives in a later build
        stage.
      </p>
      <Button className="mt-6" render={<Link href={home} />}>
        Back to home
      </Button>
    </div>
  );
}
