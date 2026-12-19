'use client';

export class ApiClientError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

function readError(payload: unknown): { message: string; code?: string } {
  if (!payload || typeof payload !== 'object') {
    return { message: 'Errore richiesta' };
  }
  const error = (payload as { error?: unknown }).error;
  if (typeof error === 'string' && error.trim()) {
    return { message: error, code: error };
  }
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    const code = (error as { code?: unknown }).code;
    if (typeof message === 'string' && message.trim()) {
      return { message, code: typeof code === 'string' && code.trim() ? code : undefined };
    }
    if (typeof code === 'string' && code.trim()) {
      return { message: code, code };
    }
  }
  return { message: 'Errore richiesta' };
}

// Un errore si mostra a una PERSONA (19/12/2026, lettura a ritroso D2): arrivavano
// «timeout after 5000ms», «HUB_COMMAND_FAILED», «Bad Gateway» e id di device
// sullo schermo. Un messaggio già in italiano resta com'è (le frasi di MARIO e
// dell'Hub); un id non si mostra mai; il resto si dice con le parole di tutti.
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const PAROLE_ITALIANE = /\b(non|il|la|lo|di|che|è|un|una|per|ho|ha|sono|del|della|nessun[oa]?|dispositivo)\b/i;

export function erroreDetto(message: string, status = 0): string {
  const m = String(message || '').replace(UUID, 'un dispositivo').trim();
  if (m && PAROLE_ITALIANE.test(m) && !/[A-Z]{3,}_[A-Z_]+/.test(m)) return m;
  if (status === 401) return 'Devi rientrare: il tuo accesso è scaduto.';
  if (status === 403) return 'Non hai il permesso per farlo.';
  if (status === 404) return 'Non lo trovo.';
  if (status === 429) return 'Troppe richieste insieme: riprova fra poco.';
  if (status >= 500 || /timeout|gateway|unavailable|fetch|network/i.test(m)) {
    return "MARIO o l'Hub non hanno risposto: non so se il comando è arrivato.";
  }
  return 'Qualcosa non è andato.';
}

async function doFetch(path: string, options: RequestInit): Promise<Response> {
  return fetch(path, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
    cache: 'no-store',
  });
}

let _refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  if (_refreshing) return _refreshing;
  _refreshing = (async () => {
    try {
      const r = await fetch('/api/auth/refresh', { method: 'POST', cache: 'no-store' });
      return r.ok;
    } catch {
      return false;
    } finally {
      _refreshing = null;
    }
  })();
  return _refreshing;
}

export async function fetchAPI<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = options.method ?? 'GET';
  let res = await doFetch(path, options);
  console.log('[API]', method, path, res.status);
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      res = await doFetch(path, options);
      console.log('[API] retry after refresh', method, path, res.status);
    }
  }
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const error = readError(payload);
    throw new ApiClientError(erroreDetto(error.message, res.status), res.status, error.code);
  }
  return payload as T;
}
