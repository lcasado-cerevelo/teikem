import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';

// Huella o rostro del teléfono (expo-local-authentication) — «Abrir con huella».
//
// REGLA (igual que el portal del cliente): la huella NO reemplaza el primer ingreso ni el MFA. Solo ABRE la sesión que ya está guardada en el teléfono
// (la app se bloquea al arrancar y al volver de segundo plano pasados unos minutos). La contraseña NO se guarda en el teléfono: antes se guardaba y se
// reenviaba con la huella, lo que se saltaba el MFA de la compañía. Cuando la sesión vence (los días o minutos que fija la compañía) se pide todo otra vez.
//
// OJO: la huella la valida el teléfono, no el servidor: cualquier huella registrada en el teléfono lo abre. Por eso el MFA se sigue pidiendo en cada ingreso nuevo.

const KEY = 'teikem.choferes.biometric';

// Lote 261 — SOLO para el recorrido visual (scripts/visual-submitauth.cjs): la web no tiene huella, así que el export compilado con
// EXPO_PUBLIC_VISUAL_BIOMETRIC=1 lee una huella simulada de localStorage («teikem.visual.biometric» = { available, enabled, ok, prompts }). En el teléfono
// (Android/iOS) y en cualquier otro export esto no existe: Platform.OS no es 'web' o la variable no viene, y todo sigue igual que antes.
const VISUAL_KEY = 'teikem.visual.biometric';
const VISUAL_SIM = Platform.OS === 'web' && process.env.EXPO_PUBLIC_VISUAL_BIOMETRIC === '1';
type VisualSim = { available?: boolean; enabled?: boolean; ok?: boolean; prompts?: number; lastPrompt?: string };
function visualSim(): VisualSim | null {
  if (!VISUAL_SIM) return null;
  try {
    return (JSON.parse(localStorage.getItem(VISUAL_KEY) ?? 'null') as VisualSim | null) ?? {};
  } catch {
    return {};
  }
}
function saveVisualSim(next: VisualSim): void {
  try {
    localStorage.setItem(VISUAL_KEY, JSON.stringify(next));
  } catch {
    /* sin almacenamiento */
  }
}

/** Minutos en segundo plano antes de volver a pedir la huella. */
export const LOCK_AFTER_MINUTES = 2;
/** Fallos seguidos de la huella antes de pedir la contraseña de nuevo (se cierra la sesión del teléfono). */
export const MAX_BIOMETRIC_FAILURES = 5;

/** ¿Hay que bloquear al volver a primer plano? `backgroundedAt` = cuándo salió de primer plano (null = nunca salió). */
export function shouldLock(enabled: boolean, backgroundedAt: number | null, now: number, afterMinutes = LOCK_AFTER_MINUTES): boolean {
  if (!enabled || backgroundedAt === null) return false;
  return now - backgroundedAt >= afterMinutes * 60_000;
}

// Hay lector Y al menos una huella o rostro registrado.
export async function isBiometricAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return !!visualSim()?.available;
  try {
    if (!(await LocalAuthentication.hasHardwareAsync())) return false;
    return await LocalAuthentication.isEnrolledAsync();
  } catch {
    return false;
  }
}

export async function getBiometricEnabled(): Promise<boolean> {
  if (Platform.OS === 'web') return !!visualSim()?.enabled;
  try {
    return (await SecureStore.getItemAsync(KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setBiometricEnabled(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    const sim = visualSim();
    if (sim) saveVisualSim({ ...sim, enabled: value });
    return;
  }
  if (value) await SecureStore.setItemAsync(KEY, '1');
  else await SecureStore.deleteItemAsync(KEY);
}

// Pide la huella (o el PIN del teléfono). true = el dueño del teléfono se identificó.
export async function authenticate(promptMessage: string, cancelLabel: string): Promise<boolean> {
  const sim = visualSim();
  if (sim) {
    // Lote 268: también el texto que se mostró (el recorrido comprueba «Enviar N pedido(s) · $X» al sincronizar)
    saveVisualSim({ ...sim, prompts: (sim.prompts ?? 0) + 1, lastPrompt: promptMessage });
    return sim.ok !== false;
  }
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel,
      disableDeviceFallback: false, // el PIN del teléfono queda como respaldo
    });
    return result.success;
  } catch {
    return false;
  }
}
