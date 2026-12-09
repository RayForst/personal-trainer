'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, GripVertical, Plus, Trash2 } from 'lucide-react'
import type { Workout } from '@/payload-types'
import { showToast } from '@/lib/toast'
import { useTerminalDataChanged } from '@/lib/terminal-events'
import { EXERCISE_TYPES, getExerciseRefId, splitExerciseName } from '@/lib/exercises'
import { confirmAction } from '../../components/ConfirmDialog'
import { invalidateExerciseCatalog } from '../../components/ExercisePicker'

interface MuscleGroup {
  id: string
  name: string
  order?: number | null
  description?: string | null
}

interface CatalogExercise {
  id: string
  name: string
  exerciseType: string
  photos?: ({ id: string; url?: string | null; sizes?: { thumb?: { url?: string | null } | null } | null } | string)[] | null
  muscleGroups?: { muscleGroup: string | { id: string }; contribution: number }[] | null
}

interface GroupStats {
  /** Упражнения группы по убыванию вклада */
  exercises: { exercise: CatalogExercise; contribution: number }[]
  /** Последний день, когда группа была в тренировке (YYYY-MM-DD) */
  lastDate: string | null
  /** Дней с этой группой за последние 30 */
  days30: number
  /** Нагрузка за 30 дней: сумма вкладов (доля) по всем упражнениям — для полоски */
  load30: number
}

const DAY = 86_400_000

const groupIdOf = (mg: string | { id: string }) => (typeof mg === 'string' ? mg : mg.id)

const thumbOf = (ex: CatalogExercise): string | null => {
  const first = ex.photos?.find((p) => typeof p === 'object' && p?.url)
  if (!first || typeof first !== 'object') return null
  return first.sizes?.thumb?.url || first.url || null
}

const typeLabel = (value: string) => EXERCISE_TYPES.find((t) => t.value === value)?.label ?? value

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** «сегодня» / «вчера» / «5 дн. назад» / «никогда» */
const agoLabel = (date: string | null): string => {
  if (!date) return 'никогда'
  const days = Math.round(
    (new Date(`${localDay(new Date())}T12:00:00`).getTime() - new Date(`${date}T12:00:00`).getTime()) / DAY,
  )
  if (days <= 0) return 'сегодня'
  if (days === 1) return 'вчера'
  return `${days} дн. назад`
}

interface MuscleGroupsPageProps {
  embedded?: boolean
  /** История тренировок (её уже грузит StatePage) — для «когда последний раз» и нагрузки */
  workouts?: Workout[]
}

/**
 * Группы мышц: список слева (перетаскивание = порядок), справа карточка выбранной
 * группы — правка на месте, статистика по истории и упражнения из справочника.
 */
