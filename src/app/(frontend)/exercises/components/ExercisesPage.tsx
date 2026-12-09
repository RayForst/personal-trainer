'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Pencil, Trash2, Plus, X, Link2, Camera, ChevronLeft, ChevronRight } from 'lucide-react'
import { showToast } from '@/lib/toast'
import { useTerminalDataChanged } from '@/lib/terminal-events'
import { confirmAction } from '../../components/ConfirmDialog'
import { invalidateExerciseCatalog } from '../../components/ExercisePicker'
import { EXERCISE_TYPES, type ExerciseType } from '@/lib/exercises'
import LinkHistoryModal from './LinkHistoryModal'

interface MuscleGroupOption {
  id: string
  name: string
  order?: number | null
}

interface MuscleGroupEntry {
  muscleGroup: string | { id: string; name: string }
  contribution: number
}

interface FormMuscleGroupEntry {
  muscleGroup: string
  contribution: number
}

/** Фото упражнения: полный размер и миниатюра (у старых файлов миниатюры нет — тогда оригинал) */
interface ExercisePhoto {
  id: string
  url: string
  thumbUrl: string
}

interface MediaDoc {
  id: string
  url?: string | null
  sizes?: { thumb?: { url?: string | null } | null } | null
}

const MAX_PHOTOS = 6

/** Поле photos из API (развёрнутые документы media) → плоский список с адресами */
const toPhotos = (value: (string | MediaDoc)[] | null | undefined): ExercisePhoto[] =>
  (value ?? []).flatMap((m) =>
    typeof m === 'object' && m && m.url
      ? [{ id: m.id, url: m.url, thumbUrl: m.sizes?.thumb?.url || m.url }]
      : [],
  )

interface Exercise {
  id: string
  name: string
  exerciseType: ExerciseType
  photos?: (string | MediaDoc)[] | null
  muscleGroups?: MuscleGroupEntry[] | null
  description?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
}

const getMuscleGroupName = (
  mg: string | { id: string; name: string } | null | undefined,
  options: MuscleGroupOption[],
): string => {
  if (!mg) return '—'
  const id = typeof mg === 'string' ? mg : mg.id
  const opt = options.find((o) => o.id === id)
  return opt ? opt.name : (typeof mg === 'object' ? mg.name : id)
}

const getExerciseTypeLabel = (value: string): string => {
  const type = EXERCISE_TYPES.find((t) => t.value === value)
  return type ? type.label : value
}

const emptyForm = {
  name: '',
  exerciseType: 'strength' as ExerciseType,
  muscleGroups: [] as FormMuscleGroupEntry[],
  photos: [] as ExercisePhoto[],
  description: '',
  notes: '',
}

/**
 * «ЛФК: Кошка-корова», «Бицепс - забив грифом» → рубрика + собственно название.
 * Рубрика уходит в мелкую строку над заголовком, чтобы названия в плитках были короче
 * и ровнее. Длинные «префиксы» (>24 символов) не режем — это уже часть названия.
 */
const splitName = (name: string): { kicker: string; title: string } => {
  const m = name.match(/^(.{1,24}?)\s*(?::|\s[-–—])\s+(.+)$/)
  const kicker = m ? m[1].trim() : ''
  let title = (m ? m[2] : name).trim()
  // Часть названий заведена КАПСОМ — в плитке приводим к обычному регистру, чтобы сетка читалась ровно
  if (/\p{Lu}{2}/u.test(title) && !/\p{Ll}/u.test(title)) title = title.toLowerCase()
  return { kicker, title: title.charAt(0).toUpperCase() + title.slice(1) }
}

/** Группы мышц по убыванию вклада */
const sortedGroups = (entries: MuscleGroupEntry[] | null | undefined) =>
  [...(entries ?? [])].sort((a, b) => b.contribution - a.contribution)

/** Сколько кадров показываем в ленте плитки: по одному кадру динамику не видно */
const TILE_FRAMES = 3

/**
 * Лента кадров плитки — до трёх фото в ряд равными долями, остальное «+N».
 * Без фото — пустой экран той же высоты, чтобы сетка не прыгала.
 */
