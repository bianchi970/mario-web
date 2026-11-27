/**
 * hub-client.ts — Server-side typed Hub API client.
 * Used in Next.js Server Components for initial data load.
 * NOT for direct use in client components (use the proxy route instead).
 */

import type {
  Device, Room, HubEvent, Adapter,
  SystemInfo, HubHealth,
} from './hub-types';
import { tokenServizio } from './token-servizio';

const HUB_URL            = process.env.HUB_URL            || 'http://localhost:4001';
const REMOTE_BRIDGE_URL  = process.env.REMOTE_BRIDGE_URL  || '';
const BRIDGE_RELAY_TOKEN = process.env.BRIDGE_RELAY_TOKEN || '';
const DEFAULT_PROJECT_ID = process.env.DEFAULT_PROJECT_ID || 'default';
type HubEnvelope<T> = { success: boolean; data: T; error: string | null };

function isHubEnvelope<T>(payload: T | HubEnvelope<T>): payload is HubEnvelope<T> {
  return typeof payload === 'object' && payload !== null && 'data' in payload && 'success' in payload;
}

function unwrapHubPayload<T>(payload: T | HubEnvelope<T>): T {
  return isHubEnvelope(payload) ? payload.data : payload;
}

/**
 * In casa il token tecnico; dal ponte la persona di questa richiesta, che il
 * middleware ha appena verificato (`x-mario-persona`). Fino al 27/11/2026 anche
 * dal VPS partiva `HUB_TOKEN`, e il VPS poteva comandare la casa.
 */
async function authHeader(): Promise<Record<string, string>> {
  const tecnico = tokenServizio();
  if (tecnico) return { Authorization: `Bearer ${tecnico}` };
  try {
    const { headers } = await import('next/headers');
    const persona = (await headers()).get('x-mario-persona');
    return persona ? { Authorization: `Bearer ${persona}` } : {};
  } catch {
    return {};  // fuori da una richiesta: nessuna identità, e l'Hub dirà 401
  }
}

async function hubFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  // Modalità remota: relay tramite mario-remote-bridge
  if (REMOTE_BRIDGE_URL) {
    return hubFetchBridge<T>(path, options);
  }
  // Modalità locale: chiamata diretta a hub LAN
  const url = `${HUB_URL}/api/hub${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeader()),
      ...(options.headers ?? {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Hub API ${path} → ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

async function hubFetchBridge<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method  = (options.method as string | undefined) ?? 'GET';
  const body    = options.body != null ? String(options.body) : null;

  const res = await fetch(`${REMOTE_BRIDGE_URL}/relay`, {
    method:  'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${BRIDGE_RELAY_TOKEN}`,
    },
    body: JSON.stringify({
      method,
      path:    `/api/hub${path}`,
      // Come la strada diretta: chi passa un'Authorization (la persona) vince sul token tecnico.
      headers: { 'content-type': 'application/json', ...(await authHeader()), ...(options.headers as Record<string, string> ?? {}) },
      body,
    }),
    signal: AbortSignal.timeout(12_000),
    cache:  'no-store',
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Bridge relay ${path} → ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

// ── Public helpers ──────────────────────────────────────────────

export function getDefaultProjectId(): string {
  return DEFAULT_PROJECT_ID;
}

// ── Health / System ─────────────────────────────────────────────

export async function getHealth(): Promise<HubHealth> {
  return hubFetch<HubHealth>('/health');
}

export async function getSystem(): Promise<SystemInfo> {
  const res = await hubFetch<HubEnvelope<SystemInfo>>('/system');
  return res.data;
}

export async function getGatewayIdentity(): Promise<{ gateway_id: string; name: string; version: string }> {
  return hubFetch('/gateway/identity');
}

/**
 * Chi è la persona di questo JWT, per l'Hub: in casa e dal ponte. Dal VPS
 * `HUB_URL` è localhost, dove l'Hub non c'è (7/11/2026: «nessuno» fuori casa).
 */
export async function getMe(token: string): Promise<Persona> {
  return unwrapHubPayload(await hubFetch<Persona | HubEnvelope<Persona>>('/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
  }));
}

type Persona = { id: string; username: string; role: string; project_id: string | null };

/**
 * Il Brain si raggiunge DALL'HUB (`/api/hub/brain/*`), in casa come da fuori:
 * dal VPS `BRAIN_URL` è localhost, dove il Brain non c'è (25/10/2026).
 */
export async function getBrainSystemStatus(): Promise<{ offline: boolean }> {
  return hubFetch('/brain/system/status');
}

