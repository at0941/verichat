import type { Page } from "../types";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

interface Props {
  currentPage: Page;
  onNavigate: (page: Page) => void;
  onNavigateProfile?: (userId: string) => void;
}

export default function NavBar({ currentPage, onNavigate }: Props) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  void currentPage;

  return (
    <header
      style={{
        position: "sticky",
        top: 0,
        zIndex: 100,
        background: "var(--background)",
        borderBottom: "1px solid var(--border)",
        backdropFilter: "blur(12px)",
      }}
    >
      <div
        style={{
          maxWidth: "1200px",
          margin: "0 auto",
          padding: "0 16px",
          height: "52px",
          display: "flex",
          alignItems: "center",
          gap: "16px",
        }}
      >
        {/* Logo */}
        <button
          onClick={() => onNavigate({ name: "feed" })}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: 0,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: "30px",
              height: "30px",
              background: "linear-gradient(135deg, #f59e0b, #d97706)",
              borderRadius: "8px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0d0d0f" strokeWidth="2.5">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15v-4H7l5-8v4h4l-5 8z"/>
            </svg>
          </div>
          <span
            style={{
              fontFamily: "DM Serif Display, serif",
              fontSize: "18px",
              color: "var(--foreground)",
              letterSpacing: "-0.02em",
            }}
          >
            Veritas
          </span>
        </button>

        {/* Search bar */}
        <div style={{ flex: 1, maxWidth: "480px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              background: "var(--secondary)",
              border: "1px solid var(--border)",
              borderRadius: "6px",
              padding: "0 12px",
              height: "36px",
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b6b78" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              placeholder="Search Veritas…"
              style={{
                background: "none",
                border: "none",
                outline: "none",
                color: "var(--foreground)",
                fontSize: "13px",
                width: "100%",
                fontFamily: "Inter, sans-serif",
              }}
            />
          </div>
        </div>

        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "32px",
              height: "32px",
              background: "transparent",
              border: "1px solid var(--border)",
              borderRadius: "6px",
              cursor: "pointer",
              color: "var(--foreground)",
              flexShrink: 0,
              transition: "border-color 150ms ease, background 150ms ease",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--secondary)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            {theme === "dark" ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          {user ? (
            <>
              {user.isAdmin && (
                <button
                  onClick={() => onNavigate({ name: "admin" })}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "5px 10px",
                    background: "#dc262618",
                    color: "#dc2626",
                    border: "1px solid #dc262633",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontSize: "11px",
                    fontWeight: 600,
                    fontFamily: "JetBrains Mono, monospace",
                    letterSpacing: "0.04em",
                    transition: "background 150ms ease",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#dc262630")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "#dc262618")}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  </svg>
                  Admin
                </button>
              )}

              <button
                onClick={() => onNavigate({ name: "submit" })}
                style={primaryBtn}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Post
              </button>

              {/* User menu */}
              <div style={{ position: "relative" }}>
                <UserMenu user={user} onLogout={logout} onProfile={() => onNavigate({ name: "profile", userId: user.id })} />
              </div>
            </>
          ) : (
            <>
              <button
                onClick={() => onNavigate({ name: "auth", mode: "login" })}
                style={ghostBtn}
              >
                Log in
              </button>
              <button
                onClick={() => onNavigate({ name: "auth", mode: "register" })}
                style={primaryBtn}
              >
                Sign up
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function UserMenu({
  user,
  onLogout,
  onProfile,
}: {
  user: { id: string; username: string; displayName?: string; avatarColor: string; avatarEmoji?: string; karma: number };
  onLogout: () => void;
  onProfile: () => void;
}) {
  const showEmoji = !!user.avatarEmoji;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
      <button
        onClick={onProfile}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: "2px 4px",
          borderRadius: "6px",
          transition: "background 150ms ease",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--secondary)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
      >
        <div
          style={{
            width: "30px",
            height: "30px",
            borderRadius: "50%",
            background: user.avatarColor,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: showEmoji ? "15px" : "13px",
            fontWeight: 700,
            color: showEmoji ? undefined : "#0d0d0f",
            flexShrink: 0,
          }}
        >
          {showEmoji ? user.avatarEmoji : (user.displayName?.[0] ?? user.username[0]).toUpperCase()}
        </div>
        <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.1, textAlign: "left" }}>
          <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--foreground)" }}>
            {user.displayName || `u/${user.username}`}
          </span>
          <span style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
            {formatKarma(user.karma)} karma
          </span>
        </div>
      </button>
      <button onClick={onLogout} style={{ ...ghostBtn, padding: "4px 8px", fontSize: "11px" }}>
        Log out
      </button>
    </div>
  );
}

function formatKarma(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

const primaryBtn: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  padding: "6px 14px",
  background: "#f59e0b",
  color: "#0d0d0f",
  border: "none",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
  transition: "background 150ms ease",
  whiteSpace: "nowrap",
};

const ghostBtn: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  padding: "6px 14px",
  background: "transparent",
  color: "var(--foreground)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 500,
  fontFamily: "Inter, sans-serif",
  transition: "border-color 150ms ease, background 150ms ease",
  whiteSpace: "nowrap",
};
