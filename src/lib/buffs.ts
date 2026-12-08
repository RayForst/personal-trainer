import type { Workout } from '@/payload-types'
import { displayExerciseName, exerciseGroupKey, type ExerciseType } from '@/lib/exercises'

/**
 * Баффы — «каждый день лучше, чем вчера».
 *
 * Оператор получает бафф на 72 часа — как временный эффект в RPG — если:
 *  - в упражнении получилось лучше, чем в ПРОШЛЫЙ раз (предыдущая сессия
 *    этого же упражнения);
 *  - упражнение новое: первая запись в истории или возврат к нему после
 *    перерыва дольше NEW_EXERCISE_GAP_DAYS.
 *
 * Главная цифра баффа — ОБЩИЙ прогресс за сессию (сумма по всем подходам:
 * тоннаж, повторы, время). Лучший подход — в деталях; в заголовок он попадает,
 * только если общий итог не вырос, а лучший подход — да.
 */

/** Сколько живёт бафф после записи с прогрессом */
export const BUFF_TTL_MS = 72 * 60 * 60 * 1000

/**
 * Не делал упражнение больше стольких дней — значит, на то была причина,
 * и возврат к нему считается новым упражнением.
 */
export const NEW_EXERCISE_GAP_DAYS = 20

/** Характеристика персонажа, которую «качает» бафф — по типу упражнения */
export type BuffStat = 'str' | 'end' | 'agi' | 'hp'

export const BUFF_STAT_LABEL: Record<BuffStat, { short: string; full: string }> = {
  str: { short: 'СИЛ', full: 'Сила' },
  end: { short: 'ВЫН', full: 'Выносливость' },
  agi: { short: 'ЛОВ', full: 'Ловкость' },
  hp: { short: 'ЗДР', full: 'Здоровье' },
}

export const STAT_BY_TYPE: Record<ExerciseType, BuffStat> = {
  strength: 'str',
  cardio: 'end',
  technique: 'agi',
  lfk: 'hp',
}

export type BuffKind =
  // общий итог сессии
  | 'volume' // тоннаж (вес × повторы)
  | 'totalReps' // всего повторов
  | 'duration' // суммарное время
  | 'distance' // дистанция
  // лучший подход
  | 'weight' // макс. вес в подходе
  | 'topReps' // повторы в подходе с макс. весом
  | 'maxReps' // макс. повторов за подход
  | 'hold' // лучшее время подхода
  | 'pace' // темп (сек/км), меньше — лучше

export interface BuffProgress {
  kind: BuffKind
  /** Значение метрики в прошлой сессии */
  from: number
  /** Значение метрики в сессии с прогрессом */
  to: number
}

/** Строка деталей: «Тоннаж: 1 620 кг → 1 755 кг» */
export interface BuffDetail {
  label: string
  /** null — сравнивать не с чем (новое упражнение или метрики раньше не было) */
  from: string | null
  to: string
}

export interface Buff {
  /** Ключ упражнения (exerciseGroupKey) — один бафф на упражнение */
  key: string
  exerciseName: string
  exerciseType: ExerciseType
  stat: BuffStat
  /** Новое упражнение: первая запись или перерыв дольше NEW_EXERCISE_GAP_DAYS */
  isNew: boolean
  /** Главная метрика прогресса; null — у нового упражнения */
  progress: BuffProgress | null
  /** Метрики, в которых результат лучше ВСЕХ прошлых сессий */
  records: BuffKind[]
  isRecord: boolean
  /** Общий итог и лучший подход — для раскрытого баффа */
  details: BuffDetail[]
  /** День сессии (YYYY-MM-DD) */
  day: string
  /** День прошлой сессии; null — если это первая запись упражнения */
  prevDay: string | null
  startedAt: number
  expiresAt: number
  /** Группы мышц упражнения из справочника (по убыванию вклада) */
  muscleGroups: string[]
}

/** Сессия = все подходы упражнения за один день */
interface Session {
  day: string
  /** Момент, от которого отсчитываются 72 часа */
  anchor: number
  type: ExerciseType
  name: string
  muscleGroups: string[]
  maxWeight: number
  /** Макс. повторов в подходе с максимальным весом */
  topReps: number
  volume: number
  maxReps: number
  totalReps: number
  /** Секунды */
  maxDuration: number
  totalDuration: number
  distance: number
}

