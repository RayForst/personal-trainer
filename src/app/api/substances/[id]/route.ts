import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { parseSubstanceInput } from '@/lib/substance-input'

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const { id } = await params

  try {
    const data = parseSubstanceInput(await request.json().catch(() => null))
    if ('error' in data) {
      return NextResponse.json({ error: data.error }, { status: 400 })
    }

    const payload = await getPayload({ config })
    const substance = await payload.update({ collection: 'substances', id, data })

    return NextResponse.json(substance)
  } catch (error) {
    console.error('Error updating substance:', error)
    return NextResponse.json({ error: 'Не удалось сохранить вещество' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const { id } = await params

  try {
    const payload = await getPayload({ config })
    // Отметки приёма уходят вместе с веществом — хук afterDelete коллекции
    await payload.delete({ collection: 'substances', id })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting substance:', error)
    return NextResponse.json({ error: 'Не удалось удалить вещество' }, { status: 500 })
  }
}
