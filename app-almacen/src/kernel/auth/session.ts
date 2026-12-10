// Lote 8A-app — identidad del aparato (registro, `UserDevice`) y sesión del usuario que lo tiene en mano ahora mismo.
// Ambas viven en expo-secure-store (cifrado por el sistema; sobrevive a cerrar la app, se borra al desinstalar). El PIN
// del usuario nunca se guarda aquí: se manda al servidor en cada /auth/device/login y el servidor responde con tokens.
//
// 2026-09-30 (varias compañías): el teléfono guarda VARIOS registros, uno por compañía, cada uno con su propia base SQLite
// (`dbName`). `device` es el registro con el que se trabaja ahora; con más de uno, al salir el usuario se vuelve a elegir.
import * as SecureStore from 'expo-secure-store'

import { clearOfflinePinVerifier } from './pinVerifier'

export interface DeviceIdentity {
  devicePublicId: string
  deviceSecret: string
  tenantName: string
  defaultWarehousePublicId: string | null
  theme: string | null
  /** Lote 16: modo de recepción del almacén por defecto ('PUTAWAY' | 'DIRECT'), del registro y de cada heartbeat.
   *  Opcional: un aparato registrado antes del lote no lo tiene guardado hasta su siguiente heartbeat. */
  defaultWarehouseReceivingMode?: string | null
  /** Lote 161: «el recibo exige documento» de la compañía ('FREE' | 'ANY_DOCUMENT' | 'ASN' | 'PURCHASE_ORDER'), del registro y de cada latido. Sin valor = libre. */
  receiptRequirement?: string | null
  /** Lote 265: cómo despacha la compañía sus órdenes de venta ('BATCH' por lotes | 'ORDER' por orden), del registro y de cada latido. Sin valor = por lotes (como siempre). */
  salesDispatchMode?: string | null
  /** Lote 269: días hacia atrás que la compañía permite para la fecha de recepción sin el permiso `warehouse.receive_backdate` (0 a 365), del registro y de cada latido. Sin valor = 7. */
  receiptBackdateDays?: number | null
  /** Archivo SQLite de esta compañía. Sin valor = la base única de antes de 2026-09-30 (`teikem_almacen.db`). */
  dbName?: string
  /** 2026-10-07 (varios almacenes): almacén elegido en el aparato para trabajar, distinto del «por defecto» que fija la web.
   *  Sin valor = se trabaja en el por defecto. Se borra si la web cambia el por defecto o si el almacén deja de estar activo. */
  selectedWarehouse?: SelectedWarehouse | null
}

export interface SelectedWarehouse {
  publicId: string
  name: string
  /** Modo de recepción de ESE almacén ('PUTAWAY' | 'DIRECT'); el del por defecto viaja en `defaultWarehouseReceivingMode`. */
  receivingMode: string | null
}

export interface UserSession {
  accessToken: string
  accessExpiresAtUtc: string
  refreshToken: string
  refreshExpiresAtUtc: string
  tenantId: number
  userId: number
  fullName: string
}

interface State {
  /** Todos los registros del teléfono (uno por compañía). */
  devices: DeviceIdentity[]
  /** Registro activo (null con varios registros y ninguno elegido todavía). */
  device: DeviceIdentity | null
  session: UserSession | null
  /** Bloqueada: la sesión sigue guardada pero pide el PIN otra vez (botón Bloquear, o arranque en frío de la app). Solo en memoria. */
  locked: boolean
  hydrated: boolean
}

const KEYS = {
  devices: 'teikem.device.identities',
  active: 'teikem.device.active',
  /** Registro único de antes de 2026-09-30: se convierte en el primer elemento de la lista al arrancar. */
  legacyDevice: 'teikem.device.identity',
  session: 'teikem.user.session',
}

