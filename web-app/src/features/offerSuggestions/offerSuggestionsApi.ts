// 2026-12-23 — hooks de «Sugerencias de ofertas» (`/api/v1/offer-suggestions`, todo con sales.pricelist y el módulo SALES_ORDERS). La lista viene completa (hasta 200 por
// tipo): los filtros de la pantalla son locales. Descartar, restaurar y cambiar los criterios vuelven a pedirla; crear la oferta también refresca la lista de ofertas.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import type { components } from '../../kernel/api/schema'
import { offerKeys } from '../warehouse/offerApi'

type S = components['schemas']
export type OfferSuggestionDto = S['OfferSuggestionDto']
export type OfferSuggestionReasonDto = S['OfferSuggestionReasonDto']
export type OfferSuggestionListDto = S['OfferSuggestionListDto']
export type OfferSuggestionCategoryDto = S['OfferSuggestionCategoryDto']
export type OfferSuggestionFlopDto = S['OfferSuggestionFlopDto']
export type OfferSuggestionDismissedDto = S['OfferSuggestionDismissedDto']
export type OfferSuggestionSettingsDto = S['OfferSuggestionSettingsDto']
export type OfferSuggestionSettingsRequest = S['OfferSuggestionSettingsRequest']
export type OfferSuggestionDismissRequest = S['OfferSuggestionDismissRequest']
export type OfferSuggestionCreateOfferRequest = S['OfferSuggestionCreateOfferRequest']

const ROOT = '/api/v1/offer-suggestions'
export const suggestionKeys = {
  all: [ROOT] as const,
  list: [ROOT, 'list'] as const,
  settings: [ROOT, 'settings'] as const,
  dismissed: [ROOT, 'dismissed'] as const,
}

export function useOfferSuggestions() {
  return useQuery({ queryKey: suggestionKeys.list, queryFn: () => unwrap(api.GET('/api/v1/offer-suggestions')), meta: { handleAccessDenied: false } })
}

export function useSuggestionSettings() {
  return useQuery({ queryKey: suggestionKeys.settings, queryFn: () => unwrap(api.GET('/api/v1/offer-suggestions/settings')), meta: { handleAccessDenied: false } })
}

export function useDismissedSuggestions() {
  return useQuery({ queryKey: suggestionKeys.dismissed, queryFn: () => unwrap(api.GET('/api/v1/offer-suggestions/dismissed')), meta: { handleAccessDenied: false } })
}

export function useSuggestionActions() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: suggestionKeys.all })
  return {
    saveSettings: useMutation({ mutationFn: (body: OfferSuggestionSettingsRequest) => unwrap(api.PUT('/api/v1/offer-suggestions/settings', { body })), onSuccess: refresh }),
    dismiss: useMutation({ mutationFn: (body: OfferSuggestionDismissRequest) => unwrap(api.POST('/api/v1/offer-suggestions/dismiss', { body })), onSuccess: refresh }),
    restore: useMutation({ mutationFn: (ids: number[]) => unwrap(api.POST('/api/v1/offer-suggestions/restore', { body: { ids } })), onSuccess: refresh }),
    createOffer: useMutation({
      mutationFn: (body: OfferSuggestionCreateOfferRequest) => unwrap(api.POST('/api/v1/offer-suggestions/create-offer', { body })),
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: offerKeys.list })
        void refresh()
      },
    }),
  }
}
