// Acceso tipado a las variables públicas que Expo incrusta al compilar (todas con el prefijo EXPO_PUBLIC_).
//
// Obligatoria en .env:
//   EXPO_PUBLIC_BASE_URL  -> la dirección del API de Teikem, p. ej. https://api.miempresa.com/api/
//
// Los mapas usan OpenStreetMap (Nominatim + Leaflet): no hace falta llave.

function required(name: string, value: string | undefined): string {
  if (!value || value.trim() === '') {
    throw new Error(`Falta la variable ${name}. Agréguela a su .env (con el prefijo EXPO_PUBLIC_).`);
  }
  return value.trim();
}

// El servidor solo atiende /api/v1/*. La variable puede traer https://host, https://host/api o https://host/api/v1 (con o sin barra final): de cualquiera de las tres se
// saca la dirección del servidor (hostUrl) y la base de las llamadas del API (baseUrl, siempre terminada en /api/v1/). Sin esto, con /api/ las llamadas relativas
// (clients, sales-orders, sync/sales…) iban a /api/… (404) y solo el inicio de sesión (que usa la ruta completa) funcionaba.
const rawBase = required('EXPO_PUBLIC_BASE_URL', process.env.EXPO_PUBLIC_BASE_URL);
const hostUrl = rawBase.replace(/\/+$/, '').replace(/\/api(\/v1)?$/i, '');

export const env = {
  /** Base de las llamadas del API: https://host/api/v1/ */
  baseUrl: `${hostUrl}/api/v1/`,
  /** Dirección del servidor sin /api (para las rutas completas como /api/v1/driver-app/auth/login). */
  hostUrl,
};
