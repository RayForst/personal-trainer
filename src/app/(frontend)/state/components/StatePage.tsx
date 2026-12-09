'use client'

import { useTerminalDataChanged } from '@/lib/terminal-events'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import BodyMeasurementsSection from './BodyMeasurementsSection'
import MiniHeatmap from './MiniHeatmap'
import Body3DModel from './Body3D/Body3DModel'
import ExerciseChart from '../../components/ExerciseChart'
import ExercisesPage from '../../exercises/components/ExercisesPage'
import MuscleGroupsPage from '../../muscle-groups/components/MuscleGroupsPage'
import SubstancesPage from '../../substances/components/SubstancesPage'
import HomePage from '../../components/HomePage'
import AddWorkoutModal from '../../components/AddWorkoutModal'
import WorkoutStats from '../../components/WorkoutStats'
import CharacterStats from './CharacterStats'
import IntakeStrip from './IntakeStrip'
import WorkoutList from '../../workout/[date]/components/WorkoutList'
import { useIsDesktop } from '@/lib/use-is-desktop'
import { localDayKey } from '@/lib/substances'
import { Splitter, splitPaneStyle, useSplit } from '../../components/Splitter'
import type { Workout } from '@/payload-types'

type TabId =
  | 'state'
  | 'progress'
  | 'exercises'
  | 'muscle-groups'
  | 'history'
  | 'substances'
  | 'measurements'

/** Доля ширины визуализации тела; остальное — вкладкам раздела */
const BODY_SPLIT = { storageKey: 'terminal:body-split', defaultValue: 0.333, min: 0.2, max: 0.6 }

const TABS: { id: TabId; label: string }[] = [
  // «Обзор»: компактная сетка за год → сводка и тренировки выбранного дня
  { id: 'state', label: 'Обзор' },
  // «История»: большая сетка, тренировки дня открываются рядом с ней
  { id: 'history', label: 'История' },
  { id: 'substances', label: 'Вещества' },
  // Замеры и фото — за выбранный день (дата общая с «Обзором»)
  { id: 'measurements', label: 'Замеры' },
  { id: 'progress', label: 'Прогресс' },
  { id: 'exercises', label: 'Упражнения' },
  { id: 'muscle-groups', label: 'Группы мышц' },
]

