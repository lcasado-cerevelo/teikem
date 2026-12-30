// Productos e inventario (Fase 8, maqueta `inventario()`; Lote 12): `/warehouse/products`, un solo ítem de menú que reúne el
// catálogo y sus existencias por producto. Pestañas Productos (sin parámetro) y Categorías (`?tab=categories`).
// - Cabecera: "Reporte de inventario" y "Reporte de ajustes" (PDF generado en el cliente con los filtros de la tabla:
//   InventoryReportButtons / inventoryReports.ts), "Códigos de barras" (Lote F14: un código por SKU de lo filtrado,
//   BarcodeReportButtons / barcodeReports.ts) y "Nuevo producto" (inventory.manage).
// - Río de KPIs de todo el catálogo (`useProductInventoryKpis`, todos con take=1): SKUs activos, Unidades totales, Bajo mínimo
//   y Con número de serie. Cada KPI es un botón que filtra la tabla (`?kpi=active|available|low|serial`; otro clic lo quita):
//   activos; activos con existencia en mano > 0 (`onlyOnHand`; la cifra suma solo la existencia de los productos
//   activos, `activeProductsOnly`); bajo mínimo; rastreo SERIAL o con series. Bajo mínimo va en naranja solo si es > 0;
//   Con número de serie, si hay productos SERIAL con series incompletas (`serialMissing`), con "N sin series completas".
// - Filtros encima del panel, todos al API: Almacén (varios: acotan las cantidades de cada fila a esos almacenes, no quitan
//   productos), SKU o nombre (`ProductMultiFilter` → productPublicIds; busca por SKU o por nombre), Categoría, Marca (GET /products/brands) y Dueño
//   (varios: «Propio» y los clientes dueños de algún producto, GET /inventory/owners; vacío = todos).
//   Sin buscador dentro de la tabla. Lógica pura de los filtros en productFilters.ts.
// - Tabla paginada en el servidor: SKU, Producto, Categoría, Marca (con el modelo debajo), Dueño, Disponible, Reservado,
//   Total, Rastreo, Estado. Exportar = todo lo filtrado. Clic en una fila = "Editar producto" (ProductEditorModal).
// Lectura: inventory.view + WMS_LOTSERIAL (aplicado por la ruta).
import { packLabel, splitByPack } from './quantityCalc'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Can, useCan } from '../../kernel/access'
import { useLookups } from '../../kernel/catalogs'
import { useLang, useT } from '../../kernel/i18n'
import { ValuationPanel } from './ValuationPanel'
import { Chip, DataTable, Filters, IconBox, IconLayers, IconTag, Panel, SearchSelect, Tabs, useRegisterFilter, type DataColumn } from '../../kernel/ui'
import { IconAlert } from '../../kernel/ui/icons'
import {
  exportProducts,
  useProductBrands,
  useProductCategories,
  useProductInventoryKpis,
  useProducts,
  useWarehouses,
  warehouseLabel,
  type ProductListItemDto,
} from './api'
import { sortRows, type SortState } from '../../kernel/ui/DataTable'
import { ProductBarcodeReportButton } from './BarcodeReportButtons'
import { ToggleFilter } from './filterControls'
import { AdjustmentsReportButton, InventoryReportButton } from './InventoryReportButtons'
import { listParam } from './kardexView'
import { formatNumber } from './lineRules'
import { BinSearchSelect, OwnerFilter, ProductSearchSelect, type ProductFilterItem } from './pickers'
import type { BinFilterItem } from './kardexView'
import { DamagePanel } from './DamageListScreen'
import { ProductCategoriesPanel } from './ProductCategoriesPanel'
import { ProductEditorByIdModal, ProductEditorModal } from './ProductEditorModal'
import { EntityImportModal } from '../imports/EntityImportModal'
import { ProductRowPhoto } from './ProductRowPhoto'
import { useProductPhotosEnabled } from './StoredImage'
import { ProductLabelsButton } from './ProductLabelsPanel'
import { parseKpiParam, productListQuery, toggleKpi, type ProductFilterState, type ProductKpi } from './productFilters'
import '../analytics/pulse.css'
import './warehouse.css'

