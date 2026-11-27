/**
 * @jest-environment node
 *
 * token-servizio.test.ts — DAL PONTE NON ESCE IL TOKEN TECNICO (27/11/2026)
 *
 * Per l'Hub `HUB_TOKEN` è admin e canale di esecuzione. Fino al 27/11/2026 la
 * PWA del VPS lo mandava attraverso il ponte da sei punti, e il VPS poteva
 * comandare la casa senza MARIO. Qui si prova che dal ponte viaggia soltanto
 * il login della persona — anche se `HUB_TOKEN` restasse per sbaglio nel .env.
 */

import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const TECNICO = 'hub-token-tecnico-che-non-deve-uscire';
const PERSONA = 'jwt-della-persona';

const mockFetch = jest.fn();

function rispostaOk() {
  return {
    ok: true,
    status: 200,
    text: async () => '{"success":true,"data":{}}',
    json: async () => ({ success: true, data: {} }),
    headers: { get: () => 'application/json' },
  };
}

jest.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-mario-persona': PERSONA }),
}));

function carica(modulo: string) {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(modulo);
}

function richiesta(url: string, method = 'POST', body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-mario-persona': PERSONA },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Tutto ciò che è partito verso il ponte, come testo. */
function partito(): string {
  return JSON.stringify(mockFetch.mock.calls);
}

describe('dal ponte viaggia la persona, mai HUB_TOKEN', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(rispostaOk());
    global.fetch = mockFetch as typeof global.fetch;
    process.env.REMOTE_BRIDGE_URL  = 'http://ponte:7002';
    process.env.BRIDGE_RELAY_TOKEN = 'relay';
    process.env.HUB_TOKEN          = TECNICO;
  });
  afterEach(() => {
    delete process.env.REMOTE_BRIDGE_URL;
    delete process.env.BRIDGE_RELAY_TOKEN;
    delete process.env.HUB_TOKEN;
  });

  it('TS-01 tokenServizio() è vuoto col ponte, è HUB_TOKEN in casa', () => {
    const { tokenServizio } = carica('@/lib/token-servizio');
    expect(tokenServizio()).toBe('');
    delete process.env.REMOTE_BRIDGE_URL;
    expect(tokenServizio()).toBe(TECNICO);
  });

  it('TS-02 il comando dalla scheda (ui-command)', async () => {
    const { POST } = carica('@/app/api/brain/projects/[projectId]/actions/ui-command/route');
    await POST(richiesta('http://x/api/brain/projects/default/actions/ui-command', 'POST', { device_id: 'matter-1', action: 'turn_on' }),
      { params: Promise.resolve({ projectId: 'default' }) });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(partito()).not.toContain(TECNICO);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).headers.authorization).toBe(`Bearer ${PERSONA}`);
  });

  it('TS-03 il comando dalla scheda SENZA login → 401, e non parte niente', async () => {
    const { POST } = carica('@/app/api/brain/projects/[projectId]/actions/ui-command/route');
    const req = new NextRequest('http://x/api/brain/projects/default/actions/ui-command', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device_id: 'matter-1', action: 'turn_on' }),
    });
    const res = await POST(req, { params: Promise.resolve({ projectId: 'default' }) });
    expect(res.status).toBe(401);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // Un modulo per prova: ricaricarne un secondo nella stessa prova lascia la
  // sua chiamata fuori da `mockFetch` (visto il 27/11, il fetch di Next).
  const unaChiamata = () => {
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(partito()).not.toContain(TECNICO);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).headers.authorization).toBe(`Bearer ${PERSONA}`);
  };

  it('TS-04 l\'esecuzione di un piano', async () => {
    const { POST } = carica('@/app/api/brain/projects/[projectId]/execution/execute-plan/route');
    await POST(richiesta('http://x/api/brain/projects/default/execution/execute-plan', 'POST', { plan: {} }),
      { params: Promise.resolve({ projectId: 'default' }) });
    unaChiamata();
  });

  it('TS-05 lo stato di un\'esecuzione', async () => {
    const { GET } = carica('@/app/api/brain/projects/[projectId]/execution/executions/[executionId]/route');
    await GET(richiesta('http://x/api/brain/projects/default/execution/executions/e1', 'GET'),
      { params: Promise.resolve({ projectId: 'default', executionId: 'e1' }) });
    unaChiamata();
  });

  it('TS-08 il proxy del Brain', async () => {
    const { POST } = carica('@/app/api/brain/[...path]/route');
    await POST(richiesta('http://x/api/brain/interpret', 'POST', { text: 'accendi' }),
      { params: Promise.resolve({ path: ['interpret'] }) });
    unaChiamata();
  });

  it('TS-09 il proxy dell\'Hub, anche in lettura', async () => {
    const { GET } = carica('@/app/api/hub/[...path]/route');
    await GET(richiesta('http://x/api/hub/projects/default/devices', 'GET'),
      { params: Promise.resolve({ path: ['projects', 'default', 'devices'] }) });
    unaChiamata();
  });

  it('TS-06 le pagine lette dal server (hub-client)', async () => {
    const client = carica('@/lib/hub-client');
    await client.getDevices('default');
    await client.getAdapters();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(partito()).not.toContain(TECNICO);
    expect(partito()).toContain(`Bearer ${PERSONA}`);
  });

  it('TS-07 nessun altro file della PWA legge HUB_TOKEN', () => {
    const radice = path.join(__dirname, '..');
    const chi: string[] = [];
    const visita = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) visita(p);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
          && fs.readFileSync(p, 'utf8').includes('process.env.HUB_TOKEN')) chi.push(path.relative(radice, p));
      }
    };
    visita(radice);
    expect(chi).toEqual([path.join('lib', 'token-servizio.ts')]);
  });
});
