import { useQuery } from "@tanstack/react-query";
import { LogOut, ShieldAlert, ShieldCheck, ShieldOff, Loader2, UserCircle } from "lucide-react";
import { api, type AuthStatus } from "@/lib/api";
import { formatDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

type Slot = AuthStatus["ztb"];

function StatusPill({ label, configured, slot }: { label: string; configured: boolean; slot?: Slot }) {
  if (!configured) {
    return (
      <Badge variant="secondary" className="gap-1.5">
        <ShieldOff className="h-3 w-3" /> {label} not configured
      </Badge>
    );
  }
  if (!slot?.has_token) {
    return (
      <Badge variant="warning" className="gap-1.5">
        <Loader2 className="h-3 w-3 animate-spin" /> {label} signing in…
      </Badge>
    );
  }
  if (slot.expired) {
    return (
      <Badge variant="warning" className="gap-1.5">
        <ShieldAlert className="h-3 w-3" /> {label} expired · refreshing…
      </Badge>
    );
  }
  return (
    <Badge variant="success" className="gap-1.5">
      <ShieldCheck className="h-3 w-3" /> {label} · {formatDuration(slot.seconds_remaining)}
    </Badge>
  );
}

export function TopBar() {
  const { user, logout } = useAuth();
  const { data } = useQuery({
    queryKey: ["auth-status"],
    queryFn: api.authStatus,
    // Poll faster when something needs attention; backend auto-refreshes in the background.
    refetchInterval: (q) => {
      const d = q.state.data as AuthStatus | undefined;
      const ztbBad = d?.ztb_configured && (!d.ztb.has_token || d.ztb.expired);
      const zpaBad = d?.zpa_configured && (!d.zpa.has_token || d.zpa.expired);
      return ztbBad || zpaBad ? 4_000 : 20_000;
    },
  });

  return (
    <header className="h-16 px-6 border-b border-border/60 bg-card/30 backdrop-blur-xl flex items-center justify-between sticky top-0 z-30">
      <div>
        <div className="text-xs uppercase tracking-widest text-muted-foreground">Zscaler</div>
        <div className="text-sm font-semibold tracking-tight">Site Provisioning Console</div>
      </div>
      <div className="flex items-center gap-2">
        <StatusPill label="ZTB" configured={!!data?.ztb_configured} slot={data?.ztb} />
        <StatusPill label="ZPA" configured={!!data?.zpa_configured} slot={data?.zpa} />
        {user && (
          <div className="ml-3 pl-3 border-l border-border/60 flex items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <UserCircle className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">{user.username}</span>
              <Badge variant={user.role === "admin" ? "default" : "secondary"} className="text-[10px]">
                {user.role}
              </Badge>
            </div>
            <Button size="icon" variant="ghost" onClick={logout} title="Sign out">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
