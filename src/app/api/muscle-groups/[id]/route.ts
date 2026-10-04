import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import config from '@/payload.config'

async function checkAuth(): Promise<boolean> {
  try {
    const cookieStore = await cookies()
    const authToken = cookieStore.get('auth_token')
    return authToken?.value === 'authenticated'
  } catch {
    return false
  }
}

export async function PUT(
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
    const body = await request.json()
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const order = typeof body.order === 'number' ? body.order : 0
    const description = typeof body.description === 'string' ? body.description.trim() || null : null

    if (!name) {
      return NextResponse.json(
        { error: 'Укажите название группы мышц' },
        { status: 400 },
      )
    }

    const record = await payload.update({
      collection: 'muscle-groups',
      id,
      data: {
        name,
        order,
        description: description || undefined,
      },
    })

    return NextResponse.json(record)
  } catch (error) {
    console.error('Error updating muscle group:', error)
    return NextResponse.json(
      { error: 'Ошибка сохранения' },
      { status: 500 },
    )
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
    await payload.delete({
      collection: 'muscle-groups',
      id,
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting muscle group:', error)
    return NextResponse.json(
      { error: 'Ошибка удаления' },
      { status: 500 },
    )
  }
}
