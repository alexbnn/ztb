import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink, KeyRound, Cpu, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

export default function ActivationDialog({
  siteId,
  siteName,
  open,
  onClose,
}: {
  siteId: number | null;
  siteName: string;
  open: boolean;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ["activation", siteId],
    queryFn: () => api.siteActivation(siteId!),
    enabled: open && !!siteId,
    staleTime: 10_000,
  });

  function copy(text: string, label: string) {
    navigator.clipboard.writeText(text).then(
      () => toast.success(`${label} copied`),
      () => toast.error("Couldn't copy")
    );
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" /> Gateway activation · {siteName}
          </DialogTitle>
          <DialogDescription>
            One-time bootstrap codes and URLs from <span className="font-mono">/api/v2/Gateway/?siteID=…</span>. Open the URL on the gateway VM to activate it.
          </DialogDescription>
        </DialogHeader>

        {q.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Fetching from ZTB…
          </div>
        ) : q.isError ? (
          <div className="text-destructive text-sm py-4">{(q.error as Error).message}</div>
        ) : (q.data?.gateways.length ?? 0) === 0 ? (
          <div className="text-muted-foreground py-6 text-center">No gateways found for this site.</div>
        ) : (
          <div className="space-y-3">
            {q.data!.gateways.map((g) => (
              <div key={g.gateway_id} className="rounded-lg border border-border/60 bg-card/60 p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold tracking-tight flex items-center gap-2">
                      <Cpu className="h-3.5 w-3.5 text-primary" /> {g.gateway_name || "(unnamed)"}
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono mt-0.5 truncate">
                      gw_id: {g.gateway_id}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {g.operational_state && (
                      <Badge variant={g.health_color === "green" ? "success" : g.health_color === "red" ? "destructive" : "warning"}>
                        {g.operational_state}
                      </Badge>
                    )}
                    {g.running_version && (
                      <span className="text-[10px] text-muted-foreground font-mono">{g.running_version}</span>
                    )}
                  </div>
                </div>

                {g.activation_code && (
                  <div className="grid grid-cols-[80px_1fr_auto] items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Code</span>
                    <code className="font-mono font-semibold text-primary text-base tracking-wider">{g.activation_code}</code>
                    <Button size="sm" variant="outline" onClick={() => copy(g.activation_code, "Code")}>
                      <Copy /> Copy
                    </Button>
                  </div>
                )}

                {g.activation_link && (
                  <div className="grid grid-cols-[80px_1fr_auto] items-center gap-2 text-xs">
                    <span className="text-muted-foreground">URL</span>
                    <code className="font-mono truncate text-[10px]">{g.activation_link}</code>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => copy(g.activation_link, "URL")}>
                        <Copy />
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <a href={g.activation_link} target="_blank" rel="noreferrer">
                          <ExternalLink />
                        </a>
                      </Button>
                    </div>
                  </div>
                )}

                {g.gateway_ip && (
                  <div className="grid grid-cols-[80px_1fr] items-center gap-2 text-xs text-muted-foreground">
                    <span>IP</span>
                    <code className="font-mono">{g.gateway_ip}</code>
                  </div>
                )}

                {!g.activation_link && !g.activation_code && (
                  <div className="text-[11px] text-muted-foreground italic">
                    No activation data yet — gateway may already be activated, or hasn't checked in.
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
