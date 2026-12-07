import { getPayload } from 'payload'
import config from '@/payload.config'
import { NextRequest, NextResponse } from 'next/server'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { deleteMediaQuietly, mediaIds, parsePhotoIds } from '@/lib/exercise-photos'

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const { id } = await params

  try {
    const payload = await getPayload({ config })
    const body = await request.json()

    const updateData: any = {
      name: body.name,
      exerciseType: body.exerciseType || 'strength',
      muscleGroups: Array.isArray(body.muscleGroups) ? body.muscleGroups : [],
      description: body.description || null,
      notes: body.notes || null,
    }

    // Фото меняем, только если клиент их прислал (ассистент и старые клиенты поле не шлют)
    const nextPhotos = parsePhotoIds(body.photos)
    let removed: string[] = []
    if (nextPhotos) {
      const before = await payload.findByID({ collection: 'exercises', id, depth: 0 })
      removed = mediaIds(before.photos).filter((p) => !nextPhotos.includes(p))
      updateData.photos = nextPhotos
    }

    const updatedExercise = await payload.update({
      collection: 'exercises',
      id,
      data: updateData,
    })
    // Убранные из упражнения файлы больше никому не нужны
    await deleteMediaQuietly(payload, removed)

    return NextResponse.json(updatedExercise)
  } catch (error) {
    console.error('Error updating exercise:', error)
    return NextResponse.json({ error: 'Failed to update exercise' }, { status: 500 })
  }
}

export async function DELETE(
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

    const before = await payload.findByID({ collection: 'exercises', id, depth: 0 })
    await payload.delete({
      collection: 'exercises',
      id,
    })
    await deleteMediaQuietly(payload, mediaIds(before.photos))

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting exercise:', error)
    return NextResponse.json({ error: 'Failed to delete exercise' }, { status: 500 })
  }
}
