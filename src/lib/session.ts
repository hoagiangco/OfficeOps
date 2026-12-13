import { SignJWT, jwtVerify } from "jose";
import type { Role } from "./rbac";

export const SESSION_COOKIE = "officeops_session";
export const TOKEN_VERSION = 2;

/** Thời hạn tối đa cứng của token trình duyệt: 30 ngày (sau 30 ngày bắt buộc reset / đăng nhập lại) */
export const SESSION_MAX_AGE_DAYS = 30;
export const SESSION_MAX_AGE_SECONDS = SESSION_MAX_AGE_DAYS * 24 * 60 * 60; // 2,592,000 giây (30 ngày)

/** Thời hạn JWT khi người dùng bỏ chọn "Ghi nhớ đăng nhập" (đi kèm session cookie tự xóa khi đóng trình duyệt) */
export const EPHEMERAL_SESSION_MAX_AGE_SECONDS = 24 * 60 * 60; // 24 giờ

export type SessionPayload = {
  userId: string;
  role: Role;
  name: string;
  v: number;
  pwd: string;
  rm: boolean;
  iat: number;
  iatMs: number;
  exp: number;
  jti: string;
};

export type SessionMetadata = {
  issuedAt: string;
  expiresAt: string;
  maxAgeSeconds: number;
  maxAgeDays: number;
  rememberMe: boolean;
};

const VALID_ROLES = new Set<string>(["SUPER_ADMIN", "ADMIN", "DISPATCHER", "FIELD_TECH"]);

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET chưa được cấu hình");
  return new TextEncoder().encode(secret);
}

/**
 * Tạo dấu vân tay ngắn (16 hex chars) từ chuỗi bcrypt hash mật khẩu.
 * Khi mật khẩu thay đổi / đặt lại, dấu vân tay thay đổi -> toàn bộ token 30 ngày cũ tự động vô hiệu.
 */
export async function createPasswordFingerprint(passwordHash: string): Promise<string> {
  const data = new TextEncoder().encode(passwordHash);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createSessionToken(input: {
  userId: string;
  role: Role;
  name: string;
  passwordHash: string;
  rememberMe?: boolean;
}): Promise<{ token: string; payload: SessionPayload; session: SessionMetadata }> {
  const rememberMe = input.rememberMe !== false;
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const maxAgeSeconds = rememberMe ? SESSION_MAX_AGE_SECONDS : EPHEMERAL_SESSION_MAX_AGE_SECONDS;
  const expSec = nowSec + maxAgeSeconds;
  const jti = crypto.randomUUID();
  const pwd = await createPasswordFingerprint(input.passwordHash);

  const token = await new SignJWT({
    userId: input.userId,
    role: input.role,
    name: input.name,
    v: TOKEN_VERSION,
    pwd,
    rm: rememberMe,
    iatMs: nowMs,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(jti)
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(key());

  const payload: SessionPayload = {
    userId: input.userId,
    role: input.role,
    name: input.name,
    v: TOKEN_VERSION,
    pwd,
    rm: rememberMe,
    iat: nowSec,
    iatMs: nowMs,
    exp: expSec,
    jti,
  };

  const session: SessionMetadata = {
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expSec * 1000).toISOString(),
    maxAgeSeconds,
    maxAgeDays: SESSION_MAX_AGE_DAYS,
    rememberMe,
  };

  return { token, payload, session };
}

export async function decrypt(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });

    const userId = typeof payload.userId === "string" ? payload.userId : "";
    const role = typeof payload.role === "string" ? payload.role : "";
    const name = typeof payload.name === "string" ? payload.name : "";
    const v = typeof payload.v === "number" ? payload.v : 0;
    const pwd = typeof payload.pwd === "string" ? payload.pwd : "";
    const rm = typeof payload.rm === "boolean" ? payload.rm : true;
    const iat = typeof payload.iat === "number" ? payload.iat : 0;
    const iatMs = typeof payload.iatMs === "number" ? payload.iatMs : iat * 1000;
    const exp = typeof payload.exp === "number" ? payload.exp : 0;
    const jti = typeof payload.jti === "string" ? payload.jti : "";

    // Bắt buộc đúng phiên bản token chuẩn v2 & đầy đủ trường bảo mật
    if (v !== TOKEN_VERSION || !userId || !VALID_ROLES.has(role) || !name || !pwd || !iat || !exp) {
      return null;
    }

    // Chốt trần cứng không vượt quá 30 ngày kể từ thời điểm cấp token
    const lifetimeSec = exp - iat;
    if (lifetimeSec <= 0 || lifetimeSec > SESSION_MAX_AGE_SECONDS) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec >= exp) {
      return null;
    }

    return {
      userId,
      role: role as Role,
      name,
      v,
      pwd,
      rm,
      iat,
      iatMs,
      exp,
      jti,
    };
  } catch {
    return null;
  }
}

/**
 * Xác định cờ Secure cho cookie theo giao thức thực tế của request (hỗ trợ chuẩn cả Nginx HTTPS lẫn HTTP local/LAN).
 */
export function isSecureRequest(request?: Request): boolean {
  if (request) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    if (forwardedProto === "https") return true;
    if (forwardedProto === "http") return false;

    try {
      const url = new URL(request.url);
      if (url.protocol === "https:") return true;
      const host = (request.headers.get("host") || url.hostname || "").split(":")[0].toLowerCase();
      if (host === "localhost" || host === "127.0.0.1" || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
        return false;
      }
    } catch {
      // Fallback sang biến môi trường bên dưới
    }
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").trim().toLowerCase();
  if (appUrl.startsWith("https://")) return true;
  if (appUrl.startsWith("http://")) return false;
  return process.env.NODE_ENV === "production";
}

export function buildSessionCookieOptions(params: {
  rememberMe: boolean;
  expiresAt?: Date;
  request?: Request;
}) {
  const base = {
    httpOnly: true,
    secure: isSecureRequest(params.request),
    sameSite: "lax" as const,
    path: "/",
  };

  if (params.rememberMe) {
    const expires = params.expiresAt ?? new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
    return {
      ...base,
      maxAge: SESSION_MAX_AGE_SECONDS,
      expires,
    };
  }

  // Session cookie: không gắn maxAge/expires -> tự động xóa khi đóng trình duyệt
  return base;
}

export function buildClearedCookieOptions(request?: Request) {
  return {
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  };
}

/**
 * Chuẩn hóa đường dẫn redirect nội bộ (tránh open redirect).
 */
export function getSafeRedirectPath(raw: string | null | undefined): string | null {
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
