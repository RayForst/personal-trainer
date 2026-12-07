import type { Payload } from 'payload'
import type { Program, Substance, Workout } from '@/payload-types'
import { evaluateProgram, indexWorkouts } from '@/lib/programs'
import { dayKeyToStored } from '@/lib/substances'

/**
 * «Глаза» секретаря: факты из данных терминала, по которым она радуется
 * успехам и сама начинает разговор. Никаких вызовов модели — только чтение
 * базы и подсчёт, поэтому это дёшево и предсказуемо.
 *
 *  - workoutHighlights — что особенного в только что записанной тренировке
 *    (личные рекорды, какая по счёту за неделю, перерыв до неё);
 *  - buildBriefing — сводка дня: уходит модели в первое сообщение сессии и
 *    превращается в приветствие без участия модели.
 */

type WorkoutExercise = NonNullable<Workout['exercises']>[number]

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е')

const dayOf = (iso: string | null | undefined): string | null => (iso ? String(iso).slice(0, 10) : null)

function num(v: string | null | undefined): number | null {
  if (!v) return null
  const n = parseFloat(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** «мм:сс» или «чч:мм:сс» → секунды */
function seconds(v: string | null | undefined): number | null {
  if (!v) return null
  const parts = String(v).split(':').map((p) => Number(p))
  if (parts.some((p) => !Number.isFinite(p))) return null
  return parts.reduce((acc, p) => acc * 60 + p, 0)
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Понедельник недели, в которую попадает день */
function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  const shift = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - shift)
  return d.toISOString().slice(0, 10)
}

export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return many
  if (b === 1) return one
  if (b >= 2 && b <= 4) return few
  return many
}

const exerciseKey = (e: WorkoutExercise): string => {
  const id = typeof e.exercise === 'string' ? e.exercise : e.exercise?.id
  return id ? `id:${id}` : `name:${norm(e.name)}`
}

interface Best {
  weight: number | null
  reps: number | null
  seconds: number | null
}

function bestOf(e: WorkoutExercise): Best {
  const best: Best = { weight: null, reps: null, seconds: null }
  for (const s of e.sets || []) {
    const w = num(s.weight)
    const r = num(s.reps)
    const t = seconds(s.duration)
    if (w != null && (best.weight == null || w > best.weight)) best.weight = w
    if (r != null && (best.reps == null || r > best.reps)) best.reps = r
    if (t != null && (best.seconds == null || t > best.seconds)) best.seconds = t
  }
  return best
}

