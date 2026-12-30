import { useEffect, useState } from "react";
import { ExternalLink, Monitor, Smartphone, X } from "lucide-react";
import type { SelectorGroup } from "../../shared/types";

interface PreviewModalProps {
  group: SelectorGroup;
  cacheBust: number;
  onClose: () => void;
}

export function PreviewModal({ group, cacheBust, onClose }: PreviewModalProps) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const previewUrl = `/api/admin/groups/${encodeURIComponent(group.id)}/preview?v=${cacheBust}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card--preview">
        <div className="modal-header" style={{ marginBottom: 14 }}>
          <div>
            <h2 id="preview-modal-title" className="modal-title">
              Anteprima selettore — {group.title}
            </h2>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem", color: "var(--ink-muted)", marginTop: 2 }}>
              {group.host}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn ${viewport === "desktop" ? "btn-primary" : ""}`}
              onClick={() => setViewport("desktop")}
            >
              <Monitor size={15} />
              Desktop
            </button>
            <button
              type="button"
              className={`btn ${viewport === "mobile" ? "btn-primary" : ""}`}
              onClick={() => setViewport("mobile")}
            >
              <Smartphone size={15} />
              Mobile
            </button>
            <a
              className="btn"
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={15} />
              Apri scheda
            </a>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={onClose}
              aria-label="Chiudi anteprima"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="preview-stage">
          <iframe
            title={`Anteprima ${group.title}`}
            src={previewUrl}
            className={`preview-frame ${
              viewport === "mobile" ? "preview-frame--mobile" : "preview-frame--desktop"
            }`}
          />
        </div>
      </div>
    </div>
  );
}
