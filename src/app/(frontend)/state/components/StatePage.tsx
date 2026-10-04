'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import BodyMeasurementsSection from './BodyMeasurementsSection'
import MiniHeatmap from './MiniHeatmap'
import Body3DModel from './Body3D/Body3DModel'
import ExerciseChart from '../../components/ExerciseChart'
import ExercisesPage from '../../exercises/components/ExercisesPage'
import MuscleGroupsPage from '../../muscle-groups/components/MuscleGroupsPage'
import HomePage from '../../components/HomePage'
import AddWorkoutModal from '../../components/AddWorkoutModal'
import WorkoutStats from '../../components/WorkoutStats'
import WorkoutList from '../../workout/[date]/components/WorkoutList'
import type { Workout } from '@/payload-types'

type TabId = 'state' | 'progress' | 'exercises' | 'muscle-groups' | 'history'

const TABS: { id: TabId; label: string }[] = [
  { id: 'state', label: 'Моё состояние' },
  { id: 'history', label: 'История' },
  { id: 'progress', label: 'Прогресс' },
  { id: 'exercises', label: 'Упражнения' },
  { id: 'muscle-groups', label: 'Группы мышц' },
]

export default function StatePage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab') as TabId | null
  const activeTab: TabId =
    tabParam && TABS.some((t) => t.id === tabParam) ? tabParam : 'state'

  // FAB «+ Тренировка»: ?add=1 → открыть модалку добавления на вкладке истории.
  // Флаг живёт здесь, а не в HomePage: HomePage ремоунтится при загрузке истории.
  const [pendingAdd, setPendingAdd] = useState(false)
  const handleAddOpened = useCallback(() => setPendingAdd(false), [])

  useEffect(() => {
    if (searchParams.get('add') === '1') {
      setPendingAdd(true)
      const params = new URLSearchParams(searchParams.toString())
      params.delete('add')
      router.replace(`/state?${params.toString()}`, { scroll: false })
    }
  }, [searchParams, router])

  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0])
  // Замеры и фото на мобиле спрятаны под тогл (на десктопе всегда видны)
  const [showMeasurements, setShowMeasurements] = useState(false)
  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [workoutsLoading, setWorkoutsLoading] = useState(false)
  const [historyWorkouts, setHistoryWorkouts] = useState<Workout[]>([])
  const [historyRecentWorkouts, setHistoryRecentWorkouts] = useState<Workout[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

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
   * Загрузка истории. silent=true — фоновое обновление без «Загрузка…»
   * (после добавления/правки тренировки: сетка обновляется на месте,
   * HomePage не размонтируется и модалка/выбранный день не сбрасываются).
   */
  const loadHistory = useCallback((silent = false) => {
    if (!silent) setHistoryLoading(true)
    return fetch('/api/workouts?format=history')
      .then((res) => (res.ok ? res.json() : { workouts: [], recentWorkouts: [] }))
      .then((data) => {
        setHistoryWorkouts(data.workouts || [])
        setHistoryRecentWorkouts(data.recentWorkouts || [])
      })
      .catch(() => {
        if (!silent) {
          setHistoryWorkouts([])
          setHistoryRecentWorkouts([])
        }
      })
      .finally(() => {
        if (!silent) setHistoryLoading(false)
      })
  }, [])

  // История нужна и главному экрану (мини-сетка + тренировки выбранного дня)
  useEffect(() => {
    if (activeTab === 'history') loadHistory()
    else if (activeTab === 'state') loadHistory(true)
  }, [activeTab, loadHistory])

  const reloadHistory = useCallback(() => {
    loadHistory(true)
  }, [loadHistory])

  // Модалка добавления прямо на главном экране (дата = выбранный день)
  const [addOpen, setAddOpen] = useState(false)
  const closeAdd = useCallback(() => setAddOpen(false), [])

  const dayWorkouts = useMemo(
    () =>
      historyWorkouts.filter((w) => new Date(w.date).toISOString().split('T')[0] === date),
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
  const tabBtnActive =
    'text-green-600 border-green-600 bg-green-50/50'

  return (
    <div className="triptych-container relative flex flex-col w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      <div className="shrink-0 flex gap-1 px-2 sm:px-6 pt-1.5 sm:pt-4 pb-0 bg-white border-b border-gray-200 x-scroll-strip">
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

      <div className="flex-1 min-h-0 overflow-visible lg:overflow-hidden">
        {activeTab === 'state' && (
          <main className="center-content flex-1 flex gap-6 p-6 min-w-0 w-full h-full overflow-hidden">
            {/* Левая колонка: сверху история, под ней свёрнутая панель «Моё состояние».
                На мобиле порядок: 3D → история → состояние (order-*),
                на десктопе — две колонки (lg:order-none) */}
            <div className="order-2 lg:order-none flex-[8] min-w-0 flex flex-col gap-3 lg:gap-6 lg:h-full lg:min-h-0">
              {/* Клик по ячейке — выбрать день, «Открыть ↗» — вкладка «История» */}
              <MiniHeatmap
                className="shrink-0"
                workouts={historyWorkouts}
                selectedDate={date}
                onSelectDate={setDate}
                onOpen={() => setTab('history')}
              />

              {/* «Моё состояние» — панель-сводка выбранного дня: тренировки + статистика.
                  Форма замеров и фото свёрнута под тогл внизу панели */}
              <section className="min-w-0 flex flex-col bg-white rounded-xl shadow-sm overflow-hidden lg:flex-1 lg:min-h-0">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6 shrink-0">
                  <h1 className="t-page-title m-0">Моё состояние</h1>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="body-date"
                        className="text-sm font-medium text-gray-600 shrink-0"
                      >
                        Дата
                      </label>
                      <input
                        id="body-date"
                        type="date"
                        value={date}
                        onChange={(e) => e.target.value && setDate(e.target.value)}
                        className="py-2 px-3 border border-gray-200 rounded-md text-base min-w-[120px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddOpen(true)}
                      className="border border-green-600 text-green-600 py-2 px-4 rounded-md text-sm font-medium uppercase tracking-wider cursor-pointer transition-all duration-200 hover:bg-green-600 hover:text-white"
                    >
                      + Тренировка
                    </button>
                  </div>
                </div>

                <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto border-t border-gray-200">
                  <div className="grid gap-4 p-4 sm:p-6 xl:grid-cols-[minmax(0,1fr)_320px] items-start">
                    <div className="min-w-0">
                      <h2 className="t-subtle-title m-0 mb-3">
                        {`// Тренировки · ${formatDay(date)}`}
                      </h2>
                      {dayWorkouts.length > 0 ? (
                        <WorkoutList
                          initialWorkouts={dayWorkouts}
                          onWorkoutUpdate={reloadHistory}
                          onWorkoutDelete={reloadHistory}
                          onWorkoutCopy={reloadHistory}
                        />
                      ) : (
                        <div className="flex flex-wrap items-center gap-3 py-6 px-4 border border-dashed border-gray-200 rounded-lg text-gray-500">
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
                    </div>
                    {dayWorkouts.length > 0 && (
                      <div className="min-w-0">
                        <WorkoutStats workouts={dayWorkouts} selectedDate={date} compact />
                      </div>
                    )}
                  </div>

                  {/* Замеры и фото — свёрнуты; hidden, а не условный рендер:
                      введённое не теряется при сворачивании */}
                  <div className="border-t border-gray-200">
                    <button
                      type="button"
                      onClick={() => setShowMeasurements((v) => !v)}
                      aria-expanded={showMeasurements}
                      className="w-full text-left bg-transparent border-none py-3 px-4 sm:px-6 text-sm font-medium uppercase tracking-wider text-gray-600 cursor-pointer transition-colors hover:bg-gray-50"
                    >
                      {showMeasurements ? '▲ Скрыть замеры и фото' : '▼ Замеры и фото'}
                    </button>
                    <div className={`${showMeasurements ? 'block' : 'hidden'} p-4 pt-0 sm:p-6 sm:pt-0`}>
                      <BodyMeasurementsSection date={date} />
                    </div>
                  </div>
                </div>
              </section>
            </div>

            <aside className="order-1 lg:order-none flex-[4] min-w-0 flex flex-col h-[60vh] lg:h-full shrink-0">
              <div className="h-full rounded-xl overflow-hidden shadow-lg border border-gray-200/80 bg-[rgb(18,27,20)] flex flex-col">
                <h3 className="m-0 py-3 px-4 text-sm font-semibold text-emerald-300/95 bg-[rgb(12,18,14)] border-b border-emerald-500/20 shrink-0">
                  Визуализация
                </h3>
                <div className="flex-1 min-h-0">
                  <Body3DModel date={date} workouts={historyWorkouts} />
                </div>
              </div>
            </aside>
          </main>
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
            {historyLoading ? (
              <div className="flex-1 flex items-center justify-center text-gray-500">
                Загрузка...
              </div>
            ) : (
              <HomePage
                initialWorkouts={historyWorkouts}
                recentWorkouts={historyRecentWorkouts}
                embedded
                autoOpenAdd={pendingAdd}
                onAddOpened={handleAddOpened}
                onDataChanged={reloadHistory}
              />
            )}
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
            <MuscleGroupsPage embedded />
          </div>
        )}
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
        onClick={() =>
          activeTab === 'state' ? setAddOpen(true) : router.push('/state?tab=history&add=1')
        }
        className="terminal-fab lg:hidden"
        aria-label="Добавить тренировку"
      >
        + ТРЕНИРОВКА
      </button>
    </div>
  )
}
