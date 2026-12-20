'use client';

import type { Device } from '@/lib/hub-types';
import { fetchAPI } from './client';

type HubEnvelope<T> = {
  success?: boolean;
  data?: T;
};

function unwrapPayload<T>(payload: T | HubEnvelope<T>): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as HubEnvelope<T>).data as T;
  }
  return payload as T;
}

export async function listDevices(projectId: string, signal?: AbortSignal): Promise<Device[]> {
  const trimmedProjectId = projectId.trim();
  if (!trimmedProjectId) {
    throw new Error('PROJECT_REQUIRED');
  }

  const url = `/api/hub/projects/${encodeURIComponent(trimmedProjectId)}/devices`;
  const payload = await fetchAPI<{ devices?: Device[] } | HubEnvelope<{ devices?: Device[] }>>(url, {
    method: 'GET',
    signal,
  });

  console.log('[devices] projectId=%s endpoint=%s status=%s', trimmedProjectId, url, 200);
  const data = unwrapPayload<{ devices?: Device[] } | null>(payload as { devices?: Device[] } | null);
  return soloCose(Array.isArray(data?.devices) ? data.devices : []);
}

/** Le cose: la scatola di un modulo e la parte di un termostato non si mostrano a chi abita. */
export function soloCose(devices: Device[]): Device[] {
  return devices.filter((d) => !d.ruolo || d.ruolo === 'cosa');
}

export async function getDevice(deviceId: string): Promise<Device | null> {
  try {
    // L'Hub risponde `{ success, data: { device } }`: fino al 13/11/2026 la
    // pagina riceveva l'involucro, e la scheda si apriva vuota (DV-01).
    const payload = await fetchAPI<{ device?: Device } | HubEnvelope<{ device?: Device }>>(
      `/api/hub/devices/${encodeURIComponent(deviceId)}`,
    );
    const data = unwrapPayload<{ device?: Device } | null>(payload as { device?: Device } | null);
    return data?.device ?? null;
  } catch {
    return null;
  }
}
