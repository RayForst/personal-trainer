/**
 * Автопривязка старых (строковых) упражнений в тренировках к справочнику
 * по ТОЧНОМУ совпадению названия (без учёта регистра и лишних пробелов).
 *
 *   pnpm data:link            # dry-run: только показать, что будет привязано
 *   pnpm data:link --apply    # реально проставить связи
 *
 * Правила безопасности:
 *  - трогает только записи БЕЗ привязки (exercise = null); уже привязанные,
 *    в т.ч. к другому упражнению, не переписывает
 *  - если у названия тип записей расходится с типом упражнения справочника —
 *    предупреждает, но привязывает (тип в справочнике поправь руками, если ошибка)
 *  - идемпотентен: повторный запуск ничего не меняет
 *
 * Запускать там, где живут данные: локально после `pnpm data:pull`, либо на
 * сервере (`cd /opt/personal-trainer && pnpm data:link --apply`).
 */

import 'dotenv/config'
import { getPayload } from 'payload'
import config from '../src/payload.config'

const APPLY = process.argv.includes('--apply')
const norm = (s: string) => s.trim().toLowerCase()

async function main() {
  if (!process.env.DATABASE_URI) {
    console.error('Ошибка: DATABASE_URI не задан в .env')
    process.exit(1)
  }

  const payload = await getPayload({ config })

  // Справочник: имя → { id, type }
  const { docs: catalog } = await payload.find({ collection: 'exercises', limit: 1000, depth: 0 })
  const byName = new Map<string, { id: string; name: string; type: string }>()
  for (const ex of catalog) {
    const key = norm(ex.name)
    if (byName.has(key)) {
      console.warn(`⚠ Дубликат в справочнике: «${ex.name}» — пропускаю второй экземпляр`)
      continue
    }
    byName.set(key, { id: ex.id, name: ex.name, type: ex.exerciseType })
  }
  console.log(`Справочник: ${byName.size} упражнений`)

  const { docs: workouts } = await payload.find({
    collection: 'workouts',
    where: { isSkip: { not_equals: true } },
    limit: 5000,
    depth: 0,
  })

  // Планируем изменения
  type Plan = { workoutId: string; date: string; entries: number }
  const plans: Plan[] = []
  const perName = new Map<string, { target: string; count: number; mismatch: number }>()
  let unmatched = new Map<string, number>()

  for (const w of workouts) {
    let entries = 0
    for (const ex of w.exercises || []) {
      if (ex.exercise) continue // уже привязано — не трогаем
      const hit = byName.get(norm(ex.name))
      if (!hit) {
        unmatched.set(ex.name.trim(), (unmatched.get(ex.name.trim()) || 0) + 1)
        continue
      }
      entries++
      const s = perName.get(hit.name) || { target: hit.name, count: 0, mismatch: 0 }
      s.count++
      if (ex.exerciseType !== hit.type) s.mismatch++
      perName.set(hit.name, s)
    }
    if (entries > 0) plans.push({ workoutId: w.id, date: String(w.date).slice(0, 10), entries })
  }

  const totalEntries = plans.reduce((s, p) => s + p.entries, 0)
  console.log('')
  console.log(APPLY ? '=== ПРИМЕНЯЮ ===' : '=== DRY-RUN (ничего не меняю; для записи добавь --apply) ===')
  console.log(`Будет привязано записей: ${totalEntries} в ${plans.length} тренировках`)
  console.log('')
  for (const [, s] of [...perName.entries()].sort((a, b) => b[1].count - a[1].count)) {
    const warn = s.mismatch ? `   ⚠ ${s.mismatch} зап. с другим типом` : ''
    console.log(`  → «${s.target}»: ${s.count} зап.${warn}`)
  }

  if (unmatched.size) {
    console.log('')
    console.log(`Не нашли в справочнике (${unmatched.size} названий) — привяжи через 🔗 в UI:`)
    for (const [name, n] of [...unmatched.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60)) {
      console.log(`  · ${name} (${n})`)
    }
  }

  if (!APPLY || totalEntries === 0) {
    process.exit(0)
  }

  let done = 0
  for (const w of workouts) {
    let changed = false
    const next = (w.exercises || []).map((ex) => {
      if (ex.exercise) return ex
      const hit = byName.get(norm(ex.name))
      if (!hit) return ex
      changed = true
      return { ...ex, exercise: hit.id }
    })
    if (changed) {
      await payload.update({ collection: 'workouts', id: w.id, data: { exercises: next }, depth: 0 })
      done++
      if (done % 20 === 0) console.log(`  …обновлено тренировок: ${done}/${plans.length}`)
    }
  }
  console.log('')
  console.log(`✅ Готово: обновлено тренировок ${done}, привязано записей ${totalEntries}`)
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
