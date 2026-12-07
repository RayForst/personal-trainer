'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Перетаскиваемые границы каркаса: ряды (раздел / ассистент) и колонки
 * (визуализация / вкладки, чат / лицо секретаря).
 *
 * Как пользоваться: `const split = useSplit({...})`, панелям — `style={splitPaneStyle(split.value, 0|1)}`,
 * между ними — `<Splitter split={split} ... />`. Панели — соседние элементы самой
 * границы (previous / next sibling), отдельные ref не нужны.
 *
 * Надёжность (раньше граница «залипала» и «отщёлкивалась»):
 * - перетаскивание живёт в ref, а не в замыкании состояния;
 * - заканчивается по pointerup / pointercancel / lostpointercapture / blur окна
 *   и при движении без зажатой кнопки — «висячего» перетаскивания не бывает;
 * - двойного клика со сбросом нет: два быстрых захвата подряд его же и вызывали;
 * - после мыши фокус снимается, чтобы случайные Home / стрелки не двигали границу.
 */

export type SplitState = {
  value: number
  min: number
  max: number
  /** Задать долю первой панели (зажимается в [min, max]); persist — запомнить */
  set: (v: number, persist: boolean) => void
}

export function useSplit(opts: {
  storageKey: string
  defaultValue: number
  min: number
  max: number
}): SplitState {
  const { storageKey, defaultValue, min, max } = opts
  const [value, setValue] = useState(defaultValue)

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey))
      if (saved) setValue(Math.min(max, Math.max(min, saved)))
    } catch {
      /* приватный режим — живём с пропорцией по умолчанию */
    }
  }, [storageKey, min, max])

  const set = useCallback(
    (v: number, persist: boolean) => {
      const next = Math.min(max, Math.max(min, v))
      setValue(next)
      if (!persist) return
      try {
        localStorage.setItem(storageKey, next.toFixed(3))
      } catch {
        /* ignore */
      }
    },
    [storageKey, min, max],
  )

  return { value, min, max, set }
}

const flexOf = (v: number) => `${v} 1 0%`

/** Стиль панели: index 0 — первая (доля value), 1 — вторая (остаток) */
export function splitPaneStyle(value: number, index: 0 | 1): React.CSSProperties {
  return { flex: flexOf(index === 0 ? value : 1 - value) }
}

type Drag = { pointerId: number; startPos: number; startA: number; total: number; value: number }

export function Splitter({
  split,
  orientation,
  label,
  className = '',
}: {
  split: SplitState
  /** rows — граница между рядами (тянется по вертикали), cols — между колонками */
  orientation: 'rows' | 'cols'
  label: string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState(false)
  const rows = orientation === 'rows'
  const { value, min, max, set } = split

  const panes = () => {
    const el = ref.current
    const a = el?.previousElementSibling as HTMLElement | null
    const b = el?.nextElementSibling as HTMLElement | null
    return a && b ? { a, b } : null
  }

  const end = useCallback(() => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    setDragging(false)
    document.body.classList.remove('is-resizing-rows', 'is-resizing-cols')
    set(d.value, true)
    const el = ref.current
    if (el && document.activeElement === el) el.blur()
  }, [set])

  // Окно потеряло фокус посреди перетаскивания (alt-tab, системный диалог) — отпускаем
  useEffect(() => {
    if (!dragging) return
    window.addEventListener('blur', end)
    return () => window.removeEventListener('blur', end)
  }, [dragging, end])

  // Размонтирование посреди перетаскивания — не оставляем курсор на body
  useEffect(
    () => () => document.body.classList.remove('is-resizing-rows', 'is-resizing-cols'),
    [],
  )

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    const p = panes()
    if (!p) return
    e.preventDefault()
    const ra = p.a.getBoundingClientRect()
    const rb = p.b.getBoundingClientRect()
    const total = rows ? ra.height + rb.height : ra.width + rb.width
    if (total <= 0) return
    dragRef.current = {
      pointerId: e.pointerId,
      startPos: rows ? e.clientY : e.clientX,
      startA: rows ? ra.height : ra.width,
      total,
      value,
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* без захвата тоже работает, пока курсор над границей */
    }
    document.body.classList.add(rows ? 'is-resizing-rows' : 'is-resizing-cols')
    setDragging(true)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    // Кнопку отпустили, а pointerup потерялся — заканчиваем, а не тянем дальше
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      end()
      return
    }
    const pos = rows ? e.clientY : e.clientX
    const next = Math.min(max, Math.max(min, (d.startA + pos - d.startPos) / d.total))
    d.value = next
    // Во время перетаскивания пишем в DOM напрямую — без перерисовки тяжёлых
    // панелей (3D, чат) на каждый пиксель; в состояние — на отпускании
    const p = panes()
    if (p) {
      p.a.style.flex = flexOf(next)
      p.b.style.flex = flexOf(1 - next)
    }
    e.currentTarget.setAttribute('aria-valuenow', String(Math.round(next * 100)))
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 0.02
    const back = rows ? 'ArrowUp' : 'ArrowLeft'
    const fwd = rows ? 'ArrowDown' : 'ArrowRight'
    if (e.key === back) set(value - step, true)
    else if (e.key === fwd) set(value + step, true)
    else return
    e.preventDefault()
  }

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation={rows ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuemin={Math.round(min * 100)}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={Math.round(value * 100)}
      tabIndex={0}
      title="Потяни, чтобы изменить пропорции"
      className={`${rows ? 'row-splitter' : 'col-splitter'} ${dragging ? 'is-dragging' : ''} ${className}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
    />
  )
}
