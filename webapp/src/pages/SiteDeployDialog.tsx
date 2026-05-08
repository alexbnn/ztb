import { useEffect, useRef } from "react";
import { CheckCircle2, Rocket, XCircle, Loader2 } from "lucide-react";
import { useDeployStream } from "@/hooks/useDeployStream";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type DeployTarget =
  | { kind: "single"; site_id: number; site_name: string }
  | { kind: "batch"; markedCount: number };

type Phase = "idle" | "dry_running" | "dry_failed" | "deploying" | "deployed" | "deploy_failed";

export default function SiteDeployDialog({
  target,
  onClose,
  onDeployed,
}: {
  target: DeployTarget | null;
  onClose: () => void;
  onDeployed?: () => void;
}) {
  const { lines, running, connected, send, lastResult, clear } = useDeployStream();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const startedRef = useRef(false);

  const isOpen = !!target;

  useEffect(() => {
    if (!target) {
      startedRef.current = false;
      clear();
      return;
    }
    if (!connected || startedRef.current) return;
    startedRef.current = true;
    if (target.kind === "single") {
      send({ action: "deploy_site", site_id: target.site_id, auto_deploy_after_dry_run: true });
    } else {
      send({ action: "bulk_create", auto_deploy_after_dry_run: true });
    }
  }, [target, connected, send, clear]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [lines]);

  // Notify parent once after a successful deploy completes
  const notifiedRef = useRef(false);
  useEffect(() => {
    if (running) return;
    if (notifiedRef.current) return;
    const r = lastResult as { deploy?: { ok?: boolean; fail?: number } | null } | null;
    if (r?.deploy && (r.deploy.ok === true || r.deploy.fail === 0)) {
      notifiedRef.current = true;
      onDeployed?.();
    }
  }, [running, lastResult, onDeployed]);

  useEffect(() => {
    if (!target) notifiedRef.current = false;
  }, [target]);

  const phase: Phase = (() => {
    if (!startedRef.current && !running) return "idle";
    const hasDryHeader = lines.some((l) => typeof l.data === "string" && l.data.includes("DRY RUN"));
    const hasDeployHeader = lines.some((l) => typeof l.data === "string" && l.data.includes("DEPLOYING"));
    const dryFailed = lines.some((l) => typeof l.data === "string" && (l.data.includes("Dry run failed") || l.data.includes("Dry run reported failures")));
    const result = lastResult as { ok?: boolean; deploy?: { ok?: boolean; fail?: number } | null } | null;

    if (running && hasDeployHeader) return "deploying";
    if (running) return "dry_running";
    if (!running && dryFailed) return "dry_failed";
    if (!running && result) {
      if (result.deploy === null || result.deploy === undefined) return "dry_failed";
      const okFlag = result.deploy.ok === true || result.deploy.fail === 0;
      return okFlag ? "deployed" : "deploy_failed";
    }
    return "idle";
  })();

  const phaseUI: Record<Phase, { label: string; variant: "default" | "success" | "warning" | "destructive" | "secondary"; icon: React.ReactNode }> = {
    idle: { label: "Connecting…", variant: "secondary", icon: <Loader2 className="h-3 w-3 animate-spin" /> },
    dry_running: { label: "Dry-run in progress", variant: "default", icon: <Loader2 className="h-3 w-3 animate-spin" /> },
    dry_failed: { label: "Dry-run failed — deploy aborted", variant: "destructive", icon: <XCircle className="h-3 w-3" /> },
    deploying: { label: "Deploying for real", variant: "warning", icon: <Loader2 className="h-3 w-3 animate-spin" /> },
    deployed: { label: "Deploy successful", variant: "success", icon: <CheckCircle2 className="h-3 w-3" /> },
    deploy_failed: { label: "Deploy failed", variant: "destructive", icon: <XCircle className="h-3 w-3" /> },
  };

  const { label, variant, icon } = phaseUI[phase];

  const title = target?.kind === "single"
    ? `Deploy "${target.site_name}"`
    : target?.kind === "batch"
      ? `Deploy ${target.markedCount} marked site${target.markedCount === 1 ? "" : "s"}`
      : "";

  return (
    <Dialog open={isOpen} onOpenChange={(v) => !v && !running && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Rocket className="h-4 w-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>
            A dry run runs first. If it passes, the real deploy starts automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <Badge variant={variant} className="gap-1.5">
            {icon} {label}
          </Badge>
          {!connected && <span className="text-xs text-destructive">Disconnected</span>}
        </div>

        <div className="rounded-lg border border-border/50 bg-[#0a0e14] overflow-hidden">
          <div className="px-3 py-1.5 border-b border-border/50 flex items-center justify-between bg-muted/30">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">~ progress</span>
          </div>
          <div ref={scrollRef} className="h-[420px] overflow-auto scrollbar-thin font-mono text-xs leading-relaxed p-3">
            {lines.length === 0 ? (
              <div className="text-muted-foreground italic">{connected ? "Waiting for first log line…" : "Connecting to backend…"}</div>
            ) : (
              lines.map((l, i) => {
                // Hide internal envelope events (start/end/result) — phase pill conveys these.
                if (l.type === "start" || l.type === "end" || l.type === "result") return null;
                const text =
                  typeof l.data === "string"
                    ? l.data
                    : l.data === undefined || l.data === null
                      ? `[${l.type}]`
                      : JSON.stringify(l.data);
                if (!text) return null;
                const colored =
                  text.includes("DRY RUN") && text.includes("───") ? "text-primary font-semibold" :
                  text.includes("DEPLOYING") && text.includes("───") ? "text-amber-400 font-semibold" :
                  text.startsWith("✅") || text.includes("OK  :") ? "text-emerald-400" :
                  text.startsWith("❌") || text.startsWith("ERR ") ? "text-destructive" :
                  text.startsWith("⚠️") || text.startsWith("WARN") ? "text-amber-400" : "";
                return (
                  <div key={i} className={cn("whitespace-pre-wrap break-all", colored)}>
                    {text}
                  </div>
                );
              })
            )}
            {running && (
              <div className="text-primary animate-pulse mt-1">▌</div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={running}>
            {running ? "Running…" : "Close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
