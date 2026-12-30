// ההגבלות נאכפות בערכה (ESP32). הערכים כאן חייבים להיות זהים לקוד הבקר.
export const MAX_DOSE_SEC = 10;
export const DAILY_LIMIT_SEC = 60;
export const COMMAND_TTL_MS = 30_000;
export const OFFLINE_AFTER_MS = 120_000;
export const SOAK_MS = 10 * 60_000;
export const PAUSE_MS = 10 * 60_000; // השהיה לכיול מסתיימת לבד, גם אם האפליקציה נסגרה
export const MAX_NO_RISE = 2; // אחרי שתי השקיות בלי עלייה, ההשקיה האוטומטית נעצרת
export const MIN_RISE = 1; // עלייה באחוזים שמצפים לה אחרי השקיה
export const MEASURE_SEC = 5; // פתיחה לתוך כוס מדידה
