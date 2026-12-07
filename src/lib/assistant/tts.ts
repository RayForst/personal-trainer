/**
 * Нейросетевой голос ассистента — ElevenLabs. Ключ живёт на сервере, браузер
 * ходит в наш роут /api/assistant/tts. Если ключа нет — роут отвечает 503,
 * клиент откатывается на встроенный синтезатор браузера.
 */

const API_BASE = 'https://api.elevenlabs.io/v1'

/**
 * Модели, которые можно выбрать из UI (первая — по умолчанию). По умолчанию —
 * v4 Turbo: интонация живая, а задержка как у Flash (≈0.2 с до первого байта,
 * замер 2026-12-05). Flash — самый дешёвый, но читает ровно, «по-роботски».
 */
export const TTS_MODELS: ReadonlyArray<{ id: string; label: string; hint: string; tags: boolean }> = [
  { id: 'eleven_v4_turbo', label: 'v4 Turbo', hint: 'живой и быстрый', tags: true },
  { id: 'eleven_v4', label: 'v4', hint: 'флагман, медленнее', tags: true },
  { id: 'eleven_v3', label: 'v3', hint: 'выразительный, медленнее', tags: true },
  { id: 'eleven_multilingual_v2', label: 'Multilingual v2', hint: 'ровный, стабильный', tags: false },
  { id: 'eleven_flash_v2_5', label: 'Flash v2.5', hint: 'дешёвый, плоский', tags: false },
]
const MODEL_IDS = new Set(TTS_MODELS.map((m) => m.id))

/**
 * Манера речи. У v3/v4 нет отдельного поля «стиль»: манера задаётся аудио-тегом
 * в квадратных скобках в начале текста (модель его не произносит). Модели v2
 * тег ЗАЧИТЫВАЮТ вслух (проверено 2026-12-05: +2 с звука), поэтому им тег не
 * шлём — см. tags в TTS_MODELS. Первая манера — по умолчанию.
 */
export const TTS_STYLES: ReadonlyArray<{ id: string; label: string; tag: string }> = [
  // auto — клиент сам подставляет манеру по эмодзи реплики (см. useSpeech.ts); до сервера доходит уже конкретная
  { id: 'auto', label: 'по эмоции реплики', tag: '' },
  { id: 'none', label: 'без манеры', tag: '' },
  { id: 'excited', label: 'в восторге', tag: '[excited]' },
  { id: 'curious', label: 'с любопытством', tag: '[curious]' },
  { id: 'gentle', label: 'мягко, с сочувствием', tag: '[gentle, sympathetic]' },
  { id: 'cheerful', label: 'бодрая', tag: '[cheerful, upbeat]' },
  { id: 'calm', label: 'спокойная', tag: '[calm, soft voice]' },
  { id: 'playful', label: 'игривая', tag: '[playfully, mischievously]' },
  { id: 'business', label: 'деловая', tag: '[confident, matter-of-fact]' },
  { id: 'sarcastic', label: 'с сарказмом', tag: '[sarcastic]' },
  { id: 'whisper', label: 'шёпотом', tag: '[whispers]' },
]
const STYLE_BY_ID = new Map(TTS_STYLES.map((s) => [s.id, s]))

export const TTS_STYLE_ID =
  process.env.ELEVENLABS_STYLE && STYLE_BY_ID.has(process.env.ELEVENLABS_STYLE)
    ? process.env.ELEVENLABS_STYLE
    : TTS_STYLES[0].id

export function isKnownStyleId(v: unknown): v is string {
  return typeof v === 'string' && STYLE_BY_ID.has(v)
}

export const TTS_MODEL_ID =
  process.env.ELEVENLABS_MODEL_ID && MODEL_IDS.has(process.env.ELEVENLABS_MODEL_ID)
    ? process.env.ELEVENLABS_MODEL_ID
    : TTS_MODELS[0].id
/**
 * Голос по умолчанию — русский из библиотеки (Victoria, женский: ассистент
 * говорит о себе в женском роде, см. prompt.ts). Стандартные голоса
 * ElevenLabs английские: по-русски говорят с акцентом и звучат синтетически.
 * Переопределяется через ELEVENLABS_VOICE_ID или селектором в панели.
 */
export const TTS_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || 'FZGeNF7bE3syeQOynDKC'
/** mp3 44.1kHz 128kbps — играет везде, в т.ч. iOS */
const OUTPUT_FORMAT = 'mp3_44100_128'

const VOICE_ID_RE = /^[A-Za-z0-9]{8,64}$/

