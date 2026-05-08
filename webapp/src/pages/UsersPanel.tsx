import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Users, KeyRound, ShieldCheck, ShieldOff, Search } from "lucide-react";
import { toast } from "sonner";
import { api, type AdminUser } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";

export default function UsersPanel() {
  const me = useAuth().user;
  const qc = useQueryClient();
  const usersQ = useQuery({ queryKey: ["users"], queryFn: api.listUsers });
  const remoteQ = useQuery({ queryKey: ["remote-sites"], queryFn: api.remoteSites, staleTime: 60_000 });

  const [addOpen, setAddOpen] = useState(false);
  const [permsTarget, setPermsTarget] = useState<AdminUser | null>(null);
  const [pwdTarget, setPwdTarget] = useState<AdminUser | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AdminUser | null>(null);

  const create = useMutation({
    mutationFn: (data: { username: string; password: string; role: "admin" | "user" }) => api.createUser(data),
    onSuccess: () => { toast.success("User created"); qc.invalidateQueries({ queryKey: ["users"] }); setAddOpen(false); },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteUser(id),
    onSuccess: () => { toast.success("User deleted"); qc.invalidateQueries({ queryKey: ["users"] }); setConfirmDelete(null); },
    onError: (e: Error) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { password?: string; role?: "admin" | "user" } }) =>
      api.updateUser(id, data),
    onSuccess: () => { toast.success("User updated"); qc.invalidateQueries({ queryKey: ["users"] }); setPwdTarget(null); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Users</CardTitle>
          <CardDescription>Admin-only. Manage user accounts and which remote sites each can clone.</CardDescription>
        </div>
        <Button onClick={() => setAddOpen(true)} className="glow"><Plus /> Add user</Button>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/60 bg-muted/30 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-3 font-medium">Username</th>
                <th className="px-3 py-3 font-medium">Role</th>
                <th className="px-3 py-3 font-medium">Allowed sites</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {(usersQ.data?.users ?? []).map((u) => (
                <tr key={u.id} className="border-b border-border/40 last:border-0 hover:bg-accent/20">
                  <td className="px-3 py-3 font-medium">
                    {u.username}
                    {me?.id === u.id && <Badge variant="outline" className="ml-2 text-[10px]">you</Badge>}
                  </td>
                  <td className="px-3 py-3">
                    <Badge variant={u.role === "admin" ? "default" : "secondary"}>{u.role}</Badge>
                  </td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    {u.role === "admin"
                      ? <span className="text-primary">all (admin)</span>
                      : u.allowed_sites.length === 0
                        ? <span className="italic">none</span>
                        : <span className="font-mono">{u.allowed_sites.join(", ")}</span>}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <div className="flex justify-end gap-1">
                      {u.role !== "admin" && (
                        <Button size="sm" variant="outline" onClick={() => setPermsTarget(u)}>
                          <ShieldCheck /> Sites
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setPwdTarget(u)}>
                        <KeyRound /> Password
                      </Button>
                      {me?.id !== u.id && (
                        <Button size="icon" variant="ghost" onClick={() => setConfirmDelete(u)} title="Delete">
                          <Trash2 className="text-destructive" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {(usersQ.data?.users ?? []).length === 0 && !usersQ.isLoading && (
                <tr><td colSpan={4} className="px-3 py-12 text-center text-muted-foreground">No users yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </CardContent>

      <AddUserDialog open={addOpen} onClose={() => setAddOpen(false)} onSubmit={create.mutate} pending={create.isPending} />

      <PermissionsDialog
        user={permsTarget}
        availableSites={(remoteQ.data?.sites ?? []).map((s) => s.name)}
        loadingSites={remoteQ.isLoading}
        onClose={() => setPermsTarget(null)}
      />

      <PasswordDialog
        user={pwdTarget}
        onClose={() => setPwdTarget(null)}
        onSubmit={(pw) => pwdTarget && update.mutate({ id: pwdTarget.id, data: { password: pw } })}
        pending={update.isPending}
      />

      <Dialog open={!!confirmDelete} onOpenChange={(v) => !v && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete user?</DialogTitle>
            <DialogDescription>
              <span className="font-mono">{confirmDelete?.username}</span> will be removed and any active sessions revoked.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => confirmDelete && remove.mutate(confirmDelete.id)}
            >
              <Trash2 /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function AddUserDialog({
  open, onClose, onSubmit, pending,
}: {
  open: boolean; onClose: () => void;
  onSubmit: (d: { username: string; password: string; role: "admin" | "user" }) => void;
  pending: boolean;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "user">("user");
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { setUsername(""); setPassword(""); setRole("user"); onClose(); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create user</DialogTitle>
          <DialogDescription>Pick a role. Users only see sites you allow them to clone.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="un" className="text-foreground">Username</Label>
            <Input id="un" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pw" className="text-foreground">Password</Label>
            <Input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="flex items-center gap-3">
            <Switch id="adminRole" checked={role === "admin"} onCheckedChange={(c) => setRole(c ? "admin" : "user")} />
            <Label htmlFor="adminRole" className="text-foreground flex items-center gap-1.5">
              {role === "admin" ? <><ShieldCheck className="h-3.5 w-3.5 text-primary" /> Admin (full access)</>
                : <><ShieldOff className="h-3.5 w-3.5 text-muted-foreground" /> Standard user</>}
            </Label>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={pending || !username.trim() || !password}
            onClick={() => onSubmit({ username: username.trim(), password, role })}
          >
            <Plus /> Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({
  user, onClose, onSubmit, pending,
}: { user: AdminUser | null; onClose: () => void; onSubmit: (pw: string) => void; pending: boolean }) {
  const [pw, setPw] = useState("");
  useEffect(() => { setPw(""); }, [user?.id]);
  return (
    <Dialog open={!!user} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password · {user?.username}</DialogTitle>
          <DialogDescription>New password takes effect immediately. Existing sessions remain valid.</DialogDescription>
        </DialogHeader>
        <Input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={pending || !pw} onClick={() => onSubmit(pw)}><KeyRound /> Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PermissionsDialog({
  user, availableSites, loadingSites, onClose,
}: {
  user: AdminUser | null;
  availableSites: string[];
  loadingSites: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (user) setSel(new Set(user.allowed_sites));
    setFilter("");
  }, [user?.id]);

  const save = useMutation({
    mutationFn: () => api.setUserPermissions(user!.id, Array.from(sel)),
    onSuccess: () => { toast.success("Permissions updated"); qc.invalidateQueries({ queryKey: ["users"] }); onClose(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = useMemo(
    () => availableSites.filter((s) => s.toLowerCase().includes(filter.trim().toLowerCase())),
    [availableSites, filter]
  );

  function toggle(name: string) {
    setSel((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return (
    <Dialog open={!!user} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Allowed sites · {user?.username}</DialogTitle>
          <DialogDescription>
            Pick which remote sites this user can see and clone. Admins always see everything.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter…"
            className="pl-9"
          />
        </div>

        <div className="max-h-72 overflow-auto scrollbar-thin border border-border/60 rounded-md divide-y divide-border/40">
          {loadingSites ? (
            <div className="p-6 text-center text-sm text-muted-foreground">Loading from tenant…</div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">No remote sites match.</div>
          ) : (
            filtered.map((name) => (
              <label key={name} className="flex items-center justify-between px-3 py-2 hover:bg-accent/30 cursor-pointer">
                <span className="font-mono text-xs">{name}</span>
                <Switch checked={sel.has(name)} onCheckedChange={() => toggle(name)} />
              </label>
            ))
          )}
        </div>

        <div className="text-xs text-muted-foreground">{sel.size} selected</div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={() => save.mutate()}><ShieldCheck /> Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
