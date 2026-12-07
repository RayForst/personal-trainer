'use client'

import { useEffect, useRef } from 'react'

/**
 * Шина «данные терминала изменились». Ассистент (консоль оператора) пишет
 * записи мимо форм страниц, поэтому после каждой записи он кидает это событие,
 * а страницы перезагружают свои списки — без общего стора и без reload.
 */
export const TERMINAL_DATA_CHANGED = 'terminal:data-changed'

export interface TerminalDataChangedDetail {
  /** slug'и коллекций, которые были затронуты (пусто = «что-то изменилось») */
  collections?: string[]
}

export function emitTerminalDataChanged(detail: TerminalDataChangedDetail = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<TerminalDataChangedDetail>(TERMINAL_DATA_CHANGED, { detail }))
}

/**
 * Подписка на изменения. Колбэк хранится в ref, чтобы подписка не
 * пересоздавалась на каждом рендере и не требовала useCallback у вызывающего.
 */
export function useTerminalDataChanged(callback: (detail: TerminalDataChangedDetail) => void) {
  const ref = useRef(callback)
  ref.current = callback
  useEffect(() => {
    const handler = (e: Event) => {
      ref.current((e as CustomEvent<TerminalDataChangedDetail>).detail ?? {})
    }
    window.addEventListener(TERMINAL_DATA_CHANGED, handler)
    return () => window.removeEventListener(TERMINAL_DATA_CHANGED, handler)
  }, [])
}
