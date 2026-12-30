import { Platform, useColorScheme } from 'react-native';

const light = {
  wall: '#F3B33D', shelf: '#C9801C', onWall: '#1D2A1F', pill: 'rgba(29,42,31,0.12)',
  bg: '#FFFFFF', ink: '#1D2A1F', mute: '#59655C', line: '#DFE4DD', field: '#F1F4EF',
  leaf: '#1F6B43', water: '#1660C4', onWater: '#FFFFFF', warn: '#A63A12', warnBg: '#FCE8DE', band: '#DCEBDD', dark: false,
};
export type Theme = typeof light;
const dark: Theme = {
  wall: '#4B3512', shelf: '#2E2009', onWall: '#FBEFD9', pill: 'rgba(251,239,217,0.16)',
  bg: '#121613', ink: '#EEF2EC', mute: '#A3AFA5', line: '#2C342E', field: '#1E2520',
  leaf: '#7CC79A', water: '#2F74D8', onWater: '#FFFFFF', warn: '#FFA27D', warnBg: '#3A2017', band: '#21352A', dark: true,
};
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
export const GUTTER = 20;
export const SVG_FONT = Platform.OS === 'web' ? 'system-ui, sans-serif' : undefined; // באייפון זה ממילא גופן המערכת
