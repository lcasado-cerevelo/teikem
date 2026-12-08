// Lote 258 — la hora de ahora que se refresca sola (cuenta atrás «Vence en…» de las solicitudes de autorización). Cada 30 s por omisión: los textos van al minuto.
import { useEffect, useState } from 'react'

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}
