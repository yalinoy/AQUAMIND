import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { calibrationError, isStable } from '../core/calibration';
import { isOnline } from '../core/rules';
import type { KitView } from '../core/types';
import { sim, store } from '../store';
import { Button, s, T } from './parts';
import { GUTTER } from './theme';

type Step = 'intro' | 'waiting' | 'dry' | 'wet' | 'done';
/** כיול מודרך. לא מבקשים להוציא את החיישן לפני שהערכה אישרה שההשקיה מושהית. */
export function Calibrate({ kit, now, onDone }: { kit: KitView; now: number; onDone: () => void }) {
  const [step, setStep] = useState<Step>('intro');
  const [raws, setRaws] = useState<number[]>([]);
  const [dry, setDry] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [before] = useState(kit.latest.moisture);
  const started = useRef(false);
  const paused = kit.pausedUntil !== null && kit.pausedUntil > now;
  const online = isOnline(kit, now);
  const stable = isStable(raws, kit.calibration);

  const go = (next: Step) => { setRaws([]); setStep(next); if (store === sim) sim.debug(kit.id, { probe: next === 'dry' ? 'air' : next === 'wet' ? 'wet' : 'soil' }); };
  useEffect(() => { setRaws((r) => [...r.slice(-9), kit.latest.raw]); }, [kit.latest.at, step]);
  useEffect(() => { if (step === 'waiting' && paused) go('dry'); }, [step, paused]);
  useEffect(() => {
    if ((step === 'dry' || step === 'wet') && !paused) { setError('עברו 10 דקות וההשקיה חזרה לפעול. התחילו מחדש.'); go('intro'); }
  }, [step, paused]);
  // סגירה באמצע מחזירה את ההשקיה מיד. אם גם זה נכשל, הבקר חוזר לבד.
  useEffect(() => () => { if (started.current) { if (store === sim) sim.debug(kit.id, { probe: 'soil' }); store.sendResume(kit.id); } }, []);

  const start = () => { setError(null); started.current = true; store.sendPause(kit.id); setStep('waiting'); };
  const capture = () => {
    const value = raws.slice(-5).reduce((a, b) => a + b, 0) / 5;
    if (step === 'dry') { setDry(value); return go('wet'); }
    const err = calibrationError(dry!, value, kit.calibration);
    if (err) { setError(err); return go('dry'); }
    store.setCalibration(kit.id, { dry: dry!, wet: value, at: now });
    setError(null); go('done');
  };
  const text: Record<Step, [string, string]> = {
    intro: ['מלמדים את החיישן מה יבש ומה רטוב', 'צריך כוס עם אדמה מאותו עציץ ומים. לוקח כמה דקות, וההשקיה מושהית עד הסוף.'],
    waiting: ['משהים את ההשקיה', 'מחכים לאישור מהערכה. אל תוציאו עדיין את החיישן.'],
    dry: ['1 מתוך 2: יבש', 'הוציאו את החיישן מהעציץ, נגבו אותו היטב והחזיקו אותו באוויר.'],
    wet: ['2 מתוך 2: רטוב', 'השקו את האדמה שבכוס עד שהיא רוויה, ונעצו בה את החיישן עד הסוף.'],
    done: ['החיישן מכויל', 'נעצו את החיישן בחזרה בעציץ, ואז סיימו. ההשקיה תחזור לפעול.'],
  };
  return (
    <View style={{ padding: GUTTER, paddingTop: 28, gap: 16 }}>
      <T size={28} bold accessibilityRole="header">{text[step][0]}</T>
      <T size={17}>{text[step][1]}</T>
      {error && <T tone="warn">{error}</T>}
      {step === 'intro' && <Button label="להתחיל" disabled={!online} onPress={start} />}
      {step === 'intro' && !online && <T tone="warn">הערכה מנותקת, ואי אפשר לכייל עכשיו.</T>}
      {step === 'waiting' && !online && <T tone="warn">הערכה לא עונה. סגרו ונסו כשהיא מחוברת.</T>}
      {(step === 'dry' || step === 'wet') && <>
        <View style={s.row}><T tone="mute">קריאת החיישן</T><T size={21} bold>{Number.isFinite(kit.latest.raw) ? kit.latest.raw.toFixed(kit.latest.raw > 100 ? 0 : 1) : '--'}</T></View>
        <T tone="mute" accessibilityLiveRegion="polite">{stable ? 'הקריאה יציבה.' : 'מחכים שהקריאה תתייצב.'}</T>
        <Button label={step === 'dry' ? 'זה יבש' : 'זה רטוב'} disabled={!stable} onPress={capture} />
        {store === sim && <T size={14} tone="mute">בסימולטור החיישן עובר לבד בין האוויר לאדמה הרטובה.</T>}
      </>}
      {step === 'done' && <>
        <View style={s.row}><T tone="mute">לפני הכיול</T><T size={21} bold>{`${Math.round(before)}%`}</T></View>
        <View style={s.row}><T tone="mute">עכשיו, בעציץ</T><T size={21} bold>{`${Math.round(kit.latest.moisture)}%`}</T></View>
        <T size={15} tone="mute">גם הגרף והמנות שנלמדו תוקנו לפי הכיול החדש.</T>
        <Button label="החיישן בעציץ, לסיים" onPress={onDone} />
      </>}
    </View>
  );
}
