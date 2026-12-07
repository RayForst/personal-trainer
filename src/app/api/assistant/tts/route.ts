import { NextRequest, NextResponse } from 'next/server'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { clientIp, envInt, rateLimit, take, tooManyRequests } from '@/lib/rate-limit'
import {
  TTS_MODELS,
  TTS_MODEL_ID,
  TTS_STYLES,
  TTS_STYLE_ID,
  TTS_VOICE_ID,
  TtsUpstreamError,
  isKnownModelId,
  isKnownStyleId,
  isTtsConfigured,
  isValidVoiceId,
  listVoices,
  synthesizeSpeech,
} from '@/lib/assistant/tts'

/** Реплики ассистента короткие; длинный текст — это ошибка клиента, а не задача для синтеза */
const MAX_TEXT_LENGTH = 1000
/** Запросов синтеза с одного IP в час */
const TTS_PER_HOUR = envInt('TTS_RATE_PER_HOUR', 120)
/** Символов синтеза с одного IP в сутки — потолок списания с баланса ElevenLabs */
const TTS_CHARS_PER_DAY = envInt('TTS_CHARS_PER_DAY', 15_000)
/** Общий потолок символов в сутки на весь сервер — защита баланса ElevenLabs */
const TTS_GLOBAL_CHARS_PER_DAY = envInt('TTS_GLOBAL_CHARS_PER_DAY', 25_000)
const DAY_MS = 24 * 60 * 60_000

/**
 * POST { text, voiceId?, modelId?, styleId? } → audio/mpeg (стрим). 503 — голос не
 * настроен, клиент читает браузером. Текст идёт в теле запроса, не в URL:
 * в репликах личные данные.
 */
export async function POST(request: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }
  if (!isTtsConfigured()) {
    return NextResponse.json({ error: 'Голос не настроен: нет ELEVENLABS_API_KEY' }, { status: 503 })
  }

  let text = ''
  let voiceId: string | undefined
  let modelId: string | undefined
  let styleId: string | undefined
  try {
    const body = (await request.json()) as {
      text?: unknown
      voiceId?: unknown
      modelId?: unknown
      styleId?: unknown
    }
    text = typeof body.text === 'string' ? body.text.trim() : ''
    voiceId = isValidVoiceId(body.voiceId) ? body.voiceId : undefined
    modelId = isKnownModelId(body.modelId) ? body.modelId : undefined
    styleId = isKnownStyleId(body.styleId) ? body.styleId : undefined
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 })
  }
  if (!text) return NextResponse.json({ error: 'Пустой текст' }, { status: 400 })
  if (text.length > MAX_TEXT_LENGTH) {
    return NextResponse.json({ error: 'Слишком длинный текст' }, { status: 400 })
  }

  const ip = clientIp(request)
  const perHour = rateLimit(`tts:${ip}`, TTS_PER_HOUR, 60 * 60_000)
  if (!perHour.ok) {
    console.warn(`tts rate-limited ip=${ip}`)
    return tooManyRequests('Слишком много запросов синтеза', perHour.retryAfterSec)
  }
  const chars = take(`tts-chars:${ip}`, text.length, TTS_CHARS_PER_DAY, DAY_MS)
  if (!chars.ok) {
    console.warn(`tts char budget exhausted ip=${ip}`)
    return tooManyRequests('Дневной лимит озвучки исчерпан', chars.retryAfterSec)
  }
  const globalChars = take('tts-chars:global', text.length, TTS_GLOBAL_CHARS_PER_DAY, DAY_MS)
  if (!globalChars.ok) {
    console.warn('tts global char budget exhausted')
    return tooManyRequests('Дневной лимит озвучки исчерпан', globalChars.retryAfterSec)
  }

  try {
    const upstream = await synthesizeSpeech(text, { voiceId, modelId, styleId })
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    if (err instanceof TtsUpstreamError) {
      console.error('TTS upstream error:', err.status, err.message)
      const hint =
        err.status === 401
          ? 'ключ ElevenLabs отклонён'
          : err.status === 404
            ? 'голос не найден — проверь ELEVENLABS_VOICE_ID'
            : err.status === 429
              ? 'лимит ElevenLabs исчерпан'
              : `ошибка синтеза (${err.status})`
      return NextResponse.json({ error: hint }, { status: 502 })
    }
    console.error('TTS error:', err)
    return NextResponse.json({ error: 'Ошибка синтеза' }, { status: 500 })
  }
}

/**
 * GET → статус, модели и настройки; GET ?voices=1 → плюс список голосов
 * аккаунта (для селектора в панели). Только для авторизованного оператора.
 */
export async function GET(request: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }
  const configured = isTtsConfigured()
  const base = {
    configured,
    model: TTS_MODEL_ID,
    voiceId: TTS_VOICE_ID,
    style: TTS_STYLE_ID,
    models: TTS_MODELS,
    styles: TTS_STYLES.map(({ id, label }) => ({ id, label })),
  }
  const wantVoices = request.nextUrl.searchParams.get('voices') === '1'
  if (!wantVoices || !configured) return NextResponse.json(base)
  try {
    const { voices, source } = await listVoices()
    return NextResponse.json({ ...base, voices, voicesSource: source })
  } catch (err) {
    const status = err instanceof TtsUpstreamError ? err.status : 500
    return NextResponse.json(
      { ...base, error: 'Не удалось получить список голосов' },
      { status: status === 503 ? 503 : 502 },
    )
  }
}
