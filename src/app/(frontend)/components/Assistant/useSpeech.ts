'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Голосовой ввод/вывод.
 *
 * Ввод — браузерный Web Speech API (Chrome → Google, Safari → Apple), русский,
 * без серверной части.
 *
 * Вывод — два уровня: нейросетевой голос через наш роут /api/assistant/tts
 * (ElevenLabs, ключ живёт на сервере) и откат на встроенный синтезатор
 * браузера, если роут не настроен (503) или упал. Пока играет облачный звук,
 * амплитуда пишется в CSS-переменную --yf-level — по ней лицо открывает рот.
 *
 * Полученный облачный звук кладётся в Cache Storage браузера: повтор реплики
 * из чата (в том числе после перезагрузки вкладки) играет уже готовый файл,
 * а не синтезирует заново. Ключ — хэш «голос|модель|манера|текст».
 */

/* ------------------------------------------------------------------ */
/* распознавание                                                       */
/* ------------------------------------------------------------------ */

interface SRResultAlt {
  transcript: string
}
interface SRResult {
  isFinal: boolean
  0: SRResultAlt
}
interface SRResultEvent {
  resultIndex: number
  results: ArrayLike<SRResult>
}
interface SRErrorEvent {
  error?: string
}
interface SRInstance {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: SRResultEvent) => void) | null
  onend: (() => void) | null
  onerror: ((e: SRErrorEvent) => void) | null
}
type SRCtor = new () => SRInstance

function getSpeechRecognition(): SRCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export interface SpeechInputOptions {
  lang: string
  /** Промежуточный текст (пока оператор говорит) — для живого превью в поле */
  onInterim: (text: string) => void
  /** Финальная фраза после паузы — отправляем как команду */
  onFinal: (text: string) => void
  /** Сеанс прослушивания закончился; hadSpeech=false — тишина (для авто-цикла) */
  onEnd?: (hadSpeech: boolean) => void
  onError?: (code: string) => void
}

/**
 * Сколько тишины считать концом фразы, мс. Браузер сам режет фразу на первой же
 * короткой паузе («задумался на секунду — и уже отправилось»), поэтому слушаем
 * непрерывно и точку ставим сами.
 */
const END_PAUSE_MS = 2200
/** Android Chrome в непрерывном режиме дублирует распознанное — там оставляем паузу браузера */
const isAndroid = () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)

export function useSpeechInput(options: SpeechInputOptions) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const recRef = useRef<SRInstance | null>(null)
  const finalRef = useRef('')
  const optionsRef = useRef(options)
  optionsRef.current = options

  useEffect(() => {
    setSupported(Boolean(getSpeechRecognition()))
  }, [])

  const stop = useCallback(() => {
    recRef.current?.stop()
  }, [])

  const abort = useCallback(() => {
    const rec = recRef.current
    recRef.current = null
    finalRef.current = ''
    rec?.abort()
    setListening(false)
  }, [])

  const start = useCallback(() => {
    const SR = getSpeechRecognition()
    if (!SR) return false
    recRef.current?.abort()
    const rec = new SR()
    rec.lang = optionsRef.current.lang
    rec.interimResults = true
    const continuous = !isAndroid()
    rec.continuous = continuous
    rec.maxAlternatives = 1
    finalRef.current = ''
    let errored = false
    let pauseTimer: ReturnType<typeof setTimeout> | null = null
    const clearPause = () => {
      if (pauseTimer) clearTimeout(pauseTimer)
      pauseTimer = null
    }

    rec.onresult = (e) => {
      let interim = ''
      if (continuous) {
        // В непрерывном сеансе results хранит всё сказанное — собираем заново, без дублей
        let final = ''
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i]
          const t = r[0]?.transcript ?? ''
          if (r.isFinal) final += `${t} `
          else interim += t
        }
        finalRef.current = final
        // Каждое новое слово отодвигает конец фразы; недоговорённое не теряем
        const pending = `${final} ${interim}`.trim()
        clearPause()
        pauseTimer = setTimeout(() => {
          if (recRef.current !== rec) return
          finalRef.current = pending
          rec.stop()
        }, END_PAUSE_MS)
      } else {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]
          const t = r[0]?.transcript ?? ''
          if (r.isFinal) finalRef.current += t
          else interim += t
        }
      }
      optionsRef.current.onInterim(`${finalRef.current} ${interim}`.trim())
    }
    // onend приходит и после ошибки, и после stop(): финал отправляем один раз отсюда
    rec.onend = () => {
      clearPause()
      // Сеанс уже заменён другим (abort + start) — его конец не наш
      if (recRef.current !== rec) return
      recRef.current = null
      setListening(false)
      const text = finalRef.current.trim()
      finalRef.current = ''
      if (text) optionsRef.current.onFinal(text)
      optionsRef.current.onEnd?.(Boolean(text) || errored)
    }
    rec.onerror = (e) => {
      const code = e?.error ?? 'error'
      if (code === 'no-speech' || code === 'aborted') return
      errored = true
      optionsRef.current.onError?.(code)
    }

    recRef.current = rec
    try {
      rec.start()
      setListening(true)
      return true
    } catch {
      recRef.current = null
      setListening(false)
      return false
    }
  }, [])

  const toggle = useCallback(() => {
    if (listening) stop()
    else start()
  }, [listening, start, stop])

  useEffect(() => () => recRef.current?.abort(), [])

  return { supported, listening, start, stop, abort, toggle }
}

