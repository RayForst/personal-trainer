import type { CollectionConfig } from 'payload'

/**
 * Программа подготовки: путь к цели через уровни упражнений.
 *
 * Программа → этапы (стартовый тест и уровни) → позиции (упражнение из
 * справочника + целевой объём). Факт выполнения в программе НЕ хранится:
 * он вычисляется из реальных тренировок (`workouts.exercises[]` со связью
 * на справочник) — см. src/lib/programs.ts. Вручную хранятся только
 * отметки «зачтено руками» и допуск к этапу.
 */
export const Programs: CollectionConfig = {
  slug: 'programs',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'goal', 'sessionsRequired', 'updatedAt'],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      label: 'Название программы',
    },
    {
      name: 'goal',
      type: 'relationship',
      relationTo: 'goals',
      label: 'Цель, к которой ведёт программа',
    },
    {
      name: 'description',
      type: 'textarea',
      label: 'Описание',
    },
    {
      name: 'finalGoal',
      type: 'textarea',
      label: 'Конечная цель (чем заканчивается программа)',
    },
    {
      name: 'sessionsRequired',
      type: 'number',
      required: true,
      defaultValue: 1,
      min: 1,
      max: 10,
      label: 'Зачёт: в скольких тренировках нужно выполнить целевой объём',
    },
    {
      name: 'stages',
      type: 'array',
      label: 'Этапы',
      labels: { singular: 'Этап', plural: 'Этапы' },
      fields: [
        {
          name: 'kind',
          type: 'select',
          required: true,
          defaultValue: 'level',
          label: 'Тип этапа',
          options: [
            { label: 'Уровень (открывается после предыдущего)', value: 'level' },
            { label: 'Тест (ориентиры, не блокирует уровни)', value: 'test' },
          ],
        },
        {
          name: 'title',
          type: 'text',
          required: true,
          label: 'Название',
        },
        {
          name: 'description',
          type: 'textarea',
          label: 'Задача этапа',
        },
        {
          name: 'frequency',
          type: 'text',
          label: 'Частота',
          admin: { description: 'Например: 15 минут ежедневно' },
        },
        {
          name: 'cautions',
          type: 'textarea',
          label: 'Предостережения',
        },
        {
          name: 'gate',
          type: 'text',
          label: 'Допуск (условие, которое подтверждается вручную)',
          admin: { description: 'Если задано — уровень закрыт, пока допуск не отмечен' },
        },
        {
          name: 'gateCleared',
          type: 'checkbox',
          defaultValue: false,
          label: 'Допуск получен',
        },
        {
          name: 'items',
          type: 'array',
          label: 'Упражнения этапа',
          labels: { singular: 'Упражнение', plural: 'Упражнения' },
          fields: [
            {
              name: 'exercise',
              type: 'relationship',
              relationTo: 'exercises',
              required: true,
              label: 'Упражнение из справочника',
            },
            {
              // Как упражнение названо в плане, если отличается от справочника
              name: 'label',
              type: 'text',
              label: 'Название в программе (если отличается)',
            },
            {
              type: 'row',
              fields: [
                { name: 'sets', type: 'number', min: 1, label: 'Подходы' },
                { name: 'reps', type: 'number', min: 1, label: 'Повторы (минимум)' },
                { name: 'repsMax', type: 'number', min: 1, label: 'Повторы (верх)' },
              ],
            },
            {
              type: 'row',
              fields: [
                { name: 'seconds', type: 'number', min: 1, label: 'Секунды (минимум)' },
                { name: 'secondsMax', type: 'number', min: 1, label: 'Секунды (верх)' },
                { name: 'meters', type: 'number', min: 1, label: 'Метры' },
                { name: 'weight', type: 'number', min: 0, label: 'Вес, кг (минимум, для силовых)' },
              ],
            },
            {
              // Только подпись: один записанный подход = обе стороны
              name: 'each',
              type: 'select',
              label: 'Объём указан…',
              options: [
                { label: 'на каждую ногу', value: 'leg' },
                { label: 'в каждую сторону', value: 'direction' },
              ],
            },
            {
              name: 'difficulty',
              type: 'number',
              min: 1,
              max: 5,
              label: 'Сложность (1–5)',
            },
            {
              name: 'develops',
              type: 'text',
              label: 'Что развивает',
            },
            {
              name: 'doneManually',
              type: 'checkbox',
              defaultValue: false,
              label: 'Зачтено вручную',
            },
          ],
        },
      ],
    },
  ],
}
