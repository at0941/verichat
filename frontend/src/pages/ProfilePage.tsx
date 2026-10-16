import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { fetchUser, fetchPosts } from "../services/api";
import { MOCK_USERS } from "../services/mockData";
import PostCard from "../components/PostCard";
import type { User, Post, Page } from "../types";

interface Props {
  userId: string;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

const AVATAR_COLORS = [
  "#f59e0b", "#10b981", "#8b5cf6", "#ef4444",
  "#3b82f6", "#ec4899", "#14b8a6", "#f97316",
  "#06b6d4", "#84cc16",
];

export default function ProfilePage({ userId, onNavigate, onAuthRequired }: Props) {
  const { user: currentUser } = useAuth();
  const [profile, setProfile] = useState<User | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

  // Edit form state
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarColor, setAvatarColor] = useState("");
  const [avatarImage, setAvatarImage] = useState("");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const isOwn = currentUser?.id === userId;

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchUser(userId), fetchPosts("new")]).then(([u, allPosts]) => {
      setProfile(u);
      if (u) {
        setDisplayName(u.displayName ?? "");
        setBio(u.bio ?? "");
        setAvatarColor(u.avatarColor);
        setAvatarImage(u.avatarImage ?? "");
      }
      setPosts(allPosts.filter((p) => p.authorId === userId));
      setLoading(false);
    });
  }, [userId]);

  function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;

    // Update in-memory user record (real API: PATCH /api/users/:id)
    const idx = MOCK_USERS.findIndex((u) => u.id === userId);
    if (idx !== -1) {
      MOCK_USERS[idx] = {
        ...MOCK_USERS[idx],
        displayName: displayName.trim() || undefined,
        bio: bio.trim() || undefined,
        avatarColor,
        avatarImage: avatarImage || undefined,
      };
      setProfile({ ...MOCK_USERS[idx] });
    }

    // Also update currentUser session display (reflect in NavBar)
    if (currentUser) {
      currentUser.displayName = displayName.trim() || undefined;
      currentUser.bio = bio.trim() || undefined;
      currentUser.avatarColor = avatarColor;
      currentUser.avatarImage = avatarImage || undefined;
    }

    setSaveMsg("Saved!");
    setEditing(false);
    setTimeout(() => setSaveMsg(null), 2500);
  }

  function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setAvatarImage(reader.result as string);
    reader.readAsDataURL(file);
  }

  if (loading) {
    return (
      <div style={{ maxWidth: "720px", margin: "0 auto", padding: "48px 16px", textAlign: "center" }}>
        <div style={{ color: "#6b6b78", fontSize: "13px" }}>Loading profile…</div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div style={{ maxWidth: "720px", margin: "0 auto", padding: "48px 16px", textAlign: "center" }}>
        <p style={{ color: "#6b6b78", fontSize: "14px" }}>User not found.</p>
        <button onClick={() => onNavigate({ name: "feed" })} style={linkBtn}>← Back to feed</button>
      </div>
    );
  }

  const displayInitial = (profile.avatarEmoji || profile.displayName?.[0] || profile.username[0]).toUpperCase();
  const showEmoji = !!profile.avatarEmoji;
  const showImage = !!profile.avatarImage;

  return (
    <div style={{ maxWidth: "720px", margin: "0 auto", padding: "24px 16px" }}>
      <button onClick={() => onNavigate({ name: "feed" })} style={{ ...linkBtn, marginBottom: "20px", display: "flex", alignItems: "center", gap: "4px" }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Back to feed
      </button>

      {/* Profile card */}
      <div
        style={{
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "10px",
          overflow: "hidden",
          marginBottom: "20px",
        }}
      >
        {/* Banner */}
        <div
          style={{
            height: "96px",
            background: `linear-gradient(135deg, ${profile.avatarColor}66, ${profile.avatarColor}22)`,
            position: "relative",
          }}
        />

        <div style={{ padding: "0 20px 20px" }}>
          {/* Avatar */}
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: "-28px", marginBottom: "14px" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: showImage ? undefined : profile.avatarColor,
                backgroundImage: showImage ? `url(${profile.avatarImage})` : undefined,
                backgroundSize: "cover",
                backgroundPosition: "center",
                border: "3px solid var(--background)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: showEmoji ? "24px" : "22px",
                fontWeight: 700,
                color: showEmoji ? undefined : "#0d0d0f",
                flexShrink: 0,
              }}
            >
              {!showImage && (showEmoji ? profile.avatarEmoji : displayInitial)}
            </div>

            {isOwn && !editing && (
              <button
                onClick={() => setEditing(true)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 14px",
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  cursor: "pointer",
                  fontSize: "12px",
                  fontWeight: 500,
                  color: "var(--foreground)",
                  fontFamily: "Inter, sans-serif",
                  transition: "border-color 150ms ease",
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
                Edit profile
              </button>
            )}

            {saveMsg && (
              <span style={{ fontSize: "12px", color: "#10b981", fontFamily: "JetBrains Mono, monospace" }}>
                ✓ {saveMsg}
              </span>
            )}
          </div>

          {!editing ? (
            /* Profile view */
            <div>
              <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
                <h1 style={{ fontFamily: "DM Serif Display, serif", fontSize: "22px", margin: 0, letterSpacing: "-0.02em" }}>
                  {profile.displayName || profile.username}
                </h1>
                {profile.displayName && (
                  <span style={{ fontSize: "13px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                    u/{profile.username}
                  </span>
                )}
              </div>

              {profile.bio && (
                <p style={{ fontSize: "13px", color: "var(--secondary-foreground)", margin: "8px 0 0", lineHeight: 1.6 }}>
                  {profile.bio}
                </p>
              )}

              <div style={{ display: "flex", gap: "20px", marginTop: "14px", flexWrap: "wrap" }}>
                <Stat label="Karma" value={formatKarma(profile.karma)} color="#f59e0b" />
                <Stat label="Posts" value={String(posts.length)} color="var(--secondary-foreground)" />
                <Stat label="Joined" value={formatJoined(profile.createdAt)} color="var(--secondary-foreground)" />
              </div>
            </div>
          ) : (
            /* Edit form */
            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <h2 style={{ fontFamily: "DM Serif Display, serif", fontSize: "18px", margin: 0 }}>
                Edit profile
              </h2>

              {/* Display name */}
              <div>
                <label style={labelStyle}>Display name</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, 30))}
                  placeholder={profile.username}
                  maxLength={30}
                  style={inputStyle}
                />
                <p style={{ fontSize: "11px", color: "#6b6b78", margin: "3px 0 0" }}>
                  Shown instead of your username. Leave blank to use username.
                </p>
              </div>

              {/* Bio */}
              <div>
                <label style={labelStyle}>Bio</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value.slice(0, 200))}
                  placeholder="A short bio about yourself…"
                  rows={3}
                  maxLength={200}
                  style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
                />
                <p style={{ fontSize: "11px", color: "#6b6b78", margin: "3px 0 0" }}>
                  {bio.length}/200
                </p>
              </div>

              {/* Avatar color */}
              <div>
                <label style={labelStyle}>Avatar color</label>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "4px" }}>
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAvatarColor(c)}
                      style={{
                        width: "28px",
                        height: "28px",
                        borderRadius: "50%",
                        background: c,
                        border: avatarColor === c ? "3px solid var(--foreground)" : "3px solid transparent",
                        cursor: "pointer",
                        flexShrink: 0,
                        transition: "border-color 150ms ease",
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Avatar image */}
              <div>
                <label style={labelStyle}>Avatar image (optional)</label>
                <p style={{ fontSize: "11px", color: "#6b6b78", margin: "0 0 8px" }}>
                  Replaces your initial inside the avatar circle.
                </p>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div
                    style={{
                      width: "48px",
                      height: "48px",
                      borderRadius: "50%",
                      background: avatarImage ? undefined : avatarColor,
                      backgroundImage: avatarImage ? `url(${avatarImage})` : undefined,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "18px",
                      fontWeight: 700,
                      color: "#0d0d0f",
                      flexShrink: 0,
                    }}
                  >
                    {!avatarImage && (displayName?.[0] || profile.username[0]).toUpperCase()}
                  </div>

                  <label
                    style={{
                      ...ghostBtn,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "7px 14px",
                    }}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                    Upload image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarFileChange}
                      style={{ display: "none" }}
                    />
                  </label>

                  {avatarImage && (
                    <button type="button" onClick={() => setAvatarImage("")} style={ghostBtn}>
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {/* Preview */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "12px",
                  background: "var(--secondary)",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "50%",
                    background: avatarImage ? undefined : avatarColor,
                    backgroundImage: avatarImage ? `url(${avatarImage})` : undefined,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "16px",
                    fontWeight: 700,
                    color: "#0d0d0f",
                    flexShrink: 0,
                  }}
                >
                  {!avatarImage && (displayName?.[0] || profile.username[0]).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--foreground)" }}>
                    {displayName || profile.username}
                  </div>
                  {displayName && (
                    <div style={{ fontSize: "11px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                      u/{profile.username}
                    </div>
                  )}
                </div>
                <span style={{ marginLeft: "auto", fontSize: "11px", color: "#6b6b78" }}>preview</span>
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setDisplayName(profile.displayName ?? "");
                    setBio(profile.bio ?? "");
                    setAvatarColor(profile.avatarColor);
                    setAvatarImage(profile.avatarImage ?? "");
                  }}
                  style={ghostBtn}
                >
                  Cancel
                </button>
                <button type="submit" style={primaryBtn}>
                  Save changes
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Posts */}
      <div>
        <h2 style={{ fontFamily: "DM Serif Display, serif", fontSize: "16px", margin: "0 0 12px", color: "var(--secondary-foreground)", letterSpacing: "0.02em" }}>
          POSTS BY u/{profile.username}
        </h2>
        {posts.length === 0 ? (
          <div style={{ textAlign: "center", padding: "32px", color: "#6b6b78", background: "var(--card)", border: "1px solid var(--border)", borderRadius: "8px" }}>
            <p style={{ fontSize: "13px", margin: 0 }}>No posts yet.</p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {posts.map((post) => (
              <PostCard key={post.id} post={post} onNavigate={onNavigate} onAuthRequired={onAuthRequired} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div>
      <div style={{ fontSize: "16px", fontWeight: 700, color, fontFamily: "JetBrains Mono, monospace" }}>
        {value}
      </div>
      <div style={{ fontSize: "10px", color: "#6b6b78", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "JetBrains Mono, monospace" }}>
        {label}
      </div>
    </div>
  );
}

function formatKarma(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function formatJoined(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: "12px",
  fontWeight: 600,
  color: "var(--secondary-foreground)",
  fontFamily: "Inter, sans-serif",
  letterSpacing: "0.02em",
  marginBottom: "6px",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  background: "var(--secondary)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  color: "var(--foreground)",
  fontSize: "13px",
  fontFamily: "Inter, sans-serif",
  outline: "none",
  boxSizing: "border-box",
  transition: "border-color 150ms ease",
};

const primaryBtn: React.CSSProperties = {
  padding: "8px 18px",
  background: "#f59e0b",
  color: "#0d0d0f",
  border: "none",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
};

const ghostBtn: React.CSSProperties = {
  padding: "8px 14px",
  background: "transparent",
  color: "var(--foreground)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 500,
  fontFamily: "Inter, sans-serif",
};

const linkBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  color: "#6b6b78",
  fontSize: "13px",
  fontFamily: "Inter, sans-serif",
  padding: 0,
};
