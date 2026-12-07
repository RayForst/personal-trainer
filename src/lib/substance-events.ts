'use client'

import { useEffect, useRef } from 'react'

/**
 * «Вещества или отметки приёма изменились». Отдельно от общего
 * `terminal:data-changed`: то событие перезагружает шапку и историю тренировок,
 * а отметка приёма — частый клик, которому это не нужно. Слушает бейдж приёма
 * на визуализации тела — он виден одновременно с вкладкой «Вещества».
 */
const SUBSTANCES_CHANGED = 'substances:changed'

export function emitSubstancesChanged() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(SUBSTANCES_CHANGED))
}

export function useSubstancesChanged(callback: () => void) {
  const ref = useRef(callback)
  ref.current = callback
  useEffect(() => {
    const handler = () => ref.current()
    window.addEventListener(SUBSTANCES_CHANGED, handler)
    return () => window.removeEventListener(SUBSTANCES_CHANGED, handler)
  }, [])
}
