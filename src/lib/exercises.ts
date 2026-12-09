import type { Exercise } from '@/payload-types'

/**
 * Типы упражнений — по СПОСОБУ ИЗМЕРЕНИЯ подхода, а не по виду спорта:
 *  strength  — вес + повторения (жим, тяга)
 *  cardio    — время + дистанция (дорожка, вис на время)
 *  technique — повторения + время раунда, без веса (удары по груше, скакалка,
 *              работа на лапах, бой с тенью — всё «N раз за раунд»)
 *  lfk       — ЛФК: повторения и/или время удержания, без веса
 *              (кошка-корова, птичка-собачка, поза ребёнка, вис)
 */
export type ExerciseType = 'strength' | 'cardio' | 'technique' | 'lfk'

export const EXERCISE_TYPES: ReadonlyArray<{
  value: ExerciseType
  label: string
  /** Подробная подпись для форм */
  hint: string
}> = [
  { value: 'strength', label: 'Силовое', hint: 'вес + повторения' },
  { value: 'cardio', label: 'Кардио', hint: 'время / дистанция' },
  { value: 'technique', label: 'Техника', hint: 'повторы (удары) + время раунда' },
  { value: 'lfk', label: 'ЛФК', hint: 'повторы + удержание' },
]

export const EXERCISE_TYPE_LABEL: Record<ExerciseType, string> = {
  strength: 'Силовое',
  cardio: 'Кардио',
  technique: 'Техника',
  lfk: 'ЛФК',
}

/** Короткая подпись в нижнем регистре (для тегов/списков) */
export const EXERCISE_TYPE_SHORT: Record<ExerciseType, string> = {
  strength: 'силовое',
  cardio: 'кардио',
  technique: 'техника',
  lfk: 'лфк',
}

export function isExerciseType(v: unknown): v is ExerciseType {
  return v === 'strength' || v === 'cardio' || v === 'technique' || v === 'lfk'
}

/**
 * Типы, у подхода которых поля «повторы + время» (без веса):
 * у них общая раскладка полей, статистика и метрики графика.
 */
export function isRepsTimeType(t: unknown): t is 'technique' | 'lfk' {
  return t === 'technique' || t === 'lfk'
}

/**
 * Нормализует ссылку на упражнение из справочника к id (или null).
 * Клиент может прислать id-строку, populated-объект или пустое значение.
 */
export function normalizeExerciseRef(value: unknown): string | null {
  if (!value) return null
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'object' && value !== null && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' && id ? id : null
  }
  return null
}

/** id упражнения из справочника у записи в тренировке (если привязана) */
export function getExerciseRefId(ref: string | Exercise | null | undefined): string | null {
  if (!ref) return null
  return typeof ref === 'string' ? ref : ref.id
}

/**
 * Название для отображения. Для привязанных записей — ЖИВОЕ имя из справочника
 * (если связь populated), иначе снимок `name`. Так переименование в справочнике
 * видно везде сразу, даже если каскад где-то не отработал.
 */
export function displayExerciseName(entry: {
  exercise?: string | Exercise | null
  name: string
}): string {
  const ref = entry.exercise
  if (ref && typeof ref === 'object' && ref.name) return ref.name
  return entry.name
}

/**
 * Ключ группировки для истории/графиков: привязанные записи объединяются
 * по id справочника, непривязанные (legacy) — по нормализованному имени.
 */
export function exerciseGroupKey(entry: {
  exercise?: string | Exercise | null
  name: string
}): string {
  const id = getExerciseRefId(entry.exercise)
  return id ? `id:${id}` : `name:${entry.name.trim().toLowerCase()}`
}

/**
 * «ЛФК: Кошка-корова», «Бицепс - забив грифом» → рубрика + собственно название.
 * Рубрика уходит в мелкую строку над заголовком, чтобы названия в плитках были короче
 * и ровнее. Длинные «префиксы» (>24 символов) не режем — это уже часть названия.
 */
export const splitExerciseName = (name: string): { kicker: string; title: string } => {
  const m = name.match(/^(.{1,24}?)\s*(?::|\s[-–—])\s+(.+)$/)
  const kicker = m ? m[1].trim() : ''
  let title = (m ? m[2] : name).trim()
  // Часть названий заведена КАПСОМ — в плитке приводим к обычному регистру, чтобы сетка читалась ровно
  if (/\p{Lu}{2}/u.test(title) && !/\p{Ll}/u.test(title)) title = title.toLowerCase()
  return { kicker, title: title.charAt(0).toUpperCase() + title.slice(1) }
}
