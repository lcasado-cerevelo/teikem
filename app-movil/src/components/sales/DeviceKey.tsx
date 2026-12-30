import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { Text } from '@components/Text';
import PasswordInput from '@components/PasswordInput';
import { useAccess } from '@hooks/access';
import { useAuth } from '@hooks/AuthContext';
import { useIsOnline } from '@hooks/useIsOnline';
import { useStyles } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { authenticate, isBiometricAvailable } from '@services/auth/biometricAuth';
import { loadDeviceKey, registerDevice, removeDevice, unlockWithBiometric, unlockWithPin, useDeviceKeyStore, type DeviceSigner } from '@services/deviceKey';
import { prefsStorage } from '@services/prefsStorage';
import { fetchMfaEnabled, fetchSubmitAuth } from '@services/salesApi';
import { clearLocalSignatures } from '@/offline/salesSign';
import {
  DEVICE_OFFER_KEY, isRegisteredFor, missingTenants, offerAskedValue, PIN_MAX, pinError, protectionFor, registerMode, saveSignPlan, shouldOfferDevice,
  type DeviceKeyStatus, type DeviceProtection, type SaveSignPlan,
} from '@utils/deviceKeyRules';
import { OFFLINE_PERMISSION } from '@utils/offlineSalesRules';
import { passwordPlan } from '@utils/submitAuthRules';
import { stamp } from './OfflineBar';
import { Button, ErrorText, Field, Help } from './ui';

// 2026-12-30 (pedido de Luis: los pedidos sin conexión suben solos) — las pantallas de la LLAVE DEL TELÉFONO:
//  - RegisterDeviceSheet: «Registrar este teléfono para firmar pedidos» (la contraseña, el código MFA si la compañía lo pide y, en el teléfono sin huella, el PIN
//    de la app dos veces) y «Cambiar PIN» (la contraseña y el PIN nuevo).
//  - PinSheet + useDeviceSigner: pedir la huella o el PIN de la app para firmar al «Guardar para enviar».
//  - DevicePanel: el apartado «Este teléfono» de Perfil (estado, Registrar, Cambiar PIN, Quitar registro).
//  - DeviceRegisterOffer: la oferta después de entrar (con señal, si falta registrar; «Ahora no» = no se vuelve a ofrecer en 7 días).
// Todo campo de contraseña o PIN usa PasswordInput (con el ojito).

/** Lo que las pantallas saben de la llave del teléfono: el registro, la persona y las compañías donde toma pedidos sin conexión. */
export function useDeviceKey(): { status: DeviceKeyStatus | null; loaded: boolean; userId: number | null; tenantIds: number[]; missing: number[]; registered: (tenantId: number) => boolean } {
  const status = useDeviceKeyStore((s) => s.status);
  const loaded = useDeviceKeyStore((s) => s.loaded);
  const { user } = useAuth();
  const access = useAccess();
  const userId = user?.userId ?? null;
  const ids = access.companiesWith('sales.create').filter((c) => (c.permissions ?? []).includes(OFFLINE_PERMISSION)).map((c) => c.tenantId).join(',');
  const tenantIds = useMemo(() => (ids ? ids.split(',').map(Number) : []), [ids]);
  useEffect(() => {
    if (!loaded) void loadDeviceKey();
  }, [loaded]);
  const missing = useMemo(() => missingTenants(status, userId, tenantIds), [status, userId, tenantIds]);
  const registered = useCallback((tenantId: number) => isRegisteredFor(status, userId, tenantId), [status, userId]);
  return { status, loaded, userId, tenantIds, missing, registered };
}

// ---------------------------------------------------------------- registrar / cambiar PIN

/** Cuántas hojas de registro hay abiertas: mientras haya una, la oferta de después de entrar no se le pone encima. */
const useRegisterOpen = create<{ open: number }>(() => ({ open: 0 }));

