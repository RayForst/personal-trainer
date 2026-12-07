'use client'

import { useSyncExternalStore } from 'react'

/** Десктопная раскладка (lg+): фиксированная «приборная панель» вместо мобильного стека */
const DESKTOP_QUERY = '(min-width: 1024px)'

const subscribe = (onChange: () => void) => {
  const mq = window.matchMedia(DESKTOP_QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

/**
 * true на экранах lg+. На сервере и при гидрации — false, поэтому то, что
 * рендерится только на десктопе, появляется уже на клиенте.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  )
}
