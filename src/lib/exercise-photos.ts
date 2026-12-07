import type { Payload } from 'payload'

/** Сколько фото можно прикрепить к одному упражнению */
export const MAX_EXERCISE_PHOTOS = 6
/** Потолок размера одного загружаемого файла */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024
/** Длинная сторона сохраняемого фото: телефонные 12 Мп для справочника избыточны */
export const PHOTO_MAX_SIDE = 1600

const ID_RE = /^[a-f0-9]{24}$/i

/** id медиа из значения поля photos (id строкой или развёрнутый документ) */
export function mediaIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String((v as { id?: unknown }).id ?? '') : ''))
    .filter((v) => ID_RE.test(v))
}

/** photos из тела запроса: undefined — поле не прислали (не трогаем), иначе список id без дублей */
export function parsePhotoIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return [...new Set(mediaIds(value))].slice(0, MAX_EXERCISE_PHOTOS)
}

/** Удалить файлы, не роняя основной запрос: осиротевший файл — не причина для 500 */
export async function deleteMediaQuietly(payload: Payload, ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await payload.delete({ collection: 'media', id })
    } catch (err) {
      console.warn(`exercise photo cleanup failed id=${id}`, err)
    }
  }
}
