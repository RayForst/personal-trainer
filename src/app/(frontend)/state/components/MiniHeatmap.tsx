'use client'

import React, { useEffect, useRef, useState } from 'react'
import type { Workout } from '@/payload-types'
import { getIntensityColor, getSkipBackgroundColor } from '../../components/WorkoutGrid'

/**
 * Сколько недель строим. На десктопе видны все 52 (год), на мобиле CSS
 * прячет первые 26 — остаётся полгода крупными ячейками
 * (см. .mini-heatmap-grid в styles.css). Одна разметка — без расхождений гидрации.
 */
const WEEKS = 52
/** Режим fill: меньше стольких недель не показываем, даже если места по высоте больше */
const MIN_FILL_WEEKS = 20
const GAP = 2

interface MiniHeatmapProps {
  /** История тренировок (грузит родитель — ей же питается панель дня) */
  workouts: Workout[]
  /** Выбранный день (YYYY-MM-DD) — подсвечивается */
  selectedDate?: string
  /** Клик по ячейке — выбрать день (без перехода) */
  onSelectDate: (date: string) => void
  /** «Открыть ↗» — переход к полной истории; без колбэка кнопки нет */
  onOpen?: () => void
  /** Подпись над сеткой */
  title?: string
  className?: string
  /**
   * Десктоп: занять свободную высоту колонки. Ячейки остаются квадратными и растут,
   * а не поместившиеся по ширине старые недели слева не показываются
   * (полный год со скроллом — на вкладке «История»).
   */
  fill?: boolean
}

/**
 * Компактная тепловая карта за год — обзор наверху вкладки «История» («Тело»).
 * Клик по ячейке выбирает день: его тренировки открываются рядом с полной сеткой.
 */
