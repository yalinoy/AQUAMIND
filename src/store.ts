import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { KitStore, Plant } from './core/types';
import type { City, Forecast, WeatherProvider } from './core/weather';
import { SimStore } from './sim/SimStore';
import { openMeteo } from './weather/openMeteo';
import { sample } from './weather/sample';

// שתי נקודות ההחלפה של האפליקציה: מקור הערכות ומקור התחזית.
export const sim = new SimStore();
/** המקור הפעיל. session.ts מחליף אותו כשמתחברים או יוצאים. */
export let store: KitStore = sim;
export function setStore(s: KitStore) { store = s; }
export const weather: WeatherProvider = process.env.EXPO_PUBLIC_DEMO ? sample : openMeteo;
setInterval(() => { if (store === sim) sim.tick(); }, 1000);

const read = async <V,>(key: string): Promise<V | null> => {
  try { const v = await AsyncStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
};
const write = (key: string, v: unknown) => { AsyncStorage.setItem(key, JSON.stringify(v)).catch(() => {}); };

// בסימולטור שם הצמח וסוגו נשמרים בטלפון. עם Firebase הם בענן.
for (const k of sim.getKits()) read<Plant>(`plant:${k.id}`).then((p) => p && sim.setPlant(k.id, p));
export function savePlant(id: string, p: Plant) { store.setPlant(id, p); if (store === sim) write(`plant:${id}`, p); }

export const useKits = () => useSyncExternalStore(store.subscribe, store.getKits, store.getKits);

export function useNow() {
  const [now, set] = useState(store.now());
  useEffect(() => { const t = setInterval(() => set(store.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}

const DEFAULT_CITY: City = { name: 'תל אביב', lat: 32.08, lon: 34.78 };
export function useCity() {
  const [city, set] = useState<City>(DEFAULT_CITY);
  useEffect(() => { read<City>('city').then((c) => c && set(c)); }, []);
  return [city, (c: City) => { set(c); write('city', c); }] as const;
}

const FRESH_MS = 3600_000;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const drop = (f: Forecast): Forecast | null => { const days = f.days.filter((d) => d.date >= today()); return days.length ? { ...f, days } : null; };

/** מציג מיד את התחזית השמורה, ומרענן פעם בשעה ובכל חזרה לאפליקציה. */
export function useForecast(city: City) {
  const [data, setData] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let last = 0;
    const key = `forecast:${weather.credit}:${city.lat},${city.lon}`;
    const load = async () => {
      if (Date.now() - last < FRESH_MS) return;
      try {
        const f = await weather.fetch(city);
        last = f.fetchedAt; write(key, f);
        if (live) { setData(f); setFailed(false); }
      } catch { if (live) setFailed(true); }
    };
    setData(null); setFailed(false);
    read<Forecast>(key).then((f) => { if (live && f) setData((cur) => cur ?? drop(f)); });
    load();
    const t = setInterval(load, 5 * 60_000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    return () => { live = false; clearInterval(t); sub.remove(); };
  }, [city, attempt]);
  return { data, failed, retry: () => setAttempt((n) => n + 1) };
}
