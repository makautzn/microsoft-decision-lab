import { tokens } from '@fluentui/react-components';

/**
 * Colour roles for marks. Status colour is never the only signal: every use pairs it with a label,
 * a position or a pattern. Text is always drawn in a neutral foreground, so only `fill`, `edge` and
 * `icon` use these.
 */
export type Tone = 'brand' | 'positive' | 'caution' | 'danger' | 'neutral';

export interface ToneStyle {
  /** An area behind or under a mark. */
  fill: string;
  /** The outline of an area, and thin marks. */
  edge: string;
  /** Icons drawn on the page. */
  icon: string;
}

export const TONES: Record<Tone, ToneStyle> = {
  brand: {
    fill: tokens.colorBrandBackground,
    edge: tokens.colorBrandStroke1,
    icon: tokens.colorBrandForeground1,
  },
  positive: {
    fill: tokens.colorPaletteGreenBackground2,
    edge: tokens.colorPaletteGreenBorder2,
    icon: tokens.colorPaletteGreenForeground1,
  },
  caution: {
    fill: tokens.colorPaletteMarigoldBackground2,
    edge: tokens.colorPaletteMarigoldBorder2,
    icon: tokens.colorPaletteMarigoldForeground1,
  },
  danger: {
    fill: tokens.colorPaletteRedBackground2,
    edge: tokens.colorPaletteRedBorder2,
    icon: tokens.colorPaletteRedForeground1,
  },
  neutral: {
    fill: tokens.colorNeutralBackground5,
    edge: tokens.colorNeutralStroke1,
    icon: tokens.colorNeutralForeground3,
  },
};

/** Diagonal hatching that marks "abstains" or "not an answer" without relying on colour. */
export const HATCH = `repeating-linear-gradient(135deg, ${tokens.colorNeutralStroke1} 0 2px, transparent 2px 6px)`;
