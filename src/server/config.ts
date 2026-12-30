import path from "node:path";
import { normalizeDomainPattern, normalizeHost } from "../shared/validation.js";
import type { FallbackMode, Locale } from "../shared/types.js";

export interface RuntimeConfig {
  port: number;
  adminPort: number | null;
  host: string;
  dataFile: string;
  isProduction: boolean;
  trustProxy: boolean;
  adminHosts: string[];
  adminAllowAnyHost: boolean;
  adminTrustedHeaders: string[];
  adminRequireProxyHeader: boolean;
  defaultAllowedDomains: string[];
  defaultProbeEnabled: boolean;
  defaultProbeTimeoutMs: number;
  defaultProbeCacheTtlMs: number;
  defaultLocale: Locale;
  defaultFallbackMode: FallbackMode;
  defaultFallbackRedirectUrl: string;
  defaultAutoRedirectSingle: boolean;
  probeAllowPrivateIps: boolean;
  seedDemo: boolean;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function parseIntOr(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const isProduction = env.NODE_ENV === "production";
  const port = parseIntOr(env.PORT, 3000);
  const rawAdminPort = env.ADMIN_PORT ? parseIntOr(env.ADMIN_PORT, 0) : 0;
  const adminPort = rawAdminPort > 0 && rawAdminPort !== port ? rawAdminPort : null;

  const rawAdminHosts = parseList(env.ADMIN_HOST).map(normalizeHost).filter(Boolean);
  const adminHosts =
    rawAdminHosts.length > 0
      ? rawAdminHosts
      : !isProduction && !adminPort
        ? ["localhost", "127.0.0.1"]
        : [];

  const defaultAllowedDomains = parseList(env.ALLOWED_DOMAINS)
    .map(normalizeDomainPattern)
    .filter(Boolean);

  const defaultLocale: Locale = env.DEFAULT_LOCALE === "en" ? "en" : "it";
  const rawFallbackMode = env.FALLBACK_MODE?.trim().toLowerCase();
  const defaultFallbackMode: FallbackMode =
    rawFallbackMode === "redirect" || rawFallbackMode === "group"
      ? rawFallbackMode
      : "not_found";
  const defaultFallbackRedirectUrl = env.FALLBACK_REDIRECT_URL?.trim() || "";

  return {
    port,
    adminPort,
    host: env.HOST?.trim() || "0.0.0.0",
    dataFile: path.resolve(env.DATA_FILE?.trim() || "./data/doorway.json"),
    isProduction,
    trustProxy: parseBool(env.TRUST_PROXY, true),
    adminHosts,
    adminAllowAnyHost: parseBool(env.ADMIN_ALLOW_ANY_HOST, false),
    adminTrustedHeaders: parseList(
      env.ADMIN_TRUSTED_HEADERS ??
        "x-auth-user,remote-user,x-forwarded-user,x-authentik-username,cf-access-authenticated-user-email",
    ).map((h) => h.toLowerCase()),
    adminRequireProxyHeader: parseBool(env.ADMIN_REQUIRE_PROXY_HEADER, false),
    defaultAllowedDomains,
    defaultProbeEnabled: parseBool(env.PROBE_ENABLED, true),
    defaultProbeTimeoutMs: parseIntOr(env.PROBE_TIMEOUT_MS, 1500),
    defaultProbeCacheTtlMs: parseIntOr(env.PROBE_CACHE_TTL_MS, 30000),
    defaultLocale,
    defaultFallbackMode,
    defaultFallbackRedirectUrl,
    defaultAutoRedirectSingle: parseBool(env.AUTO_REDIRECT_SINGLE, true),
    probeAllowPrivateIps: parseBool(env.PROBE_ALLOW_PRIVATE_IPS, false),
    seedDemo: parseBool(env.SEED_DEMO, false),
  };
}
