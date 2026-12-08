'use client'

import React, { useMemo } from 'react'
import type { Workout } from '@/payload-types'
import { BUFF_STAT_LABEL } from '@/lib/buffs'
import { computeCharacter, XP_PER_SET } from '@/lib/character'

interface CharacterStatsProps {
  /** Вся история тренировок (грузит StatePage) */
  workouts: Workout[]
  /** Выбранный день (YYYY-MM-DD): уровни — на его конец, прирост — за него */
  date: string
}

/**
 * Характеристики персонажа — колонкой слева от сводки дня: строка на
 * характеристику (полоска до следующего уровня, опыт за выбранный день, уровень). Правила — в src/lib/character.ts.
 */
export default function CharacterStats({ workouts, date }: CharacterStatsProps) {
  const stats = useMemo(() => computeCharacter(workouts, date), [workouts, date])

  return (
    <div className="char-stats" aria-label="Характеристики персонажа">
      {stats.map((s) => {
        const label = BUFF_STAT_LABEL[s.stat]
        return (
          <div
            key={s.stat}
            className={`char-stat char-stat--${s.stat} ${s.gained > 0 ? 'char-stat--active' : ''}`}
            title={`${label.full}, уровень ${s.level}: ${s.intoLevel} из ${s.levelSize} опыта. Подход = ${XP_PER_SET} опыта`}
          >
            <span className="char-stat__tag">{label.short}</span>
            <span className="char-stat__name">{label.full}</span>
            <span className="char-stat__bar" aria-hidden>
              <span style={{ width: `${(s.intoLevel / s.levelSize) * 100}%` }} />
            </span>
            {s.gained > 0 && <span className="char-stat__gain">+{s.gained}</span>}
            <span className="char-stat__level">
              {s.leveledUp && <span className="char-stat__up">▲</span>}
              {s.level}
            </span>
          </div>
        )
      })}
    </div>
  )
}