let state: State = { devices: [], device: null, session: null, locked: false, hydrated: false }
const listeners = new Set<() => void>()
function emit(): void {
  listeners.forEach((l) => l())
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSessionState(): State {
  return state
}

/** Nombre del archivo SQLite para un registro nuevo. */
export function dbNameFor(devicePublicId: string): string {
  return `teikem_almacen_${devicePublicId.replace(/[^0-9a-zA-Z]/g, '').slice(0, 32)}.db`
}

async function persist(devices: DeviceIdentity[], activeId: string | null): Promise<void> {
  await SecureStore.setItemAsync(KEYS.devices, JSON.stringify(devices))
  if (activeId) await SecureStore.setItemAsync(KEYS.active, activeId)
  else await SecureStore.deleteItemAsync(KEYS.active)
}

function pickActive(devices: DeviceIdentity[], activeId: string | null): DeviceIdentity | null {
  return devices.find((d) => d.devicePublicId === activeId) ?? (devices.length === 1 ? devices[0] : null)
}

/** Carga los registros y la sesión guardados. Se llama una vez al arrancar. */
export async function hydrateSession(): Promise<void> {
  const [devicesRaw, activeId, legacyRaw, sessionRaw] = await Promise.all([
    SecureStore.getItemAsync(KEYS.devices),
    SecureStore.getItemAsync(KEYS.active),
    SecureStore.getItemAsync(KEYS.legacyDevice),
    SecureStore.getItemAsync(KEYS.session),
  ])
  let devices = devicesRaw ? (JSON.parse(devicesRaw) as DeviceIdentity[]) : []
  let active = activeId
  if (legacyRaw) {
    // Instalación de antes: su registro y su base (sin dbName) pasan a ser el primero de la lista.
    const legacy = JSON.parse(legacyRaw) as DeviceIdentity
    if (!devices.some((d) => d.devicePublicId === legacy.devicePublicId)) devices = [legacy, ...devices]
    active = active ?? legacy.devicePublicId
    await persist(devices, active)
    await SecureStore.deleteItemAsync(KEYS.legacyDevice)
  }
  const device = pickActive(devices, active)
  state = {
    devices,
    device,
    // Una sesión sin registro activo no sirve (otra compañía o ninguna elegida).
    session: device && sessionRaw ? (JSON.parse(sessionRaw) as UserSession) : null,
    // 2026-10-07: al abrir la app (aunque quede una sesión guardada) se pide el PIN de nuevo.
    locked: Boolean(device && sessionRaw),
    hydrated: true,
  }
  emit()
}

/** Registro nuevo (otra compañía): se agrega a la lista y pasa a ser el activo, sin usuario todavía. */
export async function addDeviceIdentity(device: DeviceIdentity): Promise<void> {
  const devices = [...state.devices.filter((d) => d.devicePublicId !== device.devicePublicId), device]
  await persist(devices, device.devicePublicId)
  await SecureStore.deleteItemAsync(KEYS.session)
  state = { ...state, devices, device, session: null, locked: false }
  emit()
}

/** Cambia datos del registro activo (heartbeat: almacén, tema, modo de recepción) sin tocar la sesión. */
export async function updateDeviceIdentity(patch: Partial<DeviceIdentity>): Promise<void> {
  const current = state.device
  if (!current) return
  const device = { ...current, ...patch }
  const devices = state.devices.map((d) => (d.devicePublicId === current.devicePublicId ? device : d))
  await persist(devices, device.devicePublicId)
  state = { ...state, devices, device }
  emit()
}

/** Elige con qué compañía (registro) se trabaja; la sesión de usuario anterior se cierra. */
export async function selectDevice(devicePublicId: string | null): Promise<void> {
  const device = devicePublicId ? (state.devices.find((d) => d.devicePublicId === devicePublicId) ?? null) : null
  await persist(state.devices, device?.devicePublicId ?? null)
  await SecureStore.deleteItemAsync(KEYS.session)
  state = { ...state, device, session: null, locked: false }
  emit()
}

/** Quita de este teléfono el registro de UNA compañía (la que sea, no solo la activa); los demás siguen. Si era la activa,
 *  la sesión de usuario se cierra. No toca su base SQLite (eso lo hace `kernel/auth/companies.ts`). */
export async function removeDeviceIdentity(devicePublicId: string): Promise<void> {
  const devices = state.devices.filter((d) => d.devicePublicId !== devicePublicId)
  if (devices.length === state.devices.length) return
  const wasActive = state.device?.devicePublicId === devicePublicId
  const device = wasActive ? (devices.length === 1 ? devices[0] : null) : state.device
  await persist(devices, device?.devicePublicId ?? null)
  if (wasActive) await SecureStore.deleteItemAsync(KEYS.session)
  state = wasActive ? { ...state, devices, device, session: null, locked: false } : { ...state, devices }
  emit()
}

export async function saveUserSession(session: UserSession): Promise<void> {
  await SecureStore.setItemAsync(KEYS.session, JSON.stringify(session))
  state = { ...state, session, locked: false }
  emit()
}

/** Bloqueo rápido: la sesión y todo lo capturado se conservan; solo se pide el PIN de nuevo. */
export function lockSession(): void {
  if (!state.session || state.locked) return
  state = { ...state, locked: true }
  emit()
}

/** Desbloqueo sin señal (el PIN ya se comprobó contra la huella local): la sesión guardada sigue siendo la misma. */
export function unlockSessionLocal(): void {
  if (!state.session || !state.locked) return
  state = { ...state, locked: false }
  emit()
}

/** Cerrar sesión: el aparato sigue registrado, solo se pide PIN de nuevo. Con varias compañías, el siguiente usuario
 *  vuelve a elegir la suya. */
export async function clearUserSession(): Promise<void> {
  if (state.device && state.session) await clearOfflinePinVerifier(state.device.devicePublicId, state.session.userId)
  await SecureStore.deleteItemAsync(KEYS.session)
  if (state.devices.length > 1) {
    await persist(state.devices, null)
    state = { ...state, device: null, session: null, locked: false }
  } else {
    state = { ...state, session: null, locked: false }
  }
  emit()
}

export function __resetSessionForTests(): void {
  state = { devices: [], device: null, session: null, locked: false, hydrated: false }
  listeners.clear()
}

/** Nombre de antes de 2026-09-30 (un solo registro); hoy agrega el registro como `addDeviceIdentity`. */
export const saveDeviceIdentity = addDeviceIdentity
