import { z } from 'zod'
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { Payload } from 'payload'
import type {
  BodyMeasurement,
  Course,
  Debt,
  DesiredExpense,
  Exercise,
  Goal,
  GoalActivityRecord,
  Income,
  MuscleGroup,
  PlannedPayment,
  PotentialDebt,
  Substance,
  Workout,
} from '@/payload-types'
import { deleteMediaQuietly, MAX_EXERCISE_PHOTOS, mediaIds } from '@/lib/exercise-photos'
import { dayKeyToStored, formatDose, SUBSTANCE_KIND_LABEL } from '@/lib/substances'
import { workoutHighlights } from './insights'
import { downloadAsExerciseJpeg, resolveImageRef, searchExerciseImages } from './exercise-images'

/**
 * Инструменты ассистента «Консоль оператора».
 *
 * Каждый инструмент — это Zod-схема входа + run(), который пишет/читает через
 * Payload Local API напрямую (без HTTP к своим же роутам). Записывающие
 * инструменты складывают в ctx.actions карточку «что сделано» — её показывает
 * UI консоли, модели же возвращается короткий JSON.
 *
 * ВАЖНО для кэша промпта и preserved thinking: набор, имена, описания и схемы
 * инструментов должны быть одинаковыми между запросами одной сессии. Всё, что
 * меняется от запроса к запросу (дата, время), живёт в ctx, а не в схемах.
 */

export interface AssistantAction {
  kind: 'create' | 'update'
  collection: string
  id: string
  /** Короткая подпись карточки в консоли: «ТРЕНИРОВКА · 11.10 · Грудь» */
  label: string
  /** Детали карточки, по строке на пункт */
  details?: string[]
}

/**
 * Галерея вариантов для выбора оператором (картинки упражнений). Модель картинок
 * не видит — их показывает консоль; оператор называет номер.
 */
export interface AssistantGallery {
  title: string
  items: Array<{ n: number; thumb: string; title: string; source: string; license: string }>
}

export interface ToolContext {
  payload: Payload
  actions: AssistantAction[]
  galleries: AssistantGallery[]
  /** Локальная дата оператора, YYYY-MM-DD (с клиента, не серверный UTC) */
  today: string
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const DateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'дата в формате YYYY-MM-DD')
  .describe('дата YYYY-MM-DD')

const Priority = z
  .enum(['low', 'normal', 'high'])
  .describe('приоритет: low = неприоритетный, normal = обычный, high = важный')

const EXERCISE_TYPE = z
  .enum(['strength', 'cardio', 'technique', 'lfk'])
  .describe(
    'тип по способу измерения: strength = вес+повторы; cardio = время/дистанция; technique = повторы/удары + время раунда без веса (груша, лапы, скакалка); lfk = ЛФК, повторы и/или удержание',
  )

/** ISO-дата из базы → YYYY-MM-DD */
function dayOf(iso: string | null | undefined): string | null {
  if (!iso) return null
  return String(iso).slice(0, 10)
}

/** YYYY-MM-DD → DD.MM для подписей карточек */
function shortDay(ymd: string | null | undefined): string {
  if (!ymd) return '—'
  const [, m, d] = ymd.split('-')
  return `${d}.${m}`
}

function round(n: number, digits: number): number {
  const k = 10 ** digits
  return Math.round(n * k) / k
}

function json(value: unknown): string {
  return JSON.stringify(value)
}

type SetLike = {
  reps?: string | null
  weight?: string | null
  duration?: string | null
  distance?: string | null
}

/** Компактная подпись подходов: «4×8×80», «3×10/01:30», «20:00 · 4.2 км» */
function setsSummary(sets: SetLike[] | null | undefined, type: string): string {
  if (!sets || sets.length === 0) return '—'
  const one = (s: SetLike): string => {
    if (type === 'strength') {
      return s.weight ? `${s.reps || '?'}×${s.weight}` : `${s.reps || '?'}`
    }
    if (type === 'cardio') {
      return [s.duration, s.distance ? `${s.distance} км` : null].filter(Boolean).join(' · ') || '?'
    }
    return [s.reps, s.duration].filter(Boolean).join('/') || '?'
  }
  const parts = sets.map(one)
  const allSame = parts.every((p) => p === parts[0])
  if (allSame && sets.length > 1) return `${sets.length}×${parts[0]}`
  return parts.join(', ')
}

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е')

/** Причины пропуска — подписи для карточек (значения как в коллекции workouts) */
const SKIP_REASON_RU: Record<string, string> = {
  injury: 'травма',
  illness: 'болезнь',
  'gym-closed': 'зал закрыт',
  'natural-disaster': 'стихия',
  work: 'работа',
  travel: 'поездка',
  family: 'семья',
  lazy: 'лень',
  other: 'другое',
}

/** Служебные слова, которые не несут смысла при сопоставлении названий */
const STOP_WORDS = new Set(['на', 'с', 'со', 'в', 'во', 'и', 'по', 'для', 'из', 'к', 'от', 'до'])

/** Слова названия: нижний регистр, ё→е, без знаков, без служебных слов */
function tokens(s: string): string[] {
  return norm(s)
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
}

/* ------------------------------------------------------------------ */
/* factory                                                             */
/* ------------------------------------------------------------------ */

