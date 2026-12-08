'use client'

import Link from 'next/link'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Lock, Star } from 'lucide-react'
import type { Exercise, Goal, Media, Program } from '@/payload-types'
import { showToast } from '@/lib/toast'
import { emitTerminalDataChanged, useTerminalDataChanged } from '@/lib/terminal-events'
import { EXERCISE_TYPE_LABEL } from '@/lib/exercises'
import {
  formatTarget,
  formatValue,
  stageTags,
  targetMetric,
  tileState,
  TILE_STATE_LABEL,
  type ItemProgress,
  type ProgramItem,
  type ProgramProgress,
  type StageProgress,
  type TileState,
} from '@/lib/programs'

type ProgramWithProgress = Program & { progress: ProgramProgress }

const STAGE_STATUS_LABEL: Record<StageProgress['status'], string> = {
  done: 'Выполнен',
  active: 'В работе',
  locked: 'Заблокирован',
}

const SESSION_OPTIONS = [1, 2, 3, 5]

const exerciseOf = (item: ProgramItem): Exercise | null =>
  typeof item.exercise === 'object' ? item.exercise : null

const itemName = (item: ProgramItem): string =>
  item.label || exerciseOf(item)?.name || 'Упражнение удалено'

const formatDay = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

const sessionsWord = (n: number) => plural(n, 'тренировка', 'тренировки', 'тренировок')

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5 align-middle" title={`Сложность: ${value} из 5`} aria-label={`Сложность ${value} из 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={12}
          strokeWidth={1.75}
          className={i <= value ? 'prog-star prog-star--on' : 'prog-star'}
          fill={i <= value ? 'currentColor' : 'none'}
          aria-hidden
        />
      ))}
    </span>
  )
}

/** Строка под плиткой: что уже сделано относительно цели */
function tileFact(item: ProgramItem, p: ItemProgress): string {
  if (p.manual) return 'отмечено без тренировки'
  if (p.status === 'done') return p.doneDate ? `зачёт ${formatDay(p.doneDate)}` : 'зачёт'
  if (p.attempts === 0) return 'нет записей'
  if (p.required > 1 && p.hits > 0) return `${p.hits} из ${p.required} трен.`
  const metric = targetMetric(item)
  if (p.best && p.best.value > 0 && metric !== 'any') return `лучшее: ${formatValue(metric, p.best.value)}`
  return `${p.attempts} ${sessionsWord(p.attempts)}`
}

interface Selected {
  stageIndex: number
  itemIndex: number
}

