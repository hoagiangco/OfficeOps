"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { SignatureCanvas } from "@/components/SignatureCanvas";
import { InfiniteScrollSentinel } from "@/components/InfiniteScrollSentinel";
import { Loading } from "@/components/Loading";
import { CameraQRScanner } from "@/components/CameraQRScanner";
import FileManager from "@/components/FileManager";
import {
  STATUS_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_TYPE_LABELS,
} from "@/lib/labels";
import { ROLE_LABELS, type Role, can } from "@/lib/rbac";
import { getDirectionsUrl } from "@/lib/location";
import { ChangePasswordModal } from "@/components/ChangePasswordModal";
import { OfflineSyncManager } from "@/components/tech/OfflineSyncManager";
import { enqueueAction } from "@/lib/offlineQueue";
import { MeterOcrModal } from "@/components/ocr/MeterOcrModal";
import {
  clearClientAuthMeta,
  performClientLogout,
  saveClientAuthMeta,
} from "@/lib/clientAuth";

interface TechTicketAttachment {
  id: string;
  url: string;
  kind: string;
  createdAt: string;
}

interface TechTicketsCacheEntry {
  items: TechTicket[];
  total: number;
  page: number;
  hasMore: boolean;
  timestamp: number;
}

const TECH_FILTER_CACHE_TTL_MS = 15000;
const TECH_FILTER_CACHE_MAX_ENTRIES = 20;

interface TechTicket {
  id: string;
  code: string;
  assigneeId?: string | null;
  assignee?: { id: string; name: string } | null;
  type: string;
  status: string;
  priority: string;
  description: string;
  diagnosis: string | null;
  checkInAt: string | null;
  checkInLat: number | null;
  checkInLng: number | null;
  counterAtClose: number | null;
  customerSignature: string | null;
  slaDueAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
  customer: {
    id: string;
    name: string;
    phone: string;
    address: string;
    latitude?: number | null;
    longitude?: number | null;
  };
  equipment?: {
    id: string;
    serialNumber?: string | null;
    model: string;
    brand: string | null;
    status: string;
    currentCounter: number;
    locationNote: string | null;
    department?: {
      name: string;
      building?: {
        name: string;
        branch?: { name: string };
      };
    } | null;
  } | null;
  equipmentIds?: string[];
  equipmentList?: Array<{
    id: string;
    serialNumber?: string | null;
    model: string;
    brand: string | null;
    status: string;
    currentCounter: number;
    locationNote: string | null;
    taskWorkType?: string;
    taskNote?: string;
    taskCounter?: number | null;
    department?: {
      name: string;
      building?: {
        name: string;
        branch?: { name: string };
      };
    } | null;
  }>;
  attachments?: TechTicketAttachment[];
}

interface PartItem {
  id: string;
  partCode: string;
  name: string;
  unit: string;
  currentQuantity?: number;
  totalQuantity?: number;
}

interface UserProfile {
  userId: string;
  name: string;
  role: string;
  email: string;
  phone?: string | null;
  region?: string | null;
  skills?: string[];
  permissions?: Record<string, boolean>;
}

interface EquipmentHistoryData {
  id: string;
  code: string | null;
  serialNumber?: string | null;
  model: string;
  brand: string | null;
  status: string;
  currentCounter: number;
  qrCode: string;
  healthScore: number;
  locationNote: string | null;
  installedAt: string | null;
  warrantyUntil: string | null;
  notes: string | null;
  customer?: { id: string; name: string; phone: string; address: string } | null;
  department?: {
    id: string;
    name: string;
    building?: {
      id: string;
      name: string;
      branch?: { id: string; name: string };
    };
  } | null;
  tickets: Array<{
    id: string;
    code: string;
    type: string;
    status: string;
    priority: string;
    description: string;
    diagnosis: string | null;
    counterAtClose: number | null;
    createdAt: string;
    resolvedAt: string | null;
    assignee?: { id: string; name: string; phone?: string | null } | null;
    partsUsed: Array<{
      id: string;
      quantity: number;
      replacedAt: string;
      oldPartReturned: boolean;
      part: { id: string; name: string; partCode: string; unit: string };
    }>;
  }>;
  partHistory: Array<{
    id: string;
    quantity: number;
    replacedAt: string;
    oldPartReturned: boolean;
    ticket?: { id: string; code: string } | null;
    part: { id: string; name: string; partCode: string; unit: string };
  }>;
  meterLogs: Array<{
    id: string;
    counterValue: number;
    logDate: string;
    source: string;
    status?: string;
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    changedAt: string;
  }>;
}

interface EquipmentLookup {
  id: string;
  serialNumber?: string | null;
  model: string;
  brand: string | null;
  status: string;
  currentCounter: number;
  qrCode: string;
  healthScore: number;
  customer?: { id: string; name: string; phone: string; address: string } | null;
  department?: {
    name: string;
    building?: { name: string; branch?: { name: string } };
  } | null;
}

