import {
  createDarkTheme,
  createLightTheme,
  type BrandVariants,
  type Theme,
} from '@fluentui/react-components';
import type { ColorScheme } from './prefs';

/** Fluent 2 web brand ramp: 10 is the darkest step and 160 the lightest. */
export const brand: BrandVariants = {
  10: '#061724',
  20: '#082338',
  30: '#0a2e4a',
  40: '#0c3b5e',
  50: '#0e4775',
  60: '#0f548c',
  70: '#115ea3',
  80: '#0f6cbd',
  90: '#2886de',
  100: '#479ef5',
  110: '#62abf5',
  120: '#77b7f7',
  130: '#96c6fa',
  140: '#b4d6fa',
  150: '#cfe4fa',
  160: '#ebf3fc',
};

/** How much larger the type is in Presenter mode. */
export const PRESENTER_SCALE = 1.25;

const lightTheme: Theme = createLightTheme(brand);

const darkTheme: Theme = {
  ...createDarkTheme(brand),
  colorBrandForeground1: brand[110],
  colorBrandForeground2: brand[120],
};

const TYPE_TOKEN = /^(fontSize|lineHeight)/;

export function scaleTypography(theme: Theme, factor: number): Theme {
  const scaled: Record<string, unknown> = { ...theme };
  for (const [key, value] of Object.entries(theme)) {
    if (TYPE_TOKEN.test(key) && typeof value === 'string' && value.endsWith('px')) {
      scaled[key] = `${Math.round(Number.parseFloat(value) * factor)}px`;
    }
  }
  return scaled as unknown as Theme;
}

const cache = new Map<string, Theme>();

export function buildTheme(scheme: ColorScheme, presenter: boolean): Theme {
  const key = `${scheme}:${presenter}`;
  let theme = cache.get(key);
  if (!theme) {
    const base = scheme === 'dark' ? darkTheme : lightTheme;
    theme = presenter ? scaleTypography(base, PRESENTER_SCALE) : base;
    cache.set(key, theme);
  }
  return theme;
}
