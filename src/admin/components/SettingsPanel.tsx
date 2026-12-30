import { useState, type FormEvent } from "react";
import { Plus, ShieldCheck, X } from "lucide-react";
import type { AppSettings, FallbackMode, Locale, SelectorGroup } from "../../shared/types";
import {
  isValidDomainPattern,
  normalizeDomainPattern,
  validateSettingsInput,
} from "../../shared/validation";
import { ApiError, type AdminMeta } from "../api";

interface SettingsPanelProps {
  settings: AppSettings;
  groups: SelectorGroup[];
  meta: AdminMeta;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
}

export function SettingsPanel({ settings, groups, meta, onSave }: SettingsPanelProps) {
  const [allowedDomains, setAllowedDomains] = useState<string[]>(settings.allowedDomains);
  const [domainDraft, setDomainDraft] = useState("");
  const [domainError, setDomainError] = useState("");
  const [probeEnabled, setProbeEnabled] = useState(settings.probeEnabled);
  const [probeTimeoutMs, setProbeTimeoutMs] = useState(String(settings.probeTimeoutMs));
  const [probeCacheSec, setProbeCacheSec] = useState(
    String(Math.round(settings.probeCacheTtlMs / 1000)),
  );
  const [locale, setLocale] = useState<Locale>(settings.locale);
  const [fallbackMode, setFallbackMode] = useState<FallbackMode>(settings.fallbackMode);
  const [fallbackGroupId, setFallbackGroupId] = useState<string>(settings.fallbackGroupId ?? "");
  const [fallbackRedirectUrl, setFallbackRedirectUrl] = useState<string>(
    settings.fallbackRedirectUrl ?? "",
  );
  const [autoRedirectSingle, setAutoRedirectSingle] = useState<boolean>(
    settings.autoRedirectSingle,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const handleAddDomain = () => {
    const normalized = normalizeDomainPattern(domainDraft);
    if (!normalized) {
      setDomainError("Inserisci un pattern di dominio (es. *.example.com).");
      return;
    }
    if (!isValidDomainPattern(normalized)) {
      setDomainError("Pattern non valido. Usa es. *.example.com oppure example.com.");
      return;
    }
    if (allowedDomains.includes(normalized)) {
      setDomainError(`Il pattern "${normalized}" è già presente.`);
      return;
    }
    setAllowedDomains((prev) => [...prev, normalized]);
    setDomainDraft("");
    setDomainError("");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const patch: Partial<AppSettings> = {
      allowedDomains,
      probeEnabled,
      probeTimeoutMs: Number(probeTimeoutMs),
      probeCacheTtlMs: Number(probeCacheSec) * 1000,
      locale,
      fallbackMode,
      fallbackGroupId: fallbackMode === "group" ? fallbackGroupId || null : null,
      fallbackRedirectUrl: fallbackRedirectUrl.trim(),
      autoRedirectSingle,
    };

    const validation = validateSettingsInput(patch, groups);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      await onSave(patch);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.errors).length > 0) {
        setErrors(err.errors);
      } else {
        setErrors({
          form:
            err instanceof Error ? err.message : "Errore durante il salvataggio delle impostazioni.",
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const adminModeLabel =
    meta.adminMode === "dedicated-port"
      ? "Porta admin dedicata (isolata dal traffico pubblico)"
      : meta.adminMode === "dedicated-host"
        ? `Host admin dedicato (${meta.adminHosts.join(", ")})`
        : "Accesso aperto su qualsiasi host (consigliato solo dietro SSO)";

  return (
    <div>
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Impostazioni globali</h1>
          <p className="workspace-subtitle">
            Domini consentiti, probe di raggiungibilità e stato sicurezza admin
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Protezione pannello admin</h2>
            <p className="panel-desc">
              L'autenticazione è delegata al reverse proxy SSO (es. Pangolin, Authelia, Authentik).
            </p>
          </div>
          <span className="badge badge-ok">
            <ShieldCheck size={14} />
            SSO reverse proxy
          </span>
        </div>
        <div className="alert-banner" style={{ marginBottom: 0 }}>
          <div>
            <strong>Modalità attiva:</strong> {adminModeLabel}
          </div>
          {meta.adminUser && (
            <div style={{ marginTop: 4 }}>
              <strong>Identità inoltrata dal proxy:</strong>{" "}
              <span style={{ fontFamily: "var(--font-mono)" }}>{meta.adminUser}</span>
            </div>
          )}
        </div>
      </div>

      <form className="panel" onSubmit={handleSubmit} noValidate>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Domini consentiti e validazione</h2>
            <p className="panel-desc">
              Limita quali sottodomini principali e target possono essere registrati.
            </p>
          </div>
        </div>

        {errors.form && <div className="alert-banner alert-banner--error">{errors.form}</div>}

        <div className="form-field" style={{ marginBottom: 20 }}>
          <span className="field-label">Pattern domini autorizzati</span>
          {allowedDomains.length > 0 ? (
            <div className="domain-chip-list">
              {allowedDomains.map((pattern) => (
                <span key={pattern} className="domain-chip">
                  <span>{pattern}</span>
                  <button
                    type="button"
                    className="domain-chip-remove"
                    onClick={() =>
                      setAllowedDomains((prev) => prev.filter((item) => item !== pattern))
                    }
                    aria-label={`Rimuovi ${pattern}`}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <div className="alert-banner" style={{ marginBottom: 10 }}>
              Nessun filtro dominio attivo: qualsiasi hostname valido sarà accettato. Aggiungi almeno
              un pattern come <code style={{ fontFamily: "var(--font-mono)" }}>*.example.com</code>{" "}
              per restringere i domini consentiti.
            </div>
          )}

          <div className="domain-add-row">
            <input
              className={`field-input field-input--mono ${domainError || errors.allowedDomains ? "has-error" : ""}`}
              value={domainDraft}
              onChange={(e) => {
                setDomainDraft(e.target.value);
                if (domainError) setDomainError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddDomain();
                }
              }}
              placeholder="Es. *.example.com"
            />
            <button type="button" className="btn" onClick={handleAddDomain}>
              <Plus size={15} />
              Aggiungi
            </button>
          </div>
          {(domainError || errors.allowedDomains) && (
            <span className="field-error">{domainError || errors.allowedDomains}</span>
          )}
        </div>

        <div className="form-grid">
          <div className="form-field form-field--full">
            <div className="switch-row">
              <div>
                <div style={{ fontSize: "0.88rem", fontWeight: 500 }}>
                  Abilita probe online/offline sulle card pubbliche
                </div>
                <div className="field-hint">
                  Verifica asincrona lato server con timeout breve e cache in memoria: non blocca mai
                  il caricamento della pagina.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={probeEnabled}
                className="switch-btn"
                onClick={() => setProbeEnabled((v) => !v)}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="probe-timeout">
              Timeout probe (ms)
            </label>
            <input
              id="probe-timeout"
              type="number"
              min={300}
              max={5000}
              step={100}
              className={`field-input field-input--mono ${errors.probeTimeoutMs ? "has-error" : ""}`}
              value={probeTimeoutMs}
              onChange={(e) => setProbeTimeoutMs(e.target.value)}
            />
            {errors.probeTimeoutMs ? (
              <span className="field-error">{errors.probeTimeoutMs}</span>
            ) : (
              <span className="field-hint">Consigliato: 1200–2000 ms.</span>
            )}
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="probe-cache">
              Cache stato (secondi)
            </label>
            <input
              id="probe-cache"
              type="number"
              min={5}
              max={300}
              step={5}
              className={`field-input field-input--mono ${errors.probeCacheTtlMs ? "has-error" : ""}`}
              value={probeCacheSec}
              onChange={(e) => setProbeCacheSec(e.target.value)}
            />
            {errors.probeCacheTtlMs ? (
              <span className="field-error">{errors.probeCacheTtlMs}</span>
            ) : (
              <span className="field-hint">Riduce le richieste verso i servizi target.</span>
            )}
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="settings-locale">
              Lingua pagine selettore
            </label>
            <select
              id="settings-locale"
              className="field-select"
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
            >
              <option value="it">Italiano</option>
              <option value="en">English</option>
            </select>
          </div>

          <div className="form-field form-field--full">
            <div className="switch-row">
              <div>
                <div style={{ fontSize: "0.88rem", fontWeight: 500 }}>
                  Redirect automatico con una sola destinazione attiva
                </div>
                <div className="field-hint">
                  Se un gruppo ha una sola destinazione abilitata, reindirizza subito (HTTP 302)
                  senza mostrare la pagina di scelta.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoRedirectSingle}
                className="switch-btn"
                onClick={() => setAutoRedirectSingle((v) => !v)}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </div>

          <div className="form-field form-field--full" style={{ marginTop: 8 }}>
            <span className="field-label">
              Fallback per host senza corrispondenza
            </span>
            <span className="field-hint" style={{ marginBottom: 4 }}>
              Scegli cosa succede quando una richiesta arriva a Doorway da un dominio non associato
              ad alcun gruppo selettore.
            </span>
            <div className="fallback-options" role="radiogroup" aria-label="Modalità fallback">
              <button
                type="button"
                role="radio"
                aria-checked={fallbackMode === "not_found"}
                className={`fallback-option-btn ${fallbackMode === "not_found" ? "is-selected" : ""}`}
                onClick={() => {
                  setFallbackMode("not_found");
                  setErrors((p) => ({ ...p, fallbackGroupId: "", fallbackRedirectUrl: "" }));
                }}
              >
                <span className="fallback-option-title">Pagina 404 curata</span>
                <span className="fallback-option-desc">
                  Mostra una pagina 404 pulita senza stack trace o dettagli interni.
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={fallbackMode === "group"}
                className={`fallback-option-btn ${fallbackMode === "group" ? "is-selected" : ""}`}
                onClick={() => {
                  setFallbackMode("group");
                  setErrors((p) => ({ ...p, fallbackRedirectUrl: "" }));
                }}
              >
                <span className="fallback-option-title">Gruppo selettore</span>
                <span className="fallback-option-desc">
                  Mostra un selettore predefinito tra quelli configurati.
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={fallbackMode === "redirect"}
                className={`fallback-option-btn ${fallbackMode === "redirect" ? "is-selected" : ""}`}
                onClick={() => {
                  setFallbackMode("redirect");
                  setErrors((p) => ({ ...p, fallbackGroupId: "" }));
                }}
              >
                <span className="fallback-option-title">Redirect a URL</span>
                <span className="fallback-option-desc">
                  Reindirizza (HTTP 302) verso una home o dashboard esterna.
                </span>
              </button>
            </div>
          </div>

          {fallbackMode === "group" && (
            <div className="form-field form-field--full">
              <label className="field-label" htmlFor="fallback-group">
                Gruppo selettore di fallback
              </label>
              <select
                id="fallback-group"
                className={`field-select ${errors.fallbackGroupId ? "has-error" : ""}`}
                value={fallbackGroupId}
                onChange={(e) => {
                  setFallbackGroupId(e.target.value);
                  if (errors.fallbackGroupId) setErrors((p) => ({ ...p, fallbackGroupId: "" }));
                }}
              >
                <option value="">Seleziona un gruppo…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} ({g.host}){!g.enabled ? " — disattivato" : ""}
                  </option>
                ))}
              </select>
              {errors.fallbackGroupId ? (
                <span className="field-error">{errors.fallbackGroupId}</span>
              ) : (
                <span className="field-hint">
                  Se il gruppo viene disattivato o resta senza destinazioni attive, verrà mostrata la
                  pagina 404.
                </span>
              )}
            </div>
          )}

          {fallbackMode === "redirect" && (
            <div className="form-field form-field--full">
              <label className="field-label" htmlFor="fallback-redirect-url">
                URL di redirect fallback
              </label>
              <input
                id="fallback-redirect-url"
                className={`field-input field-input--mono ${errors.fallbackRedirectUrl ? "has-error" : ""}`}
                value={fallbackRedirectUrl}
                onChange={(e) => {
                  setFallbackRedirectUrl(e.target.value);
                  if (errors.fallbackRedirectUrl) {
                    setErrors((p) => ({ ...p, fallbackRedirectUrl: "" }));
                  }
                }}
                placeholder="Es. https://example.com"
              />
              {errors.fallbackRedirectUrl ? (
                <span className="field-error">{errors.fallbackRedirectUrl}</span>
              ) : (
                <span className="field-hint">
                  I loop verso lo stesso hostname richiesto vengono bloccati automaticamente.
                </span>
              )}
            </div>
          )}
        </div>

        <div className="form-actions-bar">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Salvataggio…" : "Salva impostazioni"}
          </button>
        </div>
      </form>
    </div>
  );
}
