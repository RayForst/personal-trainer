'use client'

import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import {
  DEFAULT_FONT,
  DEFAULT_THEME,
  UI_FONTS,
  UI_THEMES,
  applyUiSettings,
} from '@/lib/ui-settings'
import { useUiSettings } from '@/lib/use-ui-settings'

/**
 * Настройки интерфейса: палитра и шрифт терминала. Применяются сразу и
 * хранятся на устройстве (см. src/lib/ui-settings.ts). Открывается шестерёнкой
 * в шапке; портал в body — шапка фиксированная и не должна ограничивать окно.
 */
export default function UiSettingsPanel({ onClose }: { onClose: () => void }) {
  const { theme, font } = useUiSettings()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const isDefault = theme === DEFAULT_THEME && font === DEFAULT_FONT

  return createPortal(
    <div className="op-modal-overlay" onClick={onClose}>
      <div
        className="op-modal ui-settings"
        role="dialog"
        aria-modal="true"
        aria-label="Настройки интерфейса"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="op-panel__head">
          <span className="op-panel__title">{'// Настройки интерфейса'}</span>
          <button type="button" className="op-iconbtn" onClick={onClose} aria-label="Закрыть">
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="op-modal__body ui-settings__body">
          <section>
            <div className="ui-settings__label">{'// Палитра'}</div>
            <div className="ui-settings__grid">
              {UI_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`ui-settings__opt ui-settings__theme${theme === t.id ? ' ui-settings__opt--active' : ''}`}
                  aria-pressed={theme === t.id}
                  onClick={() => applyUiSettings({ theme: t.id })}
                  // Образец в своих цветах, а не в цветах текущей палитры
                  style={{ '--opt-bg': t.bg, '--opt-main': t.main } as React.CSSProperties}
                >
                  <span className="ui-settings__swatch" aria-hidden="true" />
                  <span className="ui-settings__name">{t.label}</span>
                  <span className="ui-settings__hint">{t.hint}</span>
                </button>
              ))}
            </div>
          </section>
          <section>
            <div className="ui-settings__label">{'// Шрифт'}</div>
            <div className="ui-settings__grid">
              {UI_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`ui-settings__opt${font === f.id ? ' ui-settings__opt--active' : ''}`}
                  aria-pressed={font === f.id}
                  onClick={() => applyUiSettings({ font: f.id })}
                  style={{ fontFamily: f.family }}
                >
                  <span className="ui-settings__name">{f.label}</span>
                  <span className="ui-settings__hint">{f.hint}</span>
                  <span className="ui-settings__sample">Жим 82,5 кг × 8</span>
                </button>
              ))}
            </div>
          </section>
          <div className="ui-settings__foot">
            <span>Хранится на этом устройстве</span>
            <button
              type="button"
              className="ui-settings__reset"
              disabled={isDefault}
              onClick={() => applyUiSettings({ theme: DEFAULT_THEME, font: DEFAULT_FONT })}
            >
              Сбросить
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
