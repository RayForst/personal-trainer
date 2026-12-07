import { getPayload } from 'payload'
import { NextRequest, NextResponse } from 'next/server'
import config from '@/payload.config'
import { isAuthenticated as checkAuth } from '@/lib/auth'

/**
 * Точечные правки программы со страницы раздела (состав программы правится
 * в админке или скриптом). Любое сочетание полей:
 *   { goal: id | null }                      — привязка к цели
 *   { sessionsRequired: 1..10 }              — сколько тренировок нужно для зачёта
 *   { item: { stageId, itemId, done } }      — ручная отметка упражнения
 *   { gate: { stageId, cleared } }           — допуск к уровню
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authenticated = await checkAuth()
  if (!authenticated) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 })
  }

  const { id } = await params

  try {
    const payload = await getPayload({ config })
    const body = (await request.json()) as {
      goal?: string | null
      sessionsRequired?: number
      item?: { stageId?: string; itemId?: string; done?: boolean }
      gate?: { stageId?: string; cleared?: boolean }
    }

    const program = await payload.findByID({ collection: 'programs', id, depth: 0 })
    const data: Record<string, unknown> = {}

    if (body.goal !== undefined) {
      data.goal = typeof body.goal === 'string' && body.goal ? body.goal : null
    }

    if (body.sessionsRequired !== undefined) {
      const n = Math.round(Number(body.sessionsRequired))
      if (!Number.isFinite(n) || n < 1 || n > 10) {
        return NextResponse.json({ error: 'Зачёт: от 1 до 10 тренировок' }, { status: 400 })
      }
      data.sessionsRequired = n
    }

    if (body.item || body.gate) {
      let found = false
      data.stages = (program.stages || []).map((stage) => {
        let next = stage
        if (body.gate && stage.id === body.gate.stageId) {
          found = true
          next = { ...next, gateCleared: !!body.gate.cleared }
        }
        if (body.item && stage.id === body.item.stageId) {
          next = {
            ...next,
            items: (stage.items || []).map((item) => {
              if (item.id !== body.item!.itemId) return item
              found = true
              return { ...item, doneManually: !!body.item!.done }
            }),
          }
        }
        return next
      })
      if (!found) {
        return NextResponse.json({ error: 'Этап или упражнение не найдены' }, { status: 404 })
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Нечего менять' }, { status: 400 })
    }

    await payload.update({ collection: 'programs', id, data, depth: 0 })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error updating program:', error)
    return NextResponse.json({ error: 'Failed to update program' }, { status: 500 })
  }
}
