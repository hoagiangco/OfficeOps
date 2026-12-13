"use client";

import React, { useRef, useState, useEffect, useCallback } from "react";

export function isValidSignatureDataUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  // Cho phép URL HTTP / HTTPS / Relative đường dẫn tĩnh
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
    return true;
  }
  // Kiểm tra định dạng data URL hình ảnh
  if (!url.startsWith("data:image/")) {
    return false;
  }
  // Chặn các chuỗi giả lập lỗi hoặc bị cắt dở chứa [DEMO_SIGNATURE] hoặc dấu ...
  if (url.includes("[") || url.includes("]") || url.includes("...") || url.includes(" ")) {
    return false;
  }
  const commaIdx = url.indexOf(",");
  if (commaIdx === -1) return false;
  const meta = url.slice(0, commaIdx);
  if (!meta.includes(";base64")) return false;
  const base64Data = url.slice(commaIdx + 1).trim();
  if (base64Data.length < 8) return false;
  return /^[A-Za-z0-9+/=]+$/.test(base64Data);
}

interface SignatureCanvasProps {
  value?: string | null;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
  /** Chiều cao khung ký mặc định (px). Mặc định 200px cho rộng rãi dễ ký */
  height?: number;
}

export function SignatureCanvas({
  value,
  onChange,
  disabled,
  height = 200,
}: SignatureCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullContainerRef = useRef<HTMLDivElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [imgError, setImgError] = useState(false);

  // Chế độ phóng to toàn màn hình để khách hàng ký cực kỳ thoải mái
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullIsDrawing, setFullIsDrawing] = useState(false);
  const [fullHasDrawn, setFullHasDrawn] = useState(false);

  // Reset lỗi ảnh khi giá trị value thay đổi
  useEffect(() => {
    setImgError(false);
    if (!value) {
      setHasDrawn(false);
    }
  }, [value]);

  // Hàm đồng bộ độ phân giải canvas theo kích thước thực tế + devicePixelRatio để nét ký sắc nét & không lệch tọa độ
  const syncCanvasResolution = useCallback(
    (canvas: HTMLCanvasElement | null, wrapper: HTMLDivElement | null, targetHeight: number) => {
      if (!canvas || !wrapper) return;
      const rect = wrapper.getBoundingClientRect();
      const cssWidth = Math.max(280, Math.floor(rect.width));
      const cssHeight = Math.max(120, Math.floor(targetHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      // Lưu lại hình vẽ hiện tại nếu đang có nét vẽ để không bị mất khi resize
      const prevW = canvas.width;
      const prevH = canvas.height;
      if (prevW === Math.floor(cssWidth * dpr) && prevH === Math.floor(cssHeight * dpr)) {
        return;
      }

      let snapshot: HTMLCanvasElement | null = null;
      if (prevW > 0 && prevH > 0) {
        snapshot = document.createElement("canvas");
        snapshot.width = prevW;
        snapshot.height = prevH;
        const sCtx = snapshot.getContext("2d");
        if (sCtx) sCtx.drawImage(canvas, 0, 0);
      }

      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = "#0d47a1";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (snapshot) {
        ctx.drawImage(snapshot, 0, 0, cssWidth, cssHeight);
      }
    },
    []
  );

  // Theo dõi kích thước khung ký chính
  useEffect(() => {
    const wrapper = containerRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;

    syncCanvasResolution(canvas, wrapper, height);

    const ro = new ResizeObserver(() => {
      syncCanvasResolution(canvasRef.current, containerRef.current, height);
    });
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, [height, syncCanvasResolution, value, hasDrawn, imgError]);

  // Theo dõi kích thước khung ký toàn màn hình
  useEffect(() => {
    if (!isFullscreen) return;
    const initFull = () => {
      const wrapper = fullContainerRef.current;
      const canvas = fullCanvasRef.current;
      if (!wrapper || !canvas) return;
      const rect = wrapper.getBoundingClientRect();
      syncCanvasResolution(canvas, wrapper, rect.height || window.innerHeight - 140);
    };

    const raf = requestAnimationFrame(initFull);
    window.addEventListener("resize", initFull);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", initFull);
    };
  }, [isFullscreen, syncCanvasResolution]);

  const getCoords = (
    canvas: HTMLCanvasElement,
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const rect = canvas.getBoundingClientRect();
    let clientX = 0;
    let clientY = 0;
    if ("touches" in e) {
      const t = e.touches[0] || e.changedTouches[0];
      clientX = t.clientX;
      clientY = t.clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  // Vẽ trên khung ký chính
  const startDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.strokeStyle = "#0d47a1";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const { x, y } = getCoords(canvas, e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    // Vẽ 1 chấm nhỏ ngay khi chạm để hỗ trợ dấu chấm (i, j, ...)
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const moveDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (!isDrawing || disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { x, y } = getCoords(canvas, e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      onChange(canvas.toDataURL("image/png"));
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    setHasDrawn(false);
    onChange("");
  };

  // Vẽ trên khung ký toàn màn hình
  const startFullDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = fullCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.strokeStyle = "#0d47a1";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const { x, y } = getCoords(canvas, e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setFullIsDrawing(true);
    setFullHasDrawn(true);
  };

  const moveFullDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (!fullIsDrawing) return;
    const canvas = fullCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { x, y } = getCoords(canvas, e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endFullDraw = () => {
    if (!fullIsDrawing) return;
    setFullIsDrawing(false);
  };

  const clearFullCanvas = () => {
    const canvas = fullCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    setFullHasDrawn(false);
  };

  const handleConfirmFullscreen = () => {
    const canvas = fullCanvasRef.current;
    if (canvas && fullHasDrawn) {
      const dataUrl = canvas.toDataURL("image/png");
      setHasDrawn(false);
      onChange(dataUrl);
    }
    setIsFullscreen(false);
  };

  const isImageSignature = Boolean(value && !imgError && isValidSignatureDataUrl(value));

  return (
    <div>
      {isImageSignature && !hasDrawn ? (
        <div
          className="border rounded-3 bg-white p-2.5 text-center position-relative d-flex align-items-center justify-content-center"
          style={{ minHeight: `${Math.min(height, 170)}px` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={value || ""}
            alt="Chữ ký khách hàng"
            className="img-fluid"
            style={{ maxHeight: `${Math.min(height, 165)}px`, objectFit: "contain" }}
            onError={() => {
              setImgError(true);
              onChange("");
            }}
          />
          {!disabled && (
            <div className="position-absolute top-0 end-0 m-1.5 d-flex gap-1">
              <button
                type="button"
                className="btn btn-xs btn-outline-primary bg-white py-0.5 px-2 fw-semibold shadow-2xs"
                style={{ fontSize: "11px" }}
                onClick={() => {
                  setFullHasDrawn(false);
                  setIsFullscreen(true);
                }}
                title="Mở rộng toàn màn hình để ký lại"
              >
                <i className="fas fa-expand-arrows-alt me-1"></i>Ký phóng to
              </button>
              <button
                type="button"
                className="btn btn-xs btn-outline-danger bg-white py-0.5 px-2 fw-semibold shadow-2xs"
                style={{ fontSize: "11px" }}
                onClick={() => {
                  onChange("");
                }}
              >
                <i className="fas fa-redo me-1"></i>Ký lại
              </button>
            </div>
          )}
        </div>
      ) : disabled && !value ? (
        <div className="border rounded-3 bg-light p-4 text-center text-muted small fst-italic">
          <i className="fas fa-pen-nib text-secondary me-1"></i> Chưa có chữ ký khách hàng
        </div>
      ) : (
        <div
          ref={containerRef}
          className="position-relative border rounded-3 bg-white overflow-hidden"
          style={{ height: `${height}px` }}
        >
          {/* Đường kẻ mờ căn chữ ký */}
          <div
            className="position-absolute start-0 end-0 mx-4 border-bottom border-secondary-subtle"
            style={{
              bottom: "26%",
              borderBottomStyle: "dashed",
              pointerEvents: "none",
              opacity: 0.65,
            }}
          />

          <canvas
            ref={canvasRef}
            className="w-100 h-100 d-block"
            style={{
              touchAction: "none",
              cursor: disabled ? "not-allowed" : "crosshair",
            }}
            onMouseDown={startDraw}
            onMouseMove={moveDraw}
            onMouseUp={endDraw}
            onMouseLeave={endDraw}
            onTouchStart={startDraw}
            onTouchMove={moveDraw}
            onTouchEnd={endDraw}
          />

          {!hasDrawn && (
            <div
              className="position-absolute top-50 start-50 translate-middle text-muted small text-center px-3"
              style={{ pointerEvents: "none", opacity: 0.55 }}
            >
              <i className="fas fa-signature fs-4 d-block mb-1 opacity-50"></i>
              <div>Ký tên trực tiếp tại đây (Chuột / Cảm ứng)</div>
            </div>
          )}

          {!disabled && (
            <div className="position-absolute top-0 end-0 m-1.5 d-flex gap-1">
              <button
                type="button"
                className="btn btn-xs btn-outline-primary bg-white py-0.5 px-2 fw-semibold shadow-2xs"
                style={{ fontSize: "11px" }}
                onClick={() => {
                  setFullHasDrawn(false);
                  setIsFullscreen(true);
                }}
                title="Mở rộng toàn màn hình để khách hàng ký dễ dàng hơn"
              >
                <i className="fas fa-expand-arrows-alt me-1"></i>Mở rộng
              </button>
              {hasDrawn && (
                <button
                  type="button"
                  className="btn btn-xs btn-outline-danger bg-white py-0.5 px-2 fw-semibold shadow-2xs"
                  style={{ fontSize: "11px" }}
                  onClick={clearCanvas}
                >
                  <i className="fas fa-eraser me-1"></i>Xóa
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Overlay phóng to toàn màn hình để ký tên thoải mái */}
      {isFullscreen && !disabled && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 bg-white d-flex flex-column"
          style={{ zIndex: 2050 }}
        >
          <div className="d-flex justify-content-between align-items-center px-3 py-2.5 bg-primary text-white shadow-sm flex-shrink-0">
            <div className="fw-bold d-flex align-items-center gap-2">
              <i className="fas fa-pen-nib"></i>
              <span>Khách hàng ký xác nhận (Toàn màn hình)</span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-light py-0.5 px-2.5"
              onClick={() => setIsFullscreen(false)}
            >
              <i className="fas fa-times me-1"></i>Đóng
            </button>
          </div>

          <div
            ref={fullContainerRef}
            className="flex-grow-1 position-relative bg-light-subtle overflow-hidden m-2 border border-2 border-primary-subtle rounded-3 bg-white"
          >
            <div
              className="position-absolute start-0 end-0 mx-5 border-bottom border-secondary-subtle"
              style={{
                bottom: "24%",
                borderBottomStyle: "dashed",
                pointerEvents: "none",
                opacity: 0.7,
              }}
            />
            <canvas
              ref={fullCanvasRef}
              className="w-100 h-100 d-block"
              style={{ touchAction: "none", cursor: "crosshair" }}
              onMouseDown={startFullDraw}
              onMouseMove={moveFullDraw}
              onMouseUp={endFullDraw}
              onMouseLeave={endFullDraw}
              onTouchStart={startFullDraw}
              onTouchMove={moveFullDraw}
              onTouchEnd={endFullDraw}
            />
            {!fullHasDrawn && (
              <div
                className="position-absolute top-50 start-50 translate-middle text-muted text-center px-3"
                style={{ pointerEvents: "none", opacity: 0.5 }}
              >
                <i className="fas fa-signature fa-2x mb-2 d-block"></i>
                <div className="fw-semibold">Quý khách vui lòng ký tên trực tiếp lên vùng trống này</div>
                <div className="small mt-1">(Có thể xoay ngang điện thoại để vùng ký rộng hơn nữa)</div>
              </div>
            )}
          </div>

          <div
            className="d-flex justify-content-between align-items-center gap-2 px-3 py-2.5 bg-light border-top flex-shrink-0"
            style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))" }}
          >
            <button
              type="button"
              className="btn btn-outline-danger fw-semibold px-3"
              onClick={clearFullCanvas}
              disabled={!fullHasDrawn}
            >
              <i className="fas fa-eraser me-1"></i>Xóa ký lại
            </button>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary px-3"
                onClick={() => setIsFullscreen(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn btn-success fw-bold px-4"
                onClick={handleConfirmFullscreen}
                disabled={!fullHasDrawn}
              >
                <i className="fas fa-check me-1"></i>Xác nhận chữ ký
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default SignatureCanvas;
