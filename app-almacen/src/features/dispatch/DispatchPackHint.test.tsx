// Empaques del producto (2026-12-30): el despacho muestra el equivalente en el empaque de DESPACHO (no el de recibo ni el de almacenaje).
import { render } from '@testing-library/react-native'
import { __resetAllForTests } from 'expo-sqlite'

import { __resetDbForTests, getDb } from '../../kernel/db/database'
import { DispatchPackHint } from './DispatchPackHint'

beforeEach(() => {
  __resetAllForTests()
  __resetDbForTests()
  getDb().runSync(
    `INSERT INTO product (id, public_id, sku, name, is_active, pack_uom_name, pack_qty, storage_pack_uom_name, storage_pack_qty, dispatch_pack_uom_name, dispatch_pack_qty)
     VALUES (1, 'p1', 'SKU-1', 'Refresco', 1, 'Paleta', 480, 'Caja', 12, 'Paquete', 6),
            (2, 'p2', 'SKU-2', 'Por unidad al despachar', 1, 'Caja', 12, 'Caja', 12, NULL, NULL)`,
  )
})

describe('DispatchPackHint', () => {
  it('con la cantidad escrita dice cuántos paquetes y cuántas sueltas son', async () => {
    const { getByTestId } = await render(<DispatchPackHint productPublicId="p1" sku="SKU-1" qtyText="15" />)
    expect(getByTestId('dispatch-pack-hint').props.children).toBe('= 2 Paquete + 3 sueltas')
  })

  it('si no alcanza un paquete (o no hay cantidad) recuerda el empaque de despacho', async () => {
    const { getByTestId } = await render(<DispatchPackHint productPublicId="p1" sku="SKU-1" qtyText="" />)
    expect(getByTestId('dispatch-pack-hint').props.children).toBe('Empaque: Paquete de 6')
  })

  it('un producto sin empaque de despacho va por unidad: no muestra nada, aunque tenga empaque de recibo', async () => {
    const { queryByTestId } = await render(<DispatchPackHint productPublicId="p2" sku="SKU-2" qtyText="24" />)
    expect(queryByTestId('dispatch-pack-hint')).toBeNull()
  })
})
