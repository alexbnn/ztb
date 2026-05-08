import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Rocket, Trash2, RefreshCw, Network as NetworkIcon } from "lucide-react";
import type { DeployTarget } from "./SiteDeployDialog";
import ActivationDialog from "./ActivationDialog";
import RemoteSitesPanel from "@/components/RemoteSitesPanel";
import { toast } from "sonner";
import { api, type Site } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import VlanEditor from "./VlanEditor";
import SiteDeployDialog from "./SiteDeployDialog";

const VISIBLE_COLS: { key: keyof Site; label: string; minW?: string }[] = [
  { key: "site_name", label: "Site", minW: "min-w-[160px]" },
  { key: "template_name", label: "Template", minW: "min-w-[180px]" },
  { key: "gateway_name", label: "Gateway A", minW: "min-w-[140px]" },
  { key: "gateway_name_b", label: "Gateway B", minW: "min-w-[140px]" },
  { key: "wan0_ip", label: "WAN0 IP", minW: "min-w-[130px]" },
  { key: "wan1_ip", label: "WAN1 IP", minW: "min-w-[130px]" },
  { key: "zia_location_name", label: "ZIA Location", minW: "min-w-[150px]" },
  { key: "city", label: "City", minW: "min-w-[120px]" },
  { key: "country", label: "Country", minW: "min-w-[140px]" },
  { key: "tz", label: "Timezone", minW: "min-w-[200px]" },
];

// Common country names (sent to the backend, which normalizes to the ZIA enum).
const COMMON_COUNTRIES = [
  "United States", "Canada", "Mexico", "Brazil",
  "United Kingdom", "Germany", "France", "Spain", "Italy", "Netherlands",
  "Switzerland", "Ireland", "Sweden", "Norway", "Finland", "Denmark", "Poland",
  "Austria", "Belgium", "Portugal",
  "United Arab Emirates", "South Africa",
  "India", "Japan", "China", "Singapore", "South Korea",
  "Australia", "New Zealand",
];

// Common ZIA timezone enum values (UPPERCASE_WITH_UNDERSCORES). Free-text allowed.
const COMMON_TZ = [
  "UNITED_STATES_AMERICA_NEW_YORK",
  "UNITED_STATES_AMERICA_CHICAGO",
  "UNITED_STATES_AMERICA_DENVER",
  "UNITED_STATES_AMERICA_LOS_ANGELES",
  "UNITED_STATES_AMERICA_PHOENIX",
  "UNITED_STATES_AMERICA_ANCHORAGE",
  "UNITED_STATES_PACIFIC_HONOLULU",
  "CANADA_AMERICA_TORONTO",
  "CANADA_AMERICA_VANCOUVER",
  "MEXICO_AMERICA_MEXICO_CITY",
  "UNITED_KINGDOM_EUROPE_LONDON",
  "FRANCE_EUROPE_PARIS",
  "GERMANY_EUROPE_BERLIN",
  "NETHERLANDS_EUROPE_AMSTERDAM",
  "SPAIN_EUROPE_MADRID",
  "ITALY_EUROPE_ROME",
  "SWITZERLAND_EUROPE_ZURICH",
  "INDIA_ASIA_KOLKATA",
  "JAPAN_ASIA_TOKYO",
  "SINGAPORE_ASIA_SINGAPORE",
  "AUSTRALIA_AUSTRALIA_SYDNEY",
  "BRAZIL_AMERICA_SAO_PAULO",
];

