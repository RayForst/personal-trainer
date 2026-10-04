'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { X, Link2, Unlink } from 'lucide-react'
import { showToast } from '@/lib/toast'
import { EXERCISE_TYPE_SHORT, type ExerciseType } from '@/lib/exercises'

/**
 * Модалка «Привязать историю»: список старых (строковых) названий упражнений
 * из тренировок с количеством записей. Отмечаешь, какие из них — это данное
 * упражнение справочника, жмёшь «Привязать» → все записи получают связь.
 */

interface LegacyName {
  name: string
  count: number
  linked: boolean
  lastDate: string
  /** Преобладающий тип у старых записей с этим названием */
  type: ExerciseType
  /** Тип записей не совпадает с типом упражнения справочника */
  typeMismatch: boolean
}

const TYPE_LABEL = EXERCISE_TYPE_SHORT

/** Какие данные лежат в подходах данного типа — для текста предупреждения */
const TYPE_DATA: Record<ExerciseType, string> = {
  strength: 'вес/повторения',
  cardio: 'время/дистанция',
  technique: 'повторы/время раунда',
  lfk: 'повторы/удержание',
}

interface LinkHistoryModalProps {
  exerciseId: string
  exerciseName: string
  onClose: () => void
  /** После успешной привязки/отвязки */
  onChanged?: () => void
}

