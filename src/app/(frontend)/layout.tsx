import React, { Suspense } from 'react'
import type { Metadata, Viewport } from 'next'
import './styles.css'
import { Toaster } from './components/Toaster'
import Header from './components/Header'
import OperatorConsole from './components/Assistant/OperatorConsole'
import AppShell from './components/AppShell'

export const metadata: Metadata = {
  description: 'Личный терминал оператора: тело, финансы, цели, знания',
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

// Цвет заголовка окна установленного приложения = фон экрана (--term-bg)
export const viewport: Viewport = {
  themeColor: '#05100a',
}

export default async function RootLayout(props: { children: React.ReactNode }) {
  const { children } = props

  return (
    <html lang="en">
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
