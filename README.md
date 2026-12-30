# Doorway

**Doorway** is a lightweight, self-hosted host selector and link portal for multi-host services.

Instead of deploying a separate landing page for every service that runs across multiple nodes, a single Doorway instance resolves the incoming `Host` (or `X-Forwarded-Host`) header and serves a dedicated, keyboard-accessible destination picker for that service.

For example, visiting `metrics.example.com` presents clickable destination cards for `host-a.metrics.example.com` and `host-b.metrics.example.com`. Tomorrow, adding `containers.example.com` or `storage.example.com` requires only a new entry in the Admin panel — zero code changes and zero redeploys.

## Features

- **Single deployment, unlimited selectors:** Resolves selector groups dynamically from the `Host` header.
- **Explicit navigation only:** Real `<a href>` cards with keyboard focus support — no automatic redirects.
- **Non-blocking reachability badges:** Optional server-side HTTP probes with short timeouts, in-memory TTL caching, SSRF guards, and zero information leakage.
- **Full Admin UI:** Create, edit, reorder, enable/disable (without deleting), and live-preview selector groups in Desktop and Mobile viewports.
- **Reverse-proxy SSO ready:** No duplicate login screen. Isolate `/admin` on a dedicated `ADMIN_HOST` or internal `ADMIN_PORT` behind your existing SSO proxy (Authelia, Authentik, Pangolin, Cloudflare Access, etc.).
- **Backup-friendly storage:** Versionable, human-readable JSON file (`doorway.json`) with atomic writes and zero native database dependencies.
- **Zero external dependencies at runtime:** Self-hosted fonts, inline SVG icons, strict CSP headers, no analytics, no trackers, no sound effects.

## Screenshots

| Public Selector (Desktop) | Public Selector (Mobile) |
| --- | --- |
| ![Selector Desktop](docs/screenshots/selector-desktop.png) | ![Selector Mobile](docs/screenshots/selector-mobile.png) |

| Admin Panel (Desktop) | Admin Panel (Mobile) |
| --- | --- |
| ![Admin Desktop](docs/screenshots/admin-desktop.png) | ![Admin Mobile](docs/screenshots/admin-mobile.png) |

## Quick Start (Docker)

1. Clone the repository and create a `data/` directory:

```bash
git clone https://github.com/your-org/doorway.git
cd doorway
mkdir -p data
```

2. Review `docker-compose.yml` (or create a `.env` from `.env.example`) and set `DOORWAY_IMAGE`, `ADMIN_HOST`, and `ALLOWED_DOMAINS`:

```yaml
services:
  doorway:
    image: ghcr.io/your-org/doorway:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      ADMIN_HOST: admin.example.com
      ALLOWED_DOMAINS: "*.example.com"
      TRUST_PROXY: "true"
      FALLBACK_MODE: not_found
    volumes:
      - ./data:/app/data
```

3. Start the container:

```bash
docker compose up -d
```

4. Point your reverse proxy:
   - Route `admin.example.com` -> Doorway (`:3000`) **protected by your SSO / authentication middleware**.
   - Route each selector subdomain (e.g. `metrics.example.com`, `containers.example.com`) -> Doorway (`:3000`), preserving the `Host` or `X-Forwarded-Host` header.
   - Route each destination subdomain (e.g. `host-a.metrics.example.com`, `host-b.metrics.example.com`) -> its respective target host.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Main HTTP port serving public selector pages (and admin if `ADMIN_PORT` is unset). |
| `ADMIN_PORT` | *(unset)* | Optional dedicated internal port exclusively for `/admin` and `/api/admin/*`. When set, admin is unreachable on `PORT`. |
| `HOST` | `0.0.0.0` | Network interface to bind. |
| `DATA_FILE` | `./data/doorway.json` | Path to the versionable JSON configuration file. |
| `ADMIN_HOST` | `localhost,127.0.0.1` *(dev)* / *(empty in prod)* | Comma-separated hostnames allowed to access `/admin` and `/api/admin/*`. On all other hosts, admin routes return `404`. |
| `ADMIN_REQUIRE_PROXY_HEADER` | `false` | When `true`, requires a non-empty identity header from `ADMIN_TRUSTED_HEADERS` on admin requests. |
| `ADMIN_TRUSTED_HEADERS` | `x-auth-user,remote-user,...` | Comma-separated SSO proxy identity headers recognized by the admin panel. |
| `TRUST_PROXY` | `true` | Uses `X-Forwarded-Host` when present to resolve the requested selector host. |
| `ALLOWED_DOMAINS` | *(empty)* | Initial comma-separated domain allowlist patterns (e.g. `*.example.com,example.org`). Editable from Admin Settings. |
| `PROBE_ENABLED` | `true` | Enables asynchronous reachability checks for enabled destinations. |
| `PROBE_TIMEOUT_MS` | `1500` | Per-destination probe timeout in milliseconds (`300`–`5000`). |
| `PROBE_CACHE_TTL_MS` | `30000` | Cache TTL for probe results in milliseconds (`5000`–`300000`). |
| `PROBE_ALLOW_PRIVATE_IPS` | `false` | Blocks probing loopback/private IPs by default (SSRF protection). Set `true` only for split-horizon LAN DNS. |
| `DEFAULT_LOCALE` | `it` | Selector page language (`it` or `en`). |
| `AUTO_REDIRECT_SINGLE` | `true` | Automatically redirects (`HTTP 302`) when a group has only one enabled destination (toggleable in Admin Settings). |
| `FALLBACK_MODE` | `not_found` | Behavior when no group matches the incoming `Host` header: `not_found`, `group`, or `redirect` (editable in Admin Settings). |
| `FALLBACK_REDIRECT_URL` | *(empty)* | Target URL when `FALLBACK_MODE=redirect` (e.g. `https://example.com`). |
| `SEED_DEMO` | `false` | Seeds generic `*.example.com` sample groups on first startup if `DATA_FILE` does not exist. |

## Security Model for Admin Access

> [!IMPORTANT]
> **Doorway has no built-in authentication for the admin panel.** Anyone who can reach `ADMIN_HOST` (or `ADMIN_PORT`) can view and modify all selector groups and settings. **Never expose the admin host or port directly to the public internet** — always place it behind an SSO reverse proxy (e.g. Authelia, Authentik, Pangolin, Cloudflare Access) or restrict it to a private network/VPN.

Instead of duplicating a username/password login system, Doorway provides isolation controls designed for reverse-proxy SSO setups:

1. **Host isolation (`ADMIN_HOST`):** `/admin` and `/api/admin/*` respond **only** when the request matches `ADMIN_HOST`. Any request to `/admin` on a selector subdomain (e.g. `metrics.example.com/admin`) returns a clean `404`.
2. **Optional port isolation (`ADMIN_PORT`):** Bind admin to a separate internal port (e.g. `3001`) so public reverse-proxy upstreams pointing to `:3000` physically cannot reach admin endpoints.
3. **Optional proxy header check (`ADMIN_REQUIRE_PROXY_HEADER=true`):** Rejects admin requests with `401` unless a non-empty identity header from `ADMIN_TRUSTED_HEADERS` is forwarded by your SSO proxy.
4. **Fail-closed in production:** When `NODE_ENV=production` and neither `ADMIN_HOST` nor `ADMIN_PORT` is configured, admin endpoints return `403`.

## Local Development

```bash
npm install
npm run build:fonts
SEED_DEMO=true npm run dev
```

In a second terminal (optional hot-reload for Admin UI):

```bash
npm run dev:admin
```

Run automated tests:

```bash
npm test
```

## License

Licensed under the [MIT License](LICENSE).
