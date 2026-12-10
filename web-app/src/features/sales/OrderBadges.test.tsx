// Lote 260 — el distintivo «Pago más flexible» junto a «Cambió la forma de pago» (la lista no trae el motivo: el título genérico; la ficha sí).
import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../../kernel/i18n/i18n'
import { OrderBadges } from './OrderBadges'

describe('OrderBadges — Lote 260', () => {
  beforeAll(() => setLang('es'))

  it('paymentLoosened pinta «Pago más flexible»; con el motivo, el título lo dice', () => {
    const { unmount } = render(<OrderBadges info={{ paymentChanged: true, paymentLoosened: true }} />)
    expect(screen.getByText('Cambió la forma de pago')).toBeInTheDocument()
    expect(screen.getByText('Pago distinto')).toHaveAttribute('title', 'La forma de pago es distinta de la del cliente: la escogió alguien con el permiso «Cambiar términos de pago», con un motivo.')
    unmount()
    render(<OrderBadges info={{ paymentLoosened: true, paymentChangeNote: 'Cliente de 10 años' }} />)
    expect(screen.getByText('Pago distinto')).toHaveAttribute('title', 'La forma de pago es distinta de la del cliente. Motivo: Cliente de 10 años')
  })

  it('sin la marca no pinta el distintivo (y sin ninguna marca no pinta nada)', () => {
    const { container } = render(<OrderBadges info={{ paymentLoosened: false }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('en inglés', () => {
    setLang('en')
    render(<OrderBadges info={{ paymentLoosened: true }} />)
    expect(screen.getByText('Different payment')).toBeInTheDocument()
    setLang('es')
  })
})
