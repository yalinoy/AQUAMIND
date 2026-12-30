#pragma once
// הקובץ האמיתי, secrets.h, נוצר על ידי npm run setup ולא נכנס ל-git. לא שולחים אותו לאף אחד.
#define WIFI_SSID ""
#define WIFI_PASSWORD ""
#define FIREBASE_API_KEY ""
#define FIREBASE_DB_URL ""  // בלי לוכסן בסוף
#if BOARD == 1
#define BOARD_ID "board1"
#define DEVICE_EMAIL ""
#define DEVICE_PASSWORD ""
#else
#define BOARD_ID "board2"
#define DEVICE_EMAIL ""
#define DEVICE_PASSWORD ""
#endif