// ── Adapters ────────────────────────────────────────────────────

export async function getAdapters(): Promise<{ adapters: Adapter[] }> {
  return hubFetch<{ adapters: Adapter[] }>('/adapters');
}

// ── Devices ─────────────────────────────────────────────────────

export async function getDevices(projectId = DEFAULT_PROJECT_ID): Promise<{ devices: Device[]; project_id: string }> {
  const res = await hubFetch<
    HubEnvelope<{ devices: Device[]; project_id?: string; meta?: { project_id?: string } }>
    | { devices: Device[]; project_id?: string; meta?: { project_id?: string } }
  >(`/projects/${encodeURIComponent(projectId)}/devices`);

  const data = unwrapHubPayload(res);
  return {
    devices: data.devices ?? [],
    project_id: data.project_id ?? data.meta?.project_id ?? projectId,
  };
}

export async function getDeviceState(projectId: string, deviceId: string): Promise<{ state: Record<string, unknown>; driver?: unknown }> {
  return hubFetch(`/devices/${encodeURIComponent(projectId)}/${encodeURIComponent(deviceId)}/state`);
}

// ── Rooms ────────────────────────────────────────────────────────

export async function getRooms(projectId = DEFAULT_PROJECT_ID): Promise<{ rooms: Room[] }> {
  const res = await hubFetch<HubEnvelope<{ rooms: Room[] }> | { rooms: Room[] }>(`/rooms/${encodeURIComponent(projectId)}`);
  const data = unwrapHubPayload(res);

  return {
    rooms: data.rooms ?? [],
  };
}

export async function getRoomDevices(projectId: string, roomId: string): Promise<{ devices: Device[] }> {
  return hubFetch(`/rooms/${encodeURIComponent(projectId)}/${encodeURIComponent(roomId)}/devices`);
}

export async function createRoom(projectId: string, data: { name: string; floor?: string; icon?: string }): Promise<{ room: Room }> {
  return hubFetch(`/rooms/${encodeURIComponent(projectId)}`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteRoom(projectId: string, roomId: string): Promise<void> {
  await hubFetch(`/rooms/${encodeURIComponent(projectId)}/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
  });
}

// ── Events ───────────────────────────────────────────────────────

export async function getEvents(projectId = DEFAULT_PROJECT_ID, limit = 25): Promise<{ events: HubEvent[] }> {
  const res = await hubFetch<HubEnvelope<{ events: HubEvent[] }>>(`/events/${encodeURIComponent(projectId)}?limit=${limit}`);
  return res.data;
}

// `getRegistry` e `getProjectState` tolte il 31/10/2026 con le loro rotte
// nell'Hub: servivano una copia in memoria dello stato, e nessuno le chiamava.
// Lo stato dei device viene dal catalogo (`getDevices`, `getDeviceState`).

// ── Energy ───────────────────────────────────────────────────────

/** `null` = nessuna misura nel periodo, che non è 0 (Hub, energy-service). */
export interface EnergySummary {
  ok: boolean;
  today_wh: number | null;
  week_wh: number | null;
  month_wh: number | null;
  current_w: number | null;
  peak_w: number | null;
}

export interface EnergyDevice {
  device_id: string;
  name: string;
  room_id: string | null;
  room_name: string | null;
  total_wh: number;
  avg_w: number;
  peak_w: number;
}

export interface EnergyByDeviceResult {
  ok: boolean;
  from: string;
  to: string;
  devices: EnergyDevice[];
}

export interface EnergyHourlySlot {
  hour: string;
  hour_ts: string;
  total_w: number;
}

export interface EnergyHourlyChart {
  ok: boolean;
  hours: number;
  slots: EnergyHourlySlot[];
}

export async function getEnergySummary(projectId = DEFAULT_PROJECT_ID): Promise<EnergySummary> {
  return hubFetch<EnergySummary>(`/energy/${encodeURIComponent(projectId)}/summary`);
}

export async function getEnergyByDevice(projectId = DEFAULT_PROJECT_ID): Promise<EnergyByDeviceResult> {
  return hubFetch<EnergyByDeviceResult>(`/energy/${encodeURIComponent(projectId)}/by-device`);
}

export async function getEnergyHourlyChart(projectId = DEFAULT_PROJECT_ID, hours = 24): Promise<EnergyHourlyChart> {
  return hubFetch<EnergyHourlyChart>(`/energy/${encodeURIComponent(projectId)}/hourly-chart?hours=${hours}`);
}
