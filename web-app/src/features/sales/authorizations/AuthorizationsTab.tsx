// Lote 258 — Ventas → «Pendientes de autorización» (`?tab=authorizations`; orders.overdue_override ve la cola de la compañía; el vendedor con sales.create ve las que
// él pidió, `mine=true`). Paginada por el SERVIDOR (pendientes primero) con filtro de estado (Pendientes / Todas), «Solo las que pedí» (quien autoriza) y buscador
// (número de la orden o cliente); la tabla lee toda la consulta con `exportRows` para ordenar y exportar TODO lo filtrado. Por fila: orden, cliente, total, vencido y
// antigüedad, nota, quién la pidió, «Vence en…» y si quien mira puede autorizarla o «Requiere un tope mayor». Arriba, el tope propio. El detalle se abre al tocar la
// fila o con `?request=<id>` (los avisos del servidor enlazan ahí).
// 2026-12-15 (requerimiento 2): la MISMA cola atiende el cambio de término de pago (clase PAYMENT_TERM; sales.payment.approve la ve entera y la decide): columna «Tipo»
// con el término pedido y el del cliente, y filtro por tipo. Las columnas del vencido salen con «—» en esas filas.
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCan, useCanAny } from '../../../kernel/access'
import { fetchAllPages } from '../../../kernel/api/fetchAllPages'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { DataTable, Filters, IconChevronRight, Panel, QBox, SelectFilter, Spinner, type DataColumn } from '../../../kernel/ui'
import { IconCart } from '../../../kernel/ui/screenIcons'
import { ToggleFilter } from '../../warehouse/filterControls'
import { AbilityChip, AuthKindChip, AuthStatusChip, ExpiresIn, MyLimitText } from './AuthParts'
import { AuthRequestDetailModal } from './AuthRequestDetail'
import { authQueuePageReader, useAuthQueue } from './salesAuthApi'
import {
  DEFAULT_QUEUE_FILTERS,
  authKindKey,
  authStatusKey,
  expirySortValue,
  isPaymentTermItem,
  queueQuery,
  rowAbility,
  type QueueFilters,
  type QueueKindFilter,
  type QueueStatusFilter,
  type SalesAuthItem,
} from './salesAuthRules'
import { useNow } from './useNow'
import './salesAuth.css'