function TileMedia({ photos, type }: { photos: ExercisePhoto[]; type: ExerciseType }) {
  const shown = photos.slice(0, TILE_FRAMES)
  return (
    <div className="ex-tile__media">
      {shown.length === 0 ? (
        <div className="ex-tile__empty" aria-hidden>
          <Camera size={18} strokeWidth={1.5} />
        </div>
      ) : (
        shown.map((p) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p.id} src={p.thumbUrl} alt="" loading="lazy" />
        ))
      )}
      <span className={`ex-tile__type term-tag term-tag--${type}`}>{getExerciseTypeLabel(type)}</span>
      {photos.length > TILE_FRAMES && (
        <span className="ex-tile__more">+{photos.length - TILE_FRAMES}</span>
      )}
    </div>
  )
}

interface ExercisesPageProps {
  /** Встроенный режим — без внешней обёртки страницы (для вкладок) */
  embedded?: boolean
}

export default function ExercisesPage({ embedded = false }: ExercisesPageProps = {}) {
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [muscleGroupOptions, setMuscleGroupOptions] = useState<MuscleGroupOption[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null)
  /** Карточка упражнения (клик по плитке): фото, описание, действия */
  const [detailId, setDetailId] = useState<string | null>(null)
  /** Упражнение, для которого открыта модалка «Привязать историю» */
  const [linkingExercise, setLinkingExercise] = useState<Exercise | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  /** Просмотр фото: чьи и какое по счёту */
  const [viewer, setViewer] = useState<{ name: string; photos: ExercisePhoto[]; index: number } | null>(null)

  // Фильтры
  const [filterMuscleGroup, setFilterMuscleGroup] = useState('')
  const [filterType, setFilterType] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  const fetchMuscleGroups = useCallback(async () => {
    try {
      const res = await fetch('/api/muscle-groups')
      if (res.ok) {
        const data = await res.json()
        setMuscleGroupOptions(data.docs || [])
      }
    } catch {
      setMuscleGroupOptions([])
    }
  }, [])

  useEffect(() => {
    fetchMuscleGroups()
  }, [fetchMuscleGroups])

  const fetchExercises = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (searchQuery) params.set('search', searchQuery)
      if (filterMuscleGroup) params.set('muscleGroup', filterMuscleGroup)
      if (filterType) params.set('exerciseType', filterType)

      const res = await fetch(`/api/exercises?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setExercises(data.docs || [])
    } catch (error) {
      console.error('Error fetching exercises:', error)
      showToast.error('Ошибка загрузки упражнений')
    } finally {
      setLoading(false)
    }
  }, [searchQuery, filterMuscleGroup, filterType])

  useEffect(() => {
    fetchExercises()
  }, [fetchExercises])

  // Ассистент пишет мимо формы (новое упражнение, фото из сети) — перечитать список
  useTerminalDataChanged((detail) => {
    if (!detail.collections || detail.collections.includes('exercises')) fetchExercises()
  })

  const openCreateModal = () => {
    setEditingExercise(null)
    setForm(emptyForm)
    setShowModal(true)
  }

  const openEditModal = (exercise: Exercise) => {
    setEditingExercise(exercise)
    setForm({
      name: exercise.name,
      exerciseType: exercise.exerciseType,
      muscleGroups: exercise.muscleGroups?.length
        ? exercise.muscleGroups.map((e) => ({
            muscleGroup: typeof e.muscleGroup === 'string' ? e.muscleGroup : e.muscleGroup.id,
            contribution: e.contribution,
          }))
        : [],
      photos: toPhotos(exercise.photos),
      description: exercise.description || '',
      notes: exercise.notes || '',
    })
    setShowModal(true)
  }

  const closeModal = () => {
    setShowModal(false)
    setEditingExercise(null)
    setForm(emptyForm)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) {
      showToast.error('Введите название упражнения')
      return
    }

    setSaving(true)
    try {
      const url = editingExercise ? `/api/exercises/${editingExercise.id}` : '/api/exercises'
      const method = editingExercise ? 'PUT' : 'POST'

      const payload = {
        ...form,
        photos: form.photos.map((p) => p.id),
        muscleGroups: form.muscleGroups.map((e) => ({
          muscleGroup: e.muscleGroup,
          contribution: e.contribution,
        })),
      }
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) throw new Error('Failed to save')

      showToast.success(editingExercise ? 'Упражнение обновлено' : 'Упражнение создано')
      closeModal()
      invalidateExerciseCatalog() // комбобокс в форме тренировки увидит изменения
      fetchExercises()
    } catch (error) {
      console.error('Error saving exercise:', error)
      showToast.error('Ошибка сохранения')
    } finally {
      setSaving(false)
    }
  }

  const handlePhotoFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (files.length === 0) return
    const room = MAX_PHOTOS - form.photos.length
    if (room <= 0) {
      showToast.error(`Не больше ${MAX_PHOTOS} фото на упражнение`)
      return
    }
    if (files.length > room) showToast.error(`Добавлю только ${room}: лимит ${MAX_PHOTOS} фото`)
    const body = new FormData()
    files.slice(0, room).forEach((f) => body.append('files', f))
    setUploading(true)
    try {
      const res = await fetch('/api/exercises/photos', { method: 'POST', body })
      const data = (await res.json().catch(() => ({}))) as {
        photos?: Array<{ id: string; url: string | null; thumbUrl: string | null }>
        error?: string
      }
      if (!res.ok) throw new Error(data.error || 'Ошибка загрузки фото')
      const added = (data.photos ?? []).flatMap((p) =>
        p.url ? [{ id: p.id, url: p.url, thumbUrl: p.thumbUrl || p.url }] : [],
      )
      setForm((f) => ({ ...f, photos: [...f.photos, ...added].slice(0, MAX_PHOTOS) }))
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'Ошибка загрузки фото')
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (exercise: Exercise) => {
    const confirmed = await confirmAction(`Удалить упражнение "${exercise.name}"?`)
    if (!confirmed) return

    try {
      const res = await fetch(`/api/exercises/${exercise.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Failed to delete')

      showToast.success('Упражнение удалено')
      setDetailId(null)
      invalidateExerciseCatalog()
      fetchExercises()
    } catch (error) {
      console.error('Error deleting exercise:', error)
      showToast.error('Ошибка удаления')
    }
  }

  // Берём из свежего списка — после правки/перечитки карточка показывает актуальное
  const detail = detailId ? exercises.find((e) => e.id === detailId) ?? null : null

  // Esc закрывает карточку (если поверх неё не открыто что-то ещё)
  useEffect(() => {
    if (!detailId || viewer || showModal || linkingExercise) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailId, viewer, showModal, linkingExercise])

  const resetFilters = () => {
    setSearchQuery('')
    setFilterMuscleGroup('')
    setFilterType('')
  }

  const hasFilters = searchQuery || filterMuscleGroup || filterType

  const content = (
    <main className="center-content flex-1 min-h-0 flex flex-col gap-6 p-6 overflow-y-auto min-w-0 w-full transition-[margin] duration-300 ease-in-out">
        <div className="w-full">
          {/* Заголовок */}
          <div className="flex justify-between items-center gap-4 flex-wrap mb-6">
            <h1 className="m-0 t-page-title">Упражнения</h1>
            <button
              className="border border-green-600 text-green-600 px-4 py-2 rounded text-sm font-medium cursor-pointer transition-all duration-200 hover:bg-green-600 hover:text-white"
              onClick={openCreateModal}
            >
              + Добавить упражнение
            </button>
          </div>

          {/* Фильтры */}
          <div className="bg-white rounded-xl p-5 shadow-sm mb-6 flex flex-col xl:flex-row xl:items-center gap-3">
            <input
              type="text"
              placeholder="Поиск по названию..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full xl:w-auto xl:flex-1 min-w-0 py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
            />
            <div className="flex gap-3 flex-wrap">
              <select
                value={filterMuscleGroup}
                onChange={(e) => setFilterMuscleGroup(e.target.value)}
                className="py-2.5 px-3 border-2 border-gray-200 rounded-lg text-sm bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)] min-w-[160px]"
              >
                <option value="">Все группы мышц</option>
                {muscleGroupOptions.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="py-2.5 px-3 border-2 border-gray-200 rounded-lg text-sm bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)] min-w-[160px]"
              >
                <option value="">Все типы</option>
                {EXERCISE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              {hasFilters && (
                <button
                  className="py-2.5 px-4 border border-gray-300 text-gray-600 rounded-lg text-sm cursor-pointer transition-all hover:bg-gray-100 hover:border-gray-400"
                  onClick={resetFilters}
                >
                  Сбросить
                </button>
              )}
            </div>
          </div>

          {/* Список */}
          {loading ? (
            <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
              Загрузка...
            </div>
          ) : exercises.length === 0 ? (
            <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
              {hasFilters
                ? 'Упражнения не найдены. Попробуйте изменить фильтры.'
                : 'Нет упражнений. Добавьте первое упражнение!'}
            </div>
          ) : (
            <div className="ex-grid">
              {exercises.map((exercise) => {
                const { kicker, title } = splitName(exercise.name)
                const top = sortedGroups(exercise.muscleGroups)[0]
                // Рубрика «ЛФК» повторяет бейдж типа — тогда вместо неё главная группа мышц
                const typeLabel = getExerciseTypeLabel(exercise.exerciseType)
                const ownKicker = kicker.toLowerCase() === typeLabel.toLowerCase() ? '' : kicker
                const caption =
                  ownKicker || (top ? getMuscleGroupName(top.muscleGroup, muscleGroupOptions) : '')
                return (
                  <button
                    key={exercise.id}
                    type="button"
                    className="ex-tile"
                    onClick={() => setDetailId(exercise.id)}
                    title={exercise.name}
                  >
                    <TileMedia photos={toPhotos(exercise.photos)} type={exercise.exerciseType} />
                    <span className="ex-tile__body">
                      <span className="ex-tile__kicker">{caption || '\u00a0'}</span>
                      <span className="ex-tile__title">{title}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Карточка упражнения */}
        {detail && (
          <div
            className="fixed inset-0 bg-black/50 flex items-center justify-center z-[1000] p-4"
            onClick={() => setDetailId(null)}
          >
            <div
              className="bg-white rounded-xl w-full max-w-[760px] max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-label={detail.name}
            >
              <div className="flex justify-between items-start gap-4 p-6 pb-4 border-b border-gray-200 shrink-0">
                <div className="min-w-0 flex flex-col gap-2">
                  <h2 className="m-0 t-section-title break-words">{detail.name}</h2>
                  <div>
                    <span className={`term-tag term-tag--${detail.exerciseType}`}>
                      {getExerciseTypeLabel(detail.exerciseType)}
                    </span>
                  </div>
                </div>
                <button
                  className="bg-transparent border-none text-3xl leading-none text-gray-500 cursor-pointer p-2 -m-2 rounded hover:bg-gray-100 hover:text-gray-800 transition-colors shrink-0"
                  onClick={() => setDetailId(null)}
                  aria-label="Закрыть"
                >
                  ×
                </button>
              </div>

              <div className="p-6 flex flex-col gap-5">
                {toPhotos(detail.photos).length > 0 && (
                  <div className="ex-detail__frames">
                    {toPhotos(detail.photos).map((p, i, all) => (
                      <button
                        key={p.id}
                        type="button"
                        className="ex-detail__frame"
                        onClick={() => setViewer({ name: detail.name, photos: all, index: i })}
                        aria-label={`Фото ${i + 1} из ${all.length}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.thumbUrl} alt="" loading="lazy" />
                        <span className="ex-detail__frame-no">{i + 1}</span>
                      </button>
                    ))}
                  </div>
                )}

                {detail.muscleGroups?.length ? (
                  <div className="flex flex-col gap-2">
                    <div className="t-muted text-xs uppercase tracking-wider">Группы мышц</div>
                    {sortedGroups(detail.muscleGroups).map((g, i) => (
                      <div key={i} className="ex-detail__group">
                        <span className="truncate">{getMuscleGroupName(g.muscleGroup, muscleGroupOptions)}</span>
                        <span className="ex-detail__bar">
                          <span style={{ width: `${Math.min(100, Math.max(0, g.contribution))}%` }} />
                        </span>
                        <span className="tabular-nums text-right">{g.contribution}%</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {detail.description ? (
                  <div className="flex flex-col gap-1">
                    <div className="t-muted text-xs uppercase tracking-wider">Техника</div>
                    <p className="m-0 text-gray-600 text-sm leading-relaxed whitespace-pre-line">
                      {detail.description}
                    </p>
                  </div>
                ) : null}

                {detail.notes ? (
                  <div className="flex flex-col gap-1">
                    <div className="t-muted text-xs uppercase tracking-wider">Заметки</div>
                    <p className="m-0 text-gray-500 text-sm italic leading-relaxed whitespace-pre-line">
                      {detail.notes}
                    </p>
                  </div>
                ) : null}

                {!detail.description && !detail.notes && !detail.muscleGroups?.length && !toPhotos(detail.photos).length && (
                  <p className="m-0 t-muted text-sm">Описания пока нет — добавь в «Редактировать».</p>
                )}
              </div>

              <div className="flex flex-wrap justify-between items-center gap-3 px-6 py-4 border-t border-gray-200 mt-auto">
                <button
                  type="button"
                  className="ex-detail__action ex-detail__action--danger"
                  onClick={() => handleDelete(detail)}
                >
                  <Trash2 size={16} strokeWidth={2} aria-hidden />
                  Удалить
                </button>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="ex-detail__action"
                    onClick={() => setLinkingExercise(detail)}
                  >
                    <Link2 size={16} strokeWidth={2} aria-hidden />
                    Привязать историю
                  </button>
                  <button
                    type="button"
                    className="ex-detail__action ex-detail__action--primary"
                    onClick={() => {
                      setDetailId(null)
                      openEditModal(detail)
                    }}
                  >
                    <Pencil size={16} strokeWidth={2} aria-hidden />
                    Редактировать
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Просмотр фото упражнения */}
        {viewer && (
          <div
            className="fixed inset-0 bg-black/85 flex flex-col items-center justify-center z-[1100] p-4 gap-3"
            onClick={() => setViewer(null)}
            role="dialog"
            aria-label={`Фото: ${viewer.name}`}
          >
            <div className="flex items-center gap-3 max-w-full" onClick={(e) => e.stopPropagation()}>
              {viewer.photos.length > 1 && (
                <button
                  type="button"
                  className="flex items-center justify-center w-10 h-10 shrink-0 rounded-md bg-gray-100 border border-gray-200 text-green-600"
                  onClick={() =>
                    setViewer({ ...viewer, index: (viewer.index - 1 + viewer.photos.length) % viewer.photos.length })
                  }
                  aria-label="Предыдущее фото"
                >
                  <ChevronLeft size={20} aria-hidden />
                </button>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={viewer.photos[viewer.index].url}
                alt={viewer.name}
                className="max-w-[min(1100px,calc(100vw-8rem))] max-h-[80vh] object-contain rounded-lg border border-gray-200"
              />
              {viewer.photos.length > 1 && (
                <button
                  type="button"
                  className="flex items-center justify-center w-10 h-10 shrink-0 rounded-md bg-gray-100 border border-gray-200 text-green-600"
                  onClick={() => setViewer({ ...viewer, index: (viewer.index + 1) % viewer.photos.length })}
                  aria-label="Следующее фото"
                >
                  <ChevronRight size={20} aria-hidden />
                </button>
              )}
            </div>
            <div className="text-sm text-gray-500">
              {viewer.name}
              {viewer.photos.length > 1 ? ` · ${viewer.index + 1} из ${viewer.photos.length}` : ''}
            </div>
          </div>
        )}

        {/* Модалка «Привязать историю» */}
        {linkingExercise && (
          <LinkHistoryModal
            exerciseId={linkingExercise.id}
            exerciseName={linkingExercise.name}
            onClose={() => setLinkingExercise(null)}
          />
        )}

        {/* Модалка создания / редактирования */}
        {showModal && (
          <div
            className="fixed inset-0 bg-black/50 flex items-center justify-center z-[1000] p-4"
            onClick={closeModal}
          >
            <div
              className="bg-white rounded-xl w-full max-w-[600px] lg:max-w-[1040px] max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center p-6 border-b border-gray-200 shrink-0">
                <h2 className="m-0 t-section-title">
                  {editingExercise ? 'Редактировать упражнение' : 'Новое упражнение'}
                </h2>
                <button
                  className="bg-transparent border-none text-3xl leading-none text-gray-500 cursor-pointer p-2 -m-2 rounded hover:bg-gray-100 hover:text-gray-800 transition-colors shrink-0"
                  onClick={closeModal}
                >
                  ×
                </button>
              </div>
              <form className="p-6 flex flex-col gap-6" onSubmit={handleSubmit}>
                {/* На десктопе две колонки: слева что это за упражнение, справа — тип и группы мышц */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
                  <div className="flex flex-col gap-6 min-w-0">
                    <div className="flex flex-col gap-2">
                      <label className="font-semibold text-gray-600 text-sm">Название *</label>
                      <input
                        type="text"
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="Название упражнения"
                        className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
                        required
                        autoFocus
                      />
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="font-semibold text-gray-600 text-sm">
                        Фото (до {MAX_PHOTOS}, первые три — в миниатюру)
                      </label>
                      <div className="flex gap-2 flex-wrap">
                        {form.photos.map((p, idx) => (
                          <div
                            key={p.id}
                            className="relative w-24 h-24 rounded-lg overflow-hidden border border-gray-200"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={p.thumbUrl} alt="" className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setForm({ ...form, photos: form.photos.filter((_, i) => i !== idx) })
                              }
                              className="absolute top-1 right-1 flex items-center justify-center w-6 h-6 rounded bg-black/70 text-red-500 hover:text-red-600"
                              title="Убрать фото"
                              aria-label="Убрать фото"
                            >
                              <X size={14} strokeWidth={2.5} aria-hidden />
                            </button>
                          </div>
                        ))}
                        {form.photos.length < MAX_PHOTOS && (
                          <label
                            className={`flex flex-col items-center justify-center gap-1 w-24 h-24 border-2 border-dashed border-gray-300 rounded-lg text-xs text-gray-600 transition-colors ${
                              uploading ? 'opacity-50 cursor-wait' : 'cursor-pointer hover:border-green-600 hover:text-gray-800'
                            }`}
                          >
                            <Camera size={20} strokeWidth={1.75} aria-hidden />
                            {uploading ? 'Загрузка…' : 'Добавить'}
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              className="hidden"
                              disabled={uploading}
                              onChange={(e) => {
                                void handlePhotoFiles(e.target.files)
                                e.target.value = ''
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="font-semibold text-gray-600 text-sm">Описание</label>
                      <textarea
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="Описание техники выполнения..."
                        rows={3}
                        className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
                      />
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="font-semibold text-gray-600 text-sm">Заметки</label>
                      <textarea
                        value={form.notes}
                        onChange={(e) => setForm({ ...form, notes: e.target.value })}
                        placeholder="Дополнительные заметки..."
                        rows={2}
                        className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-6 min-w-0">
                    <div className="flex flex-col gap-2">
                      <label className="font-semibold text-gray-600 text-sm">Тип упражнения</label>
                      <select
                        value={form.exerciseType}
                        onChange={(e) =>
                          setForm({ ...form, exerciseType: e.target.value as ExerciseType })
                        }
                        className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
                      >
                        {EXERCISE_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="font-semibold text-gray-600 text-sm">
                        Группы мышц (с примерным вкладом в %)
                      </label>
                      <div className="flex flex-col gap-2">
                        {form.muscleGroups.map((entry, idx) => (
                          <div key={idx} className="flex gap-2 items-center">
                            <select
                              value={entry.muscleGroup}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  muscleGroups: form.muscleGroups.map((g, i) =>
                                    i === idx ? { ...g, muscleGroup: e.target.value } : g,
                                  ),
                                })
                              }
                              className="flex-1 py-2.5 px-3 border-2 border-gray-200 rounded-lg text-sm bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600"
                            >
                              {muscleGroupOptions.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={entry.contribution}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  muscleGroups: form.muscleGroups.map((g, i) =>
                                    i === idx
                                      ? { ...g, contribution: parseInt(e.target.value, 10) || 0 }
                                      : g,
                                  ),
                                })
                              }
                              className="w-16 py-2.5 px-2 border-2 border-gray-200 rounded-lg text-sm text-center transition-colors focus:outline-none focus:border-blue-600"
                              placeholder="%"
                            />
                            <span className="text-gray-500 text-sm shrink-0">%</span>
                            <button
                              type="button"
                              onClick={() =>
                                setForm({
                                  ...form,
                                  muscleGroups: form.muscleGroups.filter((_, i) => i !== idx),
                                })
                              }
                              className="p-2 rounded-md text-red-500 hover:bg-red-50 hover:text-red-600 transition-colors"
                              title="Удалить"
                            >
                              <X size={18} strokeWidth={2} aria-hidden />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const firstId = muscleGroupOptions[0]?.id
                            if (!firstId) return
                            setForm({
                              ...form,
                              muscleGroups: [
                                ...form.muscleGroups,
                                {
                                  muscleGroup: firstId,
                                  contribution: form.muscleGroups.length ? 10 : 100,
                                },
                              ],
                            })
                          }}
                          disabled={!muscleGroupOptions.length}
                          className="flex items-center gap-2 py-2 px-3 border-2 border-dashed border-gray-300 rounded-lg text-sm text-gray-600 hover:border-green-600 hover:text-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Plus size={18} strokeWidth={2} aria-hidden />
                          Добавить группу мышц
                        </button>
                      </div>
                      {form.muscleGroups.length > 0 && (
                        <p className="text-xs text-gray-500 mt-1">
                          Сумма: {form.muscleGroups.reduce((s, e) => s + (e.contribution || 0), 0)}%
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex justify-between items-center mt-4 pt-4 border-t border-gray-200">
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
                    disabled={saving || uploading}
                  >
                    {saving ? 'Сохранение...' : editingExercise ? 'Сохранить' : 'Создать'}
                  </button>
                </div>
              </form>
            </div>
          </div>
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