export function buildAssistantTools(ctx: ToolContext) {
  const { payload, actions, galleries } = ctx

  /* ================================ ТЕЛО ================================ */

  const find_exercises = betaZodTool({
    name: 'find_exercises',
    description:
      'Нечёткий поиск упражнения в справочнике: по словам, без учёта регистра и ё/е, терпим к ошибкам распознавания. ВЫЗЫВАЙ ПЕРЕД log_workout для каждого названного упражнения. У кандидата поле match: exact — это то же упражнение, передавай его exercise_id; partial — лишь похожее (часть слов), НЕ привязывай молча: запиши по названию без id и в ответе упомяни кандидата («в справочнике есть похожее: …»); ambiguous — несколько равных совпадений, задай уточняющий вопрос. Для каждого кандидата возвращаются последние подходы («как в прошлый раз»). Справочник оператора именуется по схеме «ГРУДЬ - ЖИМ ГАНТЕЛЕЙ - 30°»: группа мышц, движение, вариант — ищи по движению и варианту.',
    inputSchema: z.object({
      query: z.string().min(1).describe('как сказал оператор: «жим гантелей», «гравитрон широкий», «груша», «ягодичный мост»'),
    }),
    run: async ({ query }) => {
      const res = await payload.find({ collection: 'exercises', limit: 300, depth: 0, sort: 'name' })
      const catalog = res.docs as Exercise[]
      const qWords = tokens(query)
      if (qWords.length === 0) return json({ query, found: [] })

      const scored = catalog
        .map((ex) => {
          const nWords = tokens(ex.name)
          const common = qWords.filter((w) => nWords.some((n) => n.startsWith(w) || w.startsWith(n)))
          const score = common.length / qWords.length
          // «Точно то же»: все слова запроса нашлись, и запрос не одно слово
          // (одно слово «жим» подходит к половине каталога) либо имя короткое
          const exact = norm(ex.name) === norm(query) || (score === 1 && (qWords.length >= 2 || nWords.length <= 2))
          return { ex, score, exact }
        })
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score || a.ex.name.localeCompare(b.ex.name, 'ru'))
        .slice(0, 6)

      const exactCount = scored.filter((s) => s.exact).length
      const out = []
      for (const { ex, score, exact } of scored) {
        const last = await payload.find({
          collection: 'workouts',
          where: { 'exercises.exercise': { equals: ex.id } },
          sort: '-date',
          limit: 1,
          depth: 0,
        })
        const w = last.docs[0] as Workout | undefined
        const entry = w?.exercises?.find((e) => e.exercise === ex.id)
        out.push({
          exercise_id: ex.id,
          name: ex.name,
          type: ex.exerciseType,
          match: exact ? (exactCount > 1 ? 'ambiguous' : 'exact') : 'partial',
          score: round(score, 2),
          last_time: w && entry ? { date: dayOf(w.date), sets: setsSummary(entry.sets, entry.exerciseType) } : null,
        })
      }
      return json({
        query,
        found: out,
        note: out.length === 0 ? 'в справочнике нет — записывай по названию без exercise_id' : undefined,
      })
    },
  })

  const get_recent_workouts = betaZodTool({
    name: 'get_recent_workouts',
    description:
      'Последние тренировки (без пропусков): дата, название, упражнения с подходами. Нужно для «повтори прошлую тренировку», «как в среду», «что я делал на той неделе».',
    inputSchema: z.object({
      limit: z.number().int().min(1).max(20).default(5),
    }),
    run: async ({ limit }) => {
      const res = await payload.find({
        collection: 'workouts',
        where: { isSkip: { not_equals: true } },
        sort: '-date',
        limit,
        depth: 0,
      })
      const docs = (res.docs as Workout[]).map((w) => ({
        id: w.id,
        date: dayOf(w.date),
        name: w.name,
        duration_min: w.duration ?? null,
        exercises: (w.exercises || []).map((e) => ({
          name: e.name,
          exercise_id: typeof e.exercise === 'string' ? e.exercise : (e.exercise?.id ?? null),
          type: e.exerciseType,
          sets: setsSummary(e.sets, e.exerciseType),
        })),
      }))
      return json({ workouts: docs })
    },
  })

  const log_workout = betaZodTool({
    name: 'log_workout',
    description:
      'Записать тренировку. «4 по 8 на 80» = 4 ОТДЕЛЬНЫХ подхода {reps:"8", weight:"80"}. Вес и повторы — строками с числами («80», «8»), время — «мм:сс», дистанция — км строкой. Перед вызовом найди упражнения через find_exercises и передай exercise_id, где нашлось.',
    inputSchema: z.object({
      date: DateStr,
      name: z
        .string()
        .min(1)
        .describe('название тренировки: «Грудь/трицепс», «Бокс», «Ноги». Если оператор не назвал — короткое по составу'),
      duration_min: z.number().int().positive().optional().describe('длительность всей тренировки в минутах'),
      notes: z.string().optional().describe('общие заметки, если оператор что-то добавил'),
      exercises: z
        .array(
          z.object({
            name: z.string().min(1).describe('название упражнения как в справочнике (или как сказал оператор)'),
            exercise_id: z.string().optional().describe('id из find_exercises, если упражнение найдено'),
            type: EXERCISE_TYPE,
            sets: z
              .array(
                z.object({
                  reps: z.string().optional(),
                  weight: z.string().optional().describe('кг, только для strength'),
                  duration: z.string().optional().describe('мм:сс'),
                  distance: z.string().optional().describe('км'),
                  notes: z.string().optional(),
                }),
              )
              .min(1),
          }),
        )
        .min(1),
    }),
    run: async (input) => {
      // Проверяем id из справочника: битый id уронит создание на уровне Mongo
      const exercises = []
      for (const ex of input.exercises) {
        let ref: string | null = null
        if (ex.exercise_id) {
          try {
            const found = await payload.findByID({ collection: 'exercises', id: ex.exercise_id, depth: 0 })
            ref = found ? found.id : null
          } catch {
            ref = null
          }
        }
        exercises.push({
          exercise: ref,
          name: ex.name,
          exerciseType: ex.type,
          sets: ex.sets.map((s) => ({
            reps: s.reps ?? null,
            weight: s.weight ?? null,
            duration: s.duration ?? null,
            distance: s.distance ?? null,
            notes: s.notes ?? null,
          })),
        })
      }

      const workout = (await payload.create({
        collection: 'workouts',
        data: {
          name: input.name,
          date: input.date,
          notes: input.notes ?? null,
          duration: input.duration_min ?? null,
          isSkip: false,
          exercises,
        },
      })) as Workout

      actions.push({
        kind: 'create',
        collection: 'workouts',
        id: workout.id,
        label: `ТРЕНИРОВКА · ${shortDay(input.date)} · ${input.name}`,
        details: exercises.map((e) => `${e.name} — ${setsSummary(e.sets, e.exerciseType)}`),
      })

      // Повод порадоваться: рекорды и ритм недели. Ошибка подсчёта запись не портит.
      let highlights: Awaited<ReturnType<typeof workoutHighlights>> | null = null
      try {
        highlights = await workoutHighlights(payload, workout)
      } catch {
        highlights = null
      }

      return json({
        ok: true,
        id: workout.id,
        date: input.date,
        name: input.name,
        exercises: exercises.map((e) => ({
          name: e.name,
          linked: Boolean(e.exercise),
          sets: setsSummary(e.sets, e.exerciseType),
        })),
        highlights,
      })
    },
  })

  const log_skip = betaZodTool({
    name: 'log_skip',
    description:
      'Отметить пропуск тренировки (день или диапазон дней) с причиной: болел, травма, поездка, работа, лень и т.п.',
    inputSchema: z.object({
      date: DateStr,
      end_date: DateStr.optional().describe('конец диапазона включительно; для одного дня не передавать'),
      reason: z
        .enum(['injury', 'illness', 'gym-closed', 'natural-disaster', 'work', 'travel', 'family', 'lazy', 'other'])
        .describe('травма / болезнь / зал закрыт / стихия / работа / поездка / семья / лень / другое'),
      custom_reason: z.string().optional().describe('текст причины, если reason = other'),
      notes: z.string().optional(),
    }),
    run: async (input) => {
      const start = new Date(`${input.date}T12:00:00Z`)
      const end = new Date(`${input.end_date ?? input.date}T12:00:00Z`)
      if (end < start) return json({ ok: false, error: 'end_date раньше date' })
      const ids: string[] = []
      const cursor = new Date(start)
      let guard = 0
      while (cursor <= end && guard++ < 62) {
        const d = cursor.toISOString().slice(0, 10)
        const w = (await payload.create({
          collection: 'workouts',
          data: {
            name: 'Пропуск тренировки',
            date: d,
            notes: input.notes ?? null,
            isSkip: true,
            skipReason: input.reason,
            customReason: input.custom_reason ?? null,
            skipColor: 'blue',
            skipEndDate: input.end_date ?? input.date,
          },
        })) as Workout
        ids.push(w.id)
        cursor.setUTCDate(cursor.getUTCDate() + 1)
      }
      const range = input.end_date ? `${shortDay(input.date)}–${shortDay(input.end_date)}` : shortDay(input.date)
      actions.push({
        kind: 'create',
        collection: 'workouts',
        id: ids[0],
        label: `ПРОПУСК · ${range}`,
        details: [input.custom_reason || SKIP_REASON_RU[input.reason] || input.reason, ...(ids.length > 1 ? [`${ids.length} дн.`] : [])],
      })
      return json({ ok: true, days: ids.length, ids })
    },
  })

  const log_body = betaZodTool({
    name: 'log_body',
    description:
      'Записать замер тела на дату: вес (кг), процент жира и/или обхваты в см. Передавай только то, что назвал оператор. «Вес 84 и 200» — не угадывай, что такое 200: спроси.',
    inputSchema: z.object({
      date: DateStr,
      weight: z.number().positive().optional().describe('кг'),
      body_fat: z.number().min(0).max(100).optional().describe('% жира'),
      neck: z.number().positive().optional(),
      shoulders: z.number().positive().optional(),
      chest: z.number().positive().optional(),
      waist: z.number().positive().optional(),
      hips: z.number().positive().optional(),
      biceps: z.number().positive().optional(),
      forearm: z.number().positive().optional(),
      thigh: z.number().positive().optional(),
      calf: z.number().positive().optional(),
    }),
    run: async (input) => {
      const data: Record<string, unknown> = { date: input.date }
      const details: string[] = []
      const put = (key: string, value: number | undefined, label: string, unit: string) => {
        if (value == null) return
        data[key] = round(value, 1)
        details.push(`${label} ${round(value, 1)} ${unit}`)
      }
      put('weight', input.weight, 'вес', 'кг')
      put('bodyFat', input.body_fat, 'жир', '%')
      put('neck', input.neck, 'шея', 'см')
      put('shoulders', input.shoulders, 'плечи', 'см')
      put('chest', input.chest, 'грудь', 'см')
      put('waist', input.waist, 'талия', 'см')
      put('hips', input.hips, 'бёдра', 'см')
      put('biceps', input.biceps, 'бицепс', 'см')
      put('forearm', input.forearm, 'предплечье', 'см')
      put('thigh', input.thigh, 'бедро', 'см')
      put('calf', input.calf, 'голень', 'см')
      if (details.length === 0) return json({ ok: false, error: 'нет ни одного значения' })

      const rec = (await payload.create({
        collection: 'body-measurements',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: data as any,
      })) as BodyMeasurement

      actions.push({
        kind: 'create',
        collection: 'body-measurements',
        id: rec.id,
        label: `ЗАМЕР · ${shortDay(input.date)}${input.weight != null ? ` · ${round(input.weight, 1)} кг` : ''}`,
        details,
      })
      return json({ ok: true, id: rec.id, date: input.date, saved: details })
    },
  })

  const get_body_log = betaZodTool({
    name: 'get_body_log',
    description: 'Последние замеры тела (вес, жир, обхваты) — чтобы ответить «какой у меня вес», «что было в прошлый раз».',
    inputSchema: z.object({ limit: z.number().int().min(1).max(30).default(5) }),
    run: async ({ limit }) => {
      const res = await payload.find({ collection: 'body-measurements', sort: '-date', limit, depth: 0 })
      const docs = (res.docs as BodyMeasurement[]).map((m) => {
        const { id, date, createdAt, updatedAt, ...rest } = m
        void id
        void createdAt
        void updatedAt
        const values = Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null))
        return { date: dayOf(date), ...values }
      })
      return json({ measurements: docs })
    },
  })

  const create_exercise = betaZodTool({
    name: 'create_exercise',
    description:
      'Добавить новое упражнение в справочник (если find_exercises ничего не нашёл и оператор хочет завести его). Группы мышц — по названиям из каталога (Грудь, Спина, Плечи, Руки, Ноги, Пресс, Кардио и др.), вклад в процентах.',
    inputSchema: z.object({
      name: z.string().min(1),
      type: EXERCISE_TYPE,
      muscle_groups: z
        .array(z.object({ name: z.string(), contribution: z.number().int().min(1).max(100) }))
        .optional(),
      description: z.string().optional(),
    }),
    run: async (input) => {
      const dupe = await payload.find({ collection: 'exercises', where: { name: { equals: input.name } }, limit: 1, depth: 0 })
      if (dupe.docs[0]) {
        const d = dupe.docs[0] as Exercise
        return json({ ok: false, error: 'уже есть', exercise_id: d.id, type: d.exerciseType })
      }
      const groupsRes = await payload.find({ collection: 'muscle-groups', limit: 100, depth: 0, sort: 'order' })
      const catalog = groupsRes.docs as MuscleGroup[]
      const muscleGroups = []
      const unknown: string[] = []
      for (const g of input.muscle_groups ?? []) {
        const hit = catalog.find((c) => norm(c.name) === norm(g.name)) ?? catalog.find((c) => norm(c.name).includes(norm(g.name)))
        if (hit) muscleGroups.push({ muscleGroup: hit.id, contribution: g.contribution })
        else unknown.push(g.name)
      }
      const ex = (await payload.create({
        collection: 'exercises',
        data: {
          name: input.name,
          exerciseType: input.type,
          muscleGroups,
          description: input.description ?? null,
        },
      })) as Exercise
      actions.push({
        kind: 'create',
        collection: 'exercises',
        id: ex.id,
        label: `УПРАЖНЕНИЕ · ${input.name}`,
        details: [input.type, ...(muscleGroups.length ? [`групп мышц: ${muscleGroups.length}`] : [])],
      })
      return json({ ok: true, exercise_id: ex.id, unknown_muscle_groups: unknown })
    },
  })

  const search_exercise_images = betaZodTool({
    name: 'search_exercise_images',
    description:
      'Найти в открытых источниках (free-exercise-db — общественное достояние, Wikimedia Commons — свободные лицензии) картинки для упражнения. ТОЛЬКО по прямой просьбе оператора («найди картинку/фото/тамбнейл для …»). Найденные варианты консоль показывает оператору пронумерованными картинками; ты сами картинки НЕ видишь — только названия, поэтому не выбирай за оператора. Ничего не сохраняет: привязка — отдельно через add_exercise_photos после того, как оператор назвал номера.',
    inputSchema: z.object({
      query: z
        .string()
        .min(2)
        .describe(
          'принятое название движения НА АНГЛИЙСКОМ, 2–4 слова, без группы мышц и углов: «incline dumbbell press», «lat pulldown», «romanian deadlift», «plank»',
        ),
      exercise_name: z.string().optional().describe('название упражнения из справочника — для подписи галереи'),
    }),
    run: async ({ query, exercise_name }) => {
      const found = await searchExerciseImages(query)
      if (found.length === 0) {
        return json({ query, candidates: [], note: 'ничего не нашлось — попробуй другое английское название движения' })
      }
      galleries.push({
        title: `ВАРИАНТЫ ФОТО · ${exercise_name || query}`,
        items: found.map((c, i) => ({ n: i + 1, thumb: c.thumb, title: c.title, source: c.source, license: c.license })),
      })
      return json({
        query,
        candidates: found.map((c, i) => ({ n: i + 1, ref: c.ref, title: c.title, source: c.source })),
        note: 'оператор видит эти варианты картинками под номерами n; спроси, какие номера берём',
      })
    },
  })

  const add_exercise_photos = betaZodTool({
    name: 'add_exercise_photos',
    description:
      'Скачать выбранные оператором варианты из search_exercise_images и прикрепить к упражнению справочника как фото. Вызывай ТОЛЬКО после явного выбора оператора («второй», «первый и четвёртый»). У упражнения максимум 6 фото, первые три видны в миниатюре карточки; существующие фото не удаляются.',
    inputSchema: z.object({
      exercise_id: z.string().describe('id упражнения из find_exercises'),
      images: z
        .array(z.string())
        .min(1)
        .max(MAX_EXERCISE_PHOTOS)
        .describe('ref выбранных вариантов из search_exercise_images, как есть: «fed:…/0», «commons:…»'),
      place: z
        .enum(['start', 'end'])
        .default('start')
        .describe('start — поставить первыми (попадут в миниатюру), end — в конец списка'),
    }),
    run: async ({ exercise_id, images, place }) => {
      let ex: Exercise
      try {
        ex = (await payload.findByID({ collection: 'exercises', id: exercise_id, depth: 0 })) as Exercise
      } catch {
        return json({ ok: false, error: 'упражнение не найдено — возьми exercise_id из find_exercises' })
      }
      const current = mediaIds(ex.photos)
      const room = MAX_EXERCISE_PHOTOS - current.length
      if (room <= 0) {
        return json({
          ok: false,
          error: `у упражнения уже ${MAX_EXERCISE_PHOTOS} фото — лишние оператор убирает сам в карточке упражнения`,
        })
      }

      const refs = [...new Set(images)]
      const added: string[] = []
      const sources = new Set<string>()
      const skipped: Array<{ ref: string; error: string }> = []
      for (const ref of refs) {
        if (added.length >= room) {
          skipped.push({ ref, error: 'лимит 6 фото на упражнение' })
          continue
        }
        try {
          const img = await resolveImageRef(ref)
          if (!img) {
            skipped.push({ ref, error: 'неизвестный ref — нужен ref из search_exercise_images' })
            continue
          }
          const data = await downloadAsExerciseJpeg(img.url)
          // Источник и лицензия остаются в подписи файла — атрибуция для CC BY-SA
          const alt = [ex.name, img.source, img.license, img.author].filter(Boolean).join(' · ').slice(0, 200)
          const media = await payload.create({
            collection: 'media',
            data: { alt },
            file: { data, mimetype: 'image/jpeg', name: `exercise-${img.slug}.jpg`, size: data.length },
          })
          added.push(String(media.id))
          sources.add(img.source)
        } catch (err) {
          console.warn(`exercise image download failed ref=${ref}`, err)
          skipped.push({ ref, error: 'не удалось скачать' })
        }
      }
      if (added.length === 0) return json({ ok: false, error: 'ни одна картинка не скачалась', skipped })

      try {
        await payload.update({
          collection: 'exercises',
          id: ex.id,
          data: { photos: place === 'start' ? [...added, ...current] : [...current, ...added] },
          depth: 0,
        })
      } catch (err) {
        await deleteMediaQuietly(payload, added)
        throw err
      }
      actions.push({
        kind: 'update',
        collection: 'exercises',
        id: ex.id,
        label: `ФОТО · ${ex.name}`,
        details: [`добавлено: ${added.length}`, `источник: ${[...sources].join(', ')}`],
      })
      return json({ ok: true, added: added.length, photos_total: current.length + added.length, skipped })
    },
  })

  /* ------------------------------ вещества ------------------------------ */

  /** Отметки приёма за календарный день (в базе — полночь UTC этого дня) */
  const intakesOn = async (day: string): Promise<Set<string>> => {
    const res = await payload.find({
      collection: 'substance-intakes',
      where: {
        and: [
          { date: { greater_than_equal: dayKeyToStored(day) } },
          { date: { less_than_equal: `${day}T23:59:59.999Z` } },
        ],
      },
      pagination: false,
      depth: 0,
    })
    return new Set(res.docs.map((d) => (typeof d.substance === 'string' ? d.substance : d.substance.id)))
  }

  const get_substances = betaZodTool({
    name: 'get_substances',
    description:
      'Справочник веществ оператора (витамины, лекарства, спортивные добавки) с отметкой, принято ли каждое в указанный день. ВЫЗЫВАЙ ПЕРЕД log_intake, чтобы взять substance_id, и для вопросов «что я сегодня пил», «что ещё не выпил». active: false — оператор сейчас это не принимает (в ежедневный список не входит).',
    inputSchema: z.object({
      date: DateStr.optional().describe('день, за который смотреть отметки; по умолчанию сегодня'),
    }),
    run: async ({ date }) => {
      const day = date ?? ctx.today
      const res = await payload.find({ collection: 'substances', limit: 300, depth: 0, sort: 'name' })
      const taken = await intakesOn(day)
      return json({
        date: day,
        substances: (res.docs as Substance[]).map((s) => ({
          substance_id: s.id,
          name: s.name,
          kind: s.kind,
          dose: formatDose(s.dose, s.unit) || null,
          active: s.active !== false,
          taken: taken.has(s.id),
        })),
      })
    },
  })

  const log_intake = betaZodTool({
    name: 'log_intake',
    description:
      'Отметить приём веществ за день: «выпил витамин Д и магний», «принял креатин», «вчера пил омегу». Повторная отметка того же вещества в тот же день ничего не меняет. Снять отметку нельзя — оператор делает это сам в разделе «Вещества».',
    inputSchema: z.object({
      substance_ids: z.array(z.string()).min(1).max(40).describe('substance_id из get_substances'),
      date: DateStr.optional().describe('день приёма; по умолчанию сегодня'),
    }),
    run: async ({ substance_ids, date }) => {
      const day = date ?? ctx.today
      const already = await intakesOn(day)
      const marked: string[] = []
      const was: string[] = []
      const unknown: string[] = []
      for (const id of [...new Set(substance_ids)]) {
        let s: Substance
        try {
          s = (await payload.findByID({ collection: 'substances', id, depth: 0 })) as Substance
        } catch {
          unknown.push(id)
          continue
        }
        const label = [s.name, formatDose(s.dose, s.unit)].filter(Boolean).join(' · ')
        if (already.has(s.id)) {
          was.push(label)
          continue
        }
        await payload.create({ collection: 'substance-intakes', data: { substance: s.id, date: dayKeyToStored(day) } })
        marked.push(label)
      }
      if (marked.length > 0) {
        actions.push({
          kind: 'create',
          collection: 'substance-intakes',
          id: day,
          label: `ПРИЁМ · ${shortDay(day)}`,
          details: marked,
        })
      }
      return json({
        ok: unknown.length === 0,
        date: day,
        marked,
        already_marked: was,
        unknown_ids: unknown.length ? unknown : undefined,
      })
    },
  })

  const add_substance = betaZodTool({
    name: 'add_substance',
    description:
      'Завести вещество в справочнике: «добавь витамин Д, две тысячи единиц», «начал пить креатин по пять грамм». Приём не отмечает — для этого log_intake. Дозировку и единицу указывай, только если оператор их назвал.',
    inputSchema: z.object({
      name: z.string().min(1).describe('название, как его назовёт оператор: «Витамин D3», «Магний», «Креатин»'),
      kind: z
        .enum(['vitamin', 'medication', 'supplement'])
        .describe('vitamin = витамины и минералы; medication = лекарства; supplement = спортивные добавки (креатин, протеин, омега)'),
      dose: z.number().min(0).optional().describe('дозировка за один приём, число'),
      unit: z
        .enum(['mg', 'mcg', 'g', 'iu', 'ml', 'tablet', 'capsule', 'drop', 'scoop'])
        .optional()
        .describe('единица дозировки: iu = международные единицы (МЕ), scoop = порция/мерная ложка'),
      notes: z.string().optional().describe('заметка: когда и как принимать'),
    }),
    run: async (input) => {
      const all = await payload.find({ collection: 'substances', limit: 300, depth: 0 })
      const dupe = (all.docs as Substance[]).find((s) => norm(s.name) === norm(input.name))
      if (dupe) return json({ ok: false, error: 'уже есть в справочнике', substance_id: dupe.id, active: dupe.active !== false })
      const s = (await payload.create({
        collection: 'substances',
        data: {
          name: input.name.trim(),
          kind: input.kind,
          dose: input.dose ?? null,
          // Единица без дозировки ничего не значит
          unit: input.dose != null ? (input.unit ?? null) : null,
          active: true,
          notes: input.notes?.trim() || null,
        },
      })) as Substance
      actions.push({
        kind: 'create',
        collection: 'substances',
        id: s.id,
        label: `ВЕЩЕСТВО · ${s.name}`,
        details: [SUBSTANCE_KIND_LABEL[input.kind], formatDose(s.dose, s.unit)].filter(Boolean),
      })
      return json({ ok: true, substance_id: s.id })
    },
  })

  /* =============================== ФИНАНСЫ =============================== */

  const get_finances = betaZodTool({
    name: 'get_finances',
    description:
      'Снимок финансов: открытые долги, потенциальные долги, планируемые ежемесячные платежи, доходы, желаемые расходы — с id. Вызывай перед закрытием/изменением записи и для вопросов «сколько я должен», «какие платежи».',
    inputSchema: z.object({}),
    run: async () => {
      const [debts, potential, planned, incomes, desired] = await Promise.all([
        payload.find({ collection: 'debts', where: { closed: { not_equals: true } }, limit: 200, depth: 0, sort: '-createdAt' }),
        payload.find({ collection: 'potential-debts', limit: 200, depth: 0, sort: '-createdAt' }),
        payload.find({ collection: 'planned-payments', limit: 200, depth: 0, sort: 'name' }),
        payload.find({ collection: 'incomes', limit: 200, depth: 0, sort: 'source' }),
        payload.find({ collection: 'desired-expenses', limit: 200, depth: 0, sort: '-createdAt' }),
      ])
      return json({
        currency: 'EUR',
        debts: (debts.docs as Debt[]).map((d) => ({
          id: d.id,
          who: d.who,
          amount: d.amount,
          priority: d.priority,
          return_date: dayOf(d.returnDate),
          monthly_amount: d.isMonthlyPayment ? (d.monthlyAmount ?? null) : null,
        })),
        potential_debts: (potential.docs as PotentialDebt[]).map((d) => ({
          id: d.id,
          who: d.who,
          amount: d.amount,
          priority: d.priority,
          return_date: dayOf(d.returnDate),
          monthly_amount: d.isMonthlyPayment ? (d.monthlyAmount ?? null) : null,
        })),
        planned_payments: (planned.docs as PlannedPayment[]).map((p) => ({ id: p.id, name: p.name, amount: p.amount, priority: p.priority })),
        incomes: (incomes.docs as Income[]).map((i) => ({ id: i.id, source: i.source, amount: i.amount, receipt_date: dayOf(i.receiptDate) })),
        desired_expenses: (desired.docs as DesiredExpense[]).map((e) => ({
          id: e.id,
          name: e.name,
          amount: e.amount,
          priority: e.priority,
          target_date: dayOf(e.targetDate),
        })),
      })
    },
  })

  const DebtInput = z.object({
    amount: z.number().positive().describe('сумма в евро'),
    who: z.string().min(1).describe('кто кому: «Я Ивану» (я должен), «Иван мне» (мне должны)'),
    priority: Priority.default('normal'),
    return_date: DateStr.optional().describe('когда вернуть'),
    monthly_amount: z.number().positive().optional().describe('если платится помесячно — размер ежемесячного платежа'),
  })

  const add_debt = betaZodTool({
    name: 'add_debt',
    description: 'Добавить долг (реальный, уже существующий). Для «может быть придётся заплатить» используй add_potential_debt.',
    inputSchema: DebtInput,
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'debts',
        data: {
          amount: round(input.amount, 2),
          who: input.who,
          priority: input.priority,
          returnDate: input.return_date,
          isMonthlyPayment: input.monthly_amount != null,
          monthlyAmount: input.monthly_amount != null ? round(input.monthly_amount, 2) : undefined,
        },
      })) as Debt
      actions.push({
        kind: 'create',
        collection: 'debts',
        id: rec.id,
        label: `ДОЛГ · ${input.who} · ${round(input.amount, 2)} €`,
        details: [
          ...(input.monthly_amount != null ? [`${round(input.monthly_amount, 2)} €/мес`] : []),
          ...(input.return_date ? [`до ${shortDay(input.return_date)}`] : []),
        ],
      })
      return json({ ok: true, id: rec.id })
    },
  })

  const add_potential_debt = betaZodTool({
    name: 'add_potential_debt',
    description: 'Добавить потенциальный долг — возможное будущее обязательство, которое ещё не наступило.',
    inputSchema: DebtInput,
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'potential-debts',
        data: {
          amount: round(input.amount, 2),
          who: input.who,
          priority: input.priority,
          returnDate: input.return_date,
          isMonthlyPayment: input.monthly_amount != null,
          monthlyAmount: input.monthly_amount != null ? round(input.monthly_amount, 2) : undefined,
        },
      })) as PotentialDebt
      actions.push({
        kind: 'create',
        collection: 'potential-debts',
        id: rec.id,
        label: `ПОТЕНЦ. ДОЛГ · ${input.who} · ${round(input.amount, 2)} €`,
      })
      return json({ ok: true, id: rec.id })
    },
  })

  const close_debt = betaZodTool({
    name: 'close_debt',
    description: 'Закрыть долг (вернул / вернули). id бери из get_finances.',
    inputSchema: z.object({ id: z.string().min(1) }),
    run: async ({ id }) => {
      let before: Debt
      try {
        before = (await payload.findByID({ collection: 'debts', id, depth: 0 })) as Debt
      } catch {
        return json({ ok: false, error: 'долг не найден' })
      }
      await payload.update({ collection: 'debts', id, data: { closed: true, closedAt: ctx.today } })
      actions.push({
        kind: 'update',
        collection: 'debts',
        id,
        label: `ДОЛГ ЗАКРЫТ · ${before.who} · ${before.amount} €`,
      })
      return json({ ok: true, id, who: before.who, amount: before.amount })
    },
  })

  const add_planned_payment = betaZodTool({
    name: 'add_planned_payment',
    description: 'Добавить регулярный ежемесячный платёж: подписка, аренда, зал, связь.',
    inputSchema: z.object({
      name: z.string().min(1),
      amount: z.number().positive().describe('€ в месяц'),
      priority: Priority.default('normal'),
      notes: z.string().optional().describe('дата списания, ссылка на отмену и т.п.'),
    }),
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'planned-payments',
        data: { name: input.name, amount: round(input.amount, 2), priority: input.priority, notes: input.notes },
      })) as PlannedPayment
      actions.push({
        kind: 'create',
        collection: 'planned-payments',
        id: rec.id,
        label: `ПЛАТЁЖ · ${input.name} · ${round(input.amount, 2)} €/мес`,
      })
      return json({ ok: true, id: rec.id })
    },
  })

  const add_income = betaZodTool({
    name: 'add_income',
    description: 'Добавить источник ежемесячного дохода: зарплата, фриланс, аренда.',
    inputSchema: z.object({
      amount: z.number().positive().describe('€ в месяц'),
      source: z.string().min(1),
      receipt_date: DateStr.optional().describe('день, когда приходит (любая дата с нужным числом месяца)'),
    }),
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'incomes',
        data: { amount: round(input.amount, 2), source: input.source, receiptDate: input.receipt_date },
      })) as Income
      actions.push({
        kind: 'create',
        collection: 'incomes',
        id: rec.id,
        label: `ДОХОД · ${input.source} · +${round(input.amount, 2)} €/мес`,
      })
      return json({ ok: true, id: rec.id })
    },
  })

  const add_desired_expense = betaZodTool({
    name: 'add_desired_expense',
    description: 'Добавить желаемую покупку/расход: «хочу новый телефон за 900 к лету».',
    inputSchema: z.object({
      name: z.string().min(1),
      amount: z.number().positive().describe('€'),
      priority: Priority.default('normal'),
      target_date: DateStr.optional(),
      notes: z.string().optional(),
    }),
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'desired-expenses',
        data: {
          name: input.name,
          amount: round(input.amount, 2),
          priority: input.priority,
          targetDate: input.target_date,
          notes: input.notes,
        },
      })) as DesiredExpense
      actions.push({
        kind: 'create',
        collection: 'desired-expenses',
        id: rec.id,
        label: `ХОЧУ · ${input.name} · ${round(input.amount, 2)} €`,
        details: input.target_date ? [`к ${shortDay(input.target_date)}`] : undefined,
      })
      return json({ ok: true, id: rec.id })
    },
  })

  /* ================================ ЦЕЛИ ================================ */

  const get_goals = betaZodTool({
    name: 'get_goals',
    description:
      'Список целей с id, единицей измерения и последними записями. Вызывай перед log_goal, чтобы сопоставить «сигареты» → цель «Бросить курить».',
    inputSchema: z.object({}),
    run: async () => {
      const [goalsRes, recordsRes] = await Promise.all([
        payload.find({ collection: 'goals', limit: 100, depth: 0, sort: '-date' }),
        payload.find({ collection: 'goal-activity-records', limit: 400, depth: 0, sort: '-date' }),
      ])
      const byGoal = new Map<string, { date: string | null; value: number }[]>()
      for (const r of recordsRes.docs as GoalActivityRecord[]) {
        const gid = typeof r.goal === 'string' ? r.goal : r.goal.id
        const list = byGoal.get(gid) ?? []
        if (list.length < 3) list.push({ date: dayOf(r.date), value: r.value })
        byGoal.set(gid, list)
      }
      return json({
        goals: (goalsRes.docs as Goal[]).map((g) => ({
          id: g.id,
          name: g.name,
          unit: g.unit ?? null,
          started: dayOf(g.date),
          finished: dayOf(g.endDate),
          last_records: byGoal.get(g.id) ?? [],
        })),
      })
    },
  })

  const create_goal = betaZodTool({
    name: 'create_goal',
    description: 'Создать новую цель с единицей измерения дневных записей (сигарет, секунд, раз, страниц).',
    inputSchema: z.object({
      name: z.string().min(1),
      date: DateStr.optional().describe('дата старта; по умолчанию сегодня'),
      unit: z.string().optional(),
      notes: z.string().optional(),
    }),
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'goals',
        data: { name: input.name, date: input.date ?? ctx.today, unit: input.unit, notes: input.notes },
      })) as Goal
      actions.push({
        kind: 'create',
        collection: 'goals',
        id: rec.id,
        label: `ЦЕЛЬ · ${input.name}`,
        details: input.unit ? [`единица: ${input.unit}`] : undefined,
      })
      return json({ ok: true, id: rec.id })
    },
  })

  const log_goal = betaZodTool({
    name: 'log_goal',
    description:
      'Записать значение по цели за день («сегодня 5 сигарет», «скакалка 90 секунд»). Если запись за этот день уже есть — она будет заменена, не продублирована.',
    inputSchema: z.object({
      goal_id: z.string().min(1).describe('id из get_goals'),
      date: DateStr,
      value: z.number().describe('значение за день в единицах цели'),
    }),
    run: async (input) => {
      let goal: Goal
      try {
        goal = (await payload.findByID({ collection: 'goals', id: input.goal_id, depth: 0 })) as Goal
      } catch {
        return json({ ok: false, error: 'цель не найдена' })
      }
      const existing = await payload.find({
        collection: 'goal-activity-records',
        where: { goal: { equals: goal.id } },
        sort: '-date',
        limit: 500,
        depth: 0,
      })
      const sameDay = (existing.docs as GoalActivityRecord[]).find((r) => dayOf(r.date) === input.date)
      const unit = goal.unit ? ` ${goal.unit}` : ''
      if (sameDay) {
        await payload.update({ collection: 'goal-activity-records', id: sameDay.id, data: { value: input.value } })
        actions.push({
          kind: 'update',
          collection: 'goal-activity-records',
          id: sameDay.id,
          label: `ЦЕЛЬ · ${goal.name} · ${shortDay(input.date)} · ${sameDay.value} → ${input.value}${unit}`,
        })
        return json({ ok: true, id: sameDay.id, replaced_value: sameDay.value, value: input.value })
      }
      const rec = (await payload.create({
        collection: 'goal-activity-records',
        data: { goal: goal.id, date: input.date, value: input.value },
      })) as GoalActivityRecord
      // Серия: сколько дней подряд (включая этот) по цели есть запись
      const loggedDays = new Set((existing.docs as GoalActivityRecord[]).map((r) => dayOf(r.date)))
      let streak = 1
      const cursor = new Date(`${input.date}T00:00:00Z`)
      for (;;) {
        cursor.setUTCDate(cursor.getUTCDate() - 1)
        if (!loggedDays.has(cursor.toISOString().slice(0, 10))) break
        streak += 1
      }
      actions.push({
        kind: 'create',
        collection: 'goal-activity-records',
        id: rec.id,
        label: `ЦЕЛЬ · ${goal.name} · ${shortDay(input.date)} · ${input.value}${unit}`,
      })
      return json({ ok: true, id: rec.id, value: input.value, days_in_a_row: streak })
    },
  })

  /* =============================== ПАМЯТЬ =============================== */

  const remember = betaZodTool({
    name: 'remember',
    description:
      'Оставить себе заметку на будущие разговоры: обещание или план босса («в четверг пойду на ноги»), важное обстоятельство («болит левое колено», «в отпуске до двадцатого»), личное, что он рассказал. Одна мысль — одна заметка, коротко, с датой словами, если она важна. Не записывай сюда то, что уже лежит в терминале (тренировки, долги, замеры), и мелочи на один раз.',
    inputSchema: z.object({
      text: z.string().min(3).max(300),
    }),
    run: async ({ text }) => {
      const note = await payload.create({ collection: 'assistant-notes', data: { text } })
      // Память не бесконечная: держим последние 40 заметок
      const old = await payload.find({ collection: 'assistant-notes', sort: '-createdAt', limit: 100, depth: 0 })
      for (const stale of old.docs.slice(40)) {
        await payload.delete({ collection: 'assistant-notes', id: stale.id })
      }
      return json({ ok: true, id: note.id })
    },
  })

  const forget = betaZodTool({
    name: 'forget',
    description:
      'Убрать свою заметку, которая больше не нужна: обещание выполнено, план отменён, босс попросил забыть. id — из списка заметок в начале сессии или из ответа remember.',
    inputSchema: z.object({
      note_id: z.string().min(1),
    }),
    run: async ({ note_id }) => {
      try {
        await payload.delete({ collection: 'assistant-notes', id: note_id })
        return json({ ok: true })
      } catch {
        return json({ ok: false, error: 'заметка не найдена' })
      }
    },
  })

  /* =============================== ЗНАНИЯ =============================== */

  const get_courses = betaZodTool({
    name: 'get_courses',
    description: 'Список курсов с id, категорией и статусом (planned / inProgress / completed).',
    inputSchema: z.object({}),
    run: async () => {
      const res = await payload.find({ collection: 'courses', limit: 300, depth: 0, sort: 'title' })
      return json({
        courses: (res.docs as Course[]).map((c) => ({
          id: c.id,
          title: c.title,
          category: c.category,
          status: c.status,
          duration: c.duration,
          source: c.source,
        })),
      })
    },
  })

  const add_course = betaZodTool({
    name: 'add_course',
    description: 'Добавить курс в раздел «Знания». Категория — одна из фиксированных; если не подходит ни одна, спроси оператора.',
    inputSchema: z.object({
      title: z.string().min(1),
      category: z.enum(['react', 'redux', 'git', 'ui', 'gamedev']),
      duration: z.string().min(1).describe('H:MM:SS или MM:SS, например «3:01:07» или «29:55»'),
      source: z.string().min(1).describe('автор / платформа'),
      status: z.enum(['planned', 'inProgress', 'completed']).default('planned'),
      link: z.string().optional(),
      description: z.string().optional(),
    }),
    run: async (input) => {
      const rec = (await payload.create({
        collection: 'courses',
        data: {
          title: input.title,
          category: input.category,
          duration: input.duration,
          source: input.source,
          status: input.status,
          link: input.link ?? null,
          description: input.description ?? null,
        },
      })) as Course
      actions.push({
        kind: 'create',
        collection: 'courses',
        id: rec.id,
        label: `КУРС · ${input.title}`,
        details: [input.source, input.duration, input.status],
      })
      return json({ ok: true, id: rec.id })
    },
  })

  const set_course_status = betaZodTool({
    name: 'set_course_status',
    description: 'Сменить статус курса: начал (inProgress), закончил (completed), отложил (planned). id из get_courses.',
    inputSchema: z.object({
      id: z.string().min(1),
      status: z.enum(['planned', 'inProgress', 'completed']),
    }),
    run: async ({ id, status }) => {
      let course: Course
      try {
        course = (await payload.findByID({ collection: 'courses', id, depth: 0 })) as Course
      } catch {
        return json({ ok: false, error: 'курс не найден' })
      }
      await payload.update({ collection: 'courses', id, data: { status } })
      const STATUS_RU: Record<string, string> = { planned: 'запланирован', inProgress: 'в процессе', completed: 'завершён' }
      actions.push({
        kind: 'update',
        collection: 'courses',
        id,
        label: `КУРС · ${course.title} · ${STATUS_RU[status]}`,
      })
      return json({ ok: true, id, status })
    },
  })

  return [
    // тело
    find_exercises,
    get_recent_workouts,
    log_workout,
    log_skip,
    log_body,
    get_body_log,
    create_exercise,
    search_exercise_images,
    add_exercise_photos,
    get_substances,
    log_intake,
    add_substance,
    // финансы
    get_finances,
    add_debt,
    add_potential_debt,
    close_debt,
    add_planned_payment,
    add_income,
    add_desired_expense,
    // цели
    get_goals,
    create_goal,
    log_goal,
    // память
    remember,
    forget,
    // знания
    get_courses,
    add_course,
    set_course_status,
  ]
}
