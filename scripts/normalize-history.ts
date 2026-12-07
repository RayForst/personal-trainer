/**
 * Нормализация истории тренировок по таблице решений
 * (scripts/history-normalization.map.ts).
 *
 *   pnpm data:normalize            # dry-run: показать, что изменится
 *   pnpm data:normalize --apply    # записать
 *
 * Что делает:
 *  1. переименовывает упражнения справочника (RENAMES; хук Exercises сам
 *     обновит снимок названия в уже привязанных записях)
 *  2. создаёт недостающие упражнения справочника (NEW_EXERCISES)
 *  3. привязывает записи истории по названию (NAME_MAP) и чинит битые ссылки
 *     (BROKEN_LINK_MAP); снимок названия и тип записи — как в справочнике
 *  4. точечные правки подходов (см. fixEntries)
 *
 * Идемпотентен: повторный запуск ничего не меняет. Запускать там, где живут
 * данные — на сервере: `cd /opt/personal-trainer && pnpm data:normalize`.
 */

import 'dotenv/config'
import { getPayload } from 'payload'
import config from '../src/payload.config'
import type { Workout } from '../src/payload-types'
import {
  BROKEN_LINK_MAP,
  NAME_MAP,
  NEW_EXERCISES,
  RENAMES,
  type ExType,
} from './history-normalization.map'

const APPLY = process.argv.includes('--apply')
const norm = (s: string) => s.trim().toLowerCase()

type Entry = NonNullable<Workout['exercises']>[number]
type SetRow = NonNullable<Entry['sets']>[number]
type CatalogItem = { id: string; name: string; type: ExType }

const PUSHUPS_RE = /^Отжимания\s*[–-]\s*угол\s*(\d+)°$/i
const TREADMILL_OLD = norm('Дорожка 15°, 3 мили в час')
const TREADMILL_NOTE = '15°, 3 мили/ч'
const BOXING_OLD = norm('Первая тренировка с андрюхой')
const BOXING_NOTE = 'Первая тренировка с Андрюхой'
const PLANK_OLD = norm('Планка с кривой жопой на вытянутых руках')
const HANG_NAME = norm('АКТИВНЫЙ ВИС')

const relId = (v: Entry['exercise']): string | null =>
  v == null ? null : typeof v === 'string' ? v : v.id
const isEmptySet = (s: SetRow) => !s.reps && !s.weight && !s.duration && !s.distance

