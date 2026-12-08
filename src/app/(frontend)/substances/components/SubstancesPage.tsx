'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Substance } from '@/payload-types'
import { showToast } from '@/lib/toast'
import { useTerminalDataChanged } from '@/lib/terminal-events'
import { emitSubstancesChanged } from '@/lib/substance-events'
import {
  SUBSTANCE_KINDS,
  SUBSTANCE_KIND_LABEL,
  MAX_SUBSTANCE_COMPONENTS,
  SUBSTANCE_UNITS,
  formatComponentAmount,
  formatDose,
  isSubstanceKind,
  isSubstanceUnit,
  localDayKey,
  shiftDayKey,
  type SubstanceKind,
  type SubstanceUnit,
} from '@/lib/substances'
import { confirmAction } from '../../components/ConfirmDialog'

/** Строка состава в форме: числа — строками, пока их набирают */
interface FormComponent {
  name: string
  amount: string
  unit: string
  nrv: string
}

const emptyComponent: FormComponent = { name: '', amount: '', unit: 'мг', nrv: '' }

const emptyForm = {
  name: '',
  kind: 'vitamin' as SubstanceKind,
  dose: '',
  unit: 'mg' as SubstanceUnit,
  active: true,
  notes: '',
  components: [] as FormComponent[],
}

/** Ответ /api/substances/recognize */
interface RecognizedLabel {
  name?: string
  kind?: string
  dose?: number | null
  unit?: string | null
  notes?: string
  components?: { name: string; amount?: number | null; unit?: string | null; nrv?: number | null }[]
  error?: string
}

const numToField = (n: number | null | undefined) => (n != null ? String(n) : '')

const toFormComponents = (
  list: RecognizedLabel['components'] | Substance['components'],
): FormComponent[] =>
  (list ?? []).map((c) => ({
    name: c.name,
    amount: numToField(c.amount),
    unit: c.unit || '',
    nrv: numToField(c.nrv),
  }))

const KIND_ORDER: Record<SubstanceKind, number> = { vitamin: 0, supplement: 1, medication: 2 }

/** Ключ отметки «вещество принято в этот день» */
const intakeKey = (substanceId: string, day: string) => `${substanceId}|${day}`

/** Сколько дней видно в полосе календаря */
const WINDOW_DAYS = 7

const minDay = (a: string, b: string) => (a < b ? a : b)

/** Полдень локального дня — для подписей (день недели, число, месяц) */
const dayToDate = (day: string) => new Date(`${day}T12:00:00`)

const inputCls =
  'py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]'
const iconBtnCls =
  'flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 transition-colors'

interface SubstancesPageProps {
  /** Встроенный режим — без внешней обёртки страницы (для вкладок «Тела») */
  embedded?: boolean
}

