"use client";

import React, { useState, useEffect, use } from "react";
import { toast } from "react-toastify";
import { TICKET_TYPE_LABELS } from "@/lib/labels";
import { formatLocationPath } from "@/lib/location";
import { exportElementToPdf } from "@/lib/pdfExport";
import { CompanyProfile, DEFAULT_COMPANY_PROFILE } from "@/lib/companyProfile";
import { isValidSignatureDataUrl } from "@/components/SignatureCanvas";

interface PrintEquipmentItem {
  id: string;
  code: string | null;
  serialNumber?: string | null;
  model: string;
  brand: string | null;
  currentCounter: number;
  locationNote: string | null;
  taskWorkType?: string;
  taskNote?: string;
  taskCounter?: number | null;
  branch?: { name: string } | null;
  building?: {
    name: string;
    branch?: { name: string };
  } | null;
  department?: {
    name: string;
    building?: {
      name: string;
      branch?: { name: string };
    };
  } | null;
}

interface TicketPrintData {
  id: string;
  code: string;
  type: string;
  status: string;
  priority: string;
  source: string;
  description: string;
  diagnosis: string | null;
  checkInAt: string | null;
  counterAtClose: number | null;
  customerSignature: string | null;
  createdAt: string;
  resolvedAt: string | null;
  customer: {
    id: string;
    code: string | null;
    name: string;
    phone: string;
    address: string;
    contactName: string | null;
    contactPhone: string | null;
  };
  equipment: PrintEquipmentItem | null;
  equipmentList?: PrintEquipmentItem[];
  assignee?: {
    id: string;
    name: string;
    phone: string | null;
  } | null;
  logs?: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: string;
  }[];
  partsUsed: {
    id: string;
    quantity: number;
    oldPartReturned: boolean;
    replacedAt: string;
    part: {
      partCode: string;
      name: string;
      unit: string;
    };
  }[];
  attachments?: {
    id: string;
    url: string;
    kind: string;
  }[];
}

