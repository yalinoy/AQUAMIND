import type { City, Sky, WeatherProvider } from '../core/weather';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const CITIES: City[] = [
  { name: 'תל אביב', lat: 32.08, lon: 34.78 }, { name: 'ירושלים', lat: 31.78, lon: 35.22 },
  { name: 'חיפה', lat: 32.82, lon: 34.99 }, { name: 'באר שבע', lat: 31.25, lon: 34.79 },
];
/** נתונים בדויים לתצוגה בדפדפן. תמיד מסומנים במסך כתחזית לדוגמה. */
export const sample: WeatherProvider = {
  credit: '',
  async fetch() {
    const now = new Date();
    const rows: [Sky, number, number, number][] = [['partly', 19, 12, 10], ['rain', 17, 11, 80], ['rain', 16, 10, 65], ['cloud', 18, 10, 20], ['clear', 20, 11, 0]];
    return {
      sample: true, fetchedAt: Date.now(),
      now: { temp: 18, sky: 'partly', day: now.getHours() >= 7 && now.getHours() < 17 },
      days: rows.map(([sky, max, min, rain], i) => ({ sky, max, min, rain, date: iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)) })),
    };
  },
  async search(q) { return CITIES.filter((c) => c.name.includes(q.trim())); },
};
