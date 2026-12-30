import { parseIdentification, type Identification } from './core/groups';
import { firebase } from './session';
import { sim, store } from './store';

export type Shot = { uri: string } | { error: string } | null;
/** null: המשתמש ביטל. */
export async function takePhoto(from: 'camera' | 'library'): Promise<Shot> {
  try {
    const P = require('expo-image-picker') as typeof import('expo-image-picker');
    if (from === 'camera') {
      const p = await P.requestCameraPermissionsAsync();
      if (!p.granted) return { error: 'אין גישה למצלמה. אפשר לאשר אותה בהגדרות האייפון, או לבחור תמונה מהגלריה.' };
    }
    const r = await (from === 'camera' ? P.launchCameraAsync : P.launchImageLibraryAsync)({ mediaTypes: ['images'], quality: 0.8, exif: false });
    return r.canceled ? null : { uri: r.assets[0].uri };
  } catch { return { error: 'לא הצלחנו לפתוח את התמונה. נסו שוב.' }; }
}

/** מקטין לפני השליחה: מהיר יותר, ומסיר את המיקום ששמור בתמונה. */
async function shrink(uri: string): Promise<string> {
  const { ImageManipulator, SaveFormat } = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
  const image = await ImageManipulator.manipulate(uri).resize({ width: 1024 }).renderAsync();
  const out = await image.saveAsync({ base64: true, compress: 0.7, format: SaveFormat.JPEG });
  if (!out.base64) throw new Error('no image');
  return out.base64;
}

export const isSample = () => store === sim;
export async function identifyPhoto(uri: string): Promise<Identification | { error: string }> {
  try {
    if (isSample()) {
      await new Promise((r) => setTimeout(r, 1200));
      return { found: true, name: 'מונסטרה', species: 'Monstera deliciosa', group: 'tropical', confidence: 'high' };
    }
    return parseIdentification(await firebase().identify(await shrink(uri))) ?? { error: 'קיבלנו תשובה לא ברורה. בחרו קבוצה ידנית או נסו תמונה אחרת.' };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { error: code === 'functions/resource-exhausted' ? 'הגעתם למספר הזיהויים היומי. בחרו קבוצה ידנית.' : 'הזיהוי לא זמין כרגע. בחרו קבוצה ידנית או נסו שוב.' };
  }
}
