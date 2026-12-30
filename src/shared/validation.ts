import { isValidIcon } from "./icons.js";
import { THEME_IDS } from "./themes.js";
import type {
  AppSettings,
  Destination,
  SelectorGroup,
  ValidationResult,
} from "./types.js";

const LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_ALPHA_REGEX = /[a-z]/;

export function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "");
}

export function extractHostFromHeader(headerValue: string | undefined | null): string {
  if (!headerValue) return "";
  // Take first value if comma-separated (e.g. X-Forwarded-Host)
  const first = headerValue.split(",")[0]?.trim() ?? "";
  // Reject IPv6 bracketed ports or strip :port safely
  const withoutPort = first.startsWith("[")
    ? first
    : first.replace(/:\d+$/, "");
  return normalizeHost(withoutPort);
}

export function isValidHostname(raw: string): boolean {
  const host = normalizeHost(raw);
  if (!host || host.length > 253) return false;
  if (host.includes("://") || host.includes("/") || host.includes(" ") || host.includes(":")) {
    return false;
  }
  const labels = host.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!LABEL_REGEX.test(label)) return false;
  }
  const tld = labels[labels.length - 1] ?? "";
  if (tld.length < 2 || !TLD_ALPHA_REGEX.test(tld)) return false;
  return true;
}

export function normalizeDomainPattern(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "");
}

export function isValidDomainPattern(raw: string): boolean {
  const pattern = normalizeDomainPattern(raw);
  if (!pattern) return false;
  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return isValidHostname(base);
  }
  return isValidHostname(pattern);
}

export function matchesAllowedDomains(host: string, allowedDomains: string[]): boolean {
  const normalized = normalizeHost(host);
  if (!normalized) return false;
  const cleaned = allowedDomains.map(normalizeDomainPattern).filter(Boolean);
  if (cleaned.length === 0) return true;

  return cleaned.some((pattern) => {
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1); // ".example.com"
      return normalized.endsWith(suffix) && normalized.length > suffix.length;
    }
    return normalized === pattern;
  });
}

export interface GroupInput {
  host: string;
  title: string;
  description?: string;
  icon?: string;
  theme?: string;
  enabled?: boolean;
}