export function isValidVoiceId(v: unknown): v is string {
  return typeof v === 'string' && VOICE_ID_RE.test(v)
}
export function isKnownModelId(v: unknown): v is string {
  return typeof v === 'string' && MODEL_IDS.has(v)
}

/** flash_v2_5 / multilingual_v2 / turbo_v2 — классические voice_settings */
function isV2Family(modelId: string): boolean {
  return /_v2(_5)?$/.test(modelId)
}

export function isTtsConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY)
}

export class TtsUpstreamError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
    this.name = 'TtsUpstreamError'
  }
}

export interface SynthesizeOptions {
  voiceId?: string
  modelId?: string
  /** Манера речи из TTS_STYLES; действует только на моделях с аудио-тегами */
  styleId?: string
}

/**
 * Синтез речи. Возвращает upstream-ответ со стримом mp3 — роут отдаёт его
 * браузеру как есть, без буферизации на сервере.
 */
export async function synthesizeSpeech(text: string, opts: SynthesizeOptions = {}): Promise<Response> {
  const apiKey = process.env.ELEVENLABS_API_KEY
  if (!apiKey) throw new TtsUpstreamError(503, 'ELEVENLABS_API_KEY не задан')
  const voiceId = opts.voiceId && isValidVoiceId(opts.voiceId) ? opts.voiceId : TTS_VOICE_ID
  const modelId = opts.modelId && isKnownModelId(opts.modelId) ? opts.modelId : TTS_MODEL_ID
  const styleId = opts.styleId && isKnownStyleId(opts.styleId) ? opts.styleId : TTS_STYLE_ID
  const tag = TTS_MODELS.find((m) => m.id === modelId)?.tags ? (STYLE_BY_ID.get(styleId)?.tag ?? '') : ''

  const url = `${API_BASE}/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=${OUTPUT_FORMAT}`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: tag ? `${tag} ${text}` : text,
      model_id: modelId,
      // Игнорируется моделями без поддержки (multilingual_v2), для flash — фиксирует русский
      language_code: 'ru',
      // У v3/v4 другой набор настроек (stability только 0 / 0.5 / 1) — там оставляем дефолты
      ...(isV2Family(modelId)
        ? {
            voice_settings: {
              stability: 0.45,
              similarity_boost: 0.8,
              style: 0.35,
              use_speaker_boost: true,
            },
          }
        : {}),
    }),
    signal: AbortSignal.timeout(30_000),
  })

  if (!res.ok || !res.body) {
    let detail = ''
    try {
      detail = (await res.text()).slice(0, 300)
    } catch {
      /* ignore */
    }
    throw new TtsUpstreamError(res.status, detail || res.statusText)
  }
  return res
}

/**
 * Русские голоса из публичной библиотеки ElevenLabs. Работают по ID напрямую,
 * без добавления в My Voices и без права voices_read (все id проверены синтезом
 * 2026-12-05). Первый запрос к «холодному» голосу идёт 7–9 с, дальше — как обычно.
 */
export const RUSSIAN_LIBRARY_VOICES: TtsVoice[] = [
  { id: 'FZGeNF7bE3syeQOynDKC', name: 'Victoria', category: 'library', labels: { gender: 'female', language: 'русский' } },
  { id: 'ogi2DyUAKJb7CEdqqvlU', name: 'Stanislav', category: 'library', labels: { gender: 'male', language: 'русский' } },
  { id: 'XuEV9VY3VUASYgJVNBh0', name: 'Sergey', category: 'library', labels: { gender: 'male', language: 'русский' } },
  { id: 'oKxkBkm5a8Bmrd1Whf2c', name: 'Prince Nur', category: 'library', labels: { gender: 'male', language: 'русский' } },
  { id: 'LHi3adMlU7AICv8Yxpmm', name: 'Artspace', category: 'library', labels: { gender: 'male', language: 'русский' } },
  { id: 'zvm1P65eFt40xSwMli2k', name: 'Guy', category: 'library', labels: { gender: 'male', language: 'русский' } },
  { id: 'v65YwoQKtY6NCX4jFhAq', name: 'Igor', category: 'library', labels: { gender: 'male', language: 'русский' } },
]

/**
 * Стандартные голоса ElevenLabs (доступны всем аккаунтам). Используются, когда
 * у ключа нет права voices_read и список аккаунта не прочитать. Английские по
 * происхождению: русский — с акцентом, поэтому в списке идут после русских.
 */
