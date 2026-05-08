import { useEffect, useRef, useState } from "react";
import { Bug, Eye, Play, Square, Trash2 } from "lucide-react";
import { useDeployStream } from "@/hooks/useDeployStream";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const TYPE_COLOR: Record<string, string> = {
  start: "text-primary",
  end: "text-emerald-400",
  error: "text-destructive",
  line: "text-foreground/90",
};

export default function Deploy() {
  const { lines, running, connected, send, clear } = useDeployStream();
  const [dryRun, setDryRun] = useState(true);
  const [debug, setDebug] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  function start() {
    send({ action: "bulk_create", dry_run: dryRun, debug });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Deploy</h1>
          <p className="text-muted-foreground mt-1">
            Deploy every site marked with <span className="font-mono text-xs">post = 1</span>. Logs stream live.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={connected ? "success" : "destructive"}>
            <span className={cn("mr-1.5 inline-block h-1.5 w-1.5 rounded-full", connected ? "bg-emerald-400 animate-pulse" : "bg-destructive")} />
            {connected ? "WebSocket connected" : "Disconnected"}
          </Badge>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Run options</CardTitle>
          <CardDescription>Reads from the database. Toggle <span className="font-mono">post = 1</span> on the Sites page to mark a site.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-3">
            <Switch id="dry" checked={dryRun} onCheckedChange={setDryRun} />
            <Label htmlFor="dry" className="flex items-center gap-1.5 text-foreground">
              <Eye className="h-4 w-4" /> Dry run
            </Label>
          </div>
          <div className="flex items-center gap-3">
            <Switch id="dbg" checked={debug} onCheckedChange={setDebug} />
            <Label htmlFor="dbg" className="flex items-center gap-1.5 text-foreground">
              <Bug className="h-4 w-4" /> Debug
            </Label>
          </div>
          <div className="flex-1" />
          <Button variant="outline" onClick={clear} disabled={running}>
            <Trash2 /> Clear
          </Button>
          <Button onClick={start} disabled={!connected || running} className={running ? "" : "glow"}>
            {running ? <Square /> : <Play />}
            {running ? "Running…" : dryRun ? "Start dry run" : "Deploy"}
          </Button>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border/60 bg-muted/30">
          <CardTitle className="font-mono text-xs uppercase tracking-widest">
            ~ stdout / stderr
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div
            ref={scrollRef}
            className="h-[480px] overflow-auto scrollbar-thin font-mono text-xs leading-relaxed p-4 bg-[#0a0e14]"
          >
            {lines.length === 0 && (
              <div className="text-muted-foreground italic">
                {connected ? "Idle. Press Deploy to start." : "Connecting to WebSocket…"}
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className="flex gap-3">
                <span className="text-muted-foreground/60 select-none w-16 shrink-0">
                  {new Date(l.ts).toLocaleTimeString("en-US", { hour12: false })}
                </span>
                <span className={cn("whitespace-pre-wrap break-all", TYPE_COLOR[l.type] || "")}>
                  {typeof l.data === "string" ? l.data : JSON.stringify(l.data)}
                </span>
              </div>
            ))}
            {running && (
              <div className="flex gap-3">
                <span className="text-muted-foreground/60 select-none w-16 shrink-0">…</span>
                <span className="text-primary animate-pulse">▌</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
