// Lote 265 — despacho por orden en la pistola: el modo, «Hoy» / «Más tarde» contra la fecha local del aparato, la búsqueda mientras se escribe y el escaneo de la orden o del DSP.
import type { LocalSalesOrder } from './localSales'
import { boardSections, dispatchSection, filterBoard, fold, localToday, matchScanned, orderModeActive, parseSalesDispatchMode } from './orderBoard'

const order = (id: number, over: Partial<LocalSalesOrder> = {}): LocalSalesOrder => ({
  id,
  publicId: `so-${id}`,
  number: `OV-0000${id}`,
  warehousePublicId: 'wh-1',
  clientName: 'Cliente',
  consigneeName: null,
  statusCode: 'REQUESTED',
  requiredDate: null,
  reserved: 1,
  ...over,
})

describe('modo de despacho', () => {
  it('ORDER solo si llega ORDER; lo demás (o nada) es BATCH', () => {
    expect(parseSalesDispatchMode('ORDER')).toBe('ORDER')
    expect(parseSalesDispatchMode(' order ')).toBe('ORDER')
    expect(parseSalesDispatchMode('BATCH')).toBe('BATCH')
    expect(parseSalesDispatchMode(null)).toBe('BATCH')
    expect(parseSalesDispatchMode('otro')).toBe('BATCH')
  })

  it('con la exigencia de avisos de salida no se trabaja por orden', () => {
    expect(orderModeActive('ORDER', 'FREE')).toBe(true)
    expect(orderModeActive('ORDER', 'SALES_ORDER')).toBe(true)
    expect(orderModeActive('ORDER', 'ANY_DOCUMENT')).toBe(true)
    expect(orderModeActive('ORDER', 'EXIT_NOTICE')).toBe(false)
    expect(orderModeActive('BATCH', 'SALES_ORDER')).toBe(false)
  })
})

describe('Hoy / Más tarde', () => {
  it('la fecha local del aparato, con ceros', () => {
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localToday(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31')
  })

  it('hoy si el día llegó, pasó o no hay; más tarde si es después', () => {
    expect(dispatchSection(null, '2026-12-09')).toBe('today')
    expect(dispatchSection('2026-12-09', '2026-12-09')).toBe('today')
    expect(dispatchSection('2026-12-01', '2026-12-09')).toBe('today')   // lo no despachado de ayer pasa solo a «Hoy»
    expect(dispatchSection('2026-12-10', '2026-12-09')).toBe('later')
    expect(dispatchSection('2026-12-10T00:00:00', '2026-12-09')).toBe('later')
  })

  it('reparte conservando el orden del tablero y aparta (solo cuenta) las que esperan aprobación del cliente', () => {
    const list = [
      order(1, { isUrgent: true, dispatchDate: '2026-12-10' }),
      order(2, { dispatchDate: '2026-12-09' }),
      order(3, { awaitingClientApproval: true }),
      order(4, { dispatchDate: null }),
      order(5, { dispatchDate: '2026-12-11' }),
    ]
    const s = boardSections(list, '2026-12-09')
    expect(s.today.map((o) => o.id)).toEqual([2, 4])
    expect(s.later.map((o) => o.id)).toEqual([1, 5])
    expect(s.awaiting).toBe(1)
    // al día siguiente, lo de «Más tarde» de ayer ya sale hoy
    expect(boardSections(list, '2026-12-10').today.map((o) => o.id)).toEqual([1, 2, 4])
  })
})

describe('buscar la orden', () => {
  const list = [
    order(12, { number: 'OV-00012', clientName: 'Farmacia Peña', dispatchDocNumber: 'DSP-00003' }),
    order(13, { number: 'OV-00013', clientName: 'Colmado Uno', consigneeName: 'Sucursal Norte' }),
    order(112, { number: 'OV-00112', clientName: 'Otro' }),
  ]

  it('sin mayúsculas ni tildes', () => {
    expect(fold('  PEÑA ')).toBe('pena')
  })

  it('filtra mientras se escribe por número, documento, cliente o consignatario', () => {
    expect(filterBoard(list, '').map((o) => o.id)).toEqual([12, 13, 112])
    expect(filterBoard(list, '0001').map((o) => o.id)).toEqual([12, 13])
    expect(filterBoard(list, '001').map((o) => o.id)).toEqual([12, 13, 112])
    expect(filterBoard(list, '13').map((o) => o.id)).toEqual([13])
    expect(filterBoard(list, 'pena').map((o) => o.id)).toEqual([12])
    expect(filterBoard(list, 'dsp-00003').map((o) => o.id)).toEqual([12])
    expect(filterBoard(list, 'norte').map((o) => o.id)).toEqual([13])
    expect(filterBoard(list, 'zzz')).toEqual([])
  })

  it('el código escaneado: número exacto, documento DSP o un final único', () => {
    expect(matchScanned(list, 'ov-00013')?.id).toBe(13)
    expect(matchScanned(list, 'DSP-00003')?.id).toBe(12)
    expect(matchScanned(list, '00112')?.id).toBe(112)
    expect(matchScanned(list, '12')).toBeNull()   // OV-00012 y OV-00112: dos finales, no se adivina
    expect(matchScanned(list, 'OV-99999')).toBeNull()
    expect(matchScanned(list, '  ')).toBeNull()
  })
})
