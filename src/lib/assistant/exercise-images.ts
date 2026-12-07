import sharp from 'sharp'
import { MAX_PHOTO_BYTES, PHOTO_MAX_SIDE } from '@/lib/exercise-photos'

/**
 * Поиск картинок упражнений в открытых источниках — для ассистента.
 *
 * Источники (оба без ключей):
 *  - free-exercise-db (github.com/yuhonas/free-exercise-db) — ~880 упражнений,
 *    по два фото (начало/конец движения), общественное достояние (Unlicense);
 *  - Wikimedia Commons — иллюстрации и фото под свободными лицензиями.
 *
 * Кандидат адресуется коротким ref («fed:Incline_Dumbbell_Press/0»,
 * «commons:12345»), а не URL: модель возвращает ref выбранного варианта, и
 * адрес для скачивания сервер собирает САМ из ref. Так модель не может
 * заставить сервер сходить по произвольному адресу (SSRF), а в истории
 * сессии не копятся длинные ссылки.
 */

export interface ImageCandidate {
  ref: string
  /** Что на картинке — название упражнения в источнике / имя файла */
  title: string
  source: 'free-exercise-db' | 'Wikimedia Commons'
  license: string
  author?: string
  /** Адрес превью для показа в консоли (браузер грузит напрямую) */
  thumb: string
}

const UA = 'personal-terminal/1.0 (exercise thumbnails)'
const FETCH_TIMEOUT_MS = 12_000

/* ------------------------------------------------------------------ */
/* free-exercise-db                                                    */
/* ------------------------------------------------------------------ */

const FED_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main'
const FED_TTL_MS = 24 * 60 * 60_000
const FED_REF_RE = /^fed:([A-Za-z0-9_-]{1,120})\/(\d)$/

interface FedExercise {
  id: string
  name: string
  images: string[]
}

let fedCache: { at: number; items: FedExercise[] } | null = null

/** Каталог (~1 МБ JSON) держим в памяти процесса сутки; при сбое сети — прошлую копию */
async function fedCatalog(): Promise<FedExercise[]> {
  if (fedCache && Date.now() - fedCache.at < FED_TTL_MS) return fedCache.items
  try {
    const res = await fetch(`${FED_BASE}/dist/exercises.json`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const raw = (await res.json()) as unknown
    const items = (Array.isArray(raw) ? raw : []).flatMap((e): FedExercise[] => {
      const o = e as { id?: unknown; name?: unknown; images?: unknown }
      if (typeof o.id !== 'string' || typeof o.name !== 'string' || !Array.isArray(o.images)) return []
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(o.id)) return []
      return [{ id: o.id, name: o.name, images: o.images.filter((i): i is string => typeof i === 'string') }]
    })
    if (items.length === 0) throw new Error('пустой каталог')
    fedCache = { at: Date.now(), items }
    return items
  } catch (err) {
    console.warn('free-exercise-db catalog fetch failed:', err)
    return fedCache?.items ?? []
  }
}

const EN_STOP = new Set(['the', 'a', 'an', 'with', 'on', 'of', 'and', 'to', 'in', 'for', 'exercise'])

/** Слова английского названия: нижний регистр, без служебных, множественное число срезано */
function enTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 2 && !EN_STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
}

const fedImageUrl = (id: string, index: number) => `${FED_BASE}/exercises/${id}/${index}.jpg`

async function searchFed(query: string, maxExercises: number): Promise<ImageCandidate[]> {
  const q = enTokens(query)
  if (q.length === 0) return []
  const catalog = await fedCatalog()
  const scored = catalog
    .map((ex) => {
      const n = enTokens(ex.name)
      const common = q.filter((w) => n.some((x) => x === w || x.startsWith(w) || w.startsWith(x)))
      return { ex, score: common.length / q.length, extra: n.length - common.length }
    })
    // Одного общего слова из трёх мало («press» есть у сотни упражнений)
    .filter((s) => s.score >= 0.6 && s.ex.images.length > 0)
    .sort((a, b) => b.score - a.score || a.extra - b.extra || a.ex.name.localeCompare(b.ex.name))
    .slice(0, maxExercises)

  return scored.flatMap(({ ex }) =>
    ex.images.slice(0, 2).map((_, i): ImageCandidate => ({
      ref: `fed:${ex.id}/${i}`,
      title: `${ex.name} · ${i === 0 ? 'начало' : 'конец'}`,
      source: 'free-exercise-db',
      license: 'Public domain',
      thumb: fedImageUrl(ex.id, i),
    })),
  )
}

/* ------------------------------------------------------------------ */
/* Wikimedia Commons                                                   */
/* ------------------------------------------------------------------ */

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const COMMONS_REF_RE = /^commons:(\d{1,12})$/
const COMMONS_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])
const COMMONS_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org'])

