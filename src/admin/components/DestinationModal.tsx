import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { ICON_IDS, ICONS } from "../../shared/icons";
import type { Destination, IconId, Protocol, SelectorGroup } from "../../shared/types";
import { validateDestinationInput } from "../../shared/validation";
import { ApiError } from "../api";
import { SvgIcon } from "./SvgIcon";

interface DestinationModalProps {
  group: SelectorGroup;
  destination: Destination | null;
  allowedDomains: string[];
  onSave: (payload: {
    label: string;
    targetHost: string;
    protocol: Protocol;
    description: string;
    icon: IconId;
    enabled: boolean;
    probeEnabled: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

export function DestinationModal({
  group,
  destination,
  allowedDomains,
  onSave,
  onClose,
}: DestinationModalProps) {
  const [label, setLabel] = useState(destination?.label ?? "");
  const [targetHost, setTargetHost] = useState(destination?.targetHost ?? "");
  const [protocol, setProtocol] = useState<Protocol>(destination?.protocol ?? "https");
  const [description, setDescription] = useState(destination?.description ?? "");
  const [icon, setIcon] = useState<IconId>(destination?.icon ?? "server");
  const [enabled, setEnabled] = useState(destination ? destination.enabled : true);
  const [probeEnabled, setProbeEnabled] = useState(
    destination ? destination.probeEnabled : true,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submitting, onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validation = validateDestinationInput(
      { label, targetHost, protocol, description, icon, enabled, probeEnabled },
      group,
      allowedDomains,
      destination?.id,
    );
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      await onSave({
        label: label.trim(),
        targetHost: targetHost.trim().toLowerCase(),
        protocol,
        description: description.trim(),
        icon,
        enabled,
        probeEnabled,
      });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.errors).length > 0) {
        setErrors(err.errors);
      } else {
        setErrors({
          form:
            err instanceof Error
              ? err.message
              : "Impossibile salvare la destinazione.",
        });
      }
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dest-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="dest-modal-title" className="modal-title">
            {destination ? "Modifica destinazione" : "Nuova destinazione"}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Chiudi finestra"
          >
            <X size={18} />
          </button>
        </div>

        {errors.form && <div className="alert-banner alert-banner--error">{errors.form}</div>}

        <form onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <div className="form-field">
              <label className="field-label" htmlFor="dest-label">
                Etichetta host
              </label>
              <input
                id="dest-label"
                className={`field-input ${errors.label ? "has-error" : ""}`}
                value={label}
                onChange={(e) => {
                  setLabel(e.target.value);
                  if (errors.label) setErrors((prev) => ({ ...prev, label: "" }));
                }}
                placeholder="Es. Nodo Primario"
                autoFocus
              />
              {errors.label && <span className="field-error">{errors.label}</span>}
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="dest-protocol">
                Protocollo
              </label>
              <select
                id="dest-protocol"
                className="field-select"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as Protocol)}
              >
                <option value="https">HTTPS (consigliato)</option>
                <option value="http">HTTP</option>
              </select>
            </div>

            <div className="form-field form-field--full">
              <label className="field-label" htmlFor="dest-host">
                Sottodominio target completo
              </label>
              <input
                id="dest-host"
                className={`field-input field-input--mono ${errors.targetHost ? "has-error" : ""}`}
                value={targetHost}
                onChange={(e) => {
                  setTargetHost(e.target.value);
                  if (errors.targetHost) setErrors((prev) => ({ ...prev, targetHost: "" }));
                }}
                placeholder={`host-a.${group.host}`}
              />
              {errors.targetHost ? (
                <span className="field-error">{errors.targetHost}</span>
              ) : (
                <span className="field-hint">
                  Solo hostname senza protocollo. Deve essere diverso da {group.host}.
                </span>
              )}
            </div>

            <div className="form-field form-field--full">
              <label className="field-label" htmlFor="dest-desc">
                Descrizione (opzionale)
              </label>
              <input
                id="dest-desc"
                className={`field-input ${errors.description ? "has-error" : ""}`}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Es. Istanza principale di produzione"
              />
              {errors.description && <span className="field-error">{errors.description}</span>}
            </div>

            <div className="form-field form-field--full">
              <span className="field-label">Icona</span>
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
                  <div style={{ fontSize: "0.86rem", fontWeight: 500 }}>Destinazione abilitata</div>
                  <div className="field-hint">
                    Se disabilitata resta salvata in admin ma viene nascosta dal selettore pubblico.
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

            <div className="form-field form-field--full">
              <div className="switch-row">
                <div>
                  <div style={{ fontSize: "0.86rem", fontWeight: 500 }}>Verifica stato online/offline</div>
                  <div className="field-hint">
                    Esegue un probe HTTP leggero lato server con cache senza bloccare la pagina.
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
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose} disabled={submitting}>
              Annulla
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? "Salvataggio…"
                : destination
                  ? "Salva destinazione"
                  : "Aggiungi destinazione"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