/* ------------------------------------------------------------------ */
/* синтез                                                              */
/* ------------------------------------------------------------------ */

export interface SpeakOptions {
  onEnd?: () => void
  /** Голос/модель/манера именно этой реплики (повтор из чата); по умолчанию — текущие */
  prefs?: CloudVoicePrefs
}

/** Манера «по эмоции»: эмодзи в конце реплики → конкретная манера речи (id из TTS_STYLES на сервере) */
const AUTO_STYLE = 'auto'
const STYLE_BY_EMOJI: Array<[string, string]> = [
  ['🤩', 'excited'],
  ['😄', 'cheerful'],
  ['🤔', 'curious'],
  ['😔', 'gentle'],
]
function styleForText(rawText: string): string {
  for (const [emoji, style] of STYLE_BY_EMOJI) if (rawText.includes(emoji)) return style
  return 'none'
}

/** Символы, которые голос читает нелепо: «4×8×80» → «4 на 8 на 80» и т.п. */
function toSpokenText(text: string): string {
  return text
    .replace(/[«»"“”]/g, '')
    .replace(/\s*×\s*/g, ' на ')
    .replace(/\s*→\s*/g, ', стало ')
    .replace(/€/g, ' евро')
    .replace(/\s*\/\s*/g, ' ')
    .replace(/[*_#`]/g, '')
    // эмодзи — эмоция для чата и лица, вслух не читаем
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const LEVEL_VAR = '--yf-level'
/** Облачный звук получен, но не заиграл: откат на системный голос не должен быть тихим */
const FALLBACK_NOTICE = 'облачный звук не запустился — читаю системным голосом'
const CACHE_MAX = 24
/** Постоянный кэш озвученных реплик (Cache Storage): имя и потолок записей */
const PERSIST_CACHE = 'operator-tts-v1'
const PERSIST_MAX = 60

/** Адрес записи в постоянном кэше. Текст реплики в адрес не попадает — только его хэш */
async function persistUrl(cacheKey: string): Promise<string | null> {
  if (typeof caches === 'undefined' || !globalThis.crypto?.subtle) return null
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cacheKey))
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return `/__tts-cache/${hex}`
}

async function readPersisted(cacheKey: string): Promise<Blob | null> {
  try {
    const url = await persistUrl(cacheKey)
    if (!url) return null
    const hit = await (await caches.open(PERSIST_CACHE)).match(url)
    if (!hit) return null
    const blob = await hit.blob()
    return blob.size > 0 ? blob : null
  } catch {
    return null
  }
}

async function writePersisted(cacheKey: string, blob: Blob): Promise<void> {
  try {
    const url = await persistUrl(cacheKey)
    if (!url) return
    const cache = await caches.open(PERSIST_CACHE)
    await cache.put(
      url,
      new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } }),
    )
    // Старые записи вытесняем: keys() отдаёт их в порядке добавления
    const keys = await cache.keys()
    for (const key of keys.slice(0, Math.max(0, keys.length - PERSIST_MAX))) await cache.delete(key)
  } catch {
    /* кэш недоступен (приватный режим, нет места) — живём без него */
  }
}
/** Короткий беззвучный WAV: «разблокировать» <audio> на iOS по жесту пользователя */
function silentWavUrl(): string {
  const sampleRate = 8000
  const samples = 800
  const buf = new ArrayBuffer(44 + samples * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, samples * 2, true)
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
}

