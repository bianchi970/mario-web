import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DeviceCard from '@/components/devices/DeviceCard';
import { InstallerModeProvider } from '@/context/InstallerModeContext';
import { ProjectProvider } from '@/context/ProjectContext';
import { OfflineModeProvider } from '@/components/layout/OfflineModeProvider';
import type { Device, Room } from '@/lib/hub-types';

// Chi può spostare un device lo dice il RUOLO (proposta 4, Romeo: sì,
// 14/11/2026), come l'Hub — non la spunta installatore del browser.
let mockRuolo: string | null = null;
jest.mock('@/context/SessionContext', () => ({
  useSession: () => ({ user: mockRuolo ? { id: 'u', username: 'romeo', role: mockRuolo, project_id: null } : null, loading: false, logout: async () => {} }),
}));

const device: Device = {
  id: 'dev-switch-1',
  project_id: 'proj-1',
  name: 'Luce Soggiorno',
  type: 'switch_relay',
  protocol: 'zwave',
  capabilities: [],
  state: {},
  online: true,
  room_id: null,
  created_at: '2026-05-12T10:00:00Z',
};

const rooms: Room[] = [
  { id: 'room-1', project_id: 'proj-1', name: 'Soggiorno', created_at: '2026-01-01T00:00:00Z' },
  { id: 'room-2', project_id: 'proj-1', name: 'Cucina',    created_at: '2026-01-01T00:00:00Z' },
];

function renderCard(gestisce = false, roomList = rooms) {
  mockRuolo = gestisce ? 'admin' : 'utente';
  return render(
    <ProjectProvider>
      <InstallerModeProvider>
        <OfflineModeProvider>
          <DeviceCard device={device} rooms={roomList} />
        </OfflineModeProvider>
      </InstallerModeProvider>
    </ProjectProvider>,
  );
}

describe('DeviceCard — room assignment', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem('mario_project_id', 'proj-1');
    global.fetch = jest.fn((input: RequestInfo | URL) => {
      if (String(input) === '/api/brain/system/status') {
        return Promise.resolve({ ok: true, json: async () => ({ offline: false }) });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ success: true, data: { device_id: 'dev-switch-1', room_id: 'room-1' } }),
      });
    }) as jest.Mock;
  });

  afterEach(() => {
    jest.resetAllMocks();
    window.localStorage.clear();
  });

  it('non mostra il select stanza a chi abita (ruolo utente)', () => {
    renderCard(false);
    expect(screen.queryByLabelText('Assegna stanza')).not.toBeInTheDocument();
  });

  it('RU-03 la spunta installatore da sola non lo mostra', () => {
    window.localStorage.setItem('mario_installer_mode', 'true');
    renderCard(false);
    expect(screen.queryByLabelText('Assegna stanza')).not.toBeInTheDocument();
  });

  it('mostra il select stanza a chi gestisce (admin)', () => {
    renderCard(true);
    expect(screen.getByLabelText('Assegna stanza')).toBeInTheDocument();
    expect(screen.getByText('Soggiorno')).toBeInTheDocument();
    expect(screen.getByText('Cucina')).toBeInTheDocument();
  });

  it('non mostra il select se rooms è vuoto anche a chi gestisce', () => {
    renderCard(true, []);
    expect(screen.queryByLabelText('Assegna stanza')).not.toBeInTheDocument();
  });

  it('chiama PATCH /api/hub/devices/:id al cambio stanza', async () => {
    renderCard(true);

    fireEvent.change(screen.getByLabelText('Assegna stanza'), { target: { value: 'room-1' } });

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/hub/devices/dev-switch-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    const patchCall = (global.fetch as jest.Mock).mock.calls.find(
      (call) => String(call[0]) === '/api/hub/devices/dev-switch-1',
    );
    const body = JSON.parse(patchCall![1].body as string);
    expect(body.room_id).toBe('room-1');
    expect(body.project_id).toBe('proj-1');
  });
});

// 1/11/2026: la batteria è della radio, e la riga di un canale (`4-ep1`) non la
// porta più. La scheda del canale la mostra da chi la porta: nessun dato perso.
describe('DeviceCard — la batteria della radio', () => {
  beforeEach(() => {
    window.localStorage.setItem('mario_project_id', 'proj-1');
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: async () => ({ offline: false }) })) as jest.Mock;
  });
  afterEach(() => { jest.resetAllMocks(); window.localStorage.clear(); });

  const canale: Device = { ...device, id: '4-ep1', name: 'Caldaia', type: 'sensor', radio: '4', state: { temperature: 21 } };
  const scheda = (d: Device, b?: number) => render(
    <ProjectProvider><InstallerModeProvider><OfflineModeProvider>
      <DeviceCard device={d} batteriaDellaRadio={b} />
    </OfflineModeProvider></InstallerModeProvider></ProjectProvider>,
  );

  it('un canale mostra la batteria della sua radio', () => {
    scheda(canale, 77);
    expect(screen.getByText('77%')).toBeInTheDocument();
  });

  it('una batteria detta dal device stesso vince', () => {
    scheda({ ...canale, state: { temperature: 21, battery: 50 } }, 77);
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText('77%')).toBeNull();
  });
});

// 19/12/2026, lettura a ritroso H16: un telefono emette `touchend` E `mouseup`
// a ogni rilascio, e la stessa luminosità partiva due volte; un errore spariva.
describe('DeviceCard — il cursore della luce', () => {
  const dimmer: Device = { ...device, id: 'dim-1', name: 'Luce Tavolo', type: 'light',
    capabilities: [{ key: 'luce', label: 'Luce', actions: [{ key: 'turn_on', label: 'Accendi' }, { key: 'set_brightness', label: 'Luminosità' }] }] as unknown as Device['capabilities'],
    state: { brightness: 40 } };
  const comandi = () => (global.fetch as jest.Mock).mock.calls.filter(([u]) => String(u).includes('ui-command'));

  function renderDimmer() {
    mockRuolo = 'utente';
    return render(
      <ProjectProvider><InstallerModeProvider><OfflineModeProvider>
        <DeviceCard device={dimmer} rooms={rooms} />
      </OfflineModeProvider></InstallerModeProvider></ProjectProvider>,
    );
  }

  beforeEach(() => {
    window.localStorage.setItem('mario_project_id', 'proj-1');
    global.fetch = jest.fn((input: RequestInfo | URL) => {
      if (String(input).includes('ui-command')) {
        return Promise.resolve({ ok: false, status: 502, json: async () => ({ error: 'Bad Gateway' }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({ offline: false }) });
    }) as jest.Mock;
  });

  it('CU-H16a un rilascio sul telefono (touchend + mouseup + pointerup) è UN comando', async () => {
    renderDimmer();
    const cursore = screen.getByLabelText('Luminosità');
    fireEvent.change(cursore, { target: { value: '70' } });
    fireEvent.touchEnd(cursore);
    fireEvent.mouseUp(cursore);
    fireEvent.pointerUp(cursore);
    await waitFor(() => expect(comandi().length).toBe(1));
  });

  it('CU-H16b un errore si vede, non sparisce', async () => {
    renderDimmer();
    const cursore = screen.getByLabelText('Luminosità');
    fireEvent.change(cursore, { target: { value: '70' } });
    fireEvent.pointerUp(cursore);
    expect(await screen.findByRole('status')).toHaveTextContent(/non so se il comando è arrivato/);
  });
});
