// GENERATED from design/tokens.json on 2026-09-24T20:04:53.345Z. Do not edit; run: node tools/design-sync/gen-theme.mjs
export type ThemeName = 'light' | 'dark';

export const color = {
  light: {
    'paper': '#F6F3EC',
    'sheet': '#FFFFFF',
    'rule': '#E7E1D5',
    'ink': '#1B1730',
    'ink-2': '#5F5A73',
    'ink-3': '#9A95A9',
    'brand': '#4B2E83',
    'brand-deep': '#2B1A52',
    'brand-soft': '#EEE8F8',
    'on-brand': '#FFFFFF',
    'hero-1': '#2A1A4E',
    'hero-2': '#5B3AA6',
    'hero-glow': '#F2A65A',
    'hero-negative-1': '#7A1E2B',
    'fine': '#1E8E5A',
    'fine-bg': '#E2F4EA',
    'tight': '#D28A12',
    'tight-bg': '#FCF0DA',
    'over': '#D0382E',
    'over-bg': '#FBE5E2',
    'camera': '#0B0F17',
    'scrim': 'rgba(27,23,48,.5)',
  },
  dark: {
    'paper': '#120F1E',
    'sheet': '#1B1630',
    'rule': '#2C2547',
    'ink': '#F3EFF9',
    'ink-2': '#A79FBF',
    'ink-3': '#6F6889',
    'brand': '#B79CF0',
    'brand-deep': '#6C4BCF',
    'brand-soft': '#2A2050',
    'on-brand': '#120F1E',
    'hero-1': '#221540',
    'hero-2': '#4A2F8F',
    'hero-glow': '#F2A65A',
    'hero-negative-1': '#7A1E2B',
    'fine': '#4CCB8E',
    'fine-bg': '#153A2C',
    'tight': '#F0B24A',
    'tight-bg': '#3E2E10',
    'over': '#F26B62',
    'over-bg': '#442023',
    'camera': '#0B0F17',
    'scrim': 'rgba(0,0,0,.6)',
  },
} as const;

export const category = {
  light: {
    'boodschappen': '#1F8A5B',
    'uiteten': '#D9663A',
    'bezorgd': '#C8385C',
    'koffie': '#A5672A',
    'vervoer': '#2F6FDE',
    'kleding': '#B83280',
    'overig': '#6C7386',
    'inkomen': '#1E8E5A',
    'wonen': '#0E7C86',
    'abonnementen': '#4C5FD5',
    'verzekeringen': '#1E9BB8',
    'openstaand': '#D0382E',
    'sparen': '#9A7B1E',
    'vers': '#14A085',
    'huishouden': '#6C7386',
    'potjes': '#D98A00',
    'contracten': '#5F5A73',
    'boodschappen-deep': '#156B45',
  },
  dark: {
    'boodschappen': '#4CCB8E',
    'uiteten': '#F59A5C',
    'bezorgd': '#F27083',
    'koffie': '#D9A066',
    'vervoer': '#6AA6FF',
    'kleding': '#E879C7',
    'overig': '#93A0BC',
    'inkomen': '#4CCB8E',
    'wonen': '#3FC2C2',
    'abonnementen': '#8E9AF5',
    'verzekeringen': '#5BC4DC',
    'openstaand': '#F26B62',
    'sparen': '#D4B24C',
    'vers': '#3FCFB0',
    'huishouden': '#93A0BC',
    'potjes': '#F0B24A',
    'contracten': '#A79FBF',
    'boodschappen-deep': '#156B45',
  },
} as const;

export const space = {
  '1': 4,
  '2': 8,
  '3': 12,
  '4': 16,
  '5': 20,
  '6': 24,
  '8': 32,
  'screen': 20,
  'sheet': 24,
  'section': 32,
} as const;

export const radius = {
  'button': 14,
  'chip': 14,
  'sheet': 28,
  'input': 14,
  'card': 20,
  'hero': 28,
  'tile': 12,
} as const;

export const size = {
  'row': 56,
  'row-2': 64,
  'button': 48,
  'chip': 28,
  'fab': 56,
  'icon': 20,
  'icon-tab': 24,
  'avatar': 40,
  'tile': 36,
} as const;

export const dur = {
  'sheet': 220,
  'row': 180,
  'hero': 300,
} as const;

export const font = { family: 'Manrope', familyArabic: 'Noto Sans Arabic', display: 'Fraunces', displayArabic: 'Noto Naskh Arabic' } as const;

export const text = {
  'hero': { fontSize: 52, lineHeight: 56, fontWeight: '600' as const, letterSpacing: -1.04 },
  'amount-l': { fontSize: 28, lineHeight: 32, fontWeight: '600' as const, letterSpacing: 0 },
  'amount-xl': { fontSize: 38, lineHeight: 42, fontWeight: '600' as const, letterSpacing: -0.38 },
  'figure': { fontSize: 24, lineHeight: 28, fontWeight: '600' as const, letterSpacing: 0 },
  'kicker': { fontSize: 13, lineHeight: 18, fontWeight: '500' as const, letterSpacing: 0 },
  'title': { fontSize: 26, lineHeight: 32, fontWeight: '600' as const, letterSpacing: -0.26 },
  'section': { fontSize: 16, lineHeight: 22, fontWeight: '600' as const, letterSpacing: 0 },
  'body': { fontSize: 16, lineHeight: 24, fontWeight: '400' as const, letterSpacing: 0 },
  'amount': { fontSize: 16, lineHeight: 24, fontWeight: '600' as const, letterSpacing: 0 },
  'meta': { fontSize: 14, lineHeight: 20, fontWeight: '400' as const, letterSpacing: 0 },
  'small': { fontSize: 12, lineHeight: 16, fontWeight: '400' as const, letterSpacing: 0 },
} as const;

export const shadow = {
  light: {
    'card': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(27,23,48,.05)"},{"x":0,"y":10,"blur":30,"spread":0,"color":"rgba(27,23,48,.08)"}],
    'button': [{"x":0,"y":6,"blur":16,"spread":0,"color":"rgba(75,46,131,.28)"}],
    'fab': [{"x":0,"y":8,"blur":20,"spread":0,"color":"rgba(75,46,131,.38)"}],
    'sheet': [{"x":0,"y":-12,"blur":40,"spread":0,"color":"rgba(27,23,48,.18)"}],
    'knob': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(0,0,0,.2)"}],
    'hero': [{"x":0,"y":18,"blur":40,"spread":0,"color":"rgba(42,26,78,.30)"},{"x":0,"y":2,"blur":6,"spread":0,"color":"rgba(42,26,78,.16)"}],
  },
  dark: {
    'card': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(0,0,0,.3)"},{"x":0,"y":10,"blur":30,"spread":0,"color":"rgba(0,0,0,.35)"}],
    'button': [{"x":0,"y":6,"blur":16,"spread":0,"color":"rgba(108,75,207,.35)"}],
    'fab': [{"x":0,"y":8,"blur":20,"spread":0,"color":"rgba(108,75,207,.45)"}],
    'sheet': [{"x":0,"y":-12,"blur":40,"spread":0,"color":"rgba(27,23,48,.18)"}],
    'knob': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(0,0,0,.2)"}],
    'hero': [{"x":0,"y":18,"blur":40,"spread":0,"color":"rgba(42,26,78,.30)"},{"x":0,"y":2,"blur":6,"spread":0,"color":"rgba(42,26,78,.16)"}],
  },
} as const;
