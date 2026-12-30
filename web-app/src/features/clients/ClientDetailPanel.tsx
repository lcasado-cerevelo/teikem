// Ficha / expediente del cliente (derecha de la pantalla): paneles apilados, en el orden de la maqueta —
// cabecera (nombre, código, pipeline de estatus, baja/reactivación), direcciones, perfil fiscal, teléfonos y correos, personas de contacto,
// numeración, campos personalizados, contratos (pestañas: Contrato, Tarifas, SLA, Servicios especiales), portal, consignatarios
// (tabla de 10 filas con Exportar / Importar / Nuevo) e historial de estatus.
import { Can, ModuleKeys, useCan, useModule } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { StatusHistory, StatusPipeline } from '../../kernel/catalogs'
import { useT } from '../../kernel/i18n'
import { Chip, ConfirmDialog, EmptyState, Panel, Spinner, toast } from '../../kernel/ui'
import { IconPower, IconRotateCcw } from '../../kernel/ui/actionIcons'
import { IconClock, IconCapitol } from '../../kernel/ui/screenIcons'
import { useClient, useSetClientActive, useTransitionClient } from './api'
import { ClientAddressesPanel } from './ClientAddressesPanel'
import { ClientApprovalActions } from './ClientApprovalActions'
import { ClientDocumentsPanel } from './ClientDocumentsPanel'
import { ClientTaxPanel } from './ClientTaxPanel'
import { ClientConsigneesPanel } from './ClientConsigneesPanel'
import { ClientContactPointsPanel } from './ClientContactPointsPanel'
import { ClientContractsSection } from './ClientContractsSection'
import { ClientCustomFieldsPanel } from './ClientCustomFieldsPanel'
import { ClientNumberingPanel } from './ClientNumberingPanel'
import { ClientNotificationsPanel } from './ClientNotificationsPanel'
import { ClientServiceTeamPanel } from '../clientMessages/ClientServiceTeamPanel'
import { ClientPortalPanel } from './ClientPortalPanel'
import { ClientPeoplePanel } from './ClientPeoplePanel'
import { ClientPrintingPanel } from './ClientPrintingPanel'
import { ClientProfilePanel } from './ClientProfilePanel'
import { ClientReceivablePanel } from './ClientReceivablePanel'
import { ClientPromisePanel } from './ClientPromisePanel'
import { ClientSalesPanel } from '../salesAnalysis/ClientSalesPanel'
import { ClientPurchaseFrequencyPanel } from '../salesAnalysis/ClientPurchaseFrequencyPanel'
import { ClientChainPanel } from '../chains/ClientChainPanel'
import { SpecialPricesPanel } from '../specialPrices/SpecialPricesPanel'
import { CLIENT_ENTITY_TYPE, CLIENT_STATUS_DOMAIN, isProspect, type ClientDetail } from './clientRules'
import { useState } from 'react'

function ClientHeaderPanel({ client }: { client: ClientDetail }) {
  const t = useT()
  const publicId = client.publicId ?? ''
  const canUpdate = useCan('clients.update')
  const canApprove = useCan('sales.approve_client')
  const prospect = isProspect(client)
  const transition = useTransitionClient(publicId)
  const setActive = useSetClientActive(publicId)
  const [confirm, setConfirm] = useState<'deactivate' | 'reactivate' | null>(null)

  return (
    <Panel
      icon={<IconCapitol />}
      title={client.name ?? client.code ?? ''}
      badge={client.code ?? undefined}
      collapsible
      defaultCollapsed
      summary={t(client.isActive ? 'clients.summary.header' : 'clients.summary.headerInactive', { status: client.statusLabel ?? client.status ?? '—' })}
      actions={
        <>
        <ClientApprovalActions client={client} />
        <Can perm="clients.update">
          {client.isActive ? (
            <button type="button" className="btn sm danger" onClick={() => setConfirm('deactivate')}>
              <IconPower /> {t('clients.deactivate')}
            </button>
          ) : (
            <button type="button" className="btn sm flow" onClick={() => setConfirm('reactivate')}>
              <IconRotateCcw /> {t('clients.reactivate')}
            </button>
          )}
        </Can>
        </>
      }
    >
      <div className="cl-head">
        {prospect && (
          <p className="note cl-inactive-note" role="status">
            <Chip tone="warn">{t('clients.approval.newClient')}</Chip> {t('clients.approval.pendingNote')}
          </p>
        )}
        {!client.isActive && (
          <p className="note cl-inactive-note">
            <Chip tone="cap">{t('clients.inactive')}</Chip> {t('clients.inactiveNote')}
          </p>
        )}
        <StatusPipeline
          domain={CLIENT_STATUS_DOMAIN}
          entityType={CLIENT_ENTITY_TYPE}
          entityId={client.id}
          currentCode={client.status}
          disabled={!canUpdate || (prospect && !canApprove)}
          onTransition={async (toCode, comment) => {
            await transition.mutateAsync({ toCode, comment: comment || null })
            toast.success(t('clients.statusChanged'))
          }}
        />
      </div>

      <ConfirmDialog
        open={confirm !== null}
        tone={confirm === 'deactivate' ? 'danger' : 'flow'}
        title={confirm === 'deactivate' ? t('clients.deactivateTitle') : t('clients.reactivateTitle')}
        message={t(confirm === 'deactivate' ? 'clients.deactivateBody' : 'clients.reactivateBody', { name: client.name ?? '' })}
        confirmLabel={confirm === 'deactivate' ? t('clients.deactivate') : t('clients.reactivate')}
        onConfirm={async () => {
          const active = confirm === 'reactivate'
          await setActive.mutateAsync(active)
          toast.success(t(active ? 'clients.reactivated' : 'clients.deactivated'))
        }}
        onClose={() => setConfirm(null)}
      />
    </Panel>
  )
}

