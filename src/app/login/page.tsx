"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "react-toastify";
import { ForgotPasswordModal } from "@/components/ForgotPasswordModal";
import {
  clearClientAuthMeta,
  getSafeNextUrl,
  saveClientAuthMeta,
} from "@/lib/clientAuth";

function resolvePostLoginRoute(role: string | undefined, nextPath: string | null): string {
  const isMobileDevice =
    typeof window !== "undefined" &&
    (window.innerWidth <= 768 ||
      /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));
  const preferred =
    typeof window !== "undefined" ? localStorage.getItem("preferred_view") : null;

  if (nextPath) {
    return nextPath;
  }

  if ((isMobileDevice || role === "FIELD_TECH") && preferred !== "desktop") {
    return "/tech";
  }

  return "/";
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isExpiredParam = searchParams.get("expired") === "1";
  const nextPath = getSafeNextUrl(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [dismissedExpiredNotice, setDismissedExpiredNotice] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const sessionExpiredNotice = isExpiredParam && !dismissedExpiredNotice;

  // Kiểm tra phiên hợp lệ hiện có (nếu còn hiệu lực thì tự chuyển vào hệ thống)
  useEffect(() => {
    let isCancelled = false;

    if (isExpiredParam) {
      clearClientAuthMeta(false);
    }

    fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((user) => {
        if (isCancelled) return;
        if (user?.id) {
          if (user.session?.expiresAt) {
            saveClientAuthMeta({
              userId: user.id,
              name: user.name || "",
              role: user.role || "",
              issuedAt: user.session.issuedAt || "",
              expiresAt: user.session.expiresAt,
              rememberMe: user.session.rememberMe !== false,
            });
          }
          const destination = resolvePostLoginRoute(user.role, nextPath);
          router.replace(destination);
        } else {
          clearClientAuthMeta(false);
        }
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, [router, isExpiredParam, nextPath]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setDismissedExpiredNotice(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error ?? "Đăng nhập thất bại";
        setError(msg);
        toast.error(msg);
        return;
      }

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

      toast.success("Đăng nhập thành công!");

      // Khi đăng nhập trên thiết bị di động hoặc tài khoản KTV mà không có trang đích riêng,
      // mặc định kích hoạt giao diện mobile (/tech)
      const isMobileDevice =
        typeof window !== "undefined" &&
        (window.innerWidth <= 768 ||
          /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));

      if (!nextPath && (isMobileDevice || data?.role === "FIELD_TECH")) {
        if (typeof window !== "undefined") {
          document.cookie = "preferred_view=; path=/; max-age=0";
          localStorage.removeItem("preferred_view");
        }
        router.replace("/tech");
      } else {
        const destination = resolvePostLoginRoute(data?.role, nextPath);
        router.replace(destination);
      }
      router.refresh();
    } catch {
      const msg = "Không thể kết nối máy chủ. Vui lòng thử lại.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="login-form-container">
        {sessionExpiredNotice && !error && (
          <div className="alert alert-warning mb-3 py-2 small" role="alert">
            <i className="fas fa-clock me-2"></i>
            Phiên đăng nhập đã hết hạn (quá 30 ngày hoặc đã được đặt lại). Vui lòng đăng nhập lại.
          </div>
        )}

        <div className={`login-error-container ${error ? "has-error" : ""}`}>
          {error && (
            <div className="alert alert-danger mb-3 login-error-alert py-2" role="alert">
              <strong>
                <i className="fas fa-exclamation-circle me-2"></i>Lỗi đăng nhập:
              </strong>
              <div className="mt-1 small">{error}</div>
            </div>
          )}
        </div>

        <form onSubmit={onSubmit} className="login-form">
          <div className="form-group mb-3">
            <label htmlFor="email" className="form-label">
              <i className="fas fa-envelope me-2"></i>Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Nhập email của bạn"
              className="form-control form-control-lg"
            />
          </div>

          <div className="form-group mb-3 position-relative">
            <label htmlFor="password" className="form-label d-flex justify-content-between">
              <span>
                <i className="fas fa-lock me-2"></i>Mật khẩu
              </span>
            </label>
            <div className="position-relative">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu"
                className="form-control form-control-lg"
                style={{ paddingRight: "2.5rem" }}
              />
              <button
                type="button"
                className="btn btn-link position-absolute end-0 top-50 translate-middle-y text-muted text-decoration-none shadow-none"
                onClick={() => setShowPassword(!showPassword)}
                style={{ zIndex: 10 }}
                tabIndex={-1}
              >
                <i className={`fas ${showPassword ? "fa-eye-slash" : "fa-eye"}`}></i>
              </button>
            </div>
          </div>

          <div className="form-group mb-4 d-flex justify-content-between align-items-center">
            <div className="form-check mb-0">
              <input
                className="form-check-input"
                type="checkbox"
                id="rememberMe"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              <label className="form-check-label" htmlFor="rememberMe">
                Ghi nhớ đăng nhập (30 ngày)
              </label>
            </div>
            <button
              type="button"
              onClick={() => setShowForgotModal(true)}
              className="btn btn-link p-0 text-decoration-none small text-primary fw-semibold"
            >
              Quên mật khẩu?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn btn-primary btn-lg w-100 login-submit-btn"
          >
            {loading ? (
              <>
                <span
                  className="spinner-border spinner-border-sm me-2"
                  role="status"
                  aria-hidden="true"
                ></span>
                Đang đăng nhập...
              </>
            ) : (
              <>
                <i className="fas fa-sign-in-alt me-2"></i>
                Đăng nhập
              </>
            )}
          </button>
        </form>
      </div>

      <ForgotPasswordModal
        isOpen={showForgotModal}
        onClose={() => setShowForgotModal(false)}
      />
    </>
  );
}

export default function LoginPage() {
  return (
    <div className="login-page-wrapper">
      <div className="login-background">
        <div className="login-background-overlay"></div>
      </div>
      <div className="container-fluid p-0 p-md-3">
        <div className="row justify-content-center align-items-center min-vh-100 g-0">
          <div className="col-12 col-sm-10 col-md-6 col-lg-4 col-xl-4 p-0 p-sm-2 p-md-0">
            <div className="login-card">
              {/* Logo Section */}
              <div className="login-logo-container">
                <div className="login-logo bg-primary text-white shadow">
                  <i className="fas fa-print"></i>
                </div>
                <h2 className="login-title">OfficeOps Manager</h2>
                <p className="login-subtitle">
                  Hệ thống Quản lý Máy văn phòng &amp; Dịch vụ Kỹ thuật
                </p>
              </div>

              {/* Form Section */}
              <Suspense
                fallback={
                  <div className="login-form-container text-center py-5 text-muted small">
                    <span className="spinner-border spinner-border-sm me-2" role="status" />
                    Đang tải biểu mẫu đăng nhập...
                  </div>
                }
              >
                <LoginFormContent />
              </Suspense>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
