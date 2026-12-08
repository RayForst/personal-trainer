'use client'

import React, { useState } from 'react'
import { motion } from 'framer-motion'
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd'
import {
  Pencil,
  Copy,
  Trash2,
  Save,
  X,
  Loader2,
  Clock,
  ChevronRight,
  ChevronDown,
} from 'lucide-react'
import type { Workout, Exercise } from '@/payload-types'
import { showToast } from '@/lib/toast'
import {
  getExerciseRefId,
  displayExerciseName,
  exerciseGroupKey,
  EXERCISE_TYPES,
  type ExerciseType,
} from '@/lib/exercises'
import { confirmAction } from '@/app/(frontend)/components/ConfirmDialog'
import ExercisePicker from '@/app/(frontend)/components/ExercisePicker'
import CopyWorkoutModal from './CopyWorkoutModal'
import { BUFF_STAT_LABEL, type SessionTrend } from '@/lib/buffs'
import { exerciseXp } from '@/lib/character'

interface EditableWorkoutCardProps {
  workout: Workout
  onDelete: (workoutId: string) => void
  onUpdate: (workoutId: string, updatedWorkout: Workout) => void
  onCopy?: (newWorkout: Workout) => void
  /** Динамика упражнений дня относительно прошлого раза (ключ — exerciseGroupKey) */
  trends?: Map<string, SessionTrend>
}

