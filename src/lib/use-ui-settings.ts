'use client'

import { useSyncExternalStore } from 'react'
import { DEFAULT_FONT, DEFAULT_THEME, UI_SETTINGS_CHANGED, readUiSettings } from './ui-settings'

const subscribe = (onChange: () => void) => {
  window.addEventListener(UI_SETTINGS_CHANGED, onChange)
  // выбор в другой вкладке — подхватываем атрибуты как есть, только перерисовываемся
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(UI_SETTINGS_CHANGED, onChange)
    window.removeEventListener('storage', onChange)
  }
}

// Снимок — строка: useSyncExternalStore сравнивает по ссылке
const getSnapshot = () => {
  const s = readUiSettings()
  return `${s.theme}|${s.font}`
}
const getServerSnapshot = () => `${DEFAULT_THEME}|${DEFAULT_FONT}`

/** Текущие палитра и шрифт; компонент перерисуется при их смене */
export function useUiSettings() {
  const [theme, font] = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot).split('|')
  return { theme, font }
}

/** Значения CSS-переменных палитры — для canvas (Chart.js), где var() не работает */
export function readTermColors() {
  if (typeof document === 'undefined') {
    // SSR: значения палитры по умолчанию (canvas на сервере всё равно не рисуется)
    return {
      main: '#46f08a',
      bright: '#c9ffe1',
      dim: '#2f9e64',
      hover: '#6effa8',
      dimHover: '#3bbf7a',
      bg: '#05100a',
      panel: '#0a1a11',
      rgb: '70, 240, 138',
      amber: '#ffb454',
      red: '#ff5b4c',
      font: 'ui-monospace, monospace',
    }
  }
  const cs = getComputedStyle(document.documentElement)
  const v = (name: string) => cs.getPropertyValue(name).trim()
  return {
    main: v('--term-green'),
    bright: v('--term-bright'),
    dim: v('--term-dim'),
    hover: v('--term-hover'),
    dimHover: v('--term-dim-hover'),
    bg: v('--term-bg'),
    panel: v('--term-panel'),
    rgb: v('--term-rgb'),
    amber: v('--term-amber'),
    red: v('--term-red'),
    font: getComputedStyle(document.body).fontFamily,
  }
}
