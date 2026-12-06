/**
 * percorsi.ts — quali indirizzi sono pubblici, quali sono ambigui, dove si
 * torna dopo il login. Una regola, letta dal middleware e dai due proxy.
 *
 * Il 6/12/2026, provato sul Pi: `/api/brain/projects` → 401, ma
 * `/api/brain/status/..%2Fprojects` → 200. Il middleware confrontava il
 * PREFISSO del percorso grezzo (`/api/brain/status` è pubblico); Next decodifica
 * poi il segmento in `../projects`, il proxy lo ricompone e `fetch` risale.
 * Al Brain arrivava col segreto di servizio, cioè da admin: dalla LAN, senza
 * login, si comandavano i device. Da fuori lo fermava il ponte (403).
 */

/** Pubblici per indirizzo ESATTO: un file o una rotta, non ciò che comincia così. */
const PUBBLICI_ESATTI = new Set([
  '/login',
  '/api/gateway/status',
  '/api/brain/status',
  '/favicon.ico',
  '/mario-ca.crt',
  '/manifest.json',
  '/manifest.webmanifest',
  '/sw.js',
  '/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png',
  '/logo-mario.png',
]);

/**
 * Pubbliche per CARTELLA: tutto ciò che sta sotto. Finiscono con `/`, così
 * `/api/auth/` non apre `/api/authX`.
 * `/api/hub/auth/` NON è qui (tolta il 7/11/2026): login, refresh e logout
 * parlano all'Hub dalle rotte `/api/auth/*`; dal proxy `/api/hub/auth/me`
 * senza login rispondeva «admin» col token tecnico.
 */
const CARTELLE_PUBBLICHE = [
  '/api/auth/',
  '/_next/',
  '/icons/',
  '/screenshots/',
  '/.well-known/',
];

/**
 * Un percorso che, decodificato, dice un'altra cosa da quella che si legge:
 * una barra o un `\` scritti in codice, o un segmento `.`/`..`. Nessuna pagina
 * e nessuna rotta della PWA ne ha bisogno, e ognuno è un modo per risalire.
 */
export function percorsoAmbiguo(pathname: string): boolean {
  if (/%(2f|5c)/i.test(pathname)) return true;
  let decodificato: string;
  try { decodificato = decodeURIComponent(pathname); } catch { return true; }
  return decodificato.split(/[\\/]/).some((s) => s === '.' || s === '..');
}

/** Un percorso pubblico: indirizzo esatto o dentro una cartella pubblica, mai ambiguo. */
export function ePubblico(pathname: string): boolean {
  if (percorsoAmbiguo(pathname)) return false;
  return PUBBLICI_ESATTI.has(pathname) || CARTELLE_PUBBLICHE.some((c) => pathname.startsWith(c));
}

/**
 * I segmenti che un proxy ricompone con `join('/')`: Next li ha già decodificati,
 * quindi una barra qui dentro è una barra che il client ha scritto in codice.
 */
export function segmentiAmbigui(segmenti: string[]): boolean {
  return segmenti.some((s) => s === '.' || s === '..' || /[\\/]/.test(s));
}

/**
 * Dove si torna dopo il login: solo un percorso di QUESTO sito. `//altro.it`,
 * `/\altro.it`, `https://…`, `javascript:…` tornano a casa (`/`).
 */
export function rientroSicuro(from: string | null | undefined): string {
  if (!from || !from.startsWith('/')) return '/';
  if (from.startsWith('//') || from.startsWith('/\\')) return '/';
  if (/[\u0000-\u001f]/.test(from)) return '/';
  return from;
}
