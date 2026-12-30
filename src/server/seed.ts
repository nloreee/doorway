import type { AppSettings, DoorwayData } from "../shared/types.js";

export function createEmptyData(settings: AppSettings): DoorwayData {
  return {
    schemaVersion: 1,
    settings,
    groups: [],
  };
}

export function createDemoData(settings: AppSettings): DoorwayData {
  const now = new Date().toISOString();
  const allowedDomains =
    settings.allowedDomains.length > 0 ? settings.allowedDomains : ["*.example.com"];

  return {
    schemaVersion: 1,
    settings: {
      ...settings,
      allowedDomains,
    },
    groups: [
      {
        id: "grp-metrics",
        host: "metrics.example.com",
        title: "System Telemetry",
        description:
          "Scegli il nodo da ispezionare per consultare risorse, processi e carico di sistema.",
        icon: "activity",
        theme: "cobalt",
        enabled: true,
        createdAt: now,
        updatedAt: now,
        destinations: [
          {
            id: "dst-metrics-a",
            label: "Primary Cloud",
            targetHost: "host-a.metrics.example.com",
            protocol: "https",
            description: "Istanza principale esposta in produzione",
            icon: "cloud",
            order: 0,
            enabled: true,
            probeEnabled: true,
          },
          {
            id: "dst-metrics-b",
            label: "Edge Node",
            targetHost: "host-b.metrics.example.com",
            protocol: "https",
            description: "Nodo secondario per servizi locali e batch",
            icon: "cpu",
            order: 1,
            enabled: true,
            probeEnabled: true,
          },
          {
            id: "dst-metrics-c",
            label: "Staging Node",
            targetHost: "staging.metrics.example.com",
            protocol: "https",
            description: "Ambiente di test temporaneamente in manutenzione",
            icon: "wrench",
            order: 2,
            enabled: false,
            probeEnabled: false,
          },
        ],
      },
      {
        id: "grp-containers",
        host: "containers.example.com",
        title: "Container Control",
        description:
          "Seleziona l'ambiente container da amministrare tra i cluster disponibili.",
        icon: "box",
        theme: "amber",
        enabled: true,
        createdAt: now,
        updatedAt: now,
        destinations: [
          {
            id: "dst-containers-a",
            label: "Cluster Alpha",
            targetHost: "alpha.containers.example.com",
            protocol: "https",
            description: "Workload web, gateway e servizi applicativi",
            icon: "layers",
            order: 0,
            enabled: true,
            probeEnabled: true,
          },
          {
            id: "dst-containers-b",
            label: "Cluster Beta",
            targetHost: "beta.containers.example.com",
            protocol: "https",
            description: "Worker dedicati, media e automazioni",
            icon: "server",
            order: 1,
            enabled: true,
            probeEnabled: true,
          },
        ],
      },
      {
        id: "grp-storage",
        host: "storage.example.com",
        title: "Storage & Backups",
        description: "Accedi alle console di archiviazione e replica sui singoli host.",
        icon: "hard-drive",
        theme: "emerald",
        enabled: true,
        createdAt: now,
        updatedAt: now,
        destinations: [
          {
            id: "dst-storage-primary",
            label: "Vault Primary",
            targetHost: "primary.storage.example.com",
            protocol: "https",
            description: "Archivio principale ad alta disponibilità",
            icon: "database",
            order: 0,
            enabled: true,
            probeEnabled: true,
          },
          {
            id: "dst-storage-archive",
            label: "Offsite Archive",
            targetHost: "archive.storage.example.com",
            protocol: "https",
            description: "Replica remota per snapshot cifrati",
            icon: "shield",
            order: 1,
            enabled: true,
            probeEnabled: true,
          },
        ],
      },
    ],
  };
}
