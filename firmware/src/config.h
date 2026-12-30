#pragma once
// כל מה שתלוי בחיווט ובציוד נמצא כאן, ורק כאן.

// ---- כמה צמחים על הבקר הזה (1 או 2) ----
constexpr int PLANTS = 2;

// ---- פינים. ‏ADC1 בלבד לחיישנים אנלוגיים, כי ADC2 לא עובד כש-Wi-Fi פעיל ----
constexpr int PIN_SOIL[2] = {32, 33};        // AO של מודול חיישן הלחות
constexpr int PIN_SOIL_POWER[2] = {25, 26};  // VCC של המודול. מקבל מתח רק בזמן מדידה
constexpr int PIN_VALVE[2] = {18, 19};       // Gate של ה-MOSFET לברז 4.5V, או למשאבה בהמשך
constexpr int PIN_MAINS = 23;                // Gate של ה-MOSFET לברז HEBAI 12V
constexpr int PIN_FLOAT = 27;                // מצוף, הצד השני ל-GND
constexpr int PIN_SDA = 21, PIN_SCL = 22;    // BH1750, ואם יהיה גם SHT30 או AHT20
constexpr int PIN_BUTTON[2] = {13, 14};      // לחצן השקיה ידנית ל-GND. לא חובה
// שמורים ל-MAX3485 אם יגיע חיישן RS485: ‏RX=16, ‏TX=17, ‏DE/RE=4

// ---- ציוד ----
constexpr bool HAS_MAINS = false;  // true רק כשיש ספק 12V והברז מחובר
// MOSFET פותח ב-HIGH. הרבה מודולי ממסר פותחים ב-LOW: אם זה מה שיש לכם, לשנות ל-true
constexpr bool TANK_ACTIVE_LOW = false;
constexpr bool MAINS_ACTIVE_LOW = false;
// המצוף סגור כשיש מים. חוט שנקרע נקרא כמו מיכל ריק, וההשקיה נעצרת
constexpr bool FLOAT_CLOSED_MEANS_WATER = true;

// ---- כיול התחלתי במיליוולט, זהה ל-FACTORY באפליקציה ----
constexpr double SOIL_DRY_MV = 3150, SOIL_WET_MV = 1000;

// ---- קצבים ----
constexpr uint32_t SAMPLE_MS = 10000, SAMPLE_FAST_MS = 1000;  // מהיר רק בזמן כיול
constexpr uint32_t POLL_MS = 2000, REPORT_MS = 10000;
constexpr const char* TZ_ISRAEL = "IST-2IDT,M3.4.4/26,M10.5.0";
