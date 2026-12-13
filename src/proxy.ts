import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  buildClearedCookieOptions,
  decrypt,
  getSafeRedirectPath,
  SESSION_COOKIE,
} from "@/lib/session";

const isPublicPath = (pathname: string) => {
  return (
    pathname === "/login" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout" ||
    pathname === "/api/auth/me" ||
    pathname === "/api/auth/forgot-password" ||
    pathname === "/api/auth/reset-password" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/scan") ||
    pathname.startsWith("/api/scan") ||
    pathname.startsWith("/api/cron") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/manifest.json" ||
    pathname === "/sw.js" ||
    pathname === "/offline.html"
  );
};

// Kiểm tra xác thực phiên đăng nhập qua cookie HttpOnly (thời hạn tối đa 30 ngày);
// kiểm tra chi tiết trạng thái tài khoản / thu hồi phiên / quyền được thực hiện ở tầng auth & DB.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const rawToken = request.cookies.get(SESSION_COOKIE)?.value;
  const session = await decrypt(rawToken);
  const isApi = pathname.startsWith("/api/");

  if (!session) {
    if (isApi) {
      const res = NextResponse.json(
        {
          error: rawToken
            ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            : "Chưa đăng nhập",
          code: rawToken ? "SESSION_EXPIRED" : "UNAUTHENTICATED",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
      if (rawToken) {
        res.cookies.set(SESSION_COOKIE, "", buildClearedCookieOptions(request));
      }
      return res;
    }

    const loginUrl = new URL("/login", request.url);
    if (rawToken) {
      loginUrl.searchParams.set("expired", "1");
    }

    const targetPath = `${pathname}${request.nextUrl.search}`;
    const safeNext = getSafeRedirectPath(targetPath);
    if (safeNext && safeNext !== "/") {
      loginUrl.searchParams.set("next", safeNext);
    }

    const res = NextResponse.redirect(loginUrl);
    if (rawToken) {
      res.cookies.set(SESSION_COOKIE, "", buildClearedCookieOptions(request));
    }
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)"],
};
