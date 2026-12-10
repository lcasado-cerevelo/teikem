import { getAccessToken, getCompanyTenantIds, hasRefreshHandler, setCompanyTokens } from '@config/axios';
import { fetchDriverSession } from './teikemAuth';
import { sessionStorage, type CompanyAccess, type StoredSession } from './tokenStorage';

// Lote 270 — renovación de la sesión COMPARTIDA entre la app (AuthContext) y la tarea en segundo plano (offline/salesBackground.ts).
// El refresh token ROTA en cada renovación (el anterior queda revocado). Si la app y la tarea renovaran cada una por su lado con el mismo token, la segunda
// recibiría «revocado» y la app cerraría la sesión. Por eso hay UNA renovación a la vez en todo el proceso (la que llega se une a la que corre) y, si alguien
// pide renovar con un token que ya se cambió en este proceso, se usa el vigente. Avisa a quien escuche (AuthContext pone su estado al día).

type Listener = (s: StoredSession) => void;

let inflight: Promise<StoredSession> | null = null;
/** Tokens ya cambiados en este proceso → el que los reemplazó. */
const rotated = new Map<string, string>();
let lastRenewAt = 0;
const listeners = new Set<Listener>();

export function onSessionRenewed(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

let generation = 0;

/** Al cerrar sesión: una renovación que todavía corre (p. ej. de la tarea en segundo plano) ya no guarda nada ni pone tokens. */
export function invalidateRenewals(): void {
  generation++;
  inflight = null;
}

/** El token vigente: si `token` ya se cambió en este proceso, el que lo reemplazó (siguiendo la cadena). */
function current(token: string): string {
  let t = token;
  for (let i = 0; i < 50 && rotated.has(t); i++) t = rotated.get(t)!;
  return t;
}

/** Renueva la sesión (una sola a la vez en el proceso): tokens de acceso nuevos en memoria y el refresh token nuevo guardado. Lanza si no se pudo. */
export function renewSession(refreshToken: string, previous?: StoredSession | null): Promise<StoredSession> {
  if (inflight) return inflight;
  const from = current(refreshToken);
  const gen = generation;
  const run = (async () => {
    const dto = await fetchDriverSession(from);
    if (gen !== generation) throw new Error('renewal-cancelled');
    const tokens: Record<number, string> = {};
    const list: CompanyAccess[] = dto.companies.map((c) => {
      if (c.accessToken) tokens[c.tenantId] = c.accessToken;
      return { tenantId: c.tenantId, name: c.tenantName, blocked: c.blocked ?? null, permissions: c.permissions ?? [], isDriver: !!c.isDriver };
    });
    setCompanyTokens(tokens);
    if (dto.refreshToken && dto.refreshToken !== from) rotated.set(from, dto.refreshToken);
    lastRenewAt = Date.now();
    const next: StoredSession = { refreshToken: dto.refreshToken, refreshExpiresAt: Date.parse(dto.refreshExpiresAtUtc), user: previous?.user, companies: list, driverOnly: !!dto.driverOnly };
    await sessionStorage.save(next);
    for (const l of listeners) {
      try {
        l(next);
      } catch {
        /* quien escucha no detiene la renovación */
      }
    }
    return next;
  })();
  inflight = run;
  const clear = () => {
    if (inflight === run) inflight = null;
  };
  run.then(clear, clear);
  return run;
}

/** Los tokens de acceso duran 15 min (AccessTokenMinutes del servidor): sin la app para renovarlos ante un 401, la tarea los renueva si tienen más de 10. */
const BACKGROUND_TOKEN_MAX_AGE_MS = 10 * 60_000;

/**
 * Lote 270: deja tokens de acceso válidos para la tarea en segundo plano. Con la app viva (AuthContext registró la renovación ante un 401) basta que haya tokens;
 * sin ella (Android la corre sin pantallas, iOS puede relanzar la app en segundo plano) se renueva con la sesión guardada. NUNCA cierra la sesión: si el
 * servidor la rechaza o no hay señal, devuelve false y la app decide al abrirse.
 */
export async function ensureBackgroundSession(now = Date.now()): Promise<boolean> {
  const hasTokens = getCompanyTenantIds().length > 0 && getAccessToken() != null;
  if (hasTokens && (hasRefreshHandler() || now - lastRenewAt < BACKGROUND_TOKEN_MAX_AGE_MS)) return true;
  const stored = await sessionStorage.load().catch(() => null);
  if (!stored || stored.refreshExpiresAt < now) return false;
  try {
    await renewSession(stored.refreshToken, stored);
    return true;
  } catch {
    return false;
  }
}