export default function Sites() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["sites"], queryFn: api.listSites });
  const ziaLocations = useQuery({
    queryKey: ["zia-locations"],
    queryFn: api.remoteZiaLocations,
    staleTime: 5 * 60_000,
  });
  const remoteSites = useQuery({
    queryKey: ["remote-sites"],
    queryFn: api.remoteSites,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const [editingSiteId, setEditingSiteId] = useState<number | null>(null);
  const [activationSiteId, setActivationSiteId] = useState<number | null>(null);
  const [deployTarget, setDeployTarget] = useState<DeployTarget | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Site | null>(null);
  const rows = data?.rows ?? [];
  const markedCount = rows.filter((r) => r.post === 1).length;

  const remoteByName = new Map<string, { status: string; is_ha: boolean }>();
  (remoteSites.data?.sites ?? []).forEach((s) =>
    remoteByName.set(s.name.toLowerCase(), { status: s.status || "", is_ha: s.is_ha })
  );

  const refresh = () => qc.invalidateQueries({ queryKey: ["sites"] });

  const patch = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Site> }) => api.patchSite(id, data),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(`Update failed: ${e.message}`),
  });

  const create = useMutation({
    mutationFn: (data: Partial<Site> & { site_name: string }) => api.createSite(data),
    onSuccess: () => {
      toast.success("Site created");
      refresh();
      setAddOpen(false);
    },
    onError: (e: Error) => toast.error(`Create failed: ${e.message}`),
  });

  const [decommission, setDecommission] = useState(true);
  const remove = useMutation({
    mutationFn: ({ id, decom }: { id: number; decom: boolean }) => api.deleteSite(id, decom),
    onSuccess: (data) => {
      const r = data.remote;
      if (!r?.attempted) {
        toast.success("Site deleted (local only)");
      } else if (!r.found) {
        toast.success("Site deleted — was no longer in the tenant");
      } else if (r.already_deleted) {
        toast.success("Site deleted — was already gone from the tenant");
      } else {
        toast.success("Site decommissioned and removed");
      }
      refresh();
      qc.invalidateQueries({ queryKey: ["remote-sites"] });
      setConfirmDelete(null);
    },
    onError: (e: Error) => toast.error(`Delete failed: ${e.message}`),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Sites</h1>
          <p className="text-muted-foreground mt-1">
            Edits save on blur. Toggle <span className="font-medium text-foreground">Mark</span> on the rows you want, then click{" "}
            <span className="font-medium text-foreground">Deploy</span> — dry run runs first; real deploy fires automatically if it passes.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={refresh}>
            <RefreshCw /> Reload
          </Button>
          <Button variant="outline" onClick={() => setAddOpen(true)}>
            <Plus /> Add site
          </Button>
          <Button
            disabled={markedCount === 0}
            onClick={() => setDeployTarget({ kind: "batch", markedCount })}
            className={markedCount > 0 ? "glow" : ""}
          >
            <Rocket /> Deploy {markedCount > 0 ? `(${markedCount})` : ""}
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Configured sites</CardTitle>
            <CardDescription>
              {isLoading ? "loading…" : `${rows.length} site${rows.length === 1 ? "" : "s"}`}
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-xs">
            {rows.filter((r) => r.post === 1).length} ready to deploy
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60 bg-muted/30 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Status</th>
                  {VISIBLE_COLS.map((c) => (
                    <th key={String(c.key)} className="px-3 py-3 font-medium">
                      {c.label}
                    </th>
                  ))}
                  <th className="px-3 py-3 font-medium">VLANs</th>
                  <th className="px-3 py-3 font-medium text-center">Mark</th>
                  <th className="px-3 py-3 font-medium text-center">ZPA</th>
                  <th className="px-3 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const remote = remoteByName.get(row.site_name.toLowerCase());
                  return (
                    <SiteRow
                      key={row.id}
                      site={row}
                      remoteStatus={remote?.status ?? null}
                      ziaLocations={ziaLocations.data?.locations ?? []}
                      onPatch={(data) => patch.mutate({ id: row.id, data })}
                      onEditVlans={() => setEditingSiteId(row.id)}
                      onShowActivation={() => setActivationSiteId(row.id)}
                      onDelete={() => setConfirmDelete(row)}
                    />
                  );
                })}
                {rows.length === 0 && !isLoading && (
                  <tr>
                    <td colSpan={VISIBLE_COLS.length + 5} className="px-3 py-12 text-center text-muted-foreground">
                      No sites yet. Click <span className="font-medium text-foreground">Add site</span> or pull one from the API.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <RemoteSitesPanel localSites={rows} />

      <VlanEditor
        siteId={editingSiteId}
        siteName={rows.find((r) => r.id === editingSiteId)?.site_name ?? ""}
        open={editingSiteId !== null}
        onClose={() => setEditingSiteId(null)}
      />

      <SiteDeployDialog
        target={deployTarget}
        onClose={() => setDeployTarget(null)}
        onDeployed={refresh}
      />

      <ActivationDialog
        siteId={activationSiteId}
        siteName={rows.find((r) => r.id === activationSiteId)?.site_name ?? ""}
        open={activationSiteId !== null}
        onClose={() => setActivationSiteId(null)}
      />

      <AddSiteDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={(data) => create.mutate(data)}
        pending={create.isPending}
      />

      <Dialog
        open={!!confirmDelete}
        onOpenChange={(v) => {
          if (!v) {
            setConfirmDelete(null);
            setDecommission(true);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete site?</DialogTitle>
            <DialogDescription>
              <span className="font-mono">{confirmDelete?.site_name}</span> will be removed from the local database
              {decommission ? (
                <> and <strong>decommissioned from the ZTB tenant</strong> (gateways and VLANs deleted).</>
              ) : (
                <>. The tenant resource will be left running.</>
              )}
              {decommission && <span className="block mt-2 text-amber-400">This cannot be undone.</span>}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 rounded-lg border border-border/50 bg-muted/30 px-3 py-2.5">
            <Switch
              id="decom"
              checked={decommission}
              onCheckedChange={setDecommission}
              disabled={remove.isPending}
            />
            <label htmlFor="decom" className="text-sm flex-1 cursor-pointer font-medium">
              Also decommission from ZTB tenant
            </label>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(null)} disabled={remove.isPending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                confirmDelete && remove.mutate({ id: confirmDelete.id, decom: decommission })
              }
            >
              <Trash2 /> {remove.isPending ? "Working…" : decommission ? "Delete & decommission" : "Delete local only"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DeployIndicator({ status }: { status: string | null }) {
  // status: null = not in tenant; "active" = live; anything else = degraded
  if (status === null) {
    return (
      <div className="status-idle inline-flex items-center gap-2 px-2.5 py-1 rounded-full">
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/50" />
        <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-muted-foreground">idle</span>
      </div>
    );
  }
  if (status.toLowerCase() === "active") {
    return (
      <div className="status-live inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-emerald-400">
        <span className="pulse-dot">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 inline-block" />
        </span>
        <span className="text-[10px] font-mono uppercase tracking-[0.18em]">live</span>
      </div>
    );
  }
  return (
    <div className="status-degraded inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-amber-400">
      <span className="pulse-dot">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400 inline-block" />
      </span>
      <span className="text-[10px] font-mono uppercase tracking-[0.18em]" title={status}>
        {status.length > 9 ? "deg" : status}
      </span>
    </div>
  );
}

function SiteRow({
  site,
  remoteStatus,
  ziaLocations,
  onPatch,
  onEditVlans,
  onShowActivation,
  onDelete,
}: {
  site: Site;
  remoteStatus: string | null;
  ziaLocations: { id: string | number; name: string }[];
  onPatch: (data: Partial<Site>) => void;
  onEditVlans: () => void;
  onShowActivation: () => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<Site>(site);
  const ziaListId = `zia-locations-${site.id}`;
  const tzListId = `tz-${site.id}`;
  const countryListId = `country-${site.id}`;
  const ziaResolves = !!draft.zia_location_name && ziaLocations.some(
    (l) => l.name.toLowerCase() === draft.zia_location_name.toLowerCase()
  );
  const newZia = !!draft.zia_location_name && !ziaResolves;
  const missingForCreate = newZia && (!draft.country.trim() || !draft.tz.trim());

  function commit(key: keyof Site) {
    const next = draft[key];
    if (next === site[key]) return;
    onPatch({ [key]: next } as Partial<Site>);
  }

  return (
    <tr className="border-b border-border/40 last:border-0 hover:bg-accent/20">
      <td className="px-3 py-2 align-middle">
        <DeployIndicator status={remoteStatus} />
      </td>
      {VISIBLE_COLS.map((c) => {
        const isZia = c.key === "zia_location_name";
        const isTz = c.key === "tz";
        const isCountry = c.key === "country";
        const listId = isZia ? ziaListId : isTz ? tzListId : isCountry ? countryListId : undefined;
        return (
          <td key={String(c.key)} className={`px-3 py-2 align-middle ${c.minW ?? ""}`}>
            <div className="relative">
              <Input
                list={listId}
                value={(draft[c.key] ?? "") as string}
                onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value } as Site)}
                onBlur={() => commit(c.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className={`h-8 text-xs font-mono ${
                  isZia && missingForCreate
                    ? "border-amber-500/60 focus-visible:ring-amber-500"
                    : ""
                }`}
              />
              {isZia && (
                <datalist id={ziaListId}>
                  {ziaLocations.map((l) => (
                    <option key={String(l.id)} value={l.name} />
                  ))}
                </datalist>
              )}
              {isTz && (
                <datalist id={tzListId}>
                  {COMMON_TZ.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              )}
              {isCountry && (
                <datalist id={countryListId}>
                  {COMMON_COUNTRIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </div>
            {isZia && newZia && (
              <span className={`text-[10px] mt-0.5 block ${missingForCreate ? "text-amber-400" : "text-emerald-400"}`}>
                {missingForCreate ? "⚠ new ZIA — needs Country + TZ" : "🆕 will create new ZIA location"}
              </span>
            )}
          </td>
        );
      })}
      <td className="px-3 py-2">
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={onEditVlans}>
            <NetworkIcon /> VLANs
          </Button>
          <Button size="sm" variant="outline" onClick={onShowActivation} title="Show activation code">
            <KeyRound />
          </Button>
        </div>
      </td>
      <td className="px-3 py-2 text-center">
        <Switch
          checked={site.post === 1}
          onCheckedChange={(c) => onPatch({ post: c ? 1 : 0 })}
        />
      </td>
      <td className="px-3 py-2 text-center">
        <Switch
          checked={site.appc_provision === 1}
          onCheckedChange={(c) => onPatch({ appc_provision: c ? 1 : 0 })}
        />
      </td>
      <td className="px-3 py-2 text-right">
        <Button size="icon" variant="ghost" onClick={onDelete}>
          <Trash2 className="text-destructive" />
        </Button>
      </td>
    </tr>
  );
}

function AddSiteDialog({
  open,
  onClose,
  onSubmit,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: { site_name: string; template_name: string; gateway_name: string; gateway_name_b: string }) => void;
  pending: boolean;
}) {
  const [name, setName] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [gw, setGw] = useState("");
  const [gwB, setGwB] = useState("");

  function reset() {
    setName("");
    setTemplateName("");
    setGw("");
    setGwB("");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add site</DialogTitle>
          <DialogDescription>You can edit the rest of the fields inline after creating.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="site_name" className="text-foreground">Site name *</Label>
            <Input id="site_name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tpl" className="text-foreground">Template name</Label>
            <Input id="tpl" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="gw" className="text-foreground">Gateway A</Label>
              <Input id="gw" value={gw} onChange={(e) => setGw(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gwb" className="text-foreground">Gateway B (HA)</Label>
              <Input id="gwb" value={gwB} onChange={(e) => setGwB(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={pending || !name.trim()}
            onClick={() => {
              onSubmit({
                site_name: name.trim(),
                template_name: templateName.trim(),
                gateway_name: gw.trim(),
                gateway_name_b: gwB.trim(),
              });
              reset();
            }}
          >
            <Plus /> {pending ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
