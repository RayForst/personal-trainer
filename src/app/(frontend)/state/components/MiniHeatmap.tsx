'use client'

import React from 'react'
import type { Workout } from '@/payload-types'
import { getIntensityColor, getSkipBackgroundColor } from '../../components/WorkoutGrid'

/**
 * Сколько недель строим. На десктопе видны все 52 (год), на мобиле CSS
 * прячет первые 26 — остаётся полгода крупными ячейками
 * (см. .mini-heatmap-grid в styles.css). Одна разметка — без расхождений гидрации.
 */
const WEEKS = 52

interface MiniHeatmapProps {
  /** История тренировок (грузит родитель — ей же питается панель дня) */
  workouts: Workout[]
  /** Выбранный день (YYYY-MM-DD) — подсвечивается */
  selectedDate?: string
  /** Клик по ячейке — выбрать день (без перехода) */
  onSelectDate: (date: string) => void
  /** «Открыть ↗» — полноценная вкладка «История» */
  onOpen: () => void
  className?: string
}

/**
 * Компактная тепловая карта для главного экрана «Тело».
 * Клик по ячейке выбирает день: его тренировки показываются в панели
 * «Моё состояние» на этой же странице.
 */
export default function MiniHeatmap({
  workouts,
  selectedDate,
  onSelectDate,
  onOpen,
  className = '',
}: MiniHeatmapProps) {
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

  return (
    <div className={`bg-white rounded-xl p-3 shadow-sm ${className}`}>
      <div className="flex items-center justify-between mb-2">
        <span className="t-subtle-title">{'// ИСТОРИЯ ТРЕНИРОВОК'}</span>
        <button
          type="button"
          onClick={onOpen}
          className="bg-transparent border-none p-0 text-[11px] text-gray-500 uppercase tracking-[0.15em] cursor-pointer hover:text-gray-800"
        >
          Открыть ↗
        </button>
      </div>
      <div className="mini-heatmap-grid">
        {days.map((day) => (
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
              backgroundColor: day.ws.some((w) => !w.isSkip)
                ? getIntensityColor(day.ws)
                : getSkipBackgroundColor(day.ws),
            }}
          />
        ))}
      </div>
    </div>
  )
}