export default function LinkHistoryModal({
  exerciseId,
  exerciseName,
  onClose,
  onChanged,
}: LinkHistoryModalProps) {
  const [items, setItems] = useState<LegacyName[]>([])
  const [targetType, setTargetType] = useState<ExerciseType | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/exercises/${exerciseId}/link-history`)
      const data = res.ok ? await res.json() : { names: [] }
      const names: LegacyName[] = data.names || []
      setItems(names)
      setTargetType(data.targetType || null)
      // Уже привязанные — отмечены
      setChecked(new Set(names.filter((n) => n.linked).map((n) => n.name)))
    } catch {
      showToast.error('Не удалось загрузить историю')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const q = filter.trim().toLowerCase()
  const visible = useMemo(
    () => (q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items),
    [items, q],
  )

  // Автоподсказка: названия, похожие на упражнение — вверх
  const suggested = useMemo(() => {
    const target = exerciseName.trim().toLowerCase()
    return new Set(
      items
        .filter((i) => {
          const n = i.name.toLowerCase()
          return n === target || n.includes(target) || target.includes(n)
        })
        .map((i) => i.name),
    )
  }, [items, exerciseName])

  const toggle = (name: string) =>
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  const linkedNow = new Set(items.filter((i) => i.linked).map((i) => i.name))
  const toLink = [...checked].filter((n) => !linkedNow.has(n))
  const toUnlink = [...linkedNow].filter((n) => !checked.has(n))
  const dirty = toLink.length > 0 || toUnlink.length > 0

  // Отмечены записи с типом, отличным от типа упражнения → предупреждаем
  const mismatchedChecked = items.filter((i) => checked.has(i.name) && i.typeMismatch)
  const mismatchCount = mismatchedChecked.reduce((s, i) => s + i.count, 0)

  const apply = async () => {
    setSaving(true)
    try {
      let linkedEntries = 0
      let unlinkedEntries = 0
      if (toLink.length) {
        const r = await fetch(`/api/exercises/${exerciseId}/link-history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ names: toLink }),
        })
        if (!r.ok) throw new Error('link failed')
        linkedEntries = (await r.json()).touchedEntries || 0
      }
      if (toUnlink.length) {
        const r = await fetch(`/api/exercises/${exerciseId}/link-history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ names: toUnlink, unlink: true }),
        })
        if (!r.ok) throw new Error('unlink failed')
        unlinkedEntries = (await r.json()).touchedEntries || 0
      }
      const parts = []
      if (linkedEntries) parts.push(`привязано ${linkedEntries}`)
      if (unlinkedEntries) parts.push(`отвязано ${unlinkedEntries}`)
      showToast.success(`История обновлена: ${parts.join(', ')}`)
      onChanged?.()
      await load()
    } catch {
      showToast.error('Не удалось обновить привязку')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-[1000] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white rounded-t-xl sm:rounded-xl w-full max-w-[560px] max-h-[92dvh] sm:max-h-[85vh] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-start gap-3 p-4 sm:p-5 border-b border-gray-200 shrink-0">
          <div className="min-w-0">
            <h2 className="m-0 t-section-title">Привязать историю</h2>
            <p className="m-0 mt-1 text-sm text-gray-500 truncate">
              → <span className="text-gray-800">{exerciseName}</span>
              {targetType && (
                <span className={`term-tag term-tag--${targetType} ml-2 align-middle`}>
                  {TYPE_LABEL[targetType]}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-none text-gray-500 cursor-pointer p-1 rounded hover:bg-gray-100 hover:text-gray-800"
            aria-label="Закрыть"
          >
            <X size={22} />
          </button>
        </div>

        <div className="p-3 sm:p-4 border-b border-gray-100 shrink-0">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Фильтр по названию…"
            className="w-full py-2 px-3 border border-gray-200 rounded-md text-base"
          />
          <p className="m-0 mt-2 text-xs text-gray-500">
            Отметь старые названия из тренировок, которые на самом деле — это упражнение.
            Похожие подсвечены.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto min-h-0">
          {loading ? (
            <div className="p-6 text-center text-gray-500">Загрузка…</div>
          ) : visible.length === 0 ? (
            <div className="p-6 text-center text-gray-500">
              {items.length === 0
                ? 'Непривязанных записей в тренировках нет.'
                : 'Ничего не найдено по фильтру.'}
            </div>
          ) : (
            <ul className="m-0 p-0 list-none">
              {visible.map((item) => {
                const isChecked = checked.has(item.name)
                const isSuggested = suggested.has(item.name)
                return (
                  <li key={item.name} className="border-b border-gray-100 last:border-b-0">
                    <label
                      className={`flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50 ${
                        isSuggested ? 'bg-green-50/50' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggle(item.name)}
                        className="w-5 h-5 shrink-0"
                      />
                      <span className="flex-1 min-w-0">
                        <span className="block text-gray-800 truncate">
                          {item.name}
                          {item.linked && (
                            <span className="ml-2 text-[10px] uppercase tracking-widest text-gray-500">
                              привязано
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-gray-500">
                          {item.count} зап. · посл. {item.lastDate} ·{' '}
                          <span className={item.typeMismatch ? 'text-red-500 font-semibold' : ''}>
                            {TYPE_LABEL[item.type]}
                            {item.typeMismatch && ' ≠'}
                          </span>
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {mismatchCount > 0 && targetType && (
          <div
            className="px-4 py-2.5 border-t border-gray-200 text-xs text-red-500 shrink-0"
            style={{ background: 'rgba(255, 91, 76, 0.08)' }}
          >
            ⚠ У {mismatchCount} отмеченных записей тип отличается от типа упражнения (
            <b>{TYPE_LABEL[targetType]}</b>: {TYPE_DATA[targetType]}). Они лягут на график, но
            их данные не совпадут с метриками. Если ошибка в справочнике — сначала поправь тип
            упражнения (✎).
          </div>
        )}

        <div className="flex items-center justify-between gap-3 p-3 sm:p-4 border-t border-gray-200 shrink-0">
          <span className="text-xs text-gray-500">
            {toLink.length > 0 && (
              <span className="inline-flex items-center gap-1 mr-3">
                <Link2 size={14} /> +{toLink.length}
              </span>
            )}
            {toUnlink.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <Unlink size={14} /> −{toUnlink.length}
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 border border-gray-300 rounded-md text-sm font-medium text-gray-600 bg-transparent cursor-pointer hover:bg-gray-100"
            >
              Закрыть
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!dirty || saving}
              className="py-2 px-4 rounded-md text-sm font-semibold bg-green-600 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:bg-green-700"
            >
              {saving ? 'Применяю…' : 'Применить'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
