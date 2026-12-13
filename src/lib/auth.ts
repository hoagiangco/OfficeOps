import { cache } from "react";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import {
  createPasswordFingerprint,
  decrypt,
  SESSION_COOKIE,
  type SessionPayload,
} from "./session";
import type { Permission, Role } from "./rbac";
import { checkUserPermission } from "./rbacService";
import { prisma } from "./prisma";

const AUTH_CACHE_TTL_MS = 30 * 1000; // 30 giây
const REVOKED_KEY_PREFIX = "auth:revoked_before:";

type CachedUserAuth = {
  exists: boolean;
  isActive: boolean;
  role: Role;
  name: string;
  pwdFingerprint: string;
  revokedBeforeMs: number;
  cachedAt: number;
};

const userAuthCache = new Map<string, CachedUserAuth>();

/**
 * Xóa cache kiểm tra phiên của 1 user hoặc toàn bộ user ngay lập tức
 * (gọi khi đổi mật khẩu, khóa tài khoản, đổi vai trò hoặc reset phiên).
 */
export function invalidateUserAuthCache(userId?: string) {
  if (userId) {
    userAuthCache.delete(userId);
  } else {
    userAuthCache.clear();
  }
}

/**
 * Thu hồi / reset toàn bộ token đã cấp trước thời điểm hiện tại cho một user.
 * Lưu mốc thời gian trong SystemSetting (không cần thay đổi schema DB).
 */
export async function revokeUserSessions(userId: string): Promise<number> {
  const revokedAtMs = Date.now();
  await prisma.systemSetting.upsert({
    where: { key: `${REVOKED_KEY_PREFIX}${userId}` },
    create: {
      key: `${REVOKED_KEY_PREFIX}${userId}`,
      value: String(revokedAtMs),
    },
    update: {
      value: String(revokedAtMs),
    },
  });
  invalidateUserAuthCache(userId);
  return revokedAtMs;
}

async function loadUserAuthState(userId: string): Promise<CachedUserAuth> {
  const now = Date.now();
  const cached = userAuthCache.get(userId);
  if (cached && now - cached.cachedAt < AUTH_CACHE_TTL_MS) {
    return cached;
  }

  const [user, revokedSetting] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        role: true,
        name: true,
        password: true,
      },
    }),
    prisma.systemSetting
      .findUnique({
        where: { key: `${REVOKED_KEY_PREFIX}${userId}` },
        select: { value: true },
      })
      .catch(() => null),
  ]);

  if (!user) {
    const emptyState: CachedUserAuth = {
      exists: false,
      isActive: false,
      role: "FIELD_TECH",
      name: "",
      pwdFingerprint: "",
      revokedBeforeMs: 0,
      cachedAt: now,
    };
    userAuthCache.set(userId, emptyState);
    return emptyState;
  }

  const pwdFingerprint = await createPasswordFingerprint(user.password);
  const parsedRevoked = revokedSetting?.value ? Number(revokedSetting.value) : 0;
  const state: CachedUserAuth = {
    exists: true,
    isActive: user.isActive,
    role: user.role as Role,
    name: user.name,
    pwdFingerprint,
    revokedBeforeMs: Number.isFinite(parsedRevoked) ? parsedRevoked : 0,
    cachedAt: now,
  };
  userAuthCache.set(userId, state);
  return state;
}

async function resolveSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const session = await decrypt(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;

  const authState = await loadUserAuthState(session.userId);
  if (!authState.exists || !authState.isActive) return null;

  // Mật khẩu đã thay đổi / đặt lại -> vô hiệu hóa mọi token cũ
  if (authState.pwdFingerprint !== session.pwd) return null;

  // Phiên đã bị thu hồi / reset chủ động (so sánh chính xác đến mili giây)
  if (authState.revokedBeforeMs > 0 && session.iatMs < authState.revokedBeforeMs) {
    return null;
  }

  return {
    ...session,
    role: authState.role,
    name: authState.name,
  };
}

export const getSession = cache(resolveSession);

/**
 * Dùng trong Route Handler: trả về session hoặc NextResponse lỗi (401/403).
 * const r = await requirePermission("stock:manage");
 * if (r instanceof NextResponse) return r;
 */
export async function requirePermission(perm: Permission): Promise<SessionPayload | NextResponse> {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", code: "SESSION_EXPIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const allowed = await checkUserPermission(session.userId, session.role, perm);
  if (!allowed) {
    return NextResponse.json({ error: "Không có quyền thực hiện" }, { status: 403 });
  }
  return session;
}

export async function audit(
  userId: string | null | undefined,
  action: string,
  entity: string,
  entityId?: string | null,
  meta?: Record<string, unknown>,
) {
  await prisma.auditLog.create({
    data: {
      userId: userId ?? null,
      action,
      entity,
      entityId: entityId ?? null,
      meta: meta ? (meta as Prisma.InputJsonValue) : undefined,
    },
  });
}
