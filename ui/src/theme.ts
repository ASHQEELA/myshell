// One palette per myshell theme. Every text color passes the 4.5:1 contrast ratio on its panel.
export interface Palette {
  name: string;
  appBg: string;
  panelBg: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  success: string;
  warn: string;
  error: string;
  info: string;
  selectBg: string;
  onAccent: string;
}

const make = (
  name: string, appBg: string, panelBg: string, text: string, muted: string, border: string, accent: string,
  success: string, warn: string, error: string, info: string, selectBg: string, onAccent: string,
): Palette => ({ name, appBg, panelBg, text, muted, border, accent, success, warn, error, info, selectBg, onAccent });

export const PALETTES: Record<string, Palette> = {
  default: make('default', '#0b0e14', '#131923', '#c8d0e0', '#8590a6', '#3a4357', '#7aa2f7', '#9ece6a', '#e0af68', '#f7768e', '#7dcfff', '#263044', '#0b0e14'),
  ocean: make('ocean', '#08121a', '#0e1c27', '#c5d8e6', '#84a0b4', '#2f4a5e', '#7dcfff', '#8fd6b0', '#e0c07a', '#f28fa0', '#9ad7ff', '#1b3347', '#08121a'),
  forest: make('forest', '#0c130d', '#121c14', '#cfdcc8', '#8da58a', '#34503a', '#9ece6a', '#a8d98a', '#e0c070', '#f08a7a', '#8fd9c0', '#223a27', '#0c130d'),
  sunset: make('sunset', '#150e0c', '#1d1411', '#e6d3c5', '#ab9080', '#5a3d33', '#ff9e64', '#b5d68a', '#f0c070', '#ff8a8a', '#f0a8c0', '#3a2620', '#150e0c'),
  light: make('light', '#e9ecf3', '#ffffff', '#1f2430', '#586075', '#9aa3b8', '#2f5bd0', '#1f7a3a', '#8a5a00', '#b3261e', '#0b6a8f', '#dfe6f7', '#ffffff'),
  mono: make('mono', '#0a0a0a', '#141414', '#d8d8d8', '#9a9a9a', '#4a4a4a', '#f0f0f0', '#d8d8d8', '#d8d8d8', '#f0f0f0', '#d8d8d8', '#2c2c2c', '#0a0a0a'),
};

export const TEXT_ROLES = ['text', 'muted', 'accent', 'success', 'warn', 'error', 'info'] as const;

export function paletteFor(name: string, env: NodeJS.ProcessEnv = process.env): Palette {
  if (env.NO_COLOR) return PALETTES.mono as Palette;
  return PALETTES[name] ?? (PALETTES.default as Palette);
}

function channel(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi as number) + 0.05) / ((lo as number) + 0.05);
}
