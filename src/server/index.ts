import { serve } from "@hono/node-server";
import { loadConfig } from "./config.js";
import { DestinationProber } from "./probe.js";
import { DoorwayStore } from "./store.js";
import { createApp } from "./app.js";

async function main(): Promise<void> {
  const config = loadConfig();

  const store = new DoorwayStore({
    filePath: config.dataFile,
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
  });

  const publicApp = createApp({
    store,
    prober,
    config,
    isAdminPort: false,
  });

  serve(
    {
      fetch: publicApp.fetch,
      hostname: config.host,
      port: config.port,
    },
    (info) => {
      console.log(`Doorway public server listening on http://${info.address}:${info.port}`);
      if (config.adminPort === null) {
        if (config.adminHosts.length > 0) {
          console.log(`Admin panel gated to hosts: ${config.adminHosts.join(", ")}`);
        } else if (!config.adminAllowAnyHost) {
          console.warn(
            "Admin panel is locked down (set ADMIN_HOST or ADMIN_PORT to enable behind SSO).",
          );
        }
      }
    },
  );

  if (config.adminPort !== null) {
    const adminApp = createApp({
      store,
      prober,
      config,
      isAdminPort: true,
    });

    serve(
      {
        fetch: adminApp.fetch,
        hostname: config.host,
        port: config.adminPort,
      },
      (info) => {
        console.log(
          `Doorway dedicated admin server listening on http://${info.address}:${info.port}`,
        );
      },
    );
  }
}

main().catch((err) => {
  console.error("Failed to start Doorway:", err);
  process.exit(1);
});
