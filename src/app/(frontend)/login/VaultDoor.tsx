'use client'

import React, { useEffect, useRef, useState } from 'react'

/**
 * Гермодверь хранилища (Vault-Tec) — оверлей поверх логина.
 *
 *  phase = 'boot'  : экран включается, построчно печатается загрузка терминала,
 *                    затем оверлей растворяется и открывает форму логина.
 *  phase = 'open'  : ACCESS GRANTED → шестерня-дверь вворачивается, откатывается
 *                    вбок, камера «влетает» в проём → onDone (редирект).
 */

interface VaultDoorProps {
  phase: 'boot' | 'open'
  onDone: () => void
  /** Тап по экрану во время boot — пропустить */
  onSkip?: () => void
}

const BOOT_LINES = [
  'ROBCO INDUSTRIES (TM) TERMLINK PROTOCOL',
  'COPYRIGHT 2075-2077 ROBCO INDUSTRIES',
  '-SERVER 6-',
  '',
  '> ИНИЦИАЛИЗАЦИЯ ТЕРМИНАЛА ОПЕРАТОРА...',
  '> ПРОВЕРКА ПАМЯТИ ......... 64K OK',
  '> ЗАГРУЗКА МОДУЛЯ [ТЕЛО] ....... OK',
  '> ЗАГРУЗКА МОДУЛЯ [ЦЕЛИ] ....... OK',
  '> ЗАГРУЗКА МОДУЛЯ [ЗНАНИЯ] ..... OK',
  '> СВЯЗЬ С ХРАНИЛИЩЕМ ........ УСТАНОВЛЕНА',
  '',
  '> ТРЕБУЕТСЯ ИДЕНТИФИКАЦИЯ ОПЕРАТОРА',
]

const OPEN_LINES = ['> ДОСТУП РАЗРЕШЁН', '> РАЗГЕРМЕТИЗАЦИЯ ХРАНИЛИЩА...', '> ДОБРО ПОЖАЛОВАТЬ, ОПЕРАТОР']

export default function VaultDoor({ phase, onDone, onSkip }: VaultDoorProps) {
  const [lines, setLines] = useState<string[]>([])
  const [stage, setStage] = useState<'typing' | 'door' | 'exit'>('typing')
  // Стабильная ссылка на onDone: смена колбэка у родителя не должна
  // перезапускать таймеры (иначе анимация может «зависнуть» на последнем кадре)
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  // Единый линейный сценарий: печать → дверь → влёт → onDone.
  // Один эффект и флаг отмены — без гонок между таймерами и state
  // (цепочка "setInterval → setStage → второй useEffect" ломалась при
  // двойном монтировании в dev и оставляла оверлей висеть).
  useEffect(() => {
    let cancelled = false
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms)
      })

    const run = async () => {
      const src = phase === 'boot' ? BOOT_LINES : OPEN_LINES
      const perLine = phase === 'boot' ? 130 : 420

      setLines([])
      setStage('typing')

      for (let i = 1; i <= src.length; i++) {
        await sleep(perLine)
        if (cancelled) return
        setLines(src.slice(0, i))
      }

      await sleep(phase === 'boot' ? 500 : 250)
      if (cancelled) return
      setStage('door')

      if (phase === 'boot') {
        await sleep(650) // растворение оверлея
        if (cancelled) return
        onDoneRef.current()
        return
      }

      // open: дверь крутится и откатывается ~2.4s, затем влёт+засвет 0.6s
      // (длительности синхронны с CSS vault-fly-in / vault-whiteout)
      await sleep(2400)
      if (cancelled) return
      setStage('exit')
      await sleep(600)
      if (cancelled) return
      onDoneRef.current()
    }

    run()
    return () => {
      cancelled = true
    }
  }, [phase])

  return (
    <div
      className={`vault ${phase === 'boot' ? 'vault--boot' : 'vault--open'} vault--${stage}`}
      onClick={phase === 'boot' ? onSkip : undefined}
      aria-hidden="true"
    >
      {/* Терминальный лог */}
      <pre className="vault-log">
        {lines.map((l, i) => (
          <div key={i} className={`vault-line ${l.includes('OK') || l.includes('УСТАНОВЛЕНА') || l.includes('РАЗРЕШЁН') ? 'is-ok' : ''}`}>
            {l || ' '}
          </div>
        ))}
        {stage === 'typing' && <span className="vault-caret">█</span>}
      </pre>

      {phase === 'boot' && stage === 'typing' && (
        <div className="vault-skip">тап — пропустить</div>
      )}

      {/* Гермодверь — только в фазе открытия */}
      {phase === 'open' && (
        <div className="vault-scene">
          <div className="vault-tunnel" />
          <div className="vault-door">
            <VaultDoorArt idSuffix="open" />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Сама гермодверь (SVG-шестерня Vault 111). Переиспользуется:
 * фоном формы логина и в анимации открытия. idSuffix нужен, чтобы
 * градиенты двух одновременно смонтированных копий не конфликтовали.
 */
export function VaultDoorArt({ idSuffix = 'bg' }: { idSuffix?: string }) {
  const gradId = `vd-steel-${idSuffix}`
  return (
    <svg viewBox="0 0 200 200" className="vault-door-svg">
      <defs>
        <radialGradient id={gradId} cx="45%" cy="40%" r="70%">
          <stop offset="0%" style={{ stopColor: 'var(--term-panel-2)' }} />
          <stop offset="60%" style={{ stopColor: 'var(--term-panel)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--term-bg)' }} />
        </radialGradient>
      </defs>
      {/* Зубцы шестерни */}
      <g className="vault-door-teeth">
        {Array.from({ length: 16 }).map((_, i) => (
          <rect
            key={i}
            x="94"
            y="2"
            width="12"
            height="16"
            rx="2"
            style={{ fill: 'var(--term-panel-2)', stroke: 'var(--term-green)' }}
            strokeWidth="1.5"
            transform={`rotate(${i * 22.5} 100 100)`}
          />
        ))}
      </g>
      {/* Диск двери */}
      <circle cx="100" cy="100" r="86" fill={`url(#${gradId})`} style={{ stroke: 'var(--term-green)' }} strokeWidth="3" />
      <circle
        cx="100"
        cy="100"
        r="72"
        fill="none"
        style={{ stroke: 'var(--term-glow)' }}
        strokeWidth="1.5"
        strokeDasharray="6 4"
      />
      {/* Радиальные рёбра */}
      {Array.from({ length: 8 }).map((_, i) => (
        <line
          key={i}
          x1="100"
          y1="34"
          x2="100"
          y2="62"
          style={{ stroke: 'var(--term-line-strong)' }}
          strokeWidth="3"
          strokeLinecap="round"
          transform={`rotate(${i * 45} 100 100)`}
        />
      ))}
      {/* Ступица + номер */}
      <circle cx="100" cy="100" r="30" style={{ fill: 'var(--term-bg)', stroke: 'var(--term-green)' }} strokeWidth="2.5" />
      <text
        x="100"
        y="108"
        textAnchor="middle"
        fontFamily="inherit"
        fontSize="22"
        fontWeight="700"
        style={{ fill: 'var(--term-bright)' }}
        letterSpacing="2"
      >
        111
      </text>
      {/* Болты */}
      {Array.from({ length: 6 }).map((_, i) => (
        <circle
          key={i}
          cx="100"
          cy="22"
          r="3.2"
          style={{ fill: 'var(--term-green)' }}
          transform={`rotate(${i * 60 + 30} 100 100)`}
        />
      ))}
    </svg>
  )
}
