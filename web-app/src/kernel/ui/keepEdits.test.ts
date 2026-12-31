import { act, renderHook } from '@testing-library/react'
import { useForm } from 'react-hook-form'
import { describe, expect, it } from 'vitest'
import { changedPaths, keepEditsWhileSaving } from './keepEdits'

describe('changedPaths', () => {
  it('nombra solo lo que cambió, también dentro de listas y objetos', () => {
    expect(changedPaths({ a: 1, b: '' }, { a: 1, b: '' })).toEqual([])
    expect(changedPaths({ a: 1, b: 'x' }, { a: 2, b: 'x' })).toEqual(['a'])
    expect(changedPaths({ levels: [{ h: 1, w: null }, { h: 2, w: null }] }, { levels: [{ h: 1, w: null }, { h: 2, w: 30 }] })).toEqual(['levels.1.w'])
  })
  it('una lista que cambió de largo va entera', () => {
    expect(changedPaths({ rows: [1, 2] }, { rows: [1] })).toEqual(['rows'])
  })
})

describe('keepEditsWhileSaving', () => {
  const setup = () =>
    renderHook(() => {
      const form = useForm({ defaultValues: { title: 'A', endDate: '2027-10-26' } })
      return { form, dirty: form.formState.isDirty }
    })

  it('sin cambios durante el guardado: queda lo guardado y sin nada pendiente', () => {
    const { result } = setup()
    act(() => result.current.form.setValue('title', ' B ', { shouldDirty: true }))
    act(() => keepEditsWhileSaving(result.current.form)({ title: 'B', endDate: '2027-10-26' }))
    expect(result.current.form.getValues()).toEqual({ title: 'B', endDate: '2027-10-26' })
    expect(result.current.dirty).toBe(false)
  })

  it('lo cambiado después de enviar se conserva y queda pendiente de guardar', () => {
    const { result } = setup()
    act(() => result.current.form.setValue('title', 'B', { shouldDirty: true }))
    const settle = keepEditsWhileSaving(result.current.form)
    act(() => result.current.form.setValue('endDate', '', { shouldDirty: true }))
    act(() => settle({ title: 'B', endDate: '2027-10-26' }))
    expect(result.current.form.getValues()).toEqual({ title: 'B', endDate: '' })
    expect(result.current.dirty).toBe(true)
  })
})
