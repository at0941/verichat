import type { Page, User } from "../types";
import Avatar from "./Avatar";
import SearchBox from "./SearchBox";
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
        className="navbar-inner"
        style={{
          maxWidth: "1200px",
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
        }}
      >
        {/* Logo */}
        <button
          aria-label="VeriChat"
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
            className="navbar-wordmark"
            style={{
              fontFamily: "DM Serif Display, serif",
              fontSize: "18px",
              color: "var(--foreground)",
              letterSpacing: "-0.02em",
            }}
          >
            VeriChat
          </span>
        </button>

        <div className="navbar-search">
          <SearchBox
            initialQuery={currentPage.name === "search" ? currentPage.query : ""}
            onNavigate={onNavigate}
          />
        </div>

        <div className="navbar-actions" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "8px" }}>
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
  user: User;
  onLogout: () => void;
  onProfile: () => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
      <button
        onClick={onProfile}
        aria-label={`View profile for ${user.displayName || user.username}`}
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
        <Avatar user={user} size={30} />
        <div className="navbar-user-label" style={{ display: "flex", flexDirection: "column", lineHeight: 1.1, textAlign: "left" }}>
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
