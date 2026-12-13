import { NextResponse } from "next/server";
import { buildClearedCookieOptions, SESSION_COOKIE } from "@/lib/session";
import { getSession, revokeUserSessions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { allDevices?: boolean } | null;
  const allDevices = body?.allDevices === true;

  try {
    const session = await getSession();
    if (session) {
      if (allDevices) {
        await revokeUserSessions(session.userId);
      }
      await prisma.auditLog
        .create({
          data: {
            userId: session.userId,
            action: allDevices ? "LOGOUT_ALL_DEVICES" : "LOGOUT",
            entity: "User",
            entityId: session.userId,
            meta: { jti: session.jti, allDevices },
          },
        })
        .catch(() => {});
    }
  } catch {
    // Luôn đảm bảo xóa cookie ngay cả khi kiểm tra phiên/DB gặp sự cố
  }

  const res = NextResponse.json(
    { ok: true, allDevices },
    { headers: { "Cache-Control": "no-store" } },
  );
  res.cookies.set(SESSION_COOKIE, "", buildClearedCookieOptions(request));
  return res;
}
