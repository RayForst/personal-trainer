'use client'

import Link from 'next/link'
import React, { useCallback, useEffect, useState } from 'react'
import type { Program } from '@/payload-types'
import { showToast } from '@/lib/toast'
import { useTerminalDataChanged } from '@/lib/terminal-events'
import { stageTags, tileState, TILE_STATE_LABEL, type ProgramProgress } from '@/lib/programs'

type ProgramWithProgress = Program & { progress: ProgramProgress }

/** Статус программы целиком — для бейджа на карточке */
function programStatus(p: ProgramProgress): { label: string; cls: string } {
  if (p.total > 0 && p.done === p.total) return { label: 'Пройдена', cls: 'prog-status--done' }
  const started = p.stages.some((s) => s.items.some((i) => i.status !== 'todo'))
  return started
    ? { label: 'В работе', cls: 'prog-status--progress' }
    : { label: 'Не начата', cls: 'term-tag--muted' }
}

/** Список программ: карточка = программа, внутри — её мозаика и текущий уровень */
export default function ProgramsList() {
  const [programs, setPrograms] = useState<ProgramWithProgress[]>([])
  const [loading, setLoading] = useState(true)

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
  }, [load])

  useTerminalDataChanged(() => load())

  return (
    <div className="triptych-container relative flex w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      <main className="center-content flex-1 min-h-0 flex flex-col gap-6 p-6 overflow-y-auto min-w-0 w-full">
        <div className="w-full max-w-[1500px] mx-auto flex flex-col gap-4 lg:gap-6">
          <h1 className="m-0 t-page-title">Программы</h1>

          {loading ? (
            <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
              Загрузка...
            </div>
          ) : programs.length === 0 ? (
            <div className="text-center text-gray-500 py-12 px-4 bg-white rounded-xl shadow-sm">
              Программ пока нет. Заведи первую скриптом: <code>pnpm program:seed --apply</code>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 items-stretch">
              {programs.map((program) => {
                const { progress } = program
                const stages = program.stages || []
                const tags = stageTags(stages)
                const status = programStatus(progress)
                const current = progress.currentStage !== null ? stages[progress.currentStage] : null
                const goal = typeof program.goal === 'object' ? program.goal : null
                return (
                  <Link
                    key={program.id}
                    href={`/programs/${program.id}`}
                    className="prog-card bg-white rounded-xl p-4 sm:p-5 shadow-sm flex flex-col gap-3 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="m-0 t-section-title break-words min-w-0">{program.title}</h2>
                      <span className={`term-tag shrink-0 ${status.cls}`}>{status.label}</span>
                    </div>
                    {program.description && <p className="m-0 t-muted">{program.description}</p>}

                    <div className="flex flex-col gap-1.5 mt-auto pt-1">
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
                                <span
                                  key={item.id ?? ii}
                                  className={`prog-cell prog-cell--${state} prog-cell--static`}
                                  title={TILE_STATE_LABEL[state]}
                                />
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="prog-bar" aria-hidden>
                      <div className="prog-bar__fill" style={{ width: `${progress.pct * 100}%` }} />
                    </div>
                    <div className="flex items-baseline justify-between gap-3 flex-wrap text-sm text-gray-600">
                      <span className="min-w-0 break-words">
                        {current
                          ? `Сейчас: ${tags[progress.currentStage!]} · ${current.title}`
                          : progress.total > 0 && progress.done === progress.total
                            ? 'Все уровни закрыты'
                            : 'Нет открытого уровня'}
                      </span>
                      <span className="shrink-0">
                        {progress.done} из {progress.total} · {Math.round(progress.pct * 100)}%
                      </span>
                    </div>
                    {goal && <div className="t-muted">Цель: {goal.name}</div>}
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
