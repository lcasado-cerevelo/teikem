// Lote 267 — tablas de VENTAS SIN CONEXIÓN en la base del teléfono (colavora.db) y su migración por PRAGMA table_info (como scan_order, Lote 216).
// Puro (sin expo-sqlite): db.ts ejecuta lo que dice `migrationStatements` y scripts/test-offline-sales.mjs lo prueba con node.
//  - Catálogo por GENERACIÓN (sales_client, sales_product, sales_price, sales_stock): se baja a una generación nueva y solo al confirmarla reemplaza a la anterior.
//    La generación vigente y lo que se sabe de la descarga (meta, hora, conteos) van en kv: `sales.gen.{tenant}` y `sales.info.{tenant}`.
//  - Pedidos locales (sales_order_local): clave UUID, compañía, usuario, revisión, estado, el borrador (payload JSON), los motivos del servidor y lo que el servidor
//    devolvió (orden, número, hora). Sobreviven a un cierre de sesión automático; solo se borran si el vendedor lo confirma en Perfil.
// Una columna nueva en una versión futura se agrega a `columns` (con DEFAULT si es NOT NULL): un teléfono que ya tenía la tabla la recibe con ALTER TABLE.

import type { LocalOrder, LocalProblem } from '../utils/offlineSalesRules';

export interface ColumnDef {
  name: string;
  /** Tipo y restricciones tal como van en CREATE TABLE / ALTER TABLE ADD COLUMN. */
  type: string;
}

export interface TableDef {
  name: string;
  columns: ColumnDef[];
  /** Llave primaria (columnas que nunca se agregan con ALTER). */
  primaryKey: string[];
}

export const SALES_TABLES: TableDef[] = [
  {
    name: 'sales_client',
    primaryKey: ['tenant', 'gen', 'public_id'],
    columns: [
      { name: 'tenant', type: 'INTEGER NOT NULL' },
      { name: 'gen', type: 'INTEGER NOT NULL' },
      { name: 'public_id', type: 'TEXT NOT NULL' },
      { name: 'search', type: "TEXT NOT NULL DEFAULT ''" },
      { name: 'name', type: "TEXT NOT NULL DEFAULT ''" },
      { name: 'data', type: "TEXT NOT NULL DEFAULT '{}'" },
    ],
  },
  {
    name: 'sales_product',
    primaryKey: ['tenant', 'gen', 'public_id'],
    columns: [
      { name: 'tenant', type: 'INTEGER NOT NULL' },
      { name: 'gen', type: 'INTEGER NOT NULL' },
      { name: 'public_id', type: 'TEXT NOT NULL' },
      { name: 'data', type: "TEXT NOT NULL DEFAULT '{}'" },
    ],
  },
  {
    name: 'sales_price',
    primaryKey: ['tenant', 'gen', 'client_id', 'product_id'],
    columns: [
      { name: 'tenant', type: 'INTEGER NOT NULL' },
      { name: 'gen', type: 'INTEGER NOT NULL' },
      { name: 'client_id', type: 'TEXT NOT NULL' },
      { name: 'product_id', type: 'TEXT NOT NULL' },
      { name: 'data', type: "TEXT NOT NULL DEFAULT '{}'" },
    ],
  },
  {
    name: 'sales_stock',
    primaryKey: ['tenant', 'gen'],
    columns: [
      { name: 'tenant', type: 'INTEGER NOT NULL' },
      { name: 'gen', type: 'INTEGER NOT NULL' },
      { name: 'data', type: "TEXT NOT NULL DEFAULT '{}'" },
    ],
  },
  {
    name: 'sales_order_local',
    primaryKey: ['key'],
    columns: [
      { name: 'key', type: 'TEXT NOT NULL' },
      { name: 'tenant', type: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'user_id', type: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'revision', type: 'INTEGER NOT NULL DEFAULT 1' },
      { name: 'state', type: "TEXT NOT NULL DEFAULT 'LOCAL_DRAFT'" },
      { name: 'payload', type: "TEXT NOT NULL DEFAULT '{}'" },
      { name: 'problems_json', type: "TEXT NOT NULL DEFAULT '[]'" },
      { name: 'server_public_id', type: 'TEXT' },
      { name: 'number', type: 'TEXT' },
      { name: 'server_updated_at', type: 'TEXT' },
      { name: 'captured_at', type: 'TEXT' },
      { name: 'created_at', type: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'updated_at', type: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'catalog_generated_at', type: 'TEXT' },
      { name: 'local_confirmation', type: "TEXT NOT NULL DEFAULT 'NONE'" },
      { name: 'client_public_id', type: 'TEXT' },
      { name: 'client_name', type: "TEXT NOT NULL DEFAULT ''" },
      { name: 'estimated_total', type: 'REAL NOT NULL DEFAULT 0' },
      { name: 'last_sent_revision', type: 'INTEGER' },
      // Lote 268: lo que recuerda la sincronización (reintentos, estado anterior a «Enviando», descarte pendiente…); un teléfono del 267 la recibe con ALTER
      { name: 'sync_json', type: "TEXT NOT NULL DEFAULT '{}'" },
    ],
  },
];

export const SALES_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_sales_client_gen ON sales_client(tenant, gen, name)',
  'CREATE INDEX IF NOT EXISTS idx_sales_order_owner ON sales_order_local(tenant, user_id, state)',
];

