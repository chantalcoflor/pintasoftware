import { NextResponse, type NextRequest } from "next/server";

import { PUBLIC_PATHS, SESSION_COOKIE } from "@/lib/auth/constants";

/**
 * Optimistic check only: no session cookie → /login?next=…. The real session,
 * role and permission checks happen on the server in every page, action and route.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)))
    return NextResponse.next();
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/|brand/|favicon|icons/|manifest|sw\\.js|robots\\.txt).*)"],
};
