import { useState } from "react";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";
import { PostsProvider } from "./context/PostsContext";
import { ToastProvider } from "./components/Toast";
import NavBar from "./components/NavBar";
import FeedPage from "./pages/FeedPage";
import PostDetailPage from "./pages/PostDetailPage";
import AuthPage from "./pages/AuthPage";
import SubmitPage from "./pages/SubmitPage";
import CommunityPage from "./pages/CommunityPage";
import ProfilePage from "./pages/ProfilePage";
import AdminPanel from "./pages/AdminPanel";
import SearchPage from "./pages/SearchPage";
import type { Page } from "./types";

export default function App() {
  const [page, setPage] = useState<Page>({ name: "feed" });

  function navigate(next: Page) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function requireAuth() {
    setPage({ name: "auth", mode: "login" });
  }

  const hideNav = page.name === "auth";

  return (
    <ThemeProvider>
      <AuthProvider>
        <PostsProvider>
          <ToastProvider>
            <div style={{ minHeight: "100vh", background: "var(--background)", color: "var(--foreground)" }}>
              {!hideNav && <NavBar currentPage={page} onNavigate={navigate} />}

              <main>
                {page.name === "feed" && (
                  <FeedPage onNavigate={navigate} onAuthRequired={requireAuth} />
                )}
                {page.name === "post" && (
                  <PostDetailPage postId={page.postId} onNavigate={navigate} onAuthRequired={requireAuth} />
                )}
                {page.name === "auth" && (
                  <AuthPage mode={page.mode} onNavigate={navigate} />
                )}
                {page.name === "submit" && (
                  <SubmitPage communityId={page.communityId} onNavigate={navigate} />
                )}
                {page.name === "community" && (
                  <CommunityPage communityId={page.communityId} onNavigate={navigate} onAuthRequired={requireAuth} />
                )}
                {page.name === "profile" && (
                  <ProfilePage userId={page.userId} onNavigate={navigate} onAuthRequired={requireAuth} />
                )}
                {page.name === "search" && (
                  <SearchPage query={page.query} onNavigate={navigate} onAuthRequired={requireAuth} />
                )}
                {page.name === "admin" && (
                  <AdminPanel onNavigate={navigate} />
                )}
              </main>
            </div>
          </ToastProvider>
        </PostsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