const fmtDate = (d: string | null | undefined) => {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatEquipmentName = (eq: { brand?: string | null; model: string }) => {
  const brand = eq.brand?.trim();
  const model = eq.model?.trim() || "";
  if (!brand) return model;
  if (model.toLowerCase().startsWith(brand.toLowerCase())) return model;
  return `${brand} ${model}`;
};

function TicketPrintContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const id = resolvedParams.id;

  const [ticket, setTicket] = useState<TicketPrintData | null>(null);
  const [company, setCompany] = useState<CompanyProfile>(DEFAULT_COMPANY_PROFILE);
  const [workTypeLabels, setWorkTypeLabels] = useState<Record<string, string>>(() => ({
    ...TICKET_TYPE_LABELS,
  }));
  const [loading, setLoading] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const [res, compRes, wtRes] = await Promise.all([
          fetch(`/api/tickets/${id}`),
          fetch("/api/settings/company"),
          fetch("/api/tickets/work-types"),
        ]);
        if (!res.ok) throw new Error("Không thể tải thông tin phiếu kỹ thuật");
        const data = await res.json();
        setTicket(data);

        if (compRes.ok) {
          const compData = await compRes.json();
          if (compData.profile) setCompany(compData.profile);
        }
        if (wtRes.ok) {
          const wtData = await wtRes.json();
          if (Array.isArray(wtData.items)) {
            const nextLabels: Record<string, string> = { ...TICKET_TYPE_LABELS };
            for (const it of wtData.items) {
              nextLabels[it.code] = it.label;
            }
            setWorkTypeLabels(nextLabels);
          }
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "Lỗi tải dữ liệu");
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [id]);

  if (loading) {
    return (
      <div className="min-vh-100 d-flex justify-content-center align-items-center bg-white p-4">
        <div className="spinner-border text-primary me-2" role="status"></div>
        <span>Đang nạp mẫu in Biên bản nghiệm thu kỹ thuật...</span>
      </div>
    );
  }

  if (errorMsg || !ticket) {
    return (
      <div className="container py-5 text-center">
        <div className="alert alert-danger mb-3">{errorMsg || "Không tìm thấy phiếu"}</div>
        <button className="btn btn-secondary" onClick={() => window.close()}>
          Đóng cửa sổ
        </button>
      </div>
    );
  }

  // Vị trí lắp đặt (không có thì để trống)
  const locPath = ticket.equipment ? formatLocationPath(ticket.equipment) : "";
  const locationDetail = ticket.equipment
    ? [locPath, ticket.equipment.locationNote].filter(Boolean).join(" - ")
    : "";

  // Người liên hệ (không có thì để trống)
  const contactDisplay = [
    ticket.customer.contactName?.trim() || "",
    ticket.customer.contactPhone?.trim() ? `(${ticket.customer.contactPhone.trim()})` : "",
  ]
    .filter(Boolean)
    .join(" ");

  // Chỉ số Counter chốt (chỉ hiển thị nếu có giá trị > 0, không có thì để trống)
  const effectiveCounter =
    ticket.counterAtClose != null && ticket.counterAtClose > 0
      ? ticket.counterAtClose
      : ticket.equipment && ticket.equipment.currentCounter > 0
      ? ticket.equipment.currentCounter
      : null;

  // Phần KẾT QUẢ NGHIỆM THU TẠI CHỖ lấy từ Ghi chú hoàn thành của phiếu (nếu không có thì để trống)
  const completedLog = ticket.logs?.find((l) => l.toStatus === "COMPLETED");
  const rawCompletionNote = completedLog?.note?.trim() || "";
  const completionNote =
    rawCompletionNote && !rawCompletionNote.startsWith("Hoàn thành xử lý phiếu.")
      ? rawCompletionNote
      : "";

  const isMultiEquipment = Array.isArray(ticket.equipmentList) && ticket.equipmentList.length > 1;

  return (
    <div className="bg-light min-vh-100 py-3 print-bg-white">
      {/* Thanh công cụ khi xem trên màn hình (Sẽ ẩn khi in) */}
      <div className="container no-print mb-3 px-2 px-md-3">
        <div className="card shadow-sm border-0 p-2.5 p-md-3 bg-white d-flex flex-wrap flex-row justify-content-between align-items-center gap-2">
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-sm btn-primary fw-bold d-flex align-items-center gap-1.5 shadow-sm px-3 py-1.5"
              onClick={() => window.print()}
            >
              <i className="fas fa-print"></i>
              <span>In Biên Bản</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-success fw-bold d-flex align-items-center gap-1.5 shadow-sm text-white px-3 py-1.5"
              disabled={downloadingPdf}
              onClick={async () => {
                setDownloadingPdf(true);
                try {
                  await exportElementToPdf("ticket-print-content", `Bien_ban_${ticket.code}.pdf`);
                  toast.success("Xuất file PDF thành công!");
                } catch (err: unknown) {
                  console.error("[Print PDF Error]:", err);
                  toast.error(
                    "Trình duyệt không hỗ trợ tải PDF trực tiếp. Vui lòng bấm 'In Biên Bản' → chọn 'Lưu thành PDF'."
                  );
                } finally {
                  setDownloadingPdf(false);
                }
              }}
            >
              <i className={`fas ${downloadingPdf ? "fa-spinner fa-spin" : "fa-file-pdf"}`}></i>
              <span>{downloadingPdf ? "Đang tạo PDF..." : "Tải / Chia sẻ PDF"}</span>
            </button>
            <span className="text-muted small ms-2 d-none d-md-inline">
              Khổ giấy: <strong>A4</strong>, Tỷ lệ: <strong>Mặc định (100%)</strong>
            </span>
          </div>
          <div className="d-flex gap-2 ms-auto">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  window.close();
                }
              }}
            >
              <i className="fas fa-times me-1"></i> Đóng
            </button>
          </div>
        </div>
      </div>

      {/* TỜ IN KHỔ A4 CHUẨN */}
      <div id="ticket-print-content" className="a4-document-container mx-auto bg-white p-3 p-md-5 shadow rounded border">
        {/* Header Công ty & Tiêu đề */}
        <div className="row border-bottom pb-3 mb-4 align-items-start">
          <div className="col-7">
            <div className="d-flex align-items-center gap-2 mb-1">
              <div className="bg-dark text-white rounded p-1 px-2 fw-bold" style={{ fontSize: "14px", letterSpacing: "1px" }}>
                {company.shortName || "OFFICEOPS"}
              </div>
              <div className="fw-bold text-dark text-uppercase" style={{ fontSize: "13px" }}>
                {company.companyName}
              </div>
            </div>
            <div className="small text-muted" style={{ fontSize: "11px" }}>
              {company.address && <div>Địa chỉ: {company.address}</div>}
              {(company.hotline || company.email) && (
                <div>
                  {company.hotline ? `Hotline Kỹ thuật: ${company.hotline}` : ""}
                  {company.hotline && company.email ? " | " : ""}
                  {company.email ? `Email: ${company.email}` : ""}
                </div>
              )}
            </div>
          </div>
          <div className="col-5 text-end">
            <div className="fw-bold font-monospace text-primary fs-5 mb-0">{ticket.code}</div>
            <div className="small text-muted" style={{ fontSize: "11px" }}>
              Loại phiếu: <strong>{workTypeLabels[ticket.type] || ticket.type}</strong>
            </div>
            <div className="small text-muted" style={{ fontSize: "11px" }}>
              Ngày tạo: {fmtDate(ticket.createdAt)}
            </div>
          </div>
        </div>

        {/* Tiêu đề chính */}
        <div className="text-center my-4">
          <h4 className="fw-bold text-uppercase mb-1" style={{ letterSpacing: "1px" }}>
            BIÊN BẢN NGHIỆM THU KỸ THUẬT &amp; BÀN GIAO
          </h4>
          <div className="text-muted small fst-italic">
            (Kèm theo Phiếu kỹ thuật số: {ticket.code})
          </div>
        </div>

        {/* Khối I: Thông tin Khách hàng & Thiết bị */}
        <div className="section-block mb-4">
          <div className="section-title fw-bold text-uppercase border-bottom pb-1 mb-2 d-flex align-items-center gap-2" style={{ fontSize: "13px" }}>
            <span className="badge bg-dark rounded-pill">I</span>
            <span>THÔNG TIN KHÁCH HÀNG &amp; THIẾT BỊ VĂN PHÒNG</span>
          </div>
          <div className="row g-2 small">
            <div className="col-6">
              <table className="table table-sm table-borderless mb-0">
                <tbody>
                  <tr>
                    <td className="text-muted text-nowrap" style={{ width: "120px" }}>Đơn vị sử dụng:</td>
                    <td className="fw-bold">{ticket.customer.name || ""}</td>
                  </tr>
                  <tr>
                    <td className="text-muted">Địa chỉ:</td>
                    <td>{ticket.customer.address || ""}</td>
                  </tr>
                  <tr>
                    <td className="text-muted">Người liên hệ:</td>
                    <td>{contactDisplay}</td>
                  </tr>
                  <tr>
                    <td className="text-muted">Vị trí đặt máy:</td>
                    <td>{locationDetail}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="col-6">
              <table className="table table-sm table-borderless mb-0">
                <tbody>
                  {isMultiEquipment ? (
                    <tr>
                      <td className="text-muted text-nowrap" style={{ width: "130px" }}>Phân loại phiếu:</td>
                      <td className="fw-bold text-dark">
                        Phiếu máy ({ticket.equipmentList!.length} thiết bị)
                      </td>
                    </tr>
                  ) : ticket.equipment ? (
                    <>
                      <tr>
                        <td className="text-muted text-nowrap" style={{ width: "130px" }}>Dòng máy (Model):</td>
                        <td className="fw-bold text-dark">{formatEquipmentName(ticket.equipment)}</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Số Serial (SN):</td>
                        <td className="font-monospace fw-bold">{ticket.equipment.serialNumber || ""}</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Mã quản lý máy:</td>
                        <td>{ticket.equipment.code || ""}</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Chỉ số Counter chốt:</td>
                        <td className="fw-bold text-primary">
                          {effectiveCounter !== null ? `${effectiveCounter.toLocaleString("vi-VN")} bản in` : ""}
                        </td>
                      </tr>
                    </>
                  ) : (
                    <>
                      <tr>
                        <td className="text-muted text-nowrap" style={{ width: "130px" }}>Phân loại phiếu:</td>
                        <td className="fw-bold text-dark">Phiếu dịch vụ</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Thiết bị:</td>
                        <td></td>
                      </tr>
                      <tr>
                        <td className="text-muted">Số Serial (SN):</td>
                        <td></td>
                      </tr>
                      <tr>
                        <td className="text-muted">Chỉ số Counter chốt:</td>
                        <td></td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Nếu là phiếu nhiều máy: in bảng danh sách thiết bị rõ ràng */}
          {isMultiEquipment && (
            <div className="mt-2">
              <table className="table table-sm table-bordered small mb-0">
                <thead className="table-light">
                  <tr className="text-center">
                    <th style={{ width: "36px" }}>STT</th>
                    <th>Thiết bị (Model)</th>
                    <th style={{ width: "130px" }}>Số Serial (SN)</th>
                    <th style={{ width: "115px" }}>Loại công việc</th>
                    <th>Nội dung riêng</th>
                    <th style={{ width: "90px" }}>Counter</th>
                  </tr>
                </thead>
                <tbody>
                  {ticket.equipmentList!.map((eq, idx) => {
                    const wt = eq.taskWorkType || ticket.type;
                    const eqCounter =
                      eq.taskCounter != null && eq.taskCounter > 0
                        ? eq.taskCounter
                        : eq.currentCounter > 0
                        ? eq.currentCounter
                        : null;
                    return (
                      <tr key={eq.id}>
                        <td className="text-center">{idx + 1}</td>
                        <td className="fw-semibold">{formatEquipmentName(eq)}</td>
                        <td className="font-monospace text-center">{eq.serialNumber || ""}</td>
                        <td className="text-center">{workTypeLabels[wt] || wt}</td>
                        <td>{eq.taskNote || ""}</td>
                        <td className="text-end font-monospace">
                          {eqCounter !== null ? eqCounter.toLocaleString("vi-VN") : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Khối II: Nội dung công việc thực hiện */}
        <div className="section-block mb-4">
          <div className="section-title fw-bold text-uppercase border-bottom pb-1 mb-2 d-flex align-items-center gap-2" style={{ fontSize: "13px" }}>
            <span className="badge bg-dark rounded-pill">II</span>
            <span>NỘI DUNG YÊU CẦU &amp; KẾT QUẢ XỬ LÝ KỸ THUẬT</span>
          </div>
          <div className="border rounded p-3 bg-light small mb-2">
            <div className="mb-2">
              <span className="text-muted fw-semibold">1. Hiện tượng / Yêu cầu ban đầu:</span>
              <div className="ms-3 mt-1 fw-medium text-dark" style={{ whiteSpace: "pre-wrap", minHeight: "20px" }}>
                {ticket.description || ""}
              </div>
            </div>
            <div>
              <span className="text-muted fw-semibold">2. Kết quả khảo sát &amp; Biện pháp khắc phục của Kỹ thuật viên:</span>
              <div className="ms-3 mt-1 text-dark" style={{ whiteSpace: "pre-wrap", minHeight: "24px" }}>
                {ticket.diagnosis?.trim() ? (
                  <span className="fw-medium">{ticket.diagnosis.trim()}</span>
                ) : (
                  ""
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Khối III: Linh kiện & Vật tư đã thay thế */}
        <div className="section-block mb-4">
          <div className="section-title fw-bold text-uppercase border-bottom pb-1 mb-2 d-flex align-items-center gap-2" style={{ fontSize: "13px" }}>
            <span className="badge bg-dark rounded-pill">III</span>
            <span>DANH MỤC LINH KIỆN &amp; VẬT TƯ THAY THẾ</span>
          </div>
          {ticket.partsUsed.length > 0 ? (
            <table className="table table-sm table-bordered small mb-0">
              <thead className="table-secondary">
                <tr className="text-center">
                  <th style={{ width: "40px" }}>STT</th>
                  <th>Tên Linh Kiện / Vật Tư</th>
                  <th style={{ width: "130px" }}>Mã Vật Tư</th>
                  <th style={{ width: "70px" }}>ĐVT</th>
                  <th style={{ width: "80px" }}>Số Lượng</th>
                  <th style={{ width: "140px" }}>Thu hồi linh kiện cũ</th>
                </tr>
              </thead>
              <tbody>
                {ticket.partsUsed.map((p, idx) => (
                  <tr key={p.id}>
                    <td className="text-center">{idx + 1}</td>
                    <td className="fw-bold">{p.part.name}</td>
                    <td className="font-monospace text-center">{p.part.partCode}</td>
                    <td className="text-center">{p.part.unit}</td>
                    <td className="text-center fw-bold">{p.quantity}</td>
                    <td className="text-center">
                      {p.oldPartReturned ? (
                        <span className="text-success fw-bold">✓ Đã thu hồi</span>
                      ) : (
                        <span className="text-muted">Không thu hồi</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="border rounded p-2 bg-light small" style={{ minHeight: "36px" }}></div>
          )}
        </div>

        {/* Khối IV: Kết quả nghiệm thu tại chỗ (Ghi chú hoàn thành) */}
        <div className="section-block mb-4 small">
          <div className="section-title fw-bold text-uppercase border-bottom pb-1 mb-2 d-flex align-items-center gap-2" style={{ fontSize: "13px" }}>
            <span className="badge bg-dark rounded-pill">IV</span>
            <span>KẾT QUẢ NGHIỆM THU TẠI CHỖ</span>
          </div>
          <div
            className="border rounded p-3 bg-light text-dark"
            style={{ whiteSpace: "pre-wrap", minHeight: "52px" }}
          >
            {completionNote}
          </div>
        </div>

        {/* Khối V: Chữ ký xác nhận */}
        <div className="section-block mt-5 pt-3">
          <div className="row text-center">
            {/* Đại diện Kỹ thuật viên */}
            <div className="col-6">
              <div className="fw-bold text-uppercase mb-1" style={{ fontSize: "13px" }}>
                KỸ THUẬT VIÊN PHỤ TRÁCH
              </div>
              <div className="text-muted small fst-italic mb-5">(Ký và ghi rõ họ tên)</div>
              <div className="mt-4 pt-4">
                <div className="fw-bold text-dark fs-6">
                  {ticket.assignee?.name || ""}
                </div>
                {ticket.assignee?.phone && (
                  <div className="text-muted small">SĐT: {ticket.assignee.phone}</div>
                )}
              </div>
            </div>

            {/* Đại diện Khách hàng */}
            <div className="col-6">
              <div className="fw-bold text-uppercase mb-1" style={{ fontSize: "13px" }}>
                ĐẠI DIỆN KHÁCH HÀNG NGHIỆM THU
              </div>
              <div className="text-muted small fst-italic mb-2">(Ký và xác nhận chất lượng dịch vụ)</div>

              {/* Nếu có chữ ký số điện tử của khách hàng */}
              {ticket.customerSignature && isValidSignatureDataUrl(ticket.customerSignature) ? (
                <div className="my-2 d-flex flex-column align-items-center">
                  <div className="border rounded bg-white p-1 shadow-sm d-inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ticket.customerSignature}
                      alt="Chữ ký khách hàng"
                      style={{ maxHeight: 85, maxWidth: 220, objectFit: "contain" }}
                    />
                  </div>
                  <div className="badge bg-success-subtle text-success small mt-1">
                    ✓ Đã ký xác nhận điện tử
                  </div>
                </div>
              ) : (
                <div className="mt-5 pt-4">
                  <div className="text-muted small fst-italic">...................................................</div>
                </div>
              )}

              <div className="mt-3">
                <div className="fw-bold text-dark">
                  {ticket.customer.contactName || ticket.customer.name || ""}
                </div>
                {ticket.resolvedAt && (
                  <div className="text-muted small">
                    Thời gian: {fmtDate(ticket.resolvedAt)}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer ghi chú nhỏ */}
        <div className="text-center text-muted small mt-5 pt-4 border-top" style={{ fontSize: "10px" }}>
          Biên bản này được lập thành 02 bản có giá trị pháp lý như nhau, mỗi bên giữ 01 bản để làm căn cứ theo dõi và quyết toán hợp đồng.
        </div>
      </div>

      {/* CSS dành riêng cho In ấn Khổ A4 */}
      <style jsx global>{`
        @media screen {
          .a4-document-container {
            max-width: 820px;
            min-height: 1100px;
          }
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm 15mm 12mm 15mm;
          }

          body {
            background-color: #ffffff !important;
            color: #000000 !important;
            font-size: 12pt;
          }

          .no-print {
            display: none !important;
          }

          .print-bg-white {
            background-color: transparent !important;
            padding: 0 !important;
          }

          .a4-document-container {
            max-width: 100% !important;
            width: 100% !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }

          /* Tránh ngắt trang giữa chừng các khối */
          .section-block {
            page-break-inside: avoid;
          }
        }
      `}</style>
    </div>
  );
}

export default function TicketPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <React.Suspense
      fallback={
        <div className="min-vh-100 d-flex justify-content-center align-items-center bg-white p-4">
          <div className="spinner-border text-primary me-2" role="status"></div>
          <span>Đang nạp mẫu in Biên bản nghiệm thu kỹ thuật...</span>
        </div>
      }
    >
      <TicketPrintContent params={params} />
    </React.Suspense>
  );
}
