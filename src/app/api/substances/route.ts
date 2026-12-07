import { getPayload, type Where } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { isSubstanceKind } from '@/lib/substances'
import { parseSubstanceInput } from '@/lib/substance-input'

export async function POST(request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  try {
    const data = parseSubstanceInput(await request.json().catch(() => null))
    if ('error' in data) {
      return NextResponse.json({ error: data.error }, { status: 400 })
    }

    const payload = await getPayload({ config })
    const substance = await payload.create({ collection: 'substances', data })

    return NextResponse.json(substance, { status: 201 })
  } catch (error) {
    console.error('Error creating substance:', error)
    return NextResponse.json({ error: 'Не удалось создать вещество' }, { status: 500 })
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
    const kind = searchParams.get('kind')

    const conditions: Where[] = []
    if (search) conditions.push({ name: { like: search } })
    if (isSubstanceKind(kind)) conditions.push({ kind: { equals: kind } })

    const substances = await payload.find({
      collection: 'substances',
      sort: 'name',
      pagination: false,
      depth: 0,
      ...(conditions.length > 0 && { where: { and: conditions } }),
    })

    return NextResponse.json(substances)
  } catch (error) {
    console.error('Error fetching substances:', error)
    return NextResponse.json({ error: 'Не удалось загрузить вещества' }, { status: 500 })
  }
}