interface Check {
  kind: BuffKind
  value: (s: Session) => number
  lowerIsBetter?: boolean
  /** Сравнимы ли две сессии по этой метрике (по умолчанию — да) */
  applies?: (cur: Session, prev: Session) => boolean
  /** Своя проверка рекорда; по умолчанию — простое сравнение значений */
  beats?: (cur: Session, prior: Session) => boolean
}

const pace = (s: Session) => s.totalDuration / s.distance
const noDistance = (cur: Session, prev: Session) => cur.distance === 0 && prev.distance === 0

const REPS_TIME_CHECKS: Check[] = [
  { kind: 'totalReps', value: (s) => s.totalReps },
  { kind: 'duration', value: (s) => s.totalDuration },
  { kind: 'maxReps', value: (s) => s.maxReps },
  { kind: 'hold', value: (s) => s.maxDuration },
]

/**
 * Проверки по типам. Побеждает первая сработавшая, поэтому сначала идёт
 * общий итог сессии, потом — лучший подход.
 */
const CHECKS: Record<ExerciseType, Check[]> = {
  strength: [
    {
      kind: 'volume',
      value: (s) => s.volume,
      applies: (cur, prev) => cur.volume > 0 && prev.volume > 0,
    },
    {
      // Без отягощения (подтягивания, отжимания) тоннажа нет — считаем повторы
      kind: 'totalReps',
      value: (s) => s.totalReps,
      applies: (cur, prev) => cur.maxWeight === 0 && prev.maxWeight === 0,
    },
    { kind: 'weight', value: (s) => s.maxWeight },
    {
      // Тот же макс. вес, но больше повторов в лучшем подходе
      kind: 'topReps',
      value: (s) => s.topReps,
      applies: (cur, prev) => cur.maxWeight === prev.maxWeight,
      beats: (cur, p) =>
        p.maxWeight < cur.maxWeight || (p.maxWeight === cur.maxWeight && p.topReps < cur.topReps),
    },
  ],
  cardio: [
    { kind: 'distance', value: (s) => s.distance, applies: (_, prev) => prev.distance > 0 },
    // Без дистанции (вис, планка на время) дольше = лучше
    { kind: 'duration', value: (s) => s.totalDuration, applies: noDistance },
    {
      // Та же дистанция быстрее
      kind: 'pace',
      value: pace,
      lowerIsBetter: true,
      applies: (cur, prev) =>
        cur.distance > 0 &&
        cur.distance === prev.distance &&
        cur.totalDuration > 0 &&
        prev.totalDuration > 0,
      // Рекорд: никто из прошлых не шёл столько же (или дальше) в таком же темпе
      beats: (cur, p) =>
        !(p.distance >= cur.distance && p.totalDuration > 0 && pace(p) <= pace(cur)),
    },
    { kind: 'hold', value: (s) => s.maxDuration, applies: noDistance },
  ],
  technique: REPS_TIME_CHECKS,
  lfk: REPS_TIME_CHECKS,
}

function better(check: Check, cur: Session, prev: Session): boolean {
  if (check.applies && !check.applies(cur, prev)) return false
  const a = check.value(cur)
  const b = check.value(prev)
  return check.lowerIsBetter ? a < b : a > b
}

function beats(check: Check, cur: Session, prior: Session): boolean {
  if (check.beats) return check.beats(cur, prior)
  const a = check.value(cur)
  const b = check.value(prior)
  return check.lowerIsBetter ? a < b : a > b
}

/** Число из текстового поля подхода («7,5» тоже понимаем) */
function num(value: string | null | undefined): number {
  if (!value) return 0
  const n = parseFloat(value.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Время подхода в секундах. Те же правила, что в графиках и статистике дня:
 * «мм:сс» / «чч:мм:сс» / число (≤300 — секунды, иначе минуты).
 */
export function durationSeconds(raw: string | null | undefined): number {
  if (!raw) return 0
  const str = raw.trim()
  if (str.includes(':')) {
    const parts = str.split(':').map(Number)
    if (parts.some((p) => Number.isNaN(p))) return 0
    if (parts.length === 2) return parts[0] * 60 + parts[1]
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return 0
  }
  const n = parseFloat(str)
  if (Number.isNaN(n) || n <= 0) return 0
  return n <= 300 ? n : n * 60
}

const pad = (n: number) => String(n).padStart(2, '0')

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Момент начала баффа. Дата тренировки — только день, без времени, поэтому:
 * записали в день тренировки → берём время записи (createdAt);
 * внесли задним числом → полдень дня тренировки.
 */
function workoutAnchor(workout: Workout, day: string): number {
  const created = new Date(workout.createdAt)
  if (!Number.isNaN(created.getTime()) && localDayKey(created) === day) return created.getTime()
  return new Date(`${day}T12:00:00`).getTime()
}

function muscleGroupNames(entry: NonNullable<Workout['exercises']>[number]): string[] {
  const ref = entry.exercise
  if (!ref || typeof ref !== 'object') return []
  return [...(ref.muscleGroups || [])]
    .sort((a, b) => b.contribution - a.contribution)
    .map((g) => (typeof g.muscleGroup === 'object' ? g.muscleGroup.name : null))
    .filter((name): name is string => !!name)
}

/** Сколько календарных дней между двумя днями YYYY-MM-DD */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / (24 * 60 * 60 * 1000))
}

