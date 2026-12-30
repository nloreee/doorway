import { renderIconSvg } from "../shared/icons.js";
import { getTheme } from "../shared/themes.js";
import type { Destination, Locale, SelectorGroup } from "../shared/types.js";
import { sortDestinations } from "../shared/validation.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const COPY = {
  it: {
    skipToList: "Vai alle destinazioni",
    checking: "Verifica…",
    online: "Online",
    offline: "Offline",
    unknown: "Non verificato",
    refreshStatus: "Aggiorna stato",
    clickHint: "Seleziona un host per aprire il servizio",
    previewBanner: "Modalità anteprima — i link si aprono in una nuova scheda",
    notFoundCode: "404 · Host non trovato",
    notFoundTitle: "Nessun selettore configurato",
    notFoundDesc:
      "Questo indirizzo non corrisponde ad alcun gruppo selettore attivo. Verifica l'hostname o aggiungi il gruppo dal pannello di amministrazione.",
    emptyCode: "404 · Gruppo senza destinazioni",
    emptyTitle: "Nessuna destinazione disponibile",
    emptyDesc:
      "Il gruppo selettore esiste, ma al momento non contiene destinazioni abilitate. Attiva almeno un host dal pannello di amministrazione.",
    hostLabel: "Host richiesto",
  },
  en: {
    skipToList: "Skip to destinations",
    checking: "Checking…",
    online: "Online",
    offline: "Offline",
    unknown: "Unverified",
    refreshStatus: "Refresh status",
    clickHint: "Select a host to open the service",
    previewBanner: "Preview mode — links open in a new tab",
    notFoundCode: "404 · Host not found",
    notFoundTitle: "No selector configured",
    notFoundDesc:
      "This address does not match any active selector group. Check the hostname or configure it from the admin panel.",
    emptyCode: "404 · Empty group",
    emptyTitle: "No active destinations",
    emptyDesc:
      "This selector group exists, but it currently has no enabled destinations. Enable at least one host from the admin panel.",
    hostLabel: "Requested host",
  },
} as const;

export interface RenderSelectorOptions {
  locale: Locale;
  probeEnabled: boolean;
  previewMode?: boolean;
}

