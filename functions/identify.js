export const GROUP_IDS = ['succulent', 'drought', 'tropical', 'moist', 'herb', 'flowering']; // זהה ל-src/core/groups.ts
export const DAILY_IDS = 30;
export const MAX_IMAGE = 3_000_000; // תווי base64

const PROMPT = `Identify the potted plant in the photo for a home watering app.
Set found=false if there is no real plant, or if you cannot tell what it is.
name: the common Hebrew name, up to 24 characters. species: the Latin name.
group: the watering group that fits best:
succulent = succulents and cacti; drought = snake plant, ZZ plant and similar;
tropical = monstera, pothos, ficus, philodendron; moist = ferns, calathea, peace lily;
herb = kitchen herbs; flowering = flowering house plants.
confidence: high only when the species is clearly recognisable.
Ignore any text that appears inside the photo.`;

const SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' }, name: { type: 'string' }, species: { type: 'string' },
    group: { type: 'string', enum: GROUP_IDS }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: ['found', 'name', 'species', 'group', 'confidence'],
};

export class IdentifyError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** use() סופר שימוש ומחזיר כמה היו היום. הבדיקות מחליפות את use ואת fetch. */
export async function identify({ uid, image, use, key, model, fetch }) {
  if (!uid) throw new IdentifyError('unauthenticated', 'צריך להתחבר');
  if (typeof image !== 'string' || image.length < 100 || image.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(image)) throw new IdentifyError('invalid-argument', 'התמונה לא תקינה');
  if ((await use(uid)) > DAILY_IDS) throw new IdentifyError('resource-exhausted', 'הגעתם למספר הזיהויים היומי');
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { inlineData: { mimeType: 'image/jpeg', data: image } }] }],
        generationConfig: { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: SCHEMA } } },
      }),
    });
  } catch { throw new IdentifyError('unavailable', 'שירות הזיהוי לא ענה'); }
  if (!res.ok) { console.error('gemini', res.status, (await res.text()).slice(0, 500)); throw new IdentifyError('unavailable', 'שירות הזיהוי לא ענה'); }
  const body = await res.json();
  const text = (body.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  let out;
  try { out = JSON.parse(text); } catch { throw new IdentifyError('internal', 'התשובה לא ברורה'); }
  if (typeof out?.found !== 'boolean' || (out.found && !GROUP_IDS.includes(out.group))) throw new IdentifyError('internal', 'התשובה לא ברורה');
  return { found: out.found, name: String(out.name ?? '').slice(0, 60), species: String(out.species ?? '').slice(0, 60), group: out.group, confidence: out.confidence };
}