async function main() {
  if (!process.env.DATABASE_URI) {
    console.error('Ошибка: DATABASE_URI не задан в .env')
    process.exit(1)
  }
  const payload = await getPayload({ config })
  const log: string[] = []
  const counters: Record<string, number> = {}
  const bump = (k: string, n = 1) => (counters[k] = (counters[k] || 0) + n)

  console.log(APPLY ? '=== ПРИМЕНЯЮ ===' : '=== DRY-RUN (ничего не меняю; для записи добавь --apply) ===')

  // ---------- 1. Справочник: загрузка, переименования, новые ----------
  const { docs: catalogDocs } = await payload.find({ collection: 'exercises', limit: 1000, depth: 0 })
  const byName = new Map<string, CatalogItem>()
  const byId = new Map<string, CatalogItem>()
  const put = (c: CatalogItem) => {
    byName.set(norm(c.name), c)
    byId.set(c.id, c)
  }
  for (const d of catalogDocs) put({ id: d.id, name: d.name, type: d.exerciseType as ExType })

  for (const [from, to] of Object.entries(RENAMES)) {
    const c = byName.get(norm(from))
    if (!c) {
      if (!byName.has(norm(to))) throw new Error(`Нет в справочнике ни «${from}», ни «${to}»`)
      continue // уже переименовано
    }
    console.log(`✎ Переименование: «${from}» → «${to}»`)
    if (APPLY) await payload.update({ collection: 'exercises', id: c.id, data: { name: to }, depth: 0 })
    byName.delete(norm(from))
    put({ ...c, name: to })
  }

  const created: string[] = []
  for (const [name, type] of Object.entries(NEW_EXERCISES)) {
    if (byName.has(norm(name))) continue
    created.push(name)
    if (APPLY) {
      const doc = await payload.create({ collection: 'exercises', data: { name, exerciseType: type }, depth: 0 })
      put({ id: doc.id, name, type })
    } else {
      put({ id: `new:${name}`, name, type })
    }
  }
  console.log(`＋ Новых упражнений в справочнике: ${created.length}`)
  for (const n of created) console.log(`    · ${n} (${NEW_EXERCISES[n]})`)

  const resolve = (name: string): CatalogItem => {
    const c = byName.get(norm(name))
    if (!c) throw new Error(`Цель «${name}» не найдена в справочнике`)
    return c
  }
  const nameMap = new Map<string, CatalogItem>()
  for (const [k, t] of Object.entries(NAME_MAP)) {
    nameMap.set(norm(k), resolve('existing' in t ? t.existing : t.create))
  }
  const brokenMap = new Map<string, CatalogItem>()
  for (const [k, v] of Object.entries(BROKEN_LINK_MAP)) brokenMap.set(norm(k), resolve(v))

  // ---------- 2. История ----------
  const { docs: workouts } = await payload.find({
    collection: 'workouts',
    where: { isSkip: { not_equals: true } },
    limit: 5000,
    depth: 0,
  })

  const perTarget = new Map<string, number>()
  const unresolved = new Map<string, number>()
  let changedWorkouts = 0

  for (const w of workouts) {
    const date = String(w.date).slice(0, 10)
    const before = JSON.stringify({ e: w.exercises, n: w.notes ?? null })
    let notes = w.notes ?? null
    const out: Entry[] = []

    for (const src of w.exercises || []) {
      const e: Entry = { ...src, sets: (src.sets || []).map((s) => ({ ...s })) }
      const oldName = norm(e.name)
      const link = relId(e.exercise)

      // --- привязка ---
      let target: CatalogItem | undefined
      if (link && byId.has(link)) target = byId.get(link)
      else if (link) {
        target = brokenMap.get(oldName)
        if (target) {
          bump('битых ссылок перепривязано')
          log.push(`${date} битая ссылка «${e.name}» → «${target.name}»`)
        } else unresolved.set(`(битая) ${e.name}`, (unresolved.get(`(битая) ${e.name}`) || 0) + 1)
      } else {
        target = nameMap.get(oldName)
        if (target) bump('записей привязано по названию')
        else unresolved.set(e.name, (unresolved.get(e.name) || 0) + 1)
      }

      // --- точечные правки по СТАРОМУ названию (до замены снимка) ---
      if (oldName === TREADMILL_OLD) {
        for (const s of e.sets!) if (!s.notes) s.notes = TREADMILL_NOTE
      }
      if (oldName === BOXING_OLD) {
        for (const s of e.sets!) if (s.duration === '60') s.duration = '60:00'
        if (!notes?.includes(BOXING_NOTE)) notes = notes ? `${notes}\n${BOXING_NOTE}` : BOXING_NOTE
        log.push(`${date} бокс: время 60 → 60:00, «${BOXING_NOTE}» → в заметку тренировки`)
      }
      if (oldName === PLANK_OLD) {
        for (const s of e.sets!) {
          s.weight = ''
          s.reps = ''
        }
        log.push(`${date} планка: убраны вес 103 и повторы`)
      }
      const pushup = e.name.trim().match(PUSHUPS_RE)
      if (pushup) for (const s of e.sets!) if (!s.notes) s.notes = `${pushup[1]}°`

      if (target) {
        if (e.exerciseType !== target.type) bump(`тип ${e.exerciseType} → ${target.type}`)
        e.exercise = target.id.startsWith('new:') ? null : target.id
        e.name = target.name
        e.exerciseType = target.type
        perTarget.set(target.name, (perTarget.get(target.name) || 0) + 1)
      }

      // Активный вис: в повторах продублировано время
      if (norm(e.name) === HANG_NAME) {
        for (const s of e.sets!) {
          if (s.reps && s.duration) {
            s.reps = ''
            bump('подходов виса без дубля повторов')
          }
        }
      }

      // Полностью пустое упражнение — убрать
      if (e.sets!.length > 0 && e.sets!.every(isEmptySet)) {
        log.push(`${date} убрано пустое «${e.name}» (${e.sets!.length} пустых подходов)`)
        bump('пустых упражнений убрано')
        continue
      }

      // Отжимания под разными углами в одной тренировке → одна запись
      const prev = out.find((o) => pushup && o.name === e.name && o.sets?.some((s) => /°$/.test(s.notes || '')))
      if (pushup && prev) {
        prev.sets = [...(prev.sets || []), ...e.sets!.map(({ id: _id, ...s }) => s)]
        log.push(`${date} отжимания ${pushup[1]}° слиты в одну запись`)
        continue
      }

      out.push(e)
    }

    const after = JSON.stringify({ e: out, n: notes })
    if (after === before) continue
    changedWorkouts++
    if (APPLY) {
      await payload.update({
        collection: 'workouts',
        id: w.id,
        data: { exercises: out, notes },
        depth: 0,
      })
    }
  }

  // ---------- 3. Отчёт ----------
  console.log('')
  console.log(`Тренировок к изменению: ${changedWorkouts} из ${workouts.length}`)
  for (const [k, n] of Object.entries(counters)) console.log(`  ${k}: ${n}`)
  console.log('')
  console.log('Записей по упражнениям справочника после нормализации:')
  for (const [n, c] of [...perTarget.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(c).padStart(3)}  ${n}`)
  if (log.length) {
    console.log('')
    console.log('Точечные правки:')
    for (const l of log) console.log(`  · ${l}`)
  }
  if (unresolved.size) {
    console.log('')
    console.log(`⚠ Не нормализовано (${unresolved.size}):`)
    for (const [n, c] of unresolved) console.log(`  · ${n} (${c})`)
  }
  console.log('')
  console.log(APPLY ? '✅ Готово' : 'Dry-run. Для записи: pnpm data:normalize --apply')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
