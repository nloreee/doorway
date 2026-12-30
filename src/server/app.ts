import fs from "node:fs/promises";
import path from "node:path";
import { Hono, type Context } from "hono";
import type { RuntimeConfig } from "./config.js";
import type { DestinationProber } from "./probe.js";
import { renderNotFoundPage, renderSelectorPage } from "./render.js";
import { DoorwayStore, NotFoundError, ValidationError } from "./store.js";
import {
  extractHostFromHeader,
  isValidRedirectUrl,
  normalizeHost,
  sortDestinations,
} from "../shared/validation.js";

export interface AppDependencies {
  store: DoorwayStore;
  prober: DestinationProber;
  config: RuntimeConfig;
  isAdminPort?: boolean;
  publicDir?: string;
  adminDistDir?: string;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function resolveRequestHost(c: Context, config: RuntimeConfig): string {
  if (config.trustProxy) {
    const forwarded = c.req.header("x-forwarded-host");
    if (forwarded) {
      const parsed = extractHostFromHeader(forwarded);
      if (parsed) return parsed;
    }
  }
  return extractHostFromHeader(c.req.header("host"));
}

function getProxyAdminUser(c: Context, config: RuntimeConfig): string | null {
  for (const header of config.adminTrustedHeaders) {
    const value = c.req.header(header)?.trim();
    if (value) return value;
  }
  return null;
}

function checkAdminAccess(
  c: Context,
  config: RuntimeConfig,
  isAdminPort: boolean,
): { allowed: true; user: string | null } | { allowed: false; status: 401 | 403 | 404; message: string } {
  if (config.adminPort !== null) {
    if (!isAdminPort) {
      return { allowed: false, status: 404, message: "Not found" };
    }
  } else {
    if (!config.adminAllowAnyHost) {
      if (config.adminHosts.length === 0) {
        return {
          allowed: false,
          status: 403,
          message:
            "Pannello admin disabilitato in produzione: imposta ADMIN_HOST oppure ADMIN_PORT dietro il tuo reverse proxy SSO.",
        };
      }
      const reqHost = resolveRequestHost(c, config);
      if (!config.adminHosts.includes(reqHost)) {
        return { allowed: false, status: 404, message: "Not found" };
      }
    }
  }

  const proxyUser = getProxyAdminUser(c, config);
  if (config.adminRequireProxyHeader && !proxyUser) {
    return {
      allowed: false,
      status: 401,
      message: "Autenticazione reverse proxy SSO richiesta per accedere all'admin.",
    };
  }

  return { allowed: true, user: proxyUser };
}

async function serveStaticFile(
  baseDir: string,
  relPath: string,
  cacheControl: string,
): Promise<Response | null> {
  const normalized = path.posix.normalize("/" + relPath).replace(/^\/+/, "");
  if (!normalized || normalized.includes("..")) return null;
  const fullPath = path.resolve(baseDir, normalized);
  const resolvedBase = path.resolve(baseDir);
  if (!fullPath.startsWith(resolvedBase + path.sep) && fullPath !== resolvedBase) {
    return null;
  }
  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) return null;
    const body = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": cacheControl,
      },
    });
  } catch {
    return null;
  }
}

function handleError(c: Context, err: unknown): Response {
  if (err instanceof ValidationError) {
    return c.json({ error: err.message, errors: err.errors }, 400);
  }
  if (err instanceof NotFoundError) {
    return c.json({ error: err.message }, 404);
  }
  if (err instanceof SyntaxError) {
    return c.json({ error: "Corpo JSON non valido." }, 400);
  }
  return c.json({ error: "Errore interno del server." }, 500);
}

