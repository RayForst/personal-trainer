import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { getExerciseRefId } from '@/lib/exercises'
import { targetSets } from '@/lib/programs'

/**
 * «Записать выполнение»: отметка упражнения в программе = запись в тренировке.
 *
 * Добавляет упражнение с подходами по целевому объёму в тренировку программы
 * за указанный день (тренировка называется как программа; нет — создаётся).
 * Отдельного флага «выполнено» нет: плитка зачитывается от самой записи,
 * поэтому программа и обзор тренировок не расходятся.
 *
 *   POST { stageId, itemId, date?: 'YYYY-MM-DD' }   (date по умолчанию — сегодня)
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const { id } = await params

  try {
    const payload = await getPayload({ config })
    const body = (await request.json()) as { stageId?: string; itemId?: string; date?: string }

    const date =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : new Date().toISOString().split('T')[0]

    const program = await payload.findByID({ collection: 'programs', id, depth: 1 })
    const stage = (program.stages || []).find((s) => s.id === body.stageId)
    const item = (stage?.items || []).find((i) => i.id === body.itemId)
    if (!stage || !item) {
      return NextResponse.json({ error: 'Этап или упражнение не найдены' }, { status: 404 })
    }
    const exercise = typeof item.exercise === 'object' ? item.exercise : null
    if (!exercise) {
      return NextResponse.json({ error: 'Упражнение удалено из справочника' }, { status: 400 })
    }

    const entry = {
      exercise: exercise.id,
      name: exercise.name,
      exerciseType: exercise.exerciseType,
      sets: targetSets(item),
    }

    // Тренировка программы за этот день: одна на день, упражнения копятся в ней
    const { docs } = await payload.find({
      collection: 'workouts',
      where: {
        and: [
          { date: { equals: date } },
          { name: { equals: program.title } },
          { isSkip: { not_equals: true } },
        ],
      },
      limit: 1,
      depth: 0,
    })

    let workoutId: string
    if (docs[0]) {
      const exercises = docs[0].exercises || []
      // Повторное нажатие не плодит дубли: подходы упражнения заменяются
      const at = exercises.findIndex((e) => getExerciseRefId(e.exercise) === exercise.id)
      const next = at >= 0 ? exercises.map((e, i) => (i === at ? { ...e, sets: entry.sets } : e)) : [...exercises, entry]
      await payload.update({ collection: 'workouts', id: docs[0].id, data: { exercises: next }, depth: 0 })
      workoutId = docs[0].id
    } else {
      const created = await payload.create({
        collection: 'workouts',
        data: { name: program.title, date, exercises: [entry] },
        depth: 0,
      })
      workoutId = created.id
    }

    // Старая ручная галочка больше не нужна — факт теперь в тренировке
    if (item.doneManually) {
      const plain = await payload.findByID({ collection: 'programs', id, depth: 0 })
      await payload.update({
        collection: 'programs',
        id,
        depth: 0,
        data: {
          stages: (plain.stages || []).map((s) =>
            s.id !== stage.id
              ? s
              : { ...s, items: (s.items || []).map((i) => (i.id === item.id ? { ...i, doneManually: false } : i)) },
          ),
        },
      })
    }

    return NextResponse.json({ success: true, workoutId, date })
  } catch (error) {
    console.error('Error logging program item:', error)
    return NextResponse.json({ error: 'Failed to log program item' }, { status: 500 })
  }
}
