import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type Vlan } from "@/lib/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const VLAN_HEADERS: { key: keyof Vlan; label: string; minW?: string }[] = [
  { key: "name", label: "Name", minW: "min-w-[120px]" },
  { key: "tag", label: "Tag" },
  { key: "subnet", label: "Subnet", minW: "min-w-[110px]" },
  { key: "default_gateway", label: "Gateway", minW: "min-w-[120px]" },
  { key: "dhcp_start", label: "DHCP start", minW: "min-w-[120px]" },
  { key: "dhcp_end", label: "DHCP end", minW: "min-w-[120px]" },
  { key: "dhcp_service", label: "DHCP service" },
  { key: "interface", label: "Interface" },
  { key: "zone", label: "Zone" },
];

function isTrue(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v === 1;
  if (typeof v === "string") return ["1", "true", "yes", "on"].includes(v.toLowerCase());
  return false;
}

export default function VlanEditor({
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
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["vlans", siteId],
    queryFn: () => api.listVlans(siteId!),
    enabled: !!siteId && open,
  });

  const [rows, setRows] = useState<Vlan[]>([]);

  useEffect(() => {
    if (data?.rows) setRows(data.rows);
  }, [data]);

  const save = useMutation({
    mutationFn: () => api.replaceVlans(siteId!, rows),
    onSuccess: () => {
      toast.success("VLANs saved");
      qc.invalidateQueries({ queryKey: ["vlans", siteId] });
      onClose();
    },
    onError: (e: Error) => toast.error(`Save failed: ${e.message}`),
  });

  function update(idx: number, key: keyof Vlan, value: string | number | boolean) {
    setRows((p) => {
      const copy = [...p];
      copy[idx] = { ...copy[idx], [key]: value } as Vlan;
      return copy;
    });
  }

  function addRow() {
    setRows((p) => [
      ...p,
      {
        name: "",
        tag: "",
        subnet: "",
        default_gateway: "",
        dhcp_start: "",
        dhcp_end: "",
        dhcp_service: "inherit",
        interface: "",
        zone: "LAN Zone",
        enabled: true,
        share_over_vpn: false,
      },
    ]);
  }

  function removeRow(idx: number) {
    setRows((p) => p.filter((_, i) => i !== idx));
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-6xl">
        <DialogHeader>
          <DialogTitle className="font-mono text-base">{siteName} · VLANs</DialogTitle>
          <DialogDescription>
            {rows.length} VLAN{rows.length === 1 ? "" : "s"}. Click Save to commit changes for this site.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-auto scrollbar-thin">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card z-10">
              <tr className="border-b border-border/60 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                {VLAN_HEADERS.map((h) => (
                  <th key={String(h.key)} className="px-2 py-2 font-medium">
                    {h.label}
                  </th>
                ))}
                <th className="px-2 py-2 font-medium text-center">Enabled</th>
                <th className="px-2 py-2 font-medium text-center">Over VPN</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx} className="border-b border-border/40 last:border-0">
                  {VLAN_HEADERS.map((h) => (
                    <td key={String(h.key)} className={`px-2 py-1.5 align-middle ${h.minW ?? ""}`}>
                      <Input
                        value={(r[h.key] ?? "") as string}
                        onChange={(e) => update(idx, h.key, e.target.value)}
                        className="h-7 text-xs font-mono"
                      />
                    </td>
                  ))}
                  <td className="px-2 py-1.5 text-center">
                    <Switch checked={isTrue(r.enabled)} onCheckedChange={(c) => update(idx, "enabled", c)} />
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <Switch
                      checked={isTrue(r.share_over_vpn)}
                      onCheckedChange={(c) => update(idx, "share_over_vpn", c)}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <Button size="icon" variant="ghost" onClick={() => removeRow(idx)}>
                      <Trash2 className="text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={VLAN_HEADERS.length + 3} className="py-12 text-center text-muted-foreground">
                    No VLANs. Click Add VLAN below to create one, or pull a site to populate.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex justify-between items-center pt-2 border-t border-border/40">
          <Button variant="outline" onClick={addRow}>
            <Plus /> Add VLAN
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              <Save /> {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
