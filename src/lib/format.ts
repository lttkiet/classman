import type { Language } from "@/lib/i18n";

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
const DEFAULT_CURRENCY = "VND";

function localeFor(language: Language) {
  return language === "vi" ? "vi-VN" : "en";
}

function safeFormatDate(date: Date | string, locale: string, options: Intl.DateTimeFormatOptions, timeZone = DEFAULT_TIMEZONE) {
  const parsed = date instanceof Date ? date : new Date(date);
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(parsed);
  } catch {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: DEFAULT_TIMEZONE }).format(parsed);
  }
}

export function formatTime(date: Date | string, language: Language = "en", timeZone = DEFAULT_TIMEZONE) {
  return safeFormatDate(date, localeFor(language), { hour: "numeric", minute: "2-digit" }, timeZone);
}

export function formatShortDate(date: Date | string, language: Language = "en", timeZone = DEFAULT_TIMEZONE) {
  return safeFormatDate(date, localeFor(language), { weekday: "short", month: "short", day: "numeric" }, timeZone);
}

export function formatMediumDate(date: Date | string, language: Language = "en", timeZone = DEFAULT_TIMEZONE) {
  return safeFormatDate(date, localeFor(language), { dateStyle: "medium" }, timeZone);
}

export function formatDateTime(date: Date | string, language: Language = "en", timeZone = DEFAULT_TIMEZONE) {
  return safeFormatDate(date, localeFor(language), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, timeZone);
}

export function formatWeekday(date: Date | string, language: Language = "en", timeZone = DEFAULT_TIMEZONE) {
  return safeFormatDate(date, localeFor(language), { weekday: "long" }, timeZone);
}

export function formatDayKey(date: Date | string, timeZone = DEFAULT_TIMEZONE) {
  return safeFormatDate(date, "en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }, timeZone);
}

export function formatLocalDateTimeInput(date: Date | string, timeZone = DEFAULT_TIMEZONE) {
  const parsed = date instanceof Date ? date : new Date(date);
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(parsed);
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
    return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
  } catch {
    return formatLocalDateTimeInput(parsed, DEFAULT_TIMEZONE);
  }
}

export function zonedDateTimeToIso(dateStr: string, timeStr = "00:00", timeZone = DEFAULT_TIMEZONE) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour || 0, minute || 0, 0));
  try {
    const tzDate = new Date(utcGuess.toLocaleString("en-US", { timeZone }));
    const utcDate = new Date(utcGuess.toLocaleString("en-US", { timeZone: "UTC" }));
    const offsetMs = utcDate.getTime() - tzDate.getTime();
    return new Date(utcGuess.getTime() + offsetMs).toISOString();
  } catch {
    return new Date(`${dateStr}T${timeStr}:00+07:00`).toISOString();
  }
}

export function formatMoney(value: number, currency = DEFAULT_CURRENCY, language: Language = "en") {
  const locale = currency === "VND" ? "vi-VN" : localeFor(language);
  const fractionDigits = currency === "VND" || currency === "JPY" || currency === "KRW" ? 0 : undefined;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      ...(fractionDigits !== undefined ? { maximumFractionDigits: fractionDigits } : {}),
    }).format(value);
  } catch {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: DEFAULT_CURRENCY,
      maximumFractionDigits: 0,
    }).format(value);
  }
}
