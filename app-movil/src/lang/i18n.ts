import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as SecureStore from 'expo-secure-store';
import en from './en.json';
import es from './es.json';
import { api, getAccessToken } from '@config/axios';
import { createLanguageSync, type AppLanguage } from './languageSync';

const LANG_KEY = 'app_language';
export type { AppLanguage };

void i18next.use(initReactI18next).init({
  resources: { en, es },
  lng: 'es',
  fallbackLng: 'es',
  interpolation: { escapeValue: false },
});

const sync = createLanguageSync({
  readLocal: () => SecureStore.getItemAsync(LANG_KEY),
  writeLocal: (lng) => SecureStore.setItemAsync(LANG_KEY, lng),
  apply: async (lng) => {
    if (lng !== i18next.language) await i18next.changeLanguage(lng);
  },
  hasSession: () => getAccessToken() != null,
  putServer: async (lng) => {
    await api.put('/api/v1/me/language', { lang: lng }, { silentForbidden: true });
  },
});

// Restaura el idioma elegido en este aparato (async; mientras tanto queda en 'es').
sync.restore().catch(() => {});

/** El selector de idioma: guarda en el aparato y avisa al servidor (si hay sesión). */
export function setLanguage(lng: AppLanguage): Promise<void> {
  return sync.choose(lng);
}

/** Con la sesión abierta: aplica el idioma guardado en el servidor solo si el aparato no tiene elección. */
export function applyServerLanguage(serverLang: string | null | undefined): Promise<void> {
  return sync.onServerLanguage(serverLang).catch(() => {});
}

export default i18next;
