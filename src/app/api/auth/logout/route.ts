import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { AUTH_COOKIE } from '@/lib/auth'

export async function POST() {
  try {
    const cookieStore = await cookies()
    cookieStore.delete(AUTH_COOKIE)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Logout error:', error)
    return NextResponse.json({ error: 'Ошибка при выходе' }, { status: 500 })
  }
}
