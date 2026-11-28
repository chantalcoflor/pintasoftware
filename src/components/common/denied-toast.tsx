"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

const MESSAGES: Record<string, [string, "error" | "success"]> = {
  denied: ["You don't have access to that page.", "error"],
  passwordChanged: ["Password changed. Other devices were signed out.", "success"],
  twoFactor: ["Two-factor sign-in is on.", "success"],
};

/** Shows one-time toasts from query flags (?denied=1 …) and cleans the URL. */
export function FlashToasts() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const hits = Object.keys(MESSAGES).filter((k) => params.has(k));
    if (!hits.length) return;
    for (const k of hits) {
      const [msg, kind] = MESSAGES[k]!;
      if (kind === "error") toast.error(msg, { id: k });
      else toast.success(msg, { id: k });
    }
    const rest = new URLSearchParams(params);
    hits.forEach((k) => rest.delete(k));
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [params, pathname, router]);
  return null;
}
