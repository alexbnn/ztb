import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Copy, Network } from "lucide-react";
import { api } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <Card className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/10 blur-3xl" />
      <CardHeader className="pb-2">
        <CardDescription className="text-xs uppercase tracking-widest">{label}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-semibold tracking-tight">{value}</div>
        {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
      </CardContent>
    </Card>
  );
}

const ACTIONS = [
  {
    to: "/sites",
    icon: Copy,
    title: "Clone an existing site",
    desc: "Browse every site in your tenant and clone its config + VLANs in one click.",
  },
  {
    to: "/sites",
    icon: Network,
    title: "Manage & deploy sites",
    desc: "Inline-edit sites, toggle deploy markers, and run dry-run + deploy in one shot.",
  },
];

export default function Dashboard() {
  const sites = useQuery({ queryKey: ["sites"], queryFn: api.listSites });

  const rows = sites.data?.rows ?? [];
  const total = rows.length;
  const enabled = rows.filter((r) => r.post === 1).length;
  const haCount = rows.filter((r) => (r.gateway_name_b || "").trim()).length;
  const zpaCount = rows.filter((r) => r.appc_provision === 1).length;

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Welcome back</h1>
          <p className="text-muted-foreground mt-1">
            Provision Zscaler ZTB sites at scale — VLANs, HA, VRRP, and ZPA from one place.
          </p>
        </div>
        <Badge variant="outline" className="text-xs">
          {sites.isLoading ? "loading…" : `${total} site${total === 1 ? "" : "s"} configured`}
        </Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total sites" value={total} />
        <StatCard label="Marked for deploy" value={enabled} hint="post = 1" />
        <StatCard label="HA pairs" value={haCount} />
        <StatCard label="ZPA provisioning" value={zpaCount} hint="appc_provision = 1" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {ACTIONS.map((a) => (
          <Link
            key={a.to}
            to={a.to}
            className="group block rounded-xl border border-border/60 bg-card/80 p-6 hover:border-primary/40 hover:bg-accent/30 transition-all hover:-translate-y-0.5"
          >
            <div className="flex items-start gap-4">
              <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-primary/20 to-primary/5 grid place-items-center ring-1 ring-primary/30">
                <a.icon className="h-5 w-5 text-primary" />
              </div>
              <div className="flex-1">
                <div className="font-semibold tracking-tight flex items-center gap-2">
                  {a.title}
                  <ArrowRight className="h-4 w-4 opacity-0 -translate-x-2 transition-all group-hover:opacity-100 group-hover:translate-x-0" />
                </div>
                <div className="text-sm text-muted-foreground mt-1">{a.desc}</div>
              </div>
            </div>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent sites</CardTitle>
          <CardDescription>Most recent at top</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/60 text-left text-muted-foreground">
                <th className="py-2 font-medium">Site</th>
                <th className="py-2 font-medium">Template</th>
                <th className="py-2 font-medium">Mode</th>
                <th className="py-2 font-medium">Deploy</th>
                <th className="py-2 font-medium">ZPA</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 8).map((r) => (
                <tr key={r.id} className="border-b border-border/40 last:border-0 hover:bg-accent/20">
                  <td className="py-2.5 font-medium">{r.site_name || "—"}</td>
                  <td className="py-2.5 text-muted-foreground">{r.template_name || r.template_id || "—"}</td>
                  <td className="py-2.5">
                    {r.gateway_name_b ? (
                      <Badge variant="default">HA</Badge>
                    ) : (
                      <Badge variant="secondary">Standalone</Badge>
                    )}
                  </td>
                  <td className="py-2.5">
                    {r.post === 1 ? (
                      <Badge variant="success">Ready</Badge>
                    ) : (
                      <Badge variant="outline">Off</Badge>
                    )}
                  </td>
                  <td className="py-2.5">
                    {r.appc_provision === 1 ? (
                      <Badge variant="default">On</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !sites.isLoading && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    No sites yet.{" "}
                    <Link to="/pull" className="text-primary hover:underline">
                      Clone one from your tenant
                    </Link>{" "}
                    to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
