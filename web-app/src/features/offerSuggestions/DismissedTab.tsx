// Pestaña «Descartadas»: qué se descartó, hasta cuándo, por qué y quién; «Restaurar» la trae de vuelta (si el producto sigue cumpliendo el criterio).
import { useMemo, useState } from 'react'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { DataTable, FilterScope, IconClock, matchesQ, Panel, QBox, toast, type DataColumn } from '../../kernel/ui'
import { useDismissedSuggestions, useSuggestionActions, type OfferSuggestionDismissedDto } from './offerSuggestionsApi'
import { SUGGESTION_TYPES } from './offerSuggestionsRules'

const P = 'offerSuggestions'
const NO_ROWS: OfferSuggestionDismissedDto[] = []

export function DismissedTab() {
  const t = useT()
  const f = useFormat()
  const query = useDismissedSuggestions()
  const { restore } = useSuggestionActions()
  const [q, setQ] = useState('')
  const columns = useMemo<DataColumn<OfferSuggestionDismissedDto>[]>(() => {
    const types = (r: OfferSuggestionDismissedDto) => ((r.types ?? []).length >= SUGGESTION_TYPES.length ? t(`${P}.dismissed.allTypes`) : (r.types ?? []).map((x) => t(`${P}.type.${x}`)).join(', '))
    return [
      { id: 'product', header: t(`${P}.col.product`), card: 'title', cell: (r) => (<><b>{r.name}</b><span className="osg-sub">{r.sku}</span></>), sortValue: (r) => r.name, exportValue: (r) => `${r.sku} ${r.name}` },
      { id: 'types', header: t(`${P}.dismissed.types`), cell: types, sortValue: types },
      { id: 'until', header: t(`${P}.dismissed.until`), cell: (r) => f.date(r.dismissedUntil ?? ''), sortValue: (r) => r.dismissedUntil },
      { id: 'reason', header: t(`${P}.dismissed.reason`), cell: (r) => r.reason ?? '—', sortValue: (r) => r.reason },
      { id: 'by', header: t(`${P}.dismissed.by`), cell: (r) => (<>{r.dismissedByName ?? '—'}<span className="osg-sub">{f.dateTime(r.dismissedAtUtc ?? '')}</span></>), sortValue: (r) => r.dismissedAtUtc,
        exportValue: (r) => `${r.dismissedByName ?? ''} ${f.dateTime(r.dismissedAtUtc ?? '')}`.trim() },
    ]
  }, [t, f])
  const rows = useMemo(() => (query.data ?? NO_ROWS).filter((r) => matchesQ(q, r.sku, r.name, r.reason, r.dismissedByName)), [query.data, q])
  return (
    <FilterScope>
      <Panel flush icon={<IconClock />} title={t(`${P}.dismissed.title`)} badge={query.data ? rows.length : undefined}>
        <div className="qrow">
          <QBox value={q} onChange={setQ} />
        </div>
        {query.isError ? (
          <p className="pb ferr" role="alert">{applyProblemDetails(query.error).title}</p>
        ) : (
          <DataTable label={t(`${P}.dismissed.title`)} columns={columns} rows={rows} rowKey={(r) => (r.ids ?? []).join('-')} loading={query.isPending} empty={t(`${P}.dismissed.empty`)}
            rowActions={[
              {
                key: 'restore', label: t(`${P}.dismissed.restore`), disabled: () => restore.isPending,
                onClick: (r) =>
                  void restore.mutateAsync(r.ids ?? [])
                    .then(() => toast.success(t(`${P}.dismissed.restored`, { name: r.name ?? '' })))
                    .catch((e: unknown) => toast.error(applyProblemDetails(e).title)),
              },
            ]} />
        )}
      </Panel>
    </FilterScope>
  )
}
