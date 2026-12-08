/**
 * Настройки интерфейса терминала: палитра и шрифт.
 *
 * Хранятся на устройстве (localStorage) и применяются атрибутами
 * data-theme / data-font на <html>. Сами цвета и семейства — в
 * src/app/(frontend)/themes.css; здесь только списки и применение.
 * Значение по умолчанию атрибут не ставит вовсе (работает :root).
 */

export interface UiThemeOption {
  id: string
  label: string
  hint: string
  /** Образец для кнопки выбора: фон экрана и основной цвет (как в themes.css) */
  bg: string
  main: string
}

export interface UiFontOption {
  id: string
  label: string
  hint: string
  /** font-family для образца в панели настроек */
  family: string
}

export const DEFAULT_THEME = 'pipboy'
export const DEFAULT_FONT = 'terminal'

export const UI_THEMES: UiThemeOption[] = [
  { id: 'pipboy', label: 'Пип-бой', hint: 'зелёный фосфор', bg: '#05100a', main: '#46f08a' },
  { id: 'netrunner', label: 'Нетраннер', hint: 'синий неон', bg: '#040b14', main: '#4db8ff' },
  { id: 'neon', label: 'Неон', hint: 'розовая вывеска', bg: '#120512', main: '#ff5fd2' },
  { id: 'alarm', label: 'Тревога', hint: 'аварийный красный', bg: '#120506', main: '#ff5c6c' },
  { id: 'amber', label: 'Янтарь', hint: 'янтарный монитор', bg: '#100b02', main: '#ffb000' },
  { id: 'uv', label: 'Ультрафиолет', hint: 'фиолетовый', bg: '#0a0714', main: '#a78bff' },
  { id: 'aqua', label: 'Аква 2027', hint: 'Pantone Aqua Splash', bg: '#041012', main: '#85ced1' },
  { id: 'nightcity', label: 'Найт-Сити', hint: 'кислотный жёлтый', bg: '#0d0c02', main: '#fcee0a' },
]

const MONO = 'ui-monospace, Menlo, Consolas, monospace'

export const UI_FONTS: UiFontOption[] = [
  { id: 'terminal', label: 'Терминал', hint: 'системный моно', family: `var(--font-share-tech), ${MONO}` },
  { id: 'jetbrains', label: 'JetBrains Mono', hint: 'кодовый моно', family: `var(--font-jetbrains), ${MONO}` },
  { id: 'plex', label: 'IBM Plex Mono', hint: 'мейнфрейм', family: `var(--font-plex), ${MONO}` },
  { id: 'ptmono', label: 'PT Mono', hint: 'телетайп', family: `var(--font-ptmono), ${MONO}` },
  { id: 'pixel', label: 'DotGothic 16', hint: 'пиксельный', family: `var(--font-pixel), ${MONO}` },
  { id: 'matrix', label: 'Handjet', hint: 'точечная матрица', family: `var(--font-matrix), ${MONO}` },
  { id: 'tektur', label: 'Tektur', hint: 'рубленое техно', family: `var(--font-tektur), ${MONO}` },
  { id: 'exo', label: 'Exo 2', hint: 'техно-гротеск', family: 'var(--font-exo), sans-serif' },
  { id: 'jura', label: 'Jura', hint: 'тонкий чертёжный', family: 'var(--font-jura), sans-serif' },
]

export const THEME_STORAGE_KEY = 'terminal:ui-theme'
export const FONT_STORAGE_KEY = 'terminal:ui-font'
/** Событие «палитра или шрифт сменились» — для canvas-графиков, которые читают CSS-переменные */
export const UI_SETTINGS_CHANGED = 'terminal:ui-settings-changed'

export interface UiSettings {
  theme: string
  font: string
}

const isTheme = (v: string | null | undefined): v is string =>
  !!v && UI_THEMES.some((t) => t.id === v)
const isFont = (v: string | null | undefined): v is string =>
  !!v && UI_FONTS.some((f) => f.id === v)

/** Что применено сейчас (по атрибутам <html>) */
export function readUiSettings(): UiSettings {
  if (typeof document === 'undefined') return { theme: DEFAULT_THEME, font: DEFAULT_FONT }
  const { theme, font } = document.documentElement.dataset
  return {
    theme: isTheme(theme) ? theme : DEFAULT_THEME,
    font: isFont(font) ? font : DEFAULT_FONT,
  }
}

/** Цвет заголовка окна/статус-бара = фон экрана текущей палитры */
export function syncThemeColorMeta() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--term-bg').trim()
  if (!bg) return
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute('content', bg))
}

/** Применить и запомнить на устройстве */
export function applyUiSettings(next: Partial<UiSettings>) {
  const root = document.documentElement
  const set = (attr: 'theme' | 'font', key: string, value: string, fallback: string) => {
    if (value === fallback) {
      delete root.dataset[attr]
    } else {
      root.dataset[attr] = value
    }
    try {
      if (value === fallback) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch {
      // приватный режим / хранилище недоступно — настройка проживёт до перезагрузки
    }
  }
  if (next.theme !== undefined && isTheme(next.theme)) {
    set('theme', THEME_STORAGE_KEY, next.theme, DEFAULT_THEME)
  }
  if (next.font !== undefined && isFont(next.font)) {
    set('font', FONT_STORAGE_KEY, next.font, DEFAULT_FONT)
  }
  syncThemeColorMeta()
  window.dispatchEvent(new Event(UI_SETTINGS_CHANGED))
}

/**
 * Инлайн-скрипт для <head>: ставит data-theme / data-font до первой отрисовки,
 * чтобы при загрузке не мигала зелёная палитра по умолчанию.
 */
export const UI_SETTINGS_INIT_SCRIPT = `(function(){try{var d=document.documentElement,t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)}),f=localStorage.getItem(${JSON.stringify(FONT_STORAGE_KEY)});if(t&&${JSON.stringify(
  UI_THEMES.map((t) => t.id).filter((id) => id !== DEFAULT_THEME),
)}.indexOf(t)>-1)d.setAttribute('data-theme',t);if(f&&${JSON.stringify(
  UI_FONTS.map((f) => f.id).filter((id) => id !== DEFAULT_FONT),
)}.indexOf(f)>-1)d.setAttribute('data-font',f);}catch(e){}})();`