export function validateGroupInput(
  input: GroupInput,
  existingGroups: SelectorGroup[],
  allowedDomains: string[],
  editingGroupId?: string,
): ValidationResult {
  const errors: Record<string, string> = {};
  const host = normalizeHost(input.host ?? "");
  const title = (input.title ?? "").trim();
  const description = (input.description ?? "").trim();

  if (!host) {
    errors.host = "Inserisci il sottodominio principale (es. metrics.example.com).";
  } else if (!isValidHostname(host)) {
    errors.host =
      "Hostname non valido: usa solo lettere, numeri, trattini e punti senza protocollo o percorsi.";
  } else if (!matchesAllowedDomains(host, allowedDomains)) {
    errors.host = `Dominio non consentito. Pattern ammessi: ${allowedDomains.join(", ")}.`;
  } else {
    const duplicate = existingGroups.find(
      (g) => g.host === host && g.id !== editingGroupId,
    );
    if (duplicate) {
      errors.host = `Esiste già un gruppo selettore per "${host}".`;
    }
  }

  if (editingGroupId && !errors.host) {
    const current = existingGroups.find((g) => g.id === editingGroupId);
    if (current && current.destinations.some((d) => d.targetHost === host)) {
      errors.host =
        "Il sottodominio principale non può coincidere con una delle destinazioni del gruppo.";
    }
  }

  if (!title) {
    errors.title = "Inserisci un titolo per il gruppo selettore.";
  } else if (title.length > 80) {
    errors.title = "Il titolo non può superare 80 caratteri.";
  }

  if (description.length > 240) {
    errors.description = "La descrizione non può superare 240 caratteri.";
  }

  if (input.icon && !isValidIcon(input.icon)) {
    errors.icon = "Icona selezionata non valida.";
  }

  if (input.theme && !THEME_IDS.includes(input.theme as (typeof THEME_IDS)[number])) {
    errors.theme = "Tema colore non valido.";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

export interface DestinationInput {
  label: string;
  targetHost: string;
  protocol?: string;
  description?: string;
  icon?: string;
  enabled?: boolean;
  probeEnabled?: boolean;
}

export function validateDestinationInput(
  input: DestinationInput,
  group: SelectorGroup,
  allowedDomains: string[],
  editingDestinationId?: string,
): ValidationResult {
  const errors: Record<string, string> = {};
  const label = (input.label ?? "").trim();
  const targetHost = normalizeHost(input.targetHost ?? "");
  const description = (input.description ?? "").trim();
  const protocol = input.protocol ?? "https";

  if (!label) {
    errors.label = "Inserisci un'etichetta per questo host (es. Nodo Primario).";
  } else if (label.length > 60) {
    errors.label = "L'etichetta non può superare 60 caratteri.";
  }

  if (!targetHost) {
    errors.targetHost =
      "Inserisci il sottodominio di destinazione (es. node-a.metrics.example.com).";
  } else if (!isValidHostname(targetHost)) {
    errors.targetHost =
      "Hostname di destinazione non valido: inserisci solo il dominio completo, senza https:// o path.";
  } else if (targetHost === group.host) {
    errors.targetHost =
      "Il sottodominio target non può essere uguale al sottodominio principale del selettore.";
  } else if (!matchesAllowedDomains(targetHost, allowedDomains)) {
    errors.targetHost = `Dominio non consentito. Pattern ammessi: ${allowedDomains.join(", ")}.`;
  } else {
    const duplicate = group.destinations.find(
      (d) => d.targetHost === targetHost && d.id !== editingDestinationId,
    );
    if (duplicate) {
      errors.targetHost = `La destinazione "${targetHost}" è già presente in questo gruppo.`;
    }
  }

  if (protocol !== "https" && protocol !== "http") {
    errors.protocol = "Il protocollo deve essere https oppure http.";
  }

  if (description.length > 180) {
    errors.description = "La descrizione non può superare 180 caratteri.";
  }

  if (input.icon && !isValidIcon(input.icon)) {
    errors.icon = "Icona selezionata non valida.";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

export function isValidRedirectUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    return isValidHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateSettingsInput(
  input: Partial<AppSettings>,
  existingGroups?: SelectorGroup[],
): ValidationResult {
  const errors: Record<string, string> = {};

  if (input.allowedDomains !== undefined) {
    if (!Array.isArray(input.allowedDomains)) {
      errors.allowedDomains = "Formato domini consentiti non valido.";
    } else {
      const seen = new Set<string>();
      for (const raw of input.allowedDomains) {
        const pattern = normalizeDomainPattern(String(raw));
        if (!isValidDomainPattern(pattern)) {
          errors.allowedDomains = `Pattern non valido: "${raw}". Usa es. *.example.com oppure example.com.`;
          break;
        }
        if (seen.has(pattern)) {
          errors.allowedDomains = `Pattern duplicato: "${pattern}".`;
          break;
        }
        seen.add(pattern);
      }
    }
  }

  if (input.probeTimeoutMs !== undefined) {
    const ms = Number(input.probeTimeoutMs);
    if (!Number.isFinite(ms) || ms < 300 || ms > 5000) {
      errors.probeTimeoutMs = "Il timeout del probe deve essere compreso tra 300 e 5000 ms.";
    }
  }

  if (input.probeCacheTtlMs !== undefined) {
    const ttl = Number(input.probeCacheTtlMs);
    if (!Number.isFinite(ttl) || ttl < 5000 || ttl > 300000) {
      errors.probeCacheTtlMs = "La cache del probe deve essere compresa tra 5 e 300 secondi.";
    }
  }

  if (input.locale !== undefined && input.locale !== "it" && input.locale !== "en") {
    errors.locale = "Lingua non supportata.";
  }

  if (
    input.fallbackMode !== undefined &&
    input.fallbackMode !== "not_found" &&
    input.fallbackMode !== "group" &&
    input.fallbackMode !== "redirect"
  ) {
    errors.fallbackMode = "Modalità di fallback non valida.";
  }

  if (input.fallbackMode === "group") {
    const groupId = (input.fallbackGroupId ?? "").trim();
    if (!groupId) {
      errors.fallbackGroupId = "Seleziona il gruppo selettore da mostrare come fallback.";
    } else if (existingGroups && !existingGroups.some((g) => g.id === groupId)) {
      errors.fallbackGroupId = "Il gruppo di fallback selezionato non esiste.";
    }
  }

  if (input.fallbackMode === "redirect") {
    const url = (input.fallbackRedirectUrl ?? "").trim();
    if (!url) {
      errors.fallbackRedirectUrl =
        "Inserisci l'URL di destinazione per il redirect di fallback (es. https://example.com).";
    } else if (!isValidRedirectUrl(url)) {
      errors.fallbackRedirectUrl =
        "URL di fallback non valido: usa un indirizzo completo con https:// o http://.";
    }
  } else if (
    input.fallbackRedirectUrl !== undefined &&
    input.fallbackRedirectUrl.trim() !== "" &&
    !isValidRedirectUrl(input.fallbackRedirectUrl)
  ) {
    errors.fallbackRedirectUrl =
      "URL di fallback non valido: usa un indirizzo completo con https:// o http://.";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

export function sortDestinations(destinations: Destination[]): Destination[] {
  return [...destinations].sort((a, b) => a.order - b.order);
}
