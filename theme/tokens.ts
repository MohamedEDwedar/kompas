// GENERATED from design/tokens.json on 2026-12-24T22:08:51.284Z. Do not edit; run: node tools/design-sync/gen-theme.mjs
export type ThemeName = 'light' | 'dark';

export const color = {
  light: {
    'paper': '#F2F4FA',
    'sheet': '#FFFFFF',
    'rule': '#E3E7F0',
    'ink': '#141C33',
    'ink-2': '#5A6479',
    'ink-3': '#9AA3B8',
    'brand': '#2557D6',
    'brand-deep': '#173C9C',
    'brand-soft': '#E6EDFF',
    'on-brand': '#FFFFFF',
    'hero-1': '#1E3F98',
    'hero-2': '#3A6FE0',
    'hero-glow': '#7FB0F0',
    'hero-negative-1': '#8E1F1A',
    'fine': '#1E9A63',
    'fine-bg': '#E3F6EC',
    'tight': '#D98A00',
    'tight-bg': '#FFF3DC',
    'over': '#DA3B34',
    'over-bg': '#FDE7E5',
    'camera': '#0B0F17',
    'scrim': 'rgba(20,28,51,.45)',
  },
  dark: {
    'paper': '#0E1524',
    'sheet': '#182238',
    'rule': '#273350',
    'ink': '#EEF2F9',
    'ink-2': '#9AA6BE',
    'ink-3': '#66738E',
    'brand': '#7FA6FF',
    'brand-deep': '#3A6FE0',
    'brand-soft': '#213258',
    'on-brand': '#0C1320',
    'hero-1': '#1C3A8E',
    'hero-2': '#3564D2',
    'hero-glow': '#9CC3FF',
    'hero-negative-1': '#8E1F1A',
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
    'boodschappen': '#1E3A8A',
    'uiteten': '#2557D6',
    'bezorgd': '#0284C7',
    'koffie': '#4F46E5',
    'vervoer': '#0E7490',
    'kleding': '#3B82F6',
    'overig': '#64748B',
    'inkomen': '#1E9A63',
    'wonen': '#1E40AF',
    'abonnementen': '#4338CA',
    'verzekeringen': '#0369A1',
    'openstaand': '#DA3B34',
    'sparen': '#2563EB',
    'vers': '#0891B2',
    'huishouden': '#64748B',
    'potjes': '#075985',
    'contracten': '#5A6479',
    'boodschappen-deep': '#172B66',
  },
  dark: {
    'boodschappen': '#A5B8FF',
    'uiteten': '#7FA6FF',
    'bezorgd': '#38BDF8',
    'koffie': '#A5A7FA',
    'vervoer': '#67E8F9',
    'kleding': '#60A5FA',
    'overig': '#94A3B8',
    'inkomen': '#4CCB8E',
    'wonen': '#7F9CF5',
    'abonnementen': '#8B94F7',
    'verzekeringen': '#7DD3FC',
    'openstaand': '#F26B62',
    'sparen': '#93C5FD',
    'vers': '#22D3EE',
    'huishouden': '#94A3B8',
    'potjes': '#38A3E0',
    'contracten': '#9AA6BE',
    'boodschappen-deep': '#3A6FE0',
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
  'badge': 22,
  'badge-inset': 7,
} as const;

export const dur = {
  'sheet': 220,
  'row': 180,
  'hero': 300,
} as const;

export const font = { family: 'Manrope', familyArabic: 'Noto Sans Arabic', display: 'Fraunces', displayArabic: 'Noto Naskh Arabic' } as const;

export const text = {
  'hero': { fontSize: 52, lineHeight: 56, fontWeight: '600' as const, letterSpacing: -1.04, role: 'display' as const },
  'amount-l': { fontSize: 28, lineHeight: 32, fontWeight: '600' as const, letterSpacing: 0, role: 'display' as const },
  'amount-xl': { fontSize: 38, lineHeight: 42, fontWeight: '600' as const, letterSpacing: -0.38, role: 'display' as const },
  'figure': { fontSize: 24, lineHeight: 28, fontWeight: '600' as const, letterSpacing: 0, role: 'display' as const },
  'kicker': { fontSize: 13, lineHeight: 18, fontWeight: '500' as const, letterSpacing: 0, role: 'sans' as const },
  'title': { fontSize: 26, lineHeight: 32, fontWeight: '600' as const, letterSpacing: -0.26, role: 'display' as const },
  'section': { fontSize: 16, lineHeight: 22, fontWeight: '600' as const, letterSpacing: 0, role: 'sans' as const },
  'body': { fontSize: 16, lineHeight: 24, fontWeight: '400' as const, letterSpacing: 0, role: 'sans' as const },
  'amount': { fontSize: 16, lineHeight: 24, fontWeight: '600' as const, letterSpacing: 0, role: 'sans' as const },
  'meta': { fontSize: 14, lineHeight: 20, fontWeight: '400' as const, letterSpacing: 0, role: 'sans' as const },
  'small': { fontSize: 12, lineHeight: 16, fontWeight: '400' as const, letterSpacing: 0, role: 'sans' as const },
} as const;

export const shadow = {
  light: {
    'card': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(20,28,51,.05)"},{"x":0,"y":8,"blur":24,"spread":0,"color":"rgba(20,28,51,.07)"}],
    'button': [{"x":0,"y":6,"blur":16,"spread":0,"color":"rgba(37,87,214,.28)"}],
    'fab': [{"x":0,"y":8,"blur":20,"spread":0,"color":"rgba(37,87,214,.38)"}],
    'sheet': [{"x":0,"y":-12,"blur":40,"spread":0,"color":"rgba(20,28,51,.18)"}],
    'knob': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(0,0,0,.2)"}],
    'hero': [{"x":0,"y":18,"blur":40,"spread":0,"color":"rgba(30,63,152,.30)"},{"x":0,"y":2,"blur":6,"spread":0,"color":"rgba(30,63,152,.16)"}],
  },
  dark: {
    'card': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(0,0,0,.3)"},{"x":0,"y":8,"blur":24,"spread":0,"color":"rgba(0,0,0,.35)"}],
    'button': [{"x":0,"y":6,"blur":16,"spread":0,"color":"rgba(58,111,224,.35)"}],
    'fab': [{"x":0,"y":8,"blur":20,"spread":0,"color":"rgba(58,111,224,.45)"}],
    'sheet': [{"x":0,"y":-12,"blur":40,"spread":0,"color":"rgba(20,28,51,.18)"}],
    'knob': [{"x":0,"y":1,"blur":2,"spread":0,"color":"rgba(0,0,0,.2)"}],
    'hero': [{"x":0,"y":18,"blur":40,"spread":0,"color":"rgba(30,63,152,.30)"},{"x":0,"y":2,"blur":6,"spread":0,"color":"rgba(30,63,152,.16)"}],
  },
} as const;
