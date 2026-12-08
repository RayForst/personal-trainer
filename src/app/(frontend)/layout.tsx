import React, { Suspense } from 'react'
import type { Metadata, Viewport } from 'next'
import './styles.css'
import './themes.css'
import { fontVariablesClassName } from '@/lib/ui-fonts'
import { UI_SETTINGS_INIT_SCRIPT } from '@/lib/ui-settings'
import { Toaster } from './components/Toaster'
import Header from './components/Header'
import OperatorConsole from './components/Assistant/OperatorConsole'
import AppShell from './components/AppShell'

export const metadata: Metadata = {
  description: 'Личный терминал оператора: тело, цели, знания',
  title: 'Личный терминал',
  // Имя установленного приложения (Safari «Добавить в Dock», Chrome/Edge)
  applicationName: 'Личный терминал',
  // Сам манифест — src/app/manifest.ts; иконки — scripts/generate-icons.mjs
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
}

// Цвет заголовка окна установленного приложения = фон экрана (--term-bg);
// при другой палитре его подменяет syncThemeColorMeta (ui-settings.ts)
export const viewport: Viewport = {
  themeColor: '#05100a',
}

export default async function RootLayout(props: { children: React.ReactNode }) {
  const { children } = props

  return (
    // suppressHydrationWarning: data-theme / data-font ставит инлайн-скрипт до гидрации
    <html lang="en" className={fontVariablesClassName} suppressHydrationWarning>
      <head>
        {/* Палитра и шрифт с устройства — до первой отрисовки, без мигания зелёной темы */}
        <script dangerouslySetInnerHTML={{ __html: UI_SETTINGS_INIT_SCRIPT }} />
      </head>
      <body>
        <Suspense fallback={<header className="h-[var(--header-height)] border-b border-gray-200" />}>
          <Header />
        </Suspense>
        {/* Каркас: раздел сверху, ассистент снизу (десктоп) — ассистент переживает навигацию */}
        <AppShell>{children}</AppShell>
        {/* Слой CRT-эффектов: свип, помехи (клики не перехватывает) */}
        <div className="crt-fx" aria-hidden="true" />
        <Toaster />
        {/* Консоль оператора выдвижной панелью — там, где нет встроенной (мобила) */}
        <OperatorConsole />
      </body>
    </html>
  )
}
