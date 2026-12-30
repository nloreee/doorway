import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Compass,
  Eye,
  Menu,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { ICON_IDS, ICONS } from "../shared/icons";
import { getTheme, THEME_IDS, THEMES } from "../shared/themes";
import type {
  AppSettings,
  Destination,
  IconId,
  SelectorGroup,
  ThemeId,
} from "../shared/types";
import { sortDestinations, validateGroupInput } from "../shared/validation";
import { adminApi, ApiError, type AdminMeta } from "./api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DestinationModal } from "./components/DestinationModal";
import { PreviewModal } from "./components/PreviewModal";
import { SettingsPanel } from "./components/SettingsPanel";
import { SvgIcon } from "./components/SvgIcon";

type ActiveView =
  | { kind: "group"; groupId: string }
  | { kind: "new-group" }
  | { kind: "settings" };

interface ToastState {
  kind: "ok" | "error";
  message: string;
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groups, setGroups] = useState<SelectorGroup[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [meta, setMeta] = useState<AdminMeta | null>(null);
  const [view, setView] = useState<ActiveView>({ kind: "settings" });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Group editor form state
  const [host, setHost] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState<IconId>("server");
  const [theme, setTheme] = useState<ThemeId>("cobalt");
  const [enabled, setEnabled] = useState(true);
  const [groupErrors, setGroupErrors] = useState<Record<string, string>>({});
  const [savingGroup, setSavingGroup] = useState(false);

  // Modals & confirmations
  const [destModal, setDestModal] = useState<{
    open: boolean;
    destination: Destination | null;
  }>({ open: false, destination: null });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [confirmState, setConfirmState] = useState<
    | { kind: "group"; group: SelectorGroup }
    | { kind: "destination"; group: SelectorGroup; destination: Destination }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((kind: "ok" | "error", message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const hydrateGroupForm = useCallback((group: SelectorGroup | null) => {
    if (!group) {
      setHost("");
      setTitle("");
      setDescription("");
      setIcon("activity");
      setTheme("cobalt");
      setEnabled(true);
      setGroupErrors({});
      return;
    }
    setHost(group.host);
    setTitle(group.title);
    setDescription(group.description);
    setIcon(group.icon);
    setTheme(group.theme);
    setEnabled(group.enabled);
    setGroupErrors({});
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await adminApi.bootstrap();
      setGroups(data.groups);
      setSettings(data.settings);
      setMeta(data.meta);
      if (data.groups.length > 0) {
        const first = data.groups[0]!;
        setView({ kind: "group", groupId: first.id });
        hydrateGroupForm(first);
      } else {
        setView({ kind: "new-group" });
        hydrateGroupForm(null);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Impossibile caricare la configurazione admin.",
      );
    } finally {
      setLoading(false);
    }
  }, [hydrateGroupForm]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const activeGroup =
    view.kind === "group" ? groups.find((g) => g.id === view.groupId) ?? null : null;

  const selectGroup = (group: SelectorGroup) => {
    setView({ kind: "group", groupId: group.id });
    hydrateGroupForm(group);
    setMobileMenuOpen(false);
  };

  const startNewGroup = () => {
    setView({ kind: "new-group" });
    hydrateGroupForm(null);
    setMobileMenuOpen(false);
  };

  const openSettings = () => {
    setView({ kind: "settings" });
    setMobileMenuOpen(false);
  };

  const handleSaveGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;

    const editingId = activeGroup?.id;
    const validation = validateGroupInput(
      { host, title, description, icon, theme, enabled },
      groups,
      settings.allowedDomains,
      editingId,
    );
    if (!validation.ok) {
      setGroupErrors(validation.errors);
      return;
    }

    setGroupErrors({});
    setSavingGroup(true);
    try {
      if (editingId) {
        const { group } = await adminApi.updateGroup(editingId, {
          host,
          title,
          description,
          icon,
          theme,
          enabled,
        });
        setGroups((prev) => prev.map((g) => (g.id === group.id ? group : g)));
        hydrateGroupForm(group);
        setPreviewRevision((n) => n + 1);
        showToast("ok", "Gruppo selettore aggiornato.");
      } else {
        const { group } = await adminApi.createGroup({
          host,
          title,
          description,
          icon,
          theme,
          enabled,
        });
        setGroups((prev) => [...prev, group]);
        setView({ kind: "group", groupId: group.id });
        hydrateGroupForm(group);
        showToast("ok", "Nuovo gruppo selettore creato.");
      }
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.errors).length > 0) {
        setGroupErrors(err.errors);
      } else {
        setGroupErrors({
          form: err instanceof Error ? err.message : "Errore durante il salvataggio.",
        });
      }
    } finally {
      setSavingGroup(false);
    }
  };

  const handleToggleDestination = async (group: SelectorGroup, dest: Destination) => {
    try {
      const { destination: updated } = await adminApi.updateDestination(group.id, dest.id, {
        label: dest.label,
        targetHost: dest.targetHost,
        protocol: dest.protocol,
        description: dest.description,
        icon: dest.icon,
        enabled: !dest.enabled,
        probeEnabled: dest.probeEnabled,
      });
      setGroups((prev) =>
        prev.map((g) =>
          g.id === group.id
            ? {
                ...g,
                destinations: g.destinations.map((d) => (d.id === updated.id ? updated : d)),
              }
            : g,
        ),
      );
      setPreviewRevision((n) => n + 1);
      showToast(
        "ok",
        updated.enabled
          ? `"${updated.label}" abilitata sul selettore.`
          : `"${updated.label}" disabilitata e nascosta dal selettore.`,
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Impossibile aggiornare lo stato.",
      );
    }
  };

  const handleReorder = async (group: SelectorGroup, index: number, direction: -1 | 1) => {
    const ordered = sortDestinations(group.destinations);
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= ordered.length) return;

    const swapped = [...ordered];
    const [moved] = swapped.splice(index, 1);
    if (!moved) return;
    swapped.splice(targetIdx, 0, moved);
    const orderedIds = swapped.map((d) => d.id);

    try {
      const { destinations } = await adminApi.reorderDestinations(group.id, orderedIds);
      setGroups((prev) =>
        prev.map((g) => (g.id === group.id ? { ...g, destinations } : g)),
      );
      setPreviewRevision((n) => n + 1);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Impossibile riordinare le destinazioni.",
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmState) return;
    setDeleting(true);
    try {
      if (confirmState.kind === "group") {
        await adminApi.deleteGroup(confirmState.group.id);
        const remaining = groups.filter((g) => g.id !== confirmState.group.id);
        setGroups(remaining);
        if (settings && settings.fallbackGroupId === confirmState.group.id) {
          setSettings({
            ...settings,
            fallbackGroupId: null,
            fallbackMode: settings.fallbackMode === "group" ? "not_found" : settings.fallbackMode,
          });
        }
        if (remaining.length > 0) {
          const next = remaining[0]!;
          setView({ kind: "group", groupId: next.id });
          hydrateGroupForm(next);
        } else {
          setView({ kind: "new-group" });
          hydrateGroupForm(null);
        }
        showToast("ok", `Gruppo "${confirmState.group.title}" eliminato.`);
      } else {
        await adminApi.deleteDestination(
          confirmState.group.id,
          confirmState.destination.id,
        );
        setGroups((prev) =>
          prev.map((g) =>
            g.id === confirmState.group.id
              ? {
                  ...g,
                  destinations: g.destinations.filter(
                    (d) => d.id !== confirmState.destination.id,
                  ),
                }
              : g,
          ),
        );
        setPreviewRevision((n) => n + 1);
        showToast("ok", `Destinazione "${confirmState.destination.label}" eliminata.`);
      }
      setConfirmState(null);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Impossibile completare l'eliminazione.",
      );
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", color: "var(--ink-muted)" }}>
        Caricamento pannello Doorway…
      </div>
    );
  }

  if (loadError || !settings || !meta) {
    return (
      <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24 }}>
        <div className="panel" style={{ maxWidth: 480, width: "100%" }}>
          <h1 className="panel-title" style={{ marginBottom: 8 }}>
            Accesso admin non disponibile
          </h1>
          <p className="panel-desc" style={{ marginBottom: 18 }}>
            {loadError ?? "Errore sconosciuto."}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void loadBootstrap()}>
            Riprova
          </button>
        </div>
      </div>
    );
  }

  const activeTheme = getTheme(theme);
  const sortedDestinations = activeGroup ? sortDestinations(activeGroup.destinations) : [];

  return (
    <>
      <header className="mobile-topbar">
        <div className="brand-mark">
          <div className="brand-emblem">
            <Compass size={18} />
          </div>
          <div>
            <div className="brand-title">Doorway</div>
            <div className="brand-sub">Admin selettori</div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-icon"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label="Apri menu navigazione"
        >
          {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </header>

      <div
        className={`mobile-backdrop ${mobileMenuOpen ? "is-open" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
      />

      <div className="admin-layout">
        <aside className={`admin-sidebar ${mobileMenuOpen ? "is-open" : ""}`}>
          <div className="sidebar-brand">
            <div className="brand-mark">
              <div className="brand-emblem">
                <Compass size={18} />
              </div>
              <div>
                <h1 className="brand-title">Doorway</h1>
                <div className="brand-sub">Gestione selettori host</div>
              </div>
            </div>
          </div>

          <div className="sidebar-actions">
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={startNewGroup}
            >
              <Plus size={16} />
              Nuovo selettore
            </button>
          </div>

          <div className="sidebar-section-label">
            <span>Selettori configurati</span>
            <span style={{ fontFamily: "var(--font-mono)" }}>{groups.length}</span>
          </div>

          <nav className="sidebar-list" aria-label="Gruppi selettore">
            {groups.length === 0 ? (
              <div style={{ padding: "12px 10px", fontSize: "0.82rem", color: "var(--ink-muted)" }}>
                Nessun gruppo ancora configurato.
              </div>
            ) : (
              groups.map((g) => {
                const gTheme = getTheme(g.theme);
                const enabledCount = g.destinations.filter((d) => d.enabled).length;
                const isSelected = view.kind === "group" && view.groupId === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`nav-group-btn ${isSelected ? "is-active" : ""}`}
                    onClick={() => selectGroup(g)}
                  >
                    <span
                      className="nav-group-icon"
                      style={{
                        color: gTheme.accent,
                        borderColor: isSelected ? gTheme.accentBorder : undefined,
                      }}
                    >
                      <SvgIcon id={g.icon} size={17} />
                    </span>
                    <span className="nav-group-meta">
                      <span className="nav-group-title">{g.title}</span>
                      <span className="nav-group-host">{g.host}</span>
                    </span>
                    <span className="nav-group-count" title="Destinazioni attive / totali">
                      {enabledCount}/{g.destinations.length}
                    </span>
                  </button>
                );
              })
            )}
          </nav>

          <div className="sidebar-footer">
            <button
              type="button"
              className={`sidebar-settings-btn ${view.kind === "settings" ? "is-active" : ""}`}
              onClick={openSettings}
            >
              <Settings size={16} />
              <span>Impostazioni e domini</span>
            </button>
            {meta.adminUser && (
              <div className="proxy-user-pill" title="Sessione autenticata via reverse proxy SSO">
                <span className="proxy-user-dot" />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {meta.adminUser}
                </span>
              </div>
            )}
          </div>
        </aside>

        <main className="admin-main">
          {view.kind === "settings" ? (
            <SettingsPanel
              settings={settings}
              groups={groups}
              meta={meta}
              onSave={async (patch) => {
                const { settings: updated } = await adminApi.updateSettings(patch);
                setSettings(updated);
                setPreviewRevision((n) => n + 1);
                showToast("ok", "Impostazioni salvate.");
              }}
            />
          ) : (
            <>
              <div className="workspace-header">
                <div className="workspace-title-row">
                  <div
                    className="workspace-emblem"
                    style={{
                      color: activeTheme.accent,
                      background: activeTheme.accentSoft,
                      borderColor: activeTheme.accentBorder,
                    }}
                  >
                    <SvgIcon id={icon} size={22} />
                  </div>
                  <div>
                    <h2 className="workspace-title">
                      {activeGroup ? activeGroup.title : "Nuovo gruppo selettore"}
                    </h2>
                    <p className="workspace-subtitle">
                      {activeGroup
                        ? activeGroup.host
                        : "Associa un sottodominio principale alle destinazioni dei tuoi host"}
                    </p>
                  </div>
                </div>

                {activeGroup && (
                  <div className="workspace-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setPreviewOpen(true)}
                    >
                      <Eye size={15} />
                      Anteprima
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => setConfirmState({ kind: "group", group: activeGroup })}
                    >
                      <Trash2 size={15} />
                      Elimina gruppo
                    </button>
                  </div>
                )}
              </div>

              {/* Group config panel */}
              <form className="panel" onSubmit={handleSaveGroup} noValidate>
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">Configurazione gruppo</h3>
                    <p className="panel-desc">
                      La pagina pubblica riconosce automaticamente il gruppo dall'header Host.
                    </p>
                  </div>
                </div>

                {groupErrors.form && (
                  <div className="alert-banner alert-banner--error">{groupErrors.form}</div>
                )}

                <div className="form-grid">
                  <div className="form-field">
                    <label className="field-label" htmlFor="group-host">
                      Sottodominio principale
                    </label>
                    <input
                      id="group-host"
                      className={`field-input field-input--mono ${groupErrors.host ? "has-error" : ""}`}
                      value={host}
                      onChange={(e) => {
                        setHost(e.target.value);
                        if (groupErrors.host) setGroupErrors((p) => ({ ...p, host: "" }));
                      }}
                      placeholder="service.example.com"
                    />
                    {groupErrors.host ? (
                      <span className="field-error">{groupErrors.host}</span>
                    ) : settings.allowedDomains.length > 0 ? (
                      <span className="field-hint">
                        Domini ammessi: {settings.allowedDomains.join(", ")}
                      </span>
                    ) : (
                      <span className="field-hint">Hostname FQDN senza https:// o percorsi.</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label className="field-label" htmlFor="group-title">
                      Titolo pagina
                    </label>
                    <input
                      id="group-title"
                      className={`field-input ${groupErrors.title ? "has-error" : ""}`}
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        if (groupErrors.title) setGroupErrors((p) => ({ ...p, title: "" }));
                      }}
                      placeholder="Es. System Telemetry"
                    />
                    {groupErrors.title && <span className="field-error">{groupErrors.title}</span>}
                  </div>

                  <div className="form-field form-field--full">
                    <label className="field-label" htmlFor="group-desc">
                      Descrizione
                    </label>
                    <textarea
                      id="group-desc"
                      className={`field-textarea ${groupErrors.description ? "has-error" : ""}`}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Breve testo mostrato sotto il titolo nella pagina selettore"
                    />
                    {groupErrors.description && (
                      <span className="field-error">{groupErrors.description}</span>
                    )}
                  </div>

                  <div className="form-field form-field--full">
                    <span className="field-label">Tema accento</span>
                    <div className="theme-swatches">
                      {THEME_IDS.map((tId) => {
                        const spec = THEMES[tId];
                        return (
                          <button
                            key={tId}
                            type="button"
                            className={`theme-swatch-btn ${theme === tId ? "is-selected" : ""}`}
                            onClick={() => setTheme(tId)}
                            aria-pressed={theme === tId}
                          >
                            <span
                              className="theme-swatch-dot"
                              style={{ background: spec.accent }}
                            />
                            <span>{spec.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="form-field form-field--full">
                    <span className="field-label">Icona gruppo</span>
                    <div className="icon-grid">
                      {ICON_IDS.map((iconId) => (
                        <button
                          key={iconId}
                          type="button"
                          className={`icon-choice-btn ${icon === iconId ? "is-selected" : ""}`}
                          onClick={() => setIcon(iconId)}
                          title={ICONS[iconId].label}
                          aria-label={ICONS[iconId].label}
                          aria-pressed={icon === iconId}
                        >
                          <SvgIcon id={iconId} size={18} />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-field form-field--full">
                    <div className="switch-row">
                      <div>
                        <div style={{ fontSize: "0.86rem", fontWeight: 500 }}>Gruppo attivo</div>
                        <div className="field-hint">
                          Se disattivato, le visite al sottodominio principale restituiranno 404.
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        className="switch-btn"
                        onClick={() => setEnabled((v) => !v)}
                      >
                        <span className="switch-thumb" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="form-actions-bar">
                  <button type="submit" className="btn btn-primary" disabled={savingGroup}>
                    {savingGroup
                      ? "Salvataggio…"
                      : activeGroup
                        ? "Salva modifiche"
                        : "Crea gruppo selettore"}
                  </button>
                </div>
              </form>

              {/* Destinations CRUD section */}
              {activeGroup && (
                <section className="panel" aria-labelledby="destinations-heading">
                  <div className="panel-header">
                    <div>
                      <h3 id="destinations-heading" className="panel-title">
                        Destinazioni host ({sortedDestinations.length})
                      </h3>
                      <p className="panel-desc">
                        Ogni card apre il sottodominio target solo su click esplicito dell'utente.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setDestModal({ open: true, destination: null })}
                    >
                      <Plus size={15} />
                      Aggiungi destinazione
                    </button>
                  </div>

                  {sortedDestinations.length === 0 ? (
                    <div className="empty-box">
                      <h3>Nessuna destinazione configurata</h3>
                      <p>
                        Aggiungi almeno un host di destinazione. Finché il gruppo non ha destinazioni
                        abilitate, la pagina pubblica mostrerà uno stato 404 curato.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setDestModal({ open: true, destination: null })}
                      >
                        <Plus size={15} />
                        Aggiungi prima destinazione
                      </button>
                    </div>
                  ) : (
                    <div className="dest-list">
                      {sortedDestinations.map((dest, idx) => (
                        <div
                          key={dest.id}
                          className={`dest-row ${dest.enabled ? "" : "is-disabled"}`}
                        >
                          <div className="dest-row-main">
                            <div
                              className="dest-row-icon"
                              style={{ color: activeTheme.accent }}
                            >
                              <SvgIcon id={dest.icon} size={18} />
                            </div>
                            <div className="dest-row-info">
                              <div className="dest-row-top">
                                <span className="dest-row-label">{dest.label}</span>
                                {!dest.enabled && (
                                  <span className="badge badge-warn">Disabilitata</span>
                                )}
                              </div>
                              <div className="dest-row-host">
                                {dest.protocol}://{dest.targetHost}
                              </div>
                              {dest.description && (
                                <div className="dest-row-desc">{dest.description}</div>
                              )}
                            </div>
                          </div>

                          <div className="dest-row-controls">
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              disabled={idx === 0}
                              onClick={() => void handleReorder(activeGroup, idx, -1)}
                              title="Sposta su"
                              aria-label={`Sposta ${dest.label} in alto`}
                            >
                              <ArrowUp size={16} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              disabled={idx === sortedDestinations.length - 1}
                              onClick={() => void handleReorder(activeGroup, idx, 1)}
                              title="Sposta giù"
                              aria-label={`Sposta ${dest.label} in basso`}
                            >
                              <ArrowDown size={16} />
                            </button>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={dest.enabled}
                              className="switch-btn"
                              style={{ margin: "0 6px" }}
                              onClick={() => void handleToggleDestination(activeGroup, dest)}
                              title={dest.enabled ? "Disabilita destinazione" : "Abilita destinazione"}
                              aria-label={`Abilita o disabilita ${dest.label}`}
                            >
                              <span className="switch-thumb" />
                            </button>

                            <button
                              type="button"
                              className="btn btn-icon"
                              onClick={() => setDestModal({ open: true, destination: dest })}
                              title="Modifica destinazione"
                              aria-label={`Modifica ${dest.label}`}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-icon"
                              onClick={() =>
                                setConfirmState({
                                  kind: "destination",
                                  group: activeGroup,
                                  destination: dest,
                                })
                              }
                              title="Elimina destinazione"
                              aria-label={`Elimina ${dest.label}`}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>

      {destModal.open && activeGroup && (
        <DestinationModal
          group={activeGroup}
          destination={destModal.destination}
          allowedDomains={settings.allowedDomains}
          onClose={() => setDestModal({ open: false, destination: null })}
          onSave={async (payload) => {
            if (destModal.destination) {
              const { destination: updated } = await adminApi.updateDestination(
                activeGroup.id,
                destModal.destination.id,
                payload,
              );
              setGroups((prev) =>
                prev.map((g) =>
                  g.id === activeGroup.id
                    ? {
                        ...g,
                        destinations: g.destinations.map((d) =>
                          d.id === updated.id ? updated : d,
                        ),
                      }
                    : g,
                ),
              );
              showToast("ok", `Destinazione "${updated.label}" aggiornata.`);
            } else {
              const { destination: created } = await adminApi.addDestination(
                activeGroup.id,
                payload,
              );
              setGroups((prev) =>
                prev.map((g) =>
                  g.id === activeGroup.id
                    ? { ...g, destinations: [...g.destinations, created] }
                    : g,
                ),
              );
              showToast("ok", `Destinazione "${created.label}" aggiunta.`);
            }
            setPreviewRevision((n) => n + 1);
            setDestModal({ open: false, destination: null });
          }}
        />
      )}

      {previewOpen && activeGroup && (
        <PreviewModal
          group={activeGroup}
          cacheBust={previewRevision}
          onClose={() => setPreviewOpen(false)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={
            confirmState.kind === "group"
              ? `Eliminare "${confirmState.group.title}"?`
              : `Eliminare "${confirmState.destination.label}"?`
          }
          description={
            confirmState.kind === "group"
              ? `Il gruppo selettore associato a ${confirmState.group.host} e tutte le sue ${confirmState.group.destinations.length} destinazioni verranno rimossi definitivamente.`
              : `La destinazione ${confirmState.destination.targetHost} verrà rimossa dal gruppo ${confirmState.group.title}. Se vuoi solo nasconderla temporaneamente, usa il selettore Abilita/Disabilita.`
          }
          confirmLabel="Conferma eliminazione"
          busy={deleting}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}

      {toast && (
        <div
          className={`toast ${toast.kind === "ok" ? "toast--ok" : "toast--error"}`}
          role="status"
          aria-live="polite"
        >
          {toast.kind === "ok" && <Check size={15} style={{ color: "var(--ok)" }} />}
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );
}