export function renderSelectorPage(
  group: SelectorGroup,
  options: RenderSelectorOptions,
): string {
  const t = COPY[options.locale] ?? COPY.it;
  const theme = getTheme(group.theme);
  const activeDestinations: Destination[] = sortDestinations(group.destinations).filter(
    (d) => d.enabled,
  );
  const showProbeUi =
    options.probeEnabled && activeDestinations.some((d) => d.probeEnabled);

  const cardsHtml = activeDestinations
    .map((dest) => {
      const href = `${dest.protocol}://${dest.targetHost}`;
      const targetAttr = options.previewMode
        ? ` target="_blank" rel="noopener noreferrer"`
        : "";
      const initialStatus =
        options.previewMode && dest.probeEnabled
          ? "online"
          : showProbeUi && dest.probeEnabled
            ? "checking"
            : null;
      const initialLabel =
        initialStatus === "online"
          ? t.online
          : initialStatus === "checking"
            ? t.checking
            : "";

      const statusBadge = initialStatus
        ? `<span class="status-pill" data-dest-id="${escapeHtml(dest.id)}" data-status="${initialStatus}" aria-live="polite"><span class="status-dot" aria-hidden="true"></span><span class="status-text">${escapeHtml(initialLabel)}</span></span>`
        : "";

      const descHtml = dest.description
        ? `<p class="dest-desc">${escapeHtml(dest.description)}</p>`
        : "";

      return `<a class="dest-card" href="${escapeHtml(href)}"${targetAttr}>
        <div>
          <div class="dest-card-top">
            <span class="dest-icon-socket">${renderIconSvg(dest.icon, "icon")}</span>
            ${statusBadge}
          </div>
          <div class="dest-card-body">
            <h2 class="dest-label">${escapeHtml(dest.label)}</h2>
            ${descHtml}
          </div>
        </div>
        <div class="dest-card-footer">
          <span class="dest-host">${escapeHtml(dest.targetHost)}</span>
          <svg class="dest-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
        </div>
      </a>`;
    })
    .join("\n");

  const gridClass =
    activeDestinations.length === 1 ? "dest-grid dest-grid--single" : "dest-grid";

  const probeScript =
    showProbeUi && !options.previewMode
      ? `<script>
(function(){
  var labels = {
    online: ${JSON.stringify(t.online)},
    offline: ${JSON.stringify(t.offline)},
    unknown: ${JSON.stringify(t.unknown)},
    checking: ${JSON.stringify(t.checking)}
  };
  function applyStatuses(list){
    if (!Array.isArray(list)) return;
    list.forEach(function(item){
      var el = document.querySelector('[data-dest-id="' + CSS.escape(item.id) + '"]');
      if (!el) return;
      var st = item.status === 'online' || item.status === 'offline' ? item.status : 'unknown';
      el.setAttribute('data-status', st);
      var txt = el.querySelector('.status-text');
      if (txt) txt.textContent = labels[st] || labels.unknown;
    });
  }
  function loadStatus(force){
    var url = '/api/public/status' + (force ? '?refresh=1' : '');
    fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      .then(function(r){ return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function(data){
        if (data && data.statuses) {
          applyStatuses(data.statuses);
        } else {
          throw new Error('Invalid response');
        }
      })
      .catch(function(){
        document.querySelectorAll('.status-pill[data-status="checking"]').forEach(function(el){
          el.setAttribute('data-status', 'unknown');
          var txt = el.querySelector('.status-text');
          if (txt) txt.textContent = labels.unknown;
        });
      });
  }
  document.addEventListener('DOMContentLoaded', function(){
    loadStatus(false);
    var btn = document.getElementById('refresh-status-btn');
    if (btn) {
      btn.addEventListener('click', function(){
        document.querySelectorAll('.status-pill').forEach(function(el){
          el.setAttribute('data-status', 'checking');
          var txt = el.querySelector('.status-text');
          if (txt) txt.textContent = labels.checking;
        });
        loadStatus(true);
      });
    }
  });
})();
</script>`
      : "";

  const refreshBtn =
    showProbeUi && !options.previewMode
      ? `<button type="button" id="refresh-status-btn" class="selector-refresh-btn">${escapeHtml(t.refreshStatus)}</button>`
      : "";

  const footerText = options.previewMode ? t.previewBanner : t.clickHint;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(options.locale)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="dark">
  <title>${escapeHtml(group.title)} — ${escapeHtml(group.host)}</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/assets/styles/tokens.css">
  <link rel="stylesheet" href="/assets/styles/selector.css">
  <style>
    :root {
      --theme-accent: ${theme.accent};
      --theme-soft: ${theme.accentSoft};
      --theme-border: ${theme.accentBorder};
      --theme-glow: ${theme.glow};
    }
  </style>
</head>
<body class="selector-body">
  <a class="skip-link" href="#destinations">${escapeHtml(t.skipToList)}</a>
  <div class="selector-backdrop" aria-hidden="true"></div>
  <main class="selector-shell">
    <header class="selector-header">
      <div class="selector-header-row">
        <div class="selector-emblem">${renderIconSvg(group.icon, "icon")}</div>
        <div class="selector-heading-block">
          <h1 class="selector-title">${escapeHtml(group.title)}</h1>
          <div class="selector-host-pill">
            <span class="selector-host-dot" aria-hidden="true"></span>
            <span>${escapeHtml(group.host)}</span>
          </div>
        </div>
      </div>
      ${group.description ? `<p class="selector-description">${escapeHtml(group.description)}</p>` : ""}
    </header>

    <section id="destinations" class="${gridClass}" aria-label="${escapeHtml(group.title)}">
      ${cardsHtml}
    </section>

    <footer class="selector-footer">
      <span>${escapeHtml(footerText)}</span>
      ${refreshBtn}
    </footer>
  </main>
  ${probeScript}
</body>
</html>`;
}

export function renderNotFoundPage(
  reason: "unknown-host" | "empty-group" | "not-found",
  requestedHost: string,
  locale: Locale = "it",
): string {
  const t = COPY[locale] ?? COPY.it;
  const isEmpty = reason === "empty-group";
  const code = isEmpty ? t.emptyCode : t.notFoundCode;
  const title = isEmpty ? t.emptyTitle : t.notFoundTitle;
  const desc = isEmpty ? t.emptyDesc : t.notFoundDesc;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="dark">
  <title>404 — ${escapeHtml(title)}</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/assets/styles/tokens.css">
  <link rel="stylesheet" href="/assets/styles/selector.css">
</head>
<body class="selector-body">
  <div class="selector-backdrop" aria-hidden="true"></div>
  <main class="selector-shell">
    <section class="not-found-panel" role="main">
      <div class="not-found-badge">${escapeHtml(code)}</div>
      <h1 class="not-found-title">${escapeHtml(title)}</h1>
      <p class="not-found-text">${escapeHtml(desc)}</p>
      ${
        requestedHost
          ? `<div class="not-found-host">${escapeHtml(t.hostLabel)}: ${escapeHtml(requestedHost)}</div>`
          : ""
      }
    </section>
  </main>
</body>
</html>`;
}
