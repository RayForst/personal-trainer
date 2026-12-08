'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Check } from 'lucide-react'
import type { Substance } from '@/payload-types'
import { showToast } from '@/lib/toast'
import { useTerminalDataChanged } from '@/lib/terminal-events'
import { emitSubstancesChanged, useSubstancesChanged } from '@/lib/substance-events'
import { formatDose, type SubstanceKind } from '@/lib/substances'

const KIND_ORDER: Record<SubstanceKind, number> = { vitamin: 0, supplement: 1, medication: 2 }

/**
 * Приём веществ за выбранный день — строкой на «Обзоре»: сразу видно,
 * выпиты ли сегодня витамины, и отметить можно, не уходя во вкладку «Вещества».
 * В список идёт то, что «принимаю сейчас», и то, что в этот день было принято.
 */
export default function IntakeStrip({ date }: { date: string }) {
  const [substances, setSubstances] = useState<Substance[] | null>(null)
  const [taken, setTaken] = useState<Set<string>>(new Set())
  const [pending, setPending] = useState<Set<string>>(new Set())
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const request = ++requestRef.current
    try {
      const [substRes, intakeRes] = await Promise.all([
        fetch('/api/substances'),
        fetch(`/api/substance-intakes?from=${date}&to=${date}`),
      ])
      if (!substRes.ok || !intakeRes.ok) return
      const substData = (await substRes.json()) as { docs?: Substance[] }
      const intakeData = (await intakeRes.json()) as { intakes?: { substance: string }[] }
      if (request !== requestRef.current) return
      setSubstances(substData.docs || [])
      setTaken(new Set((intakeData.intakes || []).map((i) => i.substance)))
    } catch {
      // Без сети строку просто не показываем
    }
  }, [date])

  useEffect(() => {
    void load()
  }, [load])
  useSubstancesChanged(() => void load())
  useTerminalDataChanged(() => void load())

  if (!substances) return null
  const list = substances
    .filter((s) => s.active !== false || taken.has(s.id))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'ru'))
  if (list.length === 0) return null

  const takenCount = list.filter((s) => taken.has(s.id)).length
  const full = takenCount === list.length

  const toggle = async (s: Substance) => {
    if (pending.has(s.id)) return
    const value = !taken.has(s.id)
    const apply = (v: boolean) =>
      setTaken((prev) => {
        const next = new Set(prev)
        if (v) next.add(s.id)
        else next.delete(s.id)
        return next
      })
    const busy = (b: boolean) =>
      setPending((prev) => {
        const next = new Set(prev)
        if (b) next.add(s.id)
        else next.delete(s.id)
        return next
      })
    apply(value)
    busy(true)
    try {
      const res = await fetch('/api/substance-intakes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ substance: s.id, day: date, taken: value }),
      })
      if (!res.ok) throw new Error('Failed to save')
      emitSubstancesChanged()
    } catch {
      apply(!value)
      showToast.error('Отметка не сохранилась')
    } finally {
      busy(false)
    }
  }

  return (
    <section
      className={`intake-strip shrink-0 min-w-0 ${full ? 'intake-strip--full' : ''}`}
      aria-label={`Приём веществ: ${takenCount} из ${list.length}`}
    >
      <div className="intake-strip__head">
        <Link href="/state?tab=substances" className="t-subtle-title intake-strip__title">
          {'// Приём'}
        </Link>
        <span className={`subst-counter ${full ? 'subst-counter--full' : ''}`}>
          {takenCount}/{list.length}
        </span>
      </div>
      <ul className="intake-strip__list">
        {list.map((s) => {
          const isTaken = taken.has(s.id)
          const dose = formatDose(s.dose, s.unit)
          return (
            <li key={s.id} className="min-w-0 max-w-full">
              <button
                type="button"
                role="checkbox"
                aria-checked={isTaken}
                onClick={() => void toggle(s)}
                title={dose ? `${s.name} · ${dose}` : s.name}
                className={`intake-pill ${isTaken ? 'intake-pill--taken' : ''}`}
              >
                <span className="intake-pill__mark" aria-hidden>
                  {isTaken && <Check size={12} strokeWidth={3} />}
                </span>
                <span className="intake-pill__name">{s.name}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