function setLevel(level: number) {
  if (typeof document === 'undefined') return
  document.documentElement.style.setProperty(LEVEL_VAR, level.toFixed(3))
}

export interface CloudVoicePrefs {
  voiceId?: string
  modelId?: string
  /** Манера речи (id из списка сервера) */
  styleId?: string
}

export interface SpeechOutputOptions {
  /** Облачный синтез ответил ошибкой (не 503) — показать оператору, не глотать молча */
  onCloudError?: (message: string) => void
}

export function useSpeechOutput(lang: string, options: SpeechOutputOptions = {}) {
  const [supported, setSupported] = useState(false)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const prefsRef = useRef<CloudVoicePrefs>({})
  const [speaking, setSpeaking] = useState(false)
  /** Играет облачный звук: рот — по амплитуде, а не по таймеру */
  const [live, setLive] = useState(false)

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number | null>(null)
  const seqRef = useRef(0)
  const cloudAvailableRef = useRef<boolean | null>(null)
  const cacheRef = useRef<Map<string, Blob>>(new Map())
  const objectUrlRef = useRef<string | null>(null)

  /** Сменить голос/модель/манеру облачного синтеза (селектор в панели); не названное — без изменений */
  const setCloudVoice = useCallback((prefs: CloudVoicePrefs) => {
    prefsRef.current = { ...prefsRef.current, ...prefs }
    cloudAvailableRef.current = null // прошлая ошибка не должна блокировать новый голос
  }, [])

  /** Текущие голос/модель/манера — чат запоминает их у реплики для повтора тем же голосом */
  const getCloudVoice = useCallback((): CloudVoicePrefs => ({ ...prefsRef.current }), [])

  useEffect(() => {
    const ok = typeof window !== 'undefined' && ('speechSynthesis' in window || 'Audio' in window)
    setSupported(ok)
    if (typeof window !== 'undefined' && 'speechSynthesis' in window)
      window.speechSynthesis.getVoices()
  }, [])

  const getAudio = useCallback(() => {
    if (!audioRef.current && typeof window !== 'undefined') {
      const a = new Audio()
      a.preload = 'auto'
      audioRef.current = a
    }
    return audioRef.current
  }, [])

  const stopMeter = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    setLevel(0)
    setLive(false)
  }, [])

  const startMeter = useCallback(() => {
    const analyser = analyserRef.current
    if (!analyser) return
    const buf = new Uint8Array(analyser.fftSize)
    let smooth = 0
    const tick = () => {
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (let i = 0; i < buf.length; i++) {
        const d = (buf[i] - 128) / 128
        sum += d * d
      }
      const rms = Math.sqrt(sum / buf.length)
      const level = Math.min(1, Math.max(0, (rms - 0.015) * 7))
      smooth = smooth * 0.55 + level * 0.45
      setLevel(smooth)
      rafRef.current = requestAnimationFrame(tick)
    }
    setLive(true)
    rafRef.current = requestAnimationFrame(tick)
  }, [])

  /**
   * Вызывать из обработчика клика (открытие панели): создаёт AudioContext и
   * «разблокирует» <audio>, иначе iOS не даст запустить звук после await fetch.
   */
  const unlock = useCallback(() => {
    const audio = getAudio()
    if (!audio) return
    try {
      if (!ctxRef.current) {
        const Ctx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (Ctx) {
          const ctx = new Ctx()
          const source = ctx.createMediaElementSource(audio)
          const analyser = ctx.createAnalyser()
          analyser.fftSize = 1024
          source.connect(analyser)
          analyser.connect(ctx.destination)
          ctxRef.current = ctx
          analyserRef.current = analyser
        }
      }
      void ctxRef.current?.resume()
      if (!audio.src) {
        audio.src = silentWavUrl()
        void audio.play().catch(() => {})
      }
    } catch {
      /* без анализатора рот будет двигаться по таймеру */
    }
  }, [getAudio])

  const cancel = useCallback(() => {
    seqRef.current += 1
    utteranceRef.current = null
    if (typeof window !== 'undefined' && 'speechSynthesis' in window)
      window.speechSynthesis.cancel()
    const audio = audioRef.current
    if (audio) {
      audio.onended = null
      audio.onerror = null
      audio.pause()
    }
    stopMeter()
    setSpeaking(false)
  }, [stopMeter])

  const speakBrowser = useCallback(
    (text: string, seq: number, onEnd?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setSpeaking(false)
        onEnd?.()
        return
      }
      const synth = window.speechSynthesis
      synth.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      const prefix = lang.slice(0, 2).toLowerCase()
      const voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith(prefix))
      const voice = voices.find((v) => /premium|enhanced|neural|natural/i.test(v.name)) ?? voices[0]
      if (voice) utterance.voice = voice
      utterance.rate = 1.05
      utterance.pitch = 1.1
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        if (seqRef.current === seq) setSpeaking(false)
        onEnd?.()
      }
      utterance.onend = finish
      utterance.onerror = finish
      utteranceRef.current = utterance
      setSpeaking(true)
      synth.speak(utterance)
    },
    [lang],
  )

  const fetchCloud = useCallback(
    async (text: string, prefs?: CloudVoicePrefs): Promise<Blob | null> => {
      const { voiceId, modelId, styleId } = prefs ?? prefsRef.current
      const cacheKey = `${voiceId ?? ''}|${modelId ?? ''}|${styleId ?? ''}|${text}`
      const remember = (blob: Blob) => {
        const cache = cacheRef.current
        cache.set(cacheKey, blob)
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string)
      }
      const cached = cacheRef.current.get(cacheKey)
      if (cached) return cached
      // Уже озвученное играем из постоянного кэша — даже когда облако недоступно
      const persisted = await readPersisted(cacheKey)
      if (persisted) {
        remember(persisted)
        return persisted
      }
      if (cloudAvailableRef.current === false) return null
      const res = await fetch('/api/assistant/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceId, modelId, styleId }),
      })
      if (res.status === 503) {
        cloudAvailableRef.current = false // не настроен — больше не дёргаем
        return null
      }
      if (!res.ok) {
        let message = `ошибка ${res.status}`
        try {
          const data = (await res.json()) as { error?: string }
          if (data.error) message = data.error
        } catch {
          /* не JSON */
        }
        optionsRef.current.onCloudError?.(message)
        return null
      }
      const blob = await res.blob()
      if (blob.size === 0) return null
      cloudAvailableRef.current = true
      remember(blob)
      void writePersisted(cacheKey, blob)
      return blob
    },
    [],
  )

  const speak = useCallback(
    (rawText: string, opts: SpeakOptions = {}) => {
      const text = toSpokenText(rawText)
      if (!text) {
        opts.onEnd?.()
        return
      }
      cancel()
      const seq = seqRef.current
      setSpeaking(true)

      void (async () => {
        let blob: Blob | null = null
        try {
          // Манера «по эмоции» превращается в конкретную здесь: эмодзи есть только в исходном тексте
          const base = opts.prefs ?? prefsRef.current
          const prefs =
            base.styleId === AUTO_STYLE ? { ...base, styleId: styleForText(rawText) } : opts.prefs
          blob = await fetchCloud(text, prefs)
        } catch {
          blob = null
        }
        if (seqRef.current !== seq) return // отменили, пока ждали
        const audio = getAudio()
        if (!blob || !audio) {
          speakBrowser(text, seq, opts.onEnd)
          return
        }
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
        const url = URL.createObjectURL(blob)
        objectUrlRef.current = url
        let finished = false
        const finish = () => {
          if (finished) return
          finished = true
          stopMeter()
          if (seqRef.current === seq) setSpeaking(false)
          opts.onEnd?.()
        }
        audio.onended = finish
        audio.onerror = () => {
          // Облачный звук не завёлся (например, iOS без разблокировки) — читаем браузером
          if (seqRef.current !== seq) return
          stopMeter()
          optionsRef.current.onCloudError?.(FALLBACK_NOTICE)
          speakBrowser(text, seq, opts.onEnd)
        }
        audio.src = url
        try {
          await audio.play()
          void ctxRef.current?.resume()
          startMeter()
        } catch {
          if (seqRef.current !== seq) return
          stopMeter()
          optionsRef.current.onCloudError?.(FALLBACK_NOTICE)
          speakBrowser(text, seq, opts.onEnd)
        }
      })()
    },
    [cancel, fetchCloud, getAudio, speakBrowser, startMeter, stopMeter],
  )

  useEffect(() => () => cancel(), [cancel])

  return { supported, speaking, live, speak, cancel, unlock, setCloudVoice, getCloudVoice }
}
