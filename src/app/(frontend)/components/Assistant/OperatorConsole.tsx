'use client'

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import { Mic, Play, RotateCcw, Send, Settings, Square, Volume2, VolumeX, X } from 'lucide-react'
import { emitTerminalDataChanged } from '@/lib/terminal-events'
import { useSpeechInput, useSpeechOutput, type CloudVoicePrefs } from './useSpeech'
import { Splitter, splitPaneStyle, useSplit } from '../Splitter'
import YesFace, { feelingFromText, type FaceFeeling, type FaceMood } from './YesFace'

/**
 * Ассистент терминала: лицо на экране + голосовой цикл.
 *
 * Три режима одного компонента:
 *  - `screen` — первый экран после входа (/): лицо крупно под общей шапкой.
 *    Голос стартует по первому жесту (клик по лицу / отправка), потому что
 *    браузеры не дают играть звук без взаимодействия пользователя.
 *  - `dock` — встроен в страницу двумя панелями: чат и лицо («Тело», нижний
 *    ряд). Корень — display: contents, панели становятся элементами ряда
 *    родителя. Будится так же, как `screen`.
 *  - `panel` — выдвижная панель на остальных страницах (кнопка слева внизу, ⌘K).
 *    Пока на странице есть `screen` или `dock`, панель скрыта: ассистент один.
 *
 * Голосовой режим (по умолчанию включён): лицо здоровается вслух → слушает →
 * фраза уходит в /api/assistant → ответ озвучивается → снова слушает. После
 * двух тихих прослушиваний подряд ждёт нажатия микрофона.
 *
 * История сессии (формат Messages API) хранится на клиенте и целиком уходит
 * на сервер с каждым ходом: сервер без состояния. Длинная сессия сбрасывается,
 * а не обрезается — обрезка ломает подписи thinking-блоков.
 */

export type ConsoleMode = 'panel' | 'screen' | 'dock'

type EntryInput =
  | {
      kind: 'user' | 'assistant' | 'system' | 'error'
      text: string
      /** Каким голосом реплика была озвучена — повтор из чата играет тот же звук */
      voice?: CloudVoicePrefs
    }
  | {
      kind: 'action'
      label: string
      details?: string[]
      update?: boolean
      /** Что удалить, если босс передумал (только новые записи с понятным адресом) */
      undo?: { collection: string; id: string }
      undone?: boolean
    }
  | { kind: 'gallery'; title: string; items: GalleryItemDto[] }
/** at — когда запись появилась в чате (мс); у записей старых сессий его нет */
type Entry = EntryInput & { id: number; at?: number }

interface AssistantActionDto {
  kind: 'create' | 'update'
  collection: string
  id: string
  label: string
  details?: string[]
}

/** Вариант картинки упражнения: оператор выбирает по номеру (голосом или нажатием) */
interface GalleryItemDto {
  n: number
  thumb: string
  title: string
  source: string
  license: string
}

interface AssistantGalleryDto {
  title: string
  items: GalleryItemDto[]
}

interface TtsVoiceDto {
  id: string
  name: string
  category: string
  labels?: Record<string, string>
}

interface TtsInfo {
  configured: boolean
  model: string
  voiceId: string
  style?: string
  models: Array<{ id: string; label: string; hint: string; tags?: boolean }>
  styles?: Array<{ id: string; label: string }>
  voices?: TtsVoiceDto[]
  voicesSource?: 'account' | 'fallback'
  error?: string
}

interface AssistantResponse {
  text?: string
  actions?: AssistantActionDto[]
  galleries?: AssistantGalleryDto[]
  history?: unknown[]
  reset?: boolean
  error?: string
}

const SESSION_KEY = 'operator-console:session:v1'
const VOICE_KEY = 'operator-console:voice'
const TTS_VOICE_ID_KEY = 'operator-console:tts-voice'
const TTS_MODEL_ID_KEY = 'operator-console:tts-model'
const TTS_STYLE_ID_KEY = 'operator-console:tts-style'
const CUSTOM_VOICE = '__custom'
const VOICE_ID_RE = /^[A-Za-z0-9]{8,64}$/
/** Фраза для прослушивания голоса */
const VOICE_SAMPLE =
  'Привет, босс. Проверка связи. Записала: жим лёжа, четыре по восемь на восемьдесят. Что дальше?'
/** Сообщений API-истории до принудительной новой сессии */
const MAX_HISTORY = 90
const MAX_LOG = 200
const SPEECH_LANG = 'ru-RU'
/** Тихих прослушиваний подряд, после которых ждём нажатия микрофона */
const MAX_SILENT_ROUNDS = 2
/** Сколько держать «довольное» лицо после удачной записи, мс */
const CHEER_MS = 4000
/** Сколько держать эмоцию реплики (эмодзи) на лице, мс */
const FEELING_MS = 9000

const GREETINGS = [
  'О, босс. Живой. Я почти не волновалась. Что записываем? 😊',
  'Явился. Ладно, я всё равно ничем важным не была занята. Диктуй. 😊',
  'Босс на связи, день спасён. Ну, почти. Что там у тебя? 😄',
  'Я здесь, босс. Как всегда. Говори. 🤔',
]

