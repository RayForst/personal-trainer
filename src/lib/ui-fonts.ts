import {
  DotGothic16,
  Exo_2,
  Handjet,
  IBM_Plex_Mono,
  JetBrains_Mono,
  Jura,
  PT_Mono,
  Share_Tech_Mono,
  Tektur,
} from 'next/font/google'

/**
 * Шрифты терминала (выбор — в настройках интерфейса, см. ui-settings.ts).
 *
 * next/font здесь только объявляет @font-face и CSS-переменную --font-*;
 * preload выключен у всех, поэтому сам файл шрифта браузер скачивает лишь
 * для семейства, которое реально применено (html[data-font] в themes.css).
 * Все варианты, кроме Share Tech Mono, — с кириллицей.
 */
const shareTech = Share_Tech_Mono({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-share-tech',
  display: 'swap',
  preload: false,
})
const jetbrains = JetBrains_Mono({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-jetbrains',
  display: 'swap',
  preload: false,
})
const plex = IBM_Plex_Mono({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin', 'cyrillic'],
  variable: '--font-plex',
  display: 'swap',
  preload: false,
})
const ptMono = PT_Mono({
  weight: '400',
  subsets: ['latin', 'cyrillic'],
  variable: '--font-ptmono',
  display: 'swap',
  preload: false,
})
const pixel = DotGothic16({
  weight: '400',
  subsets: ['latin', 'cyrillic'],
  variable: '--font-pixel',
  display: 'swap',
  preload: false,
})
const matrix = Handjet({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-matrix',
  display: 'swap',
  preload: false,
})
const tektur = Tektur({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-tektur',
  display: 'swap',
  preload: false,
})
const exo = Exo_2({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-exo',
  display: 'swap',
  preload: false,
})
const jura = Jura({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-jura',
  display: 'swap',
  preload: false,
})

/** Классы с переменными --font-* — вешаются на <html> */
export const fontVariablesClassName = [
  shareTech,
  jetbrains,
  plex,
  ptMono,
  pixel,
  matrix,
  tektur,
  exo,
  jura,
]
  .map((f) => f.variable)
  .join(' ')