export function RegisterDeviceSheet({ visible, kind = 'REGISTER', onClose, onDone }: {
  visible: boolean;
  /** REGISTER = registrar (o agregar las compañías que faltan); CHANGE_PIN = la misma llave con un PIN nuevo. */
  kind?: 'REGISTER' | 'CHANGE_PIN';
  onClose: () => void;
  onDone?: () => void;
}) {
  const styles = useStyles(createStyles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* el formulario se monta cada vez que se abre: la contraseña y el PIN nunca quedan de una vez a otra */}
        {visible ? <RegisterForm kind={kind} onClose={onClose} onDone={onDone} /> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function RegisterForm({ kind, onClose, onDone }: { kind: 'REGISTER' | 'CHANGE_PIN'; onClose: () => void; onDone?: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { status, userId, tenantIds } = useDeviceKey();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [bio, setBio] = useState<boolean | null>(null);
  const [mfa, setMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<'password' | 'mfaCode' | 'pin' | null>(null);
  const [done, setDone] = useState(false);

  const mode = kind === 'CHANGE_PIN' ? 'KEEP_KEY' : registerMode(status, userId);
  const protection: DeviceProtection | null = kind === 'CHANGE_PIN' ? 'PIN' : mode === 'ADD' && status ? status.protection : bio === null ? null : protectionFor(bio);
  const asksPin = protection === 'PIN' && mode !== 'ADD';
  const firstTenant = tenantIds[0] ?? 0;

  useEffect(() => {
    useRegisterOpen.setState((s) => ({ open: s.open + 1 }));
    return () => useRegisterOpen.setState((s) => ({ open: Math.max(0, s.open - 1) }));
  }, []);

  useEffect(() => {
    let alive = true;
    void isBiometricAvailable().then((v) => alive && setBio(v));
    // ¿la compañía pide el código MFA con la contraseña? (lo mismo que al enviar un pedido; si el servidor no lo dice, lo que diga la cuenta)
    if (firstTenant) {
      void (async () => {
        const plan = passwordPlan(await fetchSubmitAuth(firstTenant), false);
        const need = plan.mfa ?? (await fetchMfaEnabled(firstTenant));
        if (alive) setMfa(need);
      })();
    }
    return () => {
      alive = false;
    };
  }, [firstTenant]);

  const showMfa = mfa || bad === 'mfaCode';

  const submit = async () => {
    setError(null);
    setBad(null);
    if (!userId || tenantIds.length === 0 || !protection) return;
    if (password === '') { setBad('password'); return setError(t('DEVICE_KEY.REGISTER.PASSWORD_MISSING')); }
    if (showMfa && code.trim() === '') { setBad('mfaCode'); return setError(t('SALES_ORDER.SEND.MFA_MISSING')); }
    if (asksPin) {
      const pe = pinError(pin, pin2);
      if (pe) { setBad('pin'); return setError(t(`DEVICE_KEY.PIN.ERROR_${pe}`)); }
    }
    setBusy(true);
    try {
      // con huella: primero se comprueba que quien registra puede pasarla (como al activar «Abrir con huella»)
      if (protection === 'BIOMETRIC' && mode !== 'ADD' && !(await authenticate(t('DEVICE_KEY.REGISTER.BIOMETRIC_PROMPT'), t('LOCK.CANCEL')))) {
        return setError(t('DEVICE_KEY.REGISTER.BIOMETRIC_FAILED'));
      }
      const r = await registerDevice({ userId, tenantIds, password, mfaCode: code.trim() || undefined, protection, pin: asksPin ? pin : null, mode, fallbackName: t('DEVICE_KEY.DEFAULT_NAME') });
      if (r.newKey) await clearLocalSignatures(userId).catch(() => undefined);
      if (r.failed) {
        const f = r.failed;
        setBad(f.field === 'mfaCode' ? 'mfaCode' : f.field === 'password' ? 'password' : null);
        setError(f.network ? t('DEVICE_KEY.REGISTER.NO_SIGNAL') : f.field === 'storage' ? t('DEVICE_KEY.REGISTER.STORAGE_ERROR') : f.message ?? t('DEVICE_KEY.REGISTER.ERROR'));
        if (r.ok.length === 0) return;
      }
      setPassword(''); setPin(''); setPin2(''); setCode('');
      if (!r.failed) setDone(true);
      onDone?.();
    } finally {
      setBusy(false);
    }
  };

  return (
        <View style={[styles.card, styles.tall]} testID="device-register">
          <ScrollView contentContainerStyle={styles.cardBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.title} accessibilityRole="header">{t(kind === 'CHANGE_PIN' ? 'DEVICE_KEY.PIN.CHANGE_TITLE' : 'DEVICE_KEY.REGISTER.TITLE')}</Text>
            {done ? (
              <Text style={styles.ok} accessibilityRole="alert" testID="device-register-done">{t(kind === 'CHANGE_PIN' ? 'DEVICE_KEY.PIN.CHANGED' : 'DEVICE_KEY.REGISTER.DONE')}</Text>
            ) : (
              <>
                <Help>{t(kind === 'CHANGE_PIN' ? 'DEVICE_KEY.PIN.CHANGE_BODY' : mode === 'ADD' ? 'DEVICE_KEY.REGISTER.BODY_ADD' : 'DEVICE_KEY.REGISTER.BODY')}</Help>
                {kind === 'REGISTER' && protection ? (
                  <Text style={styles.note} testID="device-protection">{t(protection === 'BIOMETRIC' ? 'DEVICE_KEY.REGISTER.WITH_BIOMETRIC' : 'DEVICE_KEY.REGISTER.WITH_PIN')}</Text>
                ) : null}
                <View style={styles.field}>
                  <Text style={styles.label}>{t('SALES_ORDER.SEND.PASSWORD')}</Text>
                  <PasswordInput
                    style={[styles.input, bad === 'password' && styles.inputError]}
                    value={password}
                    onChangeText={setPassword}
                    accessibilityLabel={t('SALES_ORDER.SEND.PASSWORD')}
                    textContentType="none"
                    autoComplete="off"
                    importantForAutofill="no"
                    testID="device-password"
                  />
                </View>
                {showMfa ? (
                  <Field label={t('SALES_ORDER.SEND.MFA')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={10} textContentType="oneTimeCode" autoComplete="one-time-code" />
                ) : null}
                {asksPin ? (
                  <>
                    <View style={styles.field}>
                      <Text style={styles.label}>{t('DEVICE_KEY.PIN.NEW')}</Text>
                      <PasswordInput
                        style={[styles.input, bad === 'pin' && styles.inputError]}
                        value={pin}
                        onChangeText={(v) => setPin(v.replace(/\D/g, ''))}
                        keyboardType="number-pad"
                        maxLength={PIN_MAX}
                        accessibilityLabel={t('DEVICE_KEY.PIN.NEW')}
                        textContentType="none"
                        autoComplete="off"
                        importantForAutofill="no"
                        testID="device-pin"
                      />
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.label}>{t('DEVICE_KEY.PIN.REPEAT')}</Text>
                      <PasswordInput
                        style={[styles.input, bad === 'pin' && styles.inputError]}
                        value={pin2}
                        onChangeText={(v) => setPin2(v.replace(/\D/g, ''))}
                        keyboardType="number-pad"
                        maxLength={PIN_MAX}
                        accessibilityLabel={t('DEVICE_KEY.PIN.REPEAT')}
                        textContentType="none"
                        autoComplete="off"
                        importantForAutofill="no"
                        testID="device-pin-repeat"
                      />
                    </View>
                    <Help>{t('DEVICE_KEY.PIN.HELP')}</Help>
                  </>
                ) : null}
              </>
            )}
            {error ? <ErrorText>{error}</ErrorText> : null}
            {done ? (
              <Button label={t('SALES_ORDER.CLOSE')} onPress={onClose} testID="device-register-close" />
            ) : (
              <View style={styles.actions}>
                <Button kind="outline" flex={1} label={t('COMMON.CANCEL')} onPress={onClose} disabled={busy} />
                <Button flex={1.4} label={t(kind === 'CHANGE_PIN' ? 'DEVICE_KEY.PIN.CHANGE_SAVE' : 'DEVICE_KEY.REGISTER.CONFIRM')} onPress={() => void submit()} busy={busy} disabled={!protection} testID="device-register-confirm" />
              </View>
            )}
          </ScrollView>
        </View>
  );
}

// ---------------------------------------------------------------- pedir el PIN para firmar

export function PinSheet({ visible, attempt = 0, busy, error, onCancel, onConfirm }: {
  visible: boolean;
  /** Sube con cada intento fallido: el campo se vacía para escribir el PIN otra vez. */
  attempt?: number;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (pin: string) => void;
}) {
  const styles = useStyles(createStyles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {visible ? <PinForm key={attempt} busy={busy} error={error} onCancel={onCancel} onConfirm={onConfirm} /> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function PinForm({ busy, error, onCancel, onConfirm }: { busy: boolean; error: string | null; onCancel: () => void; onConfirm: (pin: string) => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const [pin, setPin] = useState('');
  const [missing, setMissing] = useState(false);
  const confirm = () => {
    if (pinError(pin, pin)) return setMissing(true);
    setMissing(false);
    onConfirm(pin);
  };
  return (
        <View style={styles.card} testID="device-pin-sheet">
          <View style={styles.cardBody}>
            <Text style={styles.title} accessibilityRole="header">{t('DEVICE_KEY.SIGN.PIN_TITLE')}</Text>
            <Help>{t('DEVICE_KEY.SIGN.PIN_BODY')}</Help>
            <View style={styles.field}>
              <Text style={styles.label}>{t('DEVICE_KEY.PIN.LABEL')}</Text>
              <PasswordInput
                style={[styles.input, (missing || !!error) && styles.inputError]}
                value={pin}
                onChangeText={(v) => setPin(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                maxLength={PIN_MAX}
                accessibilityLabel={t('DEVICE_KEY.PIN.LABEL')}
                textContentType="none"
                autoComplete="off"
                importantForAutofill="no"
                onSubmitEditing={confirm}
                autoFocus
                testID="device-pin-entry"
              />
            </View>
            {missing ? <ErrorText>{t('DEVICE_KEY.PIN.ERROR_LENGTH')}</ErrorText> : null}
            {error ? <ErrorText>{error}</ErrorText> : null}
            <View style={styles.actions}>
              <Button kind="outline" flex={1} label={t('COMMON.CANCEL')} onPress={onCancel} disabled={busy} />
              <Button flex={1.4} label={t('DEVICE_KEY.SIGN.CONFIRM')} onPress={confirm} busy={busy} testID="device-pin-confirm" />
            </View>
          </View>
        </View>
  );
}

export type UnlockOutcome =
  /** La llave desbloqueada (con la huella o con el PIN): se firma con ella. */
  | { kind: 'SIGNER'; signer: DeviceSigner; method: DeviceProtection }
  /** No se confirmó (canceló la huella o la hoja del PIN). */
  | { kind: 'CANCELLED' }
  /** 5 PIN fallidos: la llave se borró; hay que registrar el teléfono de nuevo. */
  | { kind: 'WIPED' }
  /** El teléfono no firma (sin registrar, o registrado con una huella que ya no tiene): se sigue como antes. `plan` dice cuál. */
  | { kind: 'NONE'; plan: Extract<SaveSignPlan, 'UNAVAILABLE' | 'LEGACY_BIOMETRIC' | 'LEGACY_NONE'> };

/**
 * Pedir la huella o el PIN de la app y devolver la llave desbloqueada para firmar. `sheet` es la hoja del PIN: la pantalla la pone en su árbol.
 * `unlock(tenantId, prompt)` decide con saveSignPlan qué pedir en ESE momento.
 */
export function useDeviceSigner(): { unlock: (tenantId: number, prompt: string) => Promise<UnlockOutcome>; sheet: ReactNode } {
  const { t } = useTranslation();
  const { userId } = useDeviceKey();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const resolver = useRef<((o: UnlockOutcome) => void) | null>(null);

  const finish = (o: UnlockOutcome) => {
    setOpen(false);
    setBusy(false);
    setError(null);
    resolver.current?.(o);
    resolver.current = null;
  };

  const unlock = useCallback(async (tenantId: number, prompt: string): Promise<UnlockOutcome> => {
    const status = await loadDeviceKey();
    const registered = isRegisteredFor(status, userId, tenantId);
    const plan = saveSignPlan({ registered, protection: registered ? status?.protection ?? null : null, biometricAvailable: await isBiometricAvailable() });
    if (!userId) return { kind: 'NONE', plan: 'LEGACY_NONE' };
    if (plan === 'UNAVAILABLE' || plan === 'LEGACY_BIOMETRIC' || plan === 'LEGACY_NONE') return { kind: 'NONE', plan };
    if (plan === 'SIGN_BIOMETRIC') {
      const signer = await unlockWithBiometric(userId, prompt, t('LOCK.CANCEL'));
      return signer ? { kind: 'SIGNER', signer, method: 'BIOMETRIC' } : { kind: 'CANCELLED' };
    }
    return new Promise<UnlockOutcome>((resolve) => {
      resolver.current = resolve;
      setError(null);
      setOpen(true);
    });
  }, [userId, t]);

  const onPin = async (pin: string) => {
    if (!userId) return finish({ kind: 'CANCELLED' });
    setBusy(true);
    setError(null);
    const r = await unlockWithPin(userId, pin);
    if (r.ok) return finish({ kind: 'SIGNER', signer: r.signer, method: 'PIN' });
    if (r.wiped) {
      await clearLocalSignatures(userId).catch(() => undefined);
      return finish({ kind: 'WIPED' });
    }
    setBusy(false);
    setAttempt((n) => n + 1);
    setError(t('DEVICE_KEY.SIGN.PIN_WRONG', { count: r.left }));
  };

  const sheet = <PinSheet visible={open} attempt={attempt} busy={busy} error={error} onCancel={() => finish({ kind: 'CANCELLED' })} onConfirm={(pin) => void onPin(pin)} />;
  return { unlock, sheet };
}

// ---------------------------------------------------------------- «Este teléfono» (Perfil)

export function DevicePanel() {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const online = useIsOnline();
  const { status, loaded, userId, tenantIds, missing } = useDeviceKey();
  const [sheet, setSheet] = useState<'REGISTER' | 'CHANGE_PIN' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!userId || tenantIds.length === 0 || !loaded) return null;
  const mine = status && status.userId === userId ? status : null;
  const some = !!mine && Object.keys(mine.tenants).length > 0;
  const partial = some && missing.length > 0;

  const remove = async () => {
    setBusy(true);
    try {
      await removeDevice();
      await clearLocalSignatures(userId).catch(() => undefined);
      setConfirmRemove(false);
      setMessage(t(online ? 'DEVICE_KEY.PANEL.REMOVED' : 'DEVICE_KEY.PANEL.REMOVED_OFFLINE'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.panel} testID="device-panel">
      <Text style={styles.panelTitle} accessibilityRole="header">{t('DEVICE_KEY.PANEL.TITLE')}</Text>
      {some && mine ? (
        <>
          <Text style={styles.panelState} testID="device-state">{t('DEVICE_KEY.PANEL.REGISTERED', { date: stamp(Date.parse(mine.createdAtUtc)) })}</Text>
          <Text style={styles.panelLine}>{t(mine.protection === 'BIOMETRIC' ? 'DEVICE_KEY.PANEL.PROTECTED_BIOMETRIC' : 'DEVICE_KEY.PANEL.PROTECTED_PIN')}</Text>
          <Help>{t(partial ? 'DEVICE_KEY.PANEL.PARTIAL' : 'DEVICE_KEY.PANEL.HELP_ON')}</Help>
        </>
      ) : (
        <>
          <Text style={styles.panelState} testID="device-state">{t('DEVICE_KEY.PANEL.NOT_REGISTERED')}</Text>
          <Help>{t('DEVICE_KEY.PANEL.HELP_OFF')}</Help>
        </>
      )}
      {message ? <Text style={styles.ok} accessibilityRole="alert">{message}</Text> : null}
      {!online && (!some || partial) ? <Help>{t('DEVICE_KEY.PANEL.NEEDS_SIGNAL')}</Help> : null}
      {confirmRemove ? (
        <View style={styles.inline} testID="device-remove-confirm">
          <Text style={styles.panelLine}>{t('DEVICE_KEY.PANEL.REMOVE_CONFIRM')}</Text>
          <Button kind="danger" label={t('DEVICE_KEY.PANEL.REMOVE_YES')} onPress={() => void remove()} busy={busy} testID="device-remove-yes" />
          <Button kind="outline" label={t('COMMON.CANCEL')} onPress={() => setConfirmRemove(false)} disabled={busy} />
        </View>
      ) : (
        <View style={styles.inline}>
          {!some || partial ? <Button label={t(partial ? 'DEVICE_KEY.PANEL.REGISTER_MISSING' : 'DEVICE_KEY.PANEL.REGISTER')} onPress={() => { setMessage(null); setSheet('REGISTER'); }} disabled={!online} testID="device-register-open" /> : null}
          {some && mine?.protection === 'PIN' ? <Button kind="outline" label={t('DEVICE_KEY.PANEL.CHANGE_PIN')} onPress={() => { setMessage(null); setSheet('CHANGE_PIN'); }} disabled={!online} testID="device-change-pin" /> : null}
          {some ? <Button kind="outline" label={t('DEVICE_KEY.PANEL.REMOVE')} onPress={() => { setMessage(null); setConfirmRemove(true); }} testID="device-remove" /> : null}
        </View>
      )}
      <RegisterDeviceSheet visible={sheet !== null} kind={sheet ?? 'REGISTER'} onClose={() => setSheet(null)} />
    </View>
  );
}

// ---------------------------------------------------------------- la oferta después de entrar

const OFFER_DELAY_MS = 3000;

export function DeviceRegisterOffer() {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const online = useIsOnline();
  const { loaded, userId, missing } = useDeviceKey();
  const [offer, setOffer] = useState(false);
  const [register, setRegister] = useState(false);
  const asked = useRef(false);
  const missingCount = missing.length;
  const registering = useRegisterOpen((s) => s.open > 0);
  useEffect(() => {
    // con la hoja de registro ya abierta (desde Perfil, «Pendientes»…) no se ofrece encima
    if (!loaded || asked.current || !userId || missingCount === 0 || !online || registering) return;
    let alive = true;
    // unos segundos después de entrar: que no se cruce con la oferta de «Abrir con huella» ni con la pantalla que apenas se está dibujando
    const timer = setTimeout(() => {
      void prefsStorage.get(DEVICE_OFFER_KEY).then((raw) => {
        if (!alive || asked.current || useRegisterOpen.getState().open > 0) return;
        if (!shouldOfferDevice({ online, userId, missing: missingCount, askedRaw: raw, now: Date.now() })) return;
        asked.current = true;
        setOffer(true);
      });
    }, OFFER_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [loaded, userId, missingCount, online, registering]);
  const remember = () => {
    if (userId) void prefsStorage.set(DEVICE_OFFER_KEY, offerAskedValue(userId, Date.now()));
  };
  return (
    <>
      <Modal visible={offer} transparent animationType="fade" onRequestClose={() => { remember(); setOffer(false); }}>
        <View style={styles.backdrop}>
          <View style={styles.card} testID="device-offer">
            <View style={styles.cardBody}>
              <Text style={styles.title} accessibilityRole="header">{t('DEVICE_KEY.OFFER.TITLE')}</Text>
              <Help>{t('DEVICE_KEY.OFFER.BODY')}</Help>
              <View style={styles.actions}>
                <Button kind="outline" flex={1} label={t('DEVICE_KEY.OFFER.LATER')} onPress={() => { remember(); setOffer(false); }} testID="device-offer-later" />
                <Button flex={1.4} label={t('DEVICE_KEY.OFFER.REGISTER')} onPress={() => { remember(); setOffer(false); setRegister(true); }} testID="device-offer-register" />
              </View>
            </View>
          </View>
        </View>
      </Modal>
      <RegisterDeviceSheet visible={register} onClose={() => setRegister(false)} />
    </>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 16 },
  card: { backgroundColor: colors.background, borderRadius: 16, maxWidth: 520, width: '100%', alignSelf: 'center' },
  tall: { maxHeight: '92%' },
  cardBody: { padding: 18, gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: colors.text },
  note: { fontSize: 14, fontWeight: '600', color: colors.text, borderLeftWidth: 3, borderLeftColor: colors.primary, paddingLeft: 10, paddingVertical: 4 },
  field: { gap: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  input: { borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text },
  inputError: { borderColor: colors.danger },
  actions: { flexDirection: 'row', gap: 10 },
  ok: { fontSize: 14, fontWeight: '700', color: colors.text },
  panel: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, padding: 14, gap: 8, backgroundColor: colors.backgroundSecondary },
  panelTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  panelState: { fontSize: 15, fontWeight: '700', color: colors.text },
  panelLine: { fontSize: 14, color: colors.text },
  inline: { gap: 10 },
});
