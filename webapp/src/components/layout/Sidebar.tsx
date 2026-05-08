import { NavLink } from "react-router-dom";
import { Activity, Cog, LayoutDashboard, Network } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

const baseLinks = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true, adminOnly: false },
  { to: "/sites", label: "Sites", icon: Network, end: false, adminOnly: false },
  { to: "/settings", label: "Settings", icon: Cog, end: false, adminOnly: true },
];

export function Sidebar() {
  const { user } = useAuth();
  const links = baseLinks.filter((l) => !l.adminOnly || user?.role === "admin");
  return (
    <aside className="w-60 shrink-0 border-r border-border/60 bg-card/40 backdrop-blur-xl flex flex-col">
      <div className="h-16 flex items-center gap-3 px-5 border-b border-border/60">
        <div className="relative h-8 w-8 rounded-lg bg-gradient-to-br from-primary to-cyan-400 grid place-items-center shadow-lg shadow-primary/30">
          <Activity className="h-4 w-4 text-primary-foreground" strokeWidth={3} />
          <span className="absolute inset-0 rounded-lg ring-1 ring-white/20" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">ZTB Automation</div>
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">v2.1</div>
        </div>
      </div>
      <nav className="flex-1 p-3 space-y-1">
        {links.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all",
                "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                isActive &&
                  "bg-gradient-to-r from-primary/15 to-transparent text-foreground shadow-[inset_2px_0_0_hsl(var(--primary))]"
              )
            }
          >
            <l.icon className="h-4 w-4" />
            {l.label}
          </NavLink>
        ))}
      </nav>
      <div className="p-4 text-[10px] uppercase tracking-widest text-muted-foreground border-t border-border/60">
        ZTB · ZPA · VRRP
      </div>
    </aside>
  );
}