type ListTab = 'products' | 'categories' | 'damage' | 'valuation'

const PAGE_SIZE = 25
const NO_ROWS: ProductListItemDto[] = []

/** Estado de la fila como la maqueta: inactivo manda; si no, bajo mínimo u OK. */
function productState(p: ProductListItemDto): 'inactive' | 'low' | 'ok' {
  if (p.isActive === false) return 'inactive'
  return p.isBelowMin ? 'low' : 'ok'
}

const STATE_TONE = { inactive: 'cap', low: 'fail', ok: 'deliv' } as const

/** Nodo del río de KPIs (`.node` de la maqueta) como botón que filtra la tabla; `money` = tono naranja de alerta. */
function KpiNode({
  tone,
  icon,
  label,
  value,
  sub,
  subAlert,
  active,
  hint,
  onToggle,
}: {
  tone: 'flow' | 'money'
  icon: ReactNode
  label: string
  value: string
  sub?: string
  subAlert?: boolean
  active: boolean
  hint: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      className={`node ${tone} inv-kpi${active ? ' on' : ''}`}
      aria-pressed={active}
      aria-label={[`${label}: ${value}`, sub].filter(Boolean).join('. ')}
      title={hint}
      onClick={onToggle}
    >
      <span className="ph">
        {icon}
        <span>{label}</span>
      </span>
      <span className="big">{value}</span>
      {sub && <span className={subAlert ? 'sub inv-alert' : 'sub'}>{sub}</span>}
    </button>
  )
}

/** Río con los cuatro KPIs de la maqueta, de todo el catálogo (no siguen los filtros de la tabla); cada uno filtra la tabla. */
function InventoryKpis({ kpi, onToggle }: { kpi: ProductKpi | null; onToggle: (k: ProductKpi) => void }) {
  const t = useT()
  const lang = useLang()
  const { activeSkus, totalUnits, belowMin, unavailable, serial, serialMissing } = useProductInventoryKpis()
  // separador de miles del idioma de la interfaz (367.329 en español), igual que la tabla y los reportes
  const show = (n: number | null | undefined, loading: boolean, failed: boolean) => {
    if (n != null) return formatNumber(n, lang)
    return loading ? '…' : failed ? '—' : formatNumber(0, lang)
  }
  const belowMinCount = belowMin.data?.total ?? 0
  const missing = serialMissing.data?.total ?? 0
  const hint = (key: string) => t('warehouse.products.kpis.filterHint', { view: t(`warehouse.products.kpis.view.${key}`) })
  // el KPI elegido filtra la tabla: va en la línea de filtros de las exportaciones ("Vista Activos con existencia")
  const riverRef = useRef<HTMLDivElement>(null)
  useRegisterFilter(t('warehouse.products.reports.filters.view'), kpi ? t(`warehouse.products.kpis.view.${kpi}`) : null, riverRef)
  return (
    <div className="pulse">
      <div className="river inv-river" role="group" aria-label={t('warehouse.products.kpis.aria')} ref={riverRef}>
        <KpiNode
          tone="flow"
          icon={<IconLayers />}
          label={t('warehouse.products.kpis.activeSkus')}
          value={show(activeSkus.data?.total, activeSkus.isLoading, activeSkus.isError)}
          active={kpi === 'active'}
          hint={hint('active')}
          onToggle={() => onToggle('active')}
        />
        <div className="pipe" aria-hidden="true" />
        <KpiNode
          tone="flow"
          icon={<IconBox />}
          label={t('warehouse.products.kpis.totalUnits')}
          value={show(totalUnits.data?.totalOnHand, totalUnits.isLoading, totalUnits.isError)}
          active={kpi === 'available'}
          hint={`${hint('available')} ${t('warehouse.products.kpis.totalUnitsNote')}`}
          onToggle={() => onToggle('available')}
        />
        <div className="pipe" aria-hidden="true" />
        <KpiNode
          tone={belowMinCount > 0 ? 'money' : 'flow'}
          icon={<IconAlert />}
          label={t('warehouse.products.kpis.belowMin')}
          value={show(belowMin.data?.total, belowMin.isLoading, belowMin.isError)}
          active={kpi === 'low'}
          hint={hint('low')}
          onToggle={() => onToggle('low')}
        />
        <div className="pipe" aria-hidden="true" />
        <KpiNode
          tone="flow"
          icon={<IconBox />}
          label={t('warehouse.products.kpis.unavailable')}
          value={show(unavailable.data?.total, unavailable.isLoading, unavailable.isError)}
          active={kpi === 'unavailable'}
          hint={`${hint('unavailable')} ${t('warehouse.products.kpis.unavailableNote')}`}
          onToggle={() => onToggle('unavailable')}
        />
        <div className="pipe" aria-hidden="true" />
        <KpiNode
          tone={missing > 0 ? 'money' : 'flow'}
          icon={<IconTag />}
          label={t('warehouse.products.kpis.serial')}
          value={show(serial.data?.total, serial.isLoading, serial.isError)}
          sub={missing > 0 ? t('warehouse.products.kpis.serialMissing', { count: formatNumber(missing, lang) }) : undefined}
          subAlert
          active={kpi === 'serial'}
          hint={hint('serial')}
          onToggle={() => onToggle('serial')}
        />
      </div>
    </div>
  )
}