export function createTableSql(t: TableDef): string {
  const cols = t.columns.map((c) => `${c.name} ${c.type}`);
  return `CREATE TABLE IF NOT EXISTS ${t.name} (${cols.join(', ')}, PRIMARY KEY (${t.primaryKey.join(', ')}))`;
}

/**
 * Lo que hay que ejecutar para dejar la base al día. `existing` = las columnas de cada tabla según PRAGMA table_info (undefined o vacío = la tabla no existe):
 * tablas que faltan → CREATE TABLE; columnas que faltan → ALTER TABLE ADD COLUMN (nunca las de la llave); después los índices (IF NOT EXISTS).
 */
export function migrationStatements(existing: Readonly<Record<string, readonly string[] | undefined>>): string[] {
  const out: string[] = [];
  for (const t of SALES_TABLES) {
    const have = existing[t.name];
    if (!have || have.length === 0) {
      out.push(createTableSql(t));
      continue;
    }
    const set = new Set(have.map((c) => c.toLowerCase()));
    for (const c of t.columns) {
      if (set.has(c.name.toLowerCase()) || t.primaryKey.includes(c.name)) continue;
      out.push(`ALTER TABLE ${t.name} ADD COLUMN ${c.name} ${c.type}`);
    }
  }
  return [...out, ...SALES_INDEXES];
}

// ---------------------------------------------------------------- pedido local ⇄ fila

export interface LocalOrderRow {
  key: string;
  tenant: number;
  user_id: number;
  revision: number;
  state: string;
  payload: string;
  problems_json: string;
  server_public_id: string | null;
  number: string | null;
  server_updated_at: string | null;
  captured_at: string | null;
  created_at: number;
  updated_at: number;
  catalog_generated_at: string | null;
  local_confirmation: string;
  client_public_id: string | null;
  client_name: string;
  estimated_total: number;
  last_sent_revision: number | null;
  /** Lote 268 (una fila de un teléfono con el Lote 267 no la trae hasta la migración). */
  sync_json: string | null;
}

export const LOCAL_ORDER_COLUMNS: (keyof LocalOrderRow)[] = [
  'key', 'tenant', 'user_id', 'revision', 'state', 'payload', 'problems_json', 'server_public_id', 'number', 'server_updated_at', 'captured_at', 'created_at',
  'updated_at', 'catalog_generated_at', 'local_confirmation', 'client_public_id', 'client_name', 'estimated_total', 'last_sent_revision', 'sync_json',
];

export function localOrderToRow(o: LocalOrder): LocalOrderRow {
  return {
    key: o.key, tenant: o.tenantId, user_id: o.userId, revision: o.revision, state: o.state, payload: JSON.stringify(o.draft), problems_json: JSON.stringify(o.problems ?? []),
    server_public_id: o.serverPublicId, number: o.number, server_updated_at: o.serverUpdatedAtUtc, captured_at: o.capturedAt, created_at: o.createdAt, updated_at: o.updatedAt,
    catalog_generated_at: o.catalogGeneratedAtUtc, local_confirmation: o.localConfirmation, client_public_id: o.clientPublicId, client_name: o.clientName,
    estimated_total: o.estimatedTotal, last_sent_revision: o.lastSentRevision, sync_json: JSON.stringify(o.sync ?? {}),
  };
}

const parse = <T,>(text: string | null | undefined, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** Una fila → el pedido. Una fila dañada (payload ilegible o sin el asistente) devuelve null: se ignora sin romper la lista. */
export function rowToLocalOrder(r: LocalOrderRow): LocalOrder | null {
  const draft = parse<LocalOrder['draft'] | null>(r.payload, null);
  if (!draft || typeof draft !== 'object' || !draft.wizard) return null;
  const states = ['LOCAL_DRAFT', 'PENDING', 'SENDING', 'SENT', 'AWAITING_AUTH', 'NEEDS_CONFIRM', 'NEEDS_ATTENTION', 'DISCARDED'];
  return {
    key: r.key, tenantId: Number(r.tenant), userId: Number(r.user_id), revision: Math.max(1, Number(r.revision) || 1),
    state: (states.includes(r.state) ? r.state : 'LOCAL_DRAFT') as LocalOrder['state'], draft, problems: parse<LocalProblem[]>(r.problems_json, []),
    serverPublicId: r.server_public_id ?? null, number: r.number ?? null, serverUpdatedAtUtc: r.server_updated_at ?? null, capturedAt: r.captured_at ?? null,
    createdAt: Number(r.created_at) || 0, updatedAt: Number(r.updated_at) || 0, catalogGeneratedAtUtc: r.catalog_generated_at ?? null,
    localConfirmation: r.local_confirmation === 'BIOMETRIC' ? 'BIOMETRIC' : 'NONE', clientPublicId: r.client_public_id ?? null, clientName: r.client_name ?? '',
    estimatedTotal: Number(r.estimated_total) || 0, lastSentRevision: r.last_sent_revision == null ? null : Number(r.last_sent_revision),
    ...syncOf(r.sync_json),
  };
}

/** Lote 268: lo que recuerda la sincronización; vacío o ilegible = nada (los pedidos del Lote 267 no lo traen). */
function syncOf(text: string | null | undefined): { sync?: LocalOrder['sync'] } {
  const v = parse<unknown>(text, null);
  return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 ? { sync: v as LocalOrder['sync'] } : {};
}
