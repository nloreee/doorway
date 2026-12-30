import { describe, expect, it } from "vitest";
import {
  extractHostFromHeader,
  isValidDomainPattern,
  isValidHostname,
  matchesAllowedDomains,
  validateDestinationInput,
  validateGroupInput,
  validateSettingsInput,
} from "../src/shared/validation.js";
import type { SelectorGroup } from "../src/shared/types.js";

const sampleGroup: SelectorGroup = {
  id: "grp-1",
  host: "metrics.example.com",
  title: "System Telemetry",
  description: "Pick a node",
  icon: "activity",
  theme: "cobalt",
  enabled: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  destinations: [
    {
      id: "dst-1",
      label: "Node A",
      targetHost: "host-a.metrics.example.com",
      protocol: "https",
      description: "",
      icon: "server",
      order: 0,
      enabled: true,
      probeEnabled: true,
    },
  ],
};

describe("hostname & header normalization", () => {
  it("extracts host cleanly from Host and X-Forwarded-Host headers", () => {
    expect(extractHostFromHeader("Metrics.Example.COM:443")).toBe("metrics.example.com");
    expect(extractHostFromHeader("service.example.com, proxy.internal")).toBe("service.example.com");
    expect(extractHostFromHeader("  metrics.example.com.  ")).toBe("metrics.example.com");
    expect(extractHostFromHeader(undefined)).toBe("");
  });

  it("validates RFC 1123 FQDNs and rejects malformed inputs", () => {
    expect(isValidHostname("service.example.com")).toBe(true);
    expect(isValidHostname("host-a.service.example.com")).toBe(true);
    expect(isValidHostname("a1.b2-c3.example.org")).toBe(true);

    expect(isValidHostname("")).toBe(false);
    expect(isValidHostname("localhost")).toBe(false);
    expect(isValidHostname("https://service.example.com")).toBe(false);
    expect(isValidHostname("service.example.com/path")).toBe(false);
    expect(isValidHostname("service.example.com:8080")).toBe(false);
    expect(isValidHostname("-bad.example.com")).toBe(false);
    expect(isValidHostname("bad-.example.com")).toBe(false);
    expect(isValidHostname("bad..example.com")).toBe(false);
    expect(isValidHostname("192.168.1.10")).toBe(false);
    expect(isValidHostname("has space.example.com")).toBe(false);
  });

  it("validates and matches allowed domain patterns accurately", () => {
    expect(isValidDomainPattern("*.example.com")).toBe(true);
    expect(isValidDomainPattern("example.org")).toBe(true);
    expect(isValidDomainPattern("*")).toBe(false);
    expect(isValidDomainPattern("*.localhost")).toBe(false);

    const patterns = ["*.example.com", "portal.example.org"];
    expect(matchesAllowedDomains("metrics.example.com", patterns)).toBe(true);
    expect(matchesAllowedDomains("host-a.metrics.example.com", patterns)).toBe(true);
    expect(matchesAllowedDomains("portal.example.org", patterns)).toBe(true);

    expect(matchesAllowedDomains("example.com", patterns)).toBe(false);
    expect(matchesAllowedDomains("evil-example.com", patterns)).toBe(false);
    expect(matchesAllowedDomains("other.example.org", patterns)).toBe(false);
    expect(matchesAllowedDomains("anything.example.net", [])).toBe(true);
  });
});

describe("group & destination validation", () => {
  it("rejects duplicate group hosts and disallowed domains", () => {
    const dup = validateGroupInput(
      { host: "METRICS.example.com", title: "Duplicate" },
      [sampleGroup],
      ["*.example.com"],
    );
    expect(dup.ok).toBe(false);
    expect(dup.errors.host).toContain("Esiste già");

    const disallowed = validateGroupInput(
      { host: "metrics.otherdomain.net", title: "Other" },
      [sampleGroup],
      ["*.example.com"],
    );
    expect(disallowed.ok).toBe(false);
    expect(disallowed.errors.host).toContain("Dominio non consentito");
  });

  it("prevents editing group host to match one of its destinations", () => {
    const res = validateGroupInput(
      { host: "host-a.metrics.example.com", title: "System Telemetry" },
      [sampleGroup],
      ["*.example.com"],
      sampleGroup.id,
    );
    expect(res.ok).toBe(false);
    expect(res.errors.host).toContain("non può coincidere");
  });

  it("rejects targetHost equal to group host and duplicate targets", () => {
    const selfTarget = validateDestinationInput(
      { label: "Loop", targetHost: "metrics.example.com" },
      sampleGroup,
      ["*.example.com"],
    );
    expect(selfTarget.ok).toBe(false);
    expect(selfTarget.errors.targetHost).toContain("non può essere uguale");

    const dupTarget = validateDestinationInput(
      { label: "Duplicate", targetHost: "HOST-A.metrics.example.com" },
      sampleGroup,
      ["*.example.com"],
    );
    expect(dupTarget.ok).toBe(false);
    expect(dupTarget.errors.targetHost).toContain("già presente");

    const valid = validateDestinationInput(
      { label: "Node B", targetHost: "host-b.metrics.example.com", protocol: "https" },
      sampleGroup,
      ["*.example.com"],
    );
    expect(valid.ok).toBe(true);
  });

  it("validates global settings", () => {
    expect(
      validateSettingsInput({
        allowedDomains: ["*.example.com", "example.org"],
        probeTimeoutMs: 1500,
        probeCacheTtlMs: 30000,
        locale: "it",
      }).ok,
    ).toBe(true);

    const bad = validateSettingsInput({
      allowedDomains: ["not-valid"],
      probeTimeoutMs: 50,
      probeCacheTtlMs: 1000,
      fallbackMode: "redirect",
      fallbackRedirectUrl: "javascript:alert(1)",
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.allowedDomains).toBeTruthy();
    expect(bad.errors.probeTimeoutMs).toBeTruthy();
    expect(bad.errors.probeCacheTtlMs).toBeTruthy();
    expect(bad.errors.fallbackRedirectUrl).toBeTruthy();

    const missingGroup = validateSettingsInput(
      { fallbackMode: "group", fallbackGroupId: null },
      [sampleGroup],
    );
    expect(missingGroup.ok).toBe(false);
    expect(missingGroup.errors.fallbackGroupId).toBeTruthy();

    const okRedirect = validateSettingsInput({
      fallbackMode: "redirect",
      fallbackRedirectUrl: "https://portal.example.com/home",
    });
    expect(okRedirect.ok).toBe(true);
  });
});
