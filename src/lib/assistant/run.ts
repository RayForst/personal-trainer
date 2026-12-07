import Anthropic from '@anthropic-ai/sdk'
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { getPayload } from 'payload'
import config from '@/payload.config'
import { ASSISTANT_SYSTEM_PROMPT, buildUserTurn, type OperatorNow } from './prompt'
import { buildAssistantTools, type AssistantAction, type AssistantGallery } from './tools'
import { briefingBlock, buildBriefing } from './insights'

/**
 * Модель по умолчанию — Claude Sonnet 5.5 на низком effort: команды простые
 * («вес 84», «жим 4 по 8 на 80»), Sonnet разбирает их надёжно и быстро, вдвое
 * дешевле Opus. Переопределяется через env (ASSISTANT_MODEL=claude-opus-5-5).
 */
export const ASSISTANT_MODEL = process.env.ASSISTANT_MODEL || 'claude-sonnet-5-5'
const ASSISTANT_EFFORT = (process.env.ASSISTANT_EFFORT || 'low') as 'low' | 'medium' | 'high'
/** Сколько ходов «ответ → инструменты → ответ» разрешено за один запрос */
const MAX_ITERATIONS = 8

export interface RunAssistantInput {
  /** История сессии как её вернул прошлый вызов (с tool_use/tool_result/thinking) */
  history: BetaMessageParam[]
  /** Новая реплика оператора */
  text: string
  now: OperatorNow
  /** Хвост прошлого разговора текстом — когда историю пришлось начать заново */
  recap?: string
}

export interface RunAssistantResult {
  text: string
  actions: AssistantAction[]
  /** Галереи вариантов (картинки упражнений) — консоль показывает их оператору */
  galleries: AssistantGallery[]
  /** Полная история после этого хода — клиент хранит и присылает обратно */
  history: BetaMessageParam[]
  stopReason: string | null
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number }
}

export class AssistantNotConfiguredError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY не задан')
    this.name = 'AssistantNotConfiguredError'
  }
}

/** Убрать блоки thinking из истории — аварийное восстановление, если API отверг подписи */
function stripThinking(history: BetaMessageParam[]): BetaMessageParam[] {
  return history.map((m) => {
    if (m.role !== 'assistant' || typeof m.content === 'string') return m
    const content = m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking')
    return { ...m, content }
  })
}

function isThinkingSignatureError(err: unknown): boolean {
  return err instanceof Anthropic.BadRequestError && /thinking|signature/i.test(err.message)
}

async function runOnce(
  client: Anthropic,
  history: BetaMessageParam[],
  input: RunAssistantInput,
): Promise<RunAssistantResult> {
  const payload = await getPayload({ config })
  const actions: AssistantAction[] = []
  const galleries: AssistantGallery[] = []
  const tools = buildAssistantTools({ payload, actions, galleries, today: input.now.date })

  // Новая сессия: кладём в первое сообщение сводку дня и заметки с прошлых разговоров
  let briefing: string | undefined
  if (history.length === 0) {
    try {
      briefing = briefingBlock(await buildBriefing(payload, input.now.date, input.now.time))
    } catch (err) {
      console.error('Assistant briefing failed:', err)
    }
    if (input.recap) {
      const recap = `[разговор идёт давно, техническая история начата заново. Последние реплики и записи — продолжай с этого места, как будто перерыва не было:\n${input.recap}]`
      briefing = briefing ? `${briefing}\n${recap}` : recap
    }
  }

  const messages: BetaMessageParam[] = [
    ...history,
    { role: 'user', content: buildUserTurn(input.text, input.now, briefing) },
  ]

  const runner = client.beta.messages.toolRunner({
    model: ASSISTANT_MODEL,
    max_tokens: 8000,
    // Кэш: tools → system (стабильные) → messages. Брейкпоинт на system.
    system: [{ type: 'text', text: ASSISTANT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: ASSISTANT_EFFORT },
    // Серверный фолбэк на случай отказа классификатора безопасности: запрос
    // прозрачно уходит на другую модель внутри того же вызова.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    tools,
    messages,
    max_iterations: MAX_ITERATIONS,
  })

  const final = await runner.runUntilDone()

  let text = final.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim()

  if (!text) {
    if (final.stop_reason === 'tool_use') {
      text = 'Лимит шагов исчерпан. Что успело записаться — в карточках выше.'
    } else if (final.stop_reason === 'refusal') {
      text = 'Запрос отклонён фильтром безопасности.'
    } else if (final.stop_reason === 'max_tokens') {
      text = 'Ответ обрезан по длине.'
    }
  }

  return {
    text,
    actions,
    galleries,
    history: runner.params.messages as BetaMessageParam[],
    stopReason: final.stop_reason,
    usage: {
      input: final.usage.input_tokens,
      output: final.usage.output_tokens,
      cacheRead: final.usage.cache_read_input_tokens ?? 0,
      cacheWrite: final.usage.cache_creation_input_tokens ?? 0,
    },
  }
}

export async function runAssistant(input: RunAssistantInput): Promise<RunAssistantResult> {
  if (!process.env.ANTHROPIC_API_KEY) throw new AssistantNotConfiguredError()
  // baseURL задаём явно: SDK иначе подхватывает ANTHROPIC_BASE_URL из окружения
  // (например, прокси Claude Code на машине разработчика) и запросы уходят не туда.
  const client = new Anthropic({
    baseURL: process.env.ASSISTANT_BASE_URL || 'https://api.anthropic.com',
    maxRetries: 2,
    timeout: 120_000,
  })

  try {
    return await runOnce(client, input.history, input)
  } catch (err) {
    // История с чужими/инвалидированными подписями thinking: один раз
    // пробуем без них (Breaking change 3 в гайде миграции).
    if (isThinkingSignatureError(err) && input.history.length > 0) {
      return runOnce(client, stripThinking(input.history), input)
    }
    throw err
  }
}
