import { Platform } from 'react-native';

export const COLORS = {
  pureBlack: '#000000',
  bg: '#090908',
  surface: '#151513',
  surfaceElevated: '#1F1F1C',
  surfaceHighlight: '#292925',
  surfaceGlass: 'rgba(28, 28, 25, 0.82)',
  navGlass: 'rgba(30, 30, 28, 0.94)',
  border: '#2A2A26',
  borderSubtle: '#1D1D1A',

  gold: '#E2C564',
  goldBright: '#EDD170',
  goldMuted: 'rgba(226, 197, 100, 0.16)',

  sage: '#8CB369',
  sageMuted: 'rgba(140, 179, 105, 0.22)',
  sageDim: '#4E6638',

  cream: '#F4F3ED',
  textPrimary: '#F7F6F2',
  textSecondary: '#A09F97',
  textMuted: '#686760',
  textOnGold: '#141411',
  textOnCream: '#121210',

  liveGreen: '#52D172',
  danger: '#E26A63',
  warning: '#E8A84C',

  subjects: {
    math: '#8B74D8',
    coding: '#DFAF48',
    fitness: '#CF7B6B',
    study: '#7BB668',
    reading: '#5AA4CF',
    chem: '#56C2A6',
  },
} as const;

export const FONTS = {
  serif: Platform.select({
    ios: 'Georgia',
    android: 'serif',
    default: 'Georgia, serif',
  }),
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'monospace',
  }),
  sans: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    default: 'system-ui, -apple-system, sans-serif',
  }),
} as const;
