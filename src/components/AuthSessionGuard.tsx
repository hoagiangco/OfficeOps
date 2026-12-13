"use client";

import { useEffect, useRef } from "react";
import { toast } from "react-toastify";
import {
  AUTH_LOGOUT_BROADCAST_KEY,
  clearClientAuthMeta,
  getClientAuthMeta,
  getSafeNextUrl,
  isClientAuthExpired,
  isPublicClientPath,
  saveClientAuthMeta,
} from "@/lib/clientAuth";

const SERVER_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Kiểm tra đồng bộ tối đa 5 phút / lần

function isIgnoredAuthApi(pathname: string): boolean {
  return (
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout" ||
    pathname === "/api/auth/forgot-password" ||
    pathname === "/api/auth/reset-password" ||
    pathname.startsWith("/api/scan")
  );
}

function resolveRequestPathname(input: RequestInfo | URL): string | null {
  if (typeof window === "undefined") return null;
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input instanceof Request
          ? input.url
          : "";
  if (!raw) return null;
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

export function AuthSessionGuard() {
  const isRedirectingRef = useRef(false);
  const lastVerifiedAtRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const nativeFetch = window.fetch.bind(window);

    const redirectToLogin = (expired: boolean) => {
      const currentPath = window.location.pathname;
      if (isPublicClientPath(currentPath) || isRedirectingRef.current) return;
      isRedirectingRef.current = true;

      clearClientAuthMeta(false);

      const loginUrl = new URL("/login", window.location.origin);
      if (expired) {
        loginUrl.searchParams.set("expired", "1");
        toast.warning("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
      }

      const fullCurrent = `${window.location.pathname}${window.location.search}`;
      const safeNext = getSafeNextUrl(fullCurrent);
      if (safeNext && safeNext !== "/") {
        loginUrl.searchParams.set("next", safeNext);
      }

      window.location.replace(loginUrl.toString());
    };

    const verifySession = async (forceServerCheck = false) => {
      const currentPath = window.location.pathname;
      if (isPublicClientPath(currentPath) || isRedirectingRef.current) return;

      const meta = getClientAuthMeta();
      // Kiểm tra cục bộ ngay lập tức: nếu quá hạn 30 ngày -> buộc reset & đăng nhập lại
      if (meta && isClientAuthExpired(meta)) {
        try {
          await nativeFetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            keepalive: true,
          });
        } catch {
          // Bỏ qua nếu đang ngoại tuyến
        }
        redirectToLogin(true);
        return;
      }

      if (!navigator.onLine) return;

      const now = Date.now();
      const shouldSyncWithServer =
        forceServerCheck || !meta || now - lastVerifiedAtRef.current >= SERVER_SYNC_INTERVAL_MS;
      if (!shouldSyncWithServer) return;

      lastVerifiedAtRef.current = now;
      try {
        const res = await nativeFetch("/api/auth/me", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (res.status === 401) {
          redirectToLogin(true);
          return;
        }
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.id && data?.session?.expiresAt) {
            saveClientAuthMeta({
              userId: data.id,
              name: data.name || "",
              role: data.role || "",
              issuedAt: data.session.issuedAt || "",
              expiresAt: data.session.expiresAt,
              rememberMe: data.session.rememberMe !== false,
            });
          }
        }
      } catch {
        // Không đẩy đăng xuất khi mất mạng tạm thời (hỗ trợ PWA offline)
      }
    };

    // Bọc window.fetch để tự động bắt phản hồi 401 từ mọi API nội bộ
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await nativeFetch(input, init);
      if (response.status === 401) {
        const reqPath = resolveRequestPathname(input);
        if (
          reqPath &&
          reqPath.startsWith("/api/") &&
          !isIgnoredAuthApi(reqPath) &&
          !isPublicClientPath(window.location.pathname)
        ) {
          redirectToLogin(true);
        }
      }
      return response;
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void verifySession(false);
      }
    };

    const handleFocus = () => {
      void verifySession(false);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === AUTH_LOGOUT_BROADCAST_KEY && !isPublicClientPath(window.location.pathname)) {
        redirectToLogin(false);
      }
    };

    void verifySession(false);
    const intervalId = window.setInterval(() => {
      void verifySession(false);
    }, SERVER_SYNC_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("storage", handleStorage);

    return () => {
      window.fetch = nativeFetch;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return null;
}
