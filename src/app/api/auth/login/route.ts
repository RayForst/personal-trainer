import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { AUTH_COOKIE, createSessionToken, isSecureRequest, safeEqual, sessionCookieOptions } from '@/lib/auth'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rate-limit'

/** Попыток входа с одного IP за окно; дальше 429 */
const LOGIN_ATTEMPTS = 10
const LOGIN_WINDOW_MS = 15 * 60_000
/** Общий потолок попыток на сервер — против распределённого перебора */
const LOGIN_GLOBAL_ATTEMPTS = 60
const MAX_FIELD_LENGTH = 200

export async function POST(request: NextRequest) {
  const ip = clientIp(request)
  const limit = rateLimit(`login:${ip}`, LOGIN_ATTEMPTS, LOGIN_WINDOW_MS)
  const global = limit.ok ? rateLimit('login:global', LOGIN_GLOBAL_ATTEMPTS, LOGIN_WINDOW_MS) : limit
  if (!limit.ok || !global.ok) {
    const retry = limit.ok ? global.retryAfterSec : limit.retryAfterSec
    console.warn(`login rate-limited ip=${ip}`)
    return tooManyRequests(`Слишком много попыток входа. Подожди ${Math.ceil(retry / 60)} мин`, retry)
  }

  try {
    const body = (await request.json().catch(() => ({}))) as { username?: unknown; password?: unknown }
    const username = typeof body.username === 'string' ? body.username.slice(0, MAX_FIELD_LENGTH) : ''
    const password = typeof body.password === 'string' ? body.password.slice(0, MAX_FIELD_LENGTH) : ''

    const expectedUsername = process.env.AUTH_USERNAME
    const expectedPassword = process.env.AUTH_PASSWORD
    if (!expectedUsername || !expectedPassword) {
      return NextResponse.json({ error: 'Сервер не настроен для авторизации' }, { status: 500 })
    }

    // Оба сравнения выполняются всегда — время ответа не выдаёт, что именно не совпало
    const userOk = safeEqual(username, expectedUsername)
    const passOk = safeEqual(password, expectedPassword)
    if (!userOk || !passOk) {
      console.warn(`login failed ip=${ip}`)
      return NextResponse.json({ error: 'Неверное имя пользователя или пароль' }, { status: 401 })
    }

    // Secure-куку ставим только по HTTPS: за nginx протокол лежит в X-Forwarded-Proto,
    // по голому http://IP Secure-куку браузер молча выбросит — и логин «не сработает»
    const cookieStore = await cookies()
    cookieStore.set(AUTH_COOKIE, createSessionToken(), sessionCookieOptions(isSecureRequest(request)))

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json({ error: 'Ошибка при авторизации' }, { status: 500 })
  }
}
