import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'
import config from '@/payload.config'
import { buildBriefing } from '@/lib/assistant/insights'
import { isAuthenticated as checkAuth } from '@/lib/auth'

/**
 * Приветствие секретаря по данным терминала («три дня без зала, босс»).
 * Модель не вызывается — только чтение базы, поэтому это бесплатно и быстро.
 */
export async function GET(request: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }
  const params = request.nextUrl.searchParams
  const rawDate = params.get('date') ?? ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10)
  const rawTime = params.get('time') ?? ''
  const time = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : undefined

  try {
    const payload = await getPayload({ config })
    const briefing = await buildBriefing(payload, date, time)
    return NextResponse.json({ greeting: briefing.greeting })
  } catch (err) {
    console.error('Assistant briefing error:', err)
    return NextResponse.json({ error: 'Сводка недоступна' }, { status: 500 })
  }
}
