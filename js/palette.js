export const PALETTE = [
  { id: 'cloud-dancer', name: 'Cloud Dancer', year: 2026, hex: '#F0EEE9' },
  { id: 'mocha-mousse', name: 'Mocha Mousse', year: 2025, hex: '#A47864' },
  { id: 'peach-fuzz', name: 'Peach Fuzz', year: 2024, hex: '#FFBE98' },
  { id: 'viva-magenta', name: 'Viva Magenta', year: 2023, hex: '#BB2649' },
  { id: 'very-peri', name: 'Very Peri', year: 2022, hex: '#6667AB' },
  { id: 'illuminating', name: 'Illuminating', year: 2021, hex: '#F5DF4D' },
  { id: 'ultimate-gray', name: 'Ultimate Gray', year: 2021, hex: '#939597' },
  { id: 'classic-blue', name: 'Classic Blue', year: 2020, hex: '#0F4C81' },
  { id: 'living-coral', name: 'Living Coral', year: 2019, hex: '#FF6F61' },
  { id: 'ultra-violet', name: 'Ultra Violet', year: 2018, hex: '#5F4B8B' },
  { id: 'greenery', name: 'Greenery', year: 2017, hex: '#88B04B' },
  { id: 'rose-quartz', name: 'Rose Quartz', year: 2016, hex: '#F7CAC9' },
  { id: 'serenity', name: 'Serenity', year: 2016, hex: '#92A8D1' },
  { id: 'marsala', name: 'Marsala', year: 2015, hex: '#955251' },
  { id: 'radiant-orchid', name: 'Radiant Orchid', year: 2014, hex: '#B565A7' },
  { id: 'emerald', name: 'Emerald', year: 2013, hex: '#009B77' },
  { id: 'tangerine-tango', name: 'Tangerine Tango', year: 2012, hex: '#DD4124' },
  { id: 'honeysuckle', name: 'Honeysuckle', year: 2011, hex: '#D65076' },
  { id: 'turquoise', name: 'Turquoise', year: 2010, hex: '#45B8AC' },
  { id: 'mimosa', name: 'Mimosa', year: 2009, hex: '#EFC050' },
  { id: 'blue-iris', name: 'Blue Iris', year: 2008, hex: '#5B5EA6' },
  { id: 'chili-pepper', name: 'Chili Pepper', year: 2007, hex: '#9B2335' },
  { id: 'sand-dollar', name: 'Sand Dollar', year: 2006, hex: '#DFCFBE' },
  { id: 'blue-turquoise', name: 'Blue Turquoise', year: 2005, hex: '#55B4B0' },
  { id: 'tigerlily', name: 'Tigerlily', year: 2004, hex: '#E15D44' },
  { id: 'aqua-sky', name: 'Aqua Sky', year: 2003, hex: '#7FCDCD' },
  { id: 'true-red', name: 'True Red', year: 2002, hex: '#BC243C' },
  { id: 'fuchsia-rose', name: 'Fuchsia Rose', year: 2001, hex: '#C3447A' },
  { id: 'cerulean', name: 'Cerulean', year: 2000, hex: '#98B4D4' }
];

const byId = new Map(PALETTE.map(color => [color.id, color]));
const LIGHT_TEXT = '#fafafa';
const DARK_TEXT = '#0a0a0a';
const LUMINANCE_THRESHOLD = 0.45;

export function colorHex(id) {
  return byId.get(id)?.hex ?? null;
}

export function readableTextOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channel => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return luminance > LUMINANCE_THRESHOLD ? DARK_TEXT : LIGHT_TEXT;
}

const TONE_BASE = '#151515';
const TONE_STRENGTH = [1, 0.6, 0.42, 0.3];

export function toneHex(hex, level = 0) {
  if (!hex || level <= 0) return hex;
  const strength = TONE_STRENGTH[Math.min(level, TONE_STRENGTH.length - 1)];
  const channel = (value, i) => parseInt(value.slice(i, i + 2), 16);
  const mixed = [1, 3, 5].map(i => Math.round(channel(hex, i) * strength + channel(TONE_BASE, i) * (1 - strength)));
  return `#${mixed.map(value => value.toString(16).padStart(2, '0')).join('')}`;
}
