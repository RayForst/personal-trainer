import { createHmac, timingSafeEqual } from 'crypto'
import { cookies } from 'next/headers'

/**
 * Сессия оператора — подписанный токен в httpOnly-куке.
 *
 * Формат: `v1.<expiresAtMs>.<hmac-sha256(base64url)>`. Подпись считается от
 * секрета сервера, поэтому куку нельзя подделать, не зная секрета (раньше
 * кука была статичной строкой «authenticated» — её мог выставить кто угодно).
 * Токен без состояния: ничего не хранится в базе, проверка — чистая математика.
 */

export const AUTH_COOKIE = 'auth_token'
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const TOKEN_VERSION = 'v1'

function sessionSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.PAYLOAD_SECRET
  if (!secret || secret.length < 16) {
    throw new Error('AUTH_SECRET (или PAYLOAD_SECRET) не задан — сессии нечем подписывать')
  }
  return secret
}

function sign(payload: string): string {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url')
}

/** Сравнение строк за постоянное время (логин/пароль, подписи) */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ab.length !== bb.length) {
    // Всё равно делаем сравнение, чтобы длина не выдавала себя временем ответа
    timingSafeEqual(bb, bb)
    return false
  }
  return timingSafeEqual(ab, bb)
}

export function createSessionToken(now = Date.now()): string {
  const payload = `${TOKEN_VERSION}.${now + SESSION_TTL_MS}`
  return `${payload}.${sign(payload)}`
}

export function verifySessionToken(token: string | null | undefined, now = Date.now()): boolean {
  if (!token) return false
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return false
  const expiresAt = Number(parts[1])
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false
  try {
    return safeEqual(sign(`${parts[0]}.${parts[1]}`), parts[2])
  } catch {
    return false
  }
}

export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax' as const,
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    path: '/',
  }
}

/** Пришёл ли клиент по HTTPS (за nginx — в X-Forwarded-Proto) */
export function isSecureRequest(request: Request & { nextUrl?: URL }): boolean {
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl?.protocol.replace(':', '')
  return proto === 'https'
}

/**
 * Проверяет, авторизован ли оператор (кука с валидной подписью и не истёкшая).
 * Единая точка для страниц и API-роутов.
 */
export async function isAuthenticated(): Promise<boolean> {
  try {
    const cookieStore = await cookies()
    return verifySessionToken(cookieStore.get(AUTH_COOKIE)?.value)
  } catch {
    return false
  }
}
