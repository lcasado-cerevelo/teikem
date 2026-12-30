import { __resetAllForTests } from 'expo-sqlite'

import { __resetDbForTests, getDb } from '../db/database'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { findProductByCode, findProductPack, PACK_COLUMNS, type PackUse } from './productLookup'

beforeEach(() => {
  __resetAllForTests()
  __resetDbForTests()
  const db = getDb()
  db.runSync(
    "INSERT INTO product (id, public_id, sku, name, barcode, tracking_type_code, owner_client_public_id, owner_name, is_active) VALUES (1, 'p1', 'SKU-1', 'Uno', '7501234', 'NONE', 'client-1', 'Cliente 1', 1)",
  )
  db.runSync(
    "INSERT INTO product (id, public_id, sku, name, tracking_type_code, owner_client_public_id, owner_name, is_active) VALUES (2, 'p2', 'SKU-2', 'Propio', 'NONE', NULL, NULL, 1)",
  )
})

describe('findProductByCode', () => {
  it('trae el dueño 3PL cuando el producto lo tiene', () => {
    expect(findProductByCode('SKU-1')).toMatchObject({ ownerClientPublicId: 'client-1', ownerName: 'Cliente 1' })
  })

  it('inventario propio: sin dueño', () => {
    expect(findProductByCode('SKU-2')).toMatchObject({ ownerClientPublicId: null, ownerName: null })
  })
})

describe('findProductPack: los tres empaques del producto', () => {
  beforeEach(() => {
    getDb().runSync(
      `INSERT INTO product (id, public_id, sku, name, is_active, pack_uom_name, pack_qty, storage_pack_uom_name, storage_pack_qty, dispatch_pack_uom_name, dispatch_pack_qty)
       VALUES (3, 'p3', 'SKU-3', 'Tres empaques', 1, 'Paleta', 480, 'Caja', 12, 'Paquete', 6),
              (4, 'p4', 'SKU-4', 'Solo recibo', 1, 'Caja', 24, NULL, NULL, NULL, NULL)`,
    )
  })

  it('cada uso lee el suyo: recibo, almacenaje y despacho', () => {
    expect(findProductPack({ sku: 'SKU-3' }, 'receiving')).toEqual({ name: 'Paleta', qty: 480 })
    expect(findProductPack({ sku: 'SKU-3' }, 'storage')).toEqual({ name: 'Caja', qty: 12 })
    expect(findProductPack({ publicId: 'p3' }, 'dispatch')).toEqual({ name: 'Paquete', qty: 6 })
  })

  it('un empaque vacío es «por unidad» y no hereda el de recibo', () => {
    expect(findProductPack({ sku: 'SKU-4' }, 'receiving')).toEqual({ name: 'Caja', qty: 24 })
    expect(findProductPack({ sku: 'SKU-4' }, 'storage')).toBeNull()
    expect(findProductPack({ sku: 'SKU-4' }, 'dispatch')).toBeNull()
    expect(findProductPack({ sku: 'NO-EXISTE' }, 'storage')).toBeNull()
  })

  it('las columnas de cada empaque existen en la tabla local', () => {
    const cols = getDb().getAllSync<{ name: string }>('PRAGMA table_info(product)').map((c) => c.name)
    for (const use of Object.keys(PACK_COLUMNS) as PackUse[]) {
      expect(cols).toEqual(expect.arrayContaining([PACK_COLUMNS[use].name, PACK_COLUMNS[use].qty]))
    }
  })
})

// Tabla 3.3 del diseño (docs/empaques-y-venta-por-paquete-diseno.md): qué empaque usa cada pantalla. Se lee el código fuente para que nadie cambie una
// pantalla de empaque (o agregue una lectura sin decir cuál) sin que esta prueba lo note.
describe('cada pantalla usa su empaque (caso E23)', () => {
  const src = join(__dirname, '..', '..')
  const usesIn = (file: string): string[] => {
    const text = readFileSync(join(src, file), 'utf8')
    return [...text.matchAll(/findProductPack\([^\n]*?,\s*'(\w+)'\)/g)].map((m) => m[1])
  }
  const callsIn = (file: string): number => (readFileSync(join(src, file), 'utf8').match(/findProductPack\(/g) ?? []).length

  it.each([
    ['app/receive.tsx', 'receiving', 1],
    ['app/count.tsx', 'storage', 2],
    ['features/count/ProductCountView.tsx', 'storage', 1],
    ['features/count/OpenCountView.tsx', 'storage', 1],
    ['app/transfer.tsx', 'storage', 1],
    ['app/adjust.tsx', 'storage', 1],
    ['features/dispatch/DispatchPackHint.tsx', 'dispatch', 1],
  ])('%s → %s', (file, use, count) => {
    expect(usesIn(file)).toEqual(Array(count).fill(use))
    expect(callsIn(file)).toBe(count)
  })

  it.each(['app/dispatch.tsx', 'app/sales-dispatch.tsx', 'app/exit-dispatch.tsx'])('%s muestra el equivalente en el empaque de despacho', (file) => {
    expect(readFileSync(join(src, file), 'utf8')).toContain('<DispatchPackHint ')
    expect(callsIn(file)).toBe(0)
  })
})
