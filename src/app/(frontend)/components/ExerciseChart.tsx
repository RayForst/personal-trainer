'use client'

import React, { useState, useMemo } from 'react'
import {
  exerciseGroupKey,
  getExerciseRefId,
  displayExerciseName,
  type ExerciseType,
} from '@/lib/exercises'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  type TooltipItem,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import type { Workout } from '@/payload-types'
import { readTermColors, useUiSettings } from '@/lib/use-ui-settings'

// Регистрируем компоненты Chart.js
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
)

interface ExerciseChartProps {
  workouts: Workout[]
}

interface DataPoint {
  date: string
  maxWeight: number
  totalVolume: number
  maxReps: number
  avgWeight: number
  totalDuration: number
  totalDistance: number
  /** Сумма повторов/ударов за день (для техники) */
  totalReps: number
}

type MetricType = 'maxWeight' | 'totalVolume' | 'maxReps' | 'avgWeight'
type CardioMetricType = 'totalDuration' | 'totalDistance'
/** Техника: сколько ударов/повторов всего, макс. за подход/раунд, суммарное время раундов */
type TechniqueMetricType = 'totalReps' | 'maxReps' | 'totalDuration'

/**
 * Режим графика:
 *  NEW — только упражнения, привязанные к справочнику (нормализованные данные)
 *  OLD — всё как раньше: любые записи, legacy-строки группируются по имени
 *        (нужен, пока идёт нормализация: видно, что ещё не привязано)
 */
type ChartMode = 'new' | 'old'

// Палитра линий — оттенки текущей палитры терминала (по яркости) плюс янтарь/красный
// для контраста. Цвета читаются из CSS-переменных: в canvas var() не работает.
const buildLineColors = (c: ReturnType<typeof readTermColors>) => [
  c.main,
  c.bright,
  c.amber,
  c.dim,
  c.hover,
  c.red,
  `rgba(${c.rgb}, 0.6)`,
  c.dimHover,
  '#ffd48a',
  `rgba(${c.rgb}, 0.4)`,
  '#ff8f84',
  `rgba(${c.rgb}, 0.8)`,
]

