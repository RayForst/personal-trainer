import Anthropic from '@anthropic-ai/sdk'
import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { clientIp, envInt, rateLimit, tooManyRequests } from '@/lib/rate-limit'
import {
  LABEL_MAX_SIDE,
  LabelNotConfiguredError,
  LabelUnreadableError,
  MAX_LABEL_PHOTOS,
  MAX_LABEL_PHOTO_BYTES,
  recognizeSubstanceLabel,
} from '@/lib/substance-label'

// Распознавание идёт 5–30 секунд: не даём платформе оборвать запрос раньше
export const maxDuration = 120

/**
 * POST multipart (поле files, до 4 фото одной упаковки) →
 * { name, kind, dose, unit, notes, components[] } для формы вещества.
 * Ничего не сохраняет: оператор проверяет распознанное и жмёт «Добавить».
 */
export async function POST(request: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  // Каждый вызов — платный запрос к модели: лимит на случай утёкшей сессии
  const limit = rateLimit(
    `substance-label:${clientIp(request)}`,
    envInt('SUBSTANCE_LABEL_LIMIT', 30),
    60 * 60_000,
  )
  if (!limit.ok) {
    return tooManyRequests('Слишком много распознаваний, попробуйте позже', limit.retryAfterSec)
  }

  let files: File[]
  try {
    const formData = await request.formData()
    files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0)
  } catch {
    return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })
  }
  if (files.length === 0) return NextResponse.json({ error: 'Нет фото' }, { status: 400 })
  if (files.length > MAX_LABEL_PHOTOS) {
    return NextResponse.json(
      { error: `Не больше ${MAX_LABEL_PHOTOS} фото за раз` },
      { status: 400 },
    )
  }
  if (files.some((f) => f.size > MAX_LABEL_PHOTO_BYTES)) {
    return NextResponse.json({ error: 'Файл больше 20 МБ' }, { status: 400 })
  }

  const photos: Array<{ data: Buffer; mediaType: 'image/jpeg' }> = []
  for (const file of files) {
    try {
      const data = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate() // EXIF-ориентация телефона: иначе таблица уедет набок
        .resize({
          width: LABEL_MAX_SIDE,
          height: LABEL_MAX_SIDE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: 88 })
        .toBuffer()
      photos.push({ data, mediaType: 'image/jpeg' })
    } catch {
      return NextResponse.json({ error: `«${file.name}» — не изображение` }, { status: 400 })
    }
  }

  try {
    return NextResponse.json(await recognizeSubstanceLabel(photos))
  } catch (error) {
    if (error instanceof LabelNotConfiguredError) {
      return NextResponse.json(
        {
          error: 'Распознавание не настроено: добавь ANTHROPIC_API_KEY в .env и перезапусти сервер',
        },
        { status: 503 },
      )
    }
    if (error instanceof LabelUnreadableError) {
      return NextResponse.json(
        {
          error:
            'Не получилось прочитать этикетку. Снимите ближе и без бликов — или заполните вручную',
        },
        { status: 422 },
      )
    }
    if (error instanceof Anthropic.AuthenticationError) {
      return NextResponse.json({ error: 'Ключ ANTHROPIC_API_KEY отклонён' }, { status: 502 })
    }
    if (error instanceof Anthropic.RateLimitError) {
      return tooManyRequests('Сервис распознавания перегружен, попробуйте через минуту', 60)
    }
    if (error instanceof Anthropic.APIError) {
      console.error('Substance label recognition API error:', error.status, error.message)
      return NextResponse.json(
        { error: 'Сервис распознавания недоступен, попробуйте ещё раз' },
        { status: 502 },
      )
    }
    console.error('Error recognizing substance label:', error)
    return NextResponse.json({ error: 'Ошибка распознавания' }, { status: 500 })
  }
}
