"use client";

import React, { useEffect, useRef } from "react";

interface InfiniteScrollSentinelProps {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  loadedCount: number;
  totalCount: number;
  itemLabel?: string;
  /** Nếu danh sách cuộn bên trong một container có overflow-y: auto, truyền ref của container đó vào đây */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  /** Hiển thị dạng nhỏ gọn cho dropdown */
  compact?: boolean;
}

export function InfiniteScrollSentinel({
  hasMore,
  loading,
  onLoadMore,
  loadedCount,
  totalCount,
  itemLabel = "mục",
  scrollContainerRef,
  compact = false,
}: InfiniteScrollSentinelProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);

  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries[0];
        if (first && first.isIntersecting) {
          onLoadMoreRef.current();
        }
      },
      {
        root: scrollContainerRef?.current ?? null,
        rootMargin: compact ? "80px" : "220px",
        threshold: 0.01,
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, scrollContainerRef, compact]);

  if (totalCount === 0 && !loading) return null;

  return (
    <div
      ref={sentinelRef}
      className={`text-center ${compact ? "py-2 px-2" : "py-2.5 px-3"} text-muted small`}
    >
      {loading ? (
        <div className="d-inline-flex align-items-center gap-2 text-primary fw-medium">
          <span className="spinner-border spinner-border-sm" role="status"></span>
          <span>Đang tải thêm {itemLabel}...</span>
        </div>
      ) : hasMore ? (
        <div className="d-flex align-items-center justify-content-center gap-2 flex-wrap">
          <span style={{ fontSize: compact ? "11px" : "12px" }}>
            Đang hiển thị <strong>{loadedCount.toLocaleString("vi-VN")}</strong> /{" "}
            <strong>{totalCount.toLocaleString("vi-VN")}</strong> {itemLabel}
          </span>
          <button
            type="button"
            className={`btn ${compact ? "btn-xs py-0 px-2" : "btn-sm py-0.5 px-2.5"} btn-outline-primary fw-semibold`}
            style={{ fontSize: compact ? "11px" : "12px" }}
            onClick={onLoadMore}
          >
            <i className="fas fa-chevron-down me-1"></i>Tải thêm
          </button>
        </div>
      ) : loadedCount > 0 ? (
        <span className="text-muted opacity-75" style={{ fontSize: compact ? "11px" : "11.5px" }}>
          <i className="fas fa-check-circle text-success me-1"></i>
          Đã hiển thị toàn bộ {loadedCount.toLocaleString("vi-VN")} {itemLabel}
        </span>
      ) : null}
    </div>
  );
}
