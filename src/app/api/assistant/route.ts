import Anthropic from '@anthropic-ai/sdk'
import { NextRequest, NextResponse } from 'next/server'
import { AssistantNotConfiguredError, runAssistant } from '@/lib/assistant/run'
import type { OperatorNow } from '@/lib/assistant/prompt'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { clientIp, envInt, rateLimit, tooManyRequests } from '@/lib/rate-limit'

// Один ход ассистента может включать несколько вызовов модели и инструментов
export const maxDuration = 120

const MAX_TEXT_LENGTH = 4000
/** Больше — новая сессия (клиент сам сбрасывает, это страховка) */
const MAX_HISTORY_MESSAGES = 120
/** Тело запроса целиком (история с tool_result может быть объёмной, но не мегабайты) */
const MAX_BODY_BYTES = 800_000
/** Вызовов модели с одного IP в час — потолок расходов при утёкшей сессии */
const ASSISTANT_PER_HOUR = envInt('ASSISTANT_RATE_PER_HOUR', 60)
/** Общий потолок на весь сервер в час (IP за прокси можно подделать, бюджет — один) */
const ASSISTANT_GLOBAL_PER_HOUR = envInt('ASSISTANT_GLOBAL_RATE_PER_HOUR', 150)

function todayUTC(): string {
  return new Date().toISOString().slice(0, 10)
}

function parseNow(raw: unknown): OperatorNow {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const date = typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : todayUTC()
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined)
  return { date, weekday: str(o.weekday, 20), time: str(o.time, 8), tz: str(o.tz, 64) }
}

export async function POST(request: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const ip = clientIp(request)
  const limit = rateLimit(`assistant:${ip}`, ASSISTANT_PER_HOUR, 60 * 60_000)
  if (!limit.ok) {
    console.warn(`assistant rate-limited ip=${ip}`)
    return tooManyRequests('Слишком много запросов к ассистенту, подожди немного', limit.retryAfterSec)
  }
  const global = rateLimit('assistant:global', ASSISTANT_GLOBAL_PER_HOUR, 60 * 60_000)
  if (!global.ok) {
    console.warn('assistant global rate limit hit')
    return tooManyRequests('Ассистент перегружен, подожди немного', global.retryAfterSec)
  }

  let body: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Слишком большой запрос' }, { status: 413 })
    }
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 })
  }

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) return NextResponse.json({ error: 'Пустая команда' }, { status: 400 })
  if (text.length > MAX_TEXT_LENGTH) {
    return NextResponse.json({ error: 'Слишком длинная команда' }, { status: 400 })
  }

  const rawHistory = Array.isArray(body.history) ? body.history : []
  const wellFormed = rawHistory.every(
    (m) =>
      m && typeof m === 'object' && ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'assistant'),
  )
  const history = rawHistory.length > MAX_HISTORY_MESSAGES || !wellFormed ? [] : rawHistory

  try {
    const recap = typeof body.recap === 'string' && history.length === 0 ? body.recap.slice(0, 6000) : undefined
    const result = await runAssistant({ history, text, now: parseNow(body.now), recap })
    return NextResponse.json({
      text: result.text,
      actions: result.actions,
      galleries: result.galleries,
      history: result.history,
      reset: rawHistory.length > MAX_HISTORY_MESSAGES,
      usage: result.usage,
    })
  } catch (err) {
    if (err instanceof AssistantNotConfiguredError) {
      return NextResponse.json(
        { error: 'Ассистент не настроен: добавь ANTHROPIC_API_KEY в .env и перезапусти сервер' },
        { status: 503 },
      )
    }
    if (err instanceof Anthropic.AuthenticationError) {
      return NextResponse.json({ error: 'Ключ ANTHROPIC_API_KEY отклонён' }, { status: 502 })
    }
    if (err instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: 'Лимит запросов к модели, повтори через минуту' }, { status: 429 })
    }
    if (err instanceof Anthropic.APIConnectionError) {
      return NextResponse.json({ error: 'Нет связи с API модели' }, { status: 502 })
    }
    if (err instanceof Anthropic.APIError) {
      console.error('Assistant API error:', err.status, err.message)
      return NextResponse.json({ error: `Ошибка модели (${err.status})` }, { status: 502 })
    }
    console.error('Assistant error:', err)
    return NextResponse.json({ error: 'Внутренняя ошибка ассистента' }, { status: 500 })
  }
}