export function ClientDetailPanel({ publicId }: { publicId: string }) {
  const t = useT()
  const { data: client, isPending, error } = useClient(publicId)
  const taxOn = useModule(ModuleKeys.Tax)

  if (isPending) {
    return (
      <Panel>
        <Spinner block />
      </Panel>
    )
  }
  if (error || !client) {
    return (
      <Panel>
        <EmptyState icon={<IconCapitol />} title={error ? applyProblemDetails(error).title : t('clients.notFound')} />
      </Panel>
    )
  }

  return (
    <div className="cl-stack">
      <ClientHeaderPanel client={client} />
      <ClientAddressesPanel client={client} />
      <ClientProfilePanel client={client} />
      {/* Lote 257: cuentas por cobrar (foto del reporte de QuickBooks) y la excepción del bloqueo por vencido */}
      <ClientReceivablePanel key={`ar-${client.publicId}`} client={client} />
      {/* Lote 258: promesa de pago (autorizar a vender hasta una fecha y un monto aunque tenga vencido) */}
      <ClientPromisePanel key={`promise-${client.publicId}`} client={client} />
      <ClientSalesPanel key={`sales-${client.publicId}`} client={client} />
      {/* 2026-12-15 (requerimiento 14): frecuencia de compra del cliente (3, 6 o 12 meses), solo informativo */}
      <ClientPurchaseFrequencyPanel key={`freq-${client.publicId}`} client={client} />
      <ClientChainPanel key={`chain-${client.publicId}`} client={client} />
      <SpecialPricesPanel key={`special-${client.publicId}`} ownerKind="client" ownerPublicId={client.publicId ?? ''} ownerActive={client.isActive !== false} pricePolicy={client.pricePolicy} />
      <Can perm="clients.read">
        <ClientDocumentsPanel key={`docs-${client.publicId}`} client={client} />
      </Can>
      {taxOn && (
        <Can perm="tax.manage">
          <ClientTaxPanel key={`tax-${client.publicId}`} client={client} />
        </Can>
      )}
      <ClientPrintingPanel client={client} />
      <ClientContactPointsPanel client={client} />
      <ClientPeoplePanel client={client} />
      <ClientPortalPanel key={`portal-${client.publicId}`} client={client} />
      <ClientNumberingPanel client={client} />
      <ClientCustomFieldsPanel client={client} />
      <ClientContractsSection key={client.publicId} client={client} />
      <ClientServiceTeamPanel key={`team-${client.publicId}`} clientPublicId={client.publicId ?? ''} clientActive={client.isActive} />
      <ClientNotificationsPanel key={`notif-${client.publicId}`} client={client} />
      <ClientConsigneesPanel key={`consignees-${client.publicId}`} client={client} />
      <Panel
        icon={<IconClock />}
        title={t('status.history')}
        collapsible
        defaultCollapsed
        summary={t('clients.summary.history', { status: client.statusLabel ?? client.status ?? '—' })}
      >
        <StatusHistory entityType={CLIENT_ENTITY_TYPE} entityId={client.id} domain={CLIENT_STATUS_DOMAIN} />
      </Panel>
    </div>
  )
}
