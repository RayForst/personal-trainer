/**
 * Проверка ассистента из терминала, без браузера.
 * Запуск: pnpm assistant "жим лёжа 4 по 8 на 80"
 *
 * Пишет в ТУ базу, что в .env (DATABASE_URI) — как и UI.
 * Несколько реплик подряд в одной сессии: передай их отдельными аргументами
 * в кавычках — история между ними сохраняется.
 */

import 'dotenv/config'
import { runAssistant } from '../src/lib/assistant/run'

async function main() {
  const turns = process.argv.slice(2).filter(Boolean)
  if (turns.length === 0) {
    console.error('Использование: pnpm assistant "<команда>" ["<следующая реплика>" ...]')
    process.exit(1)
  }

  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const now = {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    weekday: d.toLocaleDateString('ru-RU', { weekday: 'long' }),
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }

  let history: Awaited<ReturnType<typeof runAssistant>>['history'] = []
  for (const text of turns) {
    console.log(`\n> ${text}`)
    const started = Date.now()
    const result = await runAssistant({ history, text, now })
    history = result.history
    for (const g of result.galleries) {
      console.log(`  ▦ ${g.title}`)
      for (const it of g.items) console.log(`      ${it.n}. ${it.title} — ${it.source} — ${it.thumb}`)
    }
    for (const a of result.actions) {
      console.log(`  ✓ ${a.label}`)
      for (const line of a.details ?? []) console.log(`      ${line}`)
    }
    console.log(`» ${result.text}`)
    console.log(
      `  [${((Date.now() - started) / 1000).toFixed(1)}s · in ${result.usage.input} / out ${result.usage.output} · cache read ${result.usage.cacheRead} / write ${result.usage.cacheWrite} · stop ${result.stopReason}]`,
    )
  }
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
