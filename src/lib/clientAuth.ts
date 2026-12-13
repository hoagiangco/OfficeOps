"use client";

export const AUTH_META_STORAGE_KEY = "officeops_auth_meta";
export const AUTH_LOGOUT_BROADCAST_KEY = "officeops_auth_logout_at";

export type ClientAuthMeta = {
  userId: string;
  name: string;
  role: string;
  issuedAt: string;
  expiresAt: string;
  rememberMe: boolean;
};

export function saveClientAuthMeta(meta: ClientAuthMeta): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUTH_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage (chế độ ẩn danh nghiêm ngặt)
  }
}

export function getClientAuthMeta(): ClientAuthMeta | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientAuthMeta>;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.expiresAt !== "string" ||
      Number.isNaN(Date.parse(parsed.expiresAt))
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      name: typeof parsed.name === "string" ? parsed.name : "",
      role: typeof parsed.role === "string" ? parsed.role : "",
      issuedAt: typeof parsed.issuedAt === "string" ? parsed.issuedAt : "",
      expiresAt: parsed.expiresAt,
      rememberMe: parsed.rememberMe !== false,
    };
  } catch {
    return null;
  }
}

export function isClientAuthExpired(meta: ClientAuthMeta | null): boolean {
  if (!meta?.expiresAt) return false;
  const expiresMs = Date.parse(meta.expiresAt);
  if (Number.isNaN(expiresMs)) return false;
  return Date.now() >= expiresMs;
}

export function clearClientAuthMeta(broadcast = false): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(AUTH_META_STORAGE_KEY);
    if (broadcast) {
      window.localStorage.setItem(AUTH_LOGOUT_BROADCAST_KEY, String(Date.now()));
    }
  } catch {
    // Bỏ qua nếu không thể truy cập localStorage
  }
}

export function getSafeNextUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (
    trimmed === "/login" ||
    trimmed.startsWith("/login?") ||
    trimmed.startsWith("/api/") ||
    trimmed.startsWith("/reset-password")
  ) {
    return null;
  }
  return trimmed;
}

export function isPublicClientPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/scan")
  );
}

export async function performClientLogout(options?: { allDevices?: boolean }): Promise<void> {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allDevices: Boolean(options?.allDevices) }),
    });
  } catch {
    // Vẫn tiếp tục dọn trạng thái trình duyệt kể cả khi mất mạng tạm thời
  } finally {
    clearClientAuthMeta(true);
  }
}
