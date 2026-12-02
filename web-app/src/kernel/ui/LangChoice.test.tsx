import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../i18n/i18n'
import { LangChoice, asLangCode, useLangChoice } from './LangChoice'

function Host({ def }: { def?: string | null }) {
  const lang = useLangChoice(def)
  return (
    <>
      <LangChoice id="l" label="Idioma" value={lang.value} onChange={lang.setChosen} />
      <output data-testid="req">{String(lang.request)}</output>
    </>
  )
}

describe('LangChoice', () => {
  beforeAll(() => setLang('es'))

  it('asLangCode solo acepta es y en', () => {
    expect(asLangCode(' EN ')).toBe('en')
    expect(asLangCode('fr')).toBeNull()
    expect(asLangCode(null)).toBeNull()
  })

  it('preselecciona el idioma por omisión y no manda nada hasta que lo cambian', async () => {
    const user = userEvent.setup()
    render(<Host def="en" />)
    const sel = screen.getByLabelText('Idioma') as HTMLSelectElement
    expect(sel.value).toBe('en')
    expect(screen.getByTestId('req')).toHaveTextContent('null')
    await user.selectOptions(sel, 'es')
    expect(screen.getByTestId('req')).toHaveTextContent('es')
  })

  it('sin idioma por omisión usa español', () => {
    render(<Host def={null} />)
    expect((screen.getByLabelText('Idioma') as HTMLSelectElement).value).toBe('es')
  })
})
