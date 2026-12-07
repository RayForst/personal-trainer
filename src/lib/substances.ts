/**
 * Вещества — то, что оператор принимает: витамины, лекарства, спортивные добавки.
 * Общие для сервера и клиента справочники вида/единиц и работа с датой приёма.
 */

export type SubstanceKind = 'vitamin' | 'medication' | 'supplement'

export const SUBSTANCE_KINDS: ReadonlyArray<{ value: SubstanceKind; label: string; plural: string }> = [
  { value: 'vitamin', label: 'Витамин', plural: 'Витамины' },
  { value: 'medication', label: 'Лекарство', plural: 'Лекарства' },
  { value: 'supplement', label: 'Спортивная добавка', plural: 'Добавки' },
]

export const SUBSTANCE_KIND_LABEL: Record<SubstanceKind, string> = {
  vitamin: 'Витамин',
  medication: 'Лекарство',
  supplement: 'Добавка',
}

/** Трёхбуквенная метка для плашек поверх визуализации тела */
export const SUBSTANCE_KIND_SHORT: Record<SubstanceKind, string> = {
  vitamin: 'ВИТ',
  medication: 'ЛЕК',
  supplement: 'ДОБ',
}

export function isSubstanceKind(v: unknown): v is SubstanceKind {
  return v === 'vitamin' || v === 'medication' || v === 'supplement'
}

export type SubstanceUnit = 'mg' | 'mcg' | 'g' | 'iu' | 'ml' | 'tablet' | 'capsule' | 'drop' | 'scoop'

/** label — подпись после числа («2000 МЕ», «1 таб.») */
export const SUBSTANCE_UNITS: ReadonlyArray<{ value: SubstanceUnit; label: string }> = [
  { value: 'mg', label: 'мг' },
  { value: 'mcg', label: 'мкг' },
  { value: 'g', label: 'г' },
  { value: 'iu', label: 'МЕ' },
  { value: 'ml', label: 'мл' },
  { value: 'tablet', label: 'таб.' },
  { value: 'capsule', label: 'капс.' },
  { value: 'drop', label: 'кап.' },
  { value: 'scoop', label: 'порц.' },
]

export function isSubstanceUnit(v: unknown): v is SubstanceUnit {
  return SUBSTANCE_UNITS.some((u) => u.value === v)
}

/** «2000 МЕ» / «1 таб.»; пусто, если дозировка не указана */
export function formatDose(dose: number | null | undefined, unit: string | null | undefined): string {
  if (dose == null || !Number.isFinite(dose)) return ''
  const label = SUBSTANCE_UNITS.find((u) => u.value === unit)?.label ?? ''
  const num = dose.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
  return label ? `${num} ${label}` : num
}

/* ---- Состав ----
   Одна запись справочника — то, что глотаешь за раз. У комплекса внутри много
   веществ: они лежат списком компонентов, единица — текстом как на этикетке
   («мкг RE», «мг α-TE»), потому что у состава единиц больше, чем у дозы. */

export interface SubstanceComponent {
  name: string
  amount?: number | null
  unit?: string | null
  /** % от суточной нормы (NRV) */
  nrv?: number | null
}

/** Потолок строк состава: самые длинные этикетки комплексов — 30–40 позиций */
export const MAX_SUBSTANCE_COMPONENTS = 80

/** «800 мкг RE»; пусто, если количество не указано */
export function formatComponentAmount(c: Pick<SubstanceComponent, 'amount' | 'unit'>): string {
  if (c.amount == null || !Number.isFinite(c.amount)) return ''
  const num = c.amount.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
  return c.unit ? `${num} ${c.unit}` : num
}

/* ---- День приёма ----
   Отметка привязана к КАЛЕНДАРНОМУ дню оператора, а не к моменту времени.
   День ходит по API строкой YYYY-MM-DD, в базе лежит полночь UTC этого дня —
   так день не «съезжает» при смене часового пояса или у полуночи. */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function isDayKey(v: unknown): v is string {
  return typeof v === 'string' && DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`))
}

/** YYYY-MM-DD → ISO-момент, который хранится в базе */
export function dayKeyToStored(day: string): string {
  return `${day}T00:00:00.000Z`
}

/** Значение из базы → YYYY-MM-DD */
export function storedToDayKey(stored: string): string {
  return new Date(stored).toISOString().slice(0, 10)
}

/** Сегодня (или переданная дата) по ЛОКАЛЬНОМУ календарю оператора */
export function localDayKey(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Сдвиг дня на delta суток (арифметика в UTC — без сюрпризов перевода часов) */
export function shiftDayKey(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}
