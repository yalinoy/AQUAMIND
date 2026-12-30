// המילון המשותף: אותם שמות באפליקציה, ב-Firebase ובקוד של ה-ESP32.
/** מאיפה המים: מהמיכל (ברז 4.5V בנפילה חופשית, ובהמשך משאבה) או מהברז הביתי (ברז 12V). */
export type Actuator = 'tank' | 'mains';
export type CommandStatus = 'pending' | 'accepted' | 'done' | 'rejected' | 'expired';
export type Reason =
  | 'tank_empty' | 'daily_limit' | 'busy' | 'sensor_fault'
  | 'bad_duration' | 'no_mains' | 'too_old' | 'stopped' | 'paused' | 'no_rise'
  | 'no_connection'; // רק באפליקציה: הפקודה לא יצאה מהטלפון

/** שתי נקודות הכיול, ביחידות הגולמיות של החיישן. at=0 הוא ערך ברירת מחדל שלא כויל. */
export interface Calibration { dry: number; wet: number; at: number }
/** מדידה לפני השקיה ואחרי ספיגה. נשמרת גולמית, כדי שכיול חדש יתקן גם את העבר. */
export interface DoseResult { at: number; actuator: Actuator; seconds: number; rawBefore: number; rawAfter: number }
export interface Tank { ml: number; mlPerSec: number; fillMark: number } // fillMark: המונה ברגע המילוי
/** למה הערכה משקה או לא משקה ברגע זה. */
export interface Decision {
  why: 'above_min' | 'soaking' | 'watering' | Exclude<Reason, 'no_connection'>;
  moisture: number;
  threshold: number;
}
export interface Reading {
  at: number;
  raw: number; // קריאה גולמית מחיישן הלחות
  moisture: number; // אחוז לחות קרקע
  soilTemp: number | null; // null: אין קריאה
  airTemp: number | null;
  airHumidity: number | null;
  light: number | null; // lux
  tankEmpty: boolean;
}
export interface Profile { minMoisture: number; maxMoisture: number; doseSec: number }
export interface Command {
  id: string;
  action: 'dose' | 'stop' | 'pause' | 'resume';
  measure?: boolean; // לתוך כוס מדידה, לא לעציץ
  actuator: Actuator;
  durationSec: number;
  issuedAt: number;
  status: CommandStatus;
  reason?: Reason;
}
export type EventType = 'dose_done' | 'dose_stopped' | 'rejected' | 'tank_empty' | 'no_rise' | 'check' | 'held';
export interface KitEvent {
  id: string;
  type: EventType;
  at: number;
  actuator?: Actuator;
  auto?: boolean;
  seconds?: number;
  reason?: Reason;
  moisture?: number;
  threshold?: number;
}
export type SensorId = 'airTemp' | 'soilTemp' | 'airHumidity' | 'light';
export type PlantKind = 'basil' | 'monstera' | 'pothos' | 'aloe';
export type Placement = 'indoor' | 'outdoor';
/** kind הוא המראה בהדמיה, group קובעת את ספי ההשקיה. */
export interface Plant { name: string; kind: PlantKind; placement: Placement; species?: string; group?: GroupId }
export type GroupId = 'succulent' | 'drought' | 'tropical' | 'moist' | 'herb' | 'flowering';
export interface MoisturePoint { at: number; moisture: number }
export interface HistoryPoint extends MoisturePoint { raw: number }
/** מה שהאפליקציה רואה בענן. לא בהכרח המצב ברגע זה, אם הערכה מנותקת. */
export interface KitView {
  id: string;
  name: string; // שם הערכה, למשל "ערכה 1"
  boardId: string; // בקר אחד משרת עד שני צמחים, עם מיכל משותף
  sensors: SensorId[]; // מה שהבקר מצא מחובר
  plant: Plant;
  hasMains: boolean;
  lastSeen: number;
  latest: Reading;
  calibration: Calibration;
  pausedUntil: number | null; // בזמן כיול אין השקיה
  decision: Decision;
  doses: DoseResult[]; // הישנה ראשונה
  openSec: number; // מונה מצטבר של זמן ההשקיה מהמיכל
  tank: Tank | null;
  history: HistoryPoint[]; // נקודה לשעה, 7 ימים, הישנה ראשונה
  profile: Profile;
  running: { actuator: Actuator; endsAt: number; auto: boolean } | null;
  commands: Command[]; // החדשה אחרונה
  events: KitEvent[]; // החדש ראשון
}
/** הממשק היחיד שהמסכים מכירים. סימולטור או Firebase. */
export interface KitStore {
  subscribe(cb: () => void): () => void;
  getKits(): KitView[];
  now(): number;
  sendDose(kitId: string, actuator: Actuator, measure?: boolean): Command;
  sendPause(kitId: string): Command;
  sendResume(kitId: string): Command;
  setCalibration(kitId: string, c: Calibration): void;
  setTank(kitId: string, t: Tank): void;
  sendStop(kitId: string): Command;
  setPlant(kitId: string, p: Plant): void;
  setProfile(kitId: string, p: Profile): string | null; // מחזיר שגיאה או null
}