export default function SubstancesPage({ embedded = false }: SubstancesPageProps = {}) {
  const [substances, setSubstances] = useState<Substance[]>([])
  const [loading, setLoading] = useState(true)
  /** Отметки приёма за загруженные недели: ключи intakeKey() */
  const [intakes, setIntakes] = useState<Set<string>>(new Set())
  /** Отметки, запрос по которым ещё в пути (защита от двойного клика) */
  const [pending, setPending] = useState<Set<string>>(new Set())

  // «Сегодня» — по часам оператора, поэтому только на клиенте (не при SSR)
  const [today, setToday] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  /** Последний день полосы календаря: по умолчанию сегодня — будущего в полосе нет */
  const [windowEnd, setWindowEnd] = useState<string | null>(null)

  const [filterKind, setFilterKind] = useState<SubstanceKind | ''>('')
  const [searchQuery, setSearchQuery] = useState('')

  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<Substance | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [recognizing, setRecognizing] = useState(false)

  // Вкладка могла пролежать открытой до утра (PWA на телефоне): при возврате
  // пересчитываем «сегодня» и, если смотрели на вчерашнее «сегодня», идём за ним
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === 'hidden') return
      const now = localDayKey()
      setToday((prevToday) => {
        if (prevToday !== now) {
          setDay((d) => (d === null || d === prevToday ? now : d))
          setWindowEnd((w) => (w === null || w === prevToday ? now : w))
        }
        return now
      })
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])

  const fetchSubstances = useCallback(async () => {
    try {
      const res = await fetch('/api/substances')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = (await res.json()) as { docs?: Substance[] }
      setSubstances(data.docs || [])
    } catch (error) {
      console.error('Error fetching substances:', error)
      showToast.error('Ошибка загрузки веществ')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchSubstances()
  }, [fetchSubstances])

  const weekStart = useMemo(
    () => (windowEnd ? shiftDayKey(windowEnd, -(WINDOW_DAYS - 1)) : null),
    [windowEnd],
  )

  const fetchIntakes = useCallback(async (from: string) => {
    const to = shiftDayKey(from, 6)
    try {
      const res = await fetch(`/api/substance-intakes?from=${from}&to=${to}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = (await res.json()) as { intakes?: { substance: string; day: string }[] }
      setIntakes((prev) => {
        // Неделю заменяем целиком, остальные загруженные недели не трогаем
        const next = new Set<string>()
        prev.forEach((k) => {
          const d = k.slice(-10)
          if (d < from || d > to) next.add(k)
        })
        for (const i of data.intakes || []) next.add(intakeKey(i.substance, i.day))
        return next
      })
    } catch (error) {
      console.error('Error fetching substance intakes:', error)
      showToast.error('Ошибка загрузки отметок приёма')
    }
  }, [])

  useEffect(() => {
    if (weekStart) void fetchIntakes(weekStart)
  }, [weekStart, fetchIntakes])

  // Записи, сделанные мимо этой страницы (консоль оператора)
  useTerminalDataChanged(() => {
    void fetchSubstances()
    if (weekStart) void fetchIntakes(weekStart)
  })

  /** Что показываем в списке дня: всё, что принимаю сейчас + то, что в этот день было принято */
  const substancesForDay = useCallback(
    (d: string) =>
      substances
        .filter((s) => s.active !== false || intakes.has(intakeKey(s.id, d)))
        .sort(
          (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'ru'),
        ),
    [substances, intakes],
  )

  const dayStats = useCallback(
    (d: string) => {
      const list = substancesForDay(d)
      return {
        total: list.length,
        taken: list.filter((s) => intakes.has(intakeKey(s.id, d))).length,
      }
    },
    [substancesForDay, intakes],
  )

  const toggleIntake = async (substance: Substance, d: string) => {
    const key = intakeKey(substance.id, d)
    if (pending.has(key)) return
    const taken = !intakes.has(key)

    const apply = (value: boolean) =>
      setIntakes((prev) => {
        const next = new Set(prev)
        if (value) next.add(key)
        else next.delete(key)
        return next
      })
    const setBusy = (busy: boolean) =>
      setPending((prev) => {
        const next = new Set(prev)
        if (busy) next.add(key)
        else next.delete(key)
        return next
      })

    apply(taken) // сразу показываем — отметка должна ощущаться мгновенной
    setBusy(true)
    try {
      const res = await fetch('/api/substance-intakes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ substance: substance.id, day: d, taken }),
      })
      if (!res.ok) throw new Error('Failed to save')
      apply(taken) // на случай, если фоновая перезагрузка успела затереть
      emitSubstancesChanged() // бейдж приёма на визуализации тела
    } catch (error) {
      console.error('Error saving substance intake:', error)
      apply(!taken)
      showToast.error('Отметка не сохранилась')
    } finally {
      setBusy(false)
    }
  }

  const openCreateModal = () => {
    setEditing(null)
    setForm({ ...emptyForm, kind: filterKind || 'vitamin' })
    setShowModal(true)
  }

  const openEditModal = (s: Substance) => {
    setEditing(s)
    setForm({
      name: s.name,
      kind: s.kind,
      dose: numToField(s.dose),
      unit: s.unit || 'mg',
      active: s.active !== false,
      notes: s.notes || '',
      components: toFormComponents(s.components),
    })
    setShowModal(true)
  }

  const closeModal = () => {
    setShowModal(false)
    setEditing(null)
    setForm(emptyForm)
  }

  /** Фото этикетки → заполненная форма. Ничего не сохраняет: оператор проверяет и жмёт «Добавить» */
  const handleLabelPhotos = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (files.length === 0) return
    const body = new FormData()
    files.forEach((f) => body.append('files', f))
    setRecognizing(true)
    try {
      const res = await fetch('/api/substances/recognize', { method: 'POST', body })
      const data = (await res.json().catch(() => ({}))) as RecognizedLabel
      if (!res.ok) throw new Error(data.error || 'Ошибка распознавания')
      const components = toFormComponents(data.components)
      setForm((f) => ({
        ...f,
        name: data.name || f.name,
        kind: isSubstanceKind(data.kind) ? data.kind : f.kind,
        dose: data.dose != null ? String(data.dose) : f.dose,
        unit: isSubstanceUnit(data.unit) ? data.unit : f.unit,
        notes: data.notes || f.notes,
        components: components.length > 0 ? components : f.components,
      }))
      showToast.success(
        components.length > 0
          ? `Распознано, в составе ${components.length} поз. Проверьте и сохраните`
          : 'Распознано без состава. Проверьте и сохраните',
      )
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'Ошибка распознавания')
    } finally {
      setRecognizing(false)
    }
  }

  const setComponent = (idx: number, patch: Partial<FormComponent>) =>
    setForm((f) => ({
      ...f,
      components: f.components.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) {
      showToast.error('Введите название вещества')
      return
    }

    setSaving(true)
    try {
      const res = await fetch(editing ? `/api/substances/${editing.id}` : '/api/substances', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Пустые строки состава (без названия) сервер отбросит сам
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error || 'Ошибка сохранения')
      }

      showToast.success(editing ? 'Вещество обновлено' : 'Вещество добавлено')
      closeModal()
      void fetchSubstances()
      emitSubstancesChanged()
    } catch (error) {
      console.error('Error saving substance:', error)
      showToast.error(error instanceof Error ? error.message : 'Ошибка сохранения')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (s: Substance) => {
    const confirmed = await confirmAction(`Удалить «${s.name}» вместе с историей приёма?`)
    if (!confirmed) return

    try {
      const res = await fetch(`/api/substances/${s.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Failed to delete')
      showToast.success('Вещество удалено')
      void fetchSubstances()
      emitSubstancesChanged()
    } catch (error) {
      console.error('Error deleting substance:', error)
      showToast.error('Ошибка удаления')
    }
  }

  const catalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return substances.filter(
      (s) => (!filterKind || s.kind === filterKind) && (!q || s.name.toLowerCase().includes(q)),
    )
  }, [substances, filterKind, searchQuery])

  const ready =
    !loading && today !== null && day !== null && windowEnd !== null && weekStart !== null

  const goToday = () => {
    if (!today) return
    setDay(today)
    setWindowEnd(today)
  }

  /** Листаем полосу на неделю; выбранный день едет вместе с ней (тот же день недели) */
  const shiftWindow = (delta: number) => {
    if (!today || !day || !windowEnd) return
    setWindowEnd(minDay(today, shiftDayKey(windowEnd, delta)))
    setDay(minDay(today, shiftDayKey(day, delta)))
  }

  const dayPanel = () => {
    if (!ready) return null
    const list = substancesForDay(day)
    const stats = dayStats(day)
    const daysAgo = Math.round(
      (Date.parse(`${today}T00:00:00.000Z`) - Date.parse(`${day}T00:00:00.000Z`)) / 86_400_000,
    )
    const relative = daysAgo === 0 ? 'сегодня' : daysAgo === 1 ? 'вчера' : `${daysAgo} дн. назад`
    const dayLabel = dayToDate(day).toLocaleDateString('ru-RU', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
    })

    return (
      <section className="bg-white rounded-xl shadow-sm mb-6 overflow-hidden">
        <div className="flex items-center gap-3 px-4 pt-4 pb-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="m-0 t-section-title truncate">{dayLabel}</h2>
            <div className="subst-day-sub">
              <span>{relative}</span>
              {day !== today && (
                <button type="button" onClick={goToday}>
                  на сегодня →
                </button>
              )}
            </div>
          </div>
          {stats.total > 0 && (
            <span
              className={`subst-counter ml-auto ${stats.taken === stats.total ? 'subst-counter--full' : ''}`}
              aria-label={`Принято ${stats.taken} из ${stats.total}`}
            >
              {stats.taken}/{stats.total}
            </span>
          )}
        </div>

        {/* Полоса из 7 дней, последний — сегодня; стрелки листают по неделе.
            Клик по дню — перейти к нему и поправить отметки */}
        <div className="subst-strip px-4 sm:px-5 pb-4">
          <button
            type="button"
            className="subst-strip__nav"
            onClick={() => shiftWindow(-WINDOW_DAYS)}
            aria-label="Неделей раньше"
          >
            <ChevronLeft size={18} aria-hidden />
          </button>
          <div className="subst-week">
            {Array.from({ length: WINDOW_DAYS }, (_, i) => shiftDayKey(weekStart, i)).map((d) => {
              const s = dayStats(d)
              const state =
                s.total === 0 ? 'empty' : s.taken === s.total ? 'full' : s.taken > 0 ? 'part' : 'none'
              const date = dayToDate(d)
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDay(d)}
                  aria-pressed={d === day}
                  aria-label={`${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}: принято ${s.taken} из ${s.total}`}
                  className={`subst-week__day subst-week__day--${state} ${
                    d === day ? 'subst-week__day--selected' : ''
                  } ${d === today ? 'subst-week__day--today' : ''}`}
                >
                  <span className="subst-week__dow">
                    {d === today ? 'сег' : date.toLocaleDateString('ru-RU', { weekday: 'short' })}
                  </span>
                  <span className="subst-week__num">{date.getDate()}</span>
                  <span className="subst-week__dots" aria-hidden>
                    {s.total === 0
                      ? '·'
                      : s.total <= 6
                        ? Array.from({ length: s.total }, (_, k) => (
                            <i key={k} className={k < s.taken ? 'on' : ''} />
                          ))
                        : `${s.taken}/${s.total}`}
                  </span>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            className="subst-strip__nav"
            onClick={() => shiftWindow(WINDOW_DAYS)}
            disabled={windowEnd >= today}
            aria-label="Неделей позже"
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>

        <div className="border-t border-gray-200 p-4 sm:p-5">
          {list.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 py-4 px-4 border border-dashed border-gray-200 rounded-lg text-gray-500">
              <span>
                {substances.length === 0
                  ? 'Справочник пуст — заведите то, что принимаете, и отмечайте приём по дням'
                  : 'Сейчас ничего не принимаете: включите «Принимаю сейчас» у нужного вещества'}
              </span>
              {substances.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="bg-transparent border-none p-0 text-green-600 uppercase tracking-wider text-sm cursor-pointer hover:underline"
                >
                  Добавить →
                </button>
              )}
            </div>
          ) : (
            <ul className="subst-checklist">
              {list.map((s) => {
                const taken = intakes.has(intakeKey(s.id, day))
                const dose = formatDose(s.dose, s.unit)
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={taken}
                      onClick={() => void toggleIntake(s, day)}
                      className={`subst-check ${taken ? 'subst-check--taken' : ''}`}
                    >
                      <span className="subst-check__mark" aria-hidden>
                        {taken && <Check size={16} strokeWidth={3} />}
                      </span>
                      <span className="subst-check__body">
                        <span className="subst-check__name">{s.name}</span>
                        {(dose || s.components?.length) && (
                          <span className="subst-check__dose">
                            {[dose, s.components?.length ? `в составе ${s.components.length}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </span>
                      <span className={`term-tag subst-tag--${s.kind} shrink-0`}>
                        {SUBSTANCE_KIND_LABEL[s.kind]}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>
    )
  }

  const content = (
    <main className="center-content flex-1 min-h-0 flex flex-col gap-6 p-6 overflow-y-auto min-w-0 w-full transition-[margin] duration-300 ease-in-out">
      <div className="w-full">
        <div className="flex justify-between items-center gap-4 flex-wrap mb-6">
          <h1 className="m-0 t-page-title">Вещества</h1>
          <button
            className="border border-green-600 text-green-600 px-4 py-2 rounded text-sm font-medium cursor-pointer transition-all duration-200 hover:bg-green-600 hover:text-white"
            onClick={openCreateModal}
          >
            + Добавить вещество
          </button>
        </div>

        {!ready ? (
          <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
            Загрузка...
          </div>
        ) : (
          <>
            {dayPanel()}

            {substances.length > 0 && (
              <>
                <h2 className="t-subtle-title m-0 mb-3">{'// Справочник'}</h2>
                <div className="flex flex-wrap items-center gap-2 mb-4">
                  <button
                    type="button"
                    className={`subst-chip ${filterKind === '' ? 'subst-chip--on' : ''}`}
                    aria-pressed={filterKind === ''}
                    onClick={() => setFilterKind('')}
                  >
                    Все · {substances.length}
                  </button>
                  {SUBSTANCE_KINDS.map((k) => (
                    <button
                      key={k.value}
                      type="button"
                      className={`subst-chip ${filterKind === k.value ? 'subst-chip--on' : ''}`}
                      aria-pressed={filterKind === k.value}
                      onClick={() => setFilterKind(filterKind === k.value ? '' : k.value)}
                    >
                      {k.plural} · {substances.filter((s) => s.kind === k.value).length}
                    </button>
                  ))}
                  <input
                    type="search"
                    placeholder="Поиск по названию..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="flex-1 min-w-[180px] py-2 px-3 border-2 border-gray-200 rounded-lg text-sm"
                    aria-label="Поиск по названию"
                  />
                </div>

                {catalog.length === 0 ? (
                  <div className="text-center text-gray-500 py-10 bg-white rounded-xl shadow-sm">
                    Ничего не найдено. Попробуйте изменить фильтр.
                  </div>
                ) : (
                  <div className="subst-catalog">
                    {catalog.map((s) => {
                      const dose = formatDose(s.dose, s.unit)
                      return (
                        <div
                          key={s.id}
                          className={`subst-card bg-white rounded-xl p-4 sm:p-5 shadow-sm transition-all hover:shadow-md min-w-0 ${
                            s.active === false ? 'subst-card--off' : ''
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex-1 min-w-0">
                              <h3 className="m-0 mb-2 t-card-title break-words">{s.name}</h3>
                              <div className="flex gap-2 flex-wrap">
                                <span className={`term-tag subst-tag--${s.kind}`}>
                                  {SUBSTANCE_KIND_LABEL[s.kind]}
                                </span>
                                {dose && <span className="term-tag term-tag--muted">{dose}</span>}
                                {s.active === false && (
                                  <span className="term-tag term-tag--muted">не принимаю</span>
                                )}
                              </div>
                            </div>
                            <div className="flex gap-2 shrink-0">
                              <button
                                className={`${iconBtnCls} text-blue-600 hover:bg-blue-50 hover:border-blue-100`}
                                onClick={() => openEditModal(s)}
                                title="Редактировать"
                                aria-label={`Редактировать: ${s.name}`}
                              >
                                <Pencil size={18} strokeWidth={2} aria-hidden />
                              </button>
                              <button
                                className={`${iconBtnCls} text-red-500 hover:bg-red-50 hover:border-red-100`}
                                onClick={() => void handleDelete(s)}
                                title="Удалить"
                                aria-label={`Удалить: ${s.name}`}
                              >
                                <Trash2 size={18} strokeWidth={2} aria-hidden />
                              </button>
                            </div>
                          </div>
                          {s.notes && (
                            <p className="mt-3 mb-0 text-gray-500 text-sm leading-relaxed whitespace-pre-line break-words">
                              {s.notes}
                            </p>
                          )}
                          {s.components && s.components.length > 0 && (
                            <details className="subst-comp">
                              <summary>Состав · {s.components.length}</summary>
                              <ul className="subst-comp__list">
                                {s.components.map((c, i) => (
                                  <li key={c.id ?? i}>
                                    <span className="subst-comp__name">{c.name}</span>
                                    <span className="subst-comp__amount">
                                      {formatComponentAmount(c)}
                                    </span>
                                    <span className="subst-comp__nrv">
                                      {c.nrv != null ? `${c.nrv}%` : ''}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Модалка создания / редактирования. Портал в body: раздел встроен в панель
          «Тела», а у предков бывают transform/overflow — fixed внутри них
          привязался бы к панели, а не к экрану */}
      {showModal &&
        createPortal(
          <div
            className="subst-modal fixed inset-0 bg-black/50 flex items-center justify-center z-[1100] p-2 sm:p-4"
            onClick={closeModal}
          >
            <div
              className="bg-white rounded-xl w-full max-w-[600px] lg:max-w-[1040px] max-h-[94vh] overflow-hidden shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={editing ? 'Редактировать вещество' : 'Новое вещество'}
            >
              <div className="flex justify-between items-center p-4 sm:p-6 border-b border-gray-200 shrink-0">
                <h2 className="m-0 t-section-title">
                  {editing ? 'Редактировать вещество' : 'Новое вещество'}
                </h2>
                <button
                  type="button"
                  className="bg-transparent border-none text-3xl leading-none text-gray-500 cursor-pointer p-2 -m-2 rounded hover:bg-gray-100 hover:text-gray-800 transition-colors shrink-0"
                  onClick={closeModal}
                  aria-label="Закрыть"
                >
                  ×
                </button>
              </div>
              {/* Поля прокручиваются, кнопки сохранения всегда на виду — состав бывает на 20+ строк */}
              <form className="flex flex-col min-h-0" onSubmit={handleSubmit}>
                <div className="p-4 sm:p-6 overflow-y-auto min-h-0 flex flex-col gap-5">
                  <label className={`subst-scan ${recognizing ? 'subst-scan--busy' : ''}`}>
                    <Camera size={22} strokeWidth={1.75} aria-hidden className="shrink-0" />
                    <span className="min-w-0">
                      <span className="subst-scan__title">
                        {recognizing ? 'Читаю этикетку…' : 'Заполнить по фото этикетки'}
                      </span>
                      <span className="subst-scan__hint">
                        {recognizing
                          ? 'Обычно 10–20 секунд'
                          : 'Название, дозировка и весь состав — сами. Можно несколько фото одной упаковки'}
                      </span>
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      disabled={recognizing}
                      onChange={(e) => {
                        void handleLabelPhotos(e.target.files)
                        e.target.value = ''
                      }}
                    />
                  </label>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-8">
                    <div className="flex flex-col gap-5 min-w-0">
                      <div className="flex flex-col gap-2">
                        <label htmlFor="subst-name" className="font-semibold text-gray-600 text-sm">
                          Название *
                        </label>
                        <input
                          id="subst-name"
                          type="text"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                          placeholder="Например, Витамин D3"
                          className={inputCls}
                          required
                        />
                      </div>

                      <div className="flex flex-col gap-2">
                        <span className="font-semibold text-gray-600 text-sm">Вид</span>
                        <div
                          className="flex flex-wrap gap-2"
                          role="radiogroup"
                          aria-label="Вид вещества"
                        >
                          {SUBSTANCE_KINDS.map((k) => (
                            <button
                              key={k.value}
                              type="button"
                              role="radio"
                              aria-checked={form.kind === k.value}
                              className={`subst-chip ${form.kind === k.value ? 'subst-chip--on' : ''}`}
                              onClick={() => setForm({ ...form, kind: k.value })}
                            >
                              {k.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <label htmlFor="subst-dose" className="font-semibold text-gray-600 text-sm">
                          Дозировка за приём
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="subst-dose"
                            type="text"
                            inputMode="decimal"
                            value={form.dose}
                            onChange={(e) => setForm({ ...form, dose: e.target.value })}
                            placeholder="1"
                            className={`${inputCls} flex-1 min-w-0`}
                          />
                          <select
                            value={form.unit}
                            onChange={(e) =>
                              setForm({ ...form, unit: e.target.value as SubstanceUnit })
                            }
                            className={`${inputCls} w-32 shrink-0 cursor-pointer`}
                            aria-label="Единица дозировки"
                          >
                            {SUBSTANCE_UNITS.map((u) => (
                              <option key={u.value} value={u.value}>
                                {u.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.active}
                          onChange={(e) => setForm({ ...form, active: e.target.checked })}
                          className="mt-1 w-4 h-4 shrink-0"
                        />
                        <span>
                          <span className="block font-semibold text-gray-600 text-sm">
                            Принимаю сейчас
                          </span>
                          <span className="block text-gray-500 text-sm">
                            Попадает в ежедневный список приёма. Снимите, когда курс закончен, —
                            история останется.
                          </span>
                        </span>
                      </label>

                      <div className="flex flex-col gap-2">
                        <label
                          htmlFor="subst-notes"
                          className="font-semibold text-gray-600 text-sm"
                        >
                          Заметки
                        </label>
                        <textarea
                          id="subst-notes"
                          value={form.notes}
                          onChange={(e) => setForm({ ...form, notes: e.target.value })}
                          placeholder="Когда и как принимать, зачем, курс..."
                          rows={3}
                          className={inputCls}
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 min-w-0">
                      <span className="font-semibold text-gray-600 text-sm">
                        Состав на одну дозу
                        {form.components.length > 0 ? ` · ${form.components.length}` : ''}
                      </span>
                      {form.components.length === 0 ? (
                        <p className="m-0 text-gray-500 text-sm">
                          Для комплексов — что внутри одной таблетки или порции. У одиночного
                          вещества состав не нужен.
                        </p>
                      ) : (
                        <div className="subst-comp-rows">
                          {form.components.map((c, idx) => (
                            <div key={idx} className="subst-comp-row">
                              <input
                                type="text"
                                value={c.name}
                                onChange={(e) => setComponent(idx, { name: e.target.value })}
                                placeholder="Вещество"
                                aria-label={`Вещество, строка ${idx + 1}`}
                                className="subst-comp-row__name"
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={c.amount}
                                onChange={(e) => setComponent(idx, { amount: e.target.value })}
                                placeholder="кол-во"
                                aria-label={`Количество, строка ${idx + 1}`}
                              />
                              <input
                                type="text"
                                value={c.unit}
                                onChange={(e) => setComponent(idx, { unit: e.target.value })}
                                placeholder="ед."
                                aria-label={`Единица, строка ${idx + 1}`}
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={c.nrv}
                                onChange={(e) => setComponent(idx, { nrv: e.target.value })}
                                placeholder="% нормы"
                                aria-label={`Процент суточной нормы, строка ${idx + 1}`}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setForm({
                                    ...form,
                                    components: form.components.filter((_, i) => i !== idx),
                                  })
                                }
                                title="Убрать строку"
                                aria-label={`Убрать строку ${idx + 1}`}
                              >
                                <X size={16} strokeWidth={2} aria-hidden />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            components: [...form.components, { ...emptyComponent }],
                          })
                        }
                        disabled={form.components.length >= MAX_SUBSTANCE_COMPONENTS}
                        className="flex items-center gap-2 py-2 px-3 border-2 border-dashed border-gray-300 rounded-lg text-sm text-gray-600 hover:border-green-600 hover:text-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Plus size={18} strokeWidth={2} aria-hidden />
                        Добавить строку вручную
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-between items-center gap-3 p-4 sm:px-6 border-t border-gray-200 shrink-0">
                  <button
                    type="button"
                    className="py-3 px-6 bg-transparent text-gray-600 border border-gray-300 rounded-md text-base font-medium cursor-pointer transition-colors hover:bg-gray-100 hover:border-gray-400"
                    onClick={closeModal}
                  >
                    Отмена
                  </button>
                  <button
                    type="submit"
                    className="py-3 px-6 bg-green-600 border-none rounded-md text-base font-semibold cursor-pointer transition-colors hover:bg-green-700 disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={saving || recognizing}
                  >
                    {saving ? 'Сохранение...' : editing ? 'Сохранить' : 'Добавить'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </main>
  )

  if (embedded) {
    return <div className="flex-1 flex flex-col min-h-0 overflow-auto">{content}</div>
  }

  return (
    <div className="triptych-container relative flex w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      {content}
    </div>
  )
}
