import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { searchContent, type SearchResults } from "../services/api";
import { CommunityIcon } from "./SidebarCards";
import type { Page } from "../types";

interface Props {
  /** Current query when the search results page is open, so the box shows it. */
  initialQuery?: string;
  onNavigate: (page: Page) => void;
}

const MAX_SUGGESTIONS = 4;

type Suggestion = { label: string; sub: string; page: Page; community?: SearchResults["communities"][number] };

/**
 * Navbar search: live suggestions while typing, Enter for the full results
 * page, arrow keys to move, Esc to close, and "/" anywhere to focus.
 */
export default function SearchBox({ initialQuery = "", onNavigate }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => setQuery(initialQuery), [initialQuery]);

  // Debounced live search; stale responses are ignored.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const r = await searchContent(q);
      if (!cancelled) setResults(r);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // "/" focuses search from anywhere (except while typing in another field).
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const suggestions: Suggestion[] = results
    ? [
        ...results.communities.slice(0, MAX_SUGGESTIONS).map((c) => ({
          label: `v/${c.name}`,
          sub: "Community",
          page: { name: "community", communityId: c.id } as Page,
          community: c,
        })),
        ...results.posts.slice(0, MAX_SUGGESTIONS).map((p) => ({
          label: p.title,
          sub: `v/${p.communityName}`,
          page: { name: "post", postId: p.id } as Page,
        })),
      ]
    : [];
  const showMenu = open && query.trim().length > 0;

  function go(page: Page) {
    setOpen(false);
    setHighlight(-1);
    inputRef.current?.blur();
    onNavigate(page);
  }

  function submitSearch() {
    const q = query.trim();
    if (q) go({ name: "search", query: q });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // +1 for the "See all results" row at the end.
    const count = suggestions.length + 1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (h + 1) % count);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (h <= 0 ? count - 1 : h - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlight >= 0 && highlight < suggestions.length) go(suggestions[highlight].page);
      else submitSearch();
    } else if (e.key === "Escape") {
      if (showMenu) setOpen(false);
      else inputRef.current?.blur();
    }
  }

  return (
    <div style={{ position: "relative", flex: 1, maxWidth: "480px" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          background: "var(--secondary)",
          border: `1px solid ${open ? "#f59e0b66" : "var(--border)"}`,
          borderRadius: "6px",
          padding: "0 10px 0 12px",
          height: "36px",
          transition: "border-color 150ms ease",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b6b78" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Search VeriChat"
          aria-expanded={showMenu}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showMenu && highlight >= 0 ? `${listId}-${highlight}` : undefined}
          value={query}
          placeholder="Search VeriChat…"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setHighlight(-1);
          }}
          onFocus={() => setOpen(true)}
          // Delay so a click on a suggestion lands before the menu closes.
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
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
        {!query && (
          <kbd
            aria-hidden="true"
            style={{
              fontSize: "10px",
              fontFamily: "JetBrains Mono, monospace",
              color: "#6b6b78",
              border: "1px solid var(--border)",
              borderRadius: "4px",
              padding: "0 5px",
            }}
          >
            /
          </kbd>
        )}
      </div>

      {showMenu && (
        <div
          id={listId}
          role="listbox"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            right: 0,
            background: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "8px",
            boxShadow: "0 12px 32px #00000055",
            padding: "6px",
            zIndex: 200,
            maxHeight: "min(420px, 70vh)",
            overflowY: "auto",
          }}
        >
          {results && suggestions.length === 0 && (
            <div style={{ padding: "10px", fontSize: "12px", color: "#6b6b78" }}>No matches for “{query.trim()}”</div>
          )}
          {suggestions.map((s, i) => (
            <SuggestionRow
              key={`${s.sub}-${s.label}`}
              id={`${listId}-${i}`}
              active={i === highlight}
              onHover={() => setHighlight(i)}
              onSelect={() => go(s.page)}
            >
              {s.community ? (
                <CommunityIcon community={s.community} size={22} />
              ) : (
                <span style={{ width: "22px", textAlign: "center", color: "#6b6b78", fontSize: "12px" }} aria-hidden="true">
                  ¶
                </span>
              )}
              <span style={{ flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    display: "block",
                    fontSize: "13px",
                    color: "var(--foreground)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {s.label}
                </span>
                <span style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>{s.sub}</span>
              </span>
            </SuggestionRow>
          ))}
          <SuggestionRow
            id={`${listId}-${suggestions.length}`}
            active={highlight === suggestions.length}
            onHover={() => setHighlight(suggestions.length)}
            onSelect={submitSearch}
          >
            <span style={{ fontSize: "12px", color: "#f59e0b", padding: "2px 0" }}>
              See all results for “{query.trim()}” ↵
            </span>
          </SuggestionRow>
        </div>
      )}
    </div>
  );
}

function SuggestionRow({
  id,
  active,
  onHover,
  onSelect,
  children,
}: {
  id: string;
  active: boolean;
  onHover: () => void;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      onMouseEnter={onHover}
      // mousedown fires before the input's blur, so the click isn't lost.
      onMouseDown={(e) => {
        e.preventDefault();
        onSelect();
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "10px",
        padding: "7px 8px",
        borderRadius: "6px",
        cursor: "pointer",
        background: active ? "var(--secondary)" : "transparent",
      }}
    >
      {children}
    </div>
  );
}
