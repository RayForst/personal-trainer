import type { Program, Workout } from '@/payload-types'
import { getExerciseRefId } from '@/lib/exercises'
import { durationSeconds } from '@/lib/buffs'

/**
 * Программа подготовки — расчёт прогресса по реальным тренировкам.
 *
 * Правила зачёта (одни на весь проект, менять здесь):
 *  - Позиция сверяется с записями тренировок, ПРИВЯЗАННЫМИ к тому же упражнению
 *    справочника (`workouts.exercises[].exercise`). Записи без привязки не видны.
 *  - Тренировка «попала в цель», если в ней набралось нужное число подходов,
 *    каждый из которых не меньше целевого значения (повторы / секунды / метры).
 *    Диапазон «15–25» засчитывается по нижней границе.
 *  - «На каждую ногу / в каждую сторону» — только подпись: один записанный
 *    подход считается выполненным на обе стороны.
 *  - Если у позиции задан вес, подход идёт в зачёт только с весом не меньше
 *    целевого (для тренажёров с противовесом вес не задаём — там меньше = тяжелее).
 *  - Позиция без объёма (уровни со сложностью) засчитывается по факту любой
 *    записи упражнения в тренировке.
 *  - Позиция зачтена, когда таких тренировок набралось `sessionsRequired`,
 *    либо она отмечена вручную.
 *  - Уровень открыт, когда зачтены все предыдущие уровни и получен допуск
 *    (если он задан). Тест уровни не блокирует.
 */

export type ProgramStage = NonNullable<Program['stages']>[number]
export type ProgramItem = NonNullable<ProgramStage['items']>[number]

export type TargetMetric = 'reps' | 'seconds' | 'meters' | 'any'
export type ItemStatus = 'done' | 'progress' | 'todo'
export type StageStatus = 'done' | 'active' | 'locked'

export interface ItemProgress {
  status: ItemStatus
  /** Зачтено ручной отметкой, а не тренировками */
  manual: boolean
  /** В скольких тренировках выполнен целевой объём */
  hits: number
  required: number
  /** 0..1 — для полоски прогресса */
  pct: number
  /** Сколько тренировок вообще содержат это упражнение */
  attempts: number
  /** Лучшая попытка: подходов «в цель» и лучшее значение подхода */
  best: { sets: number; value: number } | null
  lastDate: string | null
  /** Дата тренировки, на которой набрался зачёт */
  doneDate: string | null
}

export interface StageProgress {
  status: StageStatus
  done: number
  total: number
  pct: number
  /** Почему уровень закрыт (для подписи) */
  lockReason: string | null
  items: ItemProgress[]
}

export interface ProgramProgress {
  stages: StageProgress[]
  done: number
  total: number
  pct: number
  /** Индекс этапа, над которым сейчас идёт работа (первый открытый незакрытый уровень) */
  currentStage: number | null
}

export function targetMetric(item: ProgramItem): TargetMetric {
  if (item.seconds) return 'seconds'
  if (item.reps) return 'reps'
  if (item.meters) return 'meters'
  return 'any'
}

const EACH_LABEL: Record<NonNullable<ProgramItem['each']>, string> = {
  leg: 'на каждую ногу',
  direction: 'в каждую сторону',
}

const range = (min: number, max?: number | null) => (max && max > min ? `${min}–${max}` : `${min}`)

/** Целевой объём строкой: «3 × 30 сек», «15–25 повт.», «15 м», «10 на каждую ногу» */
export function formatTarget(item: ProgramItem): string {
  const sets = item.sets && item.sets > 1 ? `${item.sets} × ` : ''
  const each = item.each ? ` ${EACH_LABEL[item.each]}` : ''
  switch (targetMetric(item)) {
    case 'seconds':
      return `${sets}${range(item.seconds!, item.secondsMax)} сек${each}`
    case 'reps':
      return `${sets}${range(item.reps!, item.repsMax)}${sets || each ? '' : ' повт.'}${each}${
        item.weight ? ` · ${item.weight} кг` : ''
      }`
    case 'meters':
      return `${sets}${item.meters} м${each}`
    default:
      return 'по факту выполнения'
  }
}

