'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { Substance } from '@/payload-types'
import { useTerminalDataChanged } from '@/lib/terminal-events'
import { useSubstancesChanged } from '@/lib/substance-events'
import { SUBSTANCE_KIND_LABEL, SUBSTANCE_KIND_SHORT, formatDose, type SubstanceKind } from '@/lib/substances'

/** Порядок плашек: то, что принимают каждый день, — выше */
const KIND_ORDER: SubstanceKind[] = ['vitamin', 'supplement', 'medication']

/**
 * Приём веществ за выбранный день — плашками рядом с баффами: «ВИТ 1/1».
 * Плашка вида появляется, только если в этот день из него что-то принято;
 * что именно принято и что пропущено — по клику, чтобы не закрывать тело.
 */
export default function IntakeBadges({ date }: { date: string }) {
  const [substances, setSubstances] = useState<Substance[]>([])
  const [taken, setTaken] = useState<Set<string>>(new Set())
  const [openKind, setOpenKind] = useState<SubstanceKind | null>(null)
  // Ответ на устаревший запрос (день успели сменить) не должен затереть свежий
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
      // Бейдж — украшение: без сети просто не показываем его
    }
  }, [date])

  useEffect(() => {
    void load()
  }, [load])
  useSubstancesChanged(() => void load())
  useTerminalDataChanged(() => void load())

  const groups = KIND_ORDER.map((kind) => {
    // В счёт дня идёт то, что принимаю сейчас, и то, что в этот день было принято
    const list = substances.filter((s) => s.kind === kind && (s.active !== false || taken.has(s.id)))
    return { kind, list, takenCount: list.filter((s) => taken.has(s.id)).length }
  }).filter((g) => g.takenCount > 0)

  if (groups.length === 0) return null

  return (
    <ul className="m-0 p-0 list-none flex flex-col items-start gap-1 pointer-events-auto">
      {groups.map(({ kind, list, takenCount }) => {
        const open = openKind === kind
        return (
          <li key={kind}>
            <button
              type="button"
              onClick={() => setOpenKind(open ? null : kind)}
              aria-expanded={open}
              aria-label={`${SUBSTANCE_KIND_LABEL[kind]}: принято ${takenCount} из ${list.length}`}
              className={`buff-chip buff-chip--${kind}`}
            >
              <span className="flex items-center gap-2">
                <span className="buff-chip__stat" title={SUBSTANCE_KIND_LABEL[kind]}>
                  {SUBSTANCE_KIND_SHORT[kind]}
                </span>
                <span className="buff-chip__delta">
                  {takenCount}/{list.length}
                </span>
              </span>

              {open && (
                <span className="buff-chip__details">
                  {list.map((s) => {
                    const isTaken = taken.has(s.id)
                    const dose = formatDose(s.dose, s.unit)
                    return (
                      <span key={s.id} className={isTaken ? 'buff-chip__name' : 'buff-chip__missed'}>
                        {isTaken ? '✓ ' : '· '}
                        {s.name}
                        {dose && ` · ${dose}`}
                        {!isTaken && ' — не принято'}
                      </span>
                    )
                  })}
                </span>
              )}

              {/* Полоска: какая доля списка этого вида закрыта за день */}
              <span
                className="buff-chip__bar"
                style={{ width: `${(takenCount / list.length) * 100}%` }}
                aria-hidden
              />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
