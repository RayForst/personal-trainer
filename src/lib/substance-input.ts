import type { Substance } from '@/payload-types'
import {
  MAX_SUBSTANCE_COMPONENTS,
  isSubstanceKind,
  isSubstanceUnit,
  type SubstanceComponent,
} from '@/lib/substances'

export type SubstanceInput = Pick<
  Substance,
  'name' | 'kind' | 'dose' | 'unit' | 'active' | 'notes'
> & {
  /** Нет в запросе — состав не трогаем (клиент, который про него не знает, его не сотрёт) */
  components?: SubstanceComponent[]
}

/** Число из поля ввода: число как есть, строка с запятой или точкой; пусто → null */
function toNumber(v: unknown): number | null | typeof NaN {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && v.trim())
    return Number(v.trim().replace(/\s+/g, '').replace(',', '.'))
  return null
}

/**
 * Строки состава из формы или из распознавания. Строки без названия
 * отбрасываются; нечисловые количество/процент обнуляются, а не роняют запись.
 */
export function parseComponents(value: unknown): SubstanceComponent[] {
  if (!Array.isArray(value)) return []
  const out: SubstanceComponent[] = []
  for (const row of value) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 120) : ''
    if (!name) continue
    const amount = toNumber(r.amount)
    const nrv = toNumber(r.nrv)
    out.push({
      name,
      amount: amount != null && Number.isFinite(amount) && amount >= 0 ? amount : null,
      unit: typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim().slice(0, 24) : null,
      nrv: nrv != null && Number.isFinite(nrv) && nrv >= 0 ? nrv : null,
    })
    if (out.length >= MAX_SUBSTANCE_COMPONENTS) break
  }
  return out
}

/**
 * Тело запроса формы «вещество» → данные для Payload.
 * Возвращает текст ошибки, если запись сохранять нельзя.
 */
export function parseSubstanceInput(body: unknown): SubstanceInput | { error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>

  const name = typeof b.name === 'string' ? b.name.trim() : ''
  if (!name) return { error: 'Введите название вещества' }

  // Дозировка приходит числом или строкой из поля ввода («0,5»)
  const dose = toNumber(b.dose)
  if (dose != null && (!Number.isFinite(dose) || dose < 0)) {
    return { error: 'Дозировка должна быть неотрицательным числом' }
  }

  return {
    name,
    kind: isSubstanceKind(b.kind) ? b.kind : 'vitamin',
    dose,
    // Единица без дозировки ничего не значит
    unit: dose != null && isSubstanceUnit(b.unit) ? b.unit : null,
    active: b.active !== false,
    notes: typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : null,
    ...(Array.isArray(b.components) && { components: parseComponents(b.components) }),
  }
}
