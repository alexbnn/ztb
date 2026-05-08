import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, MapPin, RefreshCw, Search, ServerCog, Cpu, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api, type RemoteSite } from "@/lib/api";
import { useDeployStream } from "@/hooks/useDeployStream";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export default function PullSite() {
  const qc = useQueryClient();
  const remote = useQuery({ queryKey: ["remote-sites"], queryFn: api.remoteSites, staleTime: 30_000 });
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<RemoteSite | null>(null);

  const filtered = useMemo(() => {
    const list = remote.data?.sites ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) =>
      [s.name, s.template_name, s.city, s.country, ...(s.gateway_names ?? [])]
        .filter(Boolean).join(" ").toLowerCase().includes(q)
    );
  }, [filter, remote.data]);

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Clone a site</h1>
          <p className="text-muted-foreground mt-1">
            Browse every site in your ZTB tenant. Pick one to clone its config + VLANs into the local database, then edit and deploy.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => qc.invalidateQueries({ queryKey: ["remote-sites"] })} disabled={remote.isFetching}>
            <RefreshCw className={remote.isFetching ? "animate-spin" : ""} /> Refresh
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 gap-4">
          <div>
            <CardTitle>Remote sites</CardTitle>
            <CardDescription>
              {remote.isLoading
                ? "Loading from /api/v2/Site/…"
                : remote.isError
                  ? <span className="text-destructive">{(remote.error as Error).message}</span>
                  : `${remote.data?.sites.length ?? 0} site${(remote.data?.sites.length ?? 0) === 1 ? "" : "s"} found`}
            </CardDescription>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by name, template, city…"
              className="pl-9 w-72"
            />
          </div>
        </CardHeader>
        <CardContent>
          {remote.isLoading ? (
            <SkeletonGrid />
          ) : (remote.data?.sites.length ?? 0) === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              No sites found in your tenant.
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">No matches for "{filter}".</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((s) => (
                <SiteCard key={String(s.site_id) || s.name} site={s} onPick={() => setPicked(s)} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <CloneDialog site={picked} onClose={() => setPicked(null)} />
    </div>
  );
}

function SiteCard({ site, onPick }: { site: RemoteSite; onPick: () => void }) {
  const location = [site.city, site.country].filter(Boolean).join(", ");
  return (
    <button
      onClick={onPick}
      className={cn(
        "group text-left rounded-xl border border-border/60 bg-card/80 p-5 transition-all",
        "hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg hover:shadow-primary/10"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold tracking-tight truncate">{site.name || "—"}</div>
          {location && (
            <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
              <MapPin className="h-3 w-3" /> {location}
            </div>
          )}
        </div>
        {site.is_ha ? <Badge variant="default">HA</Badge> : <Badge variant="secondary">Standalone</Badge>}
      </div>

      <div className="mt-4 space-y-1.5 text-xs">
        {site.template_name && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <ServerCog className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-mono">{site.template_name}</span>
          </div>
        )}
        {site.gateway_names.length > 0 && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Cpu className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-mono">{site.gateway_names.join(", ")}</span>
          </div>
        )}
        {site.status && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="capitalize">{String(site.status).toLowerCase()}</span>
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-end text-primary text-xs font-medium opacity-0 group-hover:opacity-100 transition-opacity">
        <Copy className="h-3.5 w-3.5 mr-1" /> Clone this site
      </div>
    </button>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border/60 bg-card/40 p-5 h-40 animate-pulse" />
      ))}
    </div>
  );
}

function CloneDialog({ site, onClose }: { site: RemoteSite | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { lines, running, connected, send, lastResult } = useDeployStream();
  const [includeWan, setIncludeWan] = useState(false);
  const [includeHa, setIncludeHa] = useState(false);
  const [overrideName, setOverrideName] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Reset when a new site is picked
  useEffect(() => {
    setIncludeWan(false);
    setIncludeHa(false);
    setOverrideName("");
  }, [site?.name]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [lines]);

  // After a successful clone, refresh local sites
  useEffect(() => {
    if (lastResult && (lastResult as { site_id?: number }).site_id) {
      toast.success(`Cloned "${site?.name}" into the database`);
      qc.invalidateQueries({ queryKey: ["sites"] });
    }
  }, [lastResult, qc, site?.name]);

  if (!site) return null;
  const isOpen = !!site;
  const cloned = !!lastResult && (lastResult as { site_id?: number }).site_id != null;

  function clone() {
    send({
      action: "pull_site",
      site_name: site!.name,
      include_wan: includeWan,
      include_ha: includeHa,
      // override is informational for now; backend ignores extra fields
      override_name: overrideName.trim() || undefined,
    });
  }

  return (
    <Dialog open={isOpen} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Copy className="h-4 w-4 text-primary" /> Clone "{site.name}"
          </DialogTitle>
          <DialogDescription>
            This pulls the site config and VLANs from your ZTB tenant into the local database. Your remote site is not modified.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="override" className="text-foreground">Local name (optional)</Label>
            <Input
              id="override"
              placeholder={site.name}
              value={overrideName}
              onChange={(e) => setOverrideName(e.target.value)}
              disabled={running || cloned}
            />
            <span className="text-[11px] text-muted-foreground">
              Leave blank to keep the original name. Edit gateway names on the Sites page before deploying.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-3">
              <Switch id="wan" checked={includeWan} onCheckedChange={setIncludeWan} disabled={running || cloned} />
              <Label htmlFor="wan" className="text-foreground">Include WAN VLANs</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="ha" checked={includeHa} onCheckedChange={setIncludeHa} disabled={running || cloned} />
              <Label htmlFor="ha" className="text-foreground">Include HA VLANs</Label>
            </div>
          </div>

          <div className="rounded-lg border border-border/50 bg-[#0a0e14] overflow-hidden">
            <div className="px-3 py-1.5 border-b border-border/50 flex items-center justify-between bg-muted/30">
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">~ progress</span>
              <Badge variant={connected ? "success" : "destructive"} className="text-[10px]">
                <span className={cn("mr-1.5 inline-block h-1.5 w-1.5 rounded-full", connected ? "bg-emerald-400" : "bg-destructive")} />
                {connected ? "ready" : "disconnected"}
              </Badge>
            </div>
            <div ref={scrollRef} className="h-48 overflow-auto scrollbar-thin font-mono text-xs leading-relaxed p-3">
              {lines.length === 0 ? (
                <div className="text-muted-foreground italic">Idle. Click Clone to start.</div>
              ) : (
                lines.map((l, i) => (
                  <div key={i} className="whitespace-pre-wrap break-all">
                    {typeof l.data === "string" ? l.data : JSON.stringify(l.data)}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={running}>
            {cloned ? "Close" : "Cancel"}
          </Button>
          {!cloned ? (
            <Button onClick={clone} disabled={!connected || running} className="glow">
              <Copy /> {running ? "Cloning…" : "Clone site"}
            </Button>
          ) : (
            <Button asChild>
              <a href="/sites">Open in Sites →</a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
