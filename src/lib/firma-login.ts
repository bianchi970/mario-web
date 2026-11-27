/**
 * firma-login.ts — si CONTROLLA un login dell'Hub, senza poterne firmare uno.
 *
 * Fino al 27/11/2026 i login erano HS256 e qui serviva `JWT_SECRET`, lo stesso
 * segreto con cui l'Hub li firma: il VPS che lo teneva poteva firmare un login
 * da amministratore per chiunque, senza password. Ora l'Hub firma ES256 con la
 * sua chiave privata, che resta sul Pi, e qui c'è solo la PUBBLICA
 * (`HUB_JWT_PUBLIC_KEY`, il PEM in base64 su una riga; un PEM per intero vale
 * uguale). Si accetta SOLO ES256: un HS256 firmato con la chiave pubblica usata
 * come segreto non passa.
 *
 * Web Crypto: gira nel middleware (runtime Edge) e nei test.
 */

export type EsitoLogin = { valid: boolean; mustChange: boolean; expired: boolean };

const RIFIUTATO: EsitoLogin = { valid: false, mustChange: false, expired: false };

export function pemDa(valore: string): string {
  const v = valore.trim();
  if (!v) return '';
  return v.includes('BEGIN') ? v.replace(/\\n/g, '\n') : atob(v);
}

function base64urlDecode(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? 0 : 4 - (b64.length % 4);
  const raw = atob(b64 + '='.repeat(pad));
  const buf = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
  return buf;
}

async function chiaveDa(pem: string): Promise<CryptoKey> {
  const corpo = pem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(corpo), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
}

export async function controllaLogin(token: string, chiavePubblica: string): Promise<EsitoLogin> {
  try {
    const pem = pemDa(chiavePubblica);
    if (!pem) return RIFIUTATO;
    const parts = token.split('.');
    if (parts.length !== 3) return RIFIUTATO;

    const header = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0]))) as { alg?: string };
    if (header.alg !== 'ES256') return RIFIUTATO;

    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      await chiaveDa(pem),
      base64urlDecode(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!ok) return RIFIUTATO;  // firma non valida → non provare refresh

    const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[1]))) as {
      exp?: number; must_change_password?: boolean; role?: string; typ?: string;
    };
    // Un refresh non è un'identità (lo stesso controllo del Brain).
    if (payload.typ === 'refresh' || !payload.role) return RIFIUTATO;

    if (payload.exp && payload.exp * 1000 < Date.now()) {
      // Firma valida ma token scaduto → candidato per refresh
      return { valid: false, mustChange: false, expired: true };
    }
    return { valid: true, mustChange: payload.must_change_password === true, expired: false };
  } catch {
    return RIFIUTATO;
  }
}