/** Данные для приветствия спрашиваем раз в день на вкладку — дальше обычные реплики */
const GREETED_KEY = 'operator-console:greeted-day'
/** Сколько тишины до скучающего лица, мс */
const BORED_AFTER_MS = 3 * 60_000
/** Записи, которые можно отменить из чата: у них есть DELETE /api/<collection>/<id> */
const UNDOABLE = new Set([
  'workouts',
  'goal-activity-records',
  'courses',
  'goals',
  'substances',
  'exercises',
  'body-measurements',
])
/** Быстрые кнопки над вводом: send — отправить сразу, иначе подставить начало фразы */
const QUICK: Array<{ label: string; text: string; send?: boolean }> = [
  { label: 'тренировка', text: 'тренировка: ' },
  { label: 'вес', text: 'вес ' },
  { label: 'что не выпил?', text: 'что я сегодня ещё не выпил?', send: true },
  { label: 'как неделя?', text: 'как у меня прошла неделя по тренировкам?', send: true },
]
const MOOD_EMOJI = ['🤩', '😄', '🤔', '😔', '😊']
/** Реплика → эмодзи-эмоция (аватарка сообщения) и текст без неё */
function splitMood(text: string): { mood: string; body: string } {
  const mood = MOOD_EMOJI.find((e) => text.includes(e)) ?? '😊'
  let body = text
  for (const e of MOOD_EMOJI) body = body.split(e).join('')
  return { mood, body: body.replace(/\s{2,}/g, ' ').trim() }
}

const HINTS = [
  'жим лёжа 4 по 8 на 80, тяга верхнего блока 3 по 10 на 60',
  'вес 84.2, талия 86',
  'сегодня 3 сигареты',
  'вчера пропустил, болел',
  'выпил витамин Д и магний',
]

function localNow() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  let tz: string | undefined
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    tz = undefined
  }
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    weekday: d.toLocaleDateString('ru-RU', { weekday: 'long' }),
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    tz,
  }
}

let entrySeq = 1
const makeEntry = (e: EntryInput): Entry => ({ ...e, id: entrySeq++, at: Date.now() })

/** Время реплики для чата: «14:32», а если она не сегодняшняя — «05.12 14:32» */
function formatEntryTime(at?: number): string | null {
  if (!at) return null
  const d = new Date(at)
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === new Date().toDateString()) return time
  return `${d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} ${time}`
}

const GENDER_RU: Record<string, string> = { male: 'муж', female: 'жен', neutral: 'нейтр' }
function voiceLabel(v: TtsVoiceDto): string {
  const parts = [v.name]
  const g = v.labels?.gender
  if (g) parts.push(GENDER_RU[g] ?? g)
  const accent = v.labels?.accent || v.labels?.language
  if (accent) parts.push(accent)
  return (v.category !== 'premade' ? '★ ' : '') + parts.join(' · ')
}

const isDesktop = () => typeof window !== 'undefined' && window.innerWidth >= 1024

/* Встроенные (dock) ассистенты на странице: пока есть хоть один, выдвижная панель скрыта */
let dockCount = 0
const dockListeners = new Set<() => void>()
const subscribeDock = (listener: () => void) => {
  dockListeners.add(listener)
  return () => {
    dockListeners.delete(listener)
  }
}
const changeDockCount = (delta: number) => {
  dockCount += delta
  dockListeners.forEach((l) => l())
}

const DOCK_SPLIT = { storageKey: 'terminal:dock-split', defaultValue: 0.667, min: 0.35, max: 0.85 }

