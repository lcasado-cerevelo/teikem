// Ayudante para las listas del kit (`DataTable`) sin buscador, como la de Roles: se pagina de 25 en 25 y en una base con muchos roles (los que dejan los
// humos y los demás recorridos) lo sembrado puede caer en otra página.
import type { Locator, Page } from '@playwright/test'

/** Pone «Filas por página» en su valor más alto (100) para ver toda la lista de una vez; con pocas filas no estorba. */
export async function showMostRows(page: Page, scope: Page | Locator = page) {
  const size = scope.locator('.dt-size select').first()
  await size.selectOption('100')
}
