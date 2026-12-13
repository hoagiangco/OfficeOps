/**
 * Xuất phần tử HTML sang file PDF (.pdf) chuẩn A4
 * Tối ưu cho cả Desktop lẫn Mobile (iOS Safari, Android Chrome, PWA/WebView)
 */

function isMobileDevice(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    window.innerWidth < 768
  );
}

function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/**
 * Chuẩn hóa màu hiện đại (oklch / oklab / lab / color-mix) trong DOM clone
 * để tránh html2canvas bản cũ văng lỗi parse color trên trình duyệt mới (Tailwind v4 / Bootstrap 5.3)
 */
function sanitizeUnsupportedColors(root: HTMLElement) {
  const unsupportedPattern = /(oklch|oklab|\blab\(|\blch\(|color-mix)/i;
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];

  for (const el of elements) {
    try {
      const cs = window.getComputedStyle(el);
      if (unsupportedPattern.test(cs.color)) {
        el.style.color = "#212529";
      }
      if (unsupportedPattern.test(cs.backgroundColor)) {
        el.style.backgroundColor = "transparent";
      }
      if (unsupportedPattern.test(cs.borderColor)) {
        el.style.borderColor = "#dee2e6";
      }
      if (unsupportedPattern.test(cs.boxShadow)) {
        el.style.boxShadow = "none";
      }
    } catch {
      // Bỏ qua phần tử không đọc được computedStyle
    }
  }
}

export async function exportElementToPdf(
  element: HTMLElement | string,
  filename: string
): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const targetElement =
    typeof element === "string" ? document.getElementById(element) : element;
  if (!targetElement) {
    console.error("Không tìm thấy phần tử DOM để xuất PDF:", element);
    return false;
  }

  const isMobile = isMobileDevice();
  const isIOS = isIOSDevice();
  const cleanFilename = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;

  // Tạo khung clone chuẩn khổ A4 (794px) ngoài màn hình để trên điện thoại 360px vẫn xuất ra tờ A4 đẹp, không bị bóp méo
  const wrapper = document.createElement("div");
  wrapper.style.position = "fixed";
  wrapper.style.left = "-10000px";
  wrapper.style.top = "0";
  wrapper.style.width = "794px";
  wrapper.style.backgroundColor = "#ffffff";
  wrapper.style.zIndex = "-1";
  wrapper.style.pointerEvents = "none";

  const cloned = targetElement.cloneNode(true) as HTMLElement;
  cloned.style.width = "794px";
  cloned.style.maxWidth = "794px";
  cloned.style.minHeight = "auto";
  cloned.style.margin = "0";
  cloned.style.padding = "28px 32px";
  cloned.style.boxShadow = "none";
  cloned.style.border = "none";
  cloned.style.borderRadius = "0";
  cloned.style.backgroundColor = "#ffffff";

  wrapper.appendChild(cloned);
  document.body.appendChild(wrapper);

  try {
    // Dynamic import html2pdf.js để tránh lỗi SSR
    const html2pdfModule = await import("html2pdf.js");
    const html2pdf = html2pdfModule.default || html2pdfModule;

    // Trên mobile giảm scale còn 1.5 để không vượt giới hạn bộ nhớ canvas của Safari/Chrome Mobile
    const opt = {
      margin: [8, 8, 8, 8] as [number, number, number, number],
      filename: cleanFilename,
      image: { type: "jpeg" as const, quality: 0.95 },
      html2canvas: {
        scale: isMobile ? 1.5 : 2,
        useCORS: true,
        allowTaint: true,
        letterRendering: true,
        logging: false,
        windowWidth: 820,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: "#ffffff",
        onclone: (clonedDoc: Document) => {
          const clonedRoot = clonedDoc.body;
          if (clonedRoot) {
            sanitizeUnsupportedColors(clonedRoot);
          }
        },
      },
      jsPDF: {
        unit: "mm",
        format: "a4",
        orientation: "portrait" as const,
        compress: true,
      },
      pagebreak: { mode: ["css", "legacy"] },
    };

    // Xuất ra Blob thay vì gọi .save() trực tiếp để kiểm soát tốt tải file / chia sẻ trên Mobile
    const worker = html2pdf().set(opt).from(cloned);
    const pdfBlob: Blob = await worker.outputPdf("blob");

    if (!pdfBlob || pdfBlob.size === 0) {
      throw new Error("File PDF kết xuất bị rỗng");
    }

    // 1. Trên Mobile: ưu tiên Web Share API nếu trình duyệt hỗ trợ chia sẻ file (Lưu vào Tệp / gửi Zalo / In AirPrint)
    if (isMobile && typeof navigator !== "undefined" && typeof File !== "undefined") {
      try {
        const pdfFile = new File([pdfBlob], cleanFilename, { type: "application/pdf" });
        if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
          await navigator.share({
            files: [pdfFile],
            title: cleanFilename,
          });
          return true;
        }
      } catch (shareErr: unknown) {
        // Nếu người dùng chủ động bấm Hủy bảng chia sẻ thì coi như đã hoàn tất, không báo lỗi
        if (shareErr instanceof Error && shareErr.name === "AbortError") {
          return true;
        }
        // Các lỗi khác (ví dụ mất user gesture) sẽ tự động rơi xuống cách tải trực tiếp bên dưới
      }
    }

    // 2. Tạo Blob URL tải xuống trực tiếp
    const blobUrl = URL.createObjectURL(pdfBlob);

    if (isIOS) {
      // iOS Safari thường chặn <a download> sau tác vụ async -> mở trực tiếp PDF để người dùng xem / Lưu / Chia sẻ
      const opened = window.open(blobUrl, "_blank");
      if (!opened) {
        window.location.href = blobUrl;
      }
    } else {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = cleanFilename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }

    // Giải phóng bộ nhớ Blob sau 60 giây
    setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 60_000);

    return true;
  } catch (error) {
    console.error("Lỗi trong quá trình xuất PDF:", error);
    throw error;
  } finally {
    if (wrapper.parentNode) {
      wrapper.parentNode.removeChild(wrapper);
    }
  }
}
