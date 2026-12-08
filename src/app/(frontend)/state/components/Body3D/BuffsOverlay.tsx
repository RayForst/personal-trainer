'use client'

import React, { useEffect, useMemo, useState } from 'react'
import type { Workout } from '@/payload-types'
import {
  BUFF_STAT_LABEL,
  BUFF_TTL_MS,
  buffKindLabel,
  buffsAsOf,
  computeBuffs,
  formatBuffDelta,
  formatBuffTimeLeft,
} from '@/lib/buffs'
import IntakeBadges from './IntakeBadges'

/** Сколько баффов видно, пока список свёрнут */
const MAX_COLLAPSED = 5

interface BuffsOverlayProps {
  /** История тренировок (грузит StatePage) */
  workouts: Workout[]
  /** Выбранный день (YYYY-MM-DD): сегодня — баффы «сейчас», прошлое — на конец того дня */
  date: string
}

const formatDay = (day: string, withYear = false) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    ...(withYear && { year: 'numeric' }),
  })

/**
 * Баффы оператора поверх 3D-тела — «каждый день лучше, чем вчера»:
 * упражнения, в которых за последние 72 часа получилось лучше прошлого раза,
 * и новые упражнения. Свёрнутый бафф — только характеристика и прирост,
 * чтобы не закрывать тело; клик раскрывает детали.
 */
export default function BuffsOverlay({ workouts, date }: BuffsOverlayProps) {
  // «Сейчас» тикает раз в минуту — таймеры убывают без перезагрузки
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])

  const { asOf, live } = buffsAsOf(date, now)
  const buffs = useMemo(() => computeBuffs(workouts, asOf), [workouts, asOf])

  const [openKey, setOpenKey] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  // История ещё не загружена — не мигаем пустым состоянием баффов
  const historyReady = workouts.length > 0

  const visible = showAll ? buffs : buffs.slice(0, MAX_COLLAPSED)
  const hiddenCount = buffs.length - visible.length

  return (
    <>
      {buffs.length > 0 && (
        <div
          className={`buff-aura ${buffs.some((b) => b.isRecord) ? 'buff-aura--record' : ''}`}
          aria-hidden
        />
      )}

      <div className="buff-panel absolute left-3 top-3 z-10 flex flex-col items-start gap-1 pointer-events-none">
        {/* Приём веществ за выбранный день — такими же плашками, над баффами */}
        <IntakeBadges date={date} />

        {!historyReady ? null : buffs.length === 0 ? (
          live && (
            <div className="buff-panel__empty">72ч без прогресса. Стань лучше, чем вчера.</div>
          )
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col items-start gap-1 pointer-events-auto">
            {visible.map((buff) => {
              const open = openKey === buff.key
              const left = buff.expiresAt - asOf
              const stat = BUFF_STAT_LABEL[buff.stat]
              return (
                <li key={buff.key}>
                  <button
                    type="button"
                    onClick={() => setOpenKey(open ? null : buff.key)}
                    aria-expanded={open}
                    className={`buff-chip ${
                      buff.isRecord ? 'buff-chip--record' : buff.stat === 'agi' ? 'buff-chip--agi' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="buff-chip__stat" title={stat.full}>
                        {stat.short}
                      </span>
                      <span className="buff-chip__delta">{formatBuffDelta(buff)}</span>
                    </span>

                    {open && (
                      <span className="buff-chip__details">
                        <span className="buff-chip__name">
                          {buff.isRecord && '★ '}
                          {buff.exerciseName}
                        </span>
                        {buff.details.map((detail) => (
                          <span key={detail.label}>
                            {detail.label}: {detail.from && `${detail.from} → `}
                            {detail.to}
                          </span>
                        ))}
                        <span>
                          {formatDay(buff.day)}
                          {buff.isNew
                            ? buff.prevDay
                              ? ` · не делал с ${formatDay(buff.prevDay, buff.prevDay.slice(0, 4) !== buff.day.slice(0, 4))}`
                              : ' · первая запись'
                            : ` против ${formatDay(buff.prevDay!)}`}
                          {buff.muscleGroups.length > 0 &&
                            ` · ${buff.muscleGroups.slice(0, 3).join(', ')}`}
                        </span>
                        {buff.isRecord && (
                          <span>
                            ★ Личный рекорд: {buff.records.map(buffKindLabel).join(', ').toLowerCase()}
                          </span>
                        )}
                        <span>Осталось {formatBuffTimeLeft(left)}</span>
                      </span>
                    )}

                    {/* Полоска действия: убывает от 72ч к нулю */}
                    <span
                      className="buff-chip__bar"
                      style={{ width: `${Math.max(0, Math.min(100, (left / BUFF_TTL_MS) * 100))}%` }}
                      aria-hidden
                    />
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {buffs.length > MAX_COLLAPSED && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="buff-panel__more pointer-events-auto"
          >
            {showAll ? '▲ Свернуть' : `▼ Ещё ${hiddenCount}`}
          </button>
        )}
      </div>
    </>
  )
}
