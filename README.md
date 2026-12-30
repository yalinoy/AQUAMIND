# AquaMind

אפליקציית אייפון, קוד בקר ושרת להשקיה חכמה. בלי הגדרות Firebase האפליקציה עולה במצב הדגמה, מול סימולטור של ארבעה צמחים.

התחזית מ-Open-Meteo, שחינמי רק לשימוש לא מסחרי. לפני מכירה צריך מנוי או ספק אחר.

## הקמה, פעם אחת

צריך Node 22 במחשב.

1. ב-[קונסול של Firebase](https://console.firebase.google.com) יוצרים פרויקט, ובתוכו Realtime Database באזור **Belgium (europe-west1)**, במצב locked.
2. לזיהוי צמח ול-Push: משדרגים את הפרויקט ל-Blaze, מגדירים התראת תקציב, ויוצרים מפתח Gemini ב-[AI Studio](https://aistudio.google.com/apikey). אפשר גם אחר כך.
3. בתיקיית הפרויקט:

```
npm install
npm run setup
```

הפקודה מפעילה התחברות וכללי הרשאות, יוצרת משתמש לכל בקר, כותבת את `.env` ואת `firmware/src/secrets.h`, ומדפיסה קוד צירוף לכל בקר. אפשר להריץ אותה שוב.

## בדיקה בלי חומרה

```
npm run board
npx expo start
```

הפקודה הראשונה מפעילה בקר מדומה מול ה-Firebase האמיתי. באפליקציה יוצרים חשבון ומקלידים את הקוד של בקר 1.

## האפליקציה על האייפון

**עד שיש חשבון מפתח של אפל:** Expo Go מה-App Store, ‏`npx expo login`, ‏`npx expo start`, וסורקים את הקוד. הכול עובד חוץ מ-Push. הפרויקט על SDK 58, ולכן כדאי לכבות עדכון אוטומטי של Expo Go.

**אחרי שאפל אישרה:**

```
npx eas-cli login
npx eas-cli init
npx eas-cli device:create
npx eas-cli build --platform ios --profile preview
```

בשאלה על Push Notifications עונים כן. בסוף מקבלים קישור להתקנה באייפון.

## בדיקות

```
npm test
npm run typecheck
sh firmware/test_host/run.sh
```

בדיקות הענן מריצות את `firebase/database.rules.json` עצמו.

## איפה כל דבר

- `src/core` המילון, ההגבלות והכללים. השמות זהים ל-Firebase ולקוד הבקר.
- `src/sim` לוגיקת הערכה בסימולטור, ובקר מדומה שמדבר עם Firebase.
- `src/cloud` החיבור ל-Firebase. `src/session.ts` מחליט בין הדגמה לחשבון.
- `src/ui` המסכים. `src/ui/theme.ts` הצבעים.
- `functions` זיהוי הצמח ושליחת Push.
- `firebase/database.rules.json` מי מורשה לקרוא ולכתוב.
- `firmware` קוד ה-ESP32.

## קוד הבקר (ESP32)

הקוד ב-`firmware`, לכל לוח שני צמחים. הלוגיקה ב-`firmware/lib/KitCore` היא אותה לוגיקה של `SimKit.ts`, והבדיקה הזו מוודאת שהן מחליטות אותו דבר:

```
sh firmware/test_host/run.sh
```

קודם בודקים כל רכיב לבד, בלי Wi-Fi. מתקינים PlatformIO, מחברים את הלוח ב-USB ומריצים:

```
cd firmware
pio run -e bringup -t upload
pio device monitor
```

אחרי שהכול עובד ואחרי `npm run setup`: מריצים `pio run -e board1 -t upload` ללוח הראשון ו-`pio run -e board2 -t upload` לשני. לא שולחים את `secrets.h` לאף אחד.

הפינים והציוד מוגדרים ב-`firmware/src/config.h` בלבד. חיישני אור ואוויר מזוהים לבד. אם משתמשים במודול ממסר שפותח ב-LOW, משנים שם את `TANK_ACTIVE_LOW` ל-`true`.

## מבנה הנתונים ב-Firebase

האפליקציה כותבת ל-`boards/{board}/down`, והבקר כותב ל-`boards/{board}/up`. בכל אחד מהם `a` ו-`b` הם שני הצמחים.

- `down/{a|b}/profile`: ‏`minMoisture`, `maxMoisture`, `doseSec`
- `down/{a|b}/calibration`: ‏`dry`, `wet` במיליוולט
- `down/{a|b}/commands/{id}`: ‏`action`, `actuator` ‏(`tank` או `mains`), `durationSec`, `issuedAt`, `measure`. `issuedAt` הוא שעת הלחיצה לפי שעון השרת, ולא שעת ההגעה: כך פקודה שנתקעה בטלפון לא משקה כשהחיבור חוזר. האפליקציה מוחקת פקודות ותשובות אחרי שתי דקות.
- `app`: ‏`tank`, ‏`{a|b}/plant`. רק האפליקציה משתמשת בהם.
- `up`: ‏`lastSeen`, `sensors`, `ambient`, `tankEmpty`, `mains`
- `up/{a|b}`: ‏`latest`, `state`, `events`, `doses`, `results/{id}`, `history`
- מחוץ ל-`boards`: ‏`claims/{code}` קוד הצירוף, `users/{uid}` הבקרים והטלפונים של המשתמש.
