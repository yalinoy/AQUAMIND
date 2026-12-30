// מקים את Firebase בפקודה אחת: npm run setup. אפשר להריץ שוב, והוא ממשיך מאיפה שעצר.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const CLI = process.env.FIREBASE_CLI?.split(' ') ?? ['npx', '--yes', 'firebase-tools@16'];
const AUTH = process.env.AUTH_URL ?? 'https://identitytoolkit.googleapis.com';
const STATE = 'firebase/boards.local.json';
// נפתח מחדש לכל שאלה, כדי לא להתחרות על המקלדת עם firebase login
const question = async (q) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
const fb = (args, quiet = true) => execFileSync(CLI[0], [...CLI.slice(1), ...args], { encoding: 'utf8', stdio: quiet ? ['inherit', 'pipe', 'pipe'] : 'inherit', shell: process.platform === 'win32' });
const json = (args) => JSON.parse(fb([...args, '--json'])).result;
const stop = (msg) => { console.error(`\n✗ ${msg}`); process.exit(1); };
const ok = (msg) => console.log(`✓ ${msg}`);

const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { boards: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });
const ask = async (key, q, secret) => { const a = await question(`${q}${state[key] ? ` [${secret ? 'שמור' : state[key]}]` : ''}: `); if (a) state[key] = a; if (!state[key]) stop('חסר ערך'); save(); return state[key]; };
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // בלי תווים שמתבלבלים ביניהם
const code = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const c = (s) => JSON.stringify(s); // מחרוזת בטוחה גם ב-C

try {
  try { json(['projects:list']); } catch { console.log('נפתח דפדפן להתחברות ל-Google.'); fb(['login'], false); }
  const project = await ask('project', 'Project ID מ-Firebase');
  try { json(['apps:list', 'WEB', '--project', project]); } catch { stop(`אין גישה לפרויקט ${project}. בדקו את ה-Project ID ואת החשבון שאיתו התחברתם.`); }

  let app = json(['apps:list', 'WEB', '--project', project])[0];
  app ??= json(['apps:create', 'WEB', 'AquaMind', '--project', project]);
  const { sdkConfig: cfg } = json(['apps:sdkconfig', 'WEB', app.appId, '--project', project]);
  if (!cfg.databaseURL) stop('עוד אין Realtime Database בפרויקט. צרו אותו בקונסול, באזור Belgium (europe-west1), והריצו שוב.');
  if (!cfg.databaseURL.includes('europe-west1')) stop('מסד הנתונים לא באזור europe-west1, וההתראות לא יעבדו. מחקו אותו וצרו חדש באזור Belgium.');
  ok('הפרויקט נמצא');

  writeFileSync('.firebaserc', JSON.stringify({ projects: { default: project } }, null, 2));
  writeFileSync('.env', Object.entries({ API_KEY: cfg.apiKey, AUTH_DOMAIN: cfg.authDomain, DATABASE_URL: cfg.databaseURL, PROJECT_ID: cfg.projectId, APP_ID: cfg.appId })
    .map(([k, v]) => `EXPO_PUBLIC_FIREBASE_${k}=${v}`).join('\n') + '\n');
  fb(['deploy', '--only', 'auth,database', '--project', project], false);
  ok('ההתחברות וכללי ההרשאות הופעלו');

  const wifi = await ask('wifi', 'שם רשת ה-Wi-Fi (2.4GHz)');
  const wifiPassword = await ask('wifiPassword', 'סיסמת ה-Wi-Fi', true);

  const data = {};
  for (const id of ['board1', 'board2']) {
    const b = (state.boards[id] ??= { email: `${id}.${randomBytes(3).toString('hex')}@${project}.firebaseapp.com`, password: randomBytes(18).toString('base64url'), code: code() });
    save(); // לפני היצירה, כדי שהרצה חוזרת לא תאבד סיסמה
    if (!b.uid) {
      const post = async (m) => (await fetch(`${AUTH}/v1/accounts:${m}?key=${cfg.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: b.email, password: b.password, returnSecureToken: true }) })).json();
      let r = await post('signUp');
      if (r.error?.message === 'EMAIL_EXISTS') r = await post('signInWithPassword');
      if (!r.localId) stop(`יצירת המשתמש של ${id} נכשלה: ${r.error?.message}`);
      b.uid = r.localId; save();
    }
    data[`claims/${b.code}`] = id;
    data[`boards/${id}/device`] = b.uid;
  }
  const tmp = 'firebase/.update.json';
  writeFileSync(tmp, JSON.stringify(data));
  try { fb(['database:update', '/', tmp, '--force', '--project', project, '--instance', new URL(cfg.databaseURL).hostname.split('.')[0]]); } finally { rmSync(tmp); }
  ok('שני הבקרים נרשמו');

  const block = (id) => `#define BOARD_ID "${id}"\n#define DEVICE_EMAIL ${c(state.boards[id].email)}\n#define DEVICE_PASSWORD ${c(state.boards[id].password)}\n`;
  writeFileSync('firmware/src/secrets.h', `#pragma once\n// נוצר על ידי npm run setup. לא לשתף.\n#define WIFI_SSID ${c(wifi)}\n#define WIFI_PASSWORD ${c(wifiPassword)}\n#define FIREBASE_API_KEY ${c(cfg.apiKey)}\n#define FIREBASE_DB_URL ${c(cfg.databaseURL.replace(/\/$/, ''))}\n#if BOARD == 1\n${block('board1')}#else\n${block('board2')}#endif\n`, { mode: 0o600 });
  ok('נוצרו ‎.env לאפליקציה ו-firmware/src/secrets.h לבקרים');

  if (/^(y|כ)/i.test(await question('\nלהעלות עכשיו את זיהוי הצמח וההתראות? דורש תוכנית Blaze ומפתח Gemini (y/n): '))) {
    execFileSync('npm', ['install', '--prefix', 'functions'], { stdio: 'inherit', shell: process.platform === 'win32' });
    console.log('הדביקו את מפתח ה-Gemini כשמבקשים. הוא נשמר בענן ולא באפליקציה.');
    fb(['functions:secrets:set', 'GEMINI_API_KEY', '--project', project], false);
    fb(['deploy', '--only', 'functions', '--project', project], false);
    ok('הפונקציות הועלו');
  }
  const show = (id) => state.boards[id].code.replace(/(.{4})/, '$1-');
  console.log(`\nקודי הצירוף, להדביק על הבקרים:\n  בקר 1: ${show('board1')}\n  בקר 2: ${show('board2')}\n\nלבדיקה בלי חומרה: npm run board`);
} catch (e) {
  stop(e.stderr?.toString().trim() || e.message);
}
