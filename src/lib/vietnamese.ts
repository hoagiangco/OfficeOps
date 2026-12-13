/**
 * Tiện ích chuẩn hóa tiếng Việt dùng chung cho cả Server và Client:
 * - Chuyển đổi mọi bảng mã Unicode Tổ hợp (NFD), Windows-1258 pha trộn về chuẩn Unicode Dựng sẵn (NFC)
 * - Chuẩn hóa chuỗi tìm kiếm không phân biệt hoa/thường, có dấu/không dấu, NFC/NFD
 */

export function normalizeNFC(str: string): string {
  return str.normalize("NFC");
}

export function normalizeVietnameseSearch(str?: string | null): string {
  if (!str) return "";
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function includesVietnamese(
  haystack?: string | null,
  needle?: string | null
): boolean {
  const q = normalizeVietnameseSearch(needle);
  if (!q) return true;
  if (!haystack) return false;
  return normalizeVietnameseSearch(haystack).includes(q);
}
