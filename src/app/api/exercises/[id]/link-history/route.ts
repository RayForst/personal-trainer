import { getPayload } from 'payload'
import config from '@/payload.config'
import { NextRequest, NextResponse } from 'next/server'
import { isAuthenticated } from '@/lib/auth'
import { getExerciseRefId } from '@/lib/exercises'

/**
 * Привязка истории к упражнению справочника.
 *
 * GET  → список legacy-названий из тренировок (непривязанных или привязанных
 *        к ЭТОМУ упражнению) с количеством записей — для чекбоксов в UI.
 * POST { names: string[] } → проставить exercise=id во всех записях тренировок,
 *        чьё name (trim, case-insensitive) входит в names. Идемпотентно.
 * POST { unlink: true, names: string[] } → снять привязку у записей с этими
 *        названиями (на случай ошибки).
 */

const norm = (s: string) => s.trim().toLowerCase()

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }
  const { id } = await params

  try {
    const payload = await getPayload({ config })
    const target = await payload.findByID({ collection: 'exercises', id, depth: 0 })
    const { docs } = await payload.find({
      collection: 'workouts',
      where: { isSkip: { not_equals: true } },
      limit: 5000,
      depth: 0,
      select: { exercises: true, date: true },
    })

    // name → { count, linkedHere, linkedElsewhere, lastDate, types }
    const acc = new Map<
      string,
      {
        name: string
        count: number
        linkedHere: number
        linkedElsewhere: number
        lastDate: string
        types: Record<string, number>
      }
    >()

    for (const w of docs) {
      for (const ex of w.exercises || []) {
        const key = norm(ex.name)
        if (!key) continue
        const ref = getExerciseRefId(ex.exercise)
        const item = acc.get(key) || {
          name: ex.name.trim(),
          count: 0,
          linkedHere: 0,
          linkedElsewhere: 0,
          lastDate: '',
          types: {},
        }
        item.count++
        item.types[ex.exerciseType] = (item.types[ex.exerciseType] || 0) + 1
        if (ref === id) item.linkedHere++
        else if (ref) item.linkedElsewhere++
        if (String(w.date) > item.lastDate) item.lastDate = String(w.date)
        acc.set(key, item)
      }
    }

    // Показываем то, что можно привязать сюда: непривязанное + уже привязанное сюда.
    // Привязанное к другому упражнению — скрываем (нужен явный unlink там).
    const names = [...acc.values()]
      .filter((n) => n.linkedElsewhere < n.count)
      .sort((a, b) => b.count - a.count)
      .map((n) => {
        // Преобладающий тип у legacy-записей этого названия
        const dominantType = (Object.entries(n.types).sort((a, b) => b[1] - a[1])[0]?.[0] ??
          'strength') as 'strength' | 'cardio' | 'technique' | 'lfk'
        return {
          name: n.name,
          count: n.count - n.linkedElsewhere,
          linked: n.linkedHere > 0 && n.linkedHere === n.count - n.linkedElsewhere,
          lastDate: n.lastDate.slice(0, 10),
          type: dominantType,
          // Тип записей не совпадает с типом упражнения справочника
          typeMismatch: dominantType !== target.exerciseType,
        }
      })

    return NextResponse.json({ names, targetType: target.exerciseType })
  } catch (error) {
    console.error('link-history GET error:', error)
    return NextResponse.json({ error: 'Ошибка при загрузке истории' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }
  const { id } = await params

  try {
    const body = await request.json()
    const names: string[] = Array.isArray(body.names) ? body.names : []
    const unlink: boolean = body.unlink === true
    if (names.length === 0) {
      return NextResponse.json({ error: 'names пуст' }, { status: 400 })
    }
    const wanted = new Set(names.map(norm))

    const payload = await getPayload({ config })

    // Убедимся, что упражнение существует
    await payload.findByID({ collection: 'exercises', id, depth: 0 })

    const { docs } = await payload.find({
      collection: 'workouts',
      where: { isSkip: { not_equals: true } },
      limit: 5000,
      depth: 0,
    })

    let touchedWorkouts = 0
    let touchedEntries = 0

    for (const w of docs) {
      let changed = false
      const nextExercises = (w.exercises || []).map((ex) => {
        if (!wanted.has(norm(ex.name))) return ex
        const ref = getExerciseRefId(ex.exercise)
        if (unlink) {
          if (ref !== id) return ex
          changed = true
          touchedEntries++
          return { ...ex, exercise: null }
        }
        // link: не трогаем записи, привязанные к ДРУГОМУ упражнению
        if (ref && ref !== id) return ex
        if (ref === id) return ex
        changed = true
        touchedEntries++
        return { ...ex, exercise: id }
      })

      if (changed) {
        await payload.update({
          collection: 'workouts',
          id: w.id,
          data: { exercises: nextExercises },
          depth: 0,
        })
        touchedWorkouts++
      }
    }

    return NextResponse.json({ ok: true, touchedWorkouts, touchedEntries, unlink })
  } catch (error) {
    console.error('link-history POST error:', error)
    return NextResponse.json({ error: 'Ошибка при привязке истории' }, { status: 500 })
  }
}