export default function MuscleGroupsPage({ embedded = false, workouts = [] }: MuscleGroupsPageProps = {}) {
  const router = useRouter()
  const [groups, setGroups] = useState<MuscleGroup[]>([])
  const [exercises, setExercises] = useState<CatalogExercise[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)
  // Черновик правки выбранной группы (сохраняется по blur / Enter)
  const [draft, setDraft] = useState({ name: '', description: '' })
  // Перетаскивание
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const detailRef = useRef<HTMLElement>(null)

  const fetchAll = useCallback(async () => {
    try {
      const [gRes, eRes] = await Promise.all([fetch('/api/muscle-groups'), fetch('/api/exercises')])
      if (!gRes.ok) throw new Error('Failed to fetch')
      const g = await gRes.json()
      const list: MuscleGroup[] = g.docs || []
      setGroups(list)
      setSelectedId((cur) => (cur && list.some((x) => x.id === cur) ? cur : list[0]?.id ?? null))
      if (eRes.ok) setExercises((await eRes.json()).docs || [])
    } catch (error) {
      console.error('Error fetching muscle groups:', error)
      showToast.error('Ошибка загрузки групп мышц')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  useTerminalDataChanged((detail) => {
    if (!detail.collections || detail.collections.some((c) => c === 'exercises' || c === 'muscle-groups')) {
      fetchAll()
    }
  })

  const selected = groups.find((g) => g.id === selectedId) ?? null

  useEffect(() => {
    setDraft({ name: selected?.name ?? '', description: selected?.description ?? '' })
  }, [selected?.id, selected?.name, selected?.description])

  /** Статистика по всем группам разом: справочник + история */
  const stats = useMemo(() => {
    const map = new Map<string, GroupStats>()
    const get = (id: string) => {
      let s = map.get(id)
      if (!s) map.set(id, (s = { exercises: [], lastDate: null, days30: 0, load30: 0 }))
      return s
    }
    const byExercise = new Map<string, { groupId: string; share: number }[]>()
    exercises.forEach((ex) => {
      const entries = (ex.muscleGroups ?? []).map((e) => ({
        groupId: groupIdOf(e.muscleGroup),
        share: Math.max(0, e.contribution) / 100,
      }))
      byExercise.set(ex.id, entries)
      ;(ex.muscleGroups ?? []).forEach((e) =>
        get(groupIdOf(e.muscleGroup)).exercises.push({ exercise: ex, contribution: e.contribution }),
      )
    })
    map.forEach((s) => s.exercises.sort((a, b) => b.contribution - a.contribution))

    const since = localDay(new Date(Date.now() - 29 * DAY))
    const days30 = new Map<string, Set<string>>()
    workouts.forEach((w) => {
      if (w.isSkip) return
      const day = String(w.date).slice(0, 10)
      ;(w.exercises ?? []).forEach((entry) => {
        const id = getExerciseRefId(entry.exercise)
        if (!id) return
        ;(byExercise.get(id) ?? []).forEach(({ groupId, share }) => {
          const s = get(groupId)
          if (!s.lastDate || day > s.lastDate) s.lastDate = day
          if (day >= since) {
            s.load30 += share
            if (!days30.has(groupId)) days30.set(groupId, new Set())
            days30.get(groupId)!.add(day)
          }
        })
      })
    })
    days30.forEach((set, id) => (get(id).days30 = set.size))
    return map
  }, [exercises, workouts])

  const maxLoad = Math.max(0, ...groups.map((g) => stats.get(g.id)?.load30 ?? 0))

  const save = async (group: MuscleGroup, patch: Partial<MuscleGroup>) => {
    const next = { ...group, ...patch }
    if (!next.name.trim()) {
      showToast.error('Название не может быть пустым')
      return false
    }
    setGroups((list) => list.map((g) => (g.id === group.id ? next : g)))
    const res = await fetch(`/api/muscle-groups/${group.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: next.name.trim(),
        order: next.order ?? 0,
        description: next.description?.trim() || null,
      }),
    })
    if (!res.ok) {
      showToast.error('Ошибка сохранения')
      fetchAll()
      return false
    }
    return true
  }

  const commitDraft = async () => {
    if (!selected) return
    const name = draft.name.trim()
    const description = draft.description.trim()
    if (name === selected.name && description === (selected.description ?? '')) return
    if (!name) {
      setDraft((d) => ({ ...d, name: selected.name }))
      showToast.error('Название не может быть пустым')
      return
    }
    if (await save(selected, { name, description: description || null })) {
      invalidateExerciseCatalog()
      showToast.success('Сохранено')
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return
    setAdding(true)
    try {
      const order = Math.max(0, ...groups.map((g) => g.order ?? 0)) + 1
      const res = await fetch('/api/muscle-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, order }),
      })
      if (!res.ok) throw new Error('Failed to create')
      const created: MuscleGroup = await res.json()
      setGroups((list) => [...list, created])
      setSelectedId(created.id)
      setNewName('')
    } catch {
      showToast.error('Ошибка создания группы')
    } finally {
      setAdding(false)
    }
  }

  const handleDelete = async (group: MuscleGroup) => {
    const used = stats.get(group.id)?.exercises.length ?? 0
    const confirmed = await confirmAction(
      used
        ? `Удалить «${group.name}»? Группа указана в ${used} упр. — там она пропадёт.`
        : `Удалить группу «${group.name}»?`,
    )
    if (!confirmed) return
    try {
      const res = await fetch(`/api/muscle-groups/${group.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Failed to delete')
      showToast.success('Группа удалена')
      invalidateExerciseCatalog()
      const rest = groups.filter((g) => g.id !== group.id)
      const idx = groups.findIndex((g) => g.id === group.id)
      setGroups(rest)
      setSelectedId(rest[Math.min(idx, rest.length - 1)]?.id ?? null)
    } catch {
      showToast.error('Ошибка удаления')
    }
  }

  /** Бросили группу на место другой — перенумеровать порядок 1..n и сохранить изменившиеся */
  const handleDrop = async (targetId: string) => {
    const from = groups.findIndex((g) => g.id === dragId)
    const to = groups.findIndex((g) => g.id === targetId)
    setDragId(null)
    setOverId(null)
    if (from < 0 || to < 0 || from === to) return
    const list = [...groups]
    const [moved] = list.splice(from, 1)
    list.splice(to, 0, moved)
    const renumbered = list.map((g, i) => ({ ...g, order: i + 1 }))
    const changed = renumbered.filter((g) => groups.find((o) => o.id === g.id)?.order !== g.order)
    setGroups(renumbered)
    const results = await Promise.all(
      changed.map((g) =>
        fetch(`/api/muscle-groups/${g.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: g.name, order: g.order, description: g.description || null }),
        }).then((r) => r.ok),
      ),
    )
    if (results.some((ok) => !ok)) {
      showToast.error('Порядок сохранился не полностью')
      fetchAll()
    }
  }

  const selectGroup = (id: string) => {
    setSelectedId(id)
    // На телефоне карточка под списком — прокрутить к ней
    if (window.matchMedia('(max-width: 1023.98px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }

  const s = selected ? stats.get(selected.id) : undefined

  const content = (
    <main className="center-content mg-page">
      <div className="mg-head">
        <h1 className="m-0 t-page-title">Группы мышц</h1>
        <span className="t-muted text-sm">
          {groups.length} групп · перетаскивай, чтобы поменять порядок
        </span>
      </div>

      {loading ? (
        <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">Загрузка...</div>
      ) : (
        <div className="mg-layout">
          {/* Список групп */}
          <section className="mg-list bg-white" aria-label="Группы мышц">
            <ul className="mg-list__items">
              {groups.map((g) => {
                const gs = stats.get(g.id)
                const load = maxLoad > 0 ? (gs?.load30 ?? 0) / maxLoad : 0
                return (
                  <li
                    key={g.id}
                    draggable
                    onDragStart={(e) => {
                      setDragId(g.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragOver={(e) => {
                      if (!dragId) return
                      e.preventDefault()
                      if (overId !== g.id) setOverId(g.id)
                    }}
                    onDragEnd={() => {
                      setDragId(null)
                      setOverId(null)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      void handleDrop(g.id)
                    }}
                    className={`mg-row ${g.id === selectedId ? 'mg-row--active' : ''} ${
                      g.id === dragId ? 'mg-row--dragging' : ''
                    } ${g.id === overId && g.id !== dragId ? 'mg-row--over' : ''}`}
                  >
                    <span className="mg-row__grip" aria-hidden>
                      <GripVertical size={14} />
                    </span>
                    <button type="button" className="mg-row__main" onClick={() => selectGroup(g.id)}>
                      <span className="mg-row__name">{g.name}</span>
                      <span className="mg-row__meta">
                        <span>{gs?.exercises.length ?? 0} упр.</span>
                        <span>·</span>
                        <span>{agoLabel(gs?.lastDate ?? null)}</span>
                      </span>
                      <span className="mg-row__load" title="Нагрузка за 30 дней относительно самой нагруженной группы">
                        <span style={{ width: `${Math.round(load * 100)}%` }} />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            <form className="mg-add" onSubmit={handleAdd}>
              <Plus size={16} aria-hidden />
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Новая группа — Enter"
                disabled={adding}
                aria-label="Название новой группы"
              />
            </form>
          </section>

          {/* Карточка выбранной группы */}
          <section className="mg-detail bg-white" ref={detailRef} aria-label="Группа">
            {!selected ? (
              <p className="t-muted m-0">Добавь первую группу слева.</p>
            ) : (
              <>
                <div className="mg-detail__head">
                  <input
                    className="mg-detail__name"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    onBlur={commitDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      if (e.key === 'Escape') setDraft({ ...draft, name: selected.name })
                    }}
                    aria-label="Название группы"
                  />
                  <button
                    type="button"
                    className="ex-detail__action ex-detail__action--danger shrink-0"
                    onClick={() => handleDelete(selected)}
                    title="Удалить группу"
                    aria-label="Удалить группу"
                  >
                    <Trash2 size={16} aria-hidden />
                    <span className="mg-hide-sm">Удалить</span>
                  </button>
                </div>
                <textarea
                  className="mg-detail__desc"
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  onBlur={commitDraft}
                  placeholder="Описание — какие мышцы входят, на что обращать внимание…"
                  rows={2}
                  aria-label="Описание группы"
                />

                <div className="mg-stats">
                  <div className="mg-stat">
                    <span className="mg-stat__value">{s?.exercises.length ?? 0}</span>
                    <span className="mg-stat__label">упражнений</span>
                  </div>
                  <div className="mg-stat">
                    <span className="mg-stat__value">{agoLabel(s?.lastDate ?? null)}</span>
                    <span className="mg-stat__label">последний раз</span>
                  </div>
                  <div className="mg-stat">
                    <span className="mg-stat__value">{s?.days30 ?? 0}</span>
                    <span className="mg-stat__label">дней за 30</span>
                  </div>
                </div>

                <div className="t-muted text-xs uppercase tracking-wider">Упражнения</div>
                {s?.exercises.length ? (
                  <ul className="mg-ex">
                    {s.exercises.map(({ exercise, contribution }) => {
                      const thumb = thumbOf(exercise)
                      return (
                        <li key={exercise.id}>
                          <button
                            type="button"
                            className="mg-ex__row"
                            onClick={() => router.push(`/state?tab=exercises&exercise=${exercise.id}`)}
                            title="Открыть упражнение"
                          >
                            <span className="mg-ex__thumb">
                              {thumb ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={thumb} alt="" loading="lazy" />
                              ) : (
                                <Camera size={14} strokeWidth={1.5} aria-hidden />
                              )}
                            </span>
                            <span className="mg-ex__name">
                              {(() => {
                                const { kicker, title } = splitExerciseName(exercise.name)
                                return kicker ? (
                                  <>
                                    <span className="mg-ex__kicker">{kicker}</span> {title}
                                  </>
                                ) : (
                                  title
                                )
                              })()}
                            </span>
                            <span className={`term-tag term-tag--${exercise.exerciseType} mg-ex__type`}>
                              {typeLabel(exercise.exerciseType)}
                            </span>
                            <span className="ex-detail__bar mg-ex__bar">
                              <span style={{ width: `${Math.min(100, Math.max(0, contribution))}%` }} />
                            </span>
                            <span className="mg-ex__pct tabular-nums">{contribution}%</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="m-0 t-muted text-sm">
                    Ни одно упражнение не ссылается на эту группу. Группы мышц задаются в карточке упражнения.
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </main>
  )

  if (embedded) {
    return <div className="flex-1 min-h-0 flex flex-col overflow-y-auto lg:overflow-hidden">{content}</div>
  }

  return (
    <div className="triptych-container relative flex w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      {content}
    </div>
  )
}
