import { getPayload } from 'payload'
import { NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { evaluateProgram, indexWorkouts, programExerciseIds } from '@/lib/programs'

/**
 * Программы подготовки вместе с прогрессом, посчитанным по реальным тренировкам.
 * Прогресс нигде не хранится — он пересчитывается на каждый запрос.
 */
export async function GET() {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  try {
    const payload = await getPayload({ config })
    const { docs: programs } = await payload.find({
      collection: 'programs',
      sort: 'createdAt',
      limit: 100,
      // 2 — чтобы у упражнений развернулись фото (media)
      depth: 2,
    })

    const exerciseIds = [...new Set(programs.flatMap(programExerciseIds))]
    const { docs: workouts } = exerciseIds.length
      ? await payload.find({
          collection: 'workouts',
          where: {
            and: [
              { isSkip: { not_equals: true } },
              { 'exercises.exercise': { in: exerciseIds } },
            ],
          },
          limit: 5000,
          depth: 0,
        })
      : { docs: [] }

    const index = indexWorkouts(workouts)
    const docs = programs.map((program) => ({
      ...program,
      progress: evaluateProgram(program, index),
    }))

    return NextResponse.json({ docs })
  } catch (error) {
    console.error('Error fetching programs:', error)
    return NextResponse.json({ error: 'Failed to fetch programs' }, { status: 500 })
  }
}
