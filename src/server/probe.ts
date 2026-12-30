import dns from "node:dns/promises";
import net from "node:net";
import type { Destination, DestinationStatus, ProbeStatus } from "../shared/types.js";

export type ProbeFetcher = (
  url: string,
  init: { method: "HEAD" | "GET"; signal: AbortSignal },
) => Promise<{ status: number }>;

export interface ProberOptions {
  allowPrivateIps: boolean;
  fetcher?: ProbeFetcher;
  lookup?: (hostname: string) => Promise<string[]>;
}

interface CacheEntry {
  status: ProbeStatus;
  checkedAt: string;
  checkedAtMs: number;
  expiresAt: number;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (a === undefined || b === undefined) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
      return true; // link-local
    }
    if (lower.startsWith("::ffff:")) {
      return isPrivateOrBlockedIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function defaultLookup(hostname: string): Promise<string[]> {
  const records = await dns.lookup(hostname, { all: true });
  return records.map((r) => r.address);
}

const defaultFetcher: ProbeFetcher = async (url, init) => {
  const res = await fetch(url, {
    method: init.method,
    redirect: "manual",
    signal: init.signal,
    headers: {
      "User-Agent": "Doorway-Probe/1.0",
    },
  });
  // Drain/cancel body immediately to keep memory minimal
  try {
    await res.body?.cancel();
  } catch {
    // ignore
  }
  return { status: res.status };
};

export class DestinationProber {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<CacheEntry>>();
  private readonly allowPrivateIps: boolean;
  private readonly fetcher: ProbeFetcher;
  private readonly lookup: (hostname: string) => Promise<string[]>;

  constructor(options: ProberOptions) {
    this.allowPrivateIps = options.allowPrivateIps;
    this.fetcher = options.fetcher ?? defaultFetcher;
    this.lookup = options.lookup ?? defaultLookup;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async checkDestinations(
    destinations: Destination[],
    settings: { enabled: boolean; timeoutMs: number; cacheTtlMs: number; forceRefresh?: boolean },
  ): Promise<DestinationStatus[]> {
    return Promise.all(
      destinations.map(async (dest): Promise<DestinationStatus> => {
        if (!settings.enabled || !dest.probeEnabled) {
          return { id: dest.id, status: "unknown", checkedAt: null };
        }
        const entry = await this.checkSingle(
          `${dest.protocol}://${dest.targetHost}`,
          dest.targetHost,
          settings.timeoutMs,
          settings.cacheTtlMs,
          Boolean(settings.forceRefresh),
        );
        return {
          id: dest.id,
          status: entry.status,
          checkedAt: entry.checkedAt,
        };
      }),
    );
  }

  private async checkSingle(
    url: string,
    hostname: string,
    timeoutMs: number,
    cacheTtlMs: number,
    forceRefresh: boolean,
  ): Promise<CacheEntry> {
    const now = Date.now();
    const cached = this.cache.get(url);
    const minRefreshCooldownMs = 5000;
    if (cached && cached.expiresAt > now) {
      if (!forceRefresh || now - cached.checkedAtMs < minRefreshCooldownMs) {
        return cached;
      }
    }

    const existing = this.inflight.get(url);
    if (existing) {
      return existing;
    }

    const task = this.executeProbe(url, hostname, timeoutMs, cacheTtlMs).finally(() => {
      this.inflight.delete(url);
    });
    this.inflight.set(url, task);
    return task;
  }

  private async executeProbe(
    url: string,
    hostname: string,
    timeoutMs: number,
    cacheTtlMs: number,
  ): Promise<CacheEntry> {
    let status: ProbeStatus = "offline";

    try {
      if (!this.allowPrivateIps) {
        const ips = await this.lookup(hostname);
        if (ips.length === 0 || ips.some(isPrivateOrBlockedIp)) {
          const now = Date.now();
          const entry: CacheEntry = {
            status: "unknown",
            checkedAt: new Date(now).toISOString(),
            checkedAtMs: now,
            expiresAt: now + cacheTtlMs,
          };
          this.cache.set(url, entry);
          return entry;
        }
      }

      const signal = AbortSignal.timeout(timeoutMs);
      let res = await this.fetcher(url, { method: "HEAD", signal });

      if (res.status === 405 || res.status === 501) {
        const getSignal = AbortSignal.timeout(timeoutMs);
        res = await this.fetcher(url, { method: "GET", signal: getSignal });
      }

      // 2xx, 3xx, 401/403 (SSO/auth protected), and other 4xx mean the host/app is reachable.
      // 5xx (e.g. 502/503/504 from reverse proxy) indicates the upstream host is unavailable.
      status = res.status >= 200 && res.status < 500 ? "online" : "offline";
    } catch {
      status = "offline";
    }

    const now = Date.now();
    const entry: CacheEntry = {
      status,
      checkedAt: new Date(now).toISOString(),
      checkedAtMs: now,
      expiresAt: now + cacheTtlMs,
    };
    this.cache.set(url, entry);
    return entry;
  }
}
