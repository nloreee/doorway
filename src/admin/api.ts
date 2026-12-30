import type { AppSettings, Destination, SelectorGroup } from "../shared/types";

export interface AdminMeta {
  adminUser: string | null;
  adminMode: "dedicated-port" | "dedicated-host" | "unrestricted";
  adminHosts: string[];
  requireProxyHeader: boolean;
  isProduction: boolean;
}

export interface BootstrapResponse {
  settings: AppSettings;
  groups: SelectorGroup[];
  meta: AdminMeta;
}

export class ApiError extends Error {
  readonly status: number;
  readonly errors: Record<string, string>;

  constructor(status: number, message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const message =
      typeof payload?.error === "string"
        ? payload.error
        : `Richiesta fallita (HTTP ${res.status}).`;
    const errors =
      payload?.errors && typeof payload.errors === "object"
        ? (payload.errors as Record<string, string>)
        : {};
    throw new ApiError(res.status, message, errors);
  }

  return payload as T;
}

export const adminApi = {
  bootstrap: () => request<BootstrapResponse>("/api/admin/bootstrap"),

  updateSettings: (settings: Partial<AppSettings>) =>
    request<{ settings: AppSettings }>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),

  createGroup: (input: {
    host: string;
    title: string;
    description: string;
    icon: string;
    theme: string;
    enabled: boolean;
  }) =>
    request<{ group: SelectorGroup }>("/api/admin/groups", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  updateGroup: (
    id: string,
    input: {
      host: string;
      title: string;
      description: string;
      icon: string;
      theme: string;
      enabled: boolean;
    },
  ) =>
    request<{ group: SelectorGroup }>(`/api/admin/groups/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  deleteGroup: (id: string) =>
    request<void>(`/api/admin/groups/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  addDestination: (
    groupId: string,
    input: {
      label: string;
      targetHost: string;
      protocol: string;
      description: string;
      icon: string;
      enabled: boolean;
      probeEnabled: boolean;
    },
  ) =>
    request<{ destination: Destination }>(
      `/api/admin/groups/${encodeURIComponent(groupId)}/destinations`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    ),

  updateDestination: (
    groupId: string,
    destId: string,
    input: {
      label: string;
      targetHost: string;
      protocol: string;
      description: string;
      icon: string;
      enabled: boolean;
      probeEnabled: boolean;
    },
  ) =>
    request<{ destination: Destination }>(
      `/api/admin/groups/${encodeURIComponent(groupId)}/destinations/${encodeURIComponent(destId)}`,
      {
        method: "PUT",
        body: JSON.stringify(input),
      },
    ),

  deleteDestination: (groupId: string, destId: string) =>
    request<void>(
      `/api/admin/groups/${encodeURIComponent(groupId)}/destinations/${encodeURIComponent(destId)}`,
      {
        method: "DELETE",
      },
    ),

  reorderDestinations: (groupId: string, orderedIds: string[]) =>
    request<{ destinations: Destination[] }>(
      `/api/admin/groups/${encodeURIComponent(groupId)}/destinations/reorder`,
      {
        method: "PATCH",
        body: JSON.stringify({ orderedIds }),
      },
    ),
};
