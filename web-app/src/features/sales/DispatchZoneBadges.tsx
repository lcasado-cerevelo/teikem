// Lote 263 — distintivos de despacho de una orden de venta: zona, nivel (con su hora de corte en la ficha), «Sale hoy» / «Sale {fecha}» y «Entró después del corte».
// Los usan la lista (columna «Zona y día») y la ficha de la orden. Colores del tema (Chip), sin envolver cada chip; el grupo sí envuelve a 360 px.
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Chip } from '../../kernel/ui'
import { dispatchDayOf, type DispatchZoneInfo } from './dispatchZoneRules'

const SHORT_DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }

/** Solo el día: «Sale hoy» / «Sale jue, 10 dic» y «Entró después del corte». Nada si la orden no está solicitada ni despachada en parte. */
export function DispatchDayBadges({ info }: { info: DispatchZoneInfo }) {
  const t = useT()
  const f = useFormat()
  const day = dispatchDayOf(info, f.today())
  if (!day) return null
  const dateText = day.date ? f.dateLong(day.date, SHORT_DAY) : ''
  return (
    <>
      {day.kind === 'today' ? (
        <Chip tone="deliv" title={day.late && day.date ? t('salesZone.day.lateHelp', { date: f.date(day.date) }) : t('salesZone.day.todayHelp')}>
          {t('salesZone.day.today')}
        </Chip>
      ) : (
        <Chip tone="disp" title={t('salesZone.day.laterHelp')}>
          {t('salesZone.day.later', { date: dateText })}
        </Chip>
      )}
      {info.afterCutoff && (
        <Chip tone="warn" title={t('salesZone.day.afterCutoffHelp')}>
          {t('salesZone.day.afterCutoff')}
        </Chip>
      )}
    </>
  )
}

/**
 * Zona y nivel más el día. Lista: un chip «ZONA · NIVEL» (solo llegan los códigos) y, sin zona ni día, la raya. Ficha (`detail`): la zona con su nombre (o «Sin zona»),
 * el nivel con su hora de corte y «Forzada por el cliente», cada uno con su color.
 */
export function DispatchZoneBadges({ info, detail = false }: { info: DispatchZoneInfo; detail?: boolean }) {
  const t = useT()
  const f = useFormat()
  const zone = info.dispatchZoneCode?.trim()
  const level = info.zoneGroupCode?.trim()
  const cutoff = info.zoneGroupCutoffTime ? f.timeOfDay(info.zoneGroupCutoffTime) : null
  // en la lista, una orden sin zona ni día (borrador sin zona, despachada, cancelada) no pinta nada: solo la raya (menos ruido en compañías sin zonas)
  if (!detail && !zone && !dispatchDayOf(info, f.today())) return <span className="szn-none">—</span>
  // en la lista zona y nivel van en un solo chip («Z-SUR · ISLA») para que la fila no crezca; en la ficha, cada uno con su color
  if (!detail)
    return (
      <span className="szn-badges">
        {zone && (
          <Chip tone="neutral" title={level ? t('salesZone.zoneLevelHelp') : t('salesZone.zoneHelp')}>
            {level ? `${zone} · ${level}` : zone}
          </Chip>
        )}
        <DispatchDayBadges info={info} />
      </span>
    )
  return (
    <span className="szn-badges">
      {zone ? (
        <Chip tone="neutral" title={t('salesZone.zoneHelp')}>
          {info.dispatchZoneName ? `${zone} · ${info.dispatchZoneName}` : zone}
        </Chip>
      ) : (
        <Chip tone="cap" title={t('salesZone.noZoneHelp')}>
          {t('salesZone.noZone')}
        </Chip>
      )}
      {level && (
        <Chip tone="wh" title={t('salesZone.levelHelp')}>
          {cutoff ? t('salesZone.levelCutoff', { level, time: cutoff }) : t('salesZone.levelNoCutoff', { level })}
        </Chip>
      )}
      {zone && info.dispatchZoneForced && (
        <Chip tone="cod" title={t('salesZone.forcedHelp')}>
          {t('salesZone.forced')}
        </Chip>
      )}
      <DispatchDayBadges info={info} />
    </span>
  )
}