export function createApp(deps: AppDependencies): Hono {
  const { store, prober, config } = deps;
  const isAdminPort = Boolean(deps.isAdminPort);
  const publicDir = deps.publicDir ?? path.resolve(process.cwd(), "public");
  const adminDistDir = deps.adminDistDir ?? path.resolve(process.cwd(), "dist", "admin");

  const app = new Hono();

  // Security headers on all responses (no external scripts/trackers allowed)
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Frame-Options", "SAMEORIGIN");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
    );
  });

  // Healthcheck endpoint
  app.get("/health", (c) => c.json({ status: "ok" }));

  // Self-hosted SVG favicon
  app.get("/favicon.svg", async (c) => {
    const res = await serveStaticFile(publicDir, "favicon.svg", "public, max-age=86400");
    if (res) return res;
    return c.text("Not found", 404);
  });

  app.get("/favicon.ico", (c) => c.redirect("/favicon.svg", 301));

  // Shared static assets (CSS tokens, selector CSS, self-hosted WOFF2 fonts)
  app.get("/assets/*", async (c) => {
    const rel = c.req.path.replace(/^\/assets\//, "");
    const cache = rel.startsWith("fonts/")
      ? "public, max-age=31536000, immutable"
      : "public, max-age=300";
    const res = await serveStaticFile(publicDir, rel, cache);
    if (res) return res;
    return c.text("Not found", 404);
  });

  // Public reachability status endpoint (non-blocking, cached, leaks nothing)
  app.get("/api/public/status", async (c) => {
    const reqHost = resolveRequestHost(c, config);
    const settings = store.getSettings();
    let group = store.findGroupByHost(reqHost);

    if (!group && settings.fallbackMode === "group" && settings.fallbackGroupId) {
      const fb = store.getGroupById(settings.fallbackGroupId);
      if (fb && fb.enabled) {
        group = fb;
      }
    }

    if (!group) {
      return c.json({ error: "Not found" }, 404);
    }

    const enabledDests = sortDestinations(group.destinations).filter((d) => d.enabled);
    if (enabledDests.length === 0) {
      return c.json({ error: "Not found" }, 404);
    }

    const forceRefresh = c.req.query("refresh") === "1";
    const statuses = await prober.checkDestinations(enabledDests, {
      enabled: settings.probeEnabled,
      timeoutMs: settings.probeTimeoutMs,
      cacheTtlMs: settings.probeCacheTtlMs,
      forceRefresh,
    });

    c.header("Cache-Control", "no-store");
    return c.json({ statuses });
  });

  // Admin API guard
  app.use("/api/admin/*", async (c, next) => {
    const access = checkAdminAccess(c, config, isAdminPort);
    if (!access.allowed) {
      return c.json({ error: access.message }, access.status);
    }
    await next();
  });

  app.get("/api/admin/bootstrap", (c) => {
    const data = store.getData();
    const proxyUser = getProxyAdminUser(c, config);
    return c.json({
      settings: data.settings,
      groups: data.groups,
      meta: {
        adminUser: proxyUser,
        adminMode:
          config.adminPort !== null
            ? "dedicated-port"
            : config.adminHosts.length > 0
              ? "dedicated-host"
              : "unrestricted",
        adminHosts: config.adminHosts,
        requireProxyHeader: config.adminRequireProxyHeader,
        isProduction: config.isProduction,
      },
    });
  });

  app.put("/api/admin/settings", async (c) => {
    try {
      const body = await c.req.json();
      const updated = await store.updateSettings(body);
      prober.clearCache();
      return c.json({ settings: updated });
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.get("/api/admin/groups", (c) => {
    return c.json({ groups: store.listGroups() });
  });

  app.post("/api/admin/groups", async (c) => {
    try {
      const body = await c.req.json();
      const created = await store.createGroup(body);
      return c.json({ group: created }, 201);
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.put("/api/admin/groups/:id", async (c) => {
    try {
      const body = await c.req.json();
      const updated = await store.updateGroup(c.req.param("id"), body);
      return c.json({ group: updated });
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.delete("/api/admin/groups/:id", async (c) => {
    try {
      await store.deleteGroup(c.req.param("id"));
      return c.body(null, 204);
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.post("/api/admin/groups/:id/destinations", async (c) => {
    try {
      const body = await c.req.json();
      const created = await store.addDestination(c.req.param("id"), body);
      return c.json({ destination: created }, 201);
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.put("/api/admin/groups/:id/destinations/:destId", async (c) => {
    try {
      const body = await c.req.json();
      const updated = await store.updateDestination(
        c.req.param("id"),
        c.req.param("destId"),
        body,
      );
      prober.clearCache();
      return c.json({ destination: updated });
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.delete("/api/admin/groups/:id/destinations/:destId", async (c) => {
    try {
      await store.deleteDestination(c.req.param("id"), c.req.param("destId"));
      return c.body(null, 204);
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.patch("/api/admin/groups/:id/destinations/reorder", async (c) => {
    try {
      const body = await c.req.json();
      const destinations = await store.reorderDestinations(
        c.req.param("id"),
        body?.orderedIds,
      );
      return c.json({ destinations });
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.get("/api/admin/groups/:id/preview", (c) => {
    const group = store.getGroupById(c.req.param("id"));
    if (!group) {
      return c.html(
        renderNotFoundPage("not-found", "", store.getSettings().locale),
        404,
      );
    }
    const settings = store.getSettings();
    const enabledCount = group.destinations.filter((d) => d.enabled).length;
    if (enabledCount === 0) {
      return c.html(
        renderNotFoundPage("empty-group", group.host, settings.locale),
        200,
      );
    }
    return c.html(
      renderSelectorPage(group, {
        locale: settings.locale,
        probeEnabled: settings.probeEnabled,
        previewMode: true,
      }),
    );
  });

  // Admin SPA static serving (strictly gated)
  app.get("/admin", (c) => {
    const access = checkAdminAccess(c, config, isAdminPort);
    if (!access.allowed) {
      if (access.status === 404) {
        return c.html(
          renderNotFoundPage(
            "not-found",
            resolveRequestHost(c, config),
            store.getSettings().locale,
          ),
          404,
        );
      }
      return c.text(access.message, access.status);
    }
    return c.redirect("/admin/");
  });

  app.get("/admin/*", async (c) => {
    const access = checkAdminAccess(c, config, isAdminPort);
    if (!access.allowed) {
      if (access.status === 404) {
        return c.html(
          renderNotFoundPage(
            "not-found",
            resolveRequestHost(c, config),
            store.getSettings().locale,
          ),
          404,
        );
      }
      return c.text(access.message, access.status);
    }

    const rel = c.req.path.replace(/^\/admin\/?/, "");
    if (rel && rel.includes(".")) {
      const staticRes = await serveStaticFile(
        adminDistDir,
        rel,
        "public, max-age=31536000, immutable",
      );
      if (staticRes) return staticRes;
    }

    const indexRes = await serveStaticFile(adminDistDir, "index.html", "no-store");
    if (indexRes) return indexRes;

    return c.text(
      "Admin UI non ancora compilata. Esegui `npm run build` oppure avvia Vite in sviluppo.",
      503,
    );
  });

  // Public selector entry point — resolves group strictly from Host header
  app.get("/", (c) => {
    if (isAdminPort) {
      return c.redirect("/admin/");
    }

    const reqHost = resolveRequestHost(c, config);
    const settings = store.getSettings();
    const group = store.findGroupByHost(reqHost);

    if (!group) {
      // If visiting the dedicated admin hostname directly on root, redirect to /admin/
      if (config.adminPort === null && config.adminHosts.includes(reqHost)) {
        return c.redirect("/admin/");
      }

      // Apply configured fallback for unmatched hosts
      if (settings.fallbackMode === "redirect" && isValidRedirectUrl(settings.fallbackRedirectUrl)) {
        const targetUrl = new URL(settings.fallbackRedirectUrl);
        if (normalizeHost(targetUrl.hostname) !== reqHost) {
          c.header("Cache-Control", "no-store");
          return c.redirect(targetUrl.toString(), 302);
        }
      }

      if (settings.fallbackMode === "group" && settings.fallbackGroupId) {
        const fallbackGroup = store.getGroupById(settings.fallbackGroupId);
        if (fallbackGroup && fallbackGroup.enabled) {
          const fbActive = sortDestinations(fallbackGroup.destinations).filter((d) => d.enabled);
          if (fbActive.length === 1 && settings.autoRedirectSingle) {
            const only = fbActive[0]!;
            if (only.targetHost !== reqHost) {
              c.header("Cache-Control", "no-store");
              return c.redirect(`${only.protocol}://${only.targetHost}`, 302);
            }
          }
          if (fbActive.length > 0) {
            return c.html(
              renderSelectorPage(fallbackGroup, {
                locale: settings.locale,
                probeEnabled: settings.probeEnabled,
              }),
            );
          }
        }
      }

      return c.html(renderNotFoundPage("unknown-host", reqHost, settings.locale), 404);
    }

    const activeDestinations = sortDestinations(group.destinations).filter((d) => d.enabled);
    if (activeDestinations.length === 0) {
      return c.html(renderNotFoundPage("empty-group", reqHost, settings.locale), 404);
    }

    if (activeDestinations.length === 1 && settings.autoRedirectSingle) {
      const only = activeDestinations[0]!;
      if (only.targetHost !== reqHost) {
        c.header("Cache-Control", "no-store");
        return c.redirect(`${only.protocol}://${only.targetHost}`, 302);
      }
    }

    return c.html(
      renderSelectorPage(group, {
        locale: settings.locale,
        probeEnabled: settings.probeEnabled,
      }),
    );
  });

  // Curated 404 fallback — never leaks stack traces
  app.notFound((c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "Risorsa non trovata." }, 404);
    }
    const reqHost = resolveRequestHost(c, config);
    return c.html(
      renderNotFoundPage("not-found", reqHost, store.getSettings().locale),
      404,
    );
  });

  app.onError((_err, c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "Errore interno del server." }, 500);
    }
    const reqHost = resolveRequestHost(c, config);
    return c.html(
      renderNotFoundPage("not-found", reqHost, store.getSettings().locale),
      500,
    );
  });

  return app;
}
