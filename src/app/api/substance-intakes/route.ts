import { getPayload, type Where } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { dayKeyToStored, isDayKey, storedToDayKey } from '@/lib/substances'

/** Самый длинный период, который отдаём за раз (сутки) */
const MAX_RANGE_DAYS = 400

/**
 * GET ?from=YYYY-MM-DD&to=YYYY-MM-DD — отметки приёма за период (включительно).
 * Ответ: { intakes: [{ substance: id, day: 'YYYY-MM-DD' }] }.
 */
export async function GET(request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const from = searchParams.get('from')
  const to = searchParams.get('to') ?? from
  if (!isDayKey(from) || !isDayKey(to) || from > to) {
    return NextResponse.json({ error: 'Нужен период from/to в формате ГГГГ-ММ-ДД' }, { status: 400 })
  }
  const spanDays = (Date.parse(dayKeyToStored(to)) - Date.parse(dayKeyToStored(from))) / 86_400_000
  if (spanDays > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: 'Слишком длинный период' }, { status: 400 })
  }

  try {
    const payload = await getPayload({ config })
    const { docs } = await payload.find({
      collection: 'substance-intakes',
      where: {
        and: [
          { date: { greater_than_equal: dayKeyToStored(from) } },
          { date: { less_than_equal: `${to}T23:59:59.999Z` } },
        ],
      },
      pagination: false,
      depth: 0,
    })

    const intakes = docs.map((d) => ({
      substance: typeof d.substance === 'string' ? d.substance : d.substance.id,
      day: storedToDayKey(d.date),
    }))

    return NextResponse.json({ intakes })
  } catch (error) {
    console.error('Error fetching substance intakes:', error)
    return NextResponse.json({ error: 'Не удалось загрузить отметки приёма' }, { status: 500 })
  }
}

/**
 * POST { substance: id, day: 'YYYY-MM-DD', taken: boolean } — выставить отметку.
 * Идемпотентно: повторный вызов с тем же taken ничего не меняет, так что
 * двойной клик или повтор запроса не плодит дубли.
 */
export async function POST(request: NextRequest) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    substance?: unknown
    day?: unknown
    taken?: unknown
  } | null
  const substance = typeof body?.substance === 'string' ? body.substance : ''
  const day = body?.day
  if (!substance || !isDayKey(day) || typeof body?.taken !== 'boolean') {
    return NextResponse.json({ error: 'Нужны substance, day (ГГГГ-ММ-ДД) и taken' }, { status: 400 })
  }

  try {
    const payload = await getPayload({ config })
    const sameDay: Where = {
      and: [
        { substance: { equals: substance } },
        { date: { greater_than_equal: dayKeyToStored(day) } },
        { date: { less_than_equal: `${day}T23:59:59.999Z` } },
      ],
    }

    if (!body.taken) {
      await payload.delete({ collection: 'substance-intakes', where: sameDay, depth: 0 })
      return NextResponse.json({ substance, day, taken: false })
    }

    const existing = await payload.find({
      collection: 'substance-intakes',
      where: sameDay,
      limit: 1,
      depth: 0,
    })
    if (existing.totalDocs === 0) {
      // Проверяем, что вещество существует: иначе отметка повиснет в воздухе
      await payload.findByID({ collection: 'substances', id: substance, depth: 0 })
      await payload.create({
        collection: 'substance-intakes',
        data: { substance, date: dayKeyToStored(day) },
      })
    }
    return NextResponse.json({ substance, day, taken: true })
  } catch (error) {
    console.error('Error saving substance intake:', error)
    return NextResponse.json({ error: 'Не удалось сохранить отметку' }, { status: 500 })
  }
}
