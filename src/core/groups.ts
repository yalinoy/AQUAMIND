import { validateProfile } from './rules';
import type { GroupId, PlantKind, Profile } from './types';

// ערכי פתיחה כלליים. צריך לאמת מול מקור אגרונומי לפני מכירה, והמשתמש יכול לשנות אותם.
export const GROUPS: Record<GroupId, { label: string; hint: string; kind: PlantKind; profile: Profile }> = {
  succulent: { label: 'סוקולנט וקקטוס', hint: 'מתייבש לגמרי בין השקיות', kind: 'aloe', profile: { minMoisture: 10, maxMoisture: 35, doseSec: 3 } },
  drought: { label: 'עמיד ליובש', hint: 'סנסיווריה, זמיוקולקס', kind: 'aloe', profile: { minMoisture: 15, maxMoisture: 40, doseSec: 3 } },
  tropical: { label: 'טרופי', hint: 'מונסטרה, פוטוס, פיקוס', kind: 'monstera', profile: { minMoisture: 25, maxMoisture: 55, doseSec: 5 } },
  moist: { label: 'אוהב לחות', hint: 'שרך, קלתאה, ספטיפיליום', kind: 'pothos', profile: { minMoisture: 40, maxMoisture: 70, doseSec: 5 } },
  herb: { label: 'תבלין', hint: 'בזיליקום, נענע, פטרוזיליה', kind: 'basil', profile: { minMoisture: 35, maxMoisture: 65, doseSec: 5 } },
  flowering: { label: 'פורח', hint: 'סחלב, ורד, סיגלית', kind: 'basil', profile: { minMoisture: 30, maxMoisture: 60, doseSec: 4 } },
};
export const GROUP_IDS = Object.keys(GROUPS) as GroupId[];

export interface Identification { found: boolean; name: string; species: string; group: GroupId | null; confidence: 'high' | 'medium' | 'low' }

/** תשובת AI היא קלט לא מהימן: מקבלים רק שם, קבוצה מהרשימה ורמת ביטחון. הספים תמיד מהטבלה. */
export function parseIdentification(x: unknown): Identification | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.found !== 'boolean') return null;
  if (!o.found) return { found: false, name: '', species: '', group: null, confidence: 'low' };
  const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n) : '');
  const name = text(o.name, 24);
  const group = GROUP_IDS.find((g) => g === o.group);
  if (!name || !group) return null;
  return { found: true, name, species: text(o.species, 60), group, confidence: o.confidence === 'high' || o.confidence === 'medium' ? o.confidence : 'low' };
}
for (const g of GROUP_IDS) if (validateProfile(GROUPS[g].profile)) throw new Error(`פרופיל לא תקין: ${g}`);