/** Значение в единицах цели: «12 повт.», «30 сек», «15 м» */
export function formatValue(metric: TargetMetric, value: number): string {
  const n = Math.round(value * 10) / 10
  if (metric === 'seconds') return `${n} сек`
  if (metric === 'meters') return `${n} м`
  if (metric === 'reps') return `${n} повт.`
  return `${n}`
}

type WorkoutSet = NonNullable<NonNullable<Workout['exercises']>[number]['sets']>[number]

const num = (raw: string | null | undefined): number => {
  if (!raw) return 0
  const n = parseFloat(raw.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function setValue(metric: TargetMetric, set: WorkoutSet, item: ProgramItem): number {
  if (metric === 'seconds') return durationSeconds(set.duration)
  if (metric === 'reps') {
    const reps = num(set.reps)
    if (!item.weight) return reps
    const weight = num(set.weight)
    if (weight >= item.weight) return reps
    // Вес меньше целевого: подход «в цель» не идёт, но приближение видно
    return Math.min(reps, item.reps! - 1) * (weight / item.weight)
  }
  // Дистанция в тренировке хранится в километрах
  if (metric === 'meters') return num(set.distance) * 1000
  return set.reps || set.duration || set.distance ? 1 : 0
}

/**
 * Подходы «ровно по цели» — ими заполняется запись в тренировке, когда
 * упражнение отмечают прямо из программы. Формат полей — как в форме тренировки.
 */
export function targetSets(item: ProgramItem): Array<{
  reps?: string
  weight?: string
  duration?: string
  distance?: string
}> {
  const metric = targetMetric(item)
  const one =
    metric === 'seconds'
      ? { duration: String(item.seconds) }
      : metric === 'reps'
        ? { reps: String(item.reps), ...(item.weight ? { weight: String(item.weight) } : {}) }
        : metric === 'meters'
          ? { distance: String(item.meters! / 1000) }
          : {}
  return Array.from({ length: metric === 'any' ? 1 : Math.max(1, item.sets || 1) }, () => ({ ...one }))
}

/** Одно упражнение в одной тренировке (подходы всех его записей за тренировку) */
interface Session {
  date: string
  sets: WorkoutSet[]
}

/** id упражнения → его сессии по возрастанию даты */
export type SessionIndex = Map<string, Session[]>

export function indexWorkouts(workouts: Workout[]): SessionIndex {
  const index: SessionIndex = new Map()
  const sorted = [...workouts]
    .filter((w) => !w.isSkip)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  for (const w of sorted) {
    const perExercise = new Map<string, WorkoutSet[]>()
    for (const entry of w.exercises || []) {
      const id = getExerciseRefId(entry.exercise)
      if (!id) continue
      const sets = perExercise.get(id) ?? []
      sets.push(...(entry.sets || []))
      perExercise.set(id, sets)
    }
    for (const [id, sets] of perExercise) {
      const list = index.get(id) ?? []
      list.push({ date: String(w.date).slice(0, 10), sets })
      index.set(id, list)
    }
  }
  return index
}

export function evaluateItem(
  item: ProgramItem,
  index: SessionIndex,
  sessionsRequired: number,
): ItemProgress {
  const required = Math.max(1, Math.round(sessionsRequired || 1))
  const metric = targetMetric(item)
  const target = metric === 'seconds' ? item.seconds! : metric === 'reps' ? item.reps! : metric === 'meters' ? item.meters! : 1
  const needSets = metric === 'any' ? 1 : Math.max(1, item.sets || 1)
  const exerciseId = getExerciseRefId(item.exercise)
  const sessions = (exerciseId && index.get(exerciseId)) || []

  let hits = 0
  let doneDate: string | null = null
  let best: ItemProgress['best'] = null
  let bestPartial = 0

  for (const s of sessions) {
    const values = s.sets.map((set) => setValue(metric, set, item)).sort((a, b) => b - a)
    const qualifying = values.filter((v) => v >= target).length
    // Лучший подход показываем как есть, без поправки на недобор веса
    const top = Math.max(0, ...s.sets.map((set) => setValue(metric, set, { ...item, weight: null })))
    // Для «по факту» достаточно самой записи упражнения, даже без подходов
    const hit = metric === 'any' ? true : qualifying >= needSets
    if (hit) {
      hits++
      if (hits === required) doneDate = s.date
    } else {
      // Насколько близко: лучшие needSets подходов относительно цели
      const partial =
        values.slice(0, needSets).reduce((sum, v) => sum + Math.min(v, target) / target, 0) / needSets
      bestPartial = Math.max(bestPartial, partial)
    }
    if (!best || qualifying > best.sets || (qualifying === best.sets && top > best.value)) {
      best = { sets: qualifying, value: top }
    }
  }

  const manual = !!item.doneManually && hits < required
  const done = hits >= required || manual
  const pct = done ? 1 : Math.min(0.99, (hits + Math.min(bestPartial, 0.99)) / required)

  return {
    status: done ? 'done' : sessions.length > 0 ? 'progress' : 'todo',
    manual,
    hits,
    required,
    pct,
    attempts: sessions.length,
    best,
    lastDate: sessions.length ? sessions[sessions.length - 1].date : null,
    doneDate,
  }
}

export function evaluateProgram(program: Program, index: SessionIndex): ProgramProgress {
  let earlierLevelsDone = true
  let currentStage: number | null = null
  let done = 0
  let total = 0

  const stages = (program.stages || []).map((stage, i): StageProgress => {
    const items = (stage.items || []).map((item) => evaluateItem(item, index, program.sessionsRequired))
    const stageDone = items.filter((p) => p.status === 'done').length
    const complete = items.length > 0 && stageDone === items.length
    const pct = items.length ? items.reduce((s, p) => s + p.pct, 0) / items.length : 0
    done += stageDone
    total += items.length

    let status: StageStatus = complete ? 'done' : 'active'
    let lockReason: string | null = null
    if (stage.kind === 'level') {
      if (!complete) {
        if (!earlierLevelsDone) {
          status = 'locked'
          lockReason = 'Откроется после предыдущего уровня'
        } else if (stage.gate && !stage.gateCleared) {
          status = 'locked'
          lockReason = `Нужен допуск: ${stage.gate}`
        } else if (currentStage === null) {
          currentStage = i
        }
      }
      earlierLevelsDone = earlierLevelsDone && complete
    }
    return { status, done: stageDone, total: items.length, pct, lockReason, items }
  })

  return { stages, done, total, pct: total ? done / total : 0, currentStage }
}

/** id всех упражнений программы (для выборки тренировок) */
export function programExerciseIds(program: Program): string[] {
  const ids = new Set<string>()
  for (const stage of program.stages || []) {
    for (const item of stage.items || []) {
      const id = getExerciseRefId(item.exercise)
      if (id) ids.add(id)
    }
  }
  return [...ids]
}

/** Плитка «заблокирована», если закрыт её уровень и она ещё не зачтена */
export type TileState = 'done' | 'progress' | 'todo' | 'locked'

export const tileState = (stage: StageProgress, item: ItemProgress): TileState =>
  item.status === 'done' ? 'done' : stage.status === 'locked' ? 'locked' : item.status

export const TILE_STATE_LABEL: Record<TileState, string> = {
  done: 'выполнено',
  progress: 'в процессе',
  todo: 'не начато',
  locked: 'заблокировано',
}

/** Короткие подписи этапов: «ТЕСТ» / «УР. 3» */
export function stageTags(stages: ProgramStage[]): string[] {
  let level = 0
  return stages.map((s) => (s.kind === 'test' ? 'ТЕСТ' : `УР. ${++level}`))
}
