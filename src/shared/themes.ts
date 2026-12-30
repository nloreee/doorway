import type { ThemeId } from "./types.js";

export interface ThemeSpec {
  id: ThemeId;
  label: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  accentBorder: string;
  glow: string;
}

export const THEMES: Record<ThemeId, ThemeSpec> = {
  cobalt: {
    id: "cobalt",
    label: "Cobalto",
    accent: "#5B9BFF",
    accentStrong: "#2F6FEB",
    accentSoft: "rgba(91, 155, 255, 0.11)",
    accentBorder: "rgba(91, 155, 255, 0.30)",
    glow: "rgba(91, 155, 255, 0.11)",
  },
  amber: {
    id: "amber",
    label: "Ambra",
    accent: "#E5A00D",
    accentStrong: "#F2B632",
    accentSoft: "rgba(229, 160, 13, 0.11)",
    accentBorder: "rgba(229, 160, 13, 0.30)",
    glow: "rgba(229, 160, 13, 0.10)",
  },
  emerald: {
    id: "emerald",
    label: "Smeraldo",
    accent: "#34D399",
    accentStrong: "#10B981",
    accentSoft: "rgba(52, 211, 153, 0.10)",
    accentBorder: "rgba(52, 211, 153, 0.28)",
    glow: "rgba(16, 185, 129, 0.10)",
  },
  violet: {
    id: "violet",
    label: "Viola",
    accent: "#A78BFA",
    accentStrong: "#8B5CF6",
    accentSoft: "rgba(167, 139, 250, 0.11)",
    accentBorder: "rgba(167, 139, 250, 0.30)",
    glow: "rgba(139, 92, 246, 0.11)",
  },
  rose: {
    id: "rose",
    label: "Corallo",
    accent: "#FB7185",
    accentStrong: "#F43F5E",
    accentSoft: "rgba(251, 113, 133, 0.11)",
    accentBorder: "rgba(251, 113, 133, 0.30)",
    glow: "rgba(244, 63, 94, 0.10)",
  },
  cyan: {
    id: "cyan",
    label: "Ciano",
    accent: "#38BDF8",
    accentStrong: "#0EA5E9",
    accentSoft: "rgba(56, 189, 248, 0.11)",
    accentBorder: "rgba(56, 189, 248, 0.30)",
    glow: "rgba(14, 165, 233, 0.10)",
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

export function getTheme(id: string | undefined): ThemeSpec {
  if (id && id in THEMES) {
    return THEMES[id as ThemeId];
  }
  return THEMES.cobalt;
}
