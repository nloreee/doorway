import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app.js";
import type { RuntimeConfig } from "../src/server/config.js";
import { DestinationProber, type ProbeFetcher } from "../src/server/probe.js";
import { DoorwayStore } from "../src/server/store.js";

const tempDirs: string[] = [];

async function createTestHarness(options?: {
  configOverrides?: Partial<RuntimeConfig>;
  seedDemo?: boolean;
  fetcher?: ProbeFetcher;
  lookup?: (host: string) => Promise<string[]>;
  isAdminPort?: boolean;
}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "doorway-test-"));
  tempDirs.push(dir);
  const dataFile = path.join(dir, "doorway.json");

  const config: RuntimeConfig = {
    port: 3000,
    adminPort: null,
    host: "127.0.0.1",
    dataFile,
    isProduction: false,
    trustProxy: true,
    adminHosts: ["admin.example.com"],
    adminAllowAnyHost: false,
    adminTrustedHeaders: ["x-auth-user", "remote-user"],
    adminRequireProxyHeader: false,
    defaultAllowedDomains: ["*.example.com"],
    defaultProbeEnabled: true,
    defaultProbeTimeoutMs: 1500,
    defaultProbeCacheTtlMs: 30000,
    defaultLocale: "it",
    defaultFallbackMode: "not_found",
    defaultFallbackRedirectUrl: "",
    defaultAutoRedirectSingle: true,
    probeAllowPrivateIps: false,
    seedDemo: options?.seedDemo ?? true,
    ...options?.configOverrides,
  };

  const store = new DoorwayStore({
    filePath: dataFile,
    seedDemo: config.seedDemo,
    defaultSettings: {
      allowedDomains: config.defaultAllowedDomains,
      probeEnabled: config.defaultProbeEnabled,
      probeTimeoutMs: config.defaultProbeTimeoutMs,
      probeCacheTtlMs: config.defaultProbeCacheTtlMs,
      locale: config.defaultLocale,
      fallbackMode: config.defaultFallbackMode,
      fallbackGroupId: null,
      fallbackRedirectUrl: config.defaultFallbackRedirectUrl,
      autoRedirectSingle: config.defaultAutoRedirectSingle,
    },
  });
  await store.init();

  const prober = new DestinationProber({
    allowPrivateIps: config.probeAllowPrivateIps,
    fetcher:
      options?.fetcher ??
      (async () => ({ status: 200 })),
    lookup:
      options?.lookup ??
      (async () => ["93.184.216.34"]),
  });

  const app = createApp({
    store,
    prober,
    config,
    isAdminPort: options?.isAdminPort ?? false,
  });

  return { app, store, prober, config, dataFile };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe("public selector host resolution", () => {
  it("resolves selector group from Host header and renders real <a href> cards without disabled destinations", async () => {
    const { app } = await createTestHarness({ seedDemo: true });

    const res = await app.request("http://metrics.example.com/", {
      headers: { Host: "metrics.example.com" },
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("System Telemetry");
    expect(html).toContain('href="https://host-a.metrics.example.com"');
    expect(html).toContain('href="https://host-b.metrics.example.com"');
    // Disabled destination in demo seed must be hidden from public page
    expect(html).not.toContain("staging.metrics.example.com");
    expect(html).not.toContain("Staging Node");
    // No automatic redirect
    expect(html.toLowerCase()).not.toContain("http-equiv=\"refresh\"");
    expect(html).not.toContain("window.location");
    // Same-origin credentials must be sent so SSO-protected selectors can query /api/public/status
    expect(html).toContain("credentials: 'same-origin'");
  });

  it("resolves selector group from X-Forwarded-Host behind reverse proxy", async () => {
    const { app } = await createTestHarness({ seedDemo: true });

    const res = await app.request("http://127.0.0.1:3000/", {
      headers: {
        Host: "127.0.0.1:3000",
        "X-Forwarded-Host": "containers.example.com",
      },
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Container Control");
    expect(html).toContain('href="https://alpha.containers.example.com"');
    expect(html).toContain('href="https://beta.containers.example.com"');
  });

  it("returns curated 404 without stack trace for unknown host", async () => {
    const { app } = await createTestHarness({ seedDemo: true });

    const res = await app.request("http://unknown.example.com/", {
      headers: { Host: "unknown.example.com" },
    });

    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain("404");
    expect(html).toContain("unknown.example.com");
    expect(html).not.toContain("Error:");
    expect(html).not.toContain("at ");
  });

  it("returns curated 404 when group has zero destinations or all destinations are disabled", async () => {
    const { app, store } = await createTestHarness({ seedDemo: false });
    const group = await store.createGroup({
      host: "empty.example.com",
      title: "Empty Group",
      description: "No destinations yet",
    });

    const resEmpty = await app.request("http://empty.example.com/", {
      headers: { Host: "empty.example.com" },
    });
    expect(resEmpty.status).toBe(404);
    expect(await resEmpty.text()).toContain("Nessuna destinazione disponibile");

    // Add a disabled destination — still 404 on public page
    await store.addDestination(group.id, {
      label: "Offline Host",
      targetHost: "node-a.empty.example.com",
      enabled: false,
    });

    const resAllDisabled = await app.request("http://empty.example.com/", {
      headers: { Host: "empty.example.com" },
    });
    expect(resAllDisabled.status).toBe(404);
    expect(await resAllDisabled.text()).toContain("Nessuna destinazione disponibile");
  });
});

describe("admin CRUD, validation, persistence & access isolation", () => {
  it("supports full CRUD for groups and destinations with persistence and reordering", async () => {
    const { app, dataFile, config } = await createTestHarness({ seedDemo: false });
    const adminHeaders = {
      Host: "admin.example.com",
      "Content-Type": "application/json",
    };

    // Create group
    const createRes = await app.request("http://admin.example.com/api/admin/groups", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        host: "portal.example.com",
        title: "Service Portal",
        description: "Choose a node",
        icon: "layers",
        theme: "emerald",
      }),
    });
    expect(createRes.status).toBe(201);
    const { group } = (await createRes.json()) as { group: { id: string; host: string } };
    expect(group.host).toBe("portal.example.com");

    // Add two destinations
    const d1Res = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/destinations`,
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          label: "Node Alpha",
          targetHost: "alpha.portal.example.com",
          protocol: "https",
          icon: "cloud",
          enabled: true,
        }),
      },
    );
    expect(d1Res.status).toBe(201);
    const { destination: d1 } = (await d1Res.json()) as { destination: { id: string } };

    const d2Res = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/destinations`,
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          label: "Node Beta",
          targetHost: "beta.portal.example.com",
          protocol: "https",
          icon: "cpu",
          enabled: true,
        }),
      },
    );
    expect(d2Res.status).toBe(201);
    const { destination: d2 } = (await d2Res.json()) as { destination: { id: string } };

    // Reject targetHost equal to group host
    const invalidSelfRes = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/destinations`,
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          label: "Loop",
          targetHost: "portal.example.com",
        }),
      },
    );
    expect(invalidSelfRes.status).toBe(400);
    const invalidSelfJson = (await invalidSelfRes.json()) as {
      errors: Record<string, string>;
    };
    expect(invalidSelfJson.errors.targetHost).toContain("non può essere uguale");

    // Reorder destinations: beta before alpha
    const reorderRes = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/destinations/reorder`,
      {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify({ orderedIds: [d2.id, d1.id] }),
      },
    );
    expect(reorderRes.status).toBe(200);

    // Disable alpha without deleting
    const disableRes = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/destinations/${d1.id}`,
      {
        method: "PUT",
        headers: adminHeaders,
        body: JSON.stringify({
          label: "Node Alpha",
          targetHost: "alpha.portal.example.com",
          protocol: "https",
          description: "",
          icon: "cloud",
          enabled: false,
          probeEnabled: true,
        }),
      },
    );
    expect(disableRes.status).toBe(200);

    // With autoRedirectSingle enabled (default), having only 1 enabled destination redirects directly
    const redirectRes = await app.request("http://portal.example.com/", {
      headers: { Host: "portal.example.com" },
    });
    expect(redirectRes.status).toBe(302);
    expect(redirectRes.headers.get("location")).toBe("https://beta.portal.example.com");

    // When autoRedirectSingle is disabled, public page renders ONLY beta and hides disabled alpha
    await app.request("http://admin.example.com/api/admin/settings", {
      method: "PUT",
      headers: adminHeaders,
      body: JSON.stringify({ autoRedirectSingle: false }),
    });
    const publicRes = await app.request("http://portal.example.com/", {
      headers: { Host: "portal.example.com" },
    });
    expect(publicRes.status).toBe(200);
    const publicHtml = await publicRes.text();
    expect(publicHtml).toContain("Node Beta");
    expect(publicHtml).not.toContain("Node Alpha");

    // Verify reload from disk keeps all data intact
    const reloadedStore = new DoorwayStore({
      filePath: dataFile,
      defaultSettings: {
        allowedDomains: config.defaultAllowedDomains,
        probeEnabled: true,
        probeTimeoutMs: 1500,
        probeCacheTtlMs: 30000,
        locale: "it",
        fallbackMode: "not_found",
        fallbackGroupId: null,
        fallbackRedirectUrl: "",
        autoRedirectSingle: true,
      },
    });
    await reloadedStore.init();
    const persisted = reloadedStore.getGroupById(group.id);
    expect(persisted?.destinations.map((d) => d.id)).toEqual([d2.id, d1.id]);
    expect(persisted?.destinations[1]?.enabled).toBe(false);

    // Preview endpoint works for admin
    const previewRes = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/preview`,
      { headers: { Host: "admin.example.com" } },
    );
    expect(previewRes.status).toBe(200);
    expect(await previewRes.text()).toContain("Node Beta");

    // Delete destination & delete group
    const delDest = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}/destinations/${d1.id}`,
      { method: "DELETE", headers: { Host: "admin.example.com" } },
    );
    expect(delDest.status).toBe(204);

    const delGroup = await app.request(
      `http://admin.example.com/api/admin/groups/${group.id}`,
      { method: "DELETE", headers: { Host: "admin.example.com" } },
    );
    expect(delGroup.status).toBe(204);
  });

  it("blocks /admin and /api/admin/* on public selector hosts", async () => {
    const { app } = await createTestHarness({ seedDemo: true });

    const resAdminPage = await app.request("http://metrics.example.com/admin/", {
      headers: { Host: "metrics.example.com" },
    });
    expect(resAdminPage.status).toBe(404);

    const resAdminApi = await app.request("http://metrics.example.com/api/admin/groups", {
      headers: { Host: "metrics.example.com" },
    });
    expect(resAdminApi.status).toBe(404);
  });

  it("fails closed in production when ADMIN_HOST and ADMIN_PORT are unset", async () => {
    const { app } = await createTestHarness({
      seedDemo: false,
      configOverrides: {
        isProduction: true,
        adminHosts: [],
        adminPort: null,
        adminAllowAnyHost: false,
      },
    });

    const res = await app.request("http://any.example.com/api/admin/groups", {
      headers: { Host: "any.example.com" },
    });
    expect(res.status).toBe(403);
  });

  it("enforces SSO proxy header when ADMIN_REQUIRE_PROXY_HEADER is enabled", async () => {
    const { app } = await createTestHarness({
      seedDemo: false,
      configOverrides: {
        adminRequireProxyHeader: true,
      },
    });

    const denied = await app.request("http://admin.example.com/api/admin/bootstrap", {
      headers: { Host: "admin.example.com" },
    });
    expect(denied.status).toBe(401);

    const allowed = await app.request("http://admin.example.com/api/admin/bootstrap", {
      headers: {
        Host: "admin.example.com",
        "X-Auth-User": "ops@example.com",
      },
    });
    expect(allowed.status).toBe(200);
    const json = (await allowed.json()) as { meta: { adminUser: string } };
    expect(json.meta.adminUser).toBe("ops@example.com");
  });
});

