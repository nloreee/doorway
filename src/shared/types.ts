export type ThemeId = "cobalt" | "amber" | "emerald" | "violet" | "rose" | "cyan";

export type IconId =
  | "server"
  | "cpu"
  | "activity"
  | "layers"
  | "box"
  | "terminal"
  | "database"
  | "hard-drive"
  | "globe"
  | "cloud"
  | "shield"
  | "network"
  | "monitor"
  | "compass"
  | "wrench"
  | "lock"
  | "zap"
  | "radio"
  | "home"
  | "folder";

export type Locale = "it" | "en";
export type Protocol = "https" | "http";
export type ProbeStatus = "online" | "offline" | "unknown";
export type FallbackMode = "not_found" | "group" | "redirect";

export interface Destination {
  id: string;
  label: string;
  targetHost: string;
  protocol: Protocol;
  description: string;
  icon: IconId;
  order: number;
  enabled: boolean;
  probeEnabled: boolean;
}

export interface SelectorGroup {
  id: string;
  host: string;
  title: string;
  description: string;
  icon: IconId;
  theme: ThemeId;
  enabled: boolean;
  destinations: Destination[];
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  allowedDomains: string[];
  probeEnabled: boolean;
  probeTimeoutMs: number;
  probeCacheTtlMs: number;
  locale: Locale;
  fallbackMode: FallbackMode;
  fallbackGroupId: string | null;
  fallbackRedirectUrl: string;
  autoRedirectSingle: boolean;
}

export interface DoorwayData {
  schemaVersion: 1;
  settings: AppSettings;
  groups: SelectorGroup[];
}

export interface DestinationStatus {
  id: string;
  status: ProbeStatus;
  checkedAt: string | null;
}

export interface ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
}
