import { useState } from "react";

interface Props {
  upvotes: number;
  downvotes: number;
  userVote: 1 | -1 | 0;
  onVote: (vote: 1 | -1 | 0) => void;
  vertical?: boolean;
  requiresAuth?: boolean;
  onAuthRequired?: () => void;
}

export default function VoteButtons({
  upvotes,
  downvotes,
  userVote,
  onVote,
  vertical = true,
  requiresAuth = false,
  onAuthRequired,
}: Props) {
  const [loading, setLoading] = useState(false);
  const score = upvotes - downvotes;

  async function handleVote(direction: 1 | -1) {
    if (requiresAuth) { onAuthRequired?.(); return; }
    if (loading) return;
    setLoading(true);
    const newVote = userVote === direction ? 0 : direction;
    await onVote(newVote);
    setLoading(false);
  }

  const scoreColor =
    score > 0 ? "#f59e0b" : score < 0 ? "#ef4444" : "#6b6b78";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: vertical ? "column" : "row",
        alignItems: "center",
        gap: vertical ? "2px" : "6px",
        userSelect: "none",
      }}
    >
      <button
        onClick={() => handleVote(1)}
        disabled={loading}
        aria-label="Upvote"
        style={{
          width: "28px",
          height: "28px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: userVote === 1 ? "#f59e0b22" : "transparent",
          border: "none",
          borderRadius: "4px",
          cursor: "pointer",
          color: userVote === 1 ? "#f59e0b" : "#6b6b78",
          transition: "background 150ms ease, color 150ms ease",
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill={userVote === 1 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.5">
          <path d="M12 4l8 8H4l8-8z" />
        </svg>
      </button>

      <span
        style={{
          fontSize: "13px",
          fontWeight: 600,
          fontFamily: "JetBrains Mono, monospace",
          color: scoreColor,
          minWidth: "28px",
          textAlign: "center",
          lineHeight: 1,
        }}
      >
        {formatScore(score)}
      </span>

      <button
        onClick={() => handleVote(-1)}
        disabled={loading}
        aria-label="Downvote"
        style={{
          width: "28px",
          height: "28px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: userVote === -1 ? "#ef444422" : "transparent",
          border: "none",
          borderRadius: "4px",
          cursor: "pointer",
          color: userVote === -1 ? "#ef4444" : "#6b6b78",
          transition: "background 150ms ease, color 150ms ease",
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill={userVote === -1 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.5">
          <path d="M12 20l-8-8h16l-8 8z" />
        </svg>
      </button>
    </div>
  );
}

function formatScore(n: number): string {
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
