// Pieza "Recolección y empaque" (Lote F6; Lote 13: dos paneles) — `/warehouse/pick-batches` (maqueta `picking()`).
// Lectura: inventory.view + WMS_LOTSERIAL (por la ruta). Pestaña Recolecciones (primera, sin parámetro): con warehouse.pick,
// dos paneles lado a lado en un `SplitPane` (60/40, barra arrastrable que recuerda su posición en
// `teikem.split.pick-batches`; bajo 900 px uno debajo del otro): izquierda "Recolección" (`CollectPanel`: rejilla de líneas y
// "Recolectar (bajar de inventario)", un solo POST) y derecha "Recolecciones" (`PickBatchesPanel`: filtros, tabla, Empacar y
// Eliminar por fila, clic = ficha en un modal). Sin warehouse.pick no hay panel izquierdo: la lista ocupa todo el ancho.
// Una recolección admite productos de un solo dueño; sin posición ni lote el servidor elige por FEFO. Manual 06 §7.
// Pestaña 'Reabasto' (?tab=replenish): cola de tareas REPLENISH (iniciar/completar con warehouse.pick, asignar/cancelar con
// warehouse.manage) y 'Correr reabasto' (warehouse.pick); ver taskQueue.tsx.
// Lote 264: con el modo de despacho «Por orden» (Ajustes → Operación; `salesDispatchMode` = ORDER) la pestaña Recolecciones es el TABLERO DE DESPACHO
// (`dispatchBoard/DispatchBoard`): arriba la lista por documento / por movimiento a todo el ancho, debajo «Sale hoy» / «Sale después» y «Despachados».
// 2026-12-11 (pedido de Luis): la lista de arriba y «Despachados» son plegables y salen CERRADOS al entrar; el estado vive aquí (`folds`) para que un panel
// abierto siga abierto mientras se navega dentro de la pantalla (pestañas, vistas, datos que se refrescan), sin recordarlo entre visitas.
// En el modo por lotes (el de siempre) la pantalla no cambia.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Can, useCan } from '../../kernel/access'
import { useTenantSettings } from '../../kernel/catalogs/api'
import { useT } from '../../kernel/i18n'
import { SplitPane, Spinner, Tabs } from '../../kernel/ui'
import { IconBasket } from '../../kernel/ui/screenIcons'
import { CollectPanel } from './CollectPanel'
import { PickBatchesPanel } from './PickBatchesPanel'
import { PickGroupCollectModal } from './PickGroupCollectModal'
import { PickGroupsPanel } from './PickGroupsPanel'
import { PickDocumentsPanel } from './PickDocumentsPanel'
import { preloadFromDocument, type CollectPreload } from './pickDocumentView'
import { ReplenishButton, TaskQueue } from './taskQueue'
import { DispatchBoard, type DispatchFolds } from './dispatchBoard/DispatchBoard'
import { dispatchModeOf } from '../system/settings/dispatchMode'
import './warehouse.css'

const TAB_KEYS = ['batches', 'replenish'] as const
type TabKey = (typeof TAB_KEYS)[number]
const isTabKey = (v: string | null): v is TabKey => (TAB_KEYS as readonly string[]).includes(v ?? '')
const REPLENISH_TYPES = ['REPLENISH'] as const

const VIEWS = ['documents', 'groups', 'moves'] as const
type ViewKey = (typeof VIEWS)[number]

/**
 * Lote 173 (C1): la lista de la derecha se ve por DOCUMENTO (una fila por aviso de salida, orden de venta o envío empacado con su avance y sus recolecciones como movimientos, por omisión)
 * o por MOVIMIENTO (la lista de recolecciones y despachos manuales con todos sus filtros). La vista va en la URL (?view=moves) para poder enlazarla.
 */