export const FALLBACK_PREMADE_VOICES: TtsVoice[] = [
  { id: "9BWtsMINqrJLrRacOk9x", name: "Aria", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "CwhRBWXzGAHq8TQ4Fs17", name: "Roger", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "FGY2WhTYpPnrIDTdsKH5", name: "Laura", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "IKne3meq5aSn9XLyUdCD", name: "Charlie", category: "premade", labels: { gender: "male", accent: "australian" } },
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", category: "premade", labels: { gender: "male", accent: "british" } },
  { id: "N2lVS1w4EtoT3dr4eOWO", name: "Callum", category: "premade", labels: { gender: "male", accent: "transatlantic" } },
  { id: "SAz9YHcvj6GT2YYXdXww", name: "River", category: "premade", labels: { gender: "neutral", accent: "american" } },
  { id: "TX3LPaxmHKxFdv7VOQHJ", name: "Liam", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "XB0fDUnXU5powFXDhCwa", name: "Charlotte", category: "premade", labels: { gender: "female", accent: "swedish" } },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", category: "premade", labels: { gender: "female", accent: "british" } },
  { id: "XrExE9yKIg1WjnnlVkGX", name: "Matilda", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "bIHbv24MWmeRgasZH58o", name: "Will", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "cgSgspJ2msm6clMCkdW9", name: "Jessica", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "cjVigY5qzO86Huf0OWal", name: "Eric", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "iP95p4xoKVk53GoZ742B", name: "Chris", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "nPczCjzI2devNBz1zQrb", name: "Brian", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "onwK4e9ZLuTAKqWW03F9", name: "Daniel", category: "premade", labels: { gender: "male", accent: "british" } },
  { id: "pFZP5JQG7iQjIQuC4Bku", name: "Lily", category: "premade", labels: { gender: "female", accent: "british" } },
  { id: "pqHfZKP75CvOlQylNhV4", name: "Bill", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "pNInz6obpgDQGcFmaJgB", name: "Adam", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "ErXwobaYiN019PkySvjV", name: "Antoni", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "TxGEqnHWrfWFTfGW9XjX", name: "Josh", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "VR6AewLTigWG4xSOukaG", name: "Arnold", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "yoZ06aMxZJJ28mfd3POQ", name: "Sam", category: "premade", labels: { gender: "male", accent: "american" } },
  { id: "AZnzlk1XvdvUeBnXmlld", name: "Domi", category: "premade", labels: { gender: "female", accent: "american" } },
  { id: "MF3mGyEYCl7XYWbV9V6O", name: "Elli", category: "premade", labels: { gender: "female", accent: "american" } },
]

export interface TtsVoice {
  id: string
  name: string
  /** premade | cloned | generated | professional … */
  category: string
  labels?: Record<string, string>
}

export interface VoiceList {
  voices: TtsVoice[]
  /** account — реальный список аккаунта; fallback — у ключа нет voices_read, показаны стандартные */
  source: 'account' | 'fallback'
}

/** Список голосов аккаунта — чтобы выбрать ELEVENLABS_VOICE_ID */
export async function listVoices(): Promise<VoiceList> {
  const apiKey = process.env.ELEVENLABS_API_KEY
  if (!apiKey) throw new TtsUpstreamError(503, 'ELEVENLABS_API_KEY не задан')
  const res = await fetch(`${API_BASE}/voices`, {
    headers: { 'xi-api-key': apiKey },
    signal: AbortSignal.timeout(15_000),
  })
  if (res.status === 401) {
    // Ключ с ограниченными правами (без voices_read): работаем со стандартными голосами
    return { voices: [...RUSSIAN_LIBRARY_VOICES, ...FALLBACK_PREMADE_VOICES], source: 'fallback' }
  }
  if (!res.ok) throw new TtsUpstreamError(res.status, res.statusText)
  const data = (await res.json()) as {
    voices?: Array<{ voice_id: string; name: string; category?: string; labels?: Record<string, string> }>
  }
  const voices = (data.voices ?? []).map((v) => ({
    id: v.voice_id,
    name: v.name,
    category: v.category ?? 'premade',
    labels: v.labels,
  }))
  // Свои/добавленные голоса — первыми, потом русские из библиотеки, стандартные — после, по имени
  const own = new Set(voices.map((v) => v.id))
  const byName = (a: TtsVoice, b: TtsVoice) => a.name.localeCompare(b.name)
  return {
    voices: [
      ...voices.filter((v) => v.category !== 'premade').sort(byName),
      ...RUSSIAN_LIBRARY_VOICES.filter((v) => !own.has(v.id)),
      ...voices.filter((v) => v.category === 'premade').sort(byName),
    ],
    source: 'account',
  }
}
