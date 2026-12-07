import { NextResponse } from 'next/server'

/**
 * Простой лимитер в памяти процесса (приложение живёт одним PM2-процессом,
 * см. ecosystem.config.cjs — instances: 1). Фиксированное окно, ключ — что
 * угодно (обычно `назначение:ip`). Защищает от перебора пароля и от сжигания
 * платных API через утёкшую сессию; при рестарте счётчики обнуляются — для
 * личного терминала этого достаточно.
 */

interface Bucket {
  used: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()
let lastPrune = 0

function prune(now: number) {
  if (now - lastPrune < 60_000) return
  lastPrune = now
  for (const [key, b] of buckets) if (b.resetAt <= now) buckets.delete(key)
}

export interface RateLimitResult {
  ok: boolean
  remaining: number
  retryAfterSec: number
}

/**
 * Списать `amount` единиц из окна. Возвращает ok=false, если лимит исчерпан
 * (списание при этом не происходит).
 */
export function take(key: string, amount: number, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  prune(now)
  let b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    b = { used: 0, resetAt: now + windowMs }
    buckets.set(key, b)
  }
  if (b.used + amount > limit) {
    return { ok: false, remaining: Math.max(0, limit - b.used), retryAfterSec: Math.ceil((b.resetAt - now) / 1000) }
  }
  b.used += amount
  return { ok: true, remaining: limit - b.used, retryAfterSec: 0 }
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  return take(key, 1, limit, windowMs)
}

/** IP клиента за Cloudflare → nginx → Next */
export function clientIp(request: Request): string {
  const h = request.headers
  const ip =
    h.get('cf-connecting-ip') ||
    h.get('x-real-ip') ||
    h.get('x-forwarded-for')?.split(',')[0] ||
    'unknown'
  return ip.trim()
}

export function tooManyRequests(message: string, retryAfterSec: number) {
  return NextResponse.json(
    { error: message },
    { status: 429, headers: { 'Retry-After': String(Math.max(1, retryAfterSec)) } },
  )
}

/** Число из env с запасным значением (лимиты можно подкрутить без деплоя кода) */
export function envInt(name: string, fallback: number): number {
  const v = Number(process.env[name])
  return Number.isFinite(v) && v > 0 ? v : fallback
}