export default function OperatorConsole({ mode = 'panel' }: { mode?: ConsoleMode }) {
  const isScreen = mode === 'screen'
  const isDock = mode === 'dock'
  /** Встроен в страницу (screen/dock): всегда на виду, будится первым жестом */
  const isEmbedded = isScreen || isDock
  /** dock: доля ширины чата; остальное — панели-монитору с лицом */
  const dockSplit = useSplit(DOCK_SPLIT)
  const pathname = usePathname()
  const docked = useSyncExternalStore(
    subscribeDock,
    () => dockCount > 0,
    () => false,
  )
  /** Панель уступает место встроенному ассистенту (экран-встреча или dock) */
  const suppressed = !isEmbedded && (pathname === '/' || docked)
  /** panel: панель открыта; screen/dock: ассистент «разбужен» первым жестом */
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState<Entry[]>([])
  const [history, setHistory] = useState<unknown[]>([])
  const [input, setInput] = useState('')
  const [interim, setInterim] = useState(false)
  const [busy, setBusy] = useState(false)
  const [voiceOn, setVoiceOn] = useState(true)
  /** Голосовой цикл остановлен тишиной — ждём нажатия микрофона */
  const [waiting, setWaiting] = useState(false)
  const [cheer, setCheer] = useState(false)
  const [errorFace, setErrorFace] = useState(false)
  /** Эмоция последней реплики: эмодзи в чате → выражение лица */
  const [feeling, setFeeling] = useState<Exclude<FaceFeeling, 'joy'> | null>(null)
  /** Тик раз в полминуты — чтобы лицо заметило, что давно тишина или наступила ночь */
  const [, setRestTick] = useState(0)
  const lastActiveRef = useRef(Date.now())
  /** Что случилось мимо модели (отмена записи) — уйдёт ей вместе со следующей репликой */
  const pendingNotesRef = useRef<string[]>([])
  /** Хвост разговора текстом — на случай, когда историю приходится начать заново */
  const recapRef = useRef('')
  const [hydrated, setHydrated] = useState(false)
  // Облачный голос: что доступно и что выбрано
  const [ttsInfo, setTtsInfo] = useState<TtsInfo | null>(null)
  const [ttsVoiceId, setTtsVoiceId] = useState('')
  const [ttsModelId, setTtsModelId] = useState('')
  const [ttsStyleId, setTtsStyleId] = useState('')
  const [customVoice, setCustomVoice] = useState('')
  /** Реплика, которая сейчас звучит (кнопка «стоп» у неё в чате); верна, пока speaking */
  const [playingId, setPlayingId] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsOpenRef = useRef(false)
  settingsOpenRef.current = settingsOpen

  const historyRef = useRef<unknown[]>([])
  const busyRef = useRef(false)
  const voiceOnRef = useRef(true)
  const openRef = useRef(false)
  const skipGreetingRef = useRef(false)
  const silentRoundsRef = useRef(0)
  const manualStopRef = useRef(false)
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cheerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const feelingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sendRef = useRef<(text: string) => Promise<void>>(async () => {})
  const inputRef = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)

  const push = useCallback((e: EntryInput) => {
    const entry = makeEntry(e)
    setLog((prev) => {
      const next = [...prev, entry]
      return next.length > MAX_LOG ? next.slice(next.length - MAX_LOG) : next
    })
    return entry.id
  }, [])

  const tts = useSpeechOutput(SPEECH_LANG, {
    onCloudError: (message) => push({ kind: 'error', text: `голос: ${message}` }),
  })
  const {
    speak: ttsSpeak,
    cancel: ttsCancel,
    unlock: ttsUnlock,
    setCloudVoice: ttsSetCloudVoice,
    getCloudVoice: ttsGetCloudVoice,
    supported: ttsSupported,
    speaking,
    live: ttsLive,
  } = tts

  const setHistoryPersist = useCallback((h: unknown[]) => {
    historyRef.current = h
    setHistory(h)
  }, [])

  const flashCheer = useCallback(() => {
    setCheer(true)
    if (cheerTimerRef.current) clearTimeout(cheerTimerRef.current)
    cheerTimerRef.current = setTimeout(() => setCheer(false), CHEER_MS)
  }, [])

  /** Лицо повторяет эмодзи, которым закончилась реплика в чате */
  const showFeeling = useCallback(
    (text: string) => {
      const f = feelingFromText(text)
      if (feelingTimerRef.current) clearTimeout(feelingTimerRef.current)
      if (f === 'joy') {
        setFeeling(null)
        flashCheer()
        return
      }
      if (f === 'wow') {
        // У восторга свои глаза-звёзды — обычная радость не должна их перекрыть
        if (cheerTimerRef.current) clearTimeout(cheerTimerRef.current)
        setCheer(false)
      }
      setFeeling(f)
      if (f) feelingTimerRef.current = setTimeout(() => setFeeling(null), FEELING_MS)
    },
    [flashCheer],
  )

  const flashError = useCallback(() => {
    setErrorFace(true)
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
    errorTimerRef.current = setTimeout(() => setErrorFace(false), 2500)
  }, [])

  /* ------------------------------ голос ------------------------------ */

  const speech = useSpeechInput({
    lang: SPEECH_LANG,
    onInterim: (t) => {
      setInput(t)
      setInterim(true)
    },
    onFinal: (t) => {
      silentRoundsRef.current = 0
      setInterim(false)
      void sendRef.current(t)
    },
    onEnd: (hadSpeech) => {
      if (hadSpeech) return // ответ придёт из send() и сам продолжит цикл
      if (manualStopRef.current) {
        manualStopRef.current = false
        return
      }
      silentRoundsRef.current += 1
      if (!voiceOnRef.current || !openRef.current || busyRef.current) return
      if (silentRoundsRef.current < MAX_SILENT_ROUNDS) {
        restartTimerRef.current = setTimeout(() => startListeningRef.current(), 250)
      } else {
        setWaiting(true)
      }
    },
    onError: (code) => {
      setInterim(false)
      const msg =
        code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Нет доступа к микрофону'
          : code === 'network'
            ? 'Распознавание недоступно без сети'
            : `Ошибка распознавания: ${code}`
      push({ kind: 'error', text: msg })
      flashError()
      setWaiting(true)
    },
  })
  const { start: srStart, stop: srStop, abort: srAbort, supported: srSupported, listening } = speech

  const startListening = useCallback(() => {
    if (!openRef.current || !srSupported) return
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
    ttsCancel()
    setInput('')
    setInterim(false)
    setWaiting(false)
    srStart()
  }, [srStart, srSupported, ttsCancel])
  const startListeningRef = useRef(startListening)
  startListeningRef.current = startListening

  /** Озвучить ответ (если голос включён) и снова слушать */
  const continueVoice = useCallback(
    (textToSpeak?: string, entryId?: number) => {
      if (!voiceOnRef.current || !openRef.current) return
      const listenNext = () => {
        if (voiceOnRef.current && openRef.current && !busyRef.current) startListeningRef.current()
      }
      if (textToSpeak && ttsSupported) {
        setPlayingId(entryId ?? null)
        ttsSpeak(textToSpeak, { onEnd: listenNext })
      } else listenNext()
    },
    [ttsSpeak, ttsSupported],
  )

  /* ------------------------------ сессия ------------------------------ */

  /** Подтянуть лог и историю сессии из sessionStorage (общие для всех режимов) */
  const loadSession = useCallback(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY)
      if (!raw) return
      const saved = JSON.parse(raw) as { log?: Entry[]; history?: unknown[] }
      if (Array.isArray(saved.log)) {
        setLog(saved.log)
        entrySeq = Math.max(entrySeq, ...saved.log.map((e) => e.id + 1))
      }
      if (Array.isArray(saved.history)) {
        historyRef.current = saved.history
        setHistory(saved.history)
      }
    } catch {
      /* приватный режим и т.п. — работаем без памяти */
    }
  }, [])

  useEffect(() => {
    loadSession()
    try {
      const voice = localStorage.getItem(VOICE_KEY) !== '0'
      voiceOnRef.current = voice
      setVoiceOn(voice)
      // Выбранный голос применяем сразу: приветствие звучит раньше, чем придёт список голосов
      const savedVoice = localStorage.getItem(TTS_VOICE_ID_KEY) || ''
      const savedModel = localStorage.getItem(TTS_MODEL_ID_KEY) || ''
      const savedStyle = localStorage.getItem(TTS_STYLE_ID_KEY) || ''
      if (VOICE_ID_RE.test(savedVoice) || savedModel || savedStyle) {
        ttsSetCloudVoice({
          voiceId: VOICE_ID_RE.test(savedVoice) ? savedVoice : undefined,
          modelId: savedModel || undefined,
          styleId: savedStyle || undefined,
        })
      }
    } catch {
      /* приватный режим и т.п. — работаем без памяти */
    }
    setHydrated(true)
  }, [loadSession, ttsSetCloudVoice])

  // dock: сообщаем панели из layout, что ассистент уже на странице
  useEffect(() => {
    if (!isDock) return
    changeDockCount(1)
    return () => changeDockCount(-1)
  }, [isDock])

  // Панель: скрылась — закрываем; вернулась — подхватываем разговор,
  // который шёл во встроенном ассистенте (он писал в тот же sessionStorage)
  const wasSuppressedRef = useRef(suppressed)
  useEffect(() => {
    if (suppressed) setOpen(false)
    else if (wasSuppressedRef.current) loadSession()
    wasSuppressedRef.current = suppressed
  }, [suppressed, loadSession])

  useEffect(() => {
    if (!hydrated) return
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ log, history }))
    } catch {
      /* ignore */
    }
  }, [log, history, hydrated])

  useEffect(() => {
    const el = logRef.current
    // Пустой лог — это подсказки: их читают сверху, вниз не прокручиваем
    if (el && (log.length > 0 || busy)) el.scrollTop = el.scrollHeight
  }, [log, busy, open])

  // ⌘K / Ctrl+K — панель: открыть/закрыть (Esc — закрыть); dock: фокус в строку ввода
  useEffect(() => {
    if (isScreen || suppressed) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (isDock) {
          inputRef.current?.focus()
          return
        }
        ttsUnlock() // как и клик по кнопке: иначе звук может не запуститься и ответит системный голос
        setOpen((o) => !o)
      } else if (e.key === 'Escape' && !isDock && !settingsOpenRef.current) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isScreen, isDock, suppressed, ttsUnlock])

  useEffect(() => {
    if (!settingsOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settingsOpen])

  // Открытие/пробуждение: приветствие голосом и старт цикла. Закрытие: всё глушим.
  useEffect(() => {
    openRef.current = open
    if (!open) {
      if (!isEmbedded) setSettingsOpen(false)
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
      srAbort()
      ttsCancel()
      setWaiting(false)
      return
    }
    silentRoundsRef.current = 0
    setWaiting(false)
    // dock живёт среди других панелей страницы — фокус у них не отбираем
    if (isDesktop() && !isDock) inputRef.current?.focus()
    if (skipGreetingRef.current) {
      // Разбудили отправкой команды — ответ сам продолжит голосовой цикл
      skipGreetingRef.current = false
      return
    }
    if (hydrated) {
      const greet = (line: string) => {
        if (!openRef.current || busyRef.current) return
        const greeting = makeEntry({ kind: 'assistant', text: line, voice: ttsGetCloudVoice() })
        showFeeling(line)
        setLog((prev) => (prev.length === 0 ? [greeting] : prev))
        continueVoice(line, greeting.id)
      }
      const greetRandom = () => {
        if (voiceOnRef.current) greet(GREETINGS[Math.floor(Math.random() * GREETINGS.length)])
      }
      const now = localNow()
      let greetedToday = false
      try {
        greetedToday = sessionStorage.getItem(GREETED_KEY) === now.date
      } catch {
        /* ignore */
      }
      if (greetedToday) {
        greetRandom()
        return
      }
      // Первое открытие за день: приветствие по данным терминала (без модели, только база)
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 2500)
      fetch(`/api/assistant/briefing?date=${now.date}&time=${now.time}`, { signal: ctrl.signal })
        .then(async (res) => (res.ok ? ((await res.json()) as { greeting?: string }) : null))
        .then((data) => {
          if (!data?.greeting) return greetRandom()
          try {
            sessionStorage.setItem(GREETED_KEY, now.date)
          } catch {
            /* ignore */
          }
          greet(data.greeting)
        })
        .catch(greetRandom)
        .finally(() => clearTimeout(timer))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hydrated])

  // Настройки облачного голоса: грузим при первом открытии (встроенный — сразу)
  useEffect(() => {
    if ((!open && !isEmbedded) || ttsInfo) return
    let cancelled = false
    fetch('/api/assistant/tts?voices=1')
      .then(async (res) => (res.status === 401 ? null : ((await res.json()) as TtsInfo)))
      .then((info) => {
        if (cancelled || !info) return
        setTtsInfo(info)
        if (!info.configured) return
        let voice = ''
        let model = ''
        let style = ''
        try {
          voice = localStorage.getItem(TTS_VOICE_ID_KEY) || ''
          model = localStorage.getItem(TTS_MODEL_ID_KEY) || ''
          style = localStorage.getItem(TTS_STYLE_ID_KEY) || ''
        } catch {
          /* ignore */
        }
        if (!VOICE_ID_RE.test(voice)) voice = info.voiceId
        if (!info.models.some((m) => m.id === model)) model = info.model
        if (!info.styles?.some((s) => s.id === style)) style = info.style ?? ''
        setTtsVoiceId(voice)
        setTtsModelId(model)
        setTtsStyleId(style)
        setCustomVoice(info.voices?.some((v) => v.id === voice) ? '' : voice)
        ttsSetCloudVoice({ voiceId: voice, modelId: model, styleId: style || undefined })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, isEmbedded, ttsInfo, ttsSetCloudVoice])

  /** Сменить манеру речи, запомнить и сразу дать послушать */
  const applyTtsStyle = useCallback(
    (style: string) => {
      setTtsStyleId(style)
      try {
        localStorage.setItem(TTS_STYLE_ID_KEY, style)
      } catch {
        /* ignore */
      }
      ttsSetCloudVoice({ styleId: style })
      ttsUnlock()
      srAbort()
      ttsSpeak(VOICE_SAMPLE)
    },
    [srAbort, ttsSetCloudVoice, ttsSpeak, ttsUnlock],
  )

  /** Применить голос/модель, запомнить и сразу дать послушать */
  const applyTtsChoice = useCallback(
    (voice: string, model: string, preview = true) => {
      setTtsVoiceId(voice)
      setTtsModelId(model)
      try {
        localStorage.setItem(TTS_VOICE_ID_KEY, voice)
        localStorage.setItem(TTS_MODEL_ID_KEY, model)
      } catch {
        /* ignore */
      }
      ttsSetCloudVoice({ voiceId: voice, modelId: model })
      if (preview) {
        ttsUnlock()
        srAbort()
        ttsSpeak(VOICE_SAMPLE)
      }
    },
    [srAbort, ttsSetCloudVoice, ttsSpeak, ttsUnlock],
  )

  useEffect(() => {
    const lines: string[] = []
    for (const e of log) {
      if (e.kind === 'action') {
        const details = e.details?.length ? ` (${e.details.join('; ')})` : ''
        lines.push(`запись: ${e.label}${details}${e.undone ? ' — отменена' : ''}`)
      } else if (e.kind === 'user') lines.push(`босс: ${e.text}`)
      else if (e.kind === 'assistant') lines.push(`ты: ${e.text}`)
    }
    recapRef.current = lines.slice(-14).join('\n').slice(-6000)
  }, [log])

  // Любое событие в разговоре — «не скучаю»; тик нужен, чтобы лицо само заметило тишину
  useEffect(() => {
    lastActiveRef.current = Date.now()
  }, [log.length, listening, busy, speaking, open])
  useEffect(() => {
    const t = setInterval(() => setRestTick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])

  useEffect(
    () => () => {
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
      if (cheerTimerRef.current) clearTimeout(cheerTimerRef.current)
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
      if (feelingTimerRef.current) clearTimeout(feelingTimerRef.current)
    },
    [],
  )

  /* ------------------------------ отправка ------------------------------ */

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim()
      if (!text || busyRef.current) return
      if (!openRef.current) {
        // Экран-встреча: первая команда текстом будит ассистента без приветствия
        skipGreetingRef.current = true
        ttsUnlock()
        openRef.current = true
        setOpen(true)
      }
      ttsCancel()
      srAbort()
      setInput('')
      setInterim(false)
      setWaiting(false)
      push({ kind: 'user', text })
      busyRef.current = true
      setBusy(true)

      let historyToSend = historyRef.current
      let recap: string | undefined
      if (historyToSend.length > MAX_HISTORY) {
        historyToSend = []
        // Новая сессия не должна начинаться с чистого листа: передаём хвост разговора текстом
        recap = recapRef.current
        push({ kind: 'system', text: '// длинный разговор — продолжаю с краткой памятью' })
      }

      let spoken: string | undefined
      let spokenId: number | undefined
      let failed = false
      try {
        const res = await fetch('/api/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            // Что произошло мимо модели (отмена записи кнопкой) — дописываем к реплике
            text: pendingNotesRef.current.length
              ? `${pendingNotesRef.current.map((n) => `[${n}]`).join(' ')} ${text}`
              : text,
            history: historyToSend,
            recap,
            now: localNow(),
          }),
        })
        if (res.status === 401) {
          window.location.href = '/login'
          return
        }
        const data = (await res.json().catch(() => ({}))) as AssistantResponse
        if (!res.ok) {
          push({ kind: 'error', text: data.error || `Ошибка ${res.status}` })
          failed = true
          return
        }
        pendingNotesRef.current = []
        const actions = data.actions ?? []
        for (const a of actions) {
          push({
            kind: 'action',
            label: a.label,
            details: a.details,
            update: a.kind === 'update',
            undo:
              a.kind === 'create' && UNDOABLE.has(a.collection) && /^[a-f0-9]{24}$/i.test(a.id)
                ? { collection: a.collection, id: a.id }
                : undefined,
          })
        }
        for (const g of data.galleries ?? []) {
          if (g.items?.length) push({ kind: 'gallery', title: g.title, items: g.items })
        }
        if (data.text) {
          spokenId = push({ kind: 'assistant', text: data.text, voice: ttsGetCloudVoice() })
        }
        setHistoryPersist(Array.isArray(data.history) ? data.history : [])
        if (actions.length > 0) {
          emitTerminalDataChanged({
            collections: Array.from(new Set(actions.map((a) => a.collection))),
          })
          flashCheer()
        }
        if (data.text) showFeeling(data.text)
        spoken = data.text
      } catch {
        push({ kind: 'error', text: 'Нет связи с терминалом' })
        failed = true
      } finally {
        busyRef.current = false
        setBusy(false)
        if (failed) {
          flashError()
          setWaiting(voiceOnRef.current)
        } else {
          continueVoice(spoken, spokenId)
        }
        if (isDesktop() && !voiceOnRef.current) inputRef.current?.focus()
      }
    },
    [
      continueVoice,
      flashCheer,
      flashError,
      showFeeling,
      push,
      setHistoryPersist,
      srAbort,
      ttsCancel,
      ttsGetCloudVoice,
      ttsUnlock,
    ],
  )
  sendRef.current = send

  /* ------------------------------ кнопки ------------------------------ */

  /** Первый жест на экране-встрече: разблокировать звук и запустить цикл */
  const wake = () => {
    ttsUnlock()
    setOpen(true)
  }

  const toggleMic = () => {
    if (!openRef.current) {
      wake()
      return
    }
    if (listening) {
      manualStopRef.current = true
      srStop()
      return
    }
    silentRoundsRef.current = 0
    startListening()
  }

  const toggleVoice = () => {
    const next = !voiceOn
    voiceOnRef.current = next
    setVoiceOn(next)
    try {
      localStorage.setItem(VOICE_KEY, next ? '1' : '0')
    } catch {
      /* ignore */
    }
    if (next) {
      silentRoundsRef.current = 0
      if (openRef.current) startListening()
    } else {
      srAbort()
      ttsCancel()
      setWaiting(false)
    }
  }

  /** Кнопка у реплики в чате: проиграть её ещё раз (или остановить, если звучит) */
  /** Отменить запись прямо из чата: удаляем через обычный API раздела */
  const undoAction = async (entry: { id: number; label: string; undo?: { collection: string; id: string } }) => {
    if (!entry.undo) return
    const { collection, id } = entry.undo
    try {
      const res = await fetch(`/api/${collection}/${id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(String(res.status))
      setLog((prev) =>
        prev.map((e) => (e.id === entry.id && e.kind === 'action' ? { ...e, undone: true, undo: undefined } : e)),
      )
      pendingNotesRef.current.push(`босс отменил запись кнопкой: ${entry.label}`)
      emitTerminalDataChanged({ collections: [collection] })
    } catch {
      push({ kind: 'error', text: 'Не получилось отменить запись' })
    }
  }

  const replay = (entry: { id: number; text: string; voice?: CloudVoicePrefs }) => {
    if (speaking && playingId === entry.id) {
      ttsCancel()
      return
    }
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
    ttsUnlock() // жест пользователя: звук можно запускать
    srAbort() // пока слушаем сами себя, микрофон не нужен
    setPlayingId(entry.id)
    ttsSpeak(entry.text, {
      prefs: entry.voice,
      // Повтор — ручное действие: слушать сами не начинаем, ждём микрофон
      onEnd: () => setWaiting(voiceOnRef.current && openRef.current),
    })
  }

  const resetSession = () => {
    ttsCancel()
    setHistoryPersist([])
    setLog([makeEntry({ kind: 'system', text: '// новая сессия' })])
  }

  // На странице входа ничего; рядом со встроенным ассистентом панель не дублируем
  if (pathname === '/login') return null
  if (suppressed) return null

  const mood: FaceMood = listening
    ? 'listening'
    : busy
      ? 'thinking'
      : speaking
        ? 'speaking'
        : errorFace
          ? 'error'
          : cheer
            ? 'happy'
            : 'idle'

  // Покой: не разбудили или ночь — дремлет; давно тишина — скучает
  let rest: 'sleepy' | 'bored' | null = null
  if (hydrated && mood === 'idle') {
    if ((isEmbedded && !open) || new Date().getHours() < 6) rest = 'sleepy'
    else if (Date.now() - lastActiveRef.current > BORED_AFTER_MS) rest = 'bored'
  }

  const statusLabel = listening
    ? 'Слушаю'
    : busy
      ? 'Думаю'
      : speaking
        ? 'Говорю'
        : isEmbedded && !open
          ? 'Сплю'
          : waiting && voiceOn
            ? 'Жду'
            : 'Готова'
  const statusClass =
    mood === 'listening' ? 'op-status--listen' : mood === 'thinking' ? 'op-status--busy' : ''

  /** Какая реплика звучит прямо сейчас (после отмены/конца звука — никакая) */
  const activePlayingId = speaking ? playingId : null

  const voiceKnown = ttsInfo?.voices?.some((v) => v.id === ttsVoiceId) ?? false
  /** Манера работает только на моделях с аудио-тегами (v3/v4) */
  const styleSupported = ttsInfo?.models.find((m) => m.id === ttsModelId)?.tags ?? false

  const statusChip = <span className={`op-status ${statusClass}`}>{statusLabel}</span>
  const voiceBtn = (ttsSupported || srSupported) && (
    <button
      type="button"
      className={`op-iconbtn ${voiceOn ? 'is-on' : ''}`}
      onClick={toggleVoice}
      aria-pressed={voiceOn}
      title={voiceOn ? 'Голосовой режим включён' : 'Голосовой режим выключен'}
    >
      {voiceOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
    </button>
  )
  const resetBtn = (
    <button type="button" className="op-iconbtn" onClick={resetSession} title="Новая сессия">
      <RotateCcw className="w-4 h-4" />
    </button>
  )

  const settingsBtn = (
    <button
      type="button"
      className="op-iconbtn"
      onClick={() => setSettingsOpen(true)}
      title="Настройки секретаря"
      aria-label="Настройки секретаря"
    >
      <Settings className="w-4 h-4" />
    </button>
  )

  const head = (
    <header className="op-panel__head">
      <span className="op-panel__title">{'// Секретарь'}</span>
      {statusChip}
      {voiceBtn}
      {settingsBtn}
      {resetBtn}
      {!isEmbedded && (
        <button
          type="button"
          className="op-iconbtn"
          onClick={() => setOpen(false)}
          aria-label="Закрыть"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </header>
  )

  // Настройки голоса — в модалке (шестерёнка рядом с кнопкой звука). Портал в body:
  // панели ассистента обрезают содержимое и не должны ограничивать окно.
  const settingsModal =
    settingsOpen &&
    (isEmbedded || open) &&
    createPortal(
      <div className="op-modal-overlay" onClick={() => setSettingsOpen(false)}>
        <div
          className="op-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Настройки секретаря"
          onClick={(e) => e.stopPropagation()}
        >
          <header className="op-panel__head">
            <span className="op-panel__title">{'// Настройки секретаря'}</span>
            <button
              type="button"
              className="op-iconbtn"
              onClick={() => setSettingsOpen(false)}
              aria-label="Закрыть"
            >
              <X className="w-4 h-4" />
            </button>
          </header>
          <div className="op-modal__body">
            {!ttsInfo ? (
              <div className="op-line op-line--system">{'// загрузка…'}</div>
            ) : !ttsInfo.configured ? (
              <div className="op-line op-line--system">
                {'// облачный голос не настроен — ответы читает системный голос браузера'}
              </div>
            ) : (
              <>
                <label className="op-field">
                  <span className="op-field__label">Голос</span>
                  <select
                    aria-label="Голос"
                    value={voiceKnown ? ttsVoiceId : CUSTOM_VOICE}
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === CUSTOM_VOICE) {
                        setCustomVoice(ttsVoiceId)
                        setTtsVoiceId('')
                        return
                      }
                      setCustomVoice('')
                      applyTtsChoice(v, ttsModelId)
                    }}
                  >
                    {(ttsInfo.voices ?? []).map((v) => (
                      <option key={v.id} value={v.id}>
                        {voiceLabel(v)}
                      </option>
                    ))}
                    <option value={CUSTOM_VOICE}>ID голоса из библиотеки…</option>
                  </select>
                </label>
                {!voiceKnown && (
                  <input
                    className="op-voicebar__input"
                    aria-label="ID голоса"
                    placeholder="voice id"
                    value={customVoice}
                    onChange={(e) => setCustomVoice(e.target.value.trim())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && VOICE_ID_RE.test(customVoice)) {
                        e.preventDefault()
                        applyTtsChoice(customVoice, ttsModelId)
                      }
                    }}
                    onBlur={() => {
                      if (VOICE_ID_RE.test(customVoice) && customVoice !== ttsVoiceId)
                        applyTtsChoice(customVoice, ttsModelId)
                    }}
                    autoComplete="off"
                    spellCheck={false}
                  />
                )}
                <label className="op-field">
                  <span className="op-field__label">Модель</span>
                  <select
                    aria-label="Модель"
                    value={ttsModelId}
                    onChange={(e) => applyTtsChoice(ttsVoiceId || ttsInfo.voiceId, e.target.value)}
                  >
                    {ttsInfo.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} · {m.hint}
                      </option>
                    ))}
                  </select>
                </label>
                {(ttsInfo.styles?.length ?? 0) > 0 && (
                  <label className="op-field">
                    <span className="op-field__label">Манера речи</span>
                    <select
                      aria-label="Манера речи"
                      title={
                        styleSupported ? 'Манера речи' : 'Манера работает только на моделях v3 и v4'
                      }
                      value={ttsStyleId}
                      onChange={(e) => applyTtsStyle(e.target.value)}
                      disabled={!styleSupported}
                    >
                      {(ttsInfo.styles ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  className="op-modal__play"
                  onClick={() => applyTtsChoice(ttsVoiceId || ttsInfo.voiceId, ttsModelId)}
                  disabled={busy}
                >
                  <Play className="w-4 h-4" />
                  <span>Послушать голос</span>
                </button>
                {ttsInfo.voicesSource === 'fallback' && (
                  <div className="op-voicebar__hint">
                    ★ — русские голоса из библиотеки · остальные английские, по-русски с акцентом ·
                    другой голос — вставь его ID
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>,
      document.body,
    )

  const face = (
    <>
      <div
        className="op-face"
        onClick={() => (listening ? undefined : toggleMic())}
        role="presentation"
      >
        <YesFace mood={mood} cheer={cheer} feeling={feeling} rest={rest} live={ttsLive} />
        {isEmbedded && !open && (
          <div className="op-face__hint op-face__hint--wake">
            нажми на лицо или напиши — и поехали
          </div>
        )}
        {open && waiting && voiceOn && !listening && !busy && (
          <div className="op-face__hint">тишина · нажми микрофон или лицо</div>
        )}
      </div>
    </>
  )

  const logView = (
    <>
      <div className="op-log" ref={logRef}>
        {log.length === 0 && (
          <>
            <div className="op-line op-line--system">{'// скажи или напиши, что записать'}</div>
            <div className="op-hints">
              {HINTS.map((h) => (
                <button
                  key={h}
                  type="button"
                  className="op-hint"
                  onClick={() => {
                    setInput(h)
                    inputRef.current?.focus()
                  }}
                >
                  {h}
                </button>
              ))}
            </div>
          </>
        )}
        {log.map((e) =>
          e.kind === 'action' ? (
            <div
              key={e.id}
              className={`op-card ${e.update ? 'op-card--update' : ''} ${e.undone ? 'op-card--undone' : ''}`}
            >
              <div className="op-card__head">
                <div className="op-card__label">{e.label}</div>
                {e.undo && (
                  <button
                    type="button"
                    className="op-card__undo"
                    onClick={() => void undoAction(e)}
                    title="Удалить эту запись"
                  >
                    отменить
                  </button>
                )}
                {e.undone && <span className="op-card__undone">отменено</span>}
              </div>
              {e.details?.map((d, i) => (
                <div key={i} className="op-card__detail">
                  {d}
                </div>
              ))}
            </div>
          ) : e.kind === 'gallery' ? (
            <div key={e.id} className="op-gallery">
              <div className="op-gallery__title">{e.title}</div>
              <div className="op-gallery__grid">
                {e.items.map((it) => (
                  <button
                    key={it.n}
                    type="button"
                    className="op-gallery__item"
                    disabled={busy}
                    title={`${it.title} — ${it.source}, ${it.license}`}
                    onClick={() => void send(`Бери вариант ${it.n} («${it.title}»)`)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={it.thumb}
                      alt={it.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <span className="op-gallery__num">{it.n}</span>
                    <span className="op-gallery__cap">{it.title}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : e.kind === 'assistant' ? (
            <div
              key={e.id}
              className={`op-msg op-msg--assistant ${activePlayingId === e.id ? 'is-playing' : ''}`}
            >
              <span className="op-msg__mood" aria-hidden="true">
                {splitMood(e.text).mood}
              </span>
              <div className="op-line op-line--assistant">{splitMood(e.text).body}</div>
              {formatEntryTime(e.at) && (
                <time className="op-msg__time">{formatEntryTime(e.at)}</time>
              )}
              {ttsSupported && (
                <button
                  type="button"
                  className="op-msg__play"
                  onClick={() => replay(e)}
                  title={activePlayingId === e.id ? 'Остановить' : 'Проиграть ещё раз'}
                  aria-label={activePlayingId === e.id ? 'Остановить' : 'Проиграть ещё раз'}
                >
                  {activePlayingId === e.id ? (
                    <Square className="w-3 h-3" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
          ) : e.kind === 'user' ? (
            <div key={e.id} className="op-msg op-msg--user">
              <div className="op-line op-line--user">{e.text}</div>
              {formatEntryTime(e.at) && (
                <time className="op-msg__time">{formatEntryTime(e.at)}</time>
              )}
            </div>
          ) : (
            <div key={e.id} className={`op-line op-line--${e.kind}`}>
              {e.text}
            </div>
          ),
        )}
        {busy && <div className="op-line op-line--assistant op-busy-dots">думаю</div>}
      </div>
    </>
  )

  const inputRow = (
    <>
      <div className="op-quick">
        {QUICK.map((q) => (
          <button
            key={q.label}
            type="button"
            className="op-quick__btn"
            disabled={busy}
            onClick={() => {
              if (q.send) {
                ttsUnlock()
                void send(q.text)
              } else {
                setInput(q.text)
                inputRef.current?.focus()
              }
            }}
          >
            {q.label}
          </button>
        ))}
      </div>
      <form
        className="op-input-row"
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
      >
        <span className="op-input-row__prompt">{'>'}</span>
        <input
          ref={inputRef}
          className={`op-input ${interim ? 'is-interim' : ''}`}
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            setInterim(false)
          }}
          placeholder={listening ? 'говори…' : 'или напиши…'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={busy}
          aria-label="Команда"
        />
        {srSupported && (
          <button
            type="button"
            className={`op-iconbtn op-btn--mic ${listening ? 'is-listening' : ''}`}
            onClick={toggleMic}
            disabled={busy}
            aria-pressed={listening}
            title={listening ? 'Остановить' : 'Говорить'}
          >
            <Mic className="w-4 h-4" />
          </button>
        )}
        <button
          type="submit"
          className="op-iconbtn"
          disabled={busy || !input.trim()}
          aria-label="Отправить"
          title="Отправить (Enter)"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </>
  )

  const body = (
    <>
      {head}
      {face}
      {logView}
      {inputRow}
      {settingsModal}
    </>
  )

  if (isDock) {
    // Две панели — два элемента ряда родителя (.op-dock — display: contents)
    return (
      <section className="op-dock" aria-label="Секретарь терминала">
        <div className="op-dock__cell op-dock__chat" style={splitPaneStyle(dockSplit.value, 0)}>
          <header className="op-panel__head">
            <span className="op-panel__title">{'// Чат'}</span>
            {resetBtn}
          </header>
          {logView}
          {inputRow}
        </div>
        <Splitter split={dockSplit} orientation="cols" label="Граница между чатом и секретарём" />
        {/* Панель-монитор: двойная рамка (корпус + экран) вместо коробки вокруг лица */}
        <div className="op-dock__cell op-dock__face" style={splitPaneStyle(dockSplit.value, 1)}>
          <div className="op-dock__screen">
            <header className="op-panel__head">
              <span className="op-panel__title">{'// Секретарь'}</span>
              {statusChip}
              {voiceBtn}
              {settingsBtn}
            </header>
            {face}
          </div>
        </div>
        {settingsModal}
      </section>
    )
  }

  if (isScreen) {
    return (
      <section className="op-screen" aria-label="Секретарь терминала">
        {body}
      </section>
    )
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          className="op-toggle"
          onClick={() => {
            ttsUnlock() // жест пользователя: разблокировать звук для iOS
            setOpen(true)
          }}
          aria-label="Открыть секретаря"
          title="Секретарь (⌘K)"
        >
          <span className="op-toggle__caret">{'>_'}</span>
          <span>Секретарь</span>
        </button>
      )}

      {open && (
        <section className="op-panel" role="dialog" aria-label="Секретарь терминала">
          {body}
        </section>
      )}
    </>
  )
}
