import type { ReactNode } from "react";

interface Props {
  children: ReactNode;
  sidebar: ReactNode;
}

/**
 * Two-column page: the main column scrolls with the page, while the sidebar
 * sticks under the navbar and scrolls on its own when it's taller than the
 * window. Below 900px the sidebar stacks under the main column (see index.css).
 */
export default function SidebarLayout({ children, sidebar }: Props) {
  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "20px 16px" }}>
      <div className="layout-with-sidebar">
        <div style={{ minWidth: 0 }}>{children}</div>
        <aside className="layout-sidebar">{sidebar}</aside>
      </div>
    </div>
  );
}
