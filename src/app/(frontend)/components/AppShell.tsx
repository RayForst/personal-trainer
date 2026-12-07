'use client'

import React from 'react'
import { usePathname } from 'next/navigation'
import { useIsDesktop } from '@/lib/use-is-desktop'
import OperatorConsole from './Assistant/OperatorConsole'
import { Splitter, splitPaneStyle, useSplit } from './Splitter'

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
const ROWS_SPLIT = { storageKey: 'terminal:rows-split', defaultValue: 0.56, min: 0.25, max: 0.8 }

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const isDesktop = useIsDesktop()
  /** На странице входа ассистента нет — она занимает весь экран сама */
  const docked = pathname !== '/login'
  const split = useSplit(ROWS_SPLIT)

  if (!docked) return <main>{children}</main>

  return (
    <main className="app-shell">
      {/* Доли рядов действуют только на десктопе: на мобиле каркас — обычный блок */}
      <div className="app-shell__top" style={splitPaneStyle(split.value, 0)}>
        {children}
      </div>
      <Splitter
        split={split}
        orientation="rows"
        label="Граница между разделом и секретарём"
        className="app-shell__splitter"
      />
      {/* Нижний ряд: чат и лицо ассистента (.op-dock — display: contents,
          его панели — элементы этого ряда; между ними своя граница) */}
      <div className="app-shell__bottom" style={splitPaneStyle(split.value, 1)}>
        {isDesktop && <OperatorConsole mode="dock" />}
      </div>
    </main>
  )
}
