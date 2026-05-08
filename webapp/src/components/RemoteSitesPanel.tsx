import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy, MapPin, RefreshCw, Search, ServerCog, Cpu, ShieldCheck, Check, Trash2, AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { api, type RemoteSite, type Site } from "@/lib/api";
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

export default function RemoteSitesPanel({ localSites }: { localSites: Site[] }) {
  const qc = useQueryClient();
  const remote = useQuery({ queryKey: ["remote-sites"], queryFn: api.remoteSites, staleTime: 30_000 });
  const [filter, setFilter] = useState("");
  const [showCloned, setShowCloned] = useState(false);
  const [picked, setPicked] = useState<RemoteSite | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RemoteSite | null>(null);

  const deleteRemote = useMutation({
    mutationFn: (s: RemoteSite) => api.deleteRemoteSite(s.name, true),
    onSuccess: (data, s) => {
      const local = data.deleted_local_ids.length;
      if (!data.remote.found) {
        toast.success(`"${s.name}" wasn't in the tenant anymore${local ? " — local copy removed" : ""}`);
      } else if (data.remote.already_deleted) {
        toast.success(`"${s.name}" was already deleted on the tenant${local ? " — local copy removed" : ""}`);
      } else {
        toast.success(`Deleted "${s.name}" from ZTB tenant${local ? " (and local DB)" : ""}`);
      }
      qc.invalidateQueries({ queryKey: ["remote-sites"] });
      qc.invalidateQueries({ queryKey: ["sites"] });
      setConfirmDelete(null);
    },
    onError: (e: Error) => toast.error(`Delete failed: ${e.message}`),
  });

  const localNames = useMemo(
    () => new Set(localSites.map((s) => s.site_name.toLowerCase())),
    [localSites]
  );

  const { all, filtered, hiddenCount } = useMemo(() => {
    const list = remote.data?.sites ?? [];
    const q = filter.trim().toLowerCase();
    const filteredText = q
      ? list.filter((s) =>
          [s.name, s.template_name, s.city, s.country, ...(s.gateway_names ?? [])]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q)
        )
      : list;
    const cloned = filteredText.filter((s) => localNames.has(s.name.toLowerCase()));
    const visible = showCloned ? filteredText : filteredText.filter((s) => !localNames.has(s.name.toLowerCase()));
    return { all: list, filtered: visible, hiddenCount: cloned.length };
  }, [filter, remote.data, localNames, showCloned]);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 gap-4 flex-wrap">
        <div>
          <CardTitle>Available to clone</CardTitle>
          <CardDescription>
            {remote.isLoading
              ? "Loading from /api/v2/Site/…"
              : remote.isError
                ? <span className="text-destructive">{(remote.error as Error).message}</span>
                : `${all.length} site${all.length === 1 ? "" : "s"} in your tenant${
                    !showCloned && hiddenCount > 0 ? ` · ${hiddenCount} already cloned` : ""
                  }`}
          </CardDescription>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Switch id="show-cloned" checked={showCloned} onCheckedChange={setShowCloned} />
            <Label htmlFor="show-cloned" className="text-foreground text-xs">Show cloned</Label>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter…"
              className="pl-9 w-56"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => qc.invalidateQueries({ queryKey: ["remote-sites"] })}
            disabled={remote.isFetching}
          >
            <RefreshCw className={remote.isFetching ? "animate-spin" : ""} /> Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {remote.isLoading ? (
          <SkeletonGrid />
        ) : all.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground">No sites found in your tenant.</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground">
            {filter ? `No matches for "${filter}".` : "All remote sites have been cloned. Toggle 'Show cloned' to see them."}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((s) => (
              <SiteCard
                key={String(s.site_id) || s.name}
                site={s}
                alreadyCloned={localNames.has(s.name.toLowerCase())}
                onPick={() => setPicked(s)}
                onDelete={() => setConfirmDelete(s)}
              />
            ))}
          </div>
        )}
      </CardContent>

      <CloneDialog site={picked} onClose={() => setPicked(null)} />

      <Dialog open={!!confirmDelete} onOpenChange={(v) => !v && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-4 w-4" /> Delete from ZTB tenant?
            </DialogTitle>
            <DialogDescription>
              This will <strong>permanently</strong> delete <span className="font-mono">{confirmDelete?.name}</span> from your ZTB tenant via{" "}
              <code className="text-xs">/api/v2/Site/&lt;uuid&gt;</code>, including its gateways and VLANs. The matching local row will also be removed.
              <span className="block mt-2 text-amber-400">This cannot be undone.</span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(null)} disabled={deleteRemote.isPending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteRemote.isPending}
              onClick={() => confirmDelete && deleteRemote.mutate(confirmDelete)}
            >
              <Trash2 /> {deleteRemote.isPending ? "Deleting…" : "Delete from tenant"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function SiteCard({
  site,
  alreadyCloned,
  onPick,
  onDelete,
}: {
  site: RemoteSite;
  alreadyCloned: boolean;
  onPick: () => void;
  onDelete: () => void;
}) {
  const location = [site.city, site.country].filter(Boolean).join(", ");
  return (
    <div
      className={cn(
        "group relative rounded-xl border border-border/60 bg-card/80 p-5 transition-all",
        "hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg hover:shadow-primary/10",
        alreadyCloned && "opacity-70"
      )}
    >
      {/* Hover delete (top-right) — separate from the clone click target */}
      <Button
        size="icon"
        variant="ghost"
        className="absolute top-2 right-2 h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
        title="Delete from ZTB tenant"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
      >
        <Trash2 className="text-destructive h-3.5 w-3.5" />
      </Button>

      {alreadyCloned && (
        <Badge variant="success" className="absolute top-2 left-2 text-[10px] gap-1">
          <Check className="h-3 w-3" /> cloned
        </Badge>
      )}

      <button onClick={onPick} className="block w-full text-left mt-4">
      <div className="flex items-start justify-between gap-3 pr-2">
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
        <Copy className="h-3.5 w-3.5 mr-1" /> {alreadyCloned ? "Clone again" : "Clone this site"}
      </div>
      </button>
    </div>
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

  useEffect(() => {
    setIncludeWan(false);
    setIncludeHa(false);
    setOverrideName("");
  }, [site?.name]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [lines]);

  useEffect(() => {
    if (lastResult && (lastResult as { site_id?: number }).site_id) {
      toast.success(`Cloned "${site?.name}" into the database`);
      qc.invalidateQueries({ queryKey: ["sites"] });
    }
  }, [lastResult, qc, site?.name]);

  if (!site) return null;
  const cloned = !!lastResult && (lastResult as { site_id?: number }).site_id != null;

  function clone() {
    send({
      action: "pull_site",
      site_name: site!.name,
      include_wan: includeWan,
      include_ha: includeHa,
      override_name: overrideName.trim() || undefined,
    });
  }

  return (
    <Dialog open={!!site} onOpenChange={(v) => !v && onClose()}>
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
              Leave blank to keep the original name.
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
                lines
                  .filter((l) => l.type !== "start" && l.type !== "end" && l.type !== "result")
                  .map((l, i) => (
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
            <Button onClick={onClose}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
