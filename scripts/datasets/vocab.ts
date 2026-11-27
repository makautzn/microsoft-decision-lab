import type { Rng } from '@shared/index';
import type { Lang } from './common';

const FIRST_WORDS = [
  'Harbor',
  'Pine',
  'Cedar',
  'Alder',
  'Willow',
  'Granite',
  'Copper',
  'Juniper',
  'Maple',
  'Orchard',
  'Meadow',
  'Birch',
  'Slate',
  'Ember',
  'Lantern',
  'Bluebell',
  'Quarry',
  'Thistle',
  'Kestrel',
  'Marlin',
  'Otter',
  'Cobalt',
  'Saffron',
  'Indigo',
  'Fennel',
  'Sorrel',
  'Larch',
  'Basalt',
  'Wren',
  'Rowan',
  'Tamarack',
  'Linden',
];

const SUFFIXES = [
  'Supply',
  'Trading',
  'Goods',
  'Components',
  'Textiles',
  'Provisions',
  'Tools',
  'Parts',
  'Furnishings',
  'Labs',
  'Works',
  'Industries',
  'Distribution',
  'Wholesale',
  'Fabrication',
  'Packaging',
  'Hardware',
  'Outfitters',
  'Imports',
  'Materials',
];

/** Fictional company such as "Harbor & Pine Supply", built from word lists. */
export function companyName(rng: Rng): string {
  const first = rng.pick(FIRST_WORDS);
  const suffix = rng.pick(SUFFIXES);
  if (rng.chance(0.55)) {
    const second = rng.pick(FIRST_WORDS.filter((word) => word !== first));
    return `${first} & ${second} ${suffix}`;
  }
  return `${first} ${suffix}`;
}

export const WEEKDAYS: Record<Lang, readonly string[]> = {
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  de: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
};

export function depotName(rng: Rng): string {
  const letter = rng.pick([
    'A',
    'B',
    'C',
    'D',
    'E',
    'F',
    'G',
    'H',
    'K',
    'L',
    'M',
    'N',
    'P',
    'R',
    'S',
  ]);
  return `Depot ${letter}-${String(rng.int(1, 40)).padStart(2, '0')}`;
}

export const refCode = (rng: Rng, prefix: string): string => `${prefix}-${rng.int(10000, 99999)}`;

export interface Goods {
  id: string;
  de: string;
  /** Median declared value per kg (USD). */
  perKg: number;
  sigma: number;
  /** Typical weight of one handling unit (kg). */
  pieceKg: number;
  /** Attractive or easily resold goods. */
  highRisk: boolean;
  /** Plausible for a private sender. */
  consumer: boolean;
}

export const GOODS: readonly Goods[] = [
  {
    id: 'industrial_parts',
    de: 'Industrieteile',
    perKg: 18,
    sigma: 0.55,
    pieceKg: 40,
    highRisk: false,
    consumer: false,
  },
  {
    id: 'packaged_food',
    de: 'verpackte Lebensmittel',
    perKg: 4,
    sigma: 0.4,
    pieceKg: 18,
    highRisk: false,
    consumer: false,
  },
  {
    id: 'apparel',
    de: 'Bekleidung',
    perKg: 30,
    sigma: 0.5,
    pieceKg: 12,
    highRisk: false,
    consumer: true,
  },
  {
    id: 'consumer_electronics',
    de: 'Unterhaltungselektronik',
    perKg: 140,
    sigma: 0.5,
    pieceKg: 9,
    highRisk: true,
    consumer: true,
  },
  {
    id: 'furniture',
    de: 'Möbel',
    perKg: 8,
    sigma: 0.5,
    pieceKg: 35,
    highRisk: false,
    consumer: true,
  },
  {
    id: 'auto_parts',
    de: 'Autoteile',
    perKg: 22,
    sigma: 0.6,
    pieceKg: 20,
    highRisk: false,
    consumer: false,
  },
  {
    id: 'building_materials',
    de: 'Baumaterial',
    perKg: 2.5,
    sigma: 0.5,
    pieceKg: 60,
    highRisk: false,
    consumer: false,
  },
  {
    id: 'medical_supplies',
    de: 'medizinischer Bedarf',
    perKg: 60,
    sigma: 0.5,
    pieceKg: 15,
    highRisk: false,
    consumer: false,
  },
  {
    id: 'cosmetics',
    de: 'Kosmetik',
    perKg: 45,
    sigma: 0.5,
    pieceKg: 8,
    highRisk: false,
    consumer: true,
  },
  {
    id: 'printed_materials',
    de: 'Drucksachen',
    perKg: 3,
    sigma: 0.4,
    pieceKg: 14,
    highRisk: false,
    consumer: true,
  },
  {
    id: 'sporting_goods',
    de: 'Sportartikel',
    perKg: 14,
    sigma: 0.5,
    pieceKg: 10,
    highRisk: false,
    consumer: true,
  },
  {
    id: 'machinery',
    de: 'Maschinen',
    perKg: 35,
    sigma: 0.6,
    pieceKg: 120,
    highRisk: false,
    consumer: false,
  },
  {
    id: 'watches_jewelry',
    de: 'Uhren und Schmuck',
    perKg: 900,
    sigma: 0.6,
    pieceKg: 1.5,
    highRisk: true,
    consumer: true,
  },
  {
    id: 'beverages_spirits',
    de: 'Spirituosen',
    perKg: 9,
    sigma: 0.4,
    pieceKg: 14,
    highRisk: true,
    consumer: true,
  },
  {
    id: 'toys_games',
    de: 'Spielwaren',
    perKg: 12,
    sigma: 0.5,
    pieceKg: 6,
    highRisk: false,
    consumer: true,
  },
  {
    id: 'office_supplies',
    de: 'Bürobedarf',
    perKg: 6,
    sigma: 0.4,
    pieceKg: 12,
    highRisk: false,
    consumer: false,
  },
];

export const goodsById = (id: string): Goods => {
  const found = GOODS.find((goods) => goods.id === id);
  if (!found) throw new Error(`Unknown goods category ${id}`);
  return found;
};

const ENGLISH_NAMES: Record<string, string> = {
  watches_jewelry: 'watches and jewelry',
  beverages_spirits: 'beverages and spirits',
  toys_games: 'toys and games',
};

export const goodsName = (id: string, lang: Lang): string =>
  lang === 'de' ? goodsById(id).de : (ENGLISH_NAMES[id] ?? id.replace(/_/g, ' '));
