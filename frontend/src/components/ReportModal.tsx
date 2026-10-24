import { useState, useEffect, useRef, useId, type SubmitEvent, type CSSProperties } from "react";
import { REPORT_DETAIL_MAX_LENGTH, hasReported, submitReport, type ReportReason } from "../services/reports";
import { useAuth } from "../context/AuthContext";

function useWindowWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const handler = () => setWidth(window.innerWidth);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return width;
}

interface Props {
  targetType: "post" | "comment";
  targetId: string;
  targetSnippet: string; // short preview shown in the modal
  onClose: () => void;
  onAuthRequired: () => void;
}

const REASONS: { value: ReportReason; label: string; description: string }[] = [
  {
    value: "misinformation",
    label: "Misinformation",
    description: "Contains false or misleading factual claims",
  },
  {
    value: "spam",
    label: "Spam",
    description: "Repetitive, promotional, or irrelevant content",
  },
  {
    value: "harassment",
    label: "Harassment",
    description: "Targets or intimidates a specific person",
  },
  {
    value: "hate_speech",
    label: "Hate speech",
    description: "Promotes hatred based on identity",
  },
  {
    value: "violence",
    label: "Violence",
    description: "Incites, glorifies, or depicts violence",
  },
  {
    value: "nsfw",
    label: "NSFW / explicit",
    description: "Inappropriate sexual or graphic content",
  },
  {
    value: "copyright",
    label: "Copyright violation",
    description: "Uses content without permission",
  },
  {
    value: "other",
    label: "Other",
    description: "Explain in the detail field below",
  },
];

type Step = "form" | "submitted" | "already_reported";

