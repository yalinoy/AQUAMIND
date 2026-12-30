// בקר מדומה מול Firebase האמיתי, לבדיקה לפני שהחומרה מוכנה: npm run board
// משתמש באותם פרטי התחברות, ולכן לא מריצים אותו יחד עם הבקר האמיתי.
import { existsSync, readFileSync } from 'node:fs';
import { VirtualBoard } from '../src/sim/VirtualBoard';

const id = process.argv[2] ?? 'board1';
const STATE = 'firebase/boards.local.json';
if (!existsSync(STATE) || !existsSync('.env')) { console.error('קודם מריצים: npm run setup'); process.exit(1); }
const env = Object.fromEntries(readFileSync('.env', 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const b = JSON.parse(readFileSync(STATE, 'utf8')).boards[id];
if (!b) { console.error(`אין בקר בשם ${id}`); process.exit(1); }
const url = env.EXPO_PUBLIC_FIREBASE_DATABASE_URL.replace(/\/$/, '');
let token = '', at = 0;
async function auth() {
  if (Date.now() - at < 50 * 60_000) return token;
  const r = await fetch(`${process.env.AUTH_URL ?? 'https://identitytoolkit.googleapis.com'}/v1/accounts:signInWithPassword?key=${env.EXPO_PUBLIC_FIREBASE_API_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: b.email, password: b.password, returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`ההתחברות נכשלה: ${j.error?.message}`);
  token = j.idToken; at = Date.now();
  return token;
}
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${url}/boards/${id}/${path}.json?auth=${await auth()}`, { method, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const board = new VirtualBoard({ getDown: () => call('GET', 'down'), patchUp: async (v) => { await call('PATCH', 'up', v); } }, Date.now());
console.log(`${id} פועל. מקשים: e לרוקן את המיכל, f למלא, d לייבש את האדמה, h לנתק את הצינור, q לצאת.`);
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.on('data', (k) => {
    const c = k.toString();
    if (c === 'q' || c === '\u0003') process.exit();
    if (c === 'e') board.water.waterMl = 0;
    if (c === 'f') board.water.waterMl = 1000;
    if (c === 'd') board.kits[0].moisture = 12;
    if (c === 'h') board.kits[0].brokenHose = !board.kits[0].brokenHose;
    if ('efdh'.includes(c)) console.log(`מיכל ${Math.round(board.water.waterMl)} מ״ל, צינור ${board.kits[0].brokenHose ? 'מנותק' : 'מחובר'}`);
  });
}
for (;;) {
  try { await board.step(Date.now()); } catch (e) { console.error((e as Error).message); await new Promise((r) => setTimeout(r, 5000)); }
  await new Promise((r) => setTimeout(r, 1500));
}