/** Есть ли в сессии цифры, которые можно сравнивать */
function isMeasurable(s: Session): boolean {
  return s.maxWeight > 0 || s.maxReps > 0 || s.totalDuration > 0 || s.distance > 0
}

/** История каждого упражнения: сессии по дням, от старых к новым */
function buildSessions(workouts: Workout[]): Map<string, Session[]> {
  const byExercise = new Map<string, Map<string, Session>>()

  workouts.forEach((workout) => {
    if (workout.isSkip) return
    const day = new Date(workout.date).toISOString().split('T')[0]
    const anchor = workoutAnchor(workout, day)

    workout.exercises?.forEach((entry) => {
      const key = exerciseGroupKey(entry)
      if (!byExercise.has(key)) byExercise.set(key, new Map())
      const days = byExercise.get(key)!

      let session = days.get(day)
      if (!session) {
        session = {
          day,
          anchor,
          type: entry.exerciseType,
          name: displayExerciseName(entry).trim(),
          muscleGroups: muscleGroupNames(entry),
          maxWeight: 0,
          topReps: 0,
          volume: 0,
          maxReps: 0,
          totalReps: 0,
          maxDuration: 0,
          totalDuration: 0,
          distance: 0,
        }
        days.set(day, session)
      }
      const s = session
      s.anchor = Math.max(s.anchor, anchor)

      entry.sets?.forEach((set) => {
        const weight = num(set.weight)
        const reps = Math.floor(num(set.reps))
        const seconds = durationSeconds(set.duration)

        if (weight > 0 || reps > 0) {
          if (weight > s.maxWeight) {
            s.maxWeight = weight
            s.topReps = reps
          } else if (weight === s.maxWeight) {
            s.topReps = Math.max(s.topReps, reps)
          }
          s.volume += weight * reps
          s.maxReps = Math.max(s.maxReps, reps)
          s.totalReps += reps
        }
        s.maxDuration = Math.max(s.maxDuration, seconds)
        s.totalDuration += seconds
        s.distance += num(set.distance)
      })
    })
  })

  const result = new Map<string, Session[]>()
  byExercise.forEach((days, key) => {
    const sessions = Array.from(days.values()).sort((a, b) => a.day.localeCompare(b.day))
    // Суммы дробных значений: гасим шум плавающей точки, иначе 0.1 + 0.2 «лучше» 0.3
    sessions.forEach((s) => {
      s.volume = Math.round(s.volume * 100) / 100
      s.distance = Math.round(s.distance * 1000) / 1000
    })
    result.set(key, sessions)
  })
  return result
}

/**
 * Активные баффы на момент `asOf`: упражнения, в которых за последние 72 часа
 * получилось лучше, чем в предыдущий раз, и новые упражнения.
 * Рекорды — первыми, дальше свежие.
 */
