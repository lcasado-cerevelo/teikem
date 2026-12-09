// Lote 264 — «despacho por orden» activo en esta parte de la pantalla (Ajustes → Operación → Modo de despacho = ORDER). Lo pone el tablero de despacho alrededor de
// las listas de «Recolección y empaque» para que las piezas de siempre escondan lo que en ese modo se hace en otro programa (Empacar, Unir al envío) y despachen sin la
// pregunta de después (`SalesDispatchFlow skipNext`). Fuera del tablero vale false: todo queda como siempre (modo por lotes).
import { createContext, useContext } from 'react'

export const OrderDispatchContext = createContext(false)

/** true dentro del tablero de despacho por orden. */
export function useOrderDispatch(): boolean {
  return useContext(OrderDispatchContext)
}
