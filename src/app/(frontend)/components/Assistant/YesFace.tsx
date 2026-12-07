'use client'

import React from 'react'

/**
 * Лицо ассистента на экране терминала. Мягкое женское лицо фосфором на ЭЛТ:
 * небольшие глаза с ресницами, маленькая улыбка, румянец. Раньше было копией
 * улыбчивого секьюритрона (огромные глаза и ухмылка) — с женским голосом
 * выглядело жутко. Всё рисуется SVG, настроения переключаются классом,
 * анимации в CSS (см. styles.css, блок «Лицо ассистента»).
 */

export type FaceMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy' | 'error'

/**
 * Эмоция реплики — эмодзи, которым ассистент закончила ответ в чате.
 * Ложится поверх настроения (в том числе пока говорит): брови и глаза.
 */
export type FaceFeeling = 'wow' | 'joy' | 'curious' | 'sad'

const FEELING_BY_EMOJI: Record<string, FaceFeeling> = {
  '🤩': 'wow',
  '😄': 'joy',
  '🤔': 'curious',
  '😔': 'sad',
}

/** Эмоция по эмодзи в тексте реплики; 😊 и всё незнакомое — спокойное лицо */
export function feelingFromText(text: string): FaceFeeling | null {
  for (const [emoji, feeling] of Object.entries(FEELING_BY_EMOJI)) {
    if (text.includes(emoji)) return feeling
  }
  return null
}

interface YesFaceProps {
  mood: FaceMood
  /** Довольные глаза ^ ^ поверх любого настроения (после удачной записи) */
  cheer?: boolean
  /** Эмоция последней реплики (кроме радости — она идёт через cheer) */
  feeling?: 'wow' | 'curious' | 'sad' | null
  /** Чем занята, пока молчит: дремлет (ночь, не разбудили) или скучает (давно тишина) */
  rest?: 'sleepy' | 'bored' | null
  /** Рот по амплитуде облачного звука (CSS-переменная --yf-level) */
  live?: boolean
  className?: string
}

export default function YesFace({
  mood,
  cheer = false,
  feeling = null,
  rest = null,
  live = false,
  className = '',
}: YesFaceProps) {
  return (
    <div
      className={`yf yf--${mood} ${cheer ? 'yf--cheer' : ''} ${feeling ? `yf--feel-${feeling}` : ''} ${rest && !feeling ? `yf--rest-${rest}` : ''} ${live ? 'yf--live' : ''} ${className}`}
      aria-hidden="true"
    >
      <svg className="yf-svg" viewBox="0 0 240 180" role="img">
        {/* Корпус экрана */}
        <rect className="yf-bezel" x="6" y="6" width="228" height="168" rx="20" />
        <rect className="yf-screen" x="16" y="16" width="208" height="148" rx="14" />

        {/* Лицо крупнее относительно экрана; масштаб на внешней группе, чтобы не спорить с анимациями */}
        <g transform="translate(120 94) scale(1.2) translate(-120 -94)">
          <g className="yf-face">
            {/* Брови: тонкие дуги, двигаются по настроению */}
            <g className="yf-brows">
              <path className="yf-brow yf-brow--l" d="M80,58 Q92,52 104,57" />
              <path className="yf-brow yf-brow--r" d="M136,57 Q148,52 160,58" />
            </g>

            {/* Глаза: обычные (моргают) с ресницами */}
            <g className="yf-eyes yf-eyes--normal">
              <g className="yf-eye">
                <ellipse cx="92" cy="76" rx="7" ry="9" />
                <path className="yf-lash" d="M82,70 L77,65" />
              </g>
              <g className="yf-eye">
                <ellipse cx="148" cy="76" rx="7" ry="9" />
                <path className="yf-lash" d="M158,70 L163,65" />
              </g>
            </g>
            {/* Глаза: довольные дуги ^ ^ */}
            <g className="yf-eyes yf-eyes--happy">
              <path d="M82,80 Q92,68 102,80" />
              <path d="M138,80 Q148,68 158,80" />
            </g>

            {/* Глаза: звёздочки — восторг от рекорда */}
            <g className="yf-eyes yf-eyes--star">
              <path d="M92,64 L95,72 L104,73 L97,79 L99,88 L92,83 L85,88 L87,79 L80,73 L89,72 Z" />
              <path d="M148,64 L151,72 L160,73 L153,79 L155,88 L148,83 L141,88 L143,79 L136,73 L145,72 Z" />
            </g>
            {/* Сон: «z z» над головой */}
            <g className="yf-zzz">
              <text className="yf-z yf-z--1" x="170" y="52">z</text>
              <text className="yf-z yf-z--2" x="182" y="40">z</text>
            </g>

            {/* Румянец */}
            <circle className="yf-cheek" cx="74" cy="100" r="8" />
            <circle className="yf-cheek" cx="166" cy="100" r="8" />

            {/* Рот: улыбка (покой), три формы речи, улыбка пошире (успех), ровный (думает), грусть (ошибка) */}
            <path className="yf-mouth yf-mouth--smile" d="M104,114 Q120,126 136,114" />
            <path
              className="yf-mouth yf-mouth--talk yf-mouth--talk-1"
              d="M108,115 Q120,125 132,115 Q120,119 108,115 Z"
            />
            <ellipse
              className="yf-mouth yf-mouth--talk yf-mouth--talk-2"
              cx="120"
              cy="119"
              rx="7"
              ry="7"
            />
            <path
              className="yf-mouth yf-mouth--talk yf-mouth--talk-3"
              d="M105,113 Q120,136 135,113 Q120,118 105,113 Z"
            />
            <path
              className="yf-mouth yf-mouth--grin"
              d="M100,112 Q120,134 140,112 Q120,120 100,112 Z"
            />
            <path className="yf-mouth yf-mouth--flat" d="M111,118 L129,118" />
            <path className="yf-mouth yf-mouth--frown" d="M106,123 Q120,113 134,123" />

            {/* Волны «слушаю» по бокам */}
            <g className="yf-waves">
              <path className="yf-wave yf-wave--1" d="M48,66 A28,28 0 0 0 48,102" />
              <path className="yf-wave yf-wave--2" d="M36,58 A40,40 0 0 0 36,110" />
              <path className="yf-wave yf-wave--1" d="M192,66 A28,28 0 0 1 192,102" />
              <path className="yf-wave yf-wave--2" d="M204,58 A40,40 0 0 1 204,110" />
            </g>

            {/* Точки «думаю» */}
            <g className="yf-dots">
              <circle className="yf-dot yf-dot--1" cx="106" cy="146" r="3.5" />
              <circle className="yf-dot yf-dot--2" cx="120" cy="146" r="3.5" />
              <circle className="yf-dot yf-dot--3" cx="134" cy="146" r="3.5" />
            </g>
          </g>
        </g>
      </svg>
      <div className="yf-scanlines" />
    </div>
  )
}