const formatCompactDateTime = (dStr?: string | null): string => {
  if (!dStr) return "";
  const d = new Date(dStr);
  if (isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${time} ${day}/${month}`;
};

const formatCompactDateOnly = (dStr?: string | null): string => {
  if (!dStr) return "";
  const d = new Date(dStr);
  if (isNaN(d.getTime())) return "";
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
};

const formatMilestoneDate = (dStr?: string | null): string => {
  if (!dStr) return "-";
  const d = new Date(dStr);
  if (isNaN(d.getTime())) return "-";
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
};

export default function TechMobilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<"jobs" | "parts" | "profile">("jobs");
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Danh sách công việc (Cuộn tải dần 20 phiếu/lượt)
  const [tickets, setTickets] = useState<TechTicket[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalMatching, setTotalMatching] = useState(0);
  const [allScopeTotal, setAllScopeTotal] = useState<number | null>(null);
  const [serverStats, setServerStats] = useState({
    total: 0,
    active: 0,
    urgent: 0,
    techInProgress: 0,
    completed: 0,
  });
  const partsLoadedRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const filterCacheRef = useRef<Map<string, TechTicketsCacheEntry>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const statsLoadedScopeRef = useRef<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ACTIVE_ALL");
  const [scopeFilter, setScopeFilter] = useState<"all" | "mine">("all");
  const [currentTime, setCurrentTime] = useState<number>(0);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setCurrentTime(Date.now());
    }, 0);
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 60000);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, []);

  // Xử lý chi tiết Ticket được chọn
  const [selectedTicket, setSelectedTicket] = useState<TechTicket | null>(null);
  const [actionStep, setActionStep] = useState<"detail" | "checkin" | "parts" | "complete">("detail");

  // Form xử lý ticket
  const [diagnosis, setDiagnosis] = useState("");
  const [newCounter, setNewCounter] = useState<number | "">("");
  const [meterSource, setMeterSource] = useState<"TECH" | "OCR">("TECH");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const [closingNote, setClosingNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showTechMediaPicker, setShowTechMediaPicker] = useState(false);
  const [techMediaKind, setTechMediaKind] = useState<"PHOTO" | "COUNTER_PHOTO">("PHOTO");
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [ocrTargetImage, setOcrTargetImage] = useState<string | null>(null);

  // Đề xuất linh kiện
  const [parts, setParts] = useState<PartItem[]>([]);
  const [partSearch, setPartSearch] = useState("");
  const [selectedPartId, setSelectedPartId] = useState("");
  const [partQty, setPartQty] = useState(1);
  const [requestReason, setRequestReason] = useState("");
  const [submittingPart, setSubmittingPart] = useState(false);

  // Tra cứu mã QR
  const [showQRModal, setShowQRModal] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [qrQuery, setQrQuery] = useState("");
  const [qrResult, setQrResult] = useState<EquipmentLookup | null>(null);
  const [qrSearching, setQrSearching] = useState(false);

  // Tạo nhanh ticket từ tra cứu QR
  const [showQuickTicket, setShowQuickTicket] = useState(false);
  const [quickTicketType, setQuickTicketType] = useState("REPAIR");
  const [quickTicketPriority, setQuickTicketPriority] = useState("NORMAL");
  const [quickTicketDesc, setQuickTicketDesc] = useState("");

  // Lịch sử thiết bị
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [equipmentHistory, setEquipmentHistory] = useState<EquipmentHistoryData | null>(null);
  const [historyActiveTab, setHistoryActiveTab] = useState<"tickets" | "parts" | "meter" | "status">("tickets");

  const isSelectedCompleted = selectedTicket?.status === "COMPLETED";
  const isSuperAdmin = profile?.role === "SUPER_ADMIN";
  const isSelectedLocked = isSelectedCompleted && !isSuperAdmin;

  // Mở lại phiếu đã hoàn thành
  const [showReopenBox, setShowReopenBox] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [reopening, setReopening] = useState(false);

  const canReopenTicket = useMemo(() => {
    if (!profile) return false;
    if (["SUPER_ADMIN", "ADMIN", "DISPATCHER"].includes(profile.role)) return true;
    if (profile.permissions) {
      return Boolean(profile.permissions["ticket:assign"] || profile.permissions["ticket:cancel"]);
    }
    return false;
  }, [profile]);

  const hasEquipmentHistoryPerm = useMemo(() => {
    if (!profile) return false;
    if (profile.role === "SUPER_ADMIN") return true;
    if (profile.permissions && typeof profile.permissions["equipment:history"] === "boolean") {
      return profile.permissions["equipment:history"];
    }
    return can(profile.role as Role, "equipment:history");
  }, [profile]);

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    if (!q) return parts;
    return parts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.partCode.toLowerCase().includes(q)
    );
  }, [parts, partSearch]);

  const signatureRef = useRef<HTMLDivElement | null>(null);

  // Tải thông tin tài khoản
  useEffect(() => {
    fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((res) => {
        if (!res.ok) throw new Error("Chưa đăng nhập");
        return res.json();
      })
      .then((data) => {
        setProfile(data);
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
      })
      .catch(() => {
        clearClientAuthMeta(false);
        router.replace("/login?expired=1");
      });
  }, [router]);

  // Quyền: Quản lý / Giám đốc / Điều phối được xem toàn bộ; KTV chỉ xem việc được phân công
  const isManager =
    profile?.role === "SUPER_ADMIN" ||
    profile?.role === "ADMIN" ||
    profile?.role === "DISPATCHER";

  const currentScopeKey = `${isManager ? scopeFilter : "tech"}:${profile?.userId || ""}`;
  const currentFilterKey = JSON.stringify({ st: statusFilter, sc: currentScopeKey });

  // Tải danh sách ticket theo từng trang (20 phiếu/lượt - hỗ trợ cuộn tải dần)
  const fetchTicketsPage = useCallback(
    async (targetPage: number, append: boolean, options?: { force?: boolean }) => {
      const seq = ++fetchSeqRef.current;
      let signal: AbortSignal | undefined;

      if (!append) {
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        signal = controller.signal;

        const cached = !options?.force ? filterCacheRef.current.get(currentFilterKey) : undefined;
        if (cached) {
          setTickets(cached.items);
          setPage(cached.page);
          setTotalMatching(cached.total);
          setHasMore(cached.hasMore);
          setLoading(false);
          if (
            Date.now() - cached.timestamp < TECH_FILTER_CACHE_TTL_MS &&
            statsLoadedScopeRef.current === currentScopeKey
          ) {
            setIsRefreshing(false);
            return;
          }
          setIsRefreshing(true);
        } else if (!hasLoadedOnceRef.current) {
          setLoading(true);
        } else {
          setIsRefreshing(true);
        }
      } else {
        setLoadingMore(true);
      }

      const needStats =
        !append && (Boolean(options?.force) || statsLoadedScopeRef.current !== currentScopeKey);

      try {
        const sp = new URLSearchParams();
        sp.set("paginated", "1");
        sp.set("page", String(targetPage));
        sp.set("pageSize", "20");
        if (!needStats) sp.set("includeStats", "0");

        if (statusFilter === "URGENT") {
          sp.set("status", "URGENT_ACTIVE");
        } else if (statusFilter === "IN_PROGRESS") {
          sp.set("status", "TECH_IN_PROGRESS");
        } else if (statusFilter && statusFilter !== "ALL") {
          sp.set("status", statusFilter);
        }

        if (isManager && scopeFilter === "mine" && profile?.userId) {
          sp.set("assigneeId", profile.userId);
        }

        const res = await fetch(`/api/tickets?${sp.toString()}`, signal ? { signal } : undefined);
        if (seq !== fetchSeqRef.current) return;
        if (res.ok) {
          const data = await res.json();
          if (seq !== fetchSeqRef.current) return;
          const items: TechTicket[] = Array.isArray(data) ? data : data.items || [];
          const nextTotal = typeof data.total === "number" ? data.total : items.length;
          const nextHasMore = Boolean(data.hasMore);

          if (append) {
            const existingEntry = filterCacheRef.current.get(currentFilterKey);
            if (existingEntry) {
              const mergedMap = new Map<string, TechTicket>();
              for (const item of existingEntry.items) mergedMap.set(item.id, item);
              for (const item of items) mergedMap.set(item.id, item);
              filterCacheRef.current.set(currentFilterKey, {
                items: Array.from(mergedMap.values()),
                total: nextTotal,
                page: targetPage,
                hasMore: nextHasMore,
                timestamp: Date.now(),
              });
            }

            setTickets((prev) => {
              const merged = new Map<string, TechTicket>();
              for (const item of prev) merged.set(item.id, item);
              for (const item of items) merged.set(item.id, item);
              return Array.from(merged.values());
            });
          } else {
            if (
              !filterCacheRef.current.has(currentFilterKey) &&
              filterCacheRef.current.size >= TECH_FILTER_CACHE_MAX_ENTRIES
            ) {
              const firstKey = filterCacheRef.current.keys().next().value;
              if (firstKey !== undefined) {
                filterCacheRef.current.delete(firstKey);
              }
            }
            filterCacheRef.current.set(currentFilterKey, {
              items,
              total: nextTotal,
              page: targetPage,
              hasMore: nextHasMore,
              timestamp: Date.now(),
            });
            setTickets(items);
          }

          hasLoadedOnceRef.current = true;
          setPage(targetPage);
          setTotalMatching(nextTotal);
          setHasMore(nextHasMore);
          if (data.stats) {
            statsLoadedScopeRef.current = currentScopeKey;
            const nextStatsTotal = data.stats.total ?? 0;
            if (scopeFilter === "all") {
              setAllScopeTotal(nextStatsTotal);
            }
            setServerStats({
              total: nextStatsTotal,
              active: data.stats.active ?? 0,
              urgent: data.stats.urgent ?? 0,
              techInProgress: data.stats.techInProgress ?? 0,
              completed: data.stats.completed ?? 0,
            });
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof Error && err.name === "AbortError") return;
        if (seq === fetchSeqRef.current) {
          toast.error("Không thể tải danh sách công việc");
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [currentFilterKey, currentScopeKey, statusFilter, scopeFilter, isManager, profile?.userId]
  );

  const loadTickets = useCallback(async () => {
    filterCacheRef.current.clear();
    statsLoadedScopeRef.current = null;
    await fetchTicketsPage(1, false, { force: true });
  }, [fetchTicketsPage]);

  const handleLoadMoreTickets = useCallback(() => {
    if (loading || isRefreshing || loadingMore || !hasMore) return;
    fetchTicketsPage(page + 1, true);
  }, [loading, isRefreshing, loadingMore, hasMore, page, fetchTicketsPage]);

  // Tải danh sách linh kiện trong kho (chỉ tải khi cần)
  const loadParts = useCallback(async () => {
    try {
      const res = await fetch("/api/parts?pageSize=100");
      if (res.ok) {
        const data = await res.json();
        setParts(data.items || []);
        partsLoadedRef.current = true;
      }
    } catch {
      // ignore
    }
  }, []);

  // Tải danh mục loại công việc 1 lần
  useEffect(() => {
    fetch("/api/tickets/work-types")
      .then((r) => (r.ok ? r.json() : null))
      .then((wtData) => {
        if (wtData && Array.isArray(wtData.items)) {
          for (const it of wtData.items) {
            TICKET_TYPE_LABELS[it.code] = it.label;
          }
        }
      })
      .catch(() => {
        // ignore
      });
  }, []);

  // Tự động tải lại trang 1 khi đổi bộ lọc trạng thái hoặc phạm vi
  useEffect(() => {
    fetchTicketsPage(1, false);
  }, [fetchTicketsPage]);

  // Lazy-load kho linh kiện khi KTV mở tab Kho hoặc bước Xin linh kiện
  useEffect(() => {
    if ((activeTab === "parts" || actionStep === "parts") && !partsLoadedRef.current) {
      loadParts();
    }
  }, [activeTab, actionStep, loadParts]);

  // Số lượng thống kê nhanh (lấy từ server nên luôn chính xác dù đang tải từng phần)
  const totalCount = serverStats.total;
  const activeCount = serverStats.active;
  const urgentCount = serverStats.urgent;
  const inProgressCount = serverStats.techInProgress;
  const completedCount = serverStats.completed;

  const filteredTickets = tickets;

  // Mở drawer xử lý ticket (kèm tải chi tiết đầy đủ ảnh & chữ ký của phiếu này)
  const openTicketAction = (t: TechTicket) => {
    setSelectedTicket(t);
    setDiagnosis(t.diagnosis || "");
    setNewCounter(t.equipment ? t.equipment.currentCounter : "");
    setMeterSource("TECH");
    const sig = t.customerSignature;
    setSignature(
      sig && !sig.includes("[DEMO_SIGNATURE]") && !sig.includes("...") ? sig : null
    );
    setClosingNote("");
    setAdjustmentReason("");
    setShowReopenBox(false);
    setReopenReason("");
    setActionStep("detail");

    // Tải chi tiết đầy đủ (attachments, customerSignature) trong nền để danh sách chính luôn nhẹ
    fetch(`/api/tickets/${t.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((detail) => {
        if (!detail || !detail.id) return;
        setSelectedTicket((prev) => (prev && prev.id === detail.id ? { ...prev, ...detail } : prev));
        if (detail.customerSignature && !detail.customerSignature.includes("[DEMO_SIGNATURE]")) {
          setSignature(detail.customerSignature);
        }
      })
      .catch(() => {
        // giữ nguyên dữ liệu cơ bản nếu offline
      });
  };

  // Mở lại phiếu đã hoàn thành về Đang xử lý
  const handleReopenTicket = async () => {
    if (!selectedTicket) return;
    const trimmed = reopenReason.trim();
    if (!trimmed || trimmed.length < 3) {
      toast.warning("Vui lòng nhập lý do mở lại phiếu (tối thiểu 3 ký tự)");
      return;
    }
    setReopening(true);
    try {
      const res = await fetch(`/api/tickets/${selectedTicket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REOPEN",
          note: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Không thể mở lại phiếu");
      toast.success(`Đã mở lại phiếu ${selectedTicket.code} về trạng thái Đang xử lý!`);
      setShowReopenBox(false);
      setReopenReason("");
      setSelectedTicket((prev) => (prev ? { ...prev, ...data, status: "IN_PROGRESS", resolvedAt: null } : data));
      loadTickets();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Lỗi khi mở lại phiếu");
    } finally {
      setReopening(false);
    }
  };

  // Check-in GPS
  const handleCheckIn = () => {
    if (!selectedTicket) return;
    if (selectedTicket.status === "COMPLETED" && !isSuperAdmin) {
      toast.warning("Phiếu kỹ thuật đã hoàn thành, chỉ Giám đốc mới có quyền chỉnh sửa!");
      return;
    }
    if (!navigator.geolocation) {
      toast.error("Trình duyệt không hỗ trợ định vị GPS");
      return;
    }

    setSubmitting(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const acc = Math.round(pos.coords.accuracy);

          if (!navigator.onLine) {
            throw new TypeError("Failed to fetch (offline)");
          }

          const res = await fetch(`/api/tickets/${selectedTicket.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "CHECK_IN",
              checkInLat: lat,
              checkInLng: lng,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Check-in thất bại");
          const isRecheckin = !!selectedTicket.checkInAt;
          if (acc <= 30) {
            toast.success(
              isRecheckin
                ? `Đã cập nhật lại GPS chuẩn xác (±${acc}m) cho khách hàng!`
                : `Đã check-in GPS chuẩn xác (±${acc}m) & cập nhật vị trí khách hàng!`
            );
          } else {
            toast.success(
              isRecheckin
                ? "Đã cập nhật lại vị trí check-in thành công!"
                : "Đã check-in vị trí thành công!"
            );
          }
          setSelectedTicket((prev) => (prev ? { ...prev, ...data } : data));
          loadTickets();
        } catch (e: unknown) {
          if (!navigator.onLine || (e instanceof TypeError && e.message.includes("fetch"))) {
            await enqueueAction({
              type: "CHECK_IN",
              title: `Check-in GPS phiếu ${selectedTicket.code}`,
              url: `/api/tickets/${selectedTicket.id}`,
              method: "PATCH",
              body: {
                action: "CHECK_IN",
                checkInLat: pos.coords.latitude,
                checkInLng: pos.coords.longitude,
              },
              ticketId: selectedTicket.id,
            });
            setSelectedTicket((prev) =>
              prev
                ? {
                    ...prev,
                    checkInAt: new Date().toISOString(),
                    checkInLat: pos.coords.latitude,
                    checkInLng: pos.coords.longitude,
                    status: "IN_PROGRESS",
                  }
                : null
            );
            toast.info("📱 Đang ngoại tuyến: Đã lưu vị trí check-in vào Hàng đợi trên thiết bị!");
          } else {
            toast.error(e instanceof Error ? e.message : "Lỗi check-in");
          }
        } finally {
          setSubmitting(false);
        }
      },
      (err) => {
        setSubmitting(false);
        toast.warning(
          `Không lấy được GPS (${err.message}). Vui lòng cho phép quyền truy cập vị trí trên điện thoại!`
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Cập nhật chẩn đoán lỗi
  const handleUpdateDiagnosis = async () => {
    if (!selectedTicket) return;
    if (selectedTicket.status === "COMPLETED" && !isSuperAdmin) {
      toast.warning("Phiếu kỹ thuật đã hoàn thành, chỉ Giám đốc mới có quyền chỉnh sửa!");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/tickets/${selectedTicket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE",
          diagnosis,
          status: "IN_PROGRESS",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể cập nhật");
      toast.success("Đã lưu chẩn đoán kỹ thuật");
      setSelectedTicket((prev) => (prev ? { ...prev, ...data } : data));
      loadTickets();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Lỗi cập nhật");
    } finally {
      setSubmitting(false);
    }
  };

  // Đề xuất linh kiện
  const handleRequestPart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    if (selectedTicket.status === "COMPLETED" && !isSuperAdmin) {
      toast.warning("Phiếu kỹ thuật đã hoàn thành, không thể đề xuất linh kiện");
      return;
    }
    if (!selectedPartId) {
      toast.warning("Vui lòng chọn linh kiện");
      return;
    }
    setSubmittingPart(true);
    try {
      const res = await fetch("/api/stock-issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketId: selectedTicket.id,
          type: "TECHNICAL",
          reason: requestReason || `Đề xuất thay thế cho phiếu ${selectedTicket.code}`,
          items: [{ partId: selectedPartId, quantity: Number(partQty) }],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể gửi đề xuất linh kiện");
      toast.success("Đã gửi đề xuất xuất kho linh kiện thành công!");
      setSelectedPartId("");
      setPartQty(1);
      setRequestReason("");
      setActionStep("detail");
      loadTickets();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi gửi đề xuất");
    } finally {
      setSubmittingPart(false);
    }
  };

  // Hoàn tất đóng ticket
  const handleCompleteTicket = async () => {
    if (!selectedTicket) return;
    if (selectedTicket.status === "COMPLETED" && !isSuperAdmin) {
      toast.warning("Phiếu kỹ thuật đã hoàn thành, chỉ Giám đốc mới có quyền chỉnh sửa!");
      return;
    }
    const hasEquipment = Boolean(selectedTicket.equipment);
    const currentCounter = selectedTicket.equipment?.currentCounter ?? 0;
    const isLowerCounter =
      hasEquipment && newCounter !== "" && Number(newCounter) < currentCounter;

    if (hasEquipment && newCounter === "") {
      toast.error("Vui lòng nhập số Counter chốt sau khi xử lý");
      return;
    }

    if (isLowerCounter) {
      if (!adjustmentReason.trim()) {
        toast.warning(
          "Chỉ số counter mới nhỏ hơn counter ban đầu. Vui lòng nhập Lý do điều chỉnh để gửi cấp trên phê duyệt!"
        );
        return;
      }
    }

    setSubmitting(true);
    const payload = {
      action: "COMPLETE",
      counterAtClose: hasEquipment && newCounter !== "" ? Number(newCounter) : null,
      meterSource: meterSource,
      customerSignature: signature || undefined,
      diagnosis: diagnosis || undefined,
      note: closingNote || undefined,
      adjustmentReason: isLowerCounter ? adjustmentReason.trim() : undefined,
    };

    try {
      if (!navigator.onLine) {
        throw new TypeError("Failed to fetch (offline)");
      }
      const res = await fetch(`/api/tickets/${selectedTicket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể hoàn tất phiếu");
      toast.success(
        isLowerCounter
          ? "Đã đóng phiếu kỹ thuật & gửi yêu cầu điều chỉnh Counter chờ duyệt!"
          : "Đã hoàn tất đóng phiếu kỹ thuật thành công!"
      );
      setSelectedTicket(null);
      loadTickets();
    } catch (e: unknown) {
      if (!navigator.onLine || (e instanceof TypeError && e.message.includes("fetch"))) {
        await enqueueAction({
          type: "COMPLETE_TICKET",
          title: `Đóng phiếu ${selectedTicket.code} (Counter: ${newCounter})`,
          url: `/api/tickets/${selectedTicket.id}`,
          method: "PATCH",
          body: payload,
          ticketId: selectedTicket.id,
        });
        toast.info("📱 Đang ngoại tuyến: Đã lưu kết quả hoàn thành vào Hàng đợi trên thiết bị!");
        setSelectedTicket(null);
        loadTickets();
      } else {
        toast.error(e instanceof Error ? e.message : "Lỗi hoàn tất phiếu");
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Chụp ảnh thực tế / Counter bằng camera di động
  const handleTechUploadPhoto = async (file: File, kind: "PHOTO" | "COUNTER_PHOTO") => {
    if (!selectedTicket) return;
    if (selectedTicket.status === "COMPLETED" && !isSuperAdmin) {
      toast.warning("Phiếu kỹ thuật đã hoàn thành, không thể tải thêm ảnh");
      return;
    }
    setUploadingPhoto(true);
    try {
      if (!navigator.onLine) {
        throw new TypeError("Failed to fetch (offline)");
      }
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "tickets");
      const upRes = await fetch("/api/upload", {
        method: "POST",
        body: fd,
      });
      const upData = await upRes.json();
      if (!upRes.ok) throw new Error(upData.error || "Không thể tải ảnh lên");

      const attRes = await fetch(`/api/tickets/${selectedTicket.id}/attachments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: upData.url,
          kind,
        }),
      });
      const attData = await attRes.json();
      if (!attRes.ok) throw new Error(attData.error || "Không thể lưu đính kèm");

      toast.success(kind === "PHOTO" ? "Đã lưu ảnh chụp thiết bị!" : "Đã lưu ảnh số Counter!");

      // Cập nhật selectedTicket với attachment mới
      const updatedAttachments = [...(selectedTicket.attachments || []), attData];
      setSelectedTicket({
        ...selectedTicket,
        attachments: updatedAttachments,
      });
      loadTickets();
    } catch (err: unknown) {
      if (!navigator.onLine || (err instanceof TypeError && err.message.includes("fetch"))) {
        const reader = new FileReader();
        reader.onload = async () => {
          const base64Data = reader.result as string;
          await enqueueAction({
            type: "UPLOAD_PHOTO",
            title: `${kind === "PHOTO" ? "Ảnh thiết bị" : "Ảnh Counter"} phiếu ${selectedTicket.code}`,
            url: `/api/tickets/${selectedTicket.id}/attachments`,
            method: "POST",
            body: {
              isBase64: true,
              base64: base64Data,
              fileName: file.name,
              mimeType: file.type,
              ticketId: selectedTicket.id,
              kind,
            },
            ticketId: selectedTicket.id,
          });

          const mockAtt = {
            id: `offline_${Date.now()}`,
            url: base64Data,
            kind,
            createdAt: new Date().toISOString(),
          };
          setSelectedTicket((prev) =>
            prev
              ? {
                  ...prev,
                  attachments: [...(prev.attachments || []), mockAtt as any],
                }
              : null
          );
          toast.info("📱 Đang ngoại tuyến: Đã lưu ảnh vào Hàng đợi trên thiết bị!");
        };
        reader.readAsDataURL(file);
      } else {
        toast.error(err instanceof Error ? err.message : "Lỗi chụp ảnh");
      }
    } finally {
      setUploadingPhoto(false);
    }
  };

  // Chọn ảnh từ Thư viện Media Pickup
  const handleTechSelectMediaPhotos = async (urls: string[]) => {
    if (!selectedTicket || urls.length === 0) return;
    if (selectedTicket.status === "COMPLETED" && !isSuperAdmin) {
      toast.warning("Phiếu kỹ thuật đã hoàn thành, không thể tải thêm ảnh");
      return;
    }
    setUploadingPhoto(true);
    try {
      const newAttachments = [...(selectedTicket.attachments || [])];
      let count = 0;
      for (const url of urls) {
        const attRes = await fetch(`/api/tickets/${selectedTicket.id}/attachments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url,
            kind: techMediaKind,
          }),
        });
        if (attRes.ok) {
          const attData = await attRes.json();
          newAttachments.push(attData);
          count++;
        }
      }
      if (count > 0) {
        setSelectedTicket({
          ...selectedTicket,
          attachments: newAttachments,
        });
        toast.success(
          techMediaKind === "PHOTO"
            ? `Đã thêm ${count} ảnh thiết bị từ Thư viện!`
            : `Đã thêm ${count} ảnh counter từ Thư viện!`
        );
        loadTickets();
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi lưu ảnh");
    } finally {
      setUploadingPhoto(false);
      setShowTechMediaPicker(false);
    }
  };

  // Tra cứu mã QR / Serial
  const handleSearchQR = async (codeToSearch?: string) => {
    let q = (codeToSearch || qrQuery).trim();
    if (!q) {
      toast.warning("Vui lòng nhập mã QR hoặc số Serial máy");
      return;
    }
    // Nếu quét mã QR dạng đường link (VD: http://.../scan/QR-CODE-123), bóc tách lấy mã gốc
    if (q.includes("/scan/")) {
      const parts = q.split("/scan/");
      q = decodeURIComponent(parts[parts.length - 1].split("?")[0].trim());
    }
    setQrSearching(true);
    setQrResult(null);
    try {
      // Tìm bằng qr hoặc serial
      const res = await fetch(`/api/equipment?q=${encodeURIComponent(q)}&pageSize=5`);
      const data = await res.json();
      if (res.ok && data.items?.length > 0) {
        // Lấy chi tiết máy đầu tiên tìm thấy
        const eqId = data.items[0].id;
        const resDetail = await fetch(`/api/equipment/${eqId}`);
        if (resDetail.ok) {
          const detail = await resDetail.json();
          setQrResult(detail);
        } else {
          setQrResult(data.items[0]);
        }
      } else {
        toast.info("Không tìm thấy thiết bị nào khớp với mã này");
      }
    } catch {
      toast.error("Lỗi tra cứu thông tin thiết bị");
    } finally {
      setQrSearching(false);
    }
  };

  // Tạo nhanh ticket từ máy vừa quét QR
  const handleCreateQuickTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrResult || !qrResult.customer) {
      toast.error("Thiết bị này chưa được gán cho khách hàng nào");
      return;
    }
    if (!quickTicketDesc.trim()) {
      toast.warning("Vui lòng nhập mô tả sự cố");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: qrResult.customer.id,
          equipmentId: qrResult.id,
          type: quickTicketType,
          priority: quickTicketPriority,
          source: "CUSTOMER",
          description: quickTicketDesc.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể tạo phiếu");
      toast.success(`Đã tạo phiếu kỹ thuật ${data.code} thành công!`);
      setShowQuickTicket(false);
      setShowQRModal(false);
      setQuickTicketDesc("");
      loadTickets();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi tạo phiếu");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenHistory = async (equipmentId: string) => {
    if (!hasEquipmentHistoryPerm) {
      toast.error("Bạn chưa được cấp quyền xem lịch sử thiết bị (equipment:history)");
      return;
    }
    setShowHistoryModal(true);
    setHistoryLoading(true);
    setEquipmentHistory(null);
    setHistoryActiveTab("tickets");
    try {
      const res = await fetch(`/api/equipment/${equipmentId}/history`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Không thể tải lịch sử thiết bị");
      }
      const data = await res.json();
      setEquipmentHistory(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể tải lịch sử thiết bị";
      toast.error(msg);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleLogout = async () => {
    await performClientLogout();
    router.replace("/login");
    router.refresh();
  };

  return (
    <div
      className="mx-auto bg-white d-flex flex-column shadow-lg position-relative w-100"
      style={{
        maxWidth: "480px",
        minHeight: "100vh",
        paddingBottom: "80px",
        overflowX: "hidden",
      }}
    >
      {/* Top Header Mobile */}
      <header className="p-3 bg-primary text-white d-flex justify-content-between align-items-center shadow-sm sticky-top">
        <div className="d-flex align-items-center gap-2">
          <div
            className="rounded-circle bg-white text-primary d-flex align-items-center justify-content-center fw-bold shadow-sm"
            style={{ width: "40px", height: "40px", fontSize: "16px" }}
          >
            {profile?.name ? profile.name.slice(0, 2).toUpperCase() : "KT"}
          </div>
          <div>
            <div className="fw-bold fs-6 lh-sm">
              {profile?.name || (profile?.role ? (ROLE_LABELS[profile.role as Role] || profile.role) : "Kỹ thuật viên")}
            </div>
            <div className="d-flex align-items-center gap-1" style={{ fontSize: "11px", opacity: 0.9 }}>
              <span
                className="d-inline-block rounded-circle bg-success border border-white"
                style={{ width: "7px", height: "7px" }}
              ></span>
              <span>
                {profile?.role ? (ROLE_LABELS[profile.role as Role] || profile.role) : "Kỹ thuật viên"}
                {profile?.region ? ` • ${profile.region}` : ""}
              </span>
            </div>
          </div>
        </div>
        <div className="d-flex gap-1">
          <Link
            href="/?view=desktop"
            onClick={() => {
              if (typeof window !== "undefined") {
                document.cookie = "preferred_view=desktop; path=/; max-age=86400";
                localStorage.setItem("preferred_view", "desktop");
              }
            }}
            className="btn btn-sm btn-light py-1 px-2 fw-semibold text-primary"
            style={{ fontSize: "11px" }}
            title="Chuyển sang giao diện Desktop"
          >
            <i className="fas fa-desktop me-1"></i> Desktop
          </Link>
          <button
            onClick={handleLogout}
            className="btn btn-sm btn-outline-light py-1 px-2"
            style={{ fontSize: "11px" }}
            title="Đăng xuất"
          >
            <i className="fas fa-sign-out-alt"></i>
          </button>
        </div>
      </header>

      {/* Main Tab Views */}
      <main className="flex-grow-1 p-3" style={{ minWidth: 0, overflowX: "hidden" }}>
        {/* ================= TAB 1: VIỆC CỦA TÔI ================= */}
        {activeTab === "jobs" && (
          <div>
            {/* Thanh Chuyển Phạm vi & Nút Tạo ca nhanh */}
            <div className="d-flex justify-content-between align-items-center mb-3">
              {isManager ? (
                /* Quản lý / Giám đốc: Hiển thị bộ chuyển phạm vi Toàn bộ vs Của tôi */
                <div
                  className="d-flex align-items-center gap-1 p-1 bg-light rounded-pill border shadow-xs"
                  style={{ fontSize: "12px" }}
                >
                  <button
                    type="button"
                    className={`btn btn-sm py-1 px-3 fw-bold rounded-pill transition-all ${
                      scopeFilter === "all"
                        ? "btn-primary shadow-xs"
                        : "btn-light border-0 text-muted bg-transparent"
                    }`}
                    style={{ fontSize: "11.5px" }}
                    onClick={() => setScopeFilter("all")}
                  >
                    <i className="fas fa-globe me-1"></i> Toàn bộ (
                    {(allScopeTotal ?? totalCount).toLocaleString("vi-VN")})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm py-1 px-3 fw-bold rounded-pill transition-all ${
                      scopeFilter === "mine"
                        ? "btn-primary shadow-xs"
                        : "btn-light border-0 text-muted bg-transparent"
                    }`}
                    style={{ fontSize: "11.5px" }}
                    onClick={() => setScopeFilter("mine")}
                  >
                    <i className="fas fa-user-check me-1"></i> Của tôi
                  </button>
                </div>
              ) : (
                /* Kỹ thuật viên: Chỉ xem việc của mình được phân công, không cần nút chuyển phạm vi */
                <div className="d-flex align-items-center gap-1.5">
                  <span
                    className="badge bg-primary-subtle text-primary border border-primary-subtle px-2.5 py-1.5 rounded-pill fw-semibold shadow-xs"
                    style={{ fontSize: "12px" }}
                  >
                    <i className="fas fa-clipboard-check me-1.5"></i> Việc được phân công
                  </span>
                </div>
              )}

              <button
                type="button"
                className="btn btn-warning btn-sm py-1.5 px-3 fw-bold text-dark shadow-sm d-flex align-items-center gap-1.5 rounded-pill"
                style={{ fontSize: "12px" }}
                onClick={() => setShowCameraScanner(true)}
              >
                <i className="fas fa-camera"></i> Quét máy
              </button>
            </div>

            {/* Cụm Thống kê & Bộ lọc Gộp - Vừa nhìn vừa filter, 0 trùng lặp */}
            <div className="row g-2 mb-3">
              {[
                {
                  key: "ALL",
                  label: "Tất cả",
                  icon: "fas fa-layer-group",
                  count: totalCount,
                  activeBg: "#eff6ff",
                  activeBorder: "#2563eb",
                  activeText: "#1d4ed8",
                  iconColor: "text-primary",
                },
                {
                  key: "ACTIVE_ALL",
                  label: "Cần làm",
                  icon: "fas fa-clock",
                  count: activeCount,
                  activeBg: "#f0f9ff",
                  activeBorder: "#0284c7",
                  activeText: "#0369a1",
                  iconColor: "text-info",
                },
                {
                  key: "URGENT",
                  label: "Khẩn cấp",
                  icon: "fas fa-bolt",
                  count: urgentCount,
                  activeBg: "#fff1f2",
                  activeBorder: "#e11d48",
                  activeText: "#be123c",
                  iconColor: "text-danger",
                },
                {
                  key: "COMPLETED",
                  label: "Đã xong",
                  icon: "fas fa-check-circle",
                  count: completedCount,
                  activeBg: "#f0fdf4",
                  activeBorder: "#16a34a",
                  activeText: "#15803d",
                  iconColor: "text-success",
                },
              ].map((item) => {
                const isActive = statusFilter === item.key;
                return (
                  <div key={item.key} className="col-3">
                    <button
                      type="button"
                      onClick={() => setStatusFilter(item.key)}
                      className={`w-100 rounded-3 text-center transition-all position-relative ${
                        isActive ? "shadow-sm" : "bg-white"
                      }`}
                      style={{
                        backgroundColor: isActive ? item.activeBg : "#ffffff",
                        borderColor: isActive ? item.activeBorder : "#cbd5e1",
                        borderWidth: isActive ? "2px" : "1px",
                        borderStyle: "solid",
                        padding: "8px 2px 7px 2px",
                        cursor: "pointer",
                      }}
                      title={`Lọc theo: ${item.label} (${item.count})`}
                    >
                      <div
                        className="small fw-semibold text-truncate d-flex align-items-center justify-content-center gap-1"
                        style={{
                          fontSize: "11px",
                          color: isActive ? item.activeText : "#64748b",
                        }}
                      >
                        <i className={`${item.icon} ${isActive ? "" : item.iconColor}`} style={{ fontSize: "10px" }}></i>
                        <span>{item.label}</span>
                      </div>
                      <div
                        className="fw-bold fs-5 font-monospace mt-0.5"
                        style={{
                          color: isActive ? item.activeText : "#0f172a",
                          lineHeight: 1.2,
                        }}
                      >
                        {item.count}
                      </div>
                      {isActive && (
                        <div
                          className="position-absolute bottom-0 start-50 translate-middle-x rounded-pill"
                          style={{
                            width: "20px",
                            height: "3px",
                            backgroundColor: item.activeBorder,
                            marginBottom: "-1px",
                          }}
                        />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Danh sách ticket cards */}
            {loading ? (
              <div className="py-5 text-center">
                <Loading />
              </div>
            ) : (
              <div className="position-relative">
                {isRefreshing && (
                  <div
                    className="position-absolute top-0 end-0 m-2 px-2.5 py-1 bg-white border rounded shadow-sm d-inline-flex align-items-center gap-1.5 small text-primary fw-medium"
                    style={{ zIndex: 20, fontSize: "11.5px" }}
                  >
                    <span
                      className="spinner-border spinner-border-sm"
                      role="status"
                      style={{ width: "0.85rem", height: "0.85rem" }}
                    ></span>
                    <span>Đang tải...</span>
                  </div>
                )}
                <div
                  style={{
                    opacity: isRefreshing ? 0.55 : 1,
                    transition: "opacity 0.15s ease",
                    pointerEvents: isRefreshing ? "none" : "auto",
                  }}
                >
                  {filteredTickets.length === 0 ? (
              <div className="text-center py-5 border rounded-3 bg-light my-3">
                <i className="fas fa-check-circle fa-2x text-success mb-2"></i>
                <div className="fw-bold">Không có phiếu kỹ thuật nào!</div>
                <div className="text-muted small">
                  {statusFilter === "URGENT"
                    ? "Không có phiếu nào ở mức khẩn cấp."
                    : statusFilter === "COMPLETED"
                    ? "Chưa có phiếu nào hoàn tất trong phạm vi này."
                    : "Không có phiếu kỹ thuật nào cần xử lý lúc này."}
                </div>
                {statusFilter !== "ACTIVE_ALL" ? (
                  <button className="btn btn-outline-primary btn-sm mt-3" onClick={() => setStatusFilter("ACTIVE_ALL")}>
                    <i className="fas fa-filter me-1"></i> Xem việc cần làm ({activeCount})
                  </button>
                ) : (
                  <button className="btn btn-outline-primary btn-sm mt-3" onClick={loadTickets}>
                    <i className="fas fa-sync-alt me-1"></i> Tải lại
                  </button>
                )}
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                {filteredTickets.map((t) => {
                  const isUrgent = t.priority === "URGENT" || t.priority === "HIGH";
                  const isDone = t.status === "COMPLETED";
                  const isOverdue = t.slaDueAt
                    ? t.resolvedAt
                      ? new Date(t.resolvedAt).getTime() > new Date(t.slaDueAt).getTime()
                      : currentTime > 0 && new Date(t.slaDueAt).getTime() < currentTime
                    : false;

                  return (
                    <div
                      key={t.id}
                      className="card border-0 rounded-3 shadow-sm bg-white overflow-hidden mb-2.5 position-relative"
                      style={{
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      {/* Dải màu trạng thái mảnh 3px ở đỉnh card */}
                      <div
                        style={{
                          height: "3px",
                          background: isDone
                            ? "#10b981"
                            : isUrgent
                            ? "#ef4444"
                            : t.status === "IN_PROGRESS"
                            ? "#2563eb"
                            : t.status === "WAITING_PARTS"
                            ? "#f59e0b"
                            : "#6366f1",
                        }}
                      />

                      <div className="card-body p-3">
                        {/* 1. Header tinh gọn 1 hàng: Mã phiếu, Loại phiếu & Trạng thái */}
                        <div className="d-flex justify-content-between align-items-center mb-2 gap-1 flex-nowrap">
                          <div className="d-flex align-items-center gap-1.5 min-w-0 flex-nowrap text-nowrap">
                            <span
                              className="fw-bold font-monospace text-primary flex-shrink-0"
                              style={{ fontSize: "12.5px" }}
                            >
                              #{t.code}
                            </span>
                            <span className="text-muted flex-shrink-0" style={{ fontSize: "10px" }}>•</span>
                            <span className="text-secondary small text-nowrap" style={{ fontSize: "11px" }}>
                              {TICKET_TYPE_LABELS[t.type] || t.type}
                            </span>
                            {isUrgent && !isDone && (
                              <span className="badge bg-danger text-white rounded-pill px-1.5 py-0.5 flex-shrink-0" style={{ fontSize: "9px" }}>
                                Khẩn
                              </span>
                            )}
                          </div>

                          <div className="d-flex align-items-center gap-1 flex-shrink-0 flex-nowrap text-nowrap">
                            <span
                              className={`badge rounded-pill px-2 py-0.5 fw-bold ${
                                t.status === "COMPLETED"
                                  ? "bg-success text-white"
                                  : t.status === "IN_PROGRESS"
                                  ? "bg-primary text-white"
                                  : t.status === "WAITING_PARTS"
                                  ? "bg-warning text-dark"
                                  : "bg-secondary-subtle text-secondary"
                              }`}
                              style={{ fontSize: "10.5px" }}
                            >
                              {TICKET_STATUS_LABELS[t.status] || t.status}
                            </span>
                          </div>
                        </div>

                        {/* 2. Cụm Phân loại phiếu / Thiết bị: Hiển thị rõ Phiếu dịch vụ hoặc Phiếu máy (1 hoặc nhiều máy) */}
                        <div className="mb-2">
                          {t.equipmentList && t.equipmentList.length > 1 ? (
                            <div className="d-flex flex-column gap-1">
                              <div className="d-flex justify-content-between align-items-center gap-2">
                                <div className="fw-bold text-dark fs-6 d-flex align-items-center gap-1.5">
                                  <i className="fas fa-print text-primary" style={{ fontSize: "13px" }}></i>
                                  <span>Phiếu máy ({t.equipmentList.length} thiết bị)</span>
                                </div>
                              </div>
                              <div className="d-flex flex-wrap gap-1 mt-0.5">
                                {t.equipmentList.map((eq) => (
                                  <span
                                    key={eq.id}
                                    className="badge bg-light text-dark border fw-semibold"
                                    style={{ fontSize: "11px" }}
                                  >
                                    {eq.model}
                                    {eq.serialNumber ? ` (${eq.serialNumber})` : ""}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : t.equipment ? (
                            <>
                              <div className="d-flex justify-content-between align-items-baseline gap-2 mb-0.5">
                                <div className="fw-bold text-dark fs-6 text-truncate">
                                  <i className="fas fa-print text-primary me-1.5" style={{ fontSize: "13px" }}></i>
                                  {t.equipment.brand &&
                                  !t.equipment.model.toLowerCase().startsWith(t.equipment.brand.toLowerCase())
                                    ? `${t.equipment.brand} ${t.equipment.model}`
                                    : t.equipment.model}
                                </div>
                                {t.equipment.serialNumber && (
                                  <span className="badge bg-light text-muted border font-monospace flex-shrink-0" style={{ fontSize: "10.5px" }}>
                                    SN: {t.equipment.serialNumber}
                                  </span>
                                )}
                              </div>
                              {t.equipment.department && (
                                <div className="text-muted small text-truncate" style={{ fontSize: "12px" }}>
                                  Vị trí: <span className="text-dark">{t.equipment.department.name}</span>
                                  {t.equipment.department.building?.name ? ` (${t.equipment.department.building.name})` : ""}
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="d-flex justify-content-between align-items-center gap-2">
                              <div className="fw-bold text-dark fs-6 text-truncate d-flex align-items-center gap-1.5">
                                <i className="fas fa-file-alt text-primary" style={{ fontSize: "14px" }}></i>
                                <span>Phiếu dịch vụ</span>
                              </div>
                              <span
                                className="badge bg-primary-subtle text-primary border border-primary-subtle flex-shrink-0"
                                style={{ fontSize: "10.5px" }}
                              >
                                Không kèm máy
                              </span>
                            </div>
                          )}
                        </div>

                        {/* 3. Cụm Khách hàng & SĐT: Phân cách nhẹ, tên đầy đủ & nút gọi gọn */}
                        <div className="pt-2 mb-2 border-top border-light-subtle">
                          <div className="d-flex justify-content-between align-items-center gap-2 mb-0.5">
                            <div className="fw-bold text-dark text-truncate" style={{ fontSize: "13.5px" }}>
                              {t.customer?.name}
                            </div>
                            {t.customer?.phone && (
                              t.customer.phone.includes("*") ? (
                                <span
                                  className="badge bg-light text-muted border py-1 px-2 rounded-pill fw-medium text-nowrap flex-shrink-0"
                                  style={{ fontSize: "11px" }}
                                  title="Số điện thoại bị ẩn do chưa được cấp quyền xem SĐT"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <i className="fas fa-lock me-1" style={{ fontSize: "9px" }}></i>
                                  <span>{t.customer.phone}</span>
                                </span>
                              ) : (
                                <a
                                  href={`tel:${t.customer.phone}`}
                                  className="btn btn-sm btn-outline-success py-0.5 px-2 rounded-pill fw-bold text-nowrap flex-shrink-0"
                                  style={{ fontSize: "11px" }}
                                  title={`Bấm để gọi: ${t.customer.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <i className="fas fa-phone-alt me-1" style={{ fontSize: "9px" }}></i>
                                  <span>{t.customer.phone}</span>
                                </a>
                              )
                            )}
                          </div>
                          <div className="text-secondary small text-truncate" style={{ fontSize: "12px", lineHeight: "1.35" }}>
                            {t.customer?.address}
                          </div>
                        </div>

                        {/* 4. Khối Sự cố kỹ thuật: Padding rộng rãi, margin 5px so với nút dưới */}
                        {t.description && (
                          <div
                            className="rounded-2 small"
                            style={{
                              padding: "10px 14px",
                              marginBottom: "5px",
                              backgroundColor: "#fff5f5",
                              borderLeft: "3px solid #ef4444",
                              fontSize: "12.5px",
                              lineHeight: "1.45",
                            }}
                          >
                            <strong className="text-danger me-1">Nội dung:</strong>{" "}
                            <span className="text-dark">{t.description}</span>
                          </div>
                        )}

                        {/* 5. Cụm 3 mốc thời gian (start - sla - end) bên trái & 2 nút thu nhỏ bên phải cách nhau 3px */}
                        <div className="d-flex justify-content-between align-items-center gap-1.5 pt-1 mt-1 flex-wrap">
                          {/* Bên trái: 3 mốc ngày theo mẫu: start - sla - end (có màu phân biệt & đồng hồ xoay) */}
                          <div
                            className="d-flex align-items-center gap-1 text-nowrap min-w-0"
                            style={{ fontSize: "11.5px" }}
                            title={`Tiến độ (Start - SLA - End): ${t.checkInAt ? `Bắt đầu ${new Date(t.checkInAt).toLocaleDateString("vi-VN")}` : `Tạo phiếu ${new Date(t.createdAt).toLocaleDateString("vi-VN")}`} | ${t.slaDueAt ? `Hạn SLA ${new Date(t.slaDueAt).toLocaleDateString("vi-VN")}` : "-"} | ${t.resolvedAt ? `Hoàn tất ${new Date(t.resolvedAt).toLocaleDateString("vi-VN")}` : "Đang chờ hoàn thành"}`}
                          >
                            <i className="far fa-calendar-alt text-secondary flex-shrink-0" style={{ fontSize: "11px" }}></i>

                            {/* Start (Xanh dương): Nếu chưa check-in thì lấy ngày tạo kèm đồng hồ xoay */}
                            {t.checkInAt ? (
                              <span
                                className="text-primary fw-bold"
                                title={`Đã bắt đầu xử lý: ${new Date(t.checkInAt).toLocaleDateString("vi-VN")}`}
                              >
                                {formatMilestoneDate(t.checkInAt)}
                              </span>
                            ) : (
                              <span
                                className="text-primary fw-bold d-inline-flex align-items-center gap-0.5"
                                title={`Chưa check-in (Ngày tạo: ${new Date(t.createdAt).toLocaleDateString("vi-VN")})`}
                              >
                                <i className="far fa-clock fa-spin text-primary" style={{ fontSize: "9.5px" }}></i>
                                <span>{formatMilestoneDate(t.createdAt)}</span>
                              </span>
                            )}

                            <span className="text-muted opacity-50 px-0.5">-</span>

                            {/* SLA (Cam hổ phách hoặc Đỏ khi trễ): Hạn cam kết */}
                            <span
                              className={
                                !t.slaDueAt
                                  ? "text-muted"
                                  : isOverdue
                                  ? "text-danger fw-bold"
                                  : "fw-bold"
                              }
                              style={{
                                color: !t.slaDueAt ? undefined : isOverdue ? "#ef4444" : "#d97706",
                              }}
                              title={
                                t.slaDueAt
                                  ? isOverdue
                                    ? `Trễ hạn SLA: ${new Date(t.slaDueAt).toLocaleString("vi-VN")}`
                                    : `Hạn SLA: ${new Date(t.slaDueAt).toLocaleString("vi-VN")}`
                                  : "Không có hạn SLA"
                              }
                            >
                              {formatMilestoneDate(t.slaDueAt)}
                            </span>

                            <span className="text-muted opacity-50 px-0.5">-</span>

                            {/* End (Xanh lá nếu xong; Đồng hồ xoay nếu đang chờ hoàn thành) */}
                            {t.resolvedAt ? (
                              <span
                                className="text-success fw-bold d-inline-flex align-items-center gap-0.5"
                                title={`Hoàn tất lúc: ${new Date(t.resolvedAt).toLocaleString("vi-VN")}`}
                              >
                                <i className="fas fa-check-circle text-success" style={{ fontSize: "9.5px" }}></i>
                                <span>{formatMilestoneDate(t.resolvedAt)}</span>
                              </span>
                            ) : (
                              <span
                                className="text-warning-emphasis d-inline-flex align-items-center gap-0.5"
                                style={{ color: "#d97706" }}
                                title="Đang xử lý, chờ hoàn thành"
                              >
                                <i className="far fa-clock fa-spin text-warning" style={{ fontSize: "11.5px" }}></i>
                              </span>
                            )}
                          </div>

                          {/* Bên phải: 2 nút thu nhỏ - cách nhau 3px */}
                          <div className="d-flex align-items-center flex-shrink-0 ms-auto" style={{ gap: "3px" }}>
                            <a
                              href={getDirectionsUrl(t.customer)}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-outline-secondary btn-sm py-1 px-2.5 fw-semibold d-inline-flex align-items-center justify-content-center gap-1 rounded-2 text-nowrap"
                              style={{ fontSize: "11.5px", minHeight: "30px" }}
                              title="Mở chỉ đường Google Maps dẫn đến vị trí khách hàng"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <i className="fas fa-location-arrow text-danger" style={{ fontSize: "10.5px" }}></i>
                              <span>Chỉ đường</span>
                              {t.customer?.latitude != null && (
                                <span className="badge bg-success-subtle text-success p-0 ms-0.5 fw-bold" style={{ fontSize: "8.5px" }}>
                                  GPS
                                </span>
                              )}
                            </a>

                            <button
                              type="button"
                              className={`btn btn-sm py-1 px-2.5 fw-bold d-inline-flex align-items-center justify-content-center gap-1 rounded-2 text-nowrap ${
                                isDone
                                  ? "btn-outline-success"
                                  : t.status === "IN_PROGRESS"
                                  ? "btn-success text-white"
                                  : "btn-primary text-white"
                              }`}
                              style={{ fontSize: "11.5px", minHeight: "30px" }}
                              onClick={() => openTicketAction(t)}
                            >
                              {isDone ? (
                                <span>Xem lại</span>
                              ) : t.status === "IN_PROGRESS" ? (
                                <span>Tiếp tục</span>
                              ) : (
                                <span>Bắt đầu</span>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <InfiniteScrollSentinel
                  hasMore={hasMore}
                  loading={loadingMore}
                  onLoadMore={handleLoadMoreTickets}
                  loadedCount={filteredTickets.length}
                  totalCount={totalMatching}
                  itemLabel="phiếu công việc"
                />
              </div>
            )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: KHO & LINH KIỆN ================= */}
        {activeTab === "parts" && (
          <div style={{ minWidth: 0 }}>
            <h6 className="fw-bold mb-3 text-dark d-flex align-items-center justify-content-between">
              <span>
                <i className="fas fa-boxes text-primary me-2"></i>
                Vật tư &amp; Linh kiện trong kho
              </span>
              <button
                className="btn btn-sm btn-outline-dark py-0 px-2"
                onClick={loadParts}
                title="Làm mới danh sách linh kiện"
              >
                <i className="fas fa-sync-alt"></i>
              </button>
            </h6>

            <div className="input-group input-group-sm mb-3">
              <span className="input-group-text bg-white">
                <i className="fas fa-search text-muted"></i>
              </span>
              <input
                type="text"
                className="form-control"
                placeholder="Tra cứu tên / mã linh kiện..."
                value={partSearch}
                onChange={(e) => setPartSearch(e.target.value)}
              />
              {partSearch && (
                <button
                  type="button"
                  className="btn btn-outline-secondary border-start-0 bg-white text-muted"
                  onClick={() => setPartSearch("")}
                >
                  <i className="fas fa-times"></i>
                </button>
              )}
            </div>

            <div className="d-flex flex-column gap-2" style={{ minWidth: 0 }}>
              {filteredParts.length === 0 ? (
                <div className="text-center py-4 text-muted small">
                  {partSearch ? "Không tìm thấy linh kiện phù hợp với từ khóa." : "Chưa có dữ liệu linh kiện."}
                </div>
              ) : (
                filteredParts.map((p) => {
                  const qty = p.currentQuantity ?? p.totalQuantity ?? 0;
                  return (
                    <div
                      key={p.id}
                      className="p-2.5 border rounded-3 bg-white shadow-sm d-flex justify-content-between align-items-center w-100"
                      style={{ minWidth: 0 }}
                    >
                      <div className="flex-grow-1 me-2" style={{ minWidth: 0 }}>
                        <div
                          className="fw-bold small text-dark"
                          style={{
                            lineHeight: "1.35",
                            wordBreak: "break-word",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {p.name}
                        </div>
                        <div className="text-muted font-monospace mt-0.5" style={{ fontSize: "11px" }}>
                          Mã: <span className="text-primary">{p.partCode}</span>
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0 ms-auto">
                        <span
                          className={`badge ${
                            qty > 5
                              ? "bg-success"
                              : qty > 0
                              ? "bg-warning text-dark"
                              : "bg-danger"
                          }`}
                          style={{ fontSize: "12px", whiteSpace: "nowrap" }}
                        >
                          Tồn: {qty.toLocaleString("vi-VN")} {p.unit || "cái"}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 3: CÁ NHÂN ================= */}
        {activeTab === "profile" && (
          <div>
            <div className="card border-0 shadow-sm rounded-3 mb-3 text-center p-3 bg-light">
              <div
                className="rounded-circle bg-primary text-white mx-auto d-flex align-items-center justify-content-center fw-bold fs-3 mb-2 shadow"
                style={{ width: "64px", height: "64px" }}
              >
                {profile?.name ? profile.name.slice(0, 2).toUpperCase() : "KT"}
              </div>
              <h5 className="fw-bold mb-1">{profile?.name}</h5>
              <div className="text-muted small mb-2">{profile?.email}</div>
              <div className="d-flex justify-content-center gap-1 flex-wrap">
                <span className="badge bg-primary px-3 py-1">
                  {profile?.role ? (ROLE_LABELS[profile.role as Role] || profile.role) : "Kỹ thuật viên"}
                </span>
                {profile?.region && (
                  <span className="badge bg-secondary px-2.5 py-1">
                    <i className="fas fa-map-marker-alt me-1"></i> {profile.region}
                  </span>
                )}
              </div>
              {profile?.phone && (
                <div className="small text-muted mt-2">
                  <i className="fas fa-phone me-1"></i> {profile.phone}
                </div>
              )}
              {profile?.skills && profile.skills.length > 0 && (
                <div className="mt-2 d-flex flex-wrap gap-1 justify-content-center">
                  {profile.skills.map((skill) => (
                    <span key={skill} className="badge bg-white text-dark border" style={{ fontSize: "11px" }}>
                      {skill}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="list-group mb-3 shadow-sm rounded-3">
              <div className="list-group-item d-flex justify-content-between align-items-center py-2.5">
                <span className="small text-muted">Tổng ca xử lý</span>
                <span className="fw-bold font-monospace">{tickets.length}</span>
              </div>
              <div className="list-group-item d-flex justify-content-between align-items-center py-2.5">
                <span className="small text-muted">Đã hoàn tất</span>
                <span className="fw-bold font-monospace text-success">{completedCount}</span>
              </div>
              <div className="list-group-item d-flex justify-content-between align-items-center py-2.5">
                <span className="small text-muted">Đang phụ trách</span>
                <span className="fw-bold font-monospace text-primary">{filteredTickets.length}</span>
              </div>
            </div>

            <div className="d-grid gap-2">
              {/* Card Huong dan cai dat PWA Mobile */}
            <div className="card border-0 shadow-sm rounded-3 mb-3 p-3 bg-white">
              <div className="d-flex align-items-center gap-2 mb-2 text-primary fw-bold small">
                <i className="fas fa-mobile-alt fa-lg"></i>
                <span>Cài Đặt Ứng Dụng Lên Màn Hình Chính (PWA)</span>
              </div>
              <p className="text-muted small mb-2" style={{ fontSize: "12px" }}>
                Cài đặt OfficeOps Tech ra màn hình chính điện thoại để sử dụng toàn màn hình như ứng dụng di động:
              </p>
              <div className="bg-light p-2 rounded small text-secondary" style={{ fontSize: "11px" }}>
                <div className="mb-1">
                  <strong>📱 Trên iPhone (Safari):</strong> Bấm nút <i className="fas fa-share-square text-primary"></i> Chia sẻ ở góc dưới &rarr; chọn <strong>"Thêm vào MH chính"</strong> (Add to Home Screen).
                </div>
                <div>
                  <strong>🤖 Trên Android (Chrome):</strong> Bấm dấu <i className="fas fa-ellipsis-v text-primary"></i> 3 chấm góc trên &rarr; chọn <strong>"Cài đặt ứng dụng"</strong> hoặc <strong>"Thêm vào Màn hình chính"</strong>.
                </div>
              </div>
            </div>

            <Link href="/" className="btn btn-outline-primary py-2 fw-semibold">
                <i className="fas fa-desktop me-2"></i> Mở Bảng điều khiển Desktop
              </Link>
              <button
                onClick={() => setShowChangePassword(true)}
                className="btn btn-outline-secondary py-2 fw-semibold"
              >
                <i className="fas fa-key me-2"></i> Đổi mật khẩu
              </button>
              <button onClick={handleLogout} className="btn btn-outline-danger py-2 fw-semibold">
                <i className="fas fa-sign-out-alt me-2"></i> Đăng xuất tài khoản
              </button>
            </div>
          </div>
        )}
      </main>

      <ChangePasswordModal
        isOpen={showChangePassword}
        onClose={() => setShowChangePassword(false)}
      />

      {/* ================= MODAL / DRAWER XỬ LÝ TICKET ================= */}
      {selectedTicket && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 bg-dark bg-opacity-75 d-flex flex-column justify-content-end align-items-center"
          style={{ zIndex: 1050 }}
        >
          <div
            className="bg-white w-100 d-flex flex-column shadow-lg"
            style={{
              height: "100dvh",
              maxHeight: "100dvh",
              maxWidth: "560px",
              margin: "0 auto",
            }}
          >
            {/* Header Drawer: Căn trái, căn đều trên dưới */}
            <div
              className="px-3 border-bottom d-flex align-items-center justify-content-between bg-light flex-shrink-0"
              style={{
                minHeight: "54px",
                paddingTop: "calc(0.75rem + env(safe-area-inset-top, 0px))",
                paddingBottom: "0.75rem",
              }}
            >
              <div className="d-flex align-items-center gap-2 min-w-0 flex-grow-1 my-auto">
                <span className="badge bg-primary font-monospace flex-shrink-0" style={{ fontSize: "12px" }}>
                  {selectedTicket.code}
                </span>
                <div className="text-truncate min-w-0">
                  <span className="fw-bold text-dark small">
                    {selectedTicket.equipment
                      ? selectedTicket.equipment.brand &&
                        !selectedTicket.equipment.model?.toLowerCase().startsWith(selectedTicket.equipment.brand.toLowerCase())
                        ? `${selectedTicket.equipment.brand} ${selectedTicket.equipment.model}`
                        : selectedTicket.equipment.model
                      : "Phiếu dịch vụ"}
                  </span>
                  {selectedTicket.equipment?.serialNumber && (
                    <span className="text-primary font-monospace small ms-1 text-nowrap">
                      ({selectedTicket.equipment.serialNumber})
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="btn-close ms-2 flex-shrink-0 my-auto"
                onClick={() => setSelectedTicket(null)}
                aria-label="Đóng"
              ></button>
            </div>

            {/* Stepper điều hướng thao tác */}
            <div className="d-flex border-bottom bg-white text-center flex-shrink-0" style={{ fontSize: "11.5px" }}>
              <button
                type="button"
                className={`flex-fill py-2 border-0 bg-transparent fw-bold ${
                  actionStep === "detail" ? "text-primary border-bottom border-2 border-primary" : "text-muted"
                }`}
                onClick={() => setActionStep("detail")}
              >
                1. Khảo sát
              </button>
              <button
                type="button"
                className={`flex-fill py-2 border-0 bg-transparent fw-bold ${
                  actionStep === "parts" ? "text-primary border-bottom border-2 border-primary" : "text-muted"
                }`}
                onClick={() => setActionStep("parts")}
              >
                2. Linh kiện
              </button>
              <button
                type="button"
                className={`flex-fill py-2 border-0 bg-transparent fw-bold ${
                  actionStep === "complete" ? "text-primary border-bottom border-2 border-primary" : "text-muted"
                }`}
                onClick={() => setActionStep("complete")}
              >
                3. Đóng phiếu kỹ thuật
              </button>
            </div>

            {/* Body Drawer */}
            <div
              className="p-3 overflow-y-auto flex-grow-1"
              style={{
                overscrollBehavior: "contain",
                WebkitOverflowScrolling: "touch",
                paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))",
              }}
            >
              {/* Cảnh báo trạng thái phiếu đã hoàn thành & Chức năng Mở lại phiếu */}
              {isSelectedCompleted && (
                <div className="mb-3">
                  <div
                    className={`p-2.5 rounded-3 small d-flex align-items-center justify-content-between gap-2 ${
                      isSuperAdmin
                        ? "bg-info-subtle text-info-emphasis border border-info"
                        : "bg-secondary-subtle text-secondary border"
                    }`}
                  >
                    <div className="d-flex align-items-center gap-2">
                      <i
                        className={`fas ${
                          isSuperAdmin ? "fa-shield-alt text-primary" : "fa-lock text-secondary"
                        } fa-lg`}
                      ></i>
                      <div>
                        {isSuperAdmin ? (
                          <span>
                            <strong>Phiếu đã hoàn thành</strong> — Bạn có quyền Giám đốc, có thể điều chỉnh hoặc mở lại phiếu.
                          </span>
                        ) : canReopenTicket ? (
                          <span>
                            <strong>Phiếu đã hoàn thành (Đã khóa)</strong> — Bấm{" "}
                            <strong>&quot;Mở lại phiếu&quot;</strong> để chuyển về trạng thái Đang xử lý.
                          </span>
                        ) : (
                          <span>
                            <strong>Phiếu đã hoàn thành (Đã khóa)</strong> — Vui lòng liên hệ Điều phối viên hoặc Quản lý nếu cần mở lại phiếu.
                          </span>
                        )}
                      </div>
                    </div>
                    {canReopenTicket && !showReopenBox && (
                      <button
                        type="button"
                        className="btn btn-warning btn-sm text-dark fw-bold text-nowrap flex-shrink-0 shadow-2xs"
                        style={{ fontSize: "11.5px" }}
                        onClick={() => {
                          setReopenReason("");
                          setShowReopenBox(true);
                        }}
                      >
                        <i className="fas fa-undo-alt me-1"></i> Mở lại phiếu
                      </button>
                    )}
                  </div>

                  {canReopenTicket && showReopenBox && (
                    <div className="p-3 rounded-3 border border-primary bg-primary-subtle bg-opacity-10 mt-2">
                      <div className="fw-bold small text-primary mb-1.5 d-flex align-items-center justify-content-between">
                        <span>
                          <i className="fas fa-undo-alt me-1"></i> Mở lại phiếu về trạng thái Đang xử lý
                        </span>
                        <button
                          type="button"
                          className="btn-close"
                          style={{ fontSize: "10px" }}
                          onClick={() => setShowReopenBox(false)}
                        ></button>
                      </div>
                      <div className="d-flex flex-wrap gap-1 mb-2">
                        {[
                          "KTV bấm nhầm đóng phiếu",
                          "Máy vẫn còn lỗi cần kiểm tra lại",
                          "Cần bổ sung linh kiện thay thế",
                        ].map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className="btn btn-xs btn-outline-secondary py-0.5 px-2 rounded-pill bg-white"
                            style={{ fontSize: "10.5px" }}
                            onClick={() => setReopenReason(tag)}
                          >
                            + {tag}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        className="form-control form-control-sm mb-2"
                        placeholder="Nhập lý do mở lại phiếu (* tối thiểu 3 ký tự)..."
                        value={reopenReason}
                        onChange={(e) => setReopenReason(e.target.value)}
                      />
                      <div className="d-flex gap-2 justify-content-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary py-1 px-2.5"
                          style={{ fontSize: "11.5px" }}
                          disabled={reopening}
                          onClick={() => setShowReopenBox(false)}
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary fw-bold py-1 px-3"
                          style={{ fontSize: "11.5px" }}
                          disabled={reopening || reopenReason.trim().length < 3}
                          onClick={handleReopenTicket}
                        >
                          <i className="fas fa-undo-alt me-1"></i>
                          {reopening ? "Đang mở lại..." : "Xác nhận Mở lại"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* BƯỚC 1: KHẢO SÁT & CHECK-IN */}
              {actionStep === "detail" && (
                <div className="d-flex flex-column gap-3">
                  {/* Khối Check-in GPS */}
                  <div className="p-3 border rounded-3 bg-light">
                    <div className="d-flex justify-content-between align-items-center mb-2 flex-nowrap gap-1">
                      <strong className="small text-nowrap d-flex align-items-center flex-shrink-0">
                        <i className="fas fa-map-pin text-danger me-1"></i> Check-in GPS
                      </strong>
                      {selectedTicket.checkInAt ? (
                        <div className="d-flex align-items-center gap-1.5 flex-shrink-0">
                          <span className="badge bg-success text-nowrap py-1 px-2" style={{ fontSize: "11px", whiteSpace: "nowrap" }}>
                            <i className="fas fa-check me-1"></i> Đã check-in
                          </span>
                          <button
                            type="button"
                            className="btn btn-outline-primary btn-sm py-0.5 px-2 rounded-pill fw-semibold d-inline-flex align-items-center gap-1 shadow-2xs text-nowrap"
                            style={{ fontSize: "11px", whiteSpace: "nowrap" }}
                            onClick={handleCheckIn}
                            disabled={submitting || isSelectedLocked}
                            title="Lấy lại GPS và cập nhật lại check-in"
                          >
                            <i className={`fas fa-sync-alt ${submitting ? "fa-spin" : ""}`}></i>
                            <span>{submitting ? "Đang lấy..." : "Check lại"}</span>
                          </button>
                        </div>
                      ) : (
                        <span className="badge bg-warning text-dark text-nowrap">Chưa check-in</span>
                      )}
                    </div>
                    {selectedTicket.checkInAt ? (
                      <div className="small text-muted font-monospace">
                        Thời gian: {new Date(selectedTicket.checkInAt).toLocaleTimeString("vi-VN")}{" "}
                        {selectedTicket.checkInLat && (
                          <div>
                            Tọa độ: {selectedTicket.checkInLat.toFixed(5)},{" "}
                            {selectedTicket.checkInLng?.toFixed(5)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div>
                        <p className="small text-muted mb-2">
                          Nhấn check-in khi bạn đã có mặt tại văn phòng khách hàng.
                        </p>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm w-100 fw-bold py-2"
                          onClick={handleCheckIn}
                          disabled={submitting || isSelectedLocked}
                        >
                          <i className="fas fa-crosshairs me-1"></i>
                          {submitting ? "Đang lấy GPS..." : "📍 Xác nhận đến nơi (Check-in GPS)"}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Thông tin phân loại phiếu & thiết bị */}
                  <div className="border rounded-3 p-3 bg-white">
                    {selectedTicket.equipmentList && selectedTicket.equipmentList.length > 1 ? (
                      <div className="mb-2">
                        <div className="small text-muted mb-1.5" style={{ fontSize: "11px" }}>
                          Danh sách thiết bị xử lý ({selectedTicket.equipmentList.length} máy):
                        </div>
                        <div className="d-flex flex-column gap-1.5">
                          {selectedTicket.equipmentList.map((eq, idx) => {
                            const eqWorkType = eq.taskWorkType || selectedTicket.type;
                            const eqWorkLabel = TICKET_TYPE_LABELS[eqWorkType] || eqWorkType;
                            return (
                              <div
                                key={eq.id}
                                className="p-2 rounded border bg-light d-flex justify-content-between align-items-center gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="d-flex align-items-center gap-1.5 flex-wrap">
                                    <span className="fw-bold text-dark small text-truncate">
                                      {idx + 1}. {eq.brand && !eq.model?.toLowerCase().startsWith(eq.brand.toLowerCase()) ? `${eq.brand} ${eq.model}` : eq.model}
                                      {eq.serialNumber && (
                                        <span className="text-primary font-monospace ms-1">
                                          (SN: {eq.serialNumber})
                                        </span>
                                      )}
                                    </span>
                                    <span
                                      className="badge bg-primary-subtle text-primary border border-primary-subtle"
                                      style={{ fontSize: "10px" }}
                                    >
                                      {eqWorkLabel}
                                    </span>
                                  </div>
                                  {eq.taskNote && (
                                    <div className="text-dark fw-medium" style={{ fontSize: "11.5px" }}>
                                      <i className="fas fa-tools text-secondary me-1" style={{ fontSize: "10px" }}></i>
                                      {eq.taskNote}
                                    </div>
                                  )}
                                  <div className="text-muted" style={{ fontSize: "11px" }}>
                                    Counter:{" "}
                                    <strong className="font-monospace text-dark">
                                      {(eq.taskCounter ?? eq.currentCounter ?? 0).toLocaleString("vi-VN")}
                                    </strong>
                                    {eq.department?.name ? ` • ${eq.department.name}` : ""}
                                    {eq.locationNote ? ` (${eq.locationNote})` : ""}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-outline-dark py-0.5 px-2 text-nowrap flex-shrink-0"
                                  style={{ fontSize: "11px" }}
                                  onClick={() => handleOpenHistory(eq.id)}
                                >
                                  <i className="fas fa-history text-primary me-1"></i>Lịch sử
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : selectedTicket.equipment ? (
                      <div className="d-flex justify-content-between align-items-start mb-2">
                        <div>
                          <div className="small text-muted" style={{ fontSize: "11px" }}>Thiết bị xử lý (Phiếu máy):</div>
                          <h6 className="fw-bold text-dark mb-0 fs-6">
                            {selectedTicket.equipment.brand &&
                            !selectedTicket.equipment.model?.toLowerCase().startsWith(selectedTicket.equipment.brand.toLowerCase())
                              ? `${selectedTicket.equipment.brand} ${selectedTicket.equipment.model}`
                              : selectedTicket.equipment.model}
                          </h6>
                          {selectedTicket.equipment.serialNumber && (
                            <span className="text-primary font-monospace small fw-semibold">
                              (SN: {selectedTicket.equipment.serialNumber})
                            </span>
                          )}
                        </div>
                        {selectedTicket.equipment.status && (
                          <span className="badge bg-light text-dark border" style={{ fontSize: "10.5px" }}>
                            {STATUS_LABELS[selectedTicket.equipment.status] || selectedTicket.equipment.status}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <div>
                          <div className="small text-muted" style={{ fontSize: "11px" }}>Phân loại phiếu:</div>
                          <h6 className="fw-bold text-dark mb-0 fs-6 d-flex align-items-center gap-1.5 mt-0.5">
                            <i className="fas fa-file-alt text-primary"></i>
                            <span>Phiếu dịch vụ</span>
                          </h6>
                        </div>
                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle" style={{ fontSize: "10.5px" }}>
                          Không kèm máy
                        </span>
                      </div>
                    )}

                    {(!selectedTicket.equipmentList || selectedTicket.equipmentList.length <= 1) &&
                      selectedTicket.equipment?.department && (
                      <div className="small text-info mb-2" style={{ fontSize: "11.5px" }}>
                        <i className="fas fa-door-open me-1"></i>
                        Vị trí máy: {selectedTicket.equipment.department.name}
                        {selectedTicket.equipment.department.building?.name ? ` (${selectedTicket.equipment.department.building.name})` : ""}
                      </div>
                    )}

                    {(!selectedTicket.equipmentList || selectedTicket.equipmentList.length <= 1) &&
                      selectedTicket.equipment?.currentCounter != null && (
                      <div className="small d-flex justify-content-between align-items-center py-1.5 px-2.5 bg-light rounded border mb-2">
                        <span className="text-secondary fw-semibold" style={{ fontSize: "11.5px" }}>
                          <i className="fas fa-tachometer-alt me-1 text-primary"></i> Counter ban đầu:
                        </span>
                        <strong className="text-primary font-monospace fs-6">
                          {selectedTicket.equipment.currentCounter.toLocaleString("vi-VN")}
                        </strong>
                      </div>
                    )}

                    {selectedTicket.description && (
                      <div className="small bg-light p-2 rounded border text-dark mb-2">
                        <span className="text-danger fw-semibold">Nội dung: </span>
                        <span>{selectedTicket.description}</span>
                      </div>
                    )}

                    <div className="small text-muted d-flex justify-content-between align-items-center mb-1" style={{ fontSize: "11px" }}>
                      <span>Tiếp nhận:</span>
                      <span className="font-monospace text-dark">
                        {formatCompactDateTime(selectedTicket.createdAt)}
                      </span>
                    </div>

                    {selectedTicket.slaDueAt && (
                      <div className="small text-muted d-flex justify-content-between align-items-center mb-1" style={{ fontSize: "11px" }}>
                        <span>Hạn xử lý SLA:</span>
                        <span
                          className={`font-monospace fw-semibold ${
                            (selectedTicket.resolvedAt
                              ? new Date(selectedTicket.resolvedAt).getTime() > new Date(selectedTicket.slaDueAt).getTime()
                              : currentTime > 0 && new Date(selectedTicket.slaDueAt).getTime() < currentTime)
                              ? "text-danger"
                              : "text-dark"
                          }`}
                        >
                          {formatCompactDateTime(selectedTicket.slaDueAt)}
                        </span>
                      </div>
                    )}

                    {selectedTicket.resolvedAt && (
                      <div className="small text-success d-flex justify-content-between align-items-center fw-bold" style={{ fontSize: "11px" }}>
                        <span>Thời gian hoàn thành:</span>
                        <span className="font-monospace">
                          {formatCompactDateTime(selectedTicket.resolvedAt)}
                        </span>
                      </div>
                    )}

                    {selectedTicket.equipment?.id && (
                      <button
                        type="button"
                        className={`btn btn-sm w-100 mt-2 py-1.5 d-flex align-items-center justify-content-center gap-1.5 ${
                          hasEquipmentHistoryPerm ? "btn-outline-dark" : "btn-outline-secondary opacity-75"
                        }`}
                        style={{ fontSize: "12px" }}
                        onClick={() => selectedTicket.equipment?.id && handleOpenHistory(selectedTicket.equipment.id)}
                      >
                        <i className={`fas ${hasEquipmentHistoryPerm ? "fa-history text-primary" : "fa-lock text-warning"}`}></i>
                        <span className="fw-semibold">Xem toàn bộ lịch sử máy này</span>
                        {!hasEquipmentHistoryPerm && (
                          <span className="badge bg-warning text-dark" style={{ fontSize: "9.5px" }}>Khóa</span>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Chẩn đoán sự cố */}
                  <div>
                    <label className="form-label small fw-bold text-dark">
                      Chẩn đoán kỹ thuật / Nguyên nhân sự cố:
                    </label>
                    <textarea
                      rows={3}
                      className="form-control form-control-sm"
                      placeholder="VD: Mòn bánh xe cao su khay 1, đứt film sấy, nghẹt mực..."
                      value={diagnosis}
                      disabled={isSelectedLocked}
                      onChange={(e) => setDiagnosis(e.target.value)}
                    ></textarea>
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm mt-2 w-100 fw-semibold"
                      onClick={handleUpdateDiagnosis}
                      disabled={submitting || isSelectedLocked}
                    >
                      <i className="fas fa-save me-1"></i> Lưu chẩn đoán
                    </button>
                  </div>

                  {/* Chụp & Đính kèm ảnh thực tế */}
                  <div className="p-2 border rounded-3 bg-white shadow-sm">
                    <div className="d-flex justify-content-between align-items-center mb-1.5">
                      <span className="small fw-bold text-dark">
                        <i className="fas fa-camera text-primary me-1"></i>{" "}
                        {selectedTicket.equipment ? "Ảnh thực tế thiết bị" : "Ảnh thực tế / biên nhận"}
                      </span>
                      {!isSelectedLocked && (
                        <div className="d-flex gap-1 align-items-center">
                          <button
                            type="button"
                            className="btn btn-sm btn-primary py-0 px-2 fw-semibold d-inline-flex align-items-center gap-1 shadow-2xs"
                            style={{ fontSize: "11px" }}
                            disabled={uploadingPhoto}
                            onClick={() => {
                              setTechMediaKind("PHOTO");
                              setShowTechMediaPicker(true);
                            }}
                          >
                            <i className="fas fa-photo-video"></i>
                            Media Pickup
                          </button>
                          <label className="btn btn-sm btn-outline-primary py-0 px-2 fw-semibold mb-0" style={{ fontSize: "11px" }}>
                            <i className="fas fa-camera me-1"></i>
                            {uploadingPhoto ? "..." : "Chụp nhanh"}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="d-none"
                              disabled={uploadingPhoto || isSelectedLocked}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleTechUploadPhoto(f, "PHOTO");
                                e.target.value = "";
                              }}
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    {selectedTicket.attachments && selectedTicket.attachments.filter(a => a.kind === "PHOTO").length > 0 ? (
                      <div className="d-flex gap-2 overflow-auto py-1">
                        {selectedTicket.attachments.filter(a => a.kind === "PHOTO").map((att) => (
                          <div key={att.id} className="position-relative flex-shrink-0" style={{ width: "80px", height: "80px" }}>
                            <img
                              src={att.url}
                              alt="Ảnh thực tế máy hỏng"
                              className="w-100 h-100 object-fit-cover rounded border"
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-muted text-center py-2" style={{ fontSize: "11px" }}>
                        Chưa có ảnh chụp đính kèm. Chạm &quot;Chụp nhanh&quot; để lưu hình ảnh thực tế.
                      </div>
                    )}
                  </div>

                  <div className="d-flex gap-2 mt-2">
                    <button
                      type="button"
                      className="btn btn-outline-secondary w-50 btn-sm"
                      onClick={() => setActionStep("parts")}
                    >
                      Tiếp theo: Linh kiện &rarr;
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary w-50 btn-sm fw-bold"
                      onClick={() => setActionStep("complete")}
                    >
                      Bỏ qua &rarr; Đóng phiếu
                    </button>
                  </div>
                </div>
              )}

              {/* BƯỚC 2: ĐỀ XUẤT LINH KIỆN */}
              {actionStep === "parts" && (
                <div>
                  <h6 className="fw-bold small mb-2 text-dark">
                    <i className="fas fa-box-open text-primary me-1"></i> Đề xuất xuất linh kiện thay thế
                  </h6>
                  <p className="text-muted" style={{ fontSize: "12px" }}>
                    Phiếu sẽ được gửi ngay cho Thủ kho hoặc Kế toán duyệt theo quy trình FIFO.
                  </p>

                  {isSelectedLocked ? (
                    <div className="alert alert-secondary py-2 px-3 small rounded mb-3">
                      <i className="fas fa-lock me-2 text-muted"></i>
                      Phiếu đã hoàn thành, không thể đề xuất xuất kho linh kiện mới.
                    </div>
                  ) : (
                    <form onSubmit={handleRequestPart} className="d-flex flex-column gap-3">
                      <div>
                        <label className="form-label small fw-bold">Chọn linh kiện cần thay (*):</label>
                        <select
                          className="form-select form-select-sm"
                          value={selectedPartId}
                          onChange={(e) => setSelectedPartId(e.target.value)}
                          required
                        >
                          <option value="">-- Chọn linh kiện trong kho --</option>
                          {parts.map((p) => {
                            const qty = p.currentQuantity ?? p.totalQuantity ?? 0;
                            return (
                              <option key={p.id} value={p.id}>
                                [{p.partCode}] {p.name} (Tồn: {qty.toLocaleString("vi-VN")} {p.unit || "cái"})
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div>
                        <label className="form-label small fw-bold">Số lượng:</label>
                        <input
                          type="number"
                          min={1}
                          className="form-control form-control-sm"
                          value={partQty}
                          onChange={(e) => setPartQty(Number(e.target.value))}
                          required
                        />
                      </div>

                      <div>
                        <label className="form-label small fw-bold">Lý do thay thế:</label>
                        <input
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="VD: Hỏng cụm trống, cần thay gấp..."
                          value={requestReason}
                          onChange={(e) => setRequestReason(e.target.value)}
                        />
                      </div>

                      <button
                        type="submit"
                        className="btn btn-warning btn-sm fw-bold py-2 shadow-sm text-dark"
                        disabled={submittingPart}
                      >
                        <i className="fas fa-paper-plane me-1"></i>
                        {submittingPart ? "Đang gửi..." : "Gửi yêu cầu xuất kho"}
                      </button>
                    </form>
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm"
                      onClick={() => setActionStep("detail")}
                    >
                      &larr; Quay lại
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm fw-bold"
                      onClick={() => setActionStep("complete")}
                    >
                      Chuyển sang Đóng phiếu &rarr;
                    </button>
                  </div>
                </div>
              )}

              {/* BƯỚC 3: GHI COUNTER, CHỮ KÝ VÀ HOÀN TẤT */}
              {actionStep === "complete" && (
                <div className="d-flex flex-column gap-3">
                  {selectedTicket.equipment ? (
                    <>
                      <div className="p-2 border rounded-3 bg-light">
                        <div className="small text-muted">Counter hiện tại của máy:</div>
                        <div className="fw-bold font-monospace text-dark fs-6">
                          {selectedTicket.equipment.currentCounter != null
                            ? `${selectedTicket.equipment.currentCounter.toLocaleString("vi-VN")} bản`
                            : "—"}
                        </div>
                      </div>

                      <div>
                        <div className="d-flex justify-content-between align-items-center mb-1">
                          <label className="form-label small fw-bold text-dark mb-0">
                            Chỉ số Counter chốt sau khi xử lý (*):
                          </label>
                          {meterSource === "OCR" && (
                            <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: "11px" }}>
                              <i className="fas fa-magic me-1"></i>Nguồn: AI OCR
                            </span>
                          )}
                        </div>
                        <div className="input-group input-group-sm">
                          <input
                            type="number"
                            className="form-control form-control-sm font-monospace fw-bold fs-6"
                            value={newCounter}
                            disabled={isSelectedLocked}
                            onChange={(e) => {
                              setNewCounter(e.target.value === "" ? "" : Number(e.target.value));
                              setMeterSource("TECH");
                            }}
                            placeholder="Nhập số counter mới..."
                          />
                          <button
                            type="button"
                            className="btn btn-warning text-dark fw-bold d-inline-flex align-items-center gap-1"
                            disabled={isSelectedLocked}
                            onClick={() => {
                              const latestCounterPhoto = selectedTicket.attachments?.filter(
                                (a) => a.kind === "COUNTER_PHOTO"
                              ).pop();
                              setOcrTargetImage(latestCounterPhoto?.url || null);
                              setShowOcrModal(true);
                            }}
                            title="Quét số tự động qua AI OCR từ ảnh đồng hồ"
                          >
                            <i className="fas fa-magic"></i>
                            <span>Quét OCR</span>
                          </button>
                        </div>
                        {newCounter !== "" &&
                        selectedTicket.equipment.currentCounter != null &&
                        Number(newCounter) < selectedTicket.equipment.currentCounter ? (
                          <div className="p-2.5 rounded-3 border border-warning bg-warning-subtle mt-2">
                            <div className="small fw-bold text-warning-emphasis mb-1">
                              <i className="fas fa-exclamation-triangle me-1"></i>
                              Chỉ số thấp hơn Counter hiện tại ({selectedTicket.equipment.currentCounter.toLocaleString("vi-VN")})
                            </div>
                            <div className="text-muted mb-2" style={{ fontSize: "11px" }}>
                              Trường hợp thay bo mạch/reset số counter sẽ được gửi Kế toán / Giám đốc phê duyệt.
                            </div>
                            <label className="form-label small fw-bold text-dark mb-1">
                              Lý do điều chỉnh giảm (*):
                            </label>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={adjustmentReason}
                              disabled={isSelectedLocked}
                              onChange={(e) => setAdjustmentReason(e.target.value)}
                              placeholder="VD: Thay bo mạch chính mới, reset counter..."
                            />
                          </div>
                        ) : (
                          <div className="text-muted mt-1" style={{ fontSize: "11px" }}>
                            * Thông thường chỉ số mới phải lớn hơn hoặc bằng Counter ban đầu.
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="p-2.5 rounded-3 border bg-light text-secondary small d-flex align-items-center gap-2">
                      <i className="fas fa-file-alt text-primary fs-5"></i>
                      <div>
                        <strong className="text-dark">Phiếu dịch vụ (Không kèm máy)</strong>
                        <div className="text-muted" style={{ fontSize: "11.5px" }}>
                          Không yêu cầu chốt chỉ số Counter khi đóng phiếu.
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Chữ ký khách hàng */}
                  <div ref={signatureRef}>
                    <label className="form-label small fw-bold text-dark d-flex justify-content-between align-items-center">
                      <span>
                        <i className="fas fa-pen-nib text-primary me-1"></i> Khách hàng ký nhận:
                      </span>
                      {!isSelectedLocked && signature && (
                        <button
                          type="button"
                          className="btn btn-link text-danger p-0 text-decoration-none small"
                          style={{ fontSize: "11px" }}
                          onClick={() => setSignature(null)}
                        >
                          Xóa chữ ký
                        </button>
                      )}
                    </label>
                    <div className="border rounded-3 p-1 bg-white shadow-sm">
                      <SignatureCanvas
                        value={signature}
                        disabled={isSelectedLocked}
                        onChange={(val) => setSignature(val)}
                      />
                    </div>
                    <div className="text-muted text-center mt-1" style={{ fontSize: "11px" }}>
                      Đưa điện thoại để khách hàng ký tên trực tiếp lên ô trên
                    </div>
                  </div>

                  <div>
                    <label className="form-label small fw-bold">Ghi chú hoàn thành:</label>
                    <textarea
                      rows={2}
                      className="form-control form-control-sm"
                      placeholder="Ghi chú thêm nếu có..."
                      value={closingNote}
                      disabled={isSelectedLocked}
                      onChange={(e) => setClosingNote(e.target.value)}
                    ></textarea>
                  </div>

                  <div className="d-grid gap-2 mt-2">
                    {isSelectedCompleted ? (
                      isSuperAdmin ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm py-2.5 fw-bold fs-6 shadow"
                          onClick={handleCompleteTicket}
                          disabled={submitting}
                        >
                          <i className="fas fa-save me-1"></i>
                          {submitting ? "Đang xử lý..." : "Cập nhật lại kết quả hoàn thành"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm py-2.5 fw-bold fs-6 shadow"
                          disabled
                        >
                          <i className="fas fa-lock me-1"></i> Phiếu đã hoàn thành (Đã khóa)
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        className="btn btn-success btn-sm py-2.5 fw-bold fs-6 shadow"
                        onClick={handleCompleteTicket}
                        disabled={submitting}
                      >
                        <i className="fas fa-check-double me-1"></i>
                        {submitting ? "Đang xử lý..." : "Xác nhận & Hoàn tất Phiếu kỹ thuật"}
                      </button>
                    )}
                    <a
                      href={`/tickets/${selectedTicket.id}/print`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-outline-dark btn-sm py-2 fw-semibold d-flex align-items-center justify-content-center gap-1.5 shadow-2xs"
                    >
                      <i className="fas fa-print"></i>
                      <span>In phiếu kỹ thuật A4</span>
                    </a>
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm"
                      onClick={() => setActionStep("detail")}
                    >
                      &larr; Quay lại khảo sát
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL QUÉT QR / TRA CỨU THIẾT BỊ ================= */}
      {showQRModal && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 bg-dark bg-opacity-75 d-flex flex-column justify-content-end justify-content-md-center align-items-center"
          style={{ zIndex: 1060 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowQRModal(false);
              setQrResult(null);
            }
          }}
        >
          <div
            className="bg-white shadow-lg w-100 overflow-hidden d-flex flex-column"
            style={{
              height: "100dvh",
              maxHeight: "100dvh",
              maxWidth: "540px",
              margin: "0 auto",
            }}
          >
            {/* Header Modal QR: Căn trái, căn đều trên dưới */}
            <div
              className="px-3 bg-dark text-white d-flex align-items-center justify-content-between flex-shrink-0"
              style={{
                minHeight: "52px",
                paddingTop: "calc(0.75rem + env(safe-area-inset-top, 0px))",
                paddingBottom: "0.75rem",
              }}
            >
              <strong className="small my-auto d-flex align-items-center gap-1.5 text-truncate">
                <i className="fas fa-qrcode text-warning me-1"></i> Quét / Tra Cứu Thiết Bị
              </strong>

              <button
                type="button"
                className="btn-close btn-close-white ms-2 flex-shrink-0 my-auto"
                onClick={() => {
                  setShowQRModal(false);
                  setQrResult(null);
                }}
                aria-label="Đóng"
              ></button>
            </div>

            <div
              className="p-3 overflow-y-auto flex-grow-1"
              style={{
                overscrollBehavior: "contain",
                WebkitOverflowScrolling: "touch",
                paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))",
              }}
            >
              {/* Nút bật Camera quét trực tiếp */}
              <button
                type="button"
                className="btn btn-warning w-100 fw-bold mb-3 py-2.5 shadow-sm d-flex align-items-center justify-content-center gap-2 text-dark"
                onClick={() => setShowCameraScanner(true)}
              >
                <i className="fas fa-camera fa-lg text-dark"></i>
                Bật Camera Quét Tem QR Trực Tiếp
              </button>

              <div className="d-flex align-items-center mb-3">
                <hr className="flex-grow-1 my-0 text-muted" />
                <span className="px-2 text-muted small" style={{ fontSize: "11px" }}>HOẶC NHẬP TAY</span>
                <hr className="flex-grow-1 my-0 text-muted" />
              </div>

              {/* Ô tìm kiếm mã QR / Serial */}
              <div className="input-group input-group-sm mb-3">
                <input
                  type="text"
                  className="form-control"
                  placeholder="Nhập mã QR hoặc số Serial (S/N)..."
                  value={qrQuery}
                  onChange={(e) => setQrQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSearchQR();
                  }}
                />
                <button
                  className="btn btn-primary fw-bold"
                  onClick={() => handleSearchQR()}
                  disabled={qrSearching}
                >
                  {qrSearching ? "Tìm..." : "Tra cứu"}
                </button>
              </div>

              {/* Kết quả tìm kiếm thiết bị */}
              {qrResult ? (
                <div className="border rounded-3 p-3 bg-light">
                  <div className="d-flex justify-content-between align-items-start mb-2">
                    <div>
                      <h6 className="fw-bold text-dark mb-0">
                        {qrResult.brand ? `${qrResult.brand} ` : ""}
                        {qrResult.model}
                      </h6>
                      {qrResult.serialNumber && (
                        <div className="text-primary font-monospace small">#{qrResult.serialNumber}</div>
                      )}
                    </div>
                    <span className="badge bg-success">{qrResult.status}</span>
                  </div>

                  <div className="small text-muted d-flex flex-column gap-1 mb-3">
                    <div>
                      <strong className="text-dark">Khách hàng: </strong>
                      {qrResult.customer?.name || "Trong kho"}
                    </div>
                    {qrResult.customer?.phone && (
                      <div className="d-flex align-items-center gap-1">
                        <strong className="text-dark">SĐT liên hệ: </strong>
                        {qrResult.customer.phone.includes("*") ? (
                          <span className="text-muted fw-medium font-monospace d-inline-flex align-items-center gap-1" title="Số điện thoại bị ẩn do chưa được cấp quyền xem SĐT">
                            <i className="fas fa-lock small"></i>
                            <span>{qrResult.customer.phone}</span>
                          </span>
                        ) : (
                          <a
                            href={`tel:${qrResult.customer.phone}`}
                            className="text-success fw-bold text-decoration-none d-inline-flex align-items-center gap-1"
                          >
                            <i className="fas fa-phone-alt"></i>
                            <span>{qrResult.customer.phone}</span>
                          </a>
                        )}
                      </div>
                    )}
                    <div>
                      <strong className="text-dark">Địa chỉ: </strong>
                      {qrResult.customer?.address || "—"}
                    </div>
                    <div>
                      <strong className="text-dark">Vị trí: </strong>
                      {qrResult.department
                        ? `${qrResult.department.name} (${qrResult.department.building?.name || ""})`
                        : "Chưa cập nhật"}
                    </div>
                    <div>
                      <strong className="text-dark">Counter hiện tại: </strong>
                      <span className="text-primary font-monospace fw-bold">
                        {qrResult.currentCounter.toLocaleString("vi-VN")}
                      </span>
                    </div>
                  </div>

                  {/* Nút hành động nhanh */}
                  <div className="d-grid gap-2">
                    <button
                      type="button"
                      className="btn btn-danger btn-sm fw-bold"
                      onClick={() => setShowQuickTicket(true)}
                    >
                      <i className="fas fa-tools me-1"></i> Tạo phiếu kỹ thuật cho máy này
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${hasEquipmentHistoryPerm ? "btn-outline-dark" : "btn-outline-secondary opacity-75"}`}
                      onClick={() => handleOpenHistory(qrResult.id)}
                      title={hasEquipmentHistoryPerm ? "Xem toàn bộ lịch sử sửa chữa & linh kiện của máy" : "Bạn không có quyền xem lịch sử máy"}
                    >
                      <i className={`fas ${hasEquipmentHistoryPerm ? "fa-history text-primary" : "fa-lock text-warning"} me-1.5`}></i>
                      <span className="fw-semibold">Xem toàn bộ lịch sử máy</span>
                      {!hasEquipmentHistoryPerm && (
                        <span className="badge bg-warning text-dark ms-1.5" style={{ fontSize: "10px" }}>
                          Khóa quyền
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Form tạo nhanh ticket */}
                  {showQuickTicket && (
                    <form onSubmit={handleCreateQuickTicket} className="mt-3 pt-3 border-top">
                      <div className="mb-2">
                        <label className="form-label small fw-bold">Loại yêu cầu:</label>
                        <select
                          className="form-select form-select-sm"
                          value={quickTicketType}
                          onChange={(e) => setQuickTicketType(e.target.value)}
                        >
                          <option value="REPAIR">Sửa chữa sự cố</option>
                          <option value="MAINTENANCE">Bảo trì định kỳ</option>
                          <option value="INSPECTION">Kiểm tra máy</option>
                        </select>
                      </div>
                      <div className="mb-2">
                        <label className="form-label small fw-bold">Nội dung yêu cầu kỹ thuật (*):</label>
                        <textarea
                          rows={2}
                          className="form-control form-control-sm"
                          placeholder="Mô tả hiện tượng hỏng..."
                          value={quickTicketDesc}
                          onChange={(e) => setQuickTicketDesc(e.target.value)}
                          required
                        ></textarea>
                      </div>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary w-50"
                          onClick={() => setShowQuickTicket(false)}
                        >
                          Hủy
                        </button>
                        <button
                          type="submit"
                          className="btn btn-sm btn-danger w-50 fw-bold"
                          disabled={submitting}
                        >
                          Tạo phiếu kỹ thuật
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="text-center py-4 border rounded-3 border-dashed">
                  <i className="fas fa-barcode fa-2x text-muted mb-2"></i>
                  <div className="small text-muted">
                    Nhập mã định danh dán trên thân máy hoặc dán mã QR để truy xuất hồ sơ tức thì.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL LỊCH SỬ KỸ THUẬT & SỬA CHỮA THIẾT BỊ ================= */}
      {showHistoryModal && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 bg-dark bg-opacity-75 d-flex flex-column justify-content-end justify-content-md-center align-items-center"
          style={{ zIndex: 1070 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowHistoryModal(false);
            }
          }}
        >
          <div
            className="bg-white shadow-lg w-100 overflow-hidden d-flex flex-column"
            style={{
              height: "100dvh",
              maxHeight: "100dvh",
              maxWidth: "540px",
              margin: "0 auto",
            }}
          >
            {/* Header Modal */}
            <div
              className="px-3 bg-dark text-white d-flex align-items-center justify-content-between flex-shrink-0"
              style={{
                minHeight: "52px",
                paddingTop: "calc(0.75rem + env(safe-area-inset-top, 0px))",
                paddingBottom: "0.75rem",
              }}
            >
              <div className="d-flex align-items-center gap-2 min-w-0">
                <i className="fas fa-history text-warning flex-shrink-0"></i>
                <div className="text-truncate">
                  <div className="fw-bold small text-truncate text-white">
                    {equipmentHistory ? (
                      equipmentHistory.brand && !equipmentHistory.model.toLowerCase().startsWith(equipmentHistory.brand.toLowerCase())
                        ? `${equipmentHistory.brand} ${equipmentHistory.model}`
                        : equipmentHistory.model
                    ) : (
                      "Lịch sử thiết bị"
                    )}
                  </div>
                  {equipmentHistory?.serialNumber && (
                    <div className="font-monospace text-warning-subtle" style={{ fontSize: "11px" }}>
                      SN: #{equipmentHistory.serialNumber}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="btn-close btn-close-white ms-2 flex-shrink-0"
                onClick={() => setShowHistoryModal(false)}
                aria-label="Đóng"
              ></button>
            </div>

            {/* Body */}
            <div
              className="p-3 overflow-y-auto flex-grow-1 bg-light"
              style={{
                overscrollBehavior: "contain",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {historyLoading ? (
                <div className="py-5 text-center">
                  <div className="spinner-border text-primary spinner-border-sm me-2" role="status"></div>
                  <span className="small text-muted">Đang tải lịch sử kỹ thuật máy...</span>
                </div>
              ) : !equipmentHistory ? (
                <div className="text-center py-5">
                  <i className="fas fa-exclamation-triangle fa-2x text-warning mb-2"></i>
                  <p className="text-muted small">Không tìm thấy thông tin hoặc bạn không có quyền xem lịch sử máy.</p>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => setShowHistoryModal(false)}
                  >
                    Đóng
                  </button>
                </div>
              ) : (
                <>
                  {/* Card thông tin tóm tắt máy */}
                  <div className="card shadow-sm border-0 rounded-3 mb-3 p-3 bg-white">
                    <div className="d-flex justify-content-between align-items-start mb-2">
                      <div>
                        <div className="fw-bold text-dark fs-6">
                          {equipmentHistory.brand && !equipmentHistory.model.toLowerCase().startsWith(equipmentHistory.brand.toLowerCase())
                            ? `${equipmentHistory.brand} ${equipmentHistory.model}`
                            : equipmentHistory.model}
                        </div>
                        {equipmentHistory.serialNumber && (
                          <span className="text-primary font-monospace small fw-semibold">
                            #{equipmentHistory.serialNumber}
                          </span>
                        )}
                        {equipmentHistory.code && (
                          <span className="badge bg-light text-secondary border font-monospace ms-1.5" style={{ fontSize: "10.5px" }}>
                            {equipmentHistory.code}
                          </span>
                        )}
                      </div>
                      <span className="badge bg-primary text-uppercase" style={{ fontSize: "10.5px" }}>
                        {STATUS_LABELS[equipmentHistory.status] || equipmentHistory.status}
                      </span>
                    </div>

                    {/* Vị trí & Khách hàng */}
                    <div className="small text-muted mb-2" style={{ fontSize: "12px" }}>
                      <div className="text-dark fw-semibold">
                        <i className="fas fa-building text-secondary me-1.5"></i>
                        {equipmentHistory.customer?.name || "Trong kho công ty"}
                      </div>
                      {equipmentHistory.department && (
                        <div className="text-info-emphasis mt-0.5">
                          <i className="fas fa-door-open me-1.5 text-info"></i>
                          {equipmentHistory.department.name}
                          {equipmentHistory.department.building?.name
                            ? ` • ${equipmentHistory.department.building.name}`
                            : ""}
                        </div>
                      )}
                      {equipmentHistory.customer?.address && (
                        <div className="text-truncate mt-0.5">
                          <i className="fas fa-map-marker-alt text-danger me-1.5"></i>
                          {equipmentHistory.customer.address}
                        </div>
                      )}
                    </div>

                    {/* Counter hiện tại */}
                    <div className="d-flex justify-content-between align-items-center p-2 rounded bg-light border">
                      <span className="small text-secondary fw-semibold">
                        <i className="fas fa-tachometer-alt text-primary me-1.5"></i>
                        Counter hiện tại:
                      </span>
                      <span className="font-monospace fw-bold text-primary fs-6">
                        {equipmentHistory.currentCounter.toLocaleString("vi-VN")} <span className="small fw-normal text-muted">bản in</span>
                      </span>
                    </div>
                  </div>

                  {/* Tabs phân mục lịch sử */}
                  <div className="nav nav-pills nav-fill mb-3 bg-white p-1 rounded-3 border shadow-2xs gap-1">
                    <button
                      type="button"
                      className={`nav-link py-1.5 px-1 small fw-bold rounded-2 ${
                        historyActiveTab === "tickets" ? "active bg-primary text-white" : "text-secondary"
                      }`}
                      style={{ fontSize: "11px" }}
                      onClick={() => setHistoryActiveTab("tickets")}
                    >
                      <i className="fas fa-tools me-1"></i>
                      Sự cố ({equipmentHistory.tickets?.length || 0})
                    </button>
                    <button
                      type="button"
                      className={`nav-link py-1.5 px-1 small fw-bold rounded-2 ${
                        historyActiveTab === "parts" ? "active bg-primary text-white" : "text-secondary"
                      }`}
                      style={{ fontSize: "11px" }}
                      onClick={() => setHistoryActiveTab("parts")}
                    >
                      <i className="fas fa-cogs me-1"></i>
                      Linh kiện ({equipmentHistory.partHistory?.length || 0})
                    </button>
                    <button
                      type="button"
                      className={`nav-link py-1.5 px-1 small fw-bold rounded-2 ${
                        historyActiveTab === "meter" ? "active bg-primary text-white" : "text-secondary"
                      }`}
                      style={{ fontSize: "11px" }}
                      onClick={() => setHistoryActiveTab("meter")}
                    >
                      <i className="fas fa-tachometer-alt me-1"></i>
                      Counter ({equipmentHistory.meterLogs?.length || 0})
                    </button>
                    <button
                      type="button"
                      className={`nav-link py-1.5 px-1 small fw-bold rounded-2 ${
                        historyActiveTab === "status" ? "active bg-primary text-white" : "text-secondary"
                      }`}
                      style={{ fontSize: "11px" }}
                      onClick={() => setHistoryActiveTab("status")}
                    >
                      <i className="fas fa-exchange-alt me-1"></i>
                      Vòng đời ({equipmentHistory.statusHistory?.length || 0})
                    </button>
                  </div>

                  {/* TAB 1: SỰ CỐ & SỬA CHỮA */}
                  {historyActiveTab === "tickets" && (
                    <div className="d-flex flex-column gap-2.5">
                      {equipmentHistory.tickets.length === 0 ? (
                        <div className="card border-0 p-4 text-center rounded-3 shadow-2xs bg-white">
                          <i className="fas fa-clipboard-check fa-2x text-success mb-2"></i>
                          <div className="fw-semibold text-dark small">Không có dữ liệu sự cố</div>
                          <div className="text-muted" style={{ fontSize: "12px" }}>
                            Máy hoạt động tốt, chưa ghi nhận ca sửa chữa hoặc sự cố nào.
                          </div>
                        </div>
                      ) : (
                        equipmentHistory.tickets.map((t) => (
                          <div key={t.id} className="card border-0 rounded-3 shadow-2xs bg-white p-3">
                            <div className="d-flex justify-content-between align-items-center mb-1.5">
                              <span className="badge bg-light text-primary font-monospace border fw-bold">
                                {t.code}
                              </span>
                              <span className="badge bg-secondary-subtle text-secondary-emphasis" style={{ fontSize: "10.5px" }}>
                                {TICKET_STATUS_LABELS[t.status] || t.status}
                              </span>
                            </div>

                            <div className="d-flex justify-content-between align-items-center text-muted small mb-2" style={{ fontSize: "11px" }}>
                              <span>
                                <i className="far fa-calendar-alt me-1"></i>
                                {new Date(t.createdAt).toLocaleDateString("vi-VN", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                              <span className="badge bg-info-subtle text-info-emphasis">
                                {TICKET_TYPE_LABELS[t.type] || t.type}
                              </span>
                            </div>

                            {/* Nội dung phiếu */}
                            <div className="small text-dark mb-2">
                              <span className="text-danger fw-semibold">Nội dung: </span>
                              <span>{t.description}</span>
                            </div>

                            {/* Chẩn đoán & giải pháp */}
                            {t.diagnosis && (
                              <div className="p-2 rounded bg-light border small text-dark mb-2" style={{ fontSize: "11.5px" }}>
                                <span className="text-success fw-bold">
                                  <i className="fas fa-stethoscope me-1"></i>Xử lý:{" "}
                                </span>
                                <span>{t.diagnosis}</span>
                              </div>
                            )}

                            {/* Linh kiện đã dùng trong phiếu này */}
                            {t.partsUsed && t.partsUsed.length > 0 && (
                              <div className="border-top pt-2 mt-1">
                                <div className="text-muted fw-semibold mb-1" style={{ fontSize: "11px" }}>
                                  <i className="fas fa-cogs text-warning me-1"></i>Linh kiện thay thế:
                                </div>
                                <div className="d-flex flex-wrap gap-1">
                                  {t.partsUsed.map((pu) => (
                                    <span key={pu.id} className="badge bg-warning-subtle text-dark border" style={{ fontSize: "10.5px" }}>
                                      {pu.part.name} x{pu.quantity} {pu.part.unit}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Footer card ticket: KTV phụ trách + counter chốt */}
                            <div className="d-flex justify-content-between align-items-center pt-2 mt-2 border-top text-muted" style={{ fontSize: "11px" }}>
                              <span>
                                <i className="fas fa-user-tie me-1"></i>
                                KTV: <strong>{t.assignee?.name || "Chưa gán"}</strong>
                              </span>
                              {t.counterAtClose != null && (
                                <span>
                                  Counter chốt: <strong className="text-primary font-monospace">{t.counterAtClose.toLocaleString("vi-VN")}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB 2: LINH KIỆN ĐÃ THAY */}
                  {historyActiveTab === "parts" && (
                    <div className="d-flex flex-column gap-2.5">
                      {equipmentHistory.partHistory.length === 0 ? (
                        <div className="card border-0 p-4 text-center rounded-3 shadow-2xs bg-white">
                          <i className="fas fa-box-open fa-2x text-muted mb-2"></i>
                          <div className="fw-semibold text-dark small">Chưa thay thế linh kiện</div>
                          <div className="text-muted" style={{ fontSize: "12px" }}>
                            Máy chưa phát sinh lần thay thế linh kiện hoặc vật tư tiêu hao nào.
                          </div>
                        </div>
                      ) : (
                        equipmentHistory.partHistory.map((ph) => (
                          <div key={ph.id} className="card border-0 rounded-3 shadow-2xs bg-white p-3">
                            <div className="d-flex justify-content-between align-items-start mb-1">
                              <div>
                                <div className="fw-bold text-dark small">{ph.part.name}</div>
                                <div className="text-muted font-monospace" style={{ fontSize: "11px" }}>
                                  Mã VT: {ph.part.partCode}
                                </div>
                              </div>
                              <span className="badge bg-primary fs-6 px-2.5 py-1 font-monospace">
                                x{ph.quantity} <span className="small fw-normal">{ph.part.unit}</span>
                              </span>
                            </div>

                            <div className="d-flex justify-content-between align-items-center pt-2 mt-2 border-top text-muted small" style={{ fontSize: "11px" }}>
                              <span>
                                <i className="far fa-clock me-1"></i>
                                {new Date(ph.replacedAt).toLocaleDateString("vi-VN", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                })}
                              </span>
                              {ph.ticket?.code && (
                                <span className="font-monospace text-primary">
                                  Phiếu: #{ph.ticket.code}
                                </span>
                              )}
                              <span>
                                {ph.oldPartReturned ? (
                                  <span className="text-success fw-semibold">
                                    <i className="fas fa-check-circle me-1"></i>Đã thu hồi xác
                                  </span>
                                ) : (
                                  <span className="text-secondary">Chưa thu hồi</span>
                                )}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB 3: LỊCH SỬ COUNTER */}
                  {historyActiveTab === "meter" && (
                    <div className="card border-0 rounded-3 shadow-2xs bg-white overflow-hidden">
                      {equipmentHistory.meterLogs.length === 0 ? (
                        <div className="p-4 text-center">
                          <i className="fas fa-tachometer-alt fa-2x text-muted mb-2"></i>
                          <div className="fw-semibold text-dark small">Chưa có dữ liệu Counter</div>
                          <div className="text-muted" style={{ fontSize: "12px" }}>
                            Chưa có lần chốt counter nào được ghi nhận cho thiết bị này.
                          </div>
                        </div>
                      ) : (
                        <div className="table-responsive">
                          <table className="table table-sm table-hover mb-0" style={{ fontSize: "12px" }}>
                            <thead className="table-light">
                              <tr>
                                <th className="px-3 py-2">Ngày chốt</th>
                                <th className="py-2 text-end">Chỉ số Counter</th>
                                <th className="py-2 text-center">Nguồn</th>
                              </tr>
                            </thead>
                            <tbody>
                              {equipmentHistory.meterLogs.map((m) => (
                                <tr key={m.id}>
                                  <td className="px-3 py-2 text-muted font-monospace">
                                    {new Date(m.logDate).toLocaleDateString("vi-VN", {
                                      day: "2-digit",
                                      month: "2-digit",
                                      year: "numeric",
                                    })}
                                  </td>
                                  <td className="py-2 text-end font-monospace fw-bold text-primary">
                                    {m.counterValue.toLocaleString("vi-VN")}
                                  </td>
                                  <td className="py-2 text-center">
                                    <span
                                      className={`badge ${
                                        m.source === "OCR"
                                          ? "bg-info-subtle text-info-emphasis border border-info"
                                          : m.source === "TECH"
                                          ? "bg-success-subtle text-success-emphasis"
                                          : "bg-light text-secondary border"
                                      }`}
                                      style={{ fontSize: "10px" }}
                                    >
                                      {m.source === "OCR" ? "AI OCR" : m.source === "TECH" ? "KTV" : m.source}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: BIẾN ĐỘNG TRẠNG THÁI */}
                  {historyActiveTab === "status" && (
                    <div className="d-flex flex-column gap-2.5">
                      {equipmentHistory.statusHistory.length === 0 ? (
                        <div className="card border-0 p-4 text-center rounded-3 shadow-2xs bg-white">
                          <i className="fas fa-history fa-2x text-muted mb-2"></i>
                          <div className="fw-semibold text-dark small">Chưa có biến động trạng thái</div>
                          <div className="text-muted" style={{ fontSize: "12px" }}>
                            Trạng thái máy vẫn giữ nguyên từ lúc nhập hệ thống.
                          </div>
                        </div>
                      ) : (
                        equipmentHistory.statusHistory.map((sh) => (
                          <div key={sh.id} className="card border-0 rounded-3 shadow-2xs bg-white p-2.5">
                            <div className="d-flex justify-content-between align-items-center mb-1">
                              <span className="small text-muted font-monospace" style={{ fontSize: "11px" }}>
                                {new Date(sh.changedAt).toLocaleString("vi-VN", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                              <div className="d-flex align-items-center gap-1">
                                {sh.fromStatus && (
                                  <>
                                    <span className="badge bg-light text-secondary border" style={{ fontSize: "10px" }}>
                                      {STATUS_LABELS[sh.fromStatus] || sh.fromStatus}
                                    </span>
                                    <i className="fas fa-arrow-right text-muted" style={{ fontSize: "9px" }}></i>
                                  </>
                                )}
                                <span className="badge bg-primary" style={{ fontSize: "10px" }}>
                                  {STATUS_LABELS[sh.toStatus] || sh.toStatus}
                                </span>
                              </div>
                            </div>
                            {sh.note && (
                              <div className="small text-muted bg-light p-1.5 rounded border mt-1" style={{ fontSize: "11px" }}>
                                <i className="fas fa-comment-alt me-1 text-secondary"></i>
                                {sh.note}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer Modal: Đóng và Tạo phiếu */}
            <div
              className="p-3 bg-white border-top d-flex gap-2 flex-shrink-0"
              style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))" }}
            >
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm w-50 py-2 fw-semibold"
                onClick={() => setShowHistoryModal(false)}
              >
                Đóng
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm w-50 py-2 fw-bold"
                onClick={() => {
                  setShowHistoryModal(false);
                  if (equipmentHistory) {
                    setQrResult({
                      id: equipmentHistory.id,
                      serialNumber: equipmentHistory.serialNumber,
                      model: equipmentHistory.model,
                      brand: equipmentHistory.brand,
                      status: equipmentHistory.status,
                      currentCounter: equipmentHistory.currentCounter,
                      qrCode: equipmentHistory.qrCode,
                      healthScore: equipmentHistory.healthScore,
                      customer: equipmentHistory.customer,
                      department: equipmentHistory.department,
                    });
                    setShowQRModal(true);
                    setShowQuickTicket(true);
                  }
                }}
              >
                <i className="fas fa-tools me-1"></i> Tạo phiếu máy này
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= BOTTOM NAVIGATION BAR (PWA) ================= */}
      <nav
        className="position-fixed bottom-0 start-50 translate-middle-x w-100 bg-white border-top d-flex justify-content-around align-items-center shadow"
        style={{
          maxWidth: "480px",
          height: "64px",
          zIndex: 1040,
        }}
      >
        {/* Tab Việc của tôi */}
        <button
          type="button"
          className={`btn border-0 p-0 d-flex flex-column align-items-center ${
            activeTab === "jobs" ? "text-primary" : "text-muted"
          }`}
          style={{ fontSize: "11px" }}
          onClick={() => setActiveTab("jobs")}
        >
          <i className="fas fa-clipboard-list fs-5 mb-0.5"></i>
          <span className="fw-semibold">Việc của tôi</span>
        </button>

        {/* Nút Nổi FAB Quét QR ở Trung Tâm - Bấm 1 chạm mở thẳng Camera */}
        <button
          type="button"
          className="btn btn-warning rounded-circle shadow-lg d-flex align-items-center justify-content-center text-dark border-3 border-white position-relative"
          style={{
            width: "56px",
            height: "56px",
            top: "-16px",
            boxShadow: "0 4px 16px rgba(255, 193, 7, 0.5)",
          }}
          onClick={() => setShowCameraScanner(true)}
          title="Bấm để mở Camera quét mã QR máy"
        >
          <i className="fas fa-qrcode fs-3 text-dark"></i>
        </button>

        {/* Tab Kho Linh kiện */}
        <button
          type="button"
          className={`btn border-0 p-0 d-flex flex-column align-items-center ${
            activeTab === "parts" ? "text-primary" : "text-muted"
          }`}
          style={{ fontSize: "11px" }}
          onClick={() => setActiveTab("parts")}
        >
          <i className="fas fa-boxes fs-5 mb-0.5"></i>
          <span className="fw-semibold">Kho linh kiện</span>
        </button>

        {/* Tab Cá nhân */}
        <button
          type="button"
          className={`btn border-0 p-0 d-flex flex-column align-items-center ${
            activeTab === "profile" ? "text-primary" : "text-muted"
          }`}
          style={{ fontSize: "11px" }}
          onClick={() => setActiveTab("profile")}
        >
          <i className="fas fa-user-circle fs-5 mb-0.5"></i>
          <span className="fw-semibold">Cá nhân</span>
        </button>
      </nav>
      {/* Component Camera Barcode / QR Scanner */}
      <CameraQRScanner
        isOpen={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        onScan={(code) => {
          setShowCameraScanner(false);
          setShowQRModal(true);
          setQrQuery(code);
          handleSearchQR(code);
        }}
      />

      {/* Modal Media Pickup cho Kỹ thuật viên */}
      <FileManager
        isOpen={showTechMediaPicker}
        onClose={() => setShowTechMediaPicker(false)}
        mode="image"
        multiSelect={true}
        onSelectFiles={handleTechSelectMediaPhotos}
        onSelectFile={(url) => handleTechSelectMediaPhotos([url])}
        zIndex={1200}
        title="Thư viện Media — Chọn ảnh đính kèm phiếu kỹ thuật"
      />

      {/* Modal AI OCR Quét số Counter */}
      <MeterOcrModal
        isOpen={showOcrModal}
        onClose={() => setShowOcrModal(false)}
        imageSrc={ocrTargetImage}
        previousCounter={selectedTicket?.equipment?.currentCounter ?? null}
        equipmentModel={
          selectedTicket?.equipment
            ? `${selectedTicket.equipment.brand || ""} ${selectedTicket.equipment.model}`.trim()
            : null
        }
        onApplyCounter={(val, _src, details) => {
          setNewCounter(val);
          setMeterSource("OCR");
          toast.success(
            `Đã nhận diện thành công: ${val.toLocaleString("vi-VN")}${
              details?.candidateLabel ? ` (${details.candidateLabel})` : ""
            }`
          );
        }}
      />

      {/* Quản lý Hàng đợi Đồng bộ Ngoại tuyến */}
      <OfflineSyncManager />
    </div>
  );
}
