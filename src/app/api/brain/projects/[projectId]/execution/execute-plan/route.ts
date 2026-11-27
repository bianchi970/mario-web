/**
 * B89 — Proxy: POST /api/brain/projects/:projectId/execution/execute-plan
 *
 * Local:  BRAIN_URL/projects/:id/execution/execute-plan
 * Bridge: /api/hub/brain/projects/:id/execution/execute-plan (via relay)
 */
import { NextRequest, NextResponse } from 'next/server';
import { rispostaInoltrata } from '@/lib/inoltrata';
import { personaDa } from '@/lib/persona';
import { tokenServizio } from '@/lib/token-servizio';

const BRAIN_URL          = process.env.BRAIN_URL          || 'http://localhost:4000';
const REMOTE_BRIDGE_URL  = process.env.REMOTE_BRIDGE_URL  || '';
const BRIDGE_RELAY_TOKEN = process.env.BRIDGE_RELAY_TOKEN || '';
const HUB_ID             = process.env.HUB_ID             || '';

type RouteContext = { params: Promise<{ projectId: string }> };

function unavailable() {
  return NextResponse.json({ error: 'Brain non raggiungibile' }, { status: 502 });
}

async function proxyLocal(projectId: string, body: unknown, persona: Record<string, string>): Promise<Response> {
  const res = await fetch(
    `${BRAIN_URL}/projects/${encodeURIComponent(projectId)}/execution/execute-plan`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization:  `Bearer ${tokenServizio()}`,
        ...persona,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const data = await res.text();
  return rispostaInoltrata(res.status, data, res.headers.get('content-type'));
}

async function proxyBridge(projectId: string, body: unknown, persona: Record<string, string>): Promise<Response> {
  const relayPayload: Record<string, unknown> = {
    method: 'POST',
    path:   `/api/hub/brain/projects/${encodeURIComponent(projectId)}/execution/execute-plan`,
    headers: {
      'content-type': 'application/json',
      // Dal ponte il login della persona, mai il token tecnico (27/11/2026).
      authorization:  persona['x-mario-persona'] ? `Bearer ${persona['x-mario-persona']}` : '',
      ...persona,
    },
    body: JSON.stringify(body),
  };
  if (HUB_ID) relayPayload.hub_id = HUB_ID;

  const res = await fetch(`${REMOTE_BRIDGE_URL}/relay`, {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${BRIDGE_RELAY_TOKEN}`,
    },
    body:   JSON.stringify(relayPayload),
    signal: AbortSignal.timeout(18_000),
  });
  const data = await res.text();
  return rispostaInoltrata(res.status, data, res.headers.get('content-type'));
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { projectId } = await params;
    const body = await req.json().catch(() => ({}));
    if (REMOTE_BRIDGE_URL) return await proxyBridge(projectId, body, personaDa(req));
    return await proxyLocal(projectId, body, personaDa(req));
  } catch {
    return unavailable();
  }
}
