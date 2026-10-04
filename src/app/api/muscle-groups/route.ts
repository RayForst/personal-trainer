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

export async function GET() {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  try {
    const payload = await getPayload({ config })
    const result = await payload.find({
      collection: 'muscle-groups',
      sort: 'order',
      limit: 500,
    })
    return NextResponse.json(result)
  } catch (error) {
    console.error('Error fetching muscle groups:', error)
    return NextResponse.json(
      { error: 'Ошибка загрузки групп мышц' },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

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

    const record = await payload.create({
      collection: 'muscle-groups',
      data: {
        name,
        order,
        description: description || undefined,
      },
    })

    return NextResponse.json(record, { status: 201 })
  } catch (error) {
    console.error('Error creating muscle group:', error)
    return NextResponse.json(
      { error: 'Ошибка сохранения' },
      { status: 500 },
    )
  }
}