// ---- Pestaña Productos ----
function ProductsTab() {
  const t = useT()
  const lang = useLang()
  const [params, setParams] = useSearchParams()
  // Lote 15: almacenes iniciales de la URL (`?warehousePublicIds=`, una vez al montar; la franja "Almacén hoy" del Pulso)
  const [warehouses, setWarehouses] = useState<string[]>(() => listParam(params, 'warehousePublicIds'))
  const [products, setProducts] = useState<ProductFilterItem[]>([])
  const [bins, setBins] = useState<BinFilterItem[]>([])
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [brands, setBrands] = useState<string[]>([])
  const [owners, setOwners] = useState<string[]>([])
  const [hasAvailable, setHasAvailable] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)   // 2026-10-21: importar productos con plantilla
  const [editingPublicId, setEditingPublicId] = useState<string | null>(null)

  // KPI elegido: vive en la URL (?kpi=) para poder enlazarlo; otro clic en el mismo lo quita
  const kpi = parseKpiParam(params.get('kpi'))
  const setKpi = (next: ProductKpi | null) => {
    setParams(
      (prev) => {
        const q = new URLSearchParams(prev)
        if (next) q.set('kpi', next)
        else q.delete('kpi')
        return q
      },
      { replace: true },
    )
    setPage(1)
  }

  /** Cambia un filtro y vuelve a la página 1. */
  const withPageReset =
    <V,>(set: (v: V) => void) =>
    (v: V) => {
      set(v)
      setPage(1)
    }

  const { data: warehouseList = [] } = useWarehouses({ includeInactive: false })
  const warehouseOptions = useMemo(() => warehouseList.map((w) => ({ value: w.publicId ?? '', label: warehouseLabel(w) })), [warehouseList])
  const { data: categories = [] } = useProductCategories()
  const categoryOptions = useMemo(() => categories.map((c) => ({ value: String(c.id), label: c.path || c.name || '' })), [categories])
  const { data: brandList = [] } = useProductBrands()
  const brandOptions = useMemo(() => brandList.map((b) => ({ value: b, label: b })), [brandList])
  // Etiquetas de Rastreo del catálogo del tenant (NONE/LOT/SERIAL → 'Ninguno'/'Lote'/'Serie'); sin catálogo, el código.
  const { data: trackingTypes = [] } = useLookups('TrackingType', { includeDisabled: true })
  const trackingLabel = useMemo(() => {
    const labels = new Map(trackingTypes.map((o) => [o.code, o.label]))
    return (code: string | null | undefined) => (code ? (labels.get(code) ?? code) : '')
  }, [trackingTypes])

  // Un solo estado de filtros para la tabla, su Exportar y los dos reportes PDF
  const filters = useMemo<ProductFilterState>(
    () => ({ warehouses, products, name: '', bins, categoryIds, brands, owners, kpi, hasAvailable }),
    [warehouses, products, bins, categoryIds, brands, owners, kpi, hasAvailable],
  )
  const baseQuery = useMemo(() => productListQuery(filters), [filters])
  const query = useMemo(() => ({ ...baseQuery, skip: (page - 1) * pageSize, take: pageSize }), [baseQuery, page, pageSize])
  const { data, isLoading, error } = useProducts(query)

  // la categoría se muestra con su ruta completa, la superior primero («GLOVES / NITRIL»), también al ordenar y al exportar
  const categoryPaths = useMemo(() => new Map(categories.map((c) => [c.id, c.path || c.name || ''])), [categories])
  const photosEnabled = useProductPhotosEnabled()
  const columns = useMemo<DataColumn<ProductListItemDto>[]>(() => {
    const categoryOf = (p: ProductListItemDto) => (p.categoryId != null ? categoryPaths.get(p.categoryId) : undefined) ?? p.categoryName ?? ''
    const num = (n: number | null | undefined) => <span className="mono">{formatNumber(n ?? 0, lang)}</span>
    return [
      // Lote 240: la miniatura (del alto de la fila; un clic la amplía). Sin fotos en la compañía no hay columna.
      ...(photosEnabled ? [{ id: 'photo', header: '', cell: (p: ProductListItemDto) => <ProductRowPhoto publicId={p.imagePublicId} name={p.name} />, exportable: false }] : []),
      // Orden en el cliente: la lista es paginada por el servidor (sin parámetro de orden), así que solo reacomoda la página visible.
      { id: 'sku', header: t('warehouse.products.columns.sku'), cell: (p) => (
          <>
            <span className="ref">{p.sku}</span>
            {p.isKit && <> <Chip tone="neutral">{t('warehouse.products.kit.chip')}</Chip></>}
            {/* Lote 232: kit armado (producto con inventario propio; su existencia se ve como la de cualquier producto) */}
            {p.isAssembledKit && <> <Chip tone="neutral">{t('warehouse.products.assembled.chip')}</Chip></>}
          </>
        ),
        sortValue: (p) => p.sku,
        card: 'title',
      },
      { id: 'name', header: t('warehouse.products.columns.product'), cell: (p) => p.name, sortValue: (p) => p.name },
      { id: 'category', header: t('warehouse.products.columns.category'), cell: categoryOf, sortValue: categoryOf },
      {
        id: 'pack',
        header: t('warehouse.products.columns.pack'),
        // 2026-12-30 (tres empaques): la lista habla de lo que hay guardado, así que usa el empaque de ALMACENAJE
        cell: (p) => (p.storagePackUomName && p.storagePackQty ? packLabel({ name: p.storagePackUomName, qty: p.storagePackQty }, t('warehouse.cycleCounts.calc.of')) : ''),
        sortValue: (p) => p.storagePackUomName,
      },
      {
        id: 'brand',
        header: t('warehouse.products.columns.brand'),
        // el modelo va tenue debajo de la marca (no cabe una columna más sin apretar la tabla)
        cell: (p) =>
          p.brand || p.model ? (
            <span className="inv-brand" title={[p.brand, p.model].filter(Boolean).join(' · ')}>
              <span>{p.brand ?? ''}</span>
              {p.model && <span className="inv-model">{p.model}</span>}
            </span>
          ) : (
            ''
          ),
        sortValue: (p) => p.brand ?? undefined,
        exportValue: (p) => [p.brand, p.model].filter(Boolean).join(' · '),
      },
      {
        id: 'owner',
        header: t('warehouse.products.columns.owner'),
        cell: (p) => (p.isOwn ? <span className="inv-own">{t('warehouse.products.own')}</span> : (p.ownerName ?? '')),
        sortValue: (p) => (p.isOwn ? t('warehouse.products.own') : p.ownerName),
      },
      { id: 'available', header: t('warehouse.products.columns.available'), cell: (p) => {
          // con empaque de almacenaje, el disponible también se lee en cajas: «= 24 Caja + 2» (el inventario sigue en unidades)
          const split = p.storagePackUomName && p.storagePackQty ? splitByPack(p.qtyAvailable ?? 0, { name: p.storagePackUomName, qty: p.storagePackQty }) : null
          return split ? (
            <span title={`= ${formatNumber(split.packs, lang)} ${p.storagePackUomName} + ${formatNumber(split.loose, lang)}`}>{num(p.qtyAvailable)}</span>
          ) : (
            num(p.qtyAvailable)
          )
        }, sortValue: (p) => p.qtyAvailable, align: 'end' },
      {
        id: 'reserved',
        header: t('warehouse.products.columns.reserved'),
        cell: (p) => (p.qtyReserved ? num(p.qtyReserved) : <span className="mono">—</span>),
        sortValue: (p) => p.qtyReserved,
        align: 'end',
      },
      { id: 'total', header: t('warehouse.products.columns.total'), cell: (p) => num(p.qtyOnHand), sortValue: (p) => p.qtyOnHand, align: 'end' },
      {
        id: 'tracking',
        header: t('warehouse.products.columns.tracking'),
        cell: (p) => trackingLabel(p.trackingTypeCode),
        sortValue: (p) => trackingLabel(p.trackingTypeCode),
      },
      {
        id: 'state',
        header: t('warehouse.products.columns.state'),
        cell: (p) => {
          const s = productState(p)
          return <Chip tone={STATE_TONE[s]}>{t(`warehouse.products.states.${s}`)}</Chip>
        },
        sortValue: (p) => t(`warehouse.products.states.${productState(p)}`),
      },
    ]
  }, [t, lang, trackingLabel, categoryPaths, photosEnabled])

  // orden que el usuario elige en la tabla (clic en un encabezado): el informe de códigos de barras sale en ese mismo orden
  const [tableSort, setTableSort] = useState<SortState | null>(null)
  const sortItems = useCallback(
    (items: readonly ProductListItemDto[]) => (tableSort ? sortRows(items, columns.find((c) => c.id === tableSort.id), tableSort.desc) : items),
    [tableSort, columns],
  )

  return (
    <>
      <div className="head">
        <div>
          <h1>{t('warehouse.products.title')}</h1>
          <p>{t('warehouse.products.subtitle')}</p>
        </div>
        <div className="act inv-head-act">
          <InventoryReportButton filters={filters} />
          <AdjustmentsReportButton filters={filters} />
          {/* Lote F14: un código de barras por SKU de lo filtrado, para imprimir y escanear el papel en el conteo */}
          <ProductBarcodeReportButton filters={filters} sortItems={sortItems} />
          {/* 2026-10-09: una etiqueta por producto (4 × 2, 4 × 4, 4 × 6) para impresora de etiquetas, solo la etiqueta */}
          <ProductLabelsButton filters={filters} />
          <Can perm="inventory.manage">
            <button type="button" className="btn" onClick={() => setImporting(true)}>
              {t('entityImport.open')}
            </button>
            <button type="button" className="btn flow" onClick={() => setCreating(true)}>
              {t('warehouse.products.new')}
            </button>
          </Can>
        </div>
      </div>

      <InventoryKpis kpi={kpi} onToggle={(k) => setKpi(toggleKpi(kpi, k))} />

      <Filters
        onClear={() => {
          setWarehouses([])
          setProducts([])
          setBins([])
          setCategoryIds([])
          setBrands([])
          setOwners([])
          setHasAvailable(false)
          setKpi(null)
        }}
      >
        <SearchSelect label={t('warehouse.products.filters.warehouse')} options={warehouseOptions} value={warehouses} onChange={withPageReset(setWarehouses)} />
        {/* 2026-10-12: SKU o nombre y Posición son desplegables con búsqueda y selección múltiple, como Almacén, Categoría y Marca */}
        <ProductSearchSelect label={t('warehouse.products.filters.sku')} value={products} onChange={withPageReset(setProducts)} includeInactive />
        <BinSearchSelect label={t('warehouse.products.filters.bin')} value={bins} onChange={withPageReset(setBins)} warehousePublicIds={warehouses} />
        <SearchSelect label={t('warehouse.products.filters.category')} options={categoryOptions} value={categoryIds} onChange={withPageReset(setCategoryIds)} />
        <SearchSelect label={t('warehouse.products.filters.brand')} options={brandOptions} value={brands} onChange={withPageReset(setBrands)} />
        <OwnerFilter label={t('warehouse.products.filters.owner')} value={owners} onChange={withPageReset(setOwners)} />
        <ToggleFilter label={t('warehouse.products.filters.excludeUnavailable')} checked={hasAvailable} onChange={withPageReset(setHasAvailable)} />
      </Filters>

      <Panel flush icon={<IconLayers />} title={t('warehouse.products.title')} badge={data ? (data.total ?? 0) : undefined}>
        {error ? (
          <p className="pb ferr" role="alert">
            {error.message}
          </p>
        ) : (
          <DataTable
            label={t('warehouse.products.title')}
            columns={columns}
            rows={data?.items ?? NO_ROWS}
            rowKey={(p) => p.publicId ?? String(p.id)}
            loading={isLoading}
            page={page}
            pageSize={pageSize}
            total={data?.total ?? 0}
            onPage={setPage}
            onPageSize={(size) => {
              setPageSize(size)
              setPage(1)
            }}
            onSortChange={setTableSort}
            exportRows={() => exportProducts(baseQuery)}
            onRowClick={(p) => setEditingPublicId(p.publicId ?? null)}
            rowClassName={(p) => (p.isActive === false ? 'dim' : undefined)}
          />
        )}
      </Panel>

      <ProductEditorModal open={creating} product={null} onClose={() => setCreating(false)} />
      {importing && <EntityImportModal entity="PRODUCT" onClose={() => setImporting(false)} />}
      <ProductEditorByIdModal publicId={editingPublicId} onClose={() => setEditingPublicId(null)} />
    </>
  )
}

