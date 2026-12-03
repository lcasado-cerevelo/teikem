import { describe, expect, it } from 'vitest'
import { fileNameFromDisposition } from './integrationsApi'

describe('fileNameFromDisposition', () => {
  it('lee filename simple, con comillas y filename* codificado', () => {
    expect(fileNameFromDisposition('attachment; filename=integrations-inbox.csv; filename*=UTF-8\'\'integrations-inbox.csv')).toBe('integrations-inbox.csv')
    expect(fileNameFromDisposition('attachment; filename="bandeja-integraciones.csv"')).toBe('bandeja-integraciones.csv')
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''actividad%20ma%C3%B1ana.csv")).toBe('actividad mañana.csv')
  })
  it('sin encabezado devuelve null', () => {
    expect(fileNameFromDisposition(null)).toBeNull()
    expect(fileNameFromDisposition('inline')).toBeNull()
  })
})