interface CommonsPage {
  pageid?: number
  title?: string
  index?: number
  imageinfo?: Array<{
    url?: string
    thumburl?: string
    mime?: string
    size?: number
    width?: number
    extmetadata?: Record<string, { value?: unknown } | undefined>
  }>
}

function isCommonsFileUrl(value: string | undefined): value is string {
  if (!value) return false
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && COMMONS_HOSTS.has(u.hostname)
  } catch {
    return false
  }
}

const stripHtml = (s: unknown) =>
  String(s ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

async function commonsQuery(params: Record<string, string>): Promise<CommonsPage[]> {
  const url = new URL(COMMONS_API)
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '500',
    iiextmetadatafilter: 'LicenseShortName|Artist',
    ...params,
  }).toString()
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Commons HTTP ${res.status}`)
  const data = (await res.json()) as { query?: { pages?: CommonsPage[] } }
  return data.query?.pages ?? []
}

function commonsCandidate(p: CommonsPage): ImageCandidate | null {
  const ii = p.imageinfo?.[0]
  if (!p.pageid || !ii || !COMMONS_MIME.has(ii.mime ?? '')) return null
  if (!isCommonsFileUrl(ii.url) || !isCommonsFileUrl(ii.thumburl)) return null
  if ((ii.size ?? 0) > MAX_PHOTO_BYTES || (ii.width ?? 0) < 200) return null
  const thumb = new URL(ii.thumburl)
  thumb.search = '' // метки utm_* превью не нужны
  const author = stripHtml(ii.extmetadata?.Artist?.value).slice(0, 80)
  return {
    ref: `commons:${p.pageid}`,
    title: (p.title ?? '')
      .replace(/^File:/, '')
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_-]+/g, ' ')
      .slice(0, 80),
    source: 'Wikimedia Commons',
    license: stripHtml(ii.extmetadata?.LicenseShortName?.value).slice(0, 40) || 'см. Commons',
    author: author || undefined,
    thumb: thumb.toString(),
  }
}

async function searchCommons(query: string, max: number): Promise<ImageCandidate[]> {
  try {
    const pages = await commonsQuery({
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '12',
      gsrsearch: `${query} filetype:bitmap`,
    })
    return pages
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .flatMap((p) => commonsCandidate(p) ?? [])
      .slice(0, max)
  } catch (err) {
    console.warn('Commons search failed:', err)
    return []
  }
}

/* ------------------------------------------------------------------ */
/* API для инструментов                                                */
/* ------------------------------------------------------------------ */

/** До 6 фото из free-exercise-db (3 упражнения × 2 кадра) + до 4 из Commons */
export async function searchExerciseImages(query: string): Promise<ImageCandidate[]> {
  const [fed, commons] = await Promise.all([searchFed(query, 3), searchCommons(query, 4)])
  return [...fed, ...commons]
}

export interface ResolvedImage {
  url: string
  source: ImageCandidate['source']
  license: string
  author?: string
  /** Кусок имени файла */
  slug: string
}

/** ref → адрес оригинала. Адрес строится из ref на сервере; чужой/битый ref — null */
export async function resolveImageRef(ref: string): Promise<ResolvedImage | null> {
  const fed = FED_REF_RE.exec(ref)
  if (fed) {
    const [, id, idx] = fed
    const ex = (await fedCatalog()).find((e) => e.id === id)
    const index = Number(idx)
    if (!ex || index >= ex.images.length) return null
    return { url: fedImageUrl(id, index), source: 'free-exercise-db', license: 'Public domain', slug: `${id}-${index}` }
  }
  const commons = COMMONS_REF_RE.exec(ref)
  if (commons) {
    const pages = await commonsQuery({ pageids: commons[1] })
    const ii = pages[0]?.imageinfo?.[0]
    const cand = pages[0] ? commonsCandidate(pages[0]) : null
    if (!cand || !ii || !isCommonsFileUrl(ii.url)) return null
    return { url: ii.url, source: cand.source, license: cand.license, author: cand.author, slug: `commons-${commons[1]}` }
  }
  return null
}

/**
 * Скачать оригинал и привести к тому же виду, что и ручная загрузка
 * (/api/exercises/photos): JPEG, длинная сторона до 1600 px. Прозрачный фон
 * иллюстраций заливается белым — иначе в JPEG он станет чёрным.
 */
export async function downloadAsExerciseJpeg(url: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    redirect: 'error', // адрес собран нами; уводить запрос на другой хост нельзя
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
  if (Number(res.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES) throw new Error('файл слишком большой')

  const chunks: Uint8Array[] = []
  let total = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_PHOTO_BYTES) {
      await reader.cancel()
      throw new Error('файл слишком большой')
    }
    chunks.push(value)
  }

  return sharp(Buffer.concat(chunks))
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: PHOTO_MAX_SIDE, height: PHOTO_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer()
}
