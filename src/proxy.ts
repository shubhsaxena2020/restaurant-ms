import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only (cookie present). Real authorisation runs server-side in every page, route
 * handler and server action (requirePage / requirePerm). Public: login, guest QR menu, health,
 * aggregator webhook.
 */
export function proxy(req: NextRequest) {
  if (!req.cookies.has("rms_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|forbidden|q/|e/|api/q/|api/health|api/aggregator/webhook|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|robots.txt).*)"],
};
