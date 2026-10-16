import { useState, type SubmitEvent } from "react";
import { useAuth } from "../context/AuthContext";
import type { Page } from "../types";

interface Props {
  mode: "login" | "register";
  onNavigate: (page: Page) => void;
}

export default function AuthPage({ mode: initialMode, onNavigate }: Props) {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const { login, register } = useAuth();

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (mode === "register" && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    let err: string | null = null;

    if (mode === "login") {
      err = await login({ email, password });
    } else {
      err = await register({ email, password, username });
    }

    setLoading(false);

    if (err) {
      setError(err);
    } else {
      onNavigate({ name: "feed" });
    }
  }

  const strengthLevel = getPasswordStrength(password);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--background)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <div style={{ width: "100%", maxWidth: "420px" }}>
        {/* Logo */}
        <div style={{ textAlign: "center", marginBottom: "32px" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              background: "linear-gradient(135deg, #f59e0b, #d97706)",
              borderRadius: "12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 12px",
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0d0d0f" strokeWidth="2.5">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15v-4H7l5-8v4h4l-5 8z"/>
            </svg>
          </div>
          <h1
            style={{
              fontFamily: "DM Serif Display, serif",
              fontSize: "28px",
              color: "var(--foreground)",
              margin: 0,
              letterSpacing: "-0.02em",
            }}
          >
            VeriChat
          </h1>
          <p style={{ fontSize: "13px", color: "#6b6b78", margin: "4px 0 0" }}>
            Community discussion with AI fact-checking
          </p>
        </div>

        {/* Card */}
        <div
          style={{
            background: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            padding: "28px",
          }}
        >
          {/* Tab switcher */}
          <div
            style={{
              display: "flex",
              background: "var(--secondary)",
              borderRadius: "8px",
              padding: "3px",
              marginBottom: "24px",
            }}
          >
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); setError(null); }}
                style={{
                  flex: 1,
                  padding: "7px 0",
                  border: "none",
                  borderRadius: "6px",
                  cursor: "pointer",
                  fontSize: "13px",
                  fontWeight: mode === m ? 600 : 400,
                  fontFamily: "Inter, sans-serif",
                  background: mode === m ? "var(--card)" : "transparent",
                  color: mode === m ? "var(--foreground)" : "#6b6b78",
                  boxShadow: mode === m ? "0 1px 3px rgba(0,0,0,0.3)" : "none",
                  transition: "all 150ms ease",
                }}
              >
                {m === "login" ? "Log in" : "Sign up"}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <Field
              label="Email address"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
              required
              autoComplete="email"
            />

            {mode === "register" && (
              <Field
                label="Username"
                type="text"
                value={username}
                onChange={setUsername}
                placeholder="factseeker99"
                required
                autoComplete="username"
                hint="3–20 characters, letters/numbers/underscores only"
              />
            )}

            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                <label style={labelStyle}>Password</label>
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  style={{ background: "none", border: "none", cursor: "pointer", fontSize: "11px", color: "#6b6b78" }}
                >
                  {showPassword ? "hide" : "show"}
                </button>
              </div>
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Min. 8 chars, 1 uppercase, 1 number" : "••••••••"}
                required
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                style={inputStyle}
              />
              {mode === "register" && password && (
                <div style={{ marginTop: "6px" }}>
                  <div
                    style={{
                      height: "3px",
                      borderRadius: "2px",
                      background: "var(--secondary)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${(strengthLevel / 4) * 100}%`,
                        background: strengthColors[strengthLevel],
                        transition: "width 200ms ease, background 200ms ease",
                        borderRadius: "2px",
                      }}
                    />
                  </div>
                  <span style={{ fontSize: "11px", color: strengthColors[strengthLevel], marginTop: "3px", display: "block" }}>
                    {strengthLabels[strengthLevel]}
                  </span>
                </div>
              )}
            </div>

            {mode === "register" && (
              <Field
                label="Confirm password"
                type={showPassword ? "text" : "password"}
                value={confirm}
                onChange={setConfirm}
                placeholder="••••••••"
                required
                autoComplete="new-password"
              />
            )}

            {error && (
              <div
                style={{
                  background: "#7f1d1d22",
                  border: "1px solid #ef444433",
                  borderRadius: "6px",
                  padding: "10px 12px",
                  fontSize: "13px",
                  color: "#ef4444",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                }}
              >
                <span>⚠</span>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                padding: "10px",
                background: loading ? "#d97706" : "#f59e0b",
                color: "#0d0d0f",
                border: "none",
                borderRadius: "6px",
                cursor: loading ? "not-allowed" : "pointer",
                fontSize: "14px",
                fontWeight: 600,
                fontFamily: "Inter, sans-serif",
                marginTop: "4px",
                transition: "background 150ms ease",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
              }}
            >
              {loading ? (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 2a10 10 0 1 1 0 20">
                      <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>
                    </path>
                  </svg>
                  {mode === "login" ? "Signing in…" : "Creating account…"}
                </>
              ) : (
                mode === "login" ? "Log in" : "Create account"
              )}
            </button>
          </form>

          {mode === "register" && (
            <p style={{ fontSize: "11px", color: "#6b6b78", marginTop: "16px", textAlign: "center", lineHeight: 1.5 }}>
              By creating an account you agree to our Terms of Service and Privacy Policy.
            </p>
          )}
        </div>

        <div style={{ textAlign: "center", marginTop: "16px" }}>
          <button
            onClick={() => onNavigate({ name: "feed" })}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: "13px", color: "#6b6b78" }}
          >
            ← Back to feed
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  type,
  value,
  onChange,
  placeholder,
  required,
  autoComplete,
  hint,
}: {
  label: string;
  type: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
  hint?: string;
}) {
  return (
    <div>
      <label style={{ ...labelStyle, display: "block", marginBottom: "6px" }}>{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
        style={inputStyle}
      />
      {hint && <p style={{ fontSize: "11px", color: "#6b6b78", margin: "4px 0 0" }}>{hint}</p>}
    </div>
  );
}

function getPasswordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
}

const strengthColors = ["#6b6b78", "#ef4444", "#f59e0b", "#3b82f6", "#10b981"];
const strengthLabels = ["Too short", "Weak", "Fair", "Good", "Strong"];

const labelStyle: React.CSSProperties = {
  fontSize: "12px",
  fontWeight: 600,
  color: "var(--secondary-foreground)",
  fontFamily: "Inter, sans-serif",
  letterSpacing: "0.02em",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  background: "var(--secondary)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  color: "var(--foreground)",
  fontSize: "14px",
  fontFamily: "Inter, sans-serif",
  outline: "none",
  transition: "border-color 150ms ease",
  boxSizing: "border-box",
};