export default function StatePage() {
  const router = useRouter()
  // 3D-модель на мобиле показываем только на вкладке «Обзор»
  const isDesktop = useIsDesktop()
  const bodySplit = useSplit(BODY_SPLIT)
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab') as TabId | null
  const activeTab: TabId = tabParam && TABS.some((t) => t.id === tabParam) ? tabParam : 'state'

  // Модалка добавления тренировки (дата = выбранный день); ?add=1 открывает её сразу
  const [addOpen, setAddOpen] = useState(false)
  const closeAdd = useCallback(() => setAddOpen(false), [])

  useEffect(() => {
    if (searchParams.get('add') === '1') {
      setAddOpen(true)
      const params = new URLSearchParams(searchParams.toString())
      params.delete('add')
      router.replace(`/state?${params.toString()}`, { scroll: false })
    }
  }, [searchParams, router])

  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0])
  // «Сегодня» — по местному календарю (после полуночи по UTC ещё вчера);
  // только на клиенте, чтобы не разойтись с серверным рендером
  useEffect(() => {
    setDate(localDayKey())
  }, [])
  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [workoutsLoading, setWorkoutsLoading] = useState(false)
  const [historyWorkouts, setHistoryWorkouts] = useState<Workout[]>([])
  const [historyRecentWorkouts, setHistoryRecentWorkouts] = useState<Workout[]>([])

  const setTab = (tab: TabId) => {
    if (tab === 'state') {
      router.push('/state')
    } else {
      router.push(`/state?tab=${tab}`)
    }
  }

  useEffect(() => {
    if (activeTab === 'progress') {
      setWorkoutsLoading(true)
      fetch('/api/workouts')
        .then((res) => (res.ok ? res.json() : { docs: [] }))
        .then((data) => {
          setWorkouts(data.docs || [])
        })
        .catch(() => setWorkouts([]))
        .finally(() => setWorkoutsLoading(false))
    }
  }, [activeTab])

  /**
   * Загрузка истории — всегда фоновая: сетка и списки обновляются на месте,
   * при ошибке остаются прежние данные.
   */
  const loadHistory = useCallback(() => {
    return fetch('/api/workouts?format=history')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return
        setHistoryWorkouts(data.workouts || [])
        setHistoryRecentWorkouts(data.recentWorkouts || [])
      })
      .catch(() => {})
  }, [])

  // История нужна всем вкладкам (3D-модель считает по ней баффы): грузим при входе
  // и освежаем при каждом возврате на «Обзор» или «Историю»
  const historyLoadedRef = useRef(false)
  useEffect(() => {
    if (historyLoadedRef.current && activeTab !== 'state' && activeTab !== 'history') return
    historyLoadedRef.current = true
    void loadHistory()
  }, [activeTab, loadHistory])

  const reloadHistory = useCallback(() => {
    void loadHistory()
  }, [loadHistory])

  // Ассистент пишет тренировки мимо форм — подхватываем его записи
  useTerminalDataChanged(() => void loadHistory())

  const dayWorkouts = useMemo(
    () => historyWorkouts.filter((w) => new Date(w.date).toISOString().split('T')[0] === date),
    [historyWorkouts, date],
  )

  const formatDay = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString('ru-RU', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
    })

  const tabBtn =
    'px-4 py-2 rounded-t-lg text-sm font-medium transition-colors border-b-2 -mb-px shrink-0 whitespace-nowrap'
  const tabBtnInactive =
    'text-gray-500 border-transparent hover:text-gray-700 hover:border-gray-300'
  const tabBtnActive = 'text-green-600 border-green-600 bg-green-50/50'

  return (
    <div className="triptych-container relative flex flex-col w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      {/* Десктоп — один ряд: узкая визуализация тела + широкая ячейка с вкладками
          раздела; визуализация общая для всех вкладок. Ряд ассистента под ним
          и граница между рядами — в общем каркасе (AppShell).
          Мобила — стек: вкладки → 3D (только «Обзор») → содержимое вкладки. */}
      <div className="flex-1 min-h-0 overflow-visible lg:overflow-hidden">
        <main className="flex flex-col min-w-0 w-full lg:h-full lg:p-4 lg:pb-0 lg:overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:gap-4 min-w-0 lg:flex-1 lg:min-h-0">
            {(isDesktop || activeTab === 'state') && (
              <aside
                style={isDesktop ? splitPaneStyle(bodySplit.value, 0) : undefined}
                className="order-2 lg:order-none lg:flex-[4] min-w-0 flex flex-col h-[60vh] lg:h-auto lg:min-h-0 max-lg:m-2 max-lg:mb-0">
                <div className="h-full rounded-xl overflow-hidden shadow-lg border border-gray-200/80 bg-[var(--term-screen)] flex flex-col">
                  <h3 className="m-0 py-3 px-4 text-sm font-semibold text-emerald-300/95 bg-[var(--term-deep)] border-b border-emerald-500/20 shrink-0">
                    Визуализация
                  </h3>
                  <div className="flex-1 min-h-0">
                    <Body3DModel date={date} workouts={historyWorkouts} />
                  </div>
                </div>
              </aside>
            )}
            {isDesktop && (
              <Splitter split={bodySplit} orientation="cols" label="Граница между визуализацией и вкладками" />
            )}

            {/* Правая ячейка: вкладки раздела и содержимое выбранной.
                На мобиле она «растворяется» (contents), чтобы полоса вкладок
                встала над 3D-моделью, а содержимое — под ней (order-*). */}
            <div
              style={isDesktop ? splitPaneStyle(bodySplit.value, 1) : undefined}
              className="contents lg:flex lg:flex-[8] lg:flex-col lg:gap-3 lg:min-w-0 lg:min-h-0 lg:overflow-hidden">
              <div className="order-1 lg:order-none shrink-0 flex gap-1 px-2 lg:px-0 pt-1.5 lg:pt-0 max-lg:bg-[var(--term-panel)] border-b border-gray-200 x-scroll-strip">
                {TABS.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setTab(tab.id)}
                    className={`${tabBtn} ${activeTab === tab.id ? tabBtnActive : tabBtnInactive}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="body-tab-content order-3 lg:order-none min-w-0 flex flex-col lg:flex-1 lg:min-h-0 lg:overflow-hidden">
                {activeTab === 'state' && (
                  // «Обзор»: одна прокручиваемая колонка — сетка за год, ниже одна панель
                  // выбранного дня: сводка (только если что-то было) и список тренировок
                  <div className="min-w-0 flex flex-col gap-3 max-lg:p-2 max-lg:pb-[5.25rem] lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
                    {/* Клик по ячейке выбирает день для всего экрана, включая 3D-модель */}
                    <MiniHeatmap
                      className="shrink-0"
                      fill
                      title="// Обзор"
                      workouts={historyWorkouts}
                      selectedDate={date}
                      onSelectDate={setDate}
                    />

                    {/* Витамины и прочее за день: отметка в один клик */}
                    <IntakeStrip date={date} />

                    <section className="shrink-0 min-w-0 bg-white rounded-xl shadow-sm p-3 sm:px-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <h2 className="t-subtle-title m-0">
                          {`// Тренировки · ${formatDay(date)}`}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            id="body-date"
                            type="date"
                            aria-label="Дата"
                            value={date}
                            onChange={(e) => e.target.value && setDate(e.target.value)}
                            className="py-1 px-2 border border-gray-200 rounded-md text-base lg:text-sm min-w-[120px]"
                          />
                          <button
                            type="button"
                            onClick={() => setAddOpen(true)}
                            className="border border-green-600 text-green-600 py-1 px-3 rounded-md text-sm font-medium uppercase tracking-wider cursor-pointer transition-all duration-200 hover:bg-green-600 hover:text-white"
                          >
                            + Тренировка
                          </button>
                        </div>
                      </div>
                      {/* Характеристики персонажа — колонкой слева, сводка дня — справа от них */}
                      <div className="mb-3 flex flex-col md:flex-row md:items-start gap-3">
                        <div className="md:w-72 shrink-0">
                          <CharacterStats workouts={historyWorkouts} date={date} />
                        </div>
                        {dayWorkouts.length > 0 && (
                          <div className="flex-1 min-w-0">
                            <WorkoutStats workouts={dayWorkouts} selectedDate={date} compact />
                          </div>
                        )}
                      </div>
                      {dayWorkouts.length > 0 ? (
                        <WorkoutList
                          initialWorkouts={dayWorkouts}
                          onWorkoutUpdate={reloadHistory}
                          onWorkoutDelete={reloadHistory}
                          onWorkoutCopy={reloadHistory}
                          historyWorkouts={historyWorkouts}
                        />
                      ) : (
                        <div className="flex flex-wrap items-center gap-3 py-2 px-3 border border-dashed border-gray-200 rounded-lg text-sm text-gray-500">
                          <span>В этот день тренировок не было</span>
                          <button
                            type="button"
                            onClick={() => setAddOpen(true)}
                            className="bg-transparent border-none p-0 text-green-600 uppercase tracking-wider text-sm cursor-pointer hover:underline"
                          >
                            Добавить →
                          </button>
                        </div>
                      )}
                    </section>

                  </div>
                )}

                {activeTab === 'measurements' && (
                  <div className="min-w-0 flex flex-col gap-3 max-lg:p-2 max-lg:pb-[5.25rem] lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
                    <section className="shrink-0 min-w-0 bg-white rounded-xl shadow-sm p-3 sm:px-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <h2 className="t-subtle-title m-0">
                          {`// Замеры и фото · ${formatDay(date)}`}
                        </h2>
                        <input
                          type="date"
                          aria-label="Дата"
                          value={date}
                          onChange={(e) => e.target.value && setDate(e.target.value)}
                          className="py-1 px-2 border border-gray-200 rounded-md text-base lg:text-sm min-w-[120px]"
                        />
                      </div>
                      <BodyMeasurementsSection date={date} />
                    </section>
                  </div>
                )}

                {activeTab === 'progress' && (
                  <main className="center-content flex-1 flex flex-col gap-6 p-6 overflow-y-auto min-w-0 w-full h-full">
                    {workoutsLoading ? (
                      <div className="flex-1 flex items-center justify-center text-gray-500">
                        Загрузка...
                      </div>
                    ) : (
                      <ExerciseChart workouts={workouts} />
                    )}
                  </main>
                )}

                {activeTab === 'history' && (
                  <main className="center-content flex-1 flex flex-col gap-6 p-6 overflow-y-auto min-w-0 w-full h-full">
                    <HomePage
                      initialWorkouts={historyWorkouts}
                      recentWorkouts={historyRecentWorkouts}
                      embedded
                      onDataChanged={reloadHistory}
                    />
                  </main>
                )}

                {activeTab === 'exercises' && (
                  // flex+min-h-0 обязательны: иначе flex-1 у внутреннего main не работает,
                  // он растёт по контенту и список упражнений обрезается без скролла
                  <div className="lg:h-full min-h-0 flex flex-col overflow-visible lg:overflow-hidden">
                    <ExercisesPage embedded />
                  </div>
                )}

                {activeTab === 'muscle-groups' && (
                  <div className="lg:h-full min-h-0 flex flex-col overflow-visible lg:overflow-hidden">
                    <MuscleGroupsPage embedded workouts={historyWorkouts} />
                  </div>
                )}

                {activeTab === 'substances' && (
                  <div className="lg:h-full min-h-0 flex flex-col overflow-visible lg:overflow-hidden">
                    <SubstancesPage embedded />
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Плавающая кнопка добавления тренировки (мобильные) */}
      {addOpen && (
        <AddWorkoutModal
          templates={historyRecentWorkouts}
          initialDate={date}
          onClose={closeAdd}
          onSuccess={() => {
            closeAdd()
            reloadHistory()
          }}
        />
      )}

      <button
        type="button"
        onClick={() => setAddOpen(true)}
        className="terminal-fab lg:hidden"
        aria-label="Добавить тренировку"
      >
        + ТРЕНИРОВКА
      </button>
    </div>
  )
}
