import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { parsePhotoIds } from '@/lib/exercise-photos'

export async function POST(request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  try {
    const payload = await getPayload({ config })
    const body = await request.json()

    const exerciseData: any = {
      name: body.name,
      exerciseType: body.exerciseType || 'strength',
      muscleGroups: Array.isArray(body.muscleGroups) ? body.muscleGroups : [],
      description: body.description || null,
      notes: body.notes || null,
      photos: parsePhotoIds(body.photos) ?? [],
    }

    const exercise = await payload.create({
      collection: 'exercises',
      data: exerciseData,
    })

    return NextResponse.json(exercise, { status: 201 })
  } catch (error) {
    console.error('Error creating exercise:', error)
    return NextResponse.json({ error: 'Failed to create exercise' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  try {
    const payload = await getPayload({ config })
    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search')
    const muscleGroup = searchParams.get('muscleGroup')
    const exerciseType = searchParams.get('exerciseType')

    const query: any = {
      collection: 'exercises',
      sort: 'name',
      // Справочник отдаём целиком: селектор в форме тренировки ищет по нему на клиенте
      limit: 1000,
    }

    const conditions: any[] = []

    if (search) {
      conditions.push({
        name: {
          like: search,
        },
      })
    }

    if (muscleGroup) {
      conditions.push({
        'muscleGroups.muscleGroup': {
          equals: muscleGroup,
        },
      })
    }

    if (exerciseType) {
      conditions.push({
        exerciseType: {
          equals: exerciseType,
        },
      })
    }

    if (conditions.length > 0) {
      query.where = {
        and: conditions,
      }
    }

    const exercises = await payload.find({
      ...query,
      depth: 1,
    })

    return NextResponse.json(exercises)
  } catch (error) {
    console.error('Error fetching exercises:', error)
    return NextResponse.json({ error: 'Failed to fetch exercises' }, { status: 500 })
  }
}