function BatchesTab() {
  const t = useT()
  // el panel Recolección sirve a quien recolecta (warehouse.pick) y a quien solo hace despachos manuales (warehouse.issue)
  const canCollect = useCan('warehouse.pick|warehouse.issue')
  const canPick = useCan('warehouse.pick')
  // 2026-11-11: «Recolectar» en la ficha de un documento llena el formulario de la izquierda con lo reservado (posición y lote) para revisarlo
  const [preload, setPreload] = useState<CollectPreload | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  const raw = params.get('view')
  const view: ViewKey = raw === 'moves' || raw === 'groups' ? raw : 'documents'
  const [collecting, setCollecting] = useState(false)   // Lote 177: «Recolectar juntos»
  const [groupToOpen, setGroupToOpen] = useState<string | null>(null)
  const setView = (v: ViewKey) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (v !== 'documents') next.set('view', v)
        else next.delete('view')
        return next
      },
      { replace: true },
    )
  const list = (
    <div className="collect-right">
      <div className="collect-view">
        <Tabs<ViewKey>
          label={t('warehouse.pickBatches.docs.viewLabel')}
          value={view}
          onChange={setView}
          tabs={[
            { key: 'documents', label: t('warehouse.pickBatches.docs.viewDocuments') },
            { key: 'groups', label: t('warehouse.pickBatches.groups.view') },
            { key: 'moves', label: t('warehouse.pickBatches.docs.viewMoves') },
          ]}
        />
      </div>
      {view === 'documents' && (
        <>
          <Can perm="warehouse.pick">
            <div className="collect-view">
              <button type="button" className="btn sm" onClick={() => setCollecting(true)}>
                {t('warehouse.pickBatches.groups.collectJoin')}
              </button>
            </div>
          </Can>
          <PickDocumentsPanel highlight={highlight} onCollect={canPick ? (d) => { const p = preloadFromDocument(d, Date.now()); if (p) setPreload(p) } : undefined} />
        </>
      )}
      {view === 'groups' && <PickGroupsPanel openId={groupToOpen} onOpened={() => setGroupToOpen(null)} />}
      {view === 'moves' && <PickBatchesPanel highlight={highlight} />}
      {collecting && (
        <PickGroupCollectModal
          onClose={() => setCollecting(false)}
          onCollected={(id) => {
            setGroupToOpen(id)
            setView('groups')
          }}
        />
      )}
    </div>
  )
  if (!canCollect) return list
  return (
    <SplitPane storageKey="pick-batches" label={t('warehouse.pickBatches.splitLabel')} className="collect-split">
      <CollectPanel preload={preload} onCollected={(b) => setHighlight(b.publicId ?? null)} />
      {list}
    </SplitPane>
  )
}

export default function PickBatchListScreen() {
  const t = useT()
  // Lote 264: modo de despacho de la compañía (BATCH por omisión; ORDER = tablero de despacho por orden)
  const settings = useTenantSettings()
  const orderMode = dispatchModeOf(settings.data) === 'ORDER'
  // La pestaña va en la URL (?tab=replenish) para poder enlazarla (Actividad reciente).
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: TabKey = isTabKey(raw) ? raw : 'batches'
  const setTab = (key: TabKey) => setParams(key === 'batches' ? {} : { tab: key }, { replace: true })   // (la vista ?view= solo vale en Recolecciones)
  // modo por orden: los dos plegables cerrados al entrar (un enlace a «Por movimiento», ?view=moves, abre la lista de arriba) y la lista por documento
  // con «Solo con pendiente por sacar» marcado (pedido de Luis, 2026-12-11)
  const [folds, setFolds] = useState<DispatchFolds>(() => ({ top: params.get('view') === 'moves', dispatched: false, pendingOnly: true }))

  return (
    <div className="wrap">
      <div className="head">
        <div>
          <h1>{t('warehouse.pickBatches.title')}</h1>
          <p>{orderMode ? t('dispatchBoard.subtitle') : t('warehouse.pickBatches.subtitle')}</p>
        </div>
        {tab === 'replenish' && (
          <div className="act">
            <ReplenishButton />
          </div>
        )}
      </div>

      <div style={{ marginBottom: 14 }}>
        <Tabs<TabKey>
          label={t('warehouse.pickBatches.title')}
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'batches', label: t('warehouse.pickBatches.tabBatches') },
            { key: 'replenish', label: t('warehouse.pickBatches.tabReplenish') },
          ]}
        />
      </div>

      {tab === 'batches' && (settings.isPending ? <Spinner block /> : orderMode ? <DispatchBoard folds={folds} onFolds={setFolds} /> : <BatchesTab />)}
      {tab === 'replenish' && <TaskQueue types={REPLENISH_TYPES} title={t('warehouse.pickBatches.replenishTitle')} icon={<IconBasket />} />}
    </div>
  )
}
