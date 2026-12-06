const numberFormatter = new Intl.NumberFormat("vi-VN");
const timeZone = "Asia/Ho_Chi_Minh";
const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short", timeZone,
});
const dateFormatter = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone });
const timeFormatter = new Intl.DateTimeFormat("vi-VN", { timeStyle: "short", timeZone });

export const formatNumber = (value: number) => numberFormatter.format(value);

export const formatCompactNumber = (value: number) =>
  new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export const formatPercent = (value: number, fractionDigits = 0) =>
  `${value.toLocaleString("vi-VN", { maximumFractionDigits: fractionDigits })}%`;

export function formatAccuracy(rate: number | null | undefined) {
  return rate == null || !Number.isFinite(rate) ? "Chưa được đánh giá" : formatPercent(rate * 100, 1);
}

function formatTimestamp(formatter: Intl.DateTimeFormat, value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "—" : formatter.format(date);
}

export const formatVietnamDateTime = (value?: string | Date | null) => formatTimestamp(dateTimeFormatter, value);
export const formatVietnamDate = (value?: string | Date | null) => formatTimestamp(dateFormatter, value);
export const formatVietnamTime = (value?: string | Date | null) => formatTimestamp(timeFormatter, value);

export const contributionAccuracyDescription =
  "Tính từ các đánh giá nhận định đủ điều kiện đã được xử lý.";

export function formatAccuracyCounts(correct?: number | null, incorrect?: number | null) {
  if (correct == null || incorrect == null) return "Thiếu số liệu nhận định";
  if (correct + incorrect === 0) return "0 nhận định đã xác minh";
  return `${formatNumber(correct)} đúng, ${formatNumber(incorrect)} sai`;
}
