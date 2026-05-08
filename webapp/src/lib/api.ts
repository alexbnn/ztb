export type Site = {
  id: number;
  site_name: string;
  template_name: string;
  template_id: string;
  gateway_name: string;
  gateway_name_b: string;
  city: string;
  country: string;
  wan0_ip: string;
  wan0_mask: string;
  wan0_gw: string;
  wan1_ip: string;
  wan1_mask: string;
  wan1_gw: string;
  wan_dns: string;
  private_dns: string;
  dhcp_server_ip: string;
  dhcp_service_mode: string;
  zia_location_name: string;
  wan_interface_name: string;
  wan1_interface_name: string;
  vrrp_link_interface: string;
  vrrp_track_extra: string;
  vrrp_vrid: string;
  tz: string;
  post: number;
  appc_provision: number;
  created_at?: string;
  updated_at?: string;
};

export type Vlan = {
  id?: number;
  site_id?: number;
  position?: number;
  name: string;
  tag: string;
  subnet: string;
  default_gateway: string;
  dhcp_start: string;
  dhcp_end: string;
  dhcp_service: string;
  interface: string;
  zone: string;
  enabled: number | boolean | string;
  share_over_vpn: number | boolean | string;
};

export type EnvItem = {
  key: string;
  value: string;
  is_secret: boolean;
  is_set: boolean;
};

export type RemoteSite = {
  name: string;
  site_id: string | number;
  template_name: string;
  city: string;
  country: string;
  is_ha: boolean;
  gateway_names: string[];
  status: string;
};

export type AuthStatus = {
  ztb: { has_token: boolean; expires_at: string | null; seconds_remaining: number | null; expired: boolean };
  zpa: { has_token: boolean; expires_at: string | null; seconds_remaining: number | null; expired: boolean };
  ztb_configured: boolean;
  zpa_configured: boolean;
};

async function http<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (r.status === 401) {
    // Bubble up so the auth context can react
    throw new HttpError(401, "unauthorized");
  }
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new HttpError(r.status, `${r.status} ${r.statusText}: ${text.slice(0, 300)}`);
  }
  if (r.status === 204) return undefined as T;
  return r.json() as Promise<T>;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type AuthUser = { id: number; username: string; role: "admin" | "user" };
export type SessionState =
  | { authenticated: false }
  | { authenticated: true; user: AuthUser; allowed_sites: string[] };

export type AdminUser = AuthUser & { created_at?: string; allowed_sites: string[] };

export const api = {
  remoteSites: () => http<{ sites: RemoteSite[] }>("/api/remote/sites"),
  deleteRemoteSite: (name: string, alsoLocal = true) =>
    http<{
      ok: true;
      deleted_local_ids: number[];
      remote: { found?: boolean; status_code?: number; already_deleted?: boolean };
    }>(
      `/api/remote/sites/${encodeURIComponent(name)}?also_local=${alsoLocal}`,
      { method: "DELETE" }
    ),
  remoteZiaLocations: () =>
    http<{ locations: { id: string | number; name: string }[] }>("/api/remote/zia-locations"),

  siteActivation: (siteId: number) =>
    http<{
      site_id: number;
      site_name: string;
      gateways: {
        gateway_name: string;
        gateway_id: string;
        gateway_ip: string;
        activation_link: string;
        activation_code: string;
        running_version: string;
        operational_state: string;
        health_color: string;
      }[];
    }>(`/api/sites/${siteId}/activation`),

  // ---- session ----
  me: () => http<SessionState>("/api/session/me"),
  login: (username: string, password: string) =>
    http<{ ok: true; user: AuthUser }>("/api/session/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => http<{ ok: true }>("/api/session/logout", { method: "POST" }),

  // ---- admin: users ----
  listUsers: () => http<{ users: AdminUser[] }>("/api/users"),
  createUser: (data: { username: string; password: string; role: "admin" | "user" }) =>
    http<AdminUser>("/api/users", { method: "POST", body: JSON.stringify(data) }),
  updateUser: (id: number, data: { password?: string; role?: "admin" | "user" }) =>
    http<AuthUser>(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteUser: (id: number) => http<{ ok: true }>(`/api/users/${id}`, { method: "DELETE" }),
  setUserPermissions: (id: number, site_names: string[]) =>
    http<{ ok: true; count: number }>(`/api/users/${id}/permissions`, {
      method: "PUT",
      body: JSON.stringify({ site_names }),
    }),

  authStatus: () => http<AuthStatus>("/api/auth/status"),
  refreshZtb: () => http<{ ok: boolean }>("/api/auth/refresh/ztb", { method: "POST" }),
  refreshZpa: () => http<{ ok: boolean }>("/api/auth/refresh/zpa", { method: "POST" }),

  listSites: () => http<{ rows: Site[] }>("/api/sites"),
  getSite: (id: number) => http<Site & { vlans: Vlan[] }>(`/api/sites/${id}`),
  createSite: (data: Partial<Site> & { site_name: string }) =>
    http<Site>("/api/sites", { method: "POST", body: JSON.stringify(data) }),
  patchSite: (id: number, data: Partial<Site>) =>
    http<Site>(`/api/sites/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteSite: (id: number, decommission = true) =>
    http<{
      ok: true;
      remote: { attempted: boolean; found?: boolean; status_code?: number; already_deleted?: boolean };
    }>(`/api/sites/${id}?decommission=${decommission}`, { method: "DELETE" }),

  listVlans: (siteId: number) => http<{ rows: Vlan[] }>(`/api/sites/${siteId}/vlans`),
  replaceVlans: (siteId: number, rows: Vlan[]) =>
    http<{ ok: true; count: number }>(`/api/sites/${siteId}/vlans`, {
      method: "PUT",
      body: JSON.stringify({ rows }),
    }),

  getEnv: () => http<{ items: EnvItem[] }>("/api/settings/env"),
  putEnv: (updates: Record<string, string>) =>
    http<{ ok: true; items: EnvItem[] }>("/api/settings/env", {
      method: "PUT",
      body: JSON.stringify({ updates }),
    }),
};

export function deployWsUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/api/deploy/ws`;
}
