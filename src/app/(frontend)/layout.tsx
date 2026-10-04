import React, { Suspense } from 'react'
import './styles.css'
import { Toaster } from './components/Toaster'
import Header from './components/Header'

export const metadata = {
  description: 'Личный терминал оператора: тело, финансы, цели, знания',
  title: 'Личный терминал',
}

export default async function RootLayout(props: { children: React.ReactNode }) {
  const { children } = props

  return (
    <html lang="en">
      <body>
        <Suspense fallback={<header className="h-[var(--header-height)] border-b border-gray-200" />}>
          <Header />
        </Suspense>
        <main>{children}</main>
        {/* Слой CRT-эффектов: свип, помехи (клики не перехватывает) */}
        <div className="crt-fx" aria-hidden="true" />
        <Toaster />
      </body>
    </html>
  )
}
