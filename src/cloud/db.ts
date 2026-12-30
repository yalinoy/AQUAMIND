/** מעט מה שהאפליקציה צריכה מ-Realtime Database. בבדיקות מחליפים אותו במסד בזיכרון שאוכף את אותם כללי הרשאות. */
export interface Db {
  watch(path: string, cb: (v: unknown) => void, opts?: { last: number; by?: string }): () => void;
  /** כתיבה של כמה מקומות יחד. null מוחק. */
  update(values: Record<string, unknown>): Promise<void>;
  get(path: string): Promise<unknown>;
  connected(): boolean;
  offset(): number; // הפרש בין שעון השרת לשעון הטלפון
}
