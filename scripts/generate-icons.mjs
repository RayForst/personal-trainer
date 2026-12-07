/**
 * Генерация иконок PWA из одного SVG-шаблона (палитра — из styles.css).
 *
 *   node scripts/generate-icons.mjs
 *
 * Три варианта рисунка:
 *  - rounded  — скруглённый квадрат с прозрачными углами (панель задач Windows, вкладка);
 *  - bleed    — заливка до краёв, значок в «безопасной зоне» (maskable, apple-touch-icon:
 *               ОС сама обрезает такую иконку под свою форму);
 *  - simple   — без рамки и строк развёртки, для 32px, где мелкие детали превращаются в кашу.
 */
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

const BG = '#05100a'
const PANEL = '#0e2417'
const GREEN = '#46f08a'
const BRIGHT = '#c9ffe1'

/**
 * @param {'rounded' | 'bleed' | 'simple'} variant
 */
function iconSvg(variant) {
  const S = 512
  const isBleed = variant === 'bleed'
  const isSimple = variant === 'simple'

  // Рамка «экрана»: у bleed она ужата и скруглена так, чтобы целиком влезть в
  // безопасную зону maskable — круг диаметром 80% (иначе круглая маска срежет углы)
  const frameInset = isBleed ? 88 : 34
  const frameSize = S - frameInset * 2
  const frameRadius = isBleed ? 92 : 84

  // Значок «>_»: у bleed мельче, чтобы не попасть под маску
  const k = isBleed ? 0.76 : isSimple ? 1.18 : 1
  const stroke = isSimple ? 58 : 44

  // Геометрия в координатах вокруг центра, потом масштаб k
  const chevron = `M -118 -92 L -18 0 L -118 92`
  const cursor = { x: 22, y: 52, w: 112, h: stroke }

  const outerRadius = isBleed ? 0 : 112

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <radialGradient id="screen" cx="50%" cy="46%" r="62%">
      <stop offset="0%" stop-color="${PANEL}"/>
      <stop offset="100%" stop-color="${BG}"/>
    </radialGradient>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="${isSimple ? 10 : 14}" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <pattern id="scan" width="8" height="8" patternUnits="userSpaceOnUse">
      <rect width="8" height="3" fill="#000" opacity="0.28"/>
    </pattern>
    <clipPath id="shape">
      <rect width="${S}" height="${S}" rx="${outerRadius}"/>
    </clipPath>
  </defs>

  <g clip-path="url(#shape)">
    <rect width="${S}" height="${S}" fill="url(#screen)"/>
    ${
      isSimple
        ? ''
        : `<rect x="${frameInset}" y="${frameInset}" width="${frameSize}" height="${frameSize}" rx="${frameRadius}"
      fill="none" stroke="${GREEN}" stroke-opacity="0.55" stroke-width="6" filter="url(#glow)"/>`
    }
    <g transform="translate(${S / 2} ${S / 2}) scale(${k})" filter="url(#glow)">
      <path d="${chevron}" fill="none" stroke="${GREEN}" stroke-width="${stroke}"
        stroke-linecap="square" stroke-linejoin="miter"/>
      <rect x="${cursor.x}" y="${cursor.y}" width="${cursor.w}" height="${cursor.h}" fill="${BRIGHT}"/>
    </g>
    ${isSimple ? '' : `<rect width="${S}" height="${S}" fill="url(#scan)"/>`}
  </g>
</svg>`
}

const targets = [
  { file: 'icon-192.png', variant: 'rounded', size: 192 },
  { file: 'icon-512.png', variant: 'rounded', size: 512 },
  { file: 'icon-maskable-512.png', variant: 'bleed', size: 512 },
  { file: 'apple-touch-icon.png', variant: 'bleed', size: 180 },
  { file: 'favicon-32.png', variant: 'simple', size: 32 },
]

await mkdir(OUT_DIR, { recursive: true })

for (const { file, variant, size } of targets) {
  const svg = Buffer.from(iconSvg(variant))
  let image = sharp(svg, { density: 300 }).resize(size, size)
  // apple-touch-icon и maskable должны быть непрозрачными
  if (variant === 'bleed') image = image.flatten({ background: BG })
  await image.png().toFile(path.join(OUT_DIR, file))
  console.log(`✓ ${file} (${size}×${size})`)
}
