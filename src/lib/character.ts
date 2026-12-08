import type { Workout } from '@/payload-types'
import { isExerciseType } from '@/lib/exercises'
import { STAT_BY_TYPE, type BuffStat } from '@/lib/buffs'

/**
 * Характеристики персонажа — как в RPG: качаются тренировками.
 *
 * Правила (менять здесь):
 *  - Характеристика определяется типом упражнения (та же привязка, что у баффов):
 *    силовое → СИЛ, кардио → ВЫН, техника → ЛОВ, ЛФК → ЗДР.
 *  - Каждый записанный подход (с повторами, временем или дистанцией) = 10 опыта.
 *  - Уровень N начинается с 50·N·(N−1) опыта: 2-й — 100, 3-й — 300, 4-й — 600…
 *    Каждый следующий уровень дороже предыдущего на 100.
 *  - Ничего не хранится: уровни пересчитываются из истории тренировок.
 */

export const XP_PER_SET = 10

export const CHARACTER_STATS: BuffStat[] = ['str', 'end', 'agi', 'hp']

export interface StatLevel {
  stat: BuffStat
  /** Весь набранный опыт на конец выбранного дня */
  xp: number
  level: number
  /** Опыт внутри текущего уровня и сколько нужно на следующий */
  intoLevel: number
  levelSize: number
  /** Опыт, заработанный в выбранный день */
  gained: number
  /** Поднялся ли уровень в выбранный день */
  leveledUp: boolean
}

/** Опыт, с которого начинается уровень n (n ≥ 1) */
export const xpForLevel = (n: number) => 50 * n * (n - 1)

export function levelForXp(xp: number): number {
  // n² − n − xp/50 ≤ 0  →  n = ⌊(1 + √(1 + 4·xp/50)) / 2⌋
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * xp) / 50)) / 2))
}

type WorkoutExercise = NonNullable<Workout['exercises']>[number]

/** Во что и сколько опыта даёт одна запись упражнения; null — тип не распознан или пусто */
export function exerciseXp(ex: WorkoutExercise): { stat: BuffStat; xp: number } | null {
  if (!isExerciseType(ex.exerciseType)) return null
  const sets = (ex.sets || []).filter((s) => s.reps || s.duration || s.distance).length
  if (sets === 0) return null
  return { stat: STAT_BY_TYPE[ex.exerciseType], xp: sets * XP_PER_SET }
}

const dayOf = (date: string) => new Date(date).toISOString().split('T')[0]

/** Характеристики на конец дня `date` (YYYY-MM-DD) и прирост за этот день */
export function computeCharacter(workouts: Workout[], date: string): StatLevel[] {
  const total: Record<BuffStat, number> = { str: 0, end: 0, agi: 0, hp: 0 }
  const gained: Record<BuffStat, number> = { str: 0, end: 0, agi: 0, hp: 0 }

  for (const w of workouts) {
    if (w.isSkip) continue
    const day = dayOf(w.date)
    if (day > date) continue
    for (const ex of w.exercises || []) {
      const earned = exerciseXp(ex)
      if (!earned) continue
      total[earned.stat] += earned.xp
      if (day === date) gained[earned.stat] += earned.xp
    }
  }

  return CHARACTER_STATS.map((stat) => {
    const xp = total[stat]
    const level = levelForXp(xp)
    const base = xpForLevel(level)
    return {
      stat,
      xp,
      level,
      intoLevel: xp - base,
      levelSize: xpForLevel(level + 1) - base,
      gained: gained[stat],
      leveledUp: gained[stat] > 0 && levelForXp(xp - gained[stat]) < level,
    }
  })
}
