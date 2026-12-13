import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth";
import {
  buildClearedCookieOptions,
  SESSION_COOKIE,
  SESSION_MAX_AGE_DAYS,
} from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getUserPermissions } from "@/lib/rbacService";

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const hadCookie = Boolean(cookieStore.get(SESSION_COOKIE)?.value);

  const session = await getSession();
  if (!session) {
    const res = NextResponse.json(
      {
        error: hadCookie
          ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
          : "Chưa đăng nhập",
        code: hadCookie ? "SESSION_EXPIRED" : "UNAUTHENTICATED",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
    if (hadCookie) {
      res.cookies.set(SESSION_COOKIE, "", buildClearedCookieOptions(request));
    }
    return res;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      region: true,
      skills: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive) {
    const res = NextResponse.json(
      {
        error: "Tài khoản không tồn tại hoặc đã bị khóa",
        code: "ACCOUNT_INACTIVE",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
    res.cookies.set(SESSION_COOKIE, "", buildClearedCookieOptions(request));
    return res;
  }

  const userPerms = await getUserPermissions(user.id);
  const nowSec = Math.floor(Date.now() / 1000);
  const remainingSeconds = Math.max(0, session.exp - nowSec);

  return NextResponse.json(
    {
      userId: user.id,
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      region: user.region,
      skills: user.skills,
      isActive: user.isActive,
      permissions: userPerms.permissions,
      session: {
        issuedAt: new Date(session.iatMs).toISOString(),
        expiresAt: new Date(session.exp * 1000).toISOString(),
        maxAgeSeconds: session.exp - session.iat,
        maxAgeDays: SESSION_MAX_AGE_DAYS,
        remainingSeconds,
        rememberMe: session.rm,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
