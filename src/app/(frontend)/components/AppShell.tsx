'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useIsDesktop } from '@/lib/use-is-desktop'
import OperatorConsole from './Assistant/OperatorConsole'

/**
 * Каркас терминала (десктоп): сверху — текущий раздел, снизу — ассистент
 * (чат + лицо), между ними перетаскиваемая граница.
 *
 * Каркас живёт в layout, поэтому при переходах между разделами меняется только
 * верхняя часть: ассистент не размонтируется — сессия, чат и звучащий ответ
 * переживают навигацию.
 *
 * Мобила: каркас «прозрачен» (обычный поток страницы), ассистент — выдвижная
 * панель из layout. Разметка рядов есть всегда и прячется через CSS, чтобы
 * раздел не прыгал по высоте после гидрации.
 */

/** Доля высоты верхнего ряда (раздел); остальное — ассистенту */
const SPLIT_KEY = 'terminal:rows-split'
const SPLIT_DEFAULT = 0.56
const SPLIT_MIN = 0.25
const SPLIT_MAX = 0.8
const SPLIT_KEY_STEP = 0.02
const clampSplit = (v: number) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, v))

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const isDesktop = useIsDesktop()
  /** На странице входа ассистента нет — она занимает весь экран сама */
  const docked = pathname !== '/login'

  // Граница рядов: тянется мышью/пальцем, стрелками с клавиатуры, двойной клик — сброс
  const [split, setSplit] = useState(SPLIT_DEFAULT)
  const [dragging, setDragging] = useState(false)
  const splitRef = useRef(SPLIT_DEFAULT)
  const topRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  /** Смещение точки захвата от центра границы — чтобы она не прыгала под курсор */
  const grabOffsetRef = useRef(0)

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(SPLIT_KEY))
      if (saved) {
        splitRef.current = clampSplit(saved)
        setSplit(splitRef.current)
      }
    } catch {
      /* приватный режим — живём с пропорцией по умолчанию */
    }
  }, [])

  const applySplit = useCallback((value: number, persist: boolean) => {
    const next = clampSplit(value)
    splitRef.current = next
    setSplit(next)
    if (!persist) return
    try {
      localStorage.setItem(SPLIT_KEY, next.toFixed(3))
    } catch {
      /* ignore */
    }
  }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    grabOffsetRef.current = e.clientY - (rect.top + rect.height / 2)
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    const top = topRef.current?.getBoundingClientRect().top
    const bottom = bottomRef.current?.getBoundingClientRect().bottom
    if (top === undefined || bottom === undefined) return
    // Ряды делят высоту без самой границы
    const handle = e.currentTarget.offsetHeight
    const available = bottom - top - handle
    if (available <= 0) return
    applySplit((e.clientY - grabOffsetRef.current - handle / 2 - top) / available, false)
  }

  const onPointerUp = () => {
    if (!dragging) return
    setDragging(false)
    applySplit(splitRef.current, true)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp') applySplit(splitRef.current - SPLIT_KEY_STEP, true)
    else if (e.key === 'ArrowDown') applySplit(splitRef.current + SPLIT_KEY_STEP, true)
    else if (e.key === 'Home') applySplit(SPLIT_MIN, true)
    else if (e.key === 'End') applySplit(SPLIT_MAX, true)
    else return
    e.preventDefault()
  }

  if (!docked) return <main>{children}</main>

  return (
    <main className="app-shell">
      {/* Доли рядов действуют только на десктопе: на мобиле каркас — обычный блок */}
      <div ref={topRef} className="app-shell__top" style={{ flex: `${split} 1 0%` }}>
        {children}
      </div>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Граница между разделом и секретарём"
        aria-valuemin={Math.round(SPLIT_MIN * 100)}
        aria-valuemax={Math.round(SPLIT_MAX * 100)}
        aria-valuenow={Math.round(split * 100)}
        tabIndex={0}
        title="Потяни, чтобы изменить пропорции · двойной клик — сброс"
        className={`row-splitter app-shell__splitter ${dragging ? 'is-dragging' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => applySplit(SPLIT_DEFAULT, true)}
        onKeyDown={onKeyDown}
      />
      {/* Нижний ряд: чат и лицо ассистента (.op-dock — display: contents,
          его панели — элементы этого ряда; доли заданы в styles.css) */}
      <div ref={bottomRef} className="app-shell__bottom" style={{ flex: `${1 - split} 1 0%` }}>
        {isDesktop && <OperatorConsole mode="dock" />}
      </div>
    </main>
  )
}
