// Núcleo del idioma preferido (sin dependencias de Expo para poder probarlo con Node).
// Regla de Luis (2026-12-02): en pantalla manda SIEMPRE lo que la persona eligió en este aparato; el idioma guardado en el servidor
// solo se aplica cuando el aparato no tiene ninguna elección (aparato nuevo). Al cambiar el idioma con el selector se guarda aquí y,
// si hay sesión, se manda al servidor (PUT /api/v1/me/language) sin bloquear ni mostrar error si falla la red.
export type AppLanguage = 'es' | 'en';

export const isAppLanguage = (v: unknown): v is AppLanguage => v === 'es' || v === 'en';

export interface LanguageSyncDeps {
  /** Elección guardada en el aparato (null = ninguna). */
  readLocal: () => Promise<string | null>;
  writeLocal: (lng: AppLanguage) => Promise<void>;
  /** Cambia el idioma de la pantalla. */
  apply: (lng: AppLanguage) => Promise<void>;
  /** Hay sesión abierta (token de acceso disponible). */
  hasSession: () => boolean;
  /** PUT al servidor; puede lanzar. */
  putServer: (lng: AppLanguage) => Promise<void>;
}

export function createLanguageSync(deps: LanguageSyncDeps) {
  let chosen: AppLanguage | null = null;

  async function sendToServer(lng: AppLanguage): Promise<void> {
    if (!deps.hasSession()) return;
    try {
      await deps.putServer(lng);
    } catch {
      /* sin red: no se bloquea; se reintenta en el siguiente cambio o inicio de sesión */
    }
  }

  return {
    /** Al arrancar: restaura la elección del aparato (si la hay). */
    async restore(): Promise<AppLanguage | null> {
      const saved = await deps.readLocal();
      if (isAppLanguage(saved)) {
        chosen = saved;
        await deps.apply(saved);
        return saved;
      }
      return null;
    },
    /** El selector: guarda local, aplica y avisa al servidor (una sola llamada por cambio). */
    async choose(lng: AppLanguage): Promise<void> {
      chosen = lng;
      await deps.apply(lng);
      try {
        await deps.writeLocal(lng);
      } catch {
        /* sin almacenamiento: vale solo esta vez */
      }
      await sendToServer(lng);
    },
    /** Al iniciar sesión (o cargar el perfil): llega el idioma guardado en el servidor. */
    async onServerLanguage(serverLang: string | null | undefined): Promise<void> {
      const local = chosen ?? ((await deps.readLocal()) as string | null);
      if (isAppLanguage(local)) {
        chosen = local;
        // La elección del aparato manda; si el servidor tiene otra, se le corrige (reintento de un envío fallido).
        if (serverLang !== local) await sendToServer(local);
        return;
      }
      if (isAppLanguage(serverLang)) await deps.apply(serverLang); // aparato nuevo: arranca en el idioma guardado, sin fijarlo como elección
    },
  };
}