// ---- Pantalla ----
export default function ProductListScreen() {
  const t = useT()
  // La pestaña va en la URL (?tab=categories; Productos, la primera, sin parámetro) para poder enlazarla.
  const [params, setParams] = useSearchParams()
  // «Daños» (2026-10-08) solo con warehouse.damage; sin él la dirección ?tab=damage cae en Productos.
  const canDamage = useCan('warehouse.damage')
  // «Valor del inventario» (Lote 148) solo con inventory.value; sin él ?tab=valuation cae en Productos.
  const canValue = useCan('inventory.value')
  const raw = params.get('tab')
  // Los enlaces viejos ?tab=prices van a la pantalla nueva (Contabilidad → Precios y ofertas).
  if (raw === 'prices') return <Navigate to="/money/prices" replace />
  const tab: ListTab = raw === 'categories' ? 'categories' : raw === 'damage' && canDamage ? 'damage' : raw === 'valuation' && canValue ? 'valuation' : 'products'
  const setTab = (key: ListTab) => setParams(key === 'products' ? {} : { tab: key }, { replace: true })

  return (
    <div className="wrap">
      <div style={{ marginBottom: 14 }}>
        <Tabs<ListTab>
          label={t('warehouse.products.title')}
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'products', label: t('warehouse.products.tabProducts') },
            { key: 'categories', label: t('warehouse.products.tabCategories') },
            ...(canDamage ? [{ key: 'damage' as const, label: t('warehouse.damage.tab') }] : []),
            ...(canValue ? [{ key: 'valuation' as const, label: t('warehouse.valuation.tab') }] : []),
          ]}
        />
      </div>
      {tab === 'products' ? <ProductsTab /> : tab === 'categories' ? <ProductCategoriesPanel /> : tab === 'valuation' ? <ValuationPanel /> : <DamagePanel />}
    </div>
  )
}