export default function ExerciseChart({ workouts }: ExerciseChartProps) {
  const [mode, setMode] = useState<ChartMode>('new')
  const [selectedExercise, setSelectedExercise] = useState<string>('__all__')
  const [metricType, setMetricType] = useState<MetricType>('maxWeight')
  const [cardioMetric, setCardioMetric] = useState<CardioMetricType>('totalDuration')
  const [techniqueMetric, setTechniqueMetric] = useState<TechniqueMetricType>('totalReps')

  // Дата год назад для фильтрации
  // Цвета и шрифт графика — из текущей палитры; пересчитываются при её смене
  const ui = useUiSettings()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const term = useMemo(() => readTermColors(), [ui.theme, ui.font])
  const lineColors = useMemo(() => buildLineColors(term), [term])

  const oneYearAgo = useMemo(() => {
    const date = new Date()
    date.setFullYear(date.getFullYear() - 1)
    return date
  }, [])

  // Тренировки за последний год. В режиме NEW из каждой тренировки
  // остаются только записи, привязанные к справочнику.
  const yearWorkouts = useMemo(() => {
    const inYear = workouts.filter((workout) => {
      const workoutDate = new Date(workout.date)
      return workoutDate >= oneYearAgo && !workout.isSkip
    })
    if (mode === 'old') return inYear
    return inYear
      .map((w) => ({
        ...w,
        exercises: (w.exercises || []).filter((e) => !!getExerciseRefId(e.exercise)),
      }))
      .filter((w) => (w.exercises?.length ?? 0) > 0)
  }, [workouts, oneYearAgo, mode])

  // Сколько записей ещё не нормализовано — подсказка для режима OLD
  const legacyCount = useMemo(() => {
    let n = 0
    workouts.forEach((w) => {
      if (w.isSkip) return
      w.exercises?.forEach((e) => {
        if (!getExerciseRefId(e.exercise)) n++
      })
    })
    return n
  }, [workouts])

  // При смене режима сбрасываем выбор — ключи упражнений могут не совпасть
  const switchMode = (next: ChartMode) => {
    setMode(next)
    setSelectedExercise('__all__')
  }

  // Уникальные упражнения. Ключ группировки: привязанные к справочнику —
  // по id (разные написания сливаются в одну кривую), legacy — по имени.
  const exerciseInfo = useMemo(() => {
    const exerciseMap = new Map<
      string,
      { type: ExerciseType; count: number; label: string; labelTs: number; linked: boolean }
    >()

    yearWorkouts.forEach((workout) => {
      const ts = new Date(workout.date).getTime()
      workout.exercises?.forEach((exercise) => {
        const key = exerciseGroupKey(exercise)
        const existing = exerciseMap.get(key)
        if (existing) {
          existing.count++
          // Подпись — название из самой свежей тренировки
          // (для привязанных — живое имя справочника)
          if (ts >= existing.labelTs) {
            existing.label = displayExerciseName(exercise).trim()
            existing.labelTs = ts
          }
        } else {
          exerciseMap.set(key, {
            type: exercise.exerciseType,
            count: 1,
            label: displayExerciseName(exercise).trim(),
            labelTs: ts,
            linked: key.startsWith('id:'),
          })
        }
      })
    })

    return Array.from(exerciseMap.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([key, info]) => ({
        name: key,
        displayName: info.label.charAt(0).toUpperCase() + info.label.slice(1),
        type: info.type,
        count: info.count,
        linked: info.linked,
      }))
  }, [yearWorkouts])

  // Получаем все уникальные даты для оси X
  const allDates = useMemo(() => {
    const dateSet = new Set<string>()
    yearWorkouts.forEach((workout) => {
      const dateKey = new Date(workout.date).toISOString().split('T')[0]
      dateSet.add(dateKey)
    })
    return Array.from(dateSet).sort()
  }, [yearWorkouts])

  // Собираем данные для каждого упражнения
  const exerciseDataMap = useMemo(() => {
    const dataMap = new Map<string, Map<string, DataPoint>>()

    yearWorkouts.forEach((workout) => {
      const dateKey = new Date(workout.date).toISOString().split('T')[0]

      workout.exercises?.forEach((exercise) => {
        const exerciseName = exerciseGroupKey(exercise)

        if (!dataMap.has(exerciseName)) {
          dataMap.set(exerciseName, new Map())
        }

        const exerciseData = dataMap.get(exerciseName)!

        let maxWeight = 0
        let totalVolume = 0
        let maxReps = 0
        let totalReps = 0
        let totalWeight = 0
        let weightCount = 0
        let totalDuration = 0
        let totalDistance = 0

        exercise.sets?.forEach((set) => {
          const weight = parseFloat(set.weight || '0') || 0
          const reps = parseInt(set.reps || '0') || 0

          if (weight > 0 || reps > 0) {
            maxWeight = Math.max(maxWeight, weight)
            maxReps = Math.max(maxReps, reps)
            totalReps += reps
            totalVolume += weight * reps

            if (weight > 0) {
              totalWeight += weight
              weightCount++
            }
          }

          if (set.duration) {
            const durationStr = set.duration.trim()
            let minutes = 0

            if (durationStr.includes(':')) {
              const parts = durationStr.split(':').map(Number)
              if (parts.length === 2) {
                minutes = parts[0] + (parts[1] || 0) / 60
              } else if (parts.length === 3) {
                minutes = parts[0] * 60 + parts[1] + (parts[2] || 0) / 60
              }
            } else {
              const num = parseFloat(durationStr)
              if (!isNaN(num)) {
                minutes = num <= 300 ? num / 60 : num
              }
            }
            totalDuration += minutes
          }

          if (set.distance) {
            totalDistance += parseFloat(set.distance) || 0
          }
        })

        const avgWeight = weightCount > 0 ? Math.round((totalWeight / weightCount) * 10) / 10 : 0

        const existing = exerciseData.get(dateKey)
        if (existing) {
          existing.maxWeight = Math.max(existing.maxWeight, maxWeight)
          existing.maxReps = Math.max(existing.maxReps, maxReps)
          existing.totalReps += totalReps
          existing.totalVolume += totalVolume
          existing.totalDuration += totalDuration
          existing.totalDistance += totalDistance
        } else {
          exerciseData.set(dateKey, {
            date: dateKey,
            maxWeight,
            totalVolume,
            maxReps,
            totalReps,
            avgWeight,
            totalDuration: Math.round(totalDuration * 100) / 100,
            totalDistance: Math.round(totalDistance * 100) / 100,
          })
        }
      })
    })

    return dataMap
  }, [yearWorkouts])

  // Определяем текущую метрику
  const selectedExerciseInfo = useMemo(() => {
    if (selectedExercise === '__all__') return null
    return exerciseInfo.find((e) => e.name === selectedExercise)
  }, [exerciseInfo, selectedExercise])

  // Активный тип: «все» = силовые (как раньше), иначе тип выбранного упражнения
  const activeType: ExerciseType =
    selectedExercise === '__all__' || !selectedExerciseInfo
      ? 'strength'
      : selectedExerciseInfo.type
  const isStrength = activeType === 'strength'
  // ЛФК измеряется как техника (повторы + время) — общие метрики
  const isTechnique = activeType === 'technique' || activeType === 'lfk'
  const isLfk = activeType === 'lfk'
  const currentMetric = isStrength ? metricType : isTechnique ? techniqueMetric : cardioMetric

  // Определяем какие упражнения показывать
  const exercisesToShow = useMemo(() => {
    if (selectedExercise === '__all__') {
      // «Все» — только силовые (у них общие метрики); техника/кардио — по одному
      return exerciseInfo.filter((e) => e.type === 'strength')
    }
    return exerciseInfo.filter((e) => e.name === selectedExercise)
  }, [selectedExercise, exerciseInfo])

  // Формируем labels для графика (только даты, где есть данные для показываемых упражнений)
  const chartLabels = useMemo(() => {
    const datesWithData = new Set<string>()
    exercisesToShow.forEach((exercise) => {
      const data = exerciseDataMap.get(exercise.name)
      if (data) {
        data.forEach((_, date) => datesWithData.add(date))
      }
    })
    return Array.from(datesWithData)
      .sort()
      .map((date) => {
        const d = new Date(date)
        return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
      })
  }, [exercisesToShow, exerciseDataMap])

  const sortedDates = useMemo(() => {
    const datesWithData = new Set<string>()
    exercisesToShow.forEach((exercise) => {
      const data = exerciseDataMap.get(exercise.name)
      if (data) {
        data.forEach((_, date) => datesWithData.add(date))
      }
    })
    return Array.from(datesWithData).sort()
  }, [exercisesToShow, exerciseDataMap])

  // Конфигурация Chart.js
  const chartConfig = useMemo(() => {
    const datasets = exercisesToShow.map((exercise, index) => {
      const exerciseData = exerciseDataMap.get(exercise.name)
      const color = lineColors[index % lineColors.length]

      const values = sortedDates.map((date) => {
        const point = exerciseData?.get(date)
        return point ? (point[currentMetric as keyof DataPoint] as number) : null
      })

      return {
        label: exercise.displayName,
        data: values,
        borderColor: color,
        backgroundColor: `rgba(${term.rgb}, 0.13)`,
        borderWidth: 2,
        // Одна линия — с фосфорной подсветкой под кривой; несколько — без, чтобы не мешались
        fill: exercisesToShow.length === 1 ? 'origin' : false,
        tension: 0.3,
        pointRadius: 3.5,
        pointBackgroundColor: term.bg,
        pointBorderColor: color,
        pointBorderWidth: 2,
        pointHoverRadius: 6,
        pointHoverBackgroundColor: color,
        pointHoverBorderColor: term.bright,
        spanGaps: true,
      }
    })

    return {
      labels: chartLabels,
      datasets,
    }
  }, [exercisesToShow, exerciseDataMap, sortedDates, chartLabels, currentMetric, term, lineColors])

  const getMetricLabel = (metric: string): string => {
    switch (metric) {
      case 'maxWeight':
        return 'Макс. вес (кг)'
      case 'totalVolume':
        return 'Объём (кг)'
      case 'maxReps':
        return 'Макс. повторений'
      case 'avgWeight':
        return 'Средний вес (кг)'
      case 'totalDuration':
        return 'Время (мин)'
      case 'totalDistance':
        return 'Дистанция (км)'
      case 'totalReps':
        return 'Повторов / ударов (шт)'
      default:
        return metric
    }
  }

  const chartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      // Chart.js рисует на canvas — CSS-тема сюда не дотягивается,
      // поэтому фосфорная палитра ЭЛТ задаётся явно.
      plugins: {
        legend: {
          position: 'bottom' as const,
          labels: {
            font: {
              size: 12,
              family: term.font,
            },
            color: term.main,
            usePointStyle: false,
            padding: 15,
            boxWidth: 30,
            boxHeight: 2,
          },
        },
        tooltip: {
          backgroundColor: term.panel,
          titleColor: term.bright,
          bodyColor: term.main,
          borderColor: `rgba(${term.rgb}, 0.55)`,
          borderWidth: 1,
          padding: 12,
          cornerRadius: 6,
          titleFont: { family: term.font, size: 12 },
          bodyFont: { family: term.font, size: 12 },
          displayColors: true,
          callbacks: {
            label: (context: TooltipItem<'line'>) => {
              const value = context.parsed.y
              if (value === null) return ''
              return ` ${context.dataset.label || ''}: ${value.toLocaleString()} ${getMetricLabel(currentMetric).split('(')[1]?.replace(')', '') || ''}`
            },
          },
        },
      },
      scales: {
        x: {
          grid: {
            color: `rgba(${term.rgb}, 0.10)`,
            tickColor: `rgba(${term.rgb}, 0.35)`,
          },
          border: { color: `rgba(${term.rgb}, 0.35)` },
          ticks: {
            color: term.dim,
            font: {
              size: 11,
              family: term.font,
            },
            maxRotation: 45,
            minRotation: 45,
            autoSkip: true,
            maxTicksLimit: 18,
          },
        },
        y: {
          beginAtZero: false,
          grid: {
            color: `rgba(${term.rgb}, 0.10)`,
            tickColor: `rgba(${term.rgb}, 0.35)`,
          },
          border: { color: `rgba(${term.rgb}, 0.35)` },
          ticks: {
            color: term.dim,
            font: {
              size: 12,
              family: term.font,
            },
          },
          title: {
            display: true,
            text: getMetricLabel(currentMetric),
            color: term.main,
            font: {
              size: 12,
              family: term.font,
            },
          },
        },
      },
      interaction: {
        intersect: false,
        mode: 'index' as const,
      },
    }),
    [currentMetric, term],
  )

  const modeTab = (m: ChartMode, label: string, hint: string) => (
    <button
      type="button"
      onClick={() => switchMode(m)}
      title={hint}
      className={`px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.15em] rounded-md border cursor-pointer transition-colors ${
        mode === m
          ? 'border-green-600 text-green-600 bg-green-50'
          : 'border-gray-200 text-gray-500 bg-transparent hover:border-gray-300 hover:text-gray-700'
      }`}
    >
      {label}
    </button>
  )

  const header = (
    <div className="flex items-start justify-between gap-3 flex-wrap mb-6">
      <h2 className="m-0 t-page-title">
        Прогресс упражнений<sup className="text-sm text-gray-500 ml-1 font-normal">Последний год</sup>
      </h2>
      <div className="flex items-center gap-1.5 shrink-0">
        {modeTab('new', 'NEW', 'Только упражнения из справочника (нормализованные)')}
        {modeTab(
          'old',
          `OLD${legacyCount ? ` · ${legacyCount}` : ''}`,
          'Все записи, включая старые строковые названия (для нормализации)',
        )}
      </div>
    </div>
  )

  if (exerciseInfo.length === 0) {
    return (
      <section className="bg-white rounded-xl p-4 sm:p-6 shadow-sm">
        {header}
        <div className="text-center text-gray-500 py-12 bg-gray-50 rounded-lg border-2 border-dashed border-gray-200">
          <p className="m-0">
            {mode === 'new'
              ? 'Пока нет тренировок с упражнениями из справочника. Привяжи историю на странице «Упражнения» (🔗) или переключись на OLD.'
              : 'Добавьте тренировки с упражнениями для отображения графика прогресса'}
          </p>
        </div>
      </section>
    )
  }

  const strengthExercises = exerciseInfo.filter((e) => e.type === 'strength')
  const cardioExercises = exerciseInfo.filter((e) => e.type === 'cardio')
  const techniqueExercises = exerciseInfo.filter((e) => e.type === 'technique')
  const lfkExercises = exerciseInfo.filter((e) => e.type === 'lfk')

  return (
    <section className="bg-white rounded-xl p-4 sm:p-6 shadow-sm">
      {header}

      <div className="flex gap-6 mb-6 flex-wrap">
        <div className="flex flex-col gap-2 min-w-[200px]">
          <label htmlFor="exercise-select" className="font-semibold text-gray-600 text-sm">
            Упражнение:
          </label>
          <select
            id="exercise-select"
            value={selectedExercise}
            onChange={(e) => setSelectedExercise(e.target.value)}
            className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
          >
            <option value="__all__">— Все упражнения —</option>
            {strengthExercises.length > 0 && (
              <optgroup label="Силовые">
                {strengthExercises.map((exercise) => (
                  <option key={exercise.name} value={exercise.name}>
                    {exercise.displayName} ({exercise.count}×)
                  </option>
                ))}
              </optgroup>
            )}
            {techniqueExercises.length > 0 && (
              <optgroup label="Техника">
                {techniqueExercises.map((exercise) => (
                  <option key={exercise.name} value={exercise.name}>
                    {exercise.displayName} ({exercise.count}×)
                  </option>
                ))}
              </optgroup>
            )}
            {lfkExercises.length > 0 && (
              <optgroup label="ЛФК">
                {lfkExercises.map((exercise) => (
                  <option key={exercise.name} value={exercise.name}>
                    {exercise.displayName} ({exercise.count}×)
                  </option>
                ))}
              </optgroup>
            )}
            {cardioExercises.length > 0 && (
              <optgroup label="Кардио">
                {cardioExercises.map((exercise) => (
                  <option key={exercise.name} value={exercise.name}>
                    {exercise.displayName} ({exercise.count}×)
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        {isStrength && (
          <div className="flex flex-col gap-2 min-w-[200px]">
            <label htmlFor="metric-select" className="font-semibold text-gray-600 text-sm">
              Метрика:
            </label>
            <select
              id="metric-select"
              value={metricType}
              onChange={(e) => setMetricType(e.target.value as MetricType)}
              className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
            >
              <option value="maxWeight">Макс. вес</option>
              <option value="avgWeight">Средний вес</option>
              <option value="totalVolume">Объём (тоннаж)</option>
              <option value="maxReps">Макс. повторений</option>
            </select>
          </div>
        )}

        {isTechnique && (
          <div className="flex flex-col gap-2 min-w-[200px]">
            <label htmlFor="technique-metric-select" className="font-semibold text-gray-600 text-sm">
              Метрика:
            </label>
            <select
              id="technique-metric-select"
              value={techniqueMetric}
              onChange={(e) => setTechniqueMetric(e.target.value as TechniqueMetricType)}
              className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
            >
              <option value="totalReps">{isLfk ? 'Всего повторов' : 'Всего повторов / ударов'}</option>
              <option value="maxReps">Макс. за подход</option>
              <option value="totalDuration">{isLfk ? 'Время удержания' : 'Время раундов'}</option>
            </select>
          </div>
        )}

        {!isStrength && !isTechnique && (
          <div className="flex flex-col gap-2 min-w-[200px]">
            <label htmlFor="cardio-metric-select" className="font-semibold text-gray-600 text-sm">
              Метрика:
            </label>
            <select
              id="cardio-metric-select"
              value={cardioMetric}
              onChange={(e) => setCardioMetric(e.target.value as CardioMetricType)}
              className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base bg-white cursor-pointer transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
            >
              <option value="totalDuration">Время</option>
              <option value="totalDistance">Дистанция</option>
            </select>
          </div>
        )}
      </div>

      {chartConfig.datasets.length > 0 && chartLabels.length > 0 ? (
        <div className="w-full mb-6" style={{ height: '450px' }}>
          <Line data={chartConfig} options={chartOptions} />
        </div>
      ) : (
        <div className="text-center text-gray-500 py-12 bg-gray-50 rounded-lg border-2 border-dashed border-gray-200">
          <p className="m-0">Нет данных для отображения</p>
        </div>
      )}
    </section>
  )
}
