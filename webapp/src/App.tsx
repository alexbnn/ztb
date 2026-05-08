import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import Dashboard from "@/pages/Dashboard";
import Sites from "@/pages/Sites";
import Settings from "@/pages/Settings";
import Login from "@/pages/Login";
import { useAuth } from "@/lib/auth";

export default function App() {
  const { user, loading } = useAuth();
  const loc = useLocation();

  if (loading) {
    return (
      <div className="h-full grid place-items-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (!user) {
    if (loc.pathname === "/login") {
      return (
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Login />} />
        </Routes>
      );
    }
    return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  }

  return (
    <div className="flex h-full grid-bg">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar />
        <main className="flex-1 overflow-auto scrollbar-thin">
          <div className="mx-auto max-w-7xl p-8 animate-fade-in">
            <Routes>
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/" element={<Dashboard />} />
              <Route path="/sites" element={<Sites />} />
              <Route path="/pull" element={<Sites />} />
              <Route path="/deploy" element={<Sites />} />
              <Route
                path="/settings"
                element={user.role === "admin" ? <Settings /> : <Navigate to="/" replace />}
              />
            </Routes>
          </div>
        </main>
      </div>
    </div>
  );
}
