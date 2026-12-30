import { parseForecast, type City, type WeatherProvider } from '../core/weather';

async function get(url: string) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10_000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`שירות התחזית החזיר ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// חינמי ללא מפתח לשימוש לא מסחרי בלבד. לפני מכירה: מנוי, דרך שרת, כדי שהמפתח לא יהיה באפליקציה.
export const openMeteo: WeatherProvider = {
  credit: 'Open-Meteo.com',
  async fetch({ lat, lon }) {
    const q = `latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code,is_day` +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=5';
    return parseForecast(await get(`https://api.open-meteo.com/v1/forecast?${q}`), Date.now());
  },
  async search(q) {
    const j = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=he&format=json`);
    return (j.results ?? []).map((r: any): City => ({ name: [r.name, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude }));
  },
};