export default function ProgramPage({ programId }: { programId: string }) {
  const [programs, setPrograms] = useState<ProgramWithProgress[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/programs')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = (await res.json()) as { docs?: ProgramWithProgress[] }
      setPrograms(data.docs || [])
    } catch (error) {
      console.error('Error fetching programs:', error)
      showToast.error('Ошибка загрузки программ')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    fetch('/api/goals')
      .then((res) => (res.ok ? res.json() : { docs: [] }))
      .then((data: { docs?: Goal[] }) => setGoals(data.docs || []))
      .catch(() => setGoals([]))
  }, [load])

  // Ассистент пишет тренировки мимо форм — плитки должны это подхватить
  useTerminalDataChanged(() => load())

  const program = useMemo(
    () => programs.find((p) => p.id === programId) ?? null,
    [programs, programId],
  )

  const patch = async (body: Record<string, unknown>, okMessage?: string) => {
    if (!program) return
    setSaving(true)
    try {
      const res = await fetch(`/api/programs/${program.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error || 'Ошибка сохранения')
      }
      if (okMessage) showToast.success(okMessage)
      await load()
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'Ошибка сохранения')
    } finally {
      setSaving(false)
    }
  }

  /** Отметить выполнение = записать упражнение по цели в тренировку за сегодня */
  const logItem = async (stageId?: string | null, itemId?: string | null) => {
    if (!program) return
    setSaving(true)
    try {
      const res = await fetch(`/api/programs/${program.id}/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stageId, itemId }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error || 'Ошибка записи')
      }
      showToast.success(`Записано в тренировку «${program.title}» за сегодня`)
      emitTerminalDataChanged({ collections: ['workouts'] })
      await load()
    } catch (error) {
      showToast.error(error instanceof Error ? error.message : 'Ошибка записи')
    } finally {
      setSaving(false)
    }
  }

  const stages = program?.stages || []
  const tags = stageTags(stages)
  const progress = program?.progress
  const goalId = program ? (typeof program.goal === 'object' ? program.goal?.id : program.goal) || '' : ''

  const sel =
    selected && progress && stages[selected.stageIndex]?.items?.[selected.itemIndex]
      ? {
          stage: stages[selected.stageIndex],
          stageProgress: progress.stages[selected.stageIndex],
          item: stages[selected.stageIndex].items![selected.itemIndex],
          progress: progress.stages[selected.stageIndex].items[selected.itemIndex],
          tag: tags[selected.stageIndex],
        }
      : null

  const selectCls =
    'py-2 px-3 border border-gray-200 rounded-md text-sm bg-white cursor-pointer max-w-full min-w-0'

  return (
    <div className="triptych-container relative flex w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      <main className="center-content flex-1 min-h-0 flex flex-col gap-6 p-6 overflow-y-auto min-w-0 w-full">
        <div className="w-full flex flex-col gap-4 lg:gap-6">
          <div className="flex flex-col gap-2 min-w-0">
            <Link href="/programs" className="prog-back">
              ← Все программы
            </Link>
            <h1 className="m-0 t-page-title break-words">{program?.title ?? 'Программа'}</h1>
          </div>

          {loading ? (
            <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
              Загрузка...
            </div>
          ) : !program || !progress ? (
            <div className="text-center text-gray-500 py-12 px-4 bg-white rounded-xl shadow-sm">
              Программа не найдена.
            </div>
          ) : (
            <>
              {/* Сводка: цель, зачёт и «плитка достижения цели» целиком */}
              <section className="bg-white rounded-xl p-4 sm:p-5 shadow-sm flex flex-col gap-4 min-w-0">
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
                  <div className="min-w-0 flex flex-col gap-3">
                    {program.description && <p className="m-0 t-muted">{program.description}</p>}
                    {program.finalGoal && (
                      <div>
                        <div className="t-subtle-title mb-1">{'// Конечная цель'}</div>
                        <p className="m-0 text-sm leading-relaxed text-gray-800">{program.finalGoal}</p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-x-5 gap-y-3">
                      <label className="flex items-center gap-2 text-sm text-gray-600 min-w-0">
                        <span className="shrink-0">Цель</span>
                        <select
                          value={goalId}
                          disabled={saving}
                          onChange={(e) => patch({ goal: e.target.value || null }, 'Привязка к цели обновлена')}
                          className={selectCls}
                        >
                          <option value="">— не привязана —</option>
                          {goals.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} · {formatDay(String(g.date).slice(0, 10))}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label
                        className="flex items-center gap-2 text-sm text-gray-600"
                        title="В скольких тренировках нужно выполнить целевой объём, чтобы упражнение зачлось"
                      >
                        <span className="shrink-0">Зачёт</span>
                        <select
                          value={program.sessionsRequired}
                          disabled={saving}
                          onChange={(e) => patch({ sessionsRequired: Number(e.target.value) })}
                          className={selectCls}
                        >
                          {[...new Set([...SESSION_OPTIONS, program.sessionsRequired])]
                            .sort((a, b) => a - b)
                            .map((n) => (
                              <option key={n} value={n}>
                                {n} {sessionsWord(n)}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="min-w-0 flex flex-col gap-3">
                    <div className="flex items-baseline justify-between gap-3 flex-wrap">
                      <span className="t-subtle-title">{'// Достижение цели'}</span>
                      <span className="text-sm text-gray-600">
                        <span className="t-section-title">{progress.done}</span> из {progress.total} ·{' '}
                        {Math.round(progress.pct * 100)}%
                      </span>
                    </div>
                    <div className="prog-bar" aria-hidden>
                      <div className="prog-bar__fill" style={{ width: `${progress.pct * 100}%` }} />
                    </div>
                    {/* Мозаика: строка на этап, клетка на упражнение */}
                    <div className="flex flex-col gap-1.5">
                      {stages.map((stage, si) => (
                        <div key={stage.id ?? si} className="flex items-center gap-2 min-w-0">
                          <span
                            className={`prog-mosaic__tag ${progress.currentStage === si ? 'prog-mosaic__tag--current' : ''}`}
                          >
                            {tags[si]}
                          </span>
                          <div className="flex flex-wrap gap-1 min-w-0">
                            {(stage.items || []).map((item, ii) => {
                              const state = tileState(progress.stages[si], progress.stages[si].items[ii])
                              return (
                                <button
                                  key={item.id ?? ii}
                                  type="button"
                                  className={`prog-cell prog-cell--${state}`}
                                  title={`${itemName(item)} — ${TILE_STATE_LABEL[state]}`}
                                  aria-label={`${itemName(item)} — ${TILE_STATE_LABEL[state]}`}
                                  onClick={() => setSelected({ stageIndex: si, itemIndex: ii })}
                                />
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                      {(['done', 'progress', 'todo', 'locked'] as TileState[]).map((s) => (
                        <span key={s} className="inline-flex items-center gap-1.5">
                          <span className={`prog-cell prog-cell--${s} prog-cell--legend`} aria-hidden />
                          {TILE_STATE_LABEL[s]}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Этапы с плитками упражнений; на очень широком экране — в две колонки */}
              <div className="grid grid-cols-1 min-[1800px]:grid-cols-2 gap-4 lg:gap-6 items-start">
              {stages.map((stage, si) => {
                const sp = progress.stages[si]
                return (
                  <section
                    key={stage.id ?? si}
                    className={`prog-stage prog-stage--${sp.status} bg-white rounded-xl p-4 sm:p-5 shadow-sm flex flex-col gap-3 min-w-0`}
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="term-tag term-tag--strength">{tags[si]}</span>
                          <span className={`term-tag prog-status prog-status--${sp.status}`}>
                            {sp.status === 'locked' && <Lock size={11} className="inline mr-1 -mt-0.5" aria-hidden />}
                            {STAGE_STATUS_LABEL[sp.status]}
                          </span>
                          {stage.frequency && <span className="term-tag term-tag--muted">{stage.frequency}</span>}
                        </div>
                        <h2 className="m-0 t-section-title break-words">{stage.title}</h2>
                      </div>
                      <span className="text-sm text-gray-600 shrink-0">
                        {sp.done} / {sp.total}
                      </span>
                    </div>

                    {stage.description && <p className="m-0 t-muted">{stage.description}</p>}
                    {stage.cautions && <p className="m-0 prog-caution">{stage.cautions}</p>}
                    {sp.status === 'locked' && sp.lockReason && !stage.gate && (
                      <p className="m-0 t-muted">{sp.lockReason}</p>
                    )}
                    {stage.kind === 'level' && stage.gate && (
                      <label className="prog-gate">
                        <input
                          type="checkbox"
                          checked={!!stage.gateCleared}
                          disabled={saving}
                          onChange={(e) => patch({ gate: { stageId: stage.id, cleared: e.target.checked } })}
                        />
                        <span>Допуск: {stage.gate}</span>
                      </label>
                    )}

                    <div className="prog-tiles">
                      {(stage.items || []).map((item, ii) => {
                        const ip = sp.items[ii]
                        const state = tileState(sp, ip)
                        return (
                          <button
                            key={item.id ?? ii}
                            type="button"
                            className={`prog-tile prog-tile--${state}`}
                            onClick={() => setSelected({ stageIndex: si, itemIndex: ii })}
                            aria-label={`${itemName(item)} — ${TILE_STATE_LABEL[state]}`}
                          >
                            <span className="prog-tile__mark" aria-hidden>
                              {state === 'done' ? (
                                <Check size={14} strokeWidth={3} />
                              ) : state === 'locked' ? (
                                <Lock size={12} strokeWidth={2} />
                              ) : null}
                            </span>
                            <span className="prog-tile__name" lang="ru">{itemName(item)}</span>
                            <span className="prog-tile__target">
                              {targetMetric(item) === 'any' && item.difficulty ? (
                                <Stars value={item.difficulty} />
                              ) : (
                                formatTarget(item)
                              )}
                            </span>
                            <span className="prog-tile__fact">{tileFact(item, ip)}</span>
                            <span className="prog-tile__bar" aria-hidden>
                              <span style={{ width: `${ip.pct * 100}%` }} />
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )
              })}
              </div>
            </>
          )}
        </div>

        {/* Карточка упражнения */}
        {sel && (
          <div
            className="fixed inset-0 bg-black/50 flex items-center justify-center z-[1000] p-4"
            onClick={() => setSelected(null)}
          >
            <div
              className="bg-white rounded-xl w-full max-w-[560px] max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-label={itemName(sel.item)}
            >
              <div className="flex justify-between items-start gap-3 p-5 border-b border-gray-200 shrink-0">
                <div className="min-w-0">
                  <div className="t-muted mb-1">
                    {sel.tag} · {sel.stage.title}
                  </div>
                  <h2 className="m-0 t-section-title break-words">{itemName(sel.item)}</h2>
                </div>
                <button
                  className="bg-transparent border-none text-3xl leading-none text-gray-500 cursor-pointer p-2 -m-2 rounded hover:bg-gray-100 hover:text-gray-800 transition-colors shrink-0"
                  onClick={() => setSelected(null)}
                  aria-label="Закрыть"
                >
                  ×
                </button>
              </div>
              <ItemDetails
                item={sel.item}
                progress={sel.progress}
                state={tileState(sel.stageProgress, sel.progress)}
                lockReason={sel.stageProgress.lockReason}
                saving={saving}
                onLog={() => logItem(sel.stage.id, sel.item.id)}
                onClearManual={() =>
                  patch(
                    { item: { stageId: sel.stage.id, itemId: sel.item.id, done: false } },
                    'Ручная отметка снята',
                  )
                }
              />
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

function ItemDetails({
  item,
  progress: p,
  state,
  lockReason,
  saving,
  onLog,
  onClearManual,
}: {
  item: ProgramItem
  progress: ItemProgress
  state: TileState
  lockReason: string | null
  saving: boolean
  onLog: () => void
  onClearManual: () => void
}) {
  const exercise = exerciseOf(item)
  const metric = targetMetric(item)
  const photos = (exercise?.photos || []).filter((m): m is Media => typeof m === 'object' && !!m?.url)
  const doneByWorkouts = p.hits >= p.required

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-4 py-1.5 border-b border-gray-100 text-sm">
      <span className="text-gray-500 shrink-0">{label}</span>
      <span className="text-gray-800 text-right min-w-0 break-words">{value}</span>
    </div>
  )

  return (
    <div className="p-5 flex flex-col gap-4">
      <div className="flex gap-2 flex-wrap items-center">
        <span className={`term-tag prog-status prog-status--${state === 'todo' ? 'active' : state === 'progress' ? 'progress' : state}`}>
          {TILE_STATE_LABEL[state]}
        </span>
        {exercise && (
          <span className={`term-tag term-tag--${exercise.exerciseType}`}>
            {EXERCISE_TYPE_LABEL[exercise.exerciseType]}
          </span>
        )}
        {item.difficulty ? <Stars value={item.difficulty} /> : null}
      </div>

      {photos.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {photos.slice(0, 3).map((m) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={m.id}
              src={m.sizes?.thumb?.url || m.url || ''}
              alt=""
              loading="lazy"
              className="w-24 h-24 object-cover rounded-lg border border-gray-200"
            />
          ))}
        </div>
      )}

      {item.develops && (
        <p className="m-0 text-sm text-gray-600">
          <span className="text-gray-500">Развивает: </span>
          {item.develops}
        </p>
      )}
      {exercise?.description && <p className="m-0 text-sm text-gray-600 leading-relaxed">{exercise.description}</p>}

      <div>
        {row('Цель', formatTarget(item))}
        {exercise && item.label && item.label !== exercise.name && row('В справочнике', exercise.name)}
        {row(
          'Зачёт',
          p.manual
            ? 'вручную'
            : `${Math.min(p.hits, p.required)} из ${p.required} ${sessionsWord(p.required)}`,
        )}
        {row('Тренировок с упражнением', p.attempts)}
        {p.best &&
          p.best.value > 0 &&
          metric !== 'any' &&
          row(
            'Лучшая попытка',
            `${formatValue(metric, p.best.value)}${
              (item.sets || 1) > 1 ? ` · подходов в цель: ${p.best.sets} из ${item.sets}` : ''
            }`,
          )}
        {p.lastDate && row('Последняя запись', formatDay(p.lastDate))}
        {p.doneDate && row('Зачтено', formatDay(p.doneDate))}
      </div>

      {state === 'locked' && lockReason && <p className="m-0 t-muted">{lockReason}</p>}

      {!doneByWorkouts && !p.manual && (
        <p className="m-0 t-muted">
          {exercise
            ? `Зачтётся от записи в тренировке: упражнение «${exercise.name}»${
                metric === 'any' ? '' : ` — ${formatTarget(item)}`
              }. Кнопка ниже добавит такую запись за сегодня, либо внеси её сам во вкладке «Тело»${
                metric === 'meters' ? ' (дистанция — в километрах: 15 м = 0.015)' : ''
              }.`
            : 'Упражнение удалено из справочника — зачесть по тренировкам нельзя.'}
        </p>
      )}

      {!doneByWorkouts && exercise && (
        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-gray-200">
          {p.manual && (
            <button
              type="button"
              disabled={saving}
              onClick={onClearManual}
              className="border border-gray-300 text-gray-600 py-2 px-4 rounded-md text-sm font-medium uppercase tracking-wider cursor-pointer transition-all duration-200 hover:bg-gray-100 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Снять отметку
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={onLog}
            title="Добавит упражнение с подходами по цели в тренировку за сегодня"
            className="border border-green-600 text-green-600 py-2 px-4 rounded-md text-sm font-medium uppercase tracking-wider cursor-pointer transition-all duration-200 hover:bg-green-600 hover:text-white disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {p.manual ? 'Перенести в тренировку' : 'Записать выполнение'}
          </button>
        </div>
      )}
    </div>
  )
}