export default function MiniHeatmap({
  workouts,
  selectedDate,
  onSelectDate,
  onOpen,
  title = '// ИСТОРИЯ ТРЕНИРОВОК',
  className = '',
  fill = false,
}: MiniHeatmapProps) {
  // Режим fill: сколько недель помещается квадратами при текущей высоте тела сетки
  const bodyRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ weeks: number; gridHeight: number; minHeight: number } | null>(
    null,
  )
  useEffect(() => {
    const el = bodyRef.current
    if (!fill || !el) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const measure = () => {
      if (!desktop.matches) return setFit(null)
      const w = el.clientWidth
      const h = el.clientHeight
      if (w === 0) return
      // Высота года целиком квадратами — ниже неё тело не сжимается
      const natural = (w - (WEEKS - 1) * GAP) / WEEKS
      const minHeight = Math.ceil(natural * 7 + 6 * GAP)
      const cell = Math.max(natural, (h - 6 * GAP) / 7)
      const weeks =
        h <= minHeight + 1
          ? WEEKS
          : Math.max(MIN_FILL_WEEKS, Math.min(WEEKS, Math.floor((w + GAP) / (cell + GAP) + 0.02)))
      // Колонки делят ширину поровну — высоту берём от их ширины, чтобы вышли квадраты
      const colWidth = (w - (weeks - 1) * GAP) / weeks
      const gridHeight = Math.round(Math.min(Math.max(h, minHeight), colWidth * 7 + 6 * GAP))
      setFit((prev) =>
        prev &&
        prev.weeks === weeks &&
        prev.gridHeight === gridHeight &&
        prev.minHeight === minHeight
          ? prev
          : { weeks, gridHeight, minHeight },
      )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    desktop.addEventListener('change', measure)
    return () => {
      ro.disconnect()
      desktop.removeEventListener('change', measure)
    }
  }, [fill])
  const hiddenWeeks = fit ? WEEKS - fit.weeks : 0
  const columns = fit ? { gridTemplateColumns: `repeat(${fit.weeks}, minmax(0, 1fr))` } : undefined

  // Карта тренировок по датам (пропуски раскрываем на весь диапазон)
  const byDate = new Map<string, Workout[]>()
  workouts.forEach((w) => {
    const date = new Date(w.date).toISOString().split('T')[0]
    if (!byDate.has(date)) byDate.set(date, [])
    byDate.get(date)!.push(w)

    if (w.isSkip && w.skipEndDate && w.skipEndDate !== w.date) {
      const cur = new Date(w.date)
      const end = new Date(w.skipEndDate)
      while (cur <= end) {
        const d = cur.toISOString().split('T')[0]
        if (d !== date) {
          if (!byDate.has(d)) byDate.set(d, [])
          byDate.get(d)!.push({ ...w, date: d })
        }
        cur.setDate(cur.getDate() + 1)
      }
    }
  })

  // Последние WEEKS недель, день за днём.
  // Стартуем с ПОЛУДНЯ: при генерации от ночного времени перевод часов (DST)
  // схлопывал два соседних дня в одну UTC-дату → дубликат key (2026-03-29).
  const days: { date: string; ws: Workout[] }[] = []
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  for (let i = WEEKS * 7 - 1; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const ds = d.toISOString().split('T')[0]
    days.push({ date: ds, ws: byDate.get(ds) || [] })
  }

  // Подписи месяцев над колонками-неделями: у недели, в которую попало 1-е число.
  // Первая колонка (и первая видимая на мобиле, 26-я) подписывается всегда,
  // если следующий месяц не начинается вплотную — иначе подписи налезут.
  const monthLabel = (date: string) =>
    new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '')
  const weekStartsMonth = (w: number) =>
    days.slice(w * 7, w * 7 + 7).some((d) => d.date.endsWith('-01'))
  const months = Array.from({ length: WEEKS }, (_, w) => {
    const first = days[w * 7].date
    const monthDay = days.slice(w * 7, w * 7 + 7).find((d) => d.date.endsWith('-01'))
    if (monthDay) return { text: monthLabel(monthDay.date), mobileOnly: false }
    const isEdge = w === 0 || w === WEEKS / 2
    if (isEdge && !weekStartsMonth(w + 1) && !weekStartsMonth(w + 2)) {
      return { text: monthLabel(first), mobileOnly: w !== 0 }
    }
    return { text: '', mobileOnly: false }
  })

  return (
    <div
      className={`bg-white rounded-xl p-3 shadow-sm ${fill ? 'mini-heatmap--fill' : ''} ${className}`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="t-subtle-title">{title}</span>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="bg-transparent border-none p-0 text-[11px] text-gray-500 uppercase tracking-[0.15em] cursor-pointer hover:text-gray-800"
          >
            Открыть ↗
          </button>
        )}
      </div>
      <div className="mini-heatmap-months" aria-hidden="true" style={columns}>
        {months.map((m, w) => (
          <span
            key={w}
            className={m.mobileOnly ? 'mini-heatmap-month--mobile' : undefined}
            style={w < hiddenWeeks ? { display: 'none' } : undefined}
          >
            {m.text}
          </span>
        ))}
      </div>
      <div
        ref={bodyRef}
        className="mini-heatmap-body"
        style={fit ? { minHeight: fit.minHeight } : undefined}
      >
        <div
          className={`mini-heatmap-grid ${fit ? 'mini-heatmap-grid--fit' : ''}`}
          style={fit ? { ...columns, height: fit.gridHeight } : undefined}
        >
          {days.map((day, i) => (
            <div
              key={day.date}
              role="button"
              tabIndex={-1}
              title={day.date}
              aria-label={`Выбрать ${day.date}`}
              onClick={() => onSelectDate(day.date)}
              className={`mini-heatmap-cell aspect-square rounded-[2px] cursor-pointer ${
                day.date === selectedDate ? 'mini-heatmap-cell--selected' : ''
              }`}
              style={{
                display: i < hiddenWeeks * 7 ? 'none' : undefined,
                backgroundColor: day.ws.some((w) => !w.isSkip)
                  ? getIntensityColor(day.ws)
                  : getSkipBackgroundColor(day.ws),
              }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
