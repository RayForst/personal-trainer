'use client'

import React, { useEffect } from 'react'
import AddWorkoutForm from './AddWorkoutForm'
import type { Workout } from '@/payload-types'

interface AddWorkoutModalProps {
  templates: Workout[]
  /** Дата по умолчанию в форме (YYYY-MM-DD) */
  initialDate?: string
  onClose: () => void
  /** Тренировка/пропуск/цель сохранены (модалку закрывает вызывающий) */
  onSuccess: () => void
}

/** Модалка «Добавить тренировку» — общая для Истории и главного экрана «Тело» */
export default function AddWorkoutModal({
  templates,
  initialDate,
  onClose,
  onSuccess,
}: AddWorkoutModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="add-workout-modal-overlay fixed inset-0 bg-black/45 z-[1000] flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-workout-modal-title"
    >
      <div
        className="add-workout-modal bg-white rounded-xl shadow-2xl w-full max-w-[1080px] max-h-[calc(100vh-2rem)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center py-5 px-6 border-b border-gray-200 shrink-0">
          <h2 id="add-workout-modal-title" className="m-0 t-section-title">
            Добавить тренировку
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-none text-3xl leading-none text-gray-500 cursor-pointer p-2 -m-2 rounded hover:bg-gray-100 hover:text-gray-800 transition-colors"
            aria-label="Закрыть"
          >
            ×
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 min-h-0">
          <AddWorkoutForm templates={templates} initialDate={initialDate} onSuccess={onSuccess} />
        </div>
      </div>
    </div>
  )
}
