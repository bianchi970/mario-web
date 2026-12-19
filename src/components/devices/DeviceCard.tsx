'use client';

import { useState, useRef } from 'react';
import { vistoDaQuanto } from '@/lib/ora';
import Link from 'next/link';
import type { Device, Room } from '@/lib/hub-types';
import Badge, { deviceTypeBadge } from '@/components/ui/Badge';
import StatusDot from '@/components/ui/StatusDot';
import CommandButton from './CommandButton';
import { fetchAPI } from '@/lib/api/client';
import { executeUiCommand, esitoDetto } from '@/lib/api/ui-command';
import { useInstallerMode } from '@/context/InstallerModeContext';
import { useGestisce } from '@/hooks/useGestisce';
import { dice, sa } from '@/lib/capacita';

const DEVICE_ICONS: Record<string, string> = {
  light: '💡', rgb_light: '🌈', cover: '🪟', blind: '🪟', awning: '⛱',
  thermostat: '🌡', boiler: '🔥', valve: '🔧', plug: '🔌',
  inverter: '☀', battery: '🔋', meter: '📊', ev_charger: '⚡',
  alarm_panel: '🚨', siren: '📣', motion_sensor: '👁', camera: '📷',
  lock: '🔒', sensor: '📡', switch: '🔄',
};

const formatLastSeen = vistoDaQuanto;

const SENSOR_TYPES = new Set(['sensor', 'motion_sensor', 'contact_sensor', 'temperature_sensor', 'humidity_sensor', 'co2_sensor']);

function CameraState({ state }: { state: Record<string, unknown> }) {
  const streamUrl    = (state.stream_url ?? state.rtsp_url ?? state.hls_url) as string | undefined;
  const snapshotUrl  = state.snapshot_url as string | undefined;
  const onvifHost    = state.onvif_host as string | undefined;
  const resolution   = state.resolution as string | undefined;

  return (
    <div className="text-xs bg-hub-bg rounded-lg px-2 py-1.5 space-y-0.5">
      {onvifHost && (
        <div className="flex justify-between gap-2">
          <span className="text-hub-muted">ONVIF</span>
          <span className="text-hub-text font-mono truncate max-w-[130px]">{onvifHost}</span>
        </div>
      )}
      {resolution && (
        <div className="flex justify-between gap-2">
          <span className="text-hub-muted">Risoluzione</span>
          <span className="text-hub-text font-mono">{resolution}</span>
        </div>
      )}
      {streamUrl ? (
        <div className="flex justify-between gap-2">
          <span className="text-hub-muted">Stream</span>
          <span className="text-hub-green font-mono text-[10px] truncate max-w-[130px]">{streamUrl}</span>
        </div>
      ) : (
        <div className="text-hub-muted italic">Stream non configurato</div>
      )}
      {snapshotUrl && (
        <div className="flex justify-between gap-2">
          <span className="text-hub-muted">Snapshot</span>
          <span className="text-hub-text font-mono text-[10px] truncate max-w-[130px]">{snapshotUrl}</span>
        </div>
      )}
    </div>
  );
}

type CapTiming = Record<string, 'realtime' | 'lazy' | 'cached'>;

