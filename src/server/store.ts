import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  AppSettings,
  Destination,
  DoorwayData,
  IconId,
  Protocol,
  SelectorGroup,
  ThemeId,
} from "../shared/types.js";
import {
  type DestinationInput,
  type GroupInput,
  normalizeDomainPattern,
  normalizeHost,
  sortDestinations,
  validateDestinationInput,
  validateGroupInput,
  validateSettingsInput,
} from "../shared/validation.js";
import { createDemoData, createEmptyData } from "./seed.js";

export class ValidationError extends Error {
  readonly errors: Record<string, string>;
  constructor(errors: Record<string, string>) {
    super(Object.values(errors)[0] ?? "Dati non validi.");
    this.name = "ValidationError";
    this.errors = errors;
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export interface StoreOptions {
  filePath: string;
  defaultSettings: AppSettings;
  seedDemo?: boolean;
}

export class DoorwayStore {
  private readonly filePath: string;
  private readonly defaultSettings: AppSettings;
  private readonly seedDemo: boolean;
  private data: DoorwayData | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: StoreOptions) {
    this.filePath = options.filePath;
    this.defaultSettings = options.defaultSettings;
    this.seedDemo = Boolean(options.seedDemo);
  }

  async init(): Promise<void> {
    try {
      const raw = await fs.readFile(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<DoorwayData>;
      this.data = this.hydrate(parsed);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        throw err;
      }
      this.data = this.seedDemo
        ? createDemoData(this.defaultSettings)
        : createEmptyData(this.defaultSettings);
      await this.persist();
    }
  }

  private hydrate(raw: Partial<DoorwayData>): DoorwayData {
    const settings: AppSettings = {
      allowedDomains: Array.isArray(raw.settings?.allowedDomains)
        ? raw.settings.allowedDomains.map(normalizeDomainPattern).filter(Boolean)
        : [...this.defaultSettings.allowedDomains],
      probeEnabled:
        typeof raw.settings?.probeEnabled === "boolean"
          ? raw.settings.probeEnabled
          : this.defaultSettings.probeEnabled,
      probeTimeoutMs:
        typeof raw.settings?.probeTimeoutMs === "number"
          ? raw.settings.probeTimeoutMs
          : this.defaultSettings.probeTimeoutMs,
      probeCacheTtlMs:
        typeof raw.settings?.probeCacheTtlMs === "number"
          ? raw.settings.probeCacheTtlMs
          : this.defaultSettings.probeCacheTtlMs,
      locale: raw.settings?.locale === "en" ? "en" : this.defaultSettings.locale,
      fallbackMode:
        raw.settings?.fallbackMode === "group" || raw.settings?.fallbackMode === "redirect"
          ? raw.settings.fallbackMode
          : this.defaultSettings.fallbackMode,
      fallbackGroupId:
        typeof raw.settings?.fallbackGroupId === "string" && raw.settings.fallbackGroupId.trim()
          ? raw.settings.fallbackGroupId.trim()
          : this.defaultSettings.fallbackGroupId,
      fallbackRedirectUrl:
        typeof raw.settings?.fallbackRedirectUrl === "string"
          ? raw.settings.fallbackRedirectUrl.trim()
          : this.defaultSettings.fallbackRedirectUrl,
      autoRedirectSingle:
        typeof raw.settings?.autoRedirectSingle === "boolean"
          ? raw.settings.autoRedirectSingle
          : this.defaultSettings.autoRedirectSingle,
    };

    const groups: SelectorGroup[] = Array.isArray(raw.groups)
      ? raw.groups.map((g) => ({
          id: String(g.id || crypto.randomUUID()),
          host: normalizeHost(String(g.host ?? "")),
          title: String(g.title ?? ""),
          description: String(g.description ?? ""),
          icon: (g.icon ?? "server") as IconId,
          theme: (g.theme ?? "cobalt") as ThemeId,
          enabled: g.enabled !== false,
          createdAt: g.createdAt ?? new Date().toISOString(),
          updatedAt: g.updatedAt ?? new Date().toISOString(),
          destinations: sortDestinations(
            Array.isArray(g.destinations)
              ? g.destinations.map((d, idx) => ({
                  id: String(d.id || crypto.randomUUID()),
                  label: String(d.label ?? ""),
                  targetHost: normalizeHost(String(d.targetHost ?? "")),
                  protocol: (d.protocol === "http" ? "http" : "https") as Protocol,
                  description: String(d.description ?? ""),
                  icon: (d.icon ?? "server") as IconId,
                  order: typeof d.order === "number" ? d.order : idx,
                  enabled: d.enabled !== false,
                  probeEnabled: d.probeEnabled !== false,
                }))
              : [],
          ),
        }))
      : [];

    return { schemaVersion: 1, settings, groups };
  }

  private ensureLoaded(): DoorwayData {
    if (!this.data) {
      throw new Error("DoorwayStore non inizializzato. Chiama init() prima dell'uso.");
    }
    return this.data;
  }

  private async persist(): Promise<void> {
    const snapshot = JSON.stringify(this.ensureLoaded(), null, 2) + "\n";
    this.writeQueue = this.writeQueue.then(async () => {
      const dir = path.dirname(this.filePath);
      await fs.mkdir(dir, { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
      await fs.writeFile(tmp, snapshot, "utf-8");
      try {
        await fs.rename(tmp, this.filePath);
      } catch {
        // Fallback for Windows atomic replace edge cases
        await fs.copyFile(tmp, this.filePath);
        await fs.unlink(tmp).catch(() => undefined);
      }
    });
    await this.writeQueue;
  }

  getData(): DoorwayData {
    return structuredClone(this.ensureLoaded());
  }

  getSettings(): AppSettings {
    return structuredClone(this.ensureLoaded().settings);
  }

  listGroups(): SelectorGroup[] {
    return structuredClone(this.ensureLoaded().groups);
  }

  getGroupById(id: string): SelectorGroup | null {
    const found = this.ensureLoaded().groups.find((g) => g.id === id);
    return found ? structuredClone(found) : null;
  }

  findGroupByHost(host: string): SelectorGroup | null {
    const normalized = normalizeHost(host);
    if (!normalized) return null;
    const found = this.ensureLoaded().groups.find(
      (g) => g.host === normalized && g.enabled,
    );
    return found ? structuredClone(found) : null;
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const data = this.ensureLoaded();
    const merged: AppSettings = {
      ...data.settings,
      ...(patch.allowedDomains !== undefined
        ? {
            allowedDomains: patch.allowedDomains
              .map(normalizeDomainPattern)
              .filter(Boolean),
          }
        : {}),
      ...(patch.probeEnabled !== undefined ? { probeEnabled: Boolean(patch.probeEnabled) } : {}),
      ...(patch.probeTimeoutMs !== undefined
        ? { probeTimeoutMs: Math.round(Number(patch.probeTimeoutMs)) }
        : {}),
      ...(patch.probeCacheTtlMs !== undefined
        ? { probeCacheTtlMs: Math.round(Number(patch.probeCacheTtlMs)) }
        : {}),
      ...(patch.locale !== undefined ? { locale: patch.locale } : {}),
      ...(patch.fallbackMode !== undefined ? { fallbackMode: patch.fallbackMode } : {}),
      ...(patch.fallbackGroupId !== undefined
        ? {
            fallbackGroupId: patch.fallbackGroupId
              ? String(patch.fallbackGroupId).trim()
              : null,
          }
        : {}),
      ...(patch.fallbackRedirectUrl !== undefined
        ? { fallbackRedirectUrl: String(patch.fallbackRedirectUrl).trim() }
        : {}),
      ...(patch.autoRedirectSingle !== undefined
        ? { autoRedirectSingle: Boolean(patch.autoRedirectSingle) }
        : {}),
    };

    const validation = validateSettingsInput(merged, data.groups);
    if (!validation.ok) {
      throw new ValidationError(validation.errors);
    }

    data.settings = merged;
    await this.persist();
    return structuredClone(data.settings);
  }

  async createGroup(input: GroupInput): Promise<SelectorGroup> {
    const data = this.ensureLoaded();
    const validation = validateGroupInput(
      input,
      data.groups,
      data.settings.allowedDomains,
    );
    if (!validation.ok) {
      throw new ValidationError(validation.errors);
    }

    const now = new Date().toISOString();
    const group: SelectorGroup = {
      id: `grp-${crypto.randomUUID().slice(0, 8)}`,
      host: normalizeHost(input.host),
      title: input.title.trim(),
      description: (input.description ?? "").trim(),
      icon: (input.icon as IconId) || "server",
      theme: (input.theme as ThemeId) || "cobalt",
      enabled: input.enabled !== false,
      destinations: [],
      createdAt: now,
      updatedAt: now,
    };

    data.groups.push(group);
    await this.persist();
    return structuredClone(group);
  }

  async updateGroup(id: string, input: GroupInput): Promise<SelectorGroup> {
    const data = this.ensureLoaded();
    const index = data.groups.findIndex((g) => g.id === id);
    if (index === -1) {
      throw new NotFoundError("Gruppo selettore non trovato.");
    }

    const validation = validateGroupInput(
      input,
      data.groups,
      data.settings.allowedDomains,
      id,
    );
    if (!validation.ok) {
      throw new ValidationError(validation.errors);
    }

    const existing = data.groups[index]!;
    const updated: SelectorGroup = {
      ...existing,
      host: normalizeHost(input.host),
      title: input.title.trim(),
      description: (input.description ?? "").trim(),
      icon: (input.icon as IconId) || existing.icon,
      theme: (input.theme as ThemeId) || existing.theme,
      enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled,
      updatedAt: new Date().toISOString(),
    };

    data.groups[index] = updated;
    await this.persist();
    return structuredClone(updated);
  }

  async deleteGroup(id: string): Promise<void> {
    const data = this.ensureLoaded();
    const index = data.groups.findIndex((g) => g.id === id);
    if (index === -1) {
      throw new NotFoundError("Gruppo selettore non trovato.");
    }
    data.groups.splice(index, 1);
    if (data.settings.fallbackGroupId === id) {
      data.settings.fallbackGroupId = null;
      if (data.settings.fallbackMode === "group") {
        data.settings.fallbackMode = "not_found";
      }
    }
    await this.persist();
  }

  async addDestination(groupId: string, input: DestinationInput): Promise<Destination> {
    const data = this.ensureLoaded();
    const group = data.groups.find((g) => g.id === groupId);
    if (!group) {
      throw new NotFoundError("Gruppo selettore non trovato.");
    }

    const validation = validateDestinationInput(
      input,
      group,
      data.settings.allowedDomains,
    );
    if (!validation.ok) {
      throw new ValidationError(validation.errors);
    }

    const nextOrder =
      group.destinations.length === 0
        ? 0
        : Math.max(...group.destinations.map((d) => d.order)) + 1;

    const destination: Destination = {
      id: `dst-${crypto.randomUUID().slice(0, 8)}`,
      label: input.label.trim(),
      targetHost: normalizeHost(input.targetHost),
      protocol: input.protocol === "http" ? "http" : "https",
      description: (input.description ?? "").trim(),
      icon: (input.icon as IconId) || "server",
      order: nextOrder,
      enabled: input.enabled !== false,
      probeEnabled: input.probeEnabled !== false,
    };

    group.destinations.push(destination);
    group.destinations = sortDestinations(group.destinations);
    group.updatedAt = new Date().toISOString();
    await this.persist();
    return structuredClone(destination);
  }

  async updateDestination(
    groupId: string,
    destinationId: string,
    input: DestinationInput,
  ): Promise<Destination> {
    const data = this.ensureLoaded();
    const group = data.groups.find((g) => g.id === groupId);
    if (!group) {
      throw new NotFoundError("Gruppo selettore non trovato.");
    }

    const index = group.destinations.findIndex((d) => d.id === destinationId);
    if (index === -1) {
      throw new NotFoundError("Destinazione non trovata.");
    }

    const validation = validateDestinationInput(
      input,
      group,
      data.settings.allowedDomains,
      destinationId,
    );
    if (!validation.ok) {
      throw new ValidationError(validation.errors);
    }

    const existing = group.destinations[index]!;
    const updated: Destination = {
      ...existing,
      label: input.label.trim(),
      targetHost: normalizeHost(input.targetHost),
      protocol: input.protocol === "http" ? "http" : "https",
      description: (input.description ?? "").trim(),
      icon: (input.icon as IconId) || existing.icon,
      enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled,
      probeEnabled:
        input.probeEnabled !== undefined
          ? Boolean(input.probeEnabled)
          : existing.probeEnabled,
    };

    group.destinations[index] = updated;
    group.updatedAt = new Date().toISOString();
    await this.persist();
    return structuredClone(updated);
  }

  async deleteDestination(groupId: string, destinationId: string): Promise<void> {
    const data = this.ensureLoaded();
    const group = data.groups.find((g) => g.id === groupId);
    if (!group) {
      throw new NotFoundError("Gruppo selettore non trovato.");
    }
    const index = group.destinations.findIndex((d) => d.id === destinationId);
    if (index === -1) {
      throw new NotFoundError("Destinazione non trovata.");
    }
    group.destinations.splice(index, 1);
    group.destinations = sortDestinations(group.destinations).map((d, i) => ({
      ...d,
      order: i,
    }));
    group.updatedAt = new Date().toISOString();
    await this.persist();
  }

  async reorderDestinations(groupId: string, orderedIds: string[]): Promise<Destination[]> {
    const data = this.ensureLoaded();
    const group = data.groups.find((g) => g.id === groupId);
    if (!group) {
      throw new NotFoundError("Gruppo selettore non trovato.");
    }

    if (!Array.isArray(orderedIds) || orderedIds.length !== group.destinations.length) {
      throw new ValidationError({
        order: "La lista di riordino deve contenere tutte le destinazioni del gruppo.",
      });
    }

    const byId = new Map(group.destinations.map((d) => [d.id, d]));
    const reordered: Destination[] = [];
    const seen = new Set<string>();

    for (const id of orderedIds) {
      const dest = byId.get(id);
      if (!dest || seen.has(id)) {
        throw new ValidationError({
          order: "Ordine non valido: identificativi mancanti o duplicati.",
        });
      }
      seen.add(id);
      reordered.push({ ...dest, order: reordered.length });
    }

    group.destinations = reordered;
    group.updatedAt = new Date().toISOString();
    await this.persist();
    return structuredClone(group.destinations);
  }
}