export default function ReportModal({ targetType, targetId, targetSnippet, onClose, onAuthRequired }: Props) {
  const { user } = useAuth();
  const [reason, setReason] = useState<ReportReason | "">("");
  const [detail, setDetail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("form");
  const [mounted, setMounted] = useState(false);
  const [checking, setChecking] = useState(!!user);
  const [checkTick, setCheckTick] = useState(0);
  const pending = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const headingId = useId();
  const detailId = useId();
  const windowWidth = useWindowWidth();
  const isMobile = windowWidth < 640;

  useEffect(() => {
    // Trigger enter animation after first paint
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // Skip straight to "already reported" if the server says so
  useEffect(() => {
    let cancelled = false;
    setStep("form");
    setReason("");
    setDetail("");
    setError(null);
    setChecking(!!user);
    if (!user) return;
    hasReported(targetType, targetId).then((reported) => {
      if (!cancelled) { if (reported) setStep("already_reported"); setChecking(false); }
    }).catch(err => {
      if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't check whether you reported this.");
    });
    return () => {
      cancelled = true;
    };
  }, [targetType, targetId, user, checkTick]);

  // Close on Escape
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !pending.current) { e.preventDefault(); closeRef.current(); }
      if (e.key === "Tab") {
        const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? [])];
        const first = controls[0], last = controls[controls.length - 1];
        if (!first) { e.preventDefault(); return; }
        if (!dialog.current?.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first)?.focus(); return; }
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus(); };
  }, []);

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current || checking || step !== "form") return;
    if (!user) { onClose(); onAuthRequired(); return; }
    if (!reason) return;
    pending.current = true;
    setSubmitting(true);
    setError(null);
    const result = await submitReport(targetType, targetId, reason, detail.trim());
    pending.current = false;
    setSubmitting(false);
    if (!result.error) {
      setStep("submitted");
    } else if (result.error.message.includes("already reported")) {
      // Reported from another tab, or the check above couldn't run
      setStep("already_reported");
    } else {
      setError(result.error.message);
    }
  }

  // Mobile: bottom sheet. Desktop: centered dialog.
  const backdropStyle: CSSProperties = {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.65)",
    backdropFilter: "blur(4px)",
    zIndex: 1000,
    display: "flex",
    alignItems: isMobile ? "flex-end" : "center",
    justifyContent: "center",
    padding: isMobile ? 0 : "16px",
  };

  const sheetStyle: CSSProperties = isMobile
    ? {
        background: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "16px 16px 0 0",
        width: "100%",
        maxHeight: "92dvh",
        overflowY: "auto",
        boxShadow: "0 -8px 40px rgba(0,0,0,0.5)",
        transform: mounted ? "translateY(0)" : "translateY(100%)",
        transition: "transform 280ms cubic-bezier(0.32, 0.72, 0, 1)",
        // drag handle affordance via padding-top handled below
      }
    : {
        background: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "12px",
        width: "100%",
        maxWidth: "480px",
        maxHeight: "90dvh",
        overflowY: "auto",
        boxShadow: "0 24px 64px rgba(0,0,0,0.5)",
        opacity: mounted ? 1 : 0,
        transform: mounted ? "scale(1) translateY(0)" : "scale(0.96) translateY(8px)",
        transition: "opacity 200ms ease, transform 200ms ease",
      };

  return (
    /* Backdrop */
    <div
      onClick={(e) => { if (e.target === e.currentTarget && !pending.current) onClose(); }}
      style={backdropStyle}
    >
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={headingId} tabIndex={-1} style={sheetStyle}>
        {/* Mobile drag handle */}
        {isMobile && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: "12px", paddingBottom: "4px" }}>
            <div style={{ width: "36px", height: "4px", borderRadius: "2px", background: "#3a3a3e" }} />
          </div>
        )}
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isMobile ? "12px 16px 14px" : "18px 20px 16px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "28px",
                height: "28px",
                borderRadius: "6px",
                background: "#ef444422",
                border: "1px solid #ef444433",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
            </div>
            <span id={headingId} style={{ fontFamily: "DM Serif Display, serif", fontSize: "16px" }}>
              Report {targetType}
            </span>
          </div>
          <button
            aria-label="Close report dialog"
            disabled={submitting}
            onClick={onClose}
            style={{
              width: "28px",
              height: "28px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "#6b6b78",
              borderRadius: "4px",
              transition: "background 150ms ease",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--secondary)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div style={{ padding: isMobile ? "14px 16px 24px" : "18px 20px 20px" }}>
          {checking && !error && <p role="status">Checking report status…</p>}
          {checking && error && <div role="alert"><p>{error}</p><button onClick={() => setCheckTick(t => t + 1)}>Retry status check</button></div>}
          {step === "already_reported" && (
            <AlreadyReported onClose={onClose} />
          )}

          {step === "submitted" && (
            <Submitted targetType={targetType} onClose={onClose} />
          )}

          {step === "form" && (
            <form onSubmit={handleSubmit}>
              <fieldset disabled={submitting || checking} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              {/* Target preview */}
              <div
                style={{
                  background: "var(--secondary)",
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  padding: "10px 12px",
                  fontSize: "12px",
                  color: "var(--secondary-foreground)",
                  lineHeight: 1.5,
                  marginBottom: "18px",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {targetSnippet}
              </div>

              {/* Reason grid */}
              <p style={{ fontSize: "11px", fontWeight: 600, color: "#6b6b78", letterSpacing: "0.08em", textTransform: "uppercase", fontFamily: "JetBrains Mono, monospace", margin: "0 0 10px" }}>
                Reason
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginBottom: "16px" }}>
                {REASONS.map((r) => (
                  <label
                    key={r.value}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      padding: "9px 12px",
                      borderRadius: "6px",
                      border: `1px solid ${reason === r.value ? "#f59e0b55" : "transparent"}`,
                      background: reason === r.value ? "#f59e0b11" : "transparent",
                      cursor: "pointer",
                      transition: "background 150ms ease, border-color 150ms ease",
                    }}
                    onMouseEnter={(e) => {
                      if (reason !== r.value) e.currentTarget.style.background = "var(--secondary)";
                    }}
                    onMouseLeave={(e) => {
                      if (reason !== r.value) e.currentTarget.style.background = "transparent";
                    }}
                  >
                    <input
                      type="radio"
                      name="reason"
                      value={r.value}
                      checked={reason === r.value}
                      onChange={() => setReason(r.value)}
                      style={{ marginTop: "2px", accentColor: "#f59e0b", flexShrink: 0 }}
                    />
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 500, color: "var(--foreground)" }}>
                        {r.label}
                      </div>
                      <div style={{ fontSize: "11px", color: "#6b6b78", marginTop: "1px" }}>
                        {r.description}
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              {/* Optional detail */}
              <div style={{ marginBottom: "18px" }}>
                <label htmlFor={detailId} style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#6b6b78", letterSpacing: "0.08em", textTransform: "uppercase", fontFamily: "JetBrains Mono, monospace", marginBottom: "6px" }}>
                  Additional detail <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(optional)</span>
                </label>
                <textarea
                  id={detailId}
                  maxLength={REPORT_DETAIL_MAX_LENGTH}
                  value={detail}
                  onChange={(e) => setDetail(e.target.value.slice(0, REPORT_DETAIL_MAX_LENGTH))}
                  placeholder="Any context that helps moderators understand the issue…"
                  rows={3}
                  style={{
                    width: "100%",
                    background: "var(--secondary)",
                    border: "1px solid var(--border)",
                    borderRadius: "6px",
                    padding: "9px 12px",
                    color: "var(--foreground)",
                    fontSize: "13px",
                    fontFamily: "Inter, sans-serif",
                    resize: "none",
                    outline: "none",
                    boxSizing: "border-box",
                    lineHeight: 1.5,
                  }}
                />
                <div style={{ fontSize: "10px", color: "#6b6b78", textAlign: "right", marginTop: "3px", fontFamily: "JetBrains Mono, monospace" }}>
                  {detail.length}/{REPORT_DETAIL_MAX_LENGTH}
                </div>
              </div>

              {error && !checking && (
                <p role="alert" style={{ fontSize: "12px", color: "#ef4444", margin: "0 0 12px" }}>
                  {error}
                </p>
              )}

              {/* Actions */}
              <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                <button type="button" onClick={onClose} style={ghostBtn}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!reason || submitting || checking}
                  style={{
                    ...submitBtn,
                    opacity: !reason || submitting ? 0.5 : 1,
                    cursor: !reason || submitting ? "not-allowed" : "pointer",
                  }}
                >
                  {submitting ? (
                    <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M12 2a10 10 0 1 1 0 20">
                          <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>
                        </path>
                      </svg>
                      Submitting…
                    </span>
                  ) : (
                    "Submit report"
                  )}
                </button>
              </div>
              </fieldset>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function Submitted({ targetType, onClose }: { targetType: string; onClose: () => void }) {
  return (
    <div role="status" style={{ textAlign: "center", padding: "8px 0 4px" }}>
      <div
        style={{
          width: "48px",
          height: "48px",
          borderRadius: "50%",
          background: "#064e3b22",
          border: "1px solid #10b98133",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: "0 auto 14px",
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </div>
      <h3 style={{ fontFamily: "DM Serif Display, serif", fontSize: "18px", margin: "0 0 8px" }}>
        Report submitted
      </h3>
      <p style={{ fontSize: "13px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: "0 0 20px" }}>
        Thanks for helping keep VeriChat accurate and safe. Our moderators will review this {targetType} shortly.
      </p>
      <button onClick={onClose} style={{ ...submitBtn, width: "100%" }}>
        Done
      </button>
    </div>
  );
}

function AlreadyReported({ onClose }: { onClose: () => void }) {
  return (
    <div role="status" style={{ textAlign: "center", padding: "8px 0 4px" }}>
      <div
        style={{
          width: "48px",
          height: "48px",
          borderRadius: "50%",
          background: "#78350f22",
          border: "1px solid #f59e0b33",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: "0 auto 14px",
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
      </div>
      <h3 style={{ fontFamily: "DM Serif Display, serif", fontSize: "18px", margin: "0 0 8px" }}>
        Already reported
      </h3>
      <p style={{ fontSize: "13px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: "0 0 20px" }}>
        You've already submitted a report for this content. Moderators will review it.
      </p>
      <button onClick={onClose} style={{ ...submitBtn, width: "100%" }}>
        Close
      </button>
    </div>
  );
}

const ghostBtn: React.CSSProperties = {
  padding: "8px 16px",
  background: "transparent",
  color: "var(--foreground)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 500,
  fontFamily: "Inter, sans-serif",
};

const submitBtn: React.CSSProperties = {
  padding: "8px 18px",
  background: "#ef4444",
  color: "#fff",
  border: "none",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
  transition: "opacity 150ms ease",
};