function SensorState({
  state,
  rileva = false,
  capabilityTiming = {},
}: {
  state: Record<string, unknown>;
  rileva?: boolean;              // il device dichiara di rilevare il movimento
  capabilityTiming?: CapTiming;
}) {
  const rows: { label: string; value: string; highlight?: boolean; muted?: boolean }[] = [];

  // MOTION — realtime
  if ('motion' in state || rileva) {
    rows.push({ label: 'Movimento', value: state.motion ? 'rilevato' : 'assente', highlight: !!state.motion });
    if ('last_motion_at' in state && state.last_motion_at) {
      rows.push({ label: 'Ultimo movimento', value: formatLastSeen(state.last_motion_at as string) ?? '' });
    }
  }

  // TEMPERATURE — lazy
  // Usa capabilityTiming come check primario: capabilities può essere array di oggetti UI (controller)
  const hasTempCap = capabilityTiming['temperature'] !== undefined || 'temperature' in state;
  if (hasTempCap) {
    if (state.temperature !== null && state.temperature !== undefined) {
      rows.push({ label: 'Temperatura', value: `${state.temperature} °C` });
    } else if (capabilityTiming['temperature'] === 'lazy') {
      rows.push({ label: 'Temperatura', value: 'in attesa primo aggiornamento', muted: true });
    }
  }

  // LUX — lazy
  const hasLuxCap = capabilityTiming['lux'] !== undefined || 'lux' in state;
  if (hasLuxCap) {
    if (state.lux !== null && state.lux !== undefined) {
      rows.push({ label: 'Luminosità', value: `${state.lux} lx` });
    } else if (capabilityTiming['lux'] === 'lazy') {
      rows.push({ label: 'Luminosità', value: 'in attesa primo aggiornamento', muted: true });
    }
  }

  // BATTERY — lazy
  const hasBatteryCap = capabilityTiming['battery'] !== undefined || 'battery' in state;
  if (hasBatteryCap) {
    if (state.battery !== null && state.battery !== undefined) {
      rows.push({ label: 'Batteria', value: `${state.battery}%` });
    } else if (capabilityTiming['battery'] === 'lazy') {
      rows.push({ label: 'Batteria', value: 'in attesa primo aggiornamento', muted: true });
    }
  }

  // TAMPER — realtime (solo se attivo)
  if ('tamper' in state && state.tamper) {
    rows.push({ label: 'Tamper', value: 'aperto', highlight: true });
  }

  if (rows.length === 0) return null;

  return (
    <div className="text-xs bg-hub-bg rounded-lg px-2 py-1.5 space-y-0.5">
      {rows.map(({ label, value, highlight, muted }) => (
        <div key={label} className="flex justify-between gap-2">
          <span className="text-hub-muted">{label}</span>
          <span className={
            highlight ? 'text-hub-accent font-medium' :
            muted ? 'text-hub-muted italic' :
            'text-hub-text font-mono'
          }>{value}</span>
        </div>
      ))}
    </div>
  );
}

