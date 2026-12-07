import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'
import { MAX_EXERCISE_PHOTOS, MAX_PHOTO_BYTES, PHOTO_MAX_SIDE } from '@/lib/exercise-photos'

/**
 * POST multipart (поле files, до 6 шт.) → [{ id, url, thumbUrl }].
 * Файлы сразу становятся документами media; к упражнению их привязывает
 * обычное сохранение формы (photos: [id…]). Фото ужимается до 1600 px по
 * длинной стороне и перекодируется в JPEG — заодно так отсеивается всё,
 * что не является картинкой.
 */
export async function POST(request: NextRequest) {
  if (!(await checkAuth())) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  let files: File[]
  try {
    const formData = await request.formData()
    files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0)
  } catch {
    return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })
  }
  if (files.length === 0) return NextResponse.json({ error: 'Нет файлов' }, { status: 400 })
  if (files.length > MAX_EXERCISE_PHOTOS) {
    return NextResponse.json({ error: `Не больше ${MAX_EXERCISE_PHOTOS} фото за раз` }, { status: 400 })
  }
  if (files.some((f) => f.size > MAX_PHOTO_BYTES)) {
    return NextResponse.json({ error: 'Файл больше 20 МБ' }, { status: 400 })
  }

  try {
    const payload = await getPayload({ config })
    const out: Array<{ id: string; url: string | null; thumbUrl: string | null }> = []
    for (const file of files) {
      let data: Buffer
      try {
        data = await sharp(Buffer.from(await file.arrayBuffer()))
          .rotate() // учесть EXIF-ориентацию телефона до того, как метаданные срежутся
          .resize({ width: PHOTO_MAX_SIDE, height: PHOTO_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer()
      } catch {
        return NextResponse.json({ error: `«${file.name}» — не изображение` }, { status: 400 })
      }
      const base = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'photo'
      const media = await payload.create({
        collection: 'media',
        data: { alt: 'Фото упражнения' },
        file: { data, mimetype: 'image/jpeg', name: `exercise-${base}.jpg`, size: data.length },
      })
      out.push({
        id: String(media.id),
        url: media.url ?? null,
        thumbUrl: media.sizes?.thumb?.url ?? media.url ?? null,
      })
    }
    return NextResponse.json({ photos: out }, { status: 201 })
  } catch (error) {
    console.error('Error uploading exercise photos:', error)
    return NextResponse.json({ error: 'Ошибка загрузки фото' }, { status: 500 })
  }
}
