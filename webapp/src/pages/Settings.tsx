import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Lock, Save } from "lucide-react";
import { toast } from "sonner";
import { api, type EnvItem } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import UsersPanel from "./UsersPanel";

const KNOWN_KEYS: { key: string; label: string; help?: string; group: "ztb" | "zpa" | "other" }[] = [
  { key: "ZTB_API_BASE", label: "ZTB API Base", help: "https://<tenant>-api.goairgap.com/api/v3", group: "ztb" },
  { key: "API_KEY", label: "API Key", help: "Created in ZTB UI", group: "ztb" },
  { key: "BEARER", label: "BEARER", help: "Auto-populated by login", group: "ztb" },
  { key: "ZPA_ENABLED", label: "ZPA Enabled", help: "true / false", group: "zpa" },
  { key: "ZPA_BASE_URL", label: "ZPA Base URL", help: "https://config.private.zscaler.com", group: "zpa" },
  { key: "ZPA_CLIENT_ID", label: "ZPA Client ID", group: "zpa" },
  { key: "ZPA_CLIENT_SECRET", label: "ZPA Client Secret", group: "zpa" },
  { key: "ZPA_CUSTOMER_ID", label: "ZPA Customer ID", group: "zpa" },
];

export default function Settings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["env"], queryFn: api.getEnv });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [reveal, setReveal] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (data?.items) {
      const init: Record<string, string> = {};
      data.items.forEach((i) => {
        init[i.key] = i.is_secret ? "" : i.value;
      });
      setDraft(init);
    }
  }, [data]);

  const items = useMemo<EnvItem[]>(() => data?.items ?? [], [data]);
  const known = useMemo(() => {
    const seen = new Set(KNOWN_KEYS.map((k) => k.key));
    const extras = items.filter((i) => !seen.has(i.key));
    return { extras };
  }, [items]);

  const save = useMutation({
    mutationFn: (updates: Record<string, string>) => api.putEnv(updates),
    onSuccess: () => {
      toast.success(".env saved");
      qc.invalidateQueries({ queryKey: ["env"] });
      qc.invalidateQueries({ queryKey: ["auth-status"] });
    },
    onError: (e: Error) => toast.error(`Save failed: ${e.message}`),
  });

  function isSecret(key: string): boolean {
    const found = items.find((i) => i.key === key);
    if (found) return found.is_secret;
    return key.includes("KEY") || key.includes("SECRET") || key.includes("BEARER");
  }

  function submitGroup(keys: string[]) {
    const updates: Record<string, string> = {};
    for (const k of keys) {
      const v = draft[k];
      if (v == null) continue;
      if (isSecret(k) && v === "") continue; // don't blank a secret accidentally
      updates[k] = v;
    }
    if (Object.keys(updates).length === 0) {
      toast.info("Nothing to save");
      return;
    }
    save.mutate(updates);
  }

  const ztbKeys = KNOWN_KEYS.filter((k) => k.group === "ztb");
  const zpaKeys = KNOWN_KEYS.filter((k) => k.group === "zpa");

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage users, credentials, and connection details.</p>
      </div>

      <UsersPanel />

      <Section
        title="ZTB"
        description="Connection to the Zscaler ZTB tenant API."
        keys={ztbKeys}
        draft={draft}
        setDraft={setDraft}
        reveal={reveal}
        setReveal={setReveal}
        items={items}
        onSave={() => submitGroup(ztbKeys.map((k) => k.key))}
        saving={save.isPending}
      />

      <Section
        title="ZPA"
        description="Optional. Enable to create App Connector Groups and Provisioning Keys per site."
        keys={zpaKeys}
        draft={draft}
        setDraft={setDraft}
        reveal={reveal}
        setReveal={setReveal}
        items={items}
        onSave={() => submitGroup(zpaKeys.map((k) => k.key))}
        saving={save.isPending}
      />

      {known.extras.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Other variables</CardTitle>
            <CardDescription>Detected in your .env (read-only here)</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {known.extras.map((e) => (
                <div key={e.key} className="flex items-center justify-between text-sm">
                  <code className="text-xs font-mono">{e.key}</code>
                  <Badge variant={e.is_set ? "success" : "secondary"}>
                    {e.is_secret ? (e.is_set ? "set" : "unset") : e.value || "—"}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Section({
  title,
  description,
  keys,
  draft,
  setDraft,
  reveal,
  setReveal,
  items,
  onSave,
  saving,
}: {
  title: string;
  description: string;
  keys: typeof KNOWN_KEYS;
  draft: Record<string, string>;
  setDraft: (u: Record<string, string>) => void;
  reveal: Record<string, boolean>;
  setReveal: (u: Record<string, boolean>) => void;
  items: EnvItem[];
  onSave: () => void;
  saving: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {keys.map((k) => {
          const current = items.find((i) => i.key === k.key);
          const secret = current?.is_secret ?? false;
          const isSet = current?.is_set ?? false;
          const showSecret = !!reveal[k.key];
          return (
            <div key={k.key} className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor={k.key} className="text-foreground flex items-center gap-2">
                  {secret && <Lock className="h-3 w-3 text-muted-foreground" />}
                  {k.label}
                  {secret && isSet && (
                    <Badge variant="success" className="text-[10px]">stored</Badge>
                  )}
                </Label>
                {k.help && <span className="text-[11px] text-muted-foreground">{k.help}</span>}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id={k.key}
                  type={secret && !showSecret ? "password" : "text"}
                  placeholder={secret && isSet ? "•••••••• (leave blank to keep)" : ""}
                  value={draft[k.key] ?? ""}
                  onChange={(e) => setDraft({ ...draft, [k.key]: e.target.value })}
                  className="font-mono text-xs"
                />
                {secret && (
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    onClick={() => setReveal({ ...reveal, [k.key]: !showSecret })}
                  >
                    {showSecret ? <EyeOff /> : <Eye />}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
        <Separator />
        <div className="flex justify-end">
          <Button onClick={onSave} disabled={saving}>
            <Save /> Save {title}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
