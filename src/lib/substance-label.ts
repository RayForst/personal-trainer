import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { parseComponents } from '@/lib/substance-input'
import type { SubstanceComponent, SubstanceKind, SubstanceUnit } from '@/lib/substances'

/**
 * Распознавание этикетки: фото упаковки → заполненная форма вещества.
 * Переписывать руками таблицу «состав» из 20+ строк никто не будет, поэтому
 * её читает модель, а оператор только проверяет результат перед сохранением.
 *
 * Модель переопределяется через env (SUBSTANCE_LABEL_MODEL=claude-sonnet-5-5).
 */
export const SUBSTANCE_LABEL_MODEL = process.env.SUBSTANCE_LABEL_MODEL || 'claude-opus-5-5'

/** Длинная сторона фото перед отправкой: мелкий шрифт таблицы должен остаться читаемым */
export const LABEL_MAX_SIDE = 2000
export const MAX_LABEL_PHOTOS = 4
export const MAX_LABEL_PHOTO_BYTES = 20 * 1024 * 1024

export interface RecognizedSubstance {
  name: string
  kind: SubstanceKind
  dose: number | null
  unit: SubstanceUnit | null
  notes: string
  components: SubstanceComponent[]
}

export class LabelNotConfiguredError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY не задан')
  }
}

/** Модель не увидела на фото этикетку или отказалась отвечать */
export class LabelUnreadableError extends Error {}

const LabelSchema = z.object({
  is_label: z
    .boolean()
    .describe('true, если на фото упаковка/этикетка витамина, лекарства или добавки'),
  name: z
    .string()
    .describe('Название продукта как на упаковке, без рекламных слов. Латиницу не переводить'),
  kind: z.enum(['vitamin', 'medication', 'supplement']),
  dose: z.number().nullable().describe('Сколько принимать за один раз, если указано (например 1)'),
  unit: z
    .enum(['mg', 'mcg', 'g', 'iu', 'ml', 'tablet', 'capsule', 'drop', 'scoop'])
    .nullable()
    .describe('Единица дозы за приём: tablet, capsule, scoop и т.д.'),
  notes: z
    .string()
    .describe('Как принимать — одной-двумя фразами по-русски; пусто, если на фото этого нет'),
  components: z.array(
    z.object({
      name: z.string().describe('Название вещества по-русски: «Витамин B1 (тиамин)», «Магний»'),
      amount: z.number().nullable().describe('Количество в одной дозе, только число'),
      unit: z
        .string()
        .describe('Единица как на этикетке, по-русски: мг, мкг, г, МЕ, мкг RE, мг NE, мг α-TE'),
      nrv: z
        .number()
        .nullable()
        .describe('% от суточной нормы (NRV/РСП), только число; null, если не указан'),
    }),
  ),
})

const SYSTEM = `Ты читаешь фото этикеток витаминов, лекарств и спортивных добавок и переносишь их в карточку справочника.

Правила:
- Переноси только то, что видно на фото. Ничего не добавляй по памяти и не «исправляй» цифры.
- Таблицу состава переноси целиком, строка в строку, в том же порядке. Количество — на одну дозу (колонка «1 табл.», «1 капсула», «на порцию»); если есть ещё колонка «на 100 г» — её не бери.
- Десятичная запятая на этикетке — это десятичная точка в числе: «1,65 mg» → 1.65.
- Этикетка может быть на любом языке. Названия веществ пиши по-русски, единицы — по-русски (mg → мг, µg → мкг, IU → МЕ), уточнения единиц оставляй как есть (RE, NE, α-TE).
- kind: vitamin — витамины, минералы и их комплексы; medication — лекарственные препараты; supplement — спортивное питание и прочие добавки (протеин, креатин, омега-3, коллаген).
- Если на фото нет этикетки или состав не читается — is_label: false и пустые поля.`

export async function recognizeSubstanceLabel(
  photos: Array<{ data: Buffer; mediaType: 'image/jpeg' }>,
): Promise<RecognizedSubstance> {
  if (!process.env.ANTHROPIC_API_KEY) throw new LabelNotConfiguredError()
  // baseURL задаём явно, как у ассистента: SDK иначе подхватывает
  // ANTHROPIC_BASE_URL из окружения разработчика и запрос уходит не туда.
  const client = new Anthropic({
    baseURL: process.env.ASSISTANT_BASE_URL || 'https://api.anthropic.com',
    maxRetries: 2,
    timeout: 120_000,
  })

  const response = await client.beta.messages.parse({
    model: SUBSTANCE_LABEL_MODEL,
    max_tokens: 16000,
    // Отказ классификатора безопасности (лекарства на фото) → тот же запрос
    // сервер сам повторит на запасной модели
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'low', format: betaZodOutputFormat(LabelSchema) },
    messages: [
      {
        role: 'user',
        content: [
          ...photos.map((p) => ({
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: p.mediaType,
              data: p.data.toString('base64'),
            },
          })),
          {
            type: 'text' as const,
            text:
              photos.length > 1
                ? 'Это фото одной упаковки с разных сторон. Заполни карточку.'
                : 'Заполни карточку по этому фото.',
          },
        ],
      },
    ],
  })

  const parsed = response.parsed_output
  if (response.stop_reason === 'refusal' || !parsed || !parsed.is_label) {
    throw new LabelUnreadableError('На фото не удалось прочитать этикетку')
  }

  return {
    name: parsed.name.trim(),
    kind: parsed.kind,
    dose: parsed.dose != null && parsed.dose >= 0 ? parsed.dose : null,
    unit: parsed.dose != null ? parsed.unit : null,
    notes: parsed.notes.trim(),
    components: parseComponents(parsed.components),
  }
}