export function computeBuffs(workouts: Workout[], asOf: number = Date.now()): Buff[] {
  const buffs: Buff[] = []

  buildSessions(workouts).forEach((sessions, key) => {
    // От новых к старым: берём самую свежую сессию, заслужившую бафф
    for (let i = sessions.length - 1; i >= 0; i--) {
      const cur = sessions[i]
      if (cur.anchor > asOf) continue
      if (asOf - cur.anchor >= BUFF_TTL_MS) break

      const base = {
        key,
        exerciseName: cur.name,
        exerciseType: cur.type,
        stat: STAT_BY_TYPE[cur.type],
        day: cur.day,
        startedAt: cur.anchor,
        expiresAt: cur.anchor + BUFF_TTL_MS,
      }

      const priors = sessions.slice(0, i).filter((p) => p.type === cur.type && isMeasurable(p))
      const prev = priors[priors.length - 1]
      const passed = prev ? CHECKS[cur.type].filter((check) => better(check, cur, prev)) : []

      if (prev && passed.length > 0) {
        const check = passed[0]
        const records = passed
          .filter((c) => priors.every((p) => beats(c, cur, p)))
          .map((c) => c.kind)

        buffs.push({
          ...base,
          isNew: false,
          progress: { kind: check.kind, from: check.value(prev), to: check.value(cur) },
          records,
          isRecord: records.length > 0,
          details: sessionDetails(cur, prev),
          prevDay: prev.day,
          muscleGroups: cur.muscleGroups.length ? cur.muscleGroups : prev.muscleGroups,
        })
        break
      }

      // Прогресса нет, но упражнение новое: первая запись или давно не делал
      const last = sessions[i - 1]
      if (!last || daysBetween(last.day, cur.day) > NEW_EXERCISE_GAP_DAYS) {
        buffs.push({
          ...base,
          isNew: true,
          progress: null,
          records: [],
          isRecord: false,
          details: sessionDetails(cur, null),
          prevDay: last ? last.day : null,
          muscleGroups: cur.muscleGroups,
        })
        break
      }
    }
  })

  return buffs.sort(
    (a, b) =>
      Number(b.isRecord) - Number(a.isRecord) ||
      b.startedAt - a.startedAt ||
      a.exerciseName.localeCompare(b.exerciseName, 'ru'),
  )
}

/**
 * На какой момент считать баффы для выбранного на экране дня:
 * сегодня (или будущее) — «сейчас», прошедший день — конец того дня.
 */
export function buffsAsOf(selectedDate: string, now: number): { asOf: number; live: boolean } {
  const utcToday = new Date(now).toISOString().split('T')[0]
  if (selectedDate >= utcToday) return { asOf: now, live: true }
  const endOfDay = new Date(`${selectedDate}T23:59:59.999`).getTime()
  if (Number.isNaN(endOfDay) || endOfDay >= now) return { asOf: now, live: true }
  return { asOf: endOfDay, live: false }
}

// ---------- Форматирование ----------

const BUFF_KIND_LABEL: Record<BuffKind, string> = {
  volume: 'Тоннаж',
  totalReps: 'Всего повторов',
  duration: 'Общее время',
  distance: 'Дистанция',
  weight: 'Макс. вес',
  topReps: 'Повторы с макс. весом',
  maxReps: 'Макс. повторов за подход',
  hold: 'Лучший подход',
  pace: 'Темп',
}

export function buffKindLabel(kind: BuffKind): string {
  return BUFF_KIND_LABEL[kind]
}

const formatNumber = (n: number) =>
  (Math.round(n * 100) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 })

