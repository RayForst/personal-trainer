'use client'

import React, { useEffect, useState } from 'react'
import type { Workout, Goal } from '@/payload-types'
import GoalDayModal from './GoalDayModal'

interface WorkoutStatsProps {
  workouts: Workout[]
  selectedDate: string | null
  compact?: boolean
}

interface WorkoutStats {
  totalTonnage: number // Общий тоннаж в кг
  totalSets: number // Общее количество подходов
  totalReps: number // Общее количество повторений
  totalDuration: number // Общая длительность кардио в минутах
  maxWeight: number // Максимальный вес
  maxReps: number // Максимальное количество повторений
  exerciseCount: number // Количество упражнений
  strengthExercises: number // Количество силовых упражнений
  cardioExercises: number // Количество кардио упражнений
  techniqueExercises: number // Количество упражнений «техника» (удары/повторы × раунды)
  lfkExercises: number // Количество упражнений ЛФК (повторы / удержание)
}

// Расширенный тип для цели с информацией об активности
type GoalWithActivity = Goal & {
  activityValue?: number | null
  activityRecordId?: string | null
}

export default function WorkoutStats({
  workouts,
  selectedDate,
  compact = false,
}: WorkoutStatsProps) {
  const [goals, setGoals] = useState<GoalWithActivity[]>([])
  const [selectedGoal, setSelectedGoal] = useState<Goal | null>(null)
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false)

  // Функция для загрузки целей
  const fetchGoals = async (date: string) => {
    try {
      const response = await fetch(`/api/goals?date=${date}`)
      if (response.ok) {
        const data = await response.json()
        setGoals(data.docs || [])
      }
    } catch (error) {
      console.error('Error fetching goals:', error)
    }
  }

  // Загружаем цели при изменении выбранной даты
  useEffect(() => {
    if (selectedDate) {
      fetchGoals(selectedDate)
    } else {
      setGoals([])
    }
  }, [selectedDate])

  // Функция для форматирования времени из минут в мм:сс
  const formatDuration = (minutes: number): string => {
    if (minutes === 0) return '00:00'

    const totalSeconds = Math.round(minutes * 60)
    const mins = Math.floor(totalSeconds / 60)
    const secs = totalSeconds % 60

    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  // Функция для форматирования даты
  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleDateString('ru-RU', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    })
  }

  const calculateStats = (workouts: Workout[]): WorkoutStats => {
    let totalTonnage = 0
    let totalSets = 0
    let totalReps = 0
    let totalDuration = 0
    let maxWeight = 0
    let maxReps = 0
    let exerciseCount = 0
    let strengthExercises = 0
    let cardioExercises = 0
    let techniqueExercises = 0
    let lfkExercises = 0

    // "мм:сс" / "чч:мм:сс" / число (≤300 — секунды, иначе минуты) → минуты
    const parseDurationMinutes = (raw: string): number => {
      const durationStr = raw.trim()
      if (durationStr.includes(':')) {
        const parts = durationStr.split(':').map(Number)
        if (parts.length === 2) return parts[0] + (parts[1] || 0) / 60
        if (parts.length === 3) return parts[0] * 60 + parts[1] + (parts[2] || 0) / 60
        return 0
      }
      const num = parseFloat(durationStr)
      if (isNaN(num)) return 0
      return num <= 300 ? num / 60 : num
    }

    workouts.forEach((workout) => {
      workout.exercises?.forEach((exercise) => {
        exerciseCount++

        if (exercise.exerciseType === 'strength') {
          strengthExercises++

          exercise.sets?.forEach((set) => {
            if (set.reps && set.weight) {
              const reps = parseInt(set.reps) || 0
              const weight = parseFloat(set.weight) || 0

              totalSets++
              totalReps += reps
              totalTonnage += reps * weight
              maxWeight = Math.max(maxWeight, weight)
              maxReps = Math.max(maxReps, reps)
            }
          })
        } else if (exercise.exerciseType === 'technique' || exercise.exerciseType === 'lfk') {
          // Техника / ЛФК: повторы идут в счёт повторов, раунды/удержание — во время
          if (exercise.exerciseType === 'lfk') lfkExercises++
          else techniqueExercises++

          exercise.sets?.forEach((set) => {
            const reps = parseInt(set.reps || '') || 0
            const minutes = set.duration ? parseDurationMinutes(set.duration) : 0
            if (reps > 0 || minutes > 0) {
              totalSets++
              totalReps += reps
              maxReps = Math.max(maxReps, reps)
              totalDuration += minutes
            }
          })
        } else if (exercise.exerciseType === 'cardio') {
          cardioExercises++

          exercise.sets?.forEach((set) => {
            if (set.duration) {
              totalDuration += parseDurationMinutes(set.duration)
              totalSets++
            }
          })
        }
      })
    })

    return {
      totalTonnage: Math.round(totalTonnage * 100) / 100,
      totalSets,
      totalReps,
      totalDuration: Math.round(totalDuration * 100) / 100,
      maxWeight,
      maxReps,
      exerciseCount,
      strengthExercises,
      cardioExercises,
      techniqueExercises,
      lfkExercises,
    }
  }

  const stats = calculateStats(workouts)

  // compact: квадратные плитки фиксированного размера. Число всегда на одной высоте
  // (центр плитки), однострочная подпись прижата к низу — ряд не «прыгает».
  const cardSize = compact ? 'w-24 h-24 shrink-0' : 'w-40 h-40'
  const cardPadding = compact ? 'px-1 pt-1 pb-2' : 'p-4'
  const valueSize = compact ? 'text-lg leading-none' : 'text-2xl'
  const unitSize = compact ? 'text-[11px]' : 'text-sm'
  const labelSize = compact ? 'text-[11px] leading-none tracking-wide' : 'text-sm'

  const cardBase = `${cardSize} flex flex-col items-center rounded-lg ${cardPadding} text-center transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md`
  const statCard = `${cardBase} border border-gray-200 bg-gray-50`
  // градиент без тёмного низа: тёмная подпись на нём должна читаться
  const statCardPrimary = `${cardBase} border-none bg-gradient-to-br from-[#6af7a3] to-[#2fbf6c] text-[#05100a]`

  const Tile = ({
    value,
    unit,
    label,
    primary = false,
  }: {
    value: React.ReactNode
    unit?: string
    label: string
    primary?: boolean
  }) => (
    <div className={primary ? statCardPrimary : statCard}>
      <div className="flex-1 flex items-center justify-center whitespace-nowrap">
        <span className={`${valueSize} font-bold`}>{value}</span>
        {unit && (
          <span className={`${unitSize} ml-0.5 ${primary ? 'opacity-75' : 'text-gray-500'}`}>
            {unit}
          </span>
        )}
      </div>
      <div
        className={`${labelSize} truncate max-w-full ${primary ? 'font-medium' : 'text-gray-600'}`}
      >
        {label}
      </div>
    </div>
  )

  // состав дня: всего + разбивка по типам (нулевые типы не показываем)
  const composition = [
    { label: 'упражнений', value: stats.exerciseCount, lead: true },
    { label: 'силовых', value: stats.strengthExercises },
    { label: 'кардио', value: stats.cardioExercises },
    { label: 'техника', value: stats.techniqueExercises },
    { label: 'лфк', value: stats.lfkExercises },
  ].filter((row) => row.lead || row.value > 0)

  if (!selectedDate) return null

  return (
    <section className={compact ? '' : 'bg-white rounded-xl p-6 shadow-sm'}>
      {/* compact — сводка внутри панели тренировок, заголовок там уже есть */}
      {!compact && (
        <h2 className="m-0 text-gray-800 text-2xl mb-6">
          Статистика дня{' '}
          <span className="text-sm text-gray-500 font-normal">({formatDate(selectedDate)})</span>
        </h2>
      )}
      {/* плитки объёма, справа от них — состав текстовой колонкой, дальше цели */}
      <div className={`flex flex-wrap items-stretch ${compact ? 'gap-1.5' : 'gap-2'}`}>
        {/* объём */}
        <div className={`flex flex-wrap ${compact ? 'gap-1.5' : 'gap-2'}`}>
          <Tile
            primary
            value={stats.totalTonnage.toLocaleString('ru-RU')}
            unit="кг"
            label="тоннаж"
          />
          <Tile value={stats.totalSets} label="подходов" />
          <Tile value={stats.totalReps} label="повторений" />
          {stats.maxWeight > 0 && <Tile value={stats.maxWeight} unit="кг" label="макс. вес" />}
          {stats.maxReps > 0 && <Tile value={stats.maxReps} label="макс. повт." />}
          {stats.totalDuration > 0 && (
            <Tile value={formatDuration(stats.totalDuration)} label="время" />
          )}
        </div>

        {/* состав */}
        <dl
          className={`m-0 flex flex-col justify-center ${compact ? 'ml-2 gap-0.5 text-xs' : 'ml-4 gap-1 text-sm'}`}
        >
          {composition.map(({ label, value, lead }) => (
            <div key={label} className="flex items-baseline gap-2 whitespace-nowrap">
              <dt className="order-2 m-0 text-gray-500">{label}</dt>
              <dd
                className={`order-1 m-0 min-w-[2ch] text-right font-bold ${lead ? 'text-gray-800' : 'text-gray-600'}`}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>

        {goals.length > 0 && (
          <div className={`flex flex-wrap ${compact ? 'gap-1.5' : 'gap-2'}`}>
            {/* Отображение целей */}
            {goals.map((goal) => {
              // Получаем URL изображения
              const imageUrl =
                goal.image &&
                typeof goal.image === 'object' &&
                goal.image !== null &&
                'url' in goal.image
                  ? goal.image.url
                  : null

              const cardStyle: React.CSSProperties = imageUrl
                ? {
                    backgroundImage: `url(${imageUrl})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    backgroundRepeat: 'no-repeat',
                    color: 'white',
                    position: 'relative',
                    border: 'none',
                  }
                : {}

              return (
                <div
                  key={goal.id}
                  className={`${statCard} justify-center cursor-pointer relative`}
                  style={cardStyle}
                  onClick={() => {
                    setSelectedGoal(goal)
                    setIsGoalModalOpen(true)
                  }}
                >
                  {imageUrl && (
                    <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/30 to-purple-600/25 rounded-lg z-0" />
                  )}
                  <div className="relative z-10">
                    <div className={`${valueSize} font-bold${compact ? '' : ' mb-2'}`}>
                      {goal.activityValue !== null && goal.activityValue !== undefined
                        ? goal.activityValue.toLocaleString()
                        : '—'}
                      {goal.unit && goal.unit.toLowerCase().trim() !== 'секунд' && ` ${goal.unit}`}
                    </div>
                    <div className={`${labelSize} opacity-80 line-clamp-2`}>{goal.name}</div>
                  </div>
                  {goal.endDate && (
                    <div
                      className={`font-bold opacity-80 ${compact ? 'text-xs mt-1' : 'text-base mt-4'}`}
                    >
                      {new Date(goal.endDate).toLocaleDateString('ru-RU')}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <GoalDayModal
        goal={selectedGoal}
        date={selectedDate}
        isOpen={isGoalModalOpen}
        onClose={() => {
          setIsGoalModalOpen(false)
          setSelectedGoal(null)
        }}
        onUpdate={() => {
          if (selectedDate) {
            fetchGoals(selectedDate)
          }
        }}
      />
    </section>
  )
}
