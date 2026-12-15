// Campo de fecha del portal en el teléfono (regla del dueño de FECHAS, 2026-12-11): ícono de calendario, tocar el campo vacío lo abre, escoger un día y quitar la fecha.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { useState } from 'react'

import { setLang } from '../i18n/i18n'
import { todayIso } from './calendarGrid'
import { DateInput } from './DateInput'

beforeEach(() => setLang('es'))

function Harness({ initial = '', min }: { initial?: string; min?: string }) {
  const [v, setV] = useState(initial)
  return <DateInput value={v} onChange={setV} accessibilityLabel="Fecha requerida" min={min} testID="d" />
}

describe('DateInput (teléfono)', () => {
  it('el ícono abre el calendario y tocar un día pone la fecha', async () => {
    await render(<Harness />)
    expect(screen.queryByTestId('d-picker')).toBeNull()
    await fireEvent.press(screen.getByLabelText('Abrir el calendario: Fecha requerida'))
    expect(screen.getByTestId('d-picker')).toBeTruthy()
    const today = todayIso()
    await fireEvent.press(screen.getByTestId(`d-picker-day-${today}`))
    expect(screen.queryByTestId('d-picker')).toBeNull()
    expect(screen.getByTestId('d').props.value).toBe(today)
  })

  it('tocar el campo VACÍO abre el calendario; con fecha escrita, no (se corrige a mano)', async () => {
    await render(<Harness />)
    await fireEvent(screen.getByTestId('d'), 'pressIn')
    expect(screen.getByTestId('d-picker')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('d-picker-cancel'))
    expect(screen.queryByTestId('d-picker')).toBeNull()
    await fireEvent.changeText(screen.getByTestId('d'), '20271231')
    expect(screen.getByTestId('d').props.value).toBe('2027-12-31')
    await fireEvent(screen.getByTestId('d'), 'pressIn')
    expect(screen.queryByTestId('d-picker')).toBeNull()
  })

  it('abre en el mes de la fecha escrita; los días antes del mínimo no se pueden tocar; «Quitar fecha» la vacía', async () => {
    await render(<Harness initial="2027-03-09" min="2027-03-05" />)
    await fireEvent.press(screen.getByTestId('d-calendar'))
    expect(screen.getByTestId('d-picker-title').props.children).toBe('Marzo 2027')
    expect(screen.getByTestId('d-picker-day-2027-03-04').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }))
    await fireEvent.press(screen.getByTestId('d-picker-next'))
    expect(screen.getByTestId('d-picker-title').props.children).toBe('Abril 2027')
    await fireEvent.press(screen.getByTestId('d-picker-clear'))
    expect(screen.getByTestId('d').props.value).toBe('')
  })
})
