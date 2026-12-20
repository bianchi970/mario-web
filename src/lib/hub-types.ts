// hub-types.ts — TypeScript interfaces mirroring mario-hub data shapes

import type { CapacitaDallHub } from '@/lib/capacita';

export interface Device {
  id: string;
  device_id?: string;
  project_id: string;
  name: string;
  type: string;
  deviceClass?: string | null;
  protocol: string;
  vendor?: string | null;
  address?: string | null;
  room_id?: string | null;
  // Chi parla per il device (il nodo di un canale: `4-ep1` → `4`), se la sua
  // lingua lo dichiara. Lo dice l'Hub; qui non si ricava dall'id.
  radio?: string | null;
  // Un oggetto fisico e le cose che comanda (Hub, `core/composizione.js`,
  // 20/12/2026): chi abita vede le COSE; la scatola di un modulo e la misura che
  // è parte di un termostato le porta la loro cosa.
  ruolo?: 'cosa' | 'dispositivo' | 'parte';
  parte_di?: string;
  dispositivo?: { id: string; name: string | null };
  altri_nomi?: string[];
  // Oggetti `{ key, label, actions, letture }` o parole: si leggono con
  // `@/lib/capacita`, mai come stringhe.
  capabilities: CapacitaDallHub[];
  state: Record<string, unknown>;
  online: boolean;
  last_seen?: string | null;
  created_at: string;
  updated_at?: string;
  connectivity?: {
    status: 'online' | 'offline';
    online: boolean;
    signal?: number | null;
    address?: string | null;
    last_seen?: string | null;
  };
  metadata?: Record<string, unknown>;
  capability_timing?: Record<string, 'realtime' | 'lazy' | 'cached'>;
}

export interface Room {
  id: string;
  project_id: string;
  name: string;
  floor?: string | null;
  icon?: string | null;
  created_at: string;
}

export interface HubEvent {
  event_id?: string;
  id?: string;
  project_id?: string | null;
  device_id?: string | null;
  type: string;
  source?: string;
  timestamp: string;
  payload?: Record<string, unknown>;
}

export interface Adapter {
  adapter_id: string;
  protocol: string;
  vendor?: string;
  status: string;
  devices?: number;
}

export interface SystemInfo {
  hostname: string;
  platform: string;
  arch: string;
  uptime_s: number;
  memory_mb: number;
  adapters: number;
  active_adapters: number;
  default_project_id: string;
}

export interface HubHealth {
  status: 'ok' | 'error';
  role?: string;
  ts?: string;
  error?: string;
}