function formatSeconds(total: number): string {
  const seconds = Math.round(total)
  if (seconds < 60) return `${seconds} с`
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`
}

/** Значение метрики с единицей: «85 кг», «12 повт.», «1:30», «5:40/км» */
export function formatBuffValue(kind: BuffKind, value: number): string {
  switch (kind) {
    case 'weight':
    case 'volume':
      return `${formatNumber(value)} кг`
    case 'topReps':
    case 'maxReps':
    case 'totalReps':
      return `${formatNumber(value)} повт.`
    case 'hold':
    case 'duration':
      return formatSeconds(value)
    case 'distance':
      return `${formatNumber(value)} км`
    case 'pace':
      return `${formatSeconds(value)}/км`
  }
}

/** Главная цифра баффа: «+135 кг», «+16 с», «−0:12/км»; у нового упражнения — «НОВОЕ» */
export function formatBuffDelta(buff: Pick<Buff, 'progress'>): string {
  if (!buff.progress) return 'НОВОЕ'
  const { kind, from, to } = buff.progress
  const sign = kind === 'pace' ? '−' : '+'
  return `${sign}${formatBuffValue(kind, Math.abs(to - from))}`
}

/** Остаток действия: «68ч», «43м» */
export function formatBuffTimeLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60000))
  if (minutes >= 60) return `${Math.ceil(minutes / 60)}ч`
  return `${minutes}м`
}

/** Лучший подход сессии: «45 кг × 12», «15 повт.», «0:45» */
function bestSetText(s: Session): string | null {
  if (s.type === 'cardio') {
    return s.distance === 0 && s.maxDuration > 0 ? formatSeconds(s.maxDuration) : null
  }
  if (s.maxWeight > 0) return `${formatNumber(s.maxWeight)} кг × ${s.topReps}`
  if (s.maxReps > 0) return formatBuffValue('maxReps', s.maxReps)
  if (s.maxDuration > 0) return formatSeconds(s.maxDuration)
  return null
}

/** Строки деталей: общий итог сессии, затем лучший подход */
function sessionDetails(cur: Session, prev: Session | null): BuffDetail[] {
  const details: BuffDetail[] = []
  const add = (label: string, to: string | null, from: string | null) => {
    if (!to) return
    // Один подход: «лучший» повторяет общий итог — не дублируем
    if (details.some((d) => d.to === to && d.from === from)) return
    details.push({ label, from, to })
  }
  const total = (kind: BuffKind, value: (s: Session) => number) => {
    const to = value(cur)
    if (!(to > 0)) return
    const from = prev ? value(prev) : 0
    add(buffKindLabel(kind), formatBuffValue(kind, to), from > 0 ? formatBuffValue(kind, from) : null)
  }

  if (cur.type === 'cardio') {
    total('distance', (s) => s.distance)
    total('duration', (s) => s.totalDuration)
    if (cur.distance > 0) total('pace', (s) => (s.distance > 0 ? pace(s) : 0))
  } else {
    total('volume', (s) => s.volume)
    total('totalReps', (s) => s.totalReps)
    if (cur.type !== 'strength') total('duration', (s) => s.totalDuration)
  }
  add('Лучший подход', bestSetText(cur), prev ? bestSetText(prev) : null)

  return details
}

// ---------- Динамика упражнения в конкретный день ----------

export type SessionTrendStatus = 'up' | 'down' | 'same' | 'new'

/** Как упражнение в этот день выглядит на фоне прошлого раза */
export interface SessionTrend {
  status: SessionTrendStatus
  /** Короткая метка: «+135 кг», «−2 повт.», «=», «НОВОЕ» */
  label: string
  /** Лучше всех прошлых сессий хотя бы по одной метрике */
  isRecord: boolean
  /** Подсказка: «Тоннаж: 1 620 кг → 1 755 кг (было 02.12)» */
  title: string
}

const shortDay = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`

function signedDelta(kind: BuffKind, from: number, to: number): string {
  const diff = to - from
  // У темпа меньше — лучше, поэтому знак показываем как есть
  const sign = diff > 0 ? '+' : '−'
  return `${sign}${formatBuffValue(kind, Math.abs(diff))}`
}

/**
 * Динамика каждого упражнения дня `day` (YYYY-MM-DD, как у даты тренировки
 * в UTC) по сравнению с прошлой сессией этого же упражнения.
 * Ключ — exerciseGroupKey. Логика сравнения та же, что у баффов.
 */
export function sessionTrends(workouts: Workout[], day: string): Map<string, SessionTrend> {
  const trends = new Map<string, SessionTrend>()

  buildSessions(workouts).forEach((sessions, key) => {
    const i = sessions.findIndex((s) => s.day === day)
    if (i === -1) return
    const cur = sessions[i]
    if (!isMeasurable(cur)) return

    const priors = sessions.slice(0, i).filter((p) => p.type === cur.type && isMeasurable(p))
    const prev = priors[priors.length - 1]
    if (!prev) {
      trends.set(key, { status: 'new', label: 'НОВОЕ', isRecord: false, title: 'Первая запись' })
      return
    }

    const checks = CHECKS[cur.type]
    const was = `(было ${shortDay(prev.day)})`
    const describe = (check: Check) =>
      `${buffKindLabel(check.kind)}: ${formatBuffValue(check.kind, check.value(prev))} → ${formatBuffValue(check.kind, check.value(cur))} ${was}`

    const passed = checks.filter((check) => better(check, cur, prev))
    if (passed.length > 0) {
      const check = passed[0]
      const isRecord = passed.some((c) => priors.every((p) => beats(c, cur, p)))
      trends.set(key, {
        status: 'up',
        label: signedDelta(check.kind, check.value(prev), check.value(cur)),
        isRecord,
        title: describe(check),
      })
      return
    }

    // Не лучше ни в чём: хуже по главной сравнимой метрике или так же
    const main = checks.find((c) => !c.applies || c.applies(cur, prev))
    const worse = checks.find((c) => better(c, prev, cur))
    if (worse && main) {
      const a = main.value(prev)
      const b = main.value(cur)
      trends.set(key, {
        status: a === b ? 'same' : 'down',
        label: a === b ? '=' : signedDelta(main.kind, a, b),
        isRecord: false,
        title: describe(main),
      })
      return
    }
    trends.set(key, {
      status: 'same',
      label: '=',
      isRecord: false,
      title: main ? describe(main) : `Как в прошлый раз ${was}`,
    })
  })

  return trends
}