const fmtSeconds = (s: number) =>
  s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} сек`

async function allWorkouts(payload: Payload): Promise<Workout[]> {
  const res = await payload.find({
    collection: 'workouts',
    where: { isSkip: { not_equals: true } },
    sort: '-date',
    pagination: false,
    depth: 0,
  })
  return res.docs as Workout[]
}

export interface WorkoutHighlights {
  /** Личные рекорды словами: «жим лёжа — рекорд веса: 85 кг, было 80» */
  records: string[]
  /** Упражнения, которых раньше в истории не было */
  first_time: string[]
  /** Какая это тренировка за календарную неделю (с понедельника) */
  workouts_this_week: number
  /** Дней с предыдущей тренировки; null — она первая */
  days_since_previous: number | null
  total_workouts: number
}

/** Что особенного в тренировке относительно всей прежней истории */
export async function workoutHighlights(payload: Payload, workout: Workout): Promise<WorkoutHighlights> {
  const all = await allWorkouts(payload)
  const day = dayOf(workout.date) ?? ''
  const others = all.filter((w) => w.id !== workout.id)

  // Лучшее по каждому упражнению до этой тренировки
  const history = new Map<string, Best>()
  for (const w of others) {
    for (const e of w.exercises || []) {
      const key = exerciseKey(e)
      const b = bestOf(e)
      const cur = history.get(key) ?? { weight: null, reps: null, seconds: null }
      history.set(key, {
        weight: b.weight != null && (cur.weight == null || b.weight > cur.weight) ? b.weight : cur.weight,
        reps: b.reps != null && (cur.reps == null || b.reps > cur.reps) ? b.reps : cur.reps,
        seconds: b.seconds != null && (cur.seconds == null || b.seconds > cur.seconds) ? b.seconds : cur.seconds,
      })
    }
  }

  const records: string[] = []
  const firstTime: string[] = []
  for (const e of workout.exercises || []) {
    const prev = history.get(exerciseKey(e))
    if (!prev) {
      firstTime.push(e.name)
      continue
    }
    const now = bestOf(e)
    if (e.exerciseType === 'strength') {
      if (now.weight != null && prev.weight != null && now.weight > prev.weight) {
        records.push(`${e.name} — рекорд веса: ${now.weight} кг, было ${prev.weight}`)
      } else if (now.weight == null && now.reps != null && prev.reps != null && prev.weight == null && now.reps > prev.reps) {
        records.push(`${e.name} — рекорд повторов: ${now.reps}, было ${prev.reps}`)
      }
      continue
    }
    if (now.seconds != null && prev.seconds != null && now.seconds > prev.seconds) {
      records.push(`${e.name} — рекорд по времени: ${fmtSeconds(now.seconds)}, было ${fmtSeconds(prev.seconds)}`)
    } else if (now.reps != null && prev.reps != null && now.reps > prev.reps) {
      records.push(`${e.name} — рекорд повторов: ${now.reps}, было ${prev.reps}`)
    }
  }

  const start = weekStart(day)
  const days = new Set(all.map((w) => dayOf(w.date)).filter((d): d is string => !!d))
  const thisWeek = [...days].filter((d) => d >= start && d <= day).length
  const previous = [...days].filter((d) => d < day).sort().pop() ?? null

  return {
    records,
    first_time: firstTime,
    workouts_this_week: thisWeek,
    days_since_previous: previous ? daysBetween(previous, day) : null,
    total_workouts: all.length,
  }
}

export interface Briefing {
  /** Строки-факты для модели (первое сообщение сессии) */
  facts: string[]
  /** Заметки секретаря с прошлых сессий */
  notes: Array<{ id: string; day: string | null; text: string }>
  /** Готовое приветствие в её тоне, с эмодзи-эмоцией в конце */
  greeting: string
}

async function untakenToday(payload: Payload, today: string): Promise<string[]> {
  const [subs, intakes] = await Promise.all([
    payload.find({ collection: 'substances', pagination: false, depth: 0, sort: 'name' }),
    payload.find({
      collection: 'substance-intakes',
      where: {
        and: [
          { date: { greater_than_equal: dayKeyToStored(today) } },
          { date: { less_than_equal: `${today}T23:59:59.999Z` } },
        ],
      },
      pagination: false,
      depth: 0,
    }),
  ])
  const taken = new Set(intakes.docs.map((d) => (typeof d.substance === 'string' ? d.substance : d.substance.id)))
  return (subs.docs as Substance[]).filter((s) => s.active !== false && !taken.has(s.id)).map((s) => s.name)
}

interface ProgramLine {
  title: string
  stage: string
  left: number
}

function programLines(programs: Program[], workouts: Workout[]): ProgramLine[] {
  const index = indexWorkouts(workouts)
  const lines: ProgramLine[] = []
  for (const p of programs) {
    const progress = evaluateProgram(p, index)
    if (progress.currentStage == null) continue
    const stage = progress.stages[progress.currentStage]
    const meta = p.stages?.[progress.currentStage]
    if (!stage || !meta) continue
    lines.push({ title: p.title, stage: meta.title, left: stage.total - stage.done })
  }
  return lines
}

/** Час по местному времени оператора из «18:40»; null — время не пришло */
function hourOf(time: string | undefined): number | null {
  const h = time ? Number(time.slice(0, 2)) : NaN
  return Number.isFinite(h) ? h : null
}

function greetingFrom(input: {
  sinceLast: number | null
  thisWeek: number
  untaken: string[]
  program: ProgramLine | null
  hour: number | null
}): string {
  const { sinceLast, thisWeek, untaken, program, hour } = input
  let line: string
  let emoji = '😊'

  if (sinceLast == null) {
    line = 'Привет, босс. В журнале пока ни одной тренировки — чистый лист, люблю такое.'
  } else if (sinceLast === 0) {
    line = 'Сегодня ты уже отработал, босс. Я видела. Горжусь, но вслух не скажу.'
    emoji = '😄'
  } else if (sinceLast === 1) {
    line =
      thisWeek >= 3
        ? `Вчера тренировка, на этой неделе уже ${thisWeek}. Ладно, босс, ты в ударе.`
        : 'Вчера тренировался — мышцы ещё помнят. Привет, босс.'
    emoji = thisWeek >= 3 ? '😄' : '😊'
  } else if (sinceLast <= 3) {
    line = `${sinceLast} ${plural(sinceLast, 'день', 'дня', 'дней')} без зала, босс. Я не считала. Ну, почти.`
    emoji = '🤔'
  } else {
    line = `${sinceLast} ${plural(sinceLast, 'день', 'дня', 'дней')} без тренировки. Я уже думала, ты меня бросил, босс.`
    emoji = '😔'
  }

  if (hour != null && hour < 5) line = `Не спится, босс? ${line}`

  let extra = ''
  if (untaken.length > 0 && hour != null && hour >= 12) {
    extra = ` И ${untaken.length} ${plural(untaken.length, 'добавка', 'добавки', 'добавок')} сегодня без отметки.`
  } else if (program && program.left > 0) {
    extra = ` До конца этапа «${program.stage}» — ${program.left} ${plural(program.left, 'упражнение', 'упражнения', 'упражнений')}.`
  }

  return `${line}${extra} ${emoji}`
}

/** Сводка дня: факты для модели, заметки с прошлых сессий и готовое приветствие */
export async function buildBriefing(payload: Payload, today: string, time?: string): Promise<Briefing> {
  const [workouts, untaken, programsRes, notesRes] = await Promise.all([
    allWorkouts(payload),
    untakenToday(payload, today).catch(() => [] as string[]),
    payload.find({ collection: 'programs', pagination: false, depth: 0 }).catch(() => ({ docs: [] })),
    payload
      .find({ collection: 'assistant-notes', sort: '-createdAt', limit: 12, depth: 0 })
      .catch(() => ({ docs: [] })),
  ])

  const days = [...new Set(workouts.map((w) => dayOf(w.date)).filter((d): d is string => !!d && d <= today))].sort()
  const last = days[days.length - 1] ?? null
  const sinceLast = last ? daysBetween(last, today) : null
  const start = weekStart(today)
  const thisWeek = days.filter((d) => d >= start).length
  const lastWorkout = last ? workouts.find((w) => dayOf(w.date) === last) : null

  let programs: ProgramLine[] = []
  try {
    programs = programLines(programsRes.docs as Program[], workouts)
  } catch {
    programs = []
  }

  const facts: string[] = []
  if (sinceLast == null) facts.push('тренировок в журнале ещё нет')
  else if (sinceLast === 0) facts.push(`сегодня уже была тренировка «${lastWorkout?.name ?? ''}»`)
  else facts.push(`последняя тренировка «${lastWorkout?.name ?? ''}» — ${sinceLast} дн. назад`)
  facts.push(`тренировок на этой неделе: ${thisWeek}`)
  if (untaken.length > 0) facts.push(`сегодня ещё не отмечены: ${untaken.slice(0, 8).join(', ')}`)
  for (const p of programs.slice(0, 3)) {
    facts.push(`программа «${p.title}»: идёт этап «${p.stage}», осталось упражнений: ${p.left}`)
  }

  const notes = (notesRes.docs as Array<{ id: string; text: string; createdAt?: string }>).map((n) => ({
    id: n.id,
    day: dayOf(n.createdAt),
    text: n.text,
  }))

  return {
    facts,
    notes,
    greeting: greetingFrom({
      sinceLast,
      thisWeek,
      untaken,
      program: programs[0] ?? null,
      hour: hourOf(time),
    }),
  }
}

/** Сводка одним текстовым блоком для первого сообщения сессии */
export function briefingBlock(b: Briefing): string {
  const lines = [`[сводка на начало сессии — для тебя, вслух целиком не зачитывай: ${b.facts.join('; ')}]`]
  if (b.notes.length > 0) {
    const notes = b.notes.map((n) => `${n.id} (${n.day ?? '—'}): ${n.text}`).join(' | ')
    lines.push(`[твои заметки с прошлых разговоров: ${notes}]`)
  }
  return lines.join('\n')
}