describe("lightweight cached reachability probe", () => {
  it("reports online for 2xx/3xx/401, offline for 5xx/errors, caches results, and hides disabled targets", async () => {
    let calls = 0;
    const fetcher: ProbeFetcher = async (url) => {
      calls++;
      if (url.includes("host-a")) return { status: 302 }; // e.g. SSO redirect -> reachable
      if (url.includes("host-b")) return { status: 502 }; // upstream down -> offline
      return { status: 200 };
    };

    const { app } = await createTestHarness({ seedDemo: true, fetcher });

    const first = await app.request("http://metrics.example.com/api/public/status", {
      headers: { Host: "metrics.example.com" },
    });
    expect(first.status).toBe(200);
    const data1 = (await first.json()) as {
      statuses: Array<{ id: string; status: string }>;
    };

    // Only 2 enabled destinations checked (disabled staging node excluded)
    expect(data1.statuses).toHaveLength(2);
    expect(data1.statuses.find((s) => s.id === "dst-metrics-a")?.status).toBe("online");
    expect(data1.statuses.find((s) => s.id === "dst-metrics-b")?.status).toBe("offline");
    expect(calls).toBe(2);

    // Second request hits in-memory TTL cache (zero extra upstream calls)
    const second = await app.request("http://metrics.example.com/api/public/status", {
      headers: { Host: "metrics.example.com" },
    });
    expect(second.status).toBe(200);
    expect(calls).toBe(2);
  });

  it("blocks probing private/loopback IPs by default (SSRF guard)", async () => {
    let fetched = false;
    const { app } = await createTestHarness({
      seedDemo: true,
      lookup: async () => ["127.0.0.1"],
      fetcher: async () => {
        fetched = true;
        return { status: 200 };
      },
    });

    const res = await app.request("http://metrics.example.com/api/public/status", {
      headers: { Host: "metrics.example.com" },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { statuses: Array<{ status: string }> };
    expect(fetched).toBe(false);
    expect(json.statuses.every((s) => s.status === "unknown")).toBe(true);
  });
});

describe("unmatched host fallback behavior", () => {
  it("redirects unknown host when fallbackMode is redirect and prevents self-loops", async () => {
    const { app, store } = await createTestHarness({ seedDemo: true });
    await store.updateSettings({
      fallbackMode: "redirect",
      fallbackRedirectUrl: "https://home.example.com",
    });

    const res = await app.request("http://unmatched.example.com/", {
      headers: { Host: "unmatched.example.com" },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://home.example.com/");

    // Self-loop guard: if the unmatched host IS home.example.com, return 404 instead of looping
    const loopRes = await app.request("http://home.example.com/", {
      headers: { Host: "home.example.com" },
    });
    expect(loopRes.status).toBe(404);
  });

  it("renders configured fallback group on unknown host, serves its status, and resets cleanly if deleted", async () => {
    const { app, store } = await createTestHarness({ seedDemo: true });
    await store.updateSettings({
      fallbackMode: "group",
      fallbackGroupId: "grp-containers",
    });

    const res = await app.request("http://unmatched.example.com/", {
      headers: { Host: "unmatched.example.com" },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Container Control");
    expect(html).toContain("alpha.containers.example.com");

    // /api/public/status resolves the fallback group too
    const statusRes = await app.request("http://unmatched.example.com/api/public/status", {
      headers: { Host: "unmatched.example.com" },
    });
    expect(statusRes.status).toBe(200);

    // Deleting the fallback group resets fallback cleanly to not_found (404)
    await store.deleteGroup("grp-containers");
    expect(store.getSettings().fallbackMode).toBe("not_found");
    expect(store.getSettings().fallbackGroupId).toBeNull();

    const afterDelete = await app.request("http://unmatched.example.com/", {
      headers: { Host: "unmatched.example.com" },
    });
    expect(afterDelete.status).toBe(404);
  });
});
