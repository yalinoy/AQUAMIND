import { Linking, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { dayName, plantAdvice, skyText, type City, type Forecast, type Sky } from '../core/weather';
import type { Placement } from '../core/types';
import { weather } from '../store';
import { Button, s, Section, T } from './parts';
import { useTheme } from './theme';

function SkyIcon({ sky }: { sky: Sky }) {
  const c = useTheme();
  const cloud = c.dark ? '#9FB0B8' : '#8FA3AD';
  return (
    <Svg width={34} height={34} viewBox="0 0 34 34" accessible={false}>
      {(sky === 'clear' || sky === 'partly') && <Circle cx={sky === 'clear' ? 17 : 12} cy={sky === 'clear' ? 17 : 12} r={sky === 'clear' ? 10 : 8} fill="#F0A818" />}
      {sky !== 'clear' && sky !== 'fog' && <Path transform={`translate(0 ${sky === 'partly' || sky === 'cloud' ? 8 : 2}) scale(.5)`} d="M14 34a12 12 0 0 1 1-24 18 18 0 0 1 34-2 13 13 0 0 1 4 26Z" fill={cloud} />}
      {sky === 'fog' && [9, 16, 23].map((y) => <Line key={y} x1={5} x2={29} y1={y} y2={y} stroke={cloud} strokeWidth={3} strokeLinecap="round" />)}
      {sky === 'rain' && [10, 17, 24].map((x) => <Line key={x} x1={x + 1} y1={23} x2={x - 1} y2={30} stroke={c.water} strokeWidth={2.4} strokeLinecap="round" />)}
      {sky === 'storm' && <Path d="M18 19l-5 8h4l-2 6 7-9h-4l3-5Z" fill="#F0A818" />}
      {sky === 'snow' && [10, 17, 24].map((x) => <Circle key={x} cx={x} cy={27} r={2.2} fill={c.water} />)}
    </Svg>
  );
}

export function WeatherSection({ city, data, failed, retry, placement }: { city: City; data: Forecast | null; failed: boolean; retry: () => void; placement: Placement }) {
  return (
    <Section title={`מזג האוויר ב${city.name.split(',')[0]}`} aside={data && <T size={21} bold>{`${data.now.temp}°`}</T>}>
      {!data && !failed && <T tone="mute">טוענים תחזית</T>}
      {!data && failed && <><T tone="mute">לא הצלחנו להביא תחזית. ההשקיה לא תלויה בה.</T><Button kind="quiet" label="לנסות שוב" onPress={retry} /></>}
      {data && <>
        <T>{plantAdvice(data, placement)}</T>
        <View style={w.days}>
          {data.days.slice(0, 5).map((d, i) => (
            <View key={d.date} style={w.day} accessible accessibilityLabel={`${dayName(d.date, i)}, ${skyText[d.sky]}, ${d.min} עד ${d.max} מעלות${d.rain === null ? '' : `, סיכוי לגשם ${d.rain} אחוז`}`}>
              <T size={15} tone={i ? 'mute' : 'ink'} bold={i === 0} style={w.mid}>{dayName(d.date, i)}</T>
              <SkyIcon sky={d.sky} />
              <T size={18} bold style={w.mid}>{`${d.max}°`}</T>
              <T size={15} tone="mute" style={w.mid}>{`${d.min}°`}</T>
              <T size={14} tone="mute" style={w.mid}>{d.rain === null ? '' : `${d.rain}%`}</T>
            </View>
          ))}
        </View>
        <T size={13} tone="mute">{data.sample ? 'תחזית לדוגמה, לא נתונים אמיתיים. האחוזים הם סיכוי לגשם.' : `האחוזים הם סיכוי לגשם.${failed ? ' התחזית לא התעדכנה לאחרונה.' : ''}`}</T>
        {!data.sample && <T size={13} tone="mute" accessibilityRole="link" onPress={() => Linking.openURL('https://open-meteo.com/')} style={{ textDecorationLine: 'underline' }}>{`נתוני מזג אוויר: ${weather.credit}`}</T>}
      </>}
    </Section>
  );
}
const w = StyleSheet.create({
  days: { flexDirection: 'row-reverse' }, day: { flex: 1, alignItems: 'center', gap: 3 }, mid: { textAlign: 'center' },
});
