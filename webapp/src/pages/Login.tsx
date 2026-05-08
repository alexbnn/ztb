import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Activity, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";

export default function Login() {
  const auth = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await auth.login(username.trim(), password);
      const next = (loc.state as { from?: string } | null)?.from || "/";
      nav(next, { replace: true });
    } catch (err: any) {
      setError(err?.message?.includes("401") ? "Invalid username or password" : err?.message || "Login failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-full grid place-items-center grid-bg p-8">
      <Card className="w-full max-w-sm relative overflow-hidden">
        <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-primary/15 blur-3xl" />
        <CardHeader className="items-center text-center">
          <div className="relative h-12 w-12 rounded-xl bg-gradient-to-br from-primary to-cyan-400 grid place-items-center shadow-lg shadow-primary/30 mb-2">
            <Activity className="h-6 w-6 text-primary-foreground" strokeWidth={2.5} />
            <span className="absolute inset-0 rounded-xl ring-1 ring-white/20" />
          </div>
          <CardTitle className="text-xl">ZTB Automation</CardTitle>
          <CardDescription>Sign in to continue</CardDescription>
        </CardHeader>
        <form onSubmit={submit}>
          <CardContent className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="u" className="text-foreground">Username</Label>
              <Input
                id="u"
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={pending}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p" className="text-foreground">Password</Label>
              <Input
                id="p"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={pending}
              />
            </div>
            {error && (
              <div className="text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-md px-3 py-2">
                {error}
              </div>
            )}
          </CardContent>
          <CardFooter>
            <Button className="w-full glow" disabled={pending || !username || !password}>
              <LogIn /> {pending ? "Signing in…" : "Sign in"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