export function AuthorizationsTab({ onOpenOrder }: { onOpenOrder?: (orderPublicId: string) => void }) {
  const t = useT()
  const f = useFormat()
  const now = useNow(60_000)
  const canOverdue = useCan('orders.overdue_override')
  const canAuthorize = useCanAny('orders.overdue_override', 'sales.payment.approve')   // 2026-12-15: decide alguna de las dos clases
  const [params, setParams] = useSearchParams()
  const openId = params.get('request')
  const setOpen = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id) next.set('request', id)
        else next.delete('request')
        return next
      },
      { replace: true },
    )
  const [filters, setFilters] = useState<QueueFilters>(DEFAULT_QUEUE_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const query = useMemo(() => queueQuery(filters, canAuthorize), [filters, canAuthorize])
  const list = useAuthQueue(query, (page - 1) * pageSize, pageSize)
  const set = <K extends keyof QueueFilters>(key: K) => (v: QueueFilters[K]) => {
    setPage(1)
    setFilters((p) => ({ ...p, [key]: v }))
  }

  const columns = useMemo<DataColumn<SalesAuthItem>[]>(
    () => [
      { id: 'order', header: t('salesAuth.col.order'), cell: (r) => <b className="sau-nowrap">{r.orderNumber}</b>, exportValue: (r) => r.orderNumber ?? '', sortValue: (r) => r.orderNumber ?? '', card: 'title' },
      { id: 'client', header: t('salesAuth.col.client'), cell: (r) => r.clientName ?? '—', sortValue: (r) => r.clientName ?? '' },
      {
        id: 'kind',
        header: t('salesAuth.col.kind'),
        cell: (r) => (
          <>
            <AuthKindChip kind={r.kind} />
            {isPaymentTermItem(r) && (
              <span className="sau-cell-sub" data-testid="sau-term-line">{t('salesAuth.term.line', { term: r.requestedPaymentLabel ?? '—', client: r.clientPaymentLabel ?? '—' })}</span>
            )}
          </>
        ),
        exportValue: (r) =>
          isPaymentTermItem(r)
            ? `${t('salesAuth.kind.PAYMENT_TERM')} · ${t('salesAuth.term.line', { term: r.requestedPaymentLabel ?? '', client: r.clientPaymentLabel ?? '' })}`
            : t('salesAuth.kind.OVERDUE'),
        sortValue: (r) => authKindKey(r.kind),
      },
      { id: 'total', header: t('salesAuth.col.total'), cell: (r) => f.money(r.orderTotal ?? 0), exportValue: (r) => r.orderTotal ?? 0, sortValue: (r) => r.orderTotal ?? 0, align: 'end' },
      {
        id: 'overdue',
        header: t('salesAuth.col.overdue'),
        cell: (r) => (isPaymentTermItem(r) ? '—' : f.money(r.overdueAmount ?? 0)),
        exportValue: (r) => (isPaymentTermItem(r) ? '' : (r.overdueAmount ?? 0)),
        sortValue: (r) => (isPaymentTermItem(r) ? -1 : (r.overdueAmount ?? 0)),
        align: 'end',
      },
      {
        id: 'oldest',
        header: t('salesAuth.col.oldest'),
        cell: (r) => (r.oldestDaysOverdue != null ? <span className="sau-nowrap">{t('salesAuth.days', { n: r.oldestDaysOverdue })}</span> : '—'),
        exportValue: (r) => r.oldestDaysOverdue ?? '',
        sortValue: (r) => r.oldestDaysOverdue ?? -1,
        align: 'end',
      },
      { id: 'note', header: t('salesAuth.col.note'), cell: (r) => (r.requestNote ? <span className="sau-note-cell">{r.requestNote}</span> : '—'), exportValue: (r) => r.requestNote ?? '', sortValue: (r) => r.requestNote ?? '' },
      {
        id: 'requestedBy',
        header: t('salesAuth.col.requestedBy'),
        cell: (r) => (
          <>
            {r.requestedByName ?? '—'}
            <span className="sau-cell-sub">{f.dateTime(r.requestedAtUtc)}</span>
          </>
        ),
        exportValue: (r) => r.requestedByName ?? '',
        sortValue: (r) => r.requestedAtUtc ?? '',
      },
      {
        id: 'expires',
        header: t('salesAuth.col.expires'),
        cell: (r) =>
          authStatusKey(r.status) === 'PENDING' ? (
            <ExpiresIn expiresAtUtc={r.expiresAtUtc} prefix={false} />
          ) : (
            <span className="sau-cell-sub">{r.decidedByName ? `${r.decidedByName} · ${f.dateTime(r.decidedAtUtc)}` : f.dateTime(r.decidedAtUtc ?? r.expiresAtUtc)}</span>
          ),
        exportValue: (r) => r.expiresAtUtc ?? '',
        sortValue: (r) => expirySortValue(r, now),
      },
      {
        id: 'status',
        header: t('salesAuth.col.status'),
        cell: (r) => (
          <span className="sau-chips">
            <AuthStatusChip status={r.status} />
            <AbilityChip ability={rowAbility(r)} />
          </span>
        ),
        exportValue: (r) => {
          const k = authStatusKey(r.status)
          const a = rowAbility(r)
          return `${k ? t(`salesAuth.status.${k}`) : (r.status ?? '')}${a === 'can' || a === 'higherLimit' ? ` · ${t(`salesAuth.ability.${a}`)}` : ''}`
        },
        sortValue: (r) => `${authStatusKey(r.status) === 'PENDING' ? 0 : 1}${rowAbility(r)}`,
      },
    ],
    [t, f, now],
  )

  const statusOptions = [{ value: 'ALL', label: t('salesAuth.filters.all') }]
  const kindOptions = [
    { value: 'OVERDUE', label: t('salesAuth.kind.OVERDUE') },
    { value: 'PAYMENT_TERM', label: t('salesAuth.kind.PAYMENT_TERM') },
  ]
  return (
    <Panel flush icon={<IconCart />} title={t('salesAuth.panel')} badge={list.isPending ? undefined : list.data?.total}>
      <div className="pb">
        <div className="sau-queue-top">
          <p className="help">{canAuthorize ? t('salesAuth.queueHelp') : t('salesAuth.queueHelpMine')}</p>
          {canOverdue && list.data && (
            <p>
              <MyLimitText limit={list.data.myLimit} />
            </p>
          )}
        </div>
        <Filters label={t('salesAuth.filters.label')} onClear={() => (setPage(1), setFilters(DEFAULT_QUEUE_FILTERS))}>
          <QBox value={filters.q} onChange={set('q')} placeholder={t('salesAuth.filters.search')} />
          <SelectFilter
            label={t('salesAuth.filters.status')}
            value={filters.status === 'ALL' ? 'ALL' : ''}
            onChange={(v) => set('status')((v === 'ALL' ? 'ALL' : 'PENDING') as QueueStatusFilter)}
            allLabel={t('salesAuth.filters.pending')}
            options={statusOptions}
          />
          <SelectFilter
            label={t('salesAuth.filters.kind')}
            value={filters.kind && filters.kind !== 'ALL' ? filters.kind : ''}
            onChange={(v) => set('kind')((v === 'OVERDUE' || v === 'PAYMENT_TERM' ? v : 'ALL') as QueueKindFilter)}
            allLabel={t('salesAuth.filters.allKinds')}
            options={kindOptions}
          />
          {canAuthorize && <ToggleFilter label={t('salesAuth.filters.mine')} checked={filters.mine} onChange={set('mine')} />}
        </Filters>
        {list.isError ? (
          <p className="ferr" role="alert">{applyProblemDetails(list.error).title}</p>
        ) : list.isPending ? (
          <Spinner block />
        ) : (
          <DataTable
            label={t('salesAuth.panel')}
            columns={columns}
            rows={list.data?.items ?? []}
            rowKey={(r) => r.publicId ?? ''}
            page={page}
            pageSize={pageSize}
            total={list.data?.total ?? 0}
            onPage={setPage}
            onPageSize={(s) => (setPageSize(s), setPage(1))}
            onRowClick={(r) => setOpen(r.publicId ?? null)}
            empty={filters.q || filters.mine || filters.status === 'ALL' || (filters.kind && filters.kind !== 'ALL') ? t('salesAuth.emptyFiltered') : t('salesAuth.empty')}
            exportRows={() => fetchAllPages<SalesAuthItem>(authQueuePageReader(query))}
            rowActions={[{ key: 'review', label: t('salesAuth.review'), icon: <IconChevronRight />, onClick: (r) => setOpen(r.publicId ?? null) }]}
          />
        )}
      </div>
      {openId && (
        <AuthRequestDetailModal
          key={openId}
          requestId={openId}
          onClose={() => setOpen(null)}
          onOpenOrder={
            onOpenOrder
              ? (id) => {
                  setOpen(null)
                  onOpenOrder(id)
                }
              : undefined
          }
        />
      )}
    </Panel>
  )
}
