import "server-only";

import { headers } from "next/headers";

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

/** Client IP and user agent of the current request (best effort behind proxies). */
export async function requestMeta(): Promise<RequestMeta> {
  try {
    const h = await headers();
    const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    return { ip: fwd || h.get("x-real-ip") || null, userAgent: h.get("user-agent") };
  } catch {
    return { ip: null, userAgent: null };
  }
}
