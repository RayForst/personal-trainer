import type { MetadataRoute } from 'next'

/**
 * Манифест веб-приложения: по нему браузер предлагает «Установить приложение»
 * (Chrome/Edge) или «Добавить в Dock» (Safari) и открывает терминал отдельным
 * окном со своей иконкой. Отдаётся как /manifest.webmanifest.
 *
 * Иконки генерируются скриптом scripts/generate-icons.mjs в public/icons.
 * Цвета — --term-bg из styles.css (CSS-переменные в манифесте недоступны).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Личный терминал',
    short_name: 'Терминал',
    description: 'Личный терминал оператора: тело, финансы, цели, знания',
    lang: 'ru',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#05100a',
    theme_color: '#05100a',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
