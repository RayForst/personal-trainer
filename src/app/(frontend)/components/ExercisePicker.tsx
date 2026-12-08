'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { Exercise } from '@/payload-types'
import { showToast } from '@/lib/toast'
import { EXERCISE_TYPE_SHORT, type ExerciseType } from '@/lib/exercises'

/**
 * Комбобокс выбора упражнения из справочника с созданием на лету.
 *
 * Поведение:
 *  - печатаешь → фильтруются упражнения справочника
 *  - выбор → onSelect(exercise): родитель подставляет name/type/id
 *  - нет совпадений → пункт «Создать «…» в справочнике» → POST /api/exercises
 *  - можно оставить свободный текст (legacy-режим): onSelect не зовётся,
 *    onNameChange отдаёт строку как есть, связь = null
 */

interface ExercisePickerProps {
  /** Текущее название (снимок в тренировке) */
  value: string
  /** id упражнения из справочника, если привязано */
  exerciseId?: string | null
  onNameChange: (name: string) => void
  /** Выбрано/создано упражнение справочника */
  onSelect: (exercise: Exercise) => void
  /** Пользователь отвязал от справочника (стёр/переписал название) */
  onUnlink?: () => void
  /**
   * Тип, выбранный в строке упражнения СЕЙЧАС — с ним создаётся новая запись
   * справочника (иначе «Техника» превращалась бы в «Силовое» при создании на лету)
   */
  currentType?: ExerciseType
  placeholder?: string
  required?: boolean
  className?: string
}

/** Кэш справочника на уровне модуля — не дёргаем API на каждый инпут */
let catalogCache: Exercise[] | null = null
let catalogPromise: Promise<Exercise[]> | null = null

async function loadCatalog(force = false): Promise<Exercise[]> {
  if (catalogCache && !force) return catalogCache
  if (catalogPromise && !force) return catalogPromise
  catalogPromise = fetch('/api/exercises')
    .then((r) => (r.ok ? r.json() : { docs: [] }))
    .then((data) => {
      catalogCache = (data.docs || []) as Exercise[]
      return catalogCache
    })
    .catch(() => {
      catalogCache = catalogCache || []
      return catalogCache
    })
  return catalogPromise
}

/** Сбросить кэш (после создания/редактирования на странице Упражнений) */
export function invalidateExerciseCatalog() {
  catalogCache = null
  catalogPromise = null
}

export default function ExercisePicker({
  value,
  exerciseId,
  onNameChange,
  onSelect,
  onUnlink,
  currentType = 'strength',
  placeholder = 'Название упражнения',
  required,
  className = '',
}: ExercisePickerProps) {
  const [catalog, setCatalog] = useState<Exercise[]>(catalogCache || [])
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    loadCatalog().then(setCatalog)
  }, [])

  // Закрытие по клику вне
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [open])

  const query = value.trim().toLowerCase()
  const matches = useMemo(() => {
    // Без запроса показываем весь справочник (список прокручивается)
    if (!query) return catalog
    return catalog.filter((e) => e.name.toLowerCase().includes(query)).slice(0, 50)
  }, [catalog, query])

  const exactMatch = useMemo(
    () => catalog.find((e) => e.name.trim().toLowerCase() === query),
    [catalog, query],
  )
  const canCreate = query.length > 0 && !exactMatch && !creating

  // Список опций: совпадения + (опционально) «создать»
  const options: Array<{ kind: 'pick'; ex: Exercise } | { kind: 'create' }> = [
    ...matches.map((ex) => ({ kind: 'pick' as const, ex })),
    ...(canCreate ? [{ kind: 'create' as const }] : []),
  ]

  useEffect(() => {
    setActiveIdx(0)
  }, [query, open])

  const pick = (ex: Exercise) => {
    onSelect(ex)
    setOpen(false)
  }

  const create = async () => {
    const name = value.trim()
    if (!name) return
    setCreating(true)
    try {
      const res = await fetch('/api/exercises', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, exerciseType: currentType }),
      })
      if (!res.ok) throw new Error('create failed')
      const ex = (await res.json()) as Exercise
      const fresh = await loadCatalog(true)
      setCatalog(fresh)
      showToast.success(`«${ex.name}» добавлено в справочник`)
      pick(ex)
    } catch {
      showToast.error('Не удалось создать упражнение')
    } finally {
      setCreating(false)
    }
  }

  const activate = (i: number) => {
    const opt = options[i]
    if (!opt) return
    if (opt.kind === 'pick') pick(opt.ex)
    else create()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true)
      return
    }
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => Math.min(i + 1, options.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      if (options.length) {
        e.preventDefault()
        activate(activeIdx)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const linked = !!exerciseId
  const linkedName = linked ? catalog.find((e) => e.id === exerciseId)?.name : undefined

  return (
    <div ref={rootRef} className={`exercise-picker ${className}`}>
      <div className="exercise-picker-field">
        <input
          type="text"
          value={value}
          placeholder={placeholder}
          required={required}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value
            onNameChange(next)
            // Переписали название привязанного упражнения → отвязываем
            if (linked && linkedName && next.trim() !== linkedName.trim()) onUnlink?.()
            setOpen(true)
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
        />
        {linked && (
          <span className="exercise-picker-badge" title="Привязано к справочнику">
            ✓
          </span>
        )}
      </div>

      {open && options.length > 0 && (
        <ul className="exercise-picker-list" role="listbox">
          {options.map((opt, i) =>
            opt.kind === 'pick' ? (
              <li
                key={opt.ex.id}
                role="option"
                aria-selected={i === activeIdx}
                className={`exercise-picker-item ${i === activeIdx ? 'is-active' : ''} ${
                  opt.ex.id === exerciseId ? 'is-linked' : ''
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(opt.ex)}
              >
                <span className="exercise-picker-name">{opt.ex.name}</span>
                <span className="exercise-picker-type">
                  {EXERCISE_TYPE_SHORT[opt.ex.exerciseType] ?? opt.ex.exerciseType}
                </span>
              </li>
            ) : (
              <li
                key="__create"
                role="option"
                aria-selected={i === activeIdx}
                className={`exercise-picker-item exercise-picker-create ${
                  i === activeIdx ? 'is-active' : ''
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={create}
              >
                {creating ? 'Создаю…' : `+ Создать «${value.trim()}» в справочнике`}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  )
}