export default function EditableWorkoutCard({
  workout,
  onDelete,
  onUpdate,
  onCopy,
  trends,
}: EditableWorkoutCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [editedWorkout, setEditedWorkout] = useState(workout)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false)
  const [isCopying, setIsCopying] = useState(false)

  // Заметки к подходу нужны редко — по умолчанию свёрнуты, раскрываются
  // кнопкой. Ключ: `${индекс упражнения}:${индекс подхода}`.
  const [openNotes, setOpenNotes] = useState<Set<string>>(new Set())
  const toggleNotes = (exerciseIndex: number, setIndex: number) =>
    setOpenNotes((prev) => {
      const key = `${exerciseIndex}:${setIndex}`
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const hasExpandableContent =
    (editedWorkout.exercises?.length ?? 0) > 0 || !!editedWorkout.notes

  // Функция для расчета тоннажа упражнения
  const calculateExerciseTonnage = (exercise: any) => {
    if (exercise.exerciseType !== 'strength') return 0

    let totalTonnage = 0
    exercise.sets?.forEach((set: any) => {
      if (set.reps && set.weight) {
        const reps = parseInt(set.reps) || 0
        const weight = parseFloat(set.weight) || 0
        totalTonnage += reps * weight
      }
    })

    return Math.round(totalTonnage * 100) / 100
  }

  // Функция для форматирования времени в hh:mm:ss
  const formatDuration = (duration: string | null | undefined): string => {
    if (!duration) return ''

    const durationStr = duration.trim()
    let totalSeconds = 0

    if (durationStr.includes(':')) {
      // Формат "мм:сс" или "чч:мм:сс"
      const parts = durationStr.split(':').map(Number)
      if (parts.length === 2) {
        // мм:сс
        totalSeconds = parts[0] * 60 + (parts[1] || 0)
      } else if (parts.length === 3) {
        // чч:мм:сс
        totalSeconds = parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0)
      }
    } else {
      // Просто число - определяем формат по значению
      const num = parseFloat(durationStr)
      if (!isNaN(num)) {
        if (num <= 300) {
          // Секунды
          totalSeconds = Math.round(num)
        } else {
          // Минуты -> секунды
          totalSeconds = Math.round(num * 60)
        }
      }
    }

    if (totalSeconds === 0) return ''

    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60

    if (hours > 0) {
      return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    } else {
      return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    }
  }

  const handleDragEnd = (result: any) => {
    if (!result.destination) return

    const newExercises = Array.from(editedWorkout.exercises || [])
    const [reorderedExercise] = newExercises.splice(result.source.index, 1)
    newExercises.splice(result.destination.index, 0, reorderedExercise)

    const updatedWorkout = {
      ...editedWorkout,
      exercises: newExercises,
    }

    setEditedWorkout(updatedWorkout)
    onUpdate(workout.id, updatedWorkout)
  }

  const handleDelete = async () => {
    const confirmed = await confirmAction('Вы уверены, что хотите удалить эту тренировку?')
    if (!confirmed) return

    setIsDeleting(true)
    try {
      const response = await fetch(`/api/workouts/${workout.id}`, {
        method: 'DELETE',
      })

      if (response.status === 401) {
        window.location.href = '/login'
        return
      }

      if (response.ok) {
        showToast.success('Тренировка успешно удалена')
        onDelete(workout.id)
      } else {
        showToast.error('Ошибка при удалении тренировки')
      }
    } catch (error) {
      console.error('Error deleting workout:', error)
      showToast.error('Ошибка при удалении тренировки')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleSave = async () => {
    try {
      const response = await fetch(`/api/workouts/${workout.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(editedWorkout),
      })

      if (response.status === 401) {
        window.location.href = '/login'
        return
      }

      if (response.ok) {
        setIsEditing(false)
        showToast.success('Тренировка обновлена!')
      } else {
        showToast.error('Ошибка при обновлении тренировки')
      }
    } catch (error) {
      console.error('Error updating workout:', error)
      showToast.error('Ошибка при обновлении тренировки')
    }
  }

  const handleCancel = () => {
    setEditedWorkout(workout)
    setIsEditing(false)
  }

  const handleCopyToDate = async (targetDate: string) => {
    setIsCopying(true)
    try {
      const body = {
        name: editedWorkout.name,
        date: targetDate,
        exercises: (editedWorkout.exercises || []).map((ex) => ({
          exercise: getExerciseRefId(ex.exercise),
          name: ex.name,
          exerciseType: ex.exerciseType || 'strength',
          sets: (ex.sets || []).map((set) => ({
            reps: set.reps ?? '',
            weight: set.weight ?? '',
            duration: set.duration ?? '',
            distance: set.distance ?? '',
            notes: set.notes ?? '',
          })),
        })),
        duration: editedWorkout.duration ?? undefined,
        notes: editedWorkout.notes ?? undefined,
      }

      const response = await fetch('/api/workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (response.status === 401) {
        window.location.href = '/login'
        return
      }

      if (!response.ok) {
        showToast.error('Ошибка при копировании тренировки')
        return
      }

      const newWorkout = (await response.json()) as Workout
      showToast.success('Тренировка скопирована!')
      setIsCopyModalOpen(false)
      onCopy?.(newWorkout)
    } catch (error) {
      console.error('Error copying workout:', error)
      showToast.error('Ошибка при копировании тренировки')
    } finally {
      setIsCopying(false)
    }
  }

  const addExercise = () => {
    const newExercise = {
      exercise: null,
      name: '',
      exerciseType: 'strength' as const,
      sets: [{ reps: '', weight: '', duration: '', distance: '', notes: '' }],
    }

    setEditedWorkout({
      ...editedWorkout,
      exercises: [...(editedWorkout.exercises || []), newExercise],
    })
  }

  const removeExercise = (exerciseIndex: number) => {
    const newExercises = (editedWorkout.exercises || []).filter(
      (_, index) => index !== exerciseIndex,
    )
    setEditedWorkout({
      ...editedWorkout,
      exercises: newExercises,
    })
  }

  const updateExercise = (exerciseIndex: number, field: string, value: any) => {
    const newExercises = [...(editedWorkout.exercises || [])]
    newExercises[exerciseIndex] = {
      ...newExercises[exerciseIndex],
      [field]: value,
    }
    setEditedWorkout({
      ...editedWorkout,
      exercises: newExercises,
    })
  }

  /** Выбрано упражнение справочника: id + имя + тип одним махом */
  const selectCatalogExercise = (exerciseIndex: number, ex: Exercise) => {
    const newExercises = [...(editedWorkout.exercises || [])]
    newExercises[exerciseIndex] = {
      ...newExercises[exerciseIndex],
      exercise: ex.id,
      name: ex.name,
      exerciseType: (ex.exerciseType || 'strength') as ExerciseType,
    }
    setEditedWorkout({ ...editedWorkout, exercises: newExercises })
  }

  const addSet = (exerciseIndex: number) => {
    const newExercises = [...(editedWorkout.exercises || [])]
    const exercise = newExercises[exerciseIndex]
    if (!exercise.sets) {
      exercise.sets = []
    }
    exercise.sets.push({
      reps: '',
      weight: '',
      duration: '',
      distance: '',
      notes: '',
    })
    setEditedWorkout({
      ...editedWorkout,
      exercises: newExercises,
    })
  }

  const removeSet = (exerciseIndex: number, setIndex: number) => {
    const newExercises = [...(editedWorkout.exercises || [])]
    const exercise = newExercises[exerciseIndex]
    if (exercise.sets) {
      exercise.sets = exercise.sets.filter((_, index) => index !== setIndex)
    }
    setEditedWorkout({
      ...editedWorkout,
      exercises: newExercises,
    })
  }

  const updateSet = (exerciseIndex: number, setIndex: number, field: string, value: string) => {
    const newExercises = [...(editedWorkout.exercises || [])]
    const exercise = newExercises[exerciseIndex]
    if (!exercise?.sets?.[setIndex]) return

    const nextSets = exercise.sets.map((set, j) =>
      j === setIndex ? { ...set, [field]: value } : set,
    )
    newExercises[exerciseIndex] = { ...exercise, sets: nextSets }
    setEditedWorkout({
      ...editedWorkout,
      exercises: newExercises,
    })
  }

  /**
   * Заполнить поле значением из строки setIndex:
   *  - direction 'down' — во все подходы ниже (обычный случай: вес одинаков)
   *  - direction 'up'   — во все подходы выше (дроп-сет: вес тает к концу,
   *                       удобно заполнить с последней строки вверх)
   */
  const fillSetField = (
    exerciseIndex: number,
    setIndex: number,
    field: 'reps' | 'weight' | 'duration' | 'distance',
    direction: 'down' | 'up',
  ) => {
    const newExercises = [...(editedWorkout.exercises || [])]
    const exercise = newExercises[exerciseIndex]
    if (!exercise?.sets?.length) return

    const value = (exercise.sets[setIndex] as Record<string, any>)?.[field] ?? ''
    const nextSets = exercise.sets.map((set, j) => {
      const inRange = direction === 'down' ? j > setIndex : j < setIndex
      return inRange ? { ...set, [field]: value } : set
    })

    newExercises[exerciseIndex] = { ...exercise, sets: nextSets }
    setEditedWorkout({ ...editedWorkout, exercises: newExercises })
  }

  const isCollapsed = !isEditing && !isExpanded && hasExpandableContent

  return (
    <div
      className={`workout-card !px-0 ${!isEditing ? `!pt-1 ${isCollapsed ? '!pb-1' : '!pb-2'}` : ''}`}
    >
      <div className={`workout-header ${isCollapsed ? '!mb-0 !pb-0' : ''}`}>
        {!isEditing && hasExpandableContent ? (
          <button
            type="button"
            className="flex items-center gap-2 flex-1 min-w-0 p-0 m-0 border-0 bg-transparent cursor-pointer text-left font-inherit hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 focus-visible:outline-offset-2 focus-visible:rounded-sm"
            onClick={() => setIsExpanded((e) => !e)}
            aria-expanded={isExpanded}
          >
            <span className="workout-toggle-icon shrink-0 inline-flex items-center justify-center" aria-hidden>
              {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
            <h2 className="t-subtle-title">{editedWorkout.name}</h2>
          </button>
        ) : (
          <h2 className="t-subtle-title">{editedWorkout.name}</h2>
        )}
        <div className="flex flex-col items-start gap-2 md:flex-row md:items-center md:gap-4">
          {workout.duration && (
            <span className="inline-flex items-center gap-1.5 bg-gray-200 text-gray-600 px-2.5 py-1.5 rounded-full text-sm font-medium">
              <Clock size={14} strokeWidth={2} aria-hidden />
              <span>{workout.duration} мин</span>
            </span>
          )}
          {!isEditing ? (
            <div className="flex gap-2">
              <button
                onClick={() => setIsEditing(true)}
                className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-blue-600 hover:bg-blue-50 hover:border-blue-100 transition-colors"
                title="Редактировать"
              >
                <Pencil size={18} strokeWidth={2} aria-hidden />
              </button>
              <button
                onClick={() => setIsCopyModalOpen(true)}
                className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-cyan-500 hover:bg-cyan-50 hover:border-cyan-100 transition-colors"
                title="Скопировать на другую дату"
              >
                <Copy size={18} strokeWidth={2} aria-hidden />
              </button>
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-red-500 hover:bg-red-50 hover:border-red-100 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors"
                title={isDeleting ? 'Удаление...' : 'Удалить'}
              >
                {isDeleting ? (
                  <Loader2 size={18} strokeWidth={2} className="animate-spin" aria-hidden />
                ) : (
                  <Trash2 size={18} strokeWidth={2} aria-hidden />
                )}
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button onClick={handleSave} className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-green-600 hover:bg-green-50 hover:border-green-100 transition-colors" title="Сохранить">
                <Save size={18} strokeWidth={2} aria-hidden />
              </button>
              <button onClick={handleCancel} className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-gray-500 hover:bg-gray-200 hover:border-gray-300 transition-colors" title="Отмена">
                <X size={18} strokeWidth={2} aria-hidden />
              </button>
            </div>
          )}
        </div>
      </div>

      {isEditing ? (
        <div className="mt-4">
          <div className="workout-edit-fields">
            <div className="form-group flex flex-col gap-2">
              <label htmlFor="workout-name">Название тренировки:</label>
              <input
                id="workout-name"
                type="text"
                value={editedWorkout.name}
                onChange={(e) => setEditedWorkout({ ...editedWorkout, name: e.target.value })}
                className="workout-name-input"
                placeholder="Название тренировки"
              />
            </div>
            <div className="form-group flex flex-col gap-2">
              <label htmlFor="workout-date">Дата тренировки:</label>
              <input
                id="workout-date"
                type="date"
                value={new Date(editedWorkout.date).toISOString().split('T')[0]}
                onChange={(e) => setEditedWorkout({ ...editedWorkout, date: e.target.value })}
                className="workout-date-input"
              />
            </div>
            {editedWorkout.isSkip && (
              <>
                <div className="form-group flex flex-col gap-2">
                  <label htmlFor="skip-end-date">Дата окончания пропуска (опционально):</label>
                  <input
                    id="skip-end-date"
                    type="date"
                    value={
                      editedWorkout.skipEndDate
                        ? new Date(editedWorkout.skipEndDate).toISOString().split('T')[0]
                        : ''
                    }
                    onChange={(e) =>
                      setEditedWorkout({
                        ...editedWorkout,
                        skipEndDate: e.target.value || null,
                      })
                    }
                    min={new Date(editedWorkout.date).toISOString().split('T')[0]}
                    className="workout-date-input"
                  />
                  <small className="block mt-1 text-sm text-[var(--color-text-muted)] italic">Оставьте пустым для пропуска одного дня</small>
                </div>
                <div className="form-group flex flex-col gap-2">
                  <label htmlFor="skip-reason">Причина пропуска:</label>
                  <select
                    id="skip-reason"
                    value={editedWorkout.skipReason || ''}
                    onChange={(e) =>
                      setEditedWorkout({
                        ...editedWorkout,
                        skipReason:
                          (e.target.value as
                            | 'injury'
                            | 'illness'
                            | 'gym-closed'
                            | 'natural-disaster'
                            | 'work'
                            | 'travel'
                            | 'family'
                            | 'lazy'
                            | 'other'
                            | null) || null,
                      })
                    }
                  >
                    <option value="">Выберите причину</option>
                    <option value="injury">Травма</option>
                    <option value="illness">Болезнь</option>
                    <option value="gym-closed">Закрытый зал</option>
                    <option value="natural-disaster">Стихийное бедствие</option>
                    <option value="work">Работа</option>
                    <option value="travel">Поездка</option>
                    <option value="family">Семейные дела</option>
                    <option value="lazy">Лень</option>
                    <option value="other">Другое</option>
                  </select>
                </div>
                {editedWorkout.skipReason === 'other' && (
                  <div className="form-group flex flex-col gap-2">
                    <label htmlFor="custom-reason">Укажите причину:</label>
                    <input
                      type="text"
                      id="custom-reason"
                      placeholder="Введите причину пропуска"
                      value={editedWorkout.customReason || ''}
                      onChange={(e) =>
                        setEditedWorkout({ ...editedWorkout, customReason: e.target.value || null })
                      }
                    />
                  </div>
                )}
                <div className="form-group flex flex-col gap-2">
                  <label>Цвет для отображения:</label>
                  <div className="color-options">
                    <label className="color-option">
                      <input
                        type="radio"
                        name={`skip-color-${workout.id}`}
                        value="blue"
                        className="m-0"
                        checked={editedWorkout.skipColor === 'blue'}
                        onChange={(e) =>
                          setEditedWorkout({
                            ...editedWorkout,
                            skipColor: e.target.value as any,
                          })
                        }
                      />
                      <span className="w-5 h-5 rounded border border-[var(--color-border-preview)] bg-[var(--color-primary)]"></span>
                      <span>Синий</span>
                    </label>
                    <label className="color-option">
                      <input
                        type="radio"
                        name={`skip-color-${workout.id}`}
                        value="red"
                        className="m-0"
                        checked={editedWorkout.skipColor === 'red'}
                        onChange={(e) =>
                          setEditedWorkout({
                            ...editedWorkout,
                            skipColor: e.target.value as any,
                          })
                        }
                      />
                      <span className="w-5 h-5 rounded border border-[var(--color-border-preview)] bg-[var(--color-danger)]"></span>
                      <span>Красный</span>
                    </label>
                    <label className="color-option">
                      <input
                        type="radio"
                        name={`skip-color-${workout.id}`}
                        value="orange"
                        className="m-0"
                        checked={editedWorkout.skipColor === 'orange'}
                        onChange={(e) =>
                          setEditedWorkout({
                            ...editedWorkout,
                            skipColor: e.target.value as any,
                          })
                        }
                      />
                      <span className="w-5 h-5 rounded border border-[var(--color-border-preview)] bg-[var(--color-warning)]"></span>
                      <span>Оранжевый</span>
                    </label>
                    <label className="color-option">
                      <input
                        type="radio"
                        name={`skip-color-${workout.id}`}
                        value="yellow"
                        className="m-0"
                        checked={editedWorkout.skipColor === 'yellow'}
                        onChange={(e) =>
                          setEditedWorkout({
                            ...editedWorkout,
                            skipColor: e.target.value as any,
                          })
                        }
                      />
                      <span className="w-5 h-5 rounded border border-[var(--color-border-preview)] bg-[var(--color-warning-light)]"></span>
                      <span>Желтый</span>
                    </label>
                  </div>
                </div>
                <div className="form-group flex flex-col gap-2">
                  <label htmlFor="skip-notes">Заметки:</label>
                  <textarea
                    id="skip-notes"
                    value={editedWorkout.notes || ''}
                    onChange={(e) =>
                      setEditedWorkout({ ...editedWorkout, notes: e.target.value || null })
                    }
                    rows={3}
                    placeholder="Дополнительные заметки о пропуске..."
                  />
                </div>
              </>
            )}
          </div>
          {!editedWorkout.isSkip && (
            <>
              <DragDropContext onDragEnd={handleDragEnd}>
                <Droppable droppableId="exercises">
                  {(provided) => (
                    <div
                      {...provided.droppableProps}
                      ref={provided.innerRef}
                      className="exercises-list"
                    >
                      {(editedWorkout.exercises || []).map((exercise, exerciseIndex) => (
                        <Draggable
                          key={exerciseIndex}
                          draggableId={`exercise-${exerciseIndex}`}
                          index={exerciseIndex}
                        >
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              {...provided.dragHandleProps}
                              className={`exercise ${snapshot.isDragging ? 'dragging' : ''}`}
                            >
                              <div className="exercise-header">
                                <span className="drag-handle">⋮⋮</span>
                                <ExercisePicker
                                  value={exercise.name}
                                  exerciseId={getExerciseRefId(exercise.exercise)}
                                  onNameChange={(name) =>
                                    updateExercise(exerciseIndex, 'name', name)
                                  }
                                  onSelect={(ex) => selectCatalogExercise(exerciseIndex, ex)}
                                  onUnlink={() => updateExercise(exerciseIndex, 'exercise', null)}
                                  currentType={exercise.exerciseType}
                                />
                                <button
                                  type="button"
                                  onClick={() => removeExercise(exerciseIndex)}
                                  className="remove-exercise-btn"
                                >
                                  ×
                                </button>
                              </div>

                              <div className="exercise-type">
                                <label>Тип упражнения:</label>
                                <div className="radio-group">
                                  {EXERCISE_TYPES.map((t) => (
                                    <label key={t.value} className="radio-label">
                                      <input
                                        type="radio"
                                        name={`exerciseType-${exerciseIndex}`}
                                        value={t.value}
                                        checked={exercise.exerciseType === t.value}
                                        onChange={(e) =>
                                          updateExercise(
                                            exerciseIndex,
                                            'exerciseType',
                                            e.target.value,
                                          )
                                        }
                                      />
                                      <span>{t.label}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>

                              <div className="sets">
                                {(exercise.sets || []).map((set, setIndex) => {
                                  const sets = exercise.sets || []
                                  // Последняя строка заполняет ВВЕРХ (дроп-сет: вес тает),
                                  // остальные — вниз
                                  const fillUp = sets.length > 1 && setIndex === sets.length - 1
                                  const dir: 'up' | 'down' = fillUp ? 'up' : 'down'
                                  const fillTitle = fillUp ? 'Заполнить вверх' : 'Заполнить вниз'
                                  const fillArrow = fillUp ? '↑' : '↓'
                                  const notesKey = `${exerciseIndex}:${setIndex}`
                                  const fillBtn = (
                                    field: 'reps' | 'weight' | 'duration' | 'distance',
                                  ) => (
                                    <button
                                      type="button"
                                      className="fill-down-btn"
                                      onClick={() =>
                                        fillSetField(exerciseIndex, setIndex, field, dir)
                                      }
                                      title={fillTitle}
                                      disabled={sets.length < 2}
                                    >
                                      <span aria-hidden>{fillArrow}</span>
                                    </button>
                                  )

                                  return (
                                  <div key={setIndex} className="set-row">
                                    <span className="set-number">
                                      <span className="set-num-word">Подход </span>
                                      {setIndex + 1}
                                      <span className="set-num-word">:</span>
                                    </span>

                                    {exercise.exerciseType === 'strength' ? (
                                      <>
                                        <div className="set-input-with-fill">
                                          <input
                                            type="text"
                                            inputMode="numeric"
                                            placeholder="Повторения"
                                            value={set.reps || ''}
                                            onChange={(e) =>
                                              updateSet(
                                                exerciseIndex,
                                                setIndex,
                                                'reps',
                                                e.target.value,
                                              )
                                            }
                                          />
                                          {fillBtn('reps')}
                                        </div>
                                        <div className="set-input-with-fill">
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Вес (кг)"
                                            value={set.weight || ''}
                                            onChange={(e) =>
                                              updateSet(
                                                exerciseIndex,
                                                setIndex,
                                                'weight',
                                                e.target.value,
                                              )
                                            }
                                          />
                                          {fillBtn('weight')}
                                        </div>
                                      </>
                                    ) : exercise.exerciseType === 'technique' || exercise.exerciseType === 'lfk' ? (
                                      <>
                                        <div className="set-input-with-fill">
                                          <input
                                            type="text"
                                            inputMode="numeric"
                                            placeholder={exercise.exerciseType === 'lfk' ? 'Повторы' : 'Повторы / удары'}
                                            value={set.reps || ''}
                                            onChange={(e) =>
                                              updateSet(
                                                exerciseIndex,
                                                setIndex,
                                                'reps',
                                                e.target.value,
                                              )
                                            }
                                          />
                                          {fillBtn('reps')}
                                        </div>
                                        <div className="set-input-with-fill">
                                          <input
                                            type="text"
                                            placeholder={
                                              exercise.exerciseType === 'lfk'
                                                ? 'Удержание (мин:сек)'
                                                : 'Раунд (мин:сек)'
                                            }
                                            value={set.duration || ''}
                                            onChange={(e) =>
                                              updateSet(
                                                exerciseIndex,
                                                setIndex,
                                                'duration',
                                                e.target.value,
                                              )
                                            }
                                          />
                                          {fillBtn('duration')}
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div className="set-input-with-fill">
                                          <input
                                            type="text"
                                            placeholder="Время (мин:сек)"
                                            value={set.duration || ''}
                                            onChange={(e) =>
                                              updateSet(
                                                exerciseIndex,
                                                setIndex,
                                                'duration',
                                                e.target.value,
                                              )
                                            }
                                          />
                                          {fillBtn('duration')}
                                        </div>
                                        <div className="set-input-with-fill">
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Дистанция (км)"
                                            value={set.distance || ''}
                                            onChange={(e) =>
                                              updateSet(
                                                exerciseIndex,
                                                setIndex,
                                                'distance',
                                                e.target.value,
                                              )
                                            }
                                          />
                                          {fillBtn('distance')}
                                        </div>
                                      </>
                                    )}

                                    <button
                                      type="button"
                                      className={`notes-toggle ${set.notes ? 'has-notes' : ''}`}
                                      onClick={() => toggleNotes(exerciseIndex, setIndex)}
                                      title={set.notes ? `Заметка: ${set.notes}` : 'Добавить заметку'}
                                      aria-label="Заметка к подходу"
                                    >
                                      ✎
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => removeSet(exerciseIndex, setIndex)}
                                      className="remove-set-btn"
                                    >
                                      ×
                                    </button>

                                    {(openNotes.has(notesKey) || set.notes) && (
                                      <input
                                        type="text"
                                        className="set-notes-input"
                                        placeholder="Заметка к подходу"
                                        autoFocus={openNotes.has(notesKey)}
                                        value={set.notes || ''}
                                        onChange={(e) =>
                                          updateSet(exerciseIndex, setIndex, 'notes', e.target.value)
                                        }
                                      />
                                    )}
                                  </div>
                                  )
                                })}

                                <button
                                  type="button"
                                  onClick={() => addSet(exerciseIndex)}
                                  className="add-set-btn"
                                >
                                  + Добавить подход
                                </button>
                              </div>
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </DragDropContext>

              <button type="button" onClick={addExercise} className="add-exercise-btn">
                + Добавить упражнение
              </button>
            </>
          )}
        </div>
      ) : hasExpandableContent ? (
        <motion.div
          initial={false}
          animate={{
            height: isExpanded ? 'auto' : 0,
            opacity: isExpanded ? 1 : 0,
          }}
          transition={{ duration: 0.25, ease: 'easeInOut' }}
          className="overflow-hidden"
        >
          {isExpanded && (editedWorkout.exercises?.length ?? 0) > 0 && (
            <div className="exercises">
              {(editedWorkout.exercises || []).map((exercise, exerciseIndex) => {
                const tonnage = calculateExerciseTonnage(exercise)
                const trend = trends?.get(exerciseGroupKey(exercise))
                const earned = exerciseXp(exercise)
                return (
                  <div
                    key={exerciseIndex}
                    className={`exercise ${trend ? `exercise--${trend.status}` : ''} ${trend?.isRecord ? 'exercise--record' : ''}`}
                  >
                    {earned && (
                      <span
                        className={`exercise-stat exercise-stat--${earned.stat}`}
                        title={`${BUFF_STAT_LABEL[earned.stat].full}: +${earned.xp} опыта`}
                      >
                        <b>{BUFF_STAT_LABEL[earned.stat].short}</b>+{earned.xp}
                      </span>
                    )}
                    <h3>{displayExerciseName(exercise)}</h3>
                    <div className="sets-compact">
                      {(exercise.sets || []).map((set, setIndex) => {
                        let setText = ''

                        if (exercise.exerciseType === 'strength') {
                          const parts: string[] = []
                          if (set.reps && set.weight) {
                            parts.push(`${set.reps}×${set.weight} кг`)
                          } else if (set.reps) {
                            parts.push(`${set.reps} повт.`)
                          } else if (set.weight) {
                            parts.push(`${set.weight} кг`)
                          }
                          setText = parts.join(' ')
                        } else if (
                          exercise.exerciseType === 'technique' ||
                          exercise.exerciseType === 'lfk'
                        ) {
                          // Техника / ЛФК: «50 × 3:00» (повторы × раунд/удержание)
                          const parts: string[] = []
                          if (set.reps) parts.push(`${set.reps}`)
                          const formattedDuration = formatDuration(set.duration)
                          if (formattedDuration) parts.push(formattedDuration)
                          setText = parts.join(' × ')
                        } else {
                          const parts: string[] = []
                          const formattedDuration = formatDuration(set.duration)
                          if (formattedDuration) parts.push(formattedDuration)
                          if (set.distance) parts.push(`${set.distance} км`)
                          setText = parts.join(' ')
                        }

                        if (set.notes) {
                          setText += ` (${set.notes})`
                        }

                        return setText ? (
                          <span key={setIndex} className="inline whitespace-nowrap">
                            {setText}
                            {setIndex < (exercise.sets?.length || 0) - 1 && (
                              <span className="set-sep" aria-hidden>·</span>
                            )}
                          </span>
                        ) : null
                      })}
                    </div>
                    {tonnage > 0 && (
                      <span className="exercise-tonnage">{tonnage.toLocaleString('ru-RU')} кг</span>
                    )}
                    {trend && (
                      <span className={`exercise-trend exercise-trend--${trend.status}`} title={trend.title}>
                        {trend.isRecord ? (
                          <>
                            <span className="exercise-trend-pr">РЕКОРД</span>
                            {trend.label}
                          </>
                        ) : trend.status === 'up' ? (
                          `▲ ${trend.label}`
                        ) : trend.status === 'down' ? (
                          `▼ ${trend.label}`
                        ) : (
                          trend.label
                        )}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {isExpanded && editedWorkout.notes && (
            <div className="workout-notes">
              <h4>Заметки:</h4>
              <p>{editedWorkout.notes}</p>
            </div>
          )}
        </motion.div>
      ) : null}

      <CopyWorkoutModal
        isOpen={isCopyModalOpen}
        onClose={() => setIsCopyModalOpen(false)}
        onSave={handleCopyToDate}
        isSaving={isCopying}
      />
    </div>
  )
}
