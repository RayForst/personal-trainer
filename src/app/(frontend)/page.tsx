import { redirect } from 'next/navigation'

import { isAuthenticated } from '@/lib/auth'

/**
 * Корень — вход в терминал: сразу в раздел «Тело». Ассистент живёт в каркасе
 * (нижний ряд на десктопе, выдвижная панель на мобиле) и доступен из любого раздела.
 */
export default async function HomePage() {
  const authenticated = await isAuthenticated()
  redirect(authenticated ? '/state' : '/login')
}