export default function DeviceCard({ device, rooms = [], batteriaDellaRadio }: {
  device: Device; rooms?: Room[];
  // La batteria è della radio: un canale (`4-ep1`) non la porta più nella sua
  // riga dall'1/11/2026, e la scheda la mostra da chi la porta.
  batteriaDellaRadio?: number;
}) {
  const stato: Record<string, unknown> = typeof batteriaDellaRadio === 'number' && !('battery' in (device.state ?? {}))
    ? { ...(device.state ?? {}), battery: batteriaDellaRadio }
    : (device.state ?? {});
  const icon = DEVICE_ICONS[device.type] ?? '◈';
  const lastSeen = formatLastSeen(device.last_seen ?? device.connectivity?.last_seen);
  const { installerMode } = useInstallerMode();
  const gestisce = useGestisce();

  const [displayName, setDisplayName] = useState(device.name);
  const [esitoLuce, setEsitoLuce]     = useState('');
  const [editing, setEditing]         = useState(false);
  const [inputVal, setInputVal]       = useState(device.name);
  const [saving, setSaving]           = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const [displayRoom, setDisplayRoom] = useState<string>(device.room_id ?? '');
  const [savingRoom, setSavingRoom]   = useState(false);
  const [brightness, setBrightness]   = useState<number>(() => (device.state?.brightness as number ?? 100));
  function mandaLuce(val: number) {
    setEsitoLuce('');
    executeUiCommand(device.project_id, { device_id: device.id, action: 'set_brightness', params: { brightness: val } })
      .then((r) => { const e = esitoDetto(r); if (!e.fatto) setEsitoLuce(e.frase); })
      .catch((err) => setEsitoLuce(err instanceof Error ? err.message : 'Non sono riuscito a regolare la luce.'));
  }

  async function handleRoomChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const roomId = e.target.value;
    setDisplayRoom(roomId);
    setSavingRoom(true);
    try {
      await fetchAPI(`/api/hub/devices/${encodeURIComponent(device.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ room_id: roomId || null, project_id: device.project_id }),
      });
    } catch { /* ignora — la select torna al valore precedente al prossimo render */ }
    setSavingRoom(false);
  }

  function startEdit() {
    setInputVal(displayName);
    setEditing(true);
    setTimeout(() => inputRef.current?.select(), 0);
  }

  async function commitEdit() {
    const trimmed = inputVal.trim();
    if (!trimmed || trimmed === displayName) { setEditing(false); return; }
    setSaving(true);
    try {
      await fetchAPI(`/api/hub/devices/${encodeURIComponent(device.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: trimmed, project_id: device.project_id }),
      });
      setDisplayName(trimmed);
    } catch { /* ignora — nome resta invariato */ }
    setSaving(false);
    setEditing(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter')  { e.preventDefault(); commitEdit(); }
    if (e.key === 'Escape') { setEditing(false); }
  }

  return (
    <div className="card flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-2xl leading-none">{icon}</span>
          <div className="min-w-0 flex-1">

            {editing ? (
              <input
                ref={inputRef}
                value={inputVal}
                onChange={e => setInputVal(e.target.value)}
                onBlur={commitEdit}
                onKeyDown={handleKeyDown}
                disabled={saving}
                className="w-full bg-hub-surface border border-hub-accent rounded px-1 py-0.5 text-sm font-medium text-hub-text focus:outline-none"
              />
            ) : (
              <button
                onClick={startEdit}
                className="group flex items-center gap-1 text-left w-full min-w-0"
                title="Rinomina"
              >
                <p className="text-sm font-medium text-hub-text truncate">{displayName}</p>
                <span className="text-hub-muted opacity-0 group-hover:opacity-100 transition-opacity text-xs">✏</span>
              </button>
            )}

            {/* L'id solo a chi installa: a chi abita non si mostra (13/11/2026). */}
            {installerMode && <p className="text-xs text-hub-muted font-mono truncate">{device.id}</p>}
          </div>
        </div>
        <StatusDot online={device.online} />
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Badge variant={deviceTypeBadge(device.type)}>{device.type}</Badge>
        <Badge variant="gray">{device.protocol}</Badge>
        {device.vendor && <Badge variant="gray">{device.vendor}</Badge>}
        {!installerMode && device.room_id && (() => {
          const room = rooms.find((r) => r.id === device.room_id);
          return room ? <Badge variant="gray">📍 {room.name}</Badge> : null;
        })()}
        {!device.online && <Badge variant="red">Non in linea</Badge>}
      </div>

      {sa(device, 'set_brightness') && device.online && (
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={1}
            max={100}
            value={brightness}
            onChange={e => setBrightness(Number(e.target.value))}
            // Un rilascio, un comando (19/12/2026, lettura a ritroso H16): con
            // `onMouseUp` E `onTouchEnd` un telefono mandava la stessa
            // luminosità due volte, e un errore spariva in un catch vuoto.
            onPointerUp={e => mandaLuce(Number((e.target as HTMLInputElement).value))}
            onKeyUp={e => { if (/^Arrow|^Page|^Home$|^End$/.test(e.key)) mandaLuce(Number((e.target as HTMLInputElement).value)); }}
            className="flex-1 accent-hub-accent"
            aria-label="Luminosità"
          />
          <span className="text-xs text-hub-muted w-8 text-right">{brightness}%</span>
        </div>
      )}
      {esitoLuce && <p className="text-xs text-hub-amber" role="status">{esitoLuce}</p>}

      {device.type === 'camera' ? (
        <CameraState state={device.state as Record<string, unknown>} />
      ) : (SENSOR_TYPES.has(device.type) || Object.keys(stato).length > 0) ? (
        SENSOR_TYPES.has(device.type)
          ? <SensorState
              state={stato}
              rileva={dice(device, 'motion')}
              capabilityTiming={device.capability_timing}
            />
          : installerMode
            ? <div className="text-xs text-hub-muted font-mono bg-hub-bg rounded-lg px-2 py-1.5 break-all line-clamp-2">
                {JSON.stringify(stato)}
              </div>
            : null
      ) : null}

      {/* Spostare un device lo decide il ruolo (proposta 4, 14/11/2026), come l'Hub. */}
      {gestisce && rooms.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-hub-muted shrink-0">Stanza</span>
          <select
            value={displayRoom}
            onChange={handleRoomChange}
            disabled={savingRoom}
            aria-label="Assegna stanza"
            className="flex-1 bg-hub-bg border border-hub-border rounded px-2 py-0.5 text-xs text-hub-text focus:outline-none focus:border-hub-accent"
          >
            <option value="">— nessuna —</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-hub-border/50">
        <div className="flex items-center gap-2">
          {device.online && lastSeen ? (
            <span className="text-xs text-hub-muted">visto {lastSeen}</span>
          ) : (
            <span className={`text-xs ${device.online ? 'text-hub-muted' : 'text-hub-red'}`}>
              {device.online ? 'In linea' : 'Non in linea'}
            </span>
          )}
          <Link
            href={`/devices/${encodeURIComponent(device.id)}`}
            className="text-xs text-hub-muted hover:text-hub-accent transition-colors"
          >
            Dettaglio →
          </Link>
        </div>
        <CommandButton device={device} />
      </div>
    </div>
  );
}
