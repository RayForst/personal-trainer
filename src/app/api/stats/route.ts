import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'

export async function GET(_request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  try {
    const payload = await getPayload({ config })

    const [
      exercisesRes,
      workoutsRes,
      lastWorkoutRes,
      lastBodyMeasurementsRes,
      lastBodyStateRes,
      lastBodyFatRes,
    ] = await Promise.all([
        payload.find({
          collection: 'exercises',
          limit: 0,
        }),
        payload.find({
          collection: 'workouts',
          limit: 10000,
          depth: 2,
          where: {
            isSkip: { not_equals: true },
          },
        }),
        payload.find({
          collection: 'workouts',
          limit: 1,
          sort: '-date',
          where: {
            isSkip: { not_equals: true },
          },
        }),
        payload.find({
          collection: 'body-measurements',
          limit: 1,
          sort: '-date',
        }),
        payload.find({
          collection: 'body-state',
          limit: 1,
          sort: '-date',
        }),
        payload.find({
          collection: 'body-fat',
          limit: 1,
          sort: '-date',
        }),
      ])

    let maxWeight = 0
    let totalVolume = 0

    workoutsRes.docs.forEach((workout) => {
      workout.exercises?.forEach((exercise) => {
        if (exercise.exerciseType === 'strength' && exercise.sets) {
          exercise.sets.forEach((set) => {
            const reps = parseInt(String(set.reps || 0)) || 0
            const weight = parseFloat(String(set.weight || 0)) || 0
            if (reps && weight) {
              totalVolume += reps * weight
              maxWeight = Math.max(maxWeight, weight)
            }
          })
        }
      })
    })

    const lastWorkout = lastWorkoutRes.docs[0]
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    let daysSinceLastWorkout: number | null = null
    if (lastWorkout?.date) {
      const lastDate = new Date(lastWorkout.date)
      lastDate.setHours(0, 0, 0, 0)
      daysSinceLastWorkout = Math.floor(
        (today.getTime() - lastDate.getTime()) / (24 * 60 * 60 * 1000),
      )
    }

    const lastBody = lastBodyMeasurementsRes.docs[0] as
      | { weight?: number; bodyFat?: number; date?: string }
      | undefined
    const lastBodyState = lastBodyStateRes.docs[0] as
      | { weight: number; date?: string }
      | undefined
    const lastBodyFat = lastBodyFatRes.docs[0] as
      | { value: number; date?: string }
      | undefined

    let currentWeight: number | null = lastBody?.weight ?? null
    let currentBodyFat: number | null = lastBody?.bodyFat ?? null
    if (currentWeight == null && lastBodyState?.weight != null) {
      currentWeight = lastBodyState.weight
    }
    if (currentBodyFat == null && lastBodyFat?.value != null) {
      currentBodyFat = lastBodyFat.value
    }

    return NextResponse.json({
      exercisesCount: exercisesRes.totalDocs,
      workoutsCount: workoutsRes.totalDocs,
      maxWeight: Math.round(maxWeight * 10) / 10,
      totalVolume: Math.round(totalVolume),
      daysSinceLastWorkout,
      currentWeight,
      currentBodyFat,
    })
  } catch (error) {
    console.error('Error fetching stats:', error)
    return NextResponse.json(
      { error: 'Ошибка загрузки статистики' },
      { status: 500 },
    )
  }
}
