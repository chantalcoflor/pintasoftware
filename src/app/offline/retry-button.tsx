"use client";

import { Button } from "@/components/ui/button";

export function RetryButton() {
  return (
    <Button size="lg" className="min-h-11" onClick={() => location.reload()}>
      Try again · Subukan ulit
    </Button>
  );
}
