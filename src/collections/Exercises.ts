import type { CollectionConfig } from 'payload'

export const Exercises: CollectionConfig = {
  slug: 'exercises',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'exerciseType', 'muscleGroups', 'createdAt'],
  },
  hooks: {
    afterChange: [
      /**
       * Каскад переименования: у записей в тренировках `name` — снимок названия
       * на момент тренировки. Для ПРИВЯЗАННЫХ записей снимок должен следовать за
       * справочником, иначе после переименования упражнения в тренировках
       * остаётся старое имя. Хук на коллекции ловит любое переименование —
       * из нашего API, из админки Payload, из скриптов.
       */
      async ({ doc, previousDoc, operation, req }) => {
        if (operation !== 'update' || !previousDoc) return
        const nameChanged = doc.name !== previousDoc.name
        const typeChanged = doc.exerciseType !== previousDoc.exerciseType
        if (!nameChanged && !typeChanged) return

        const { docs } = await req.payload.find({
          collection: 'workouts',
          where: { 'exercises.exercise': { equals: doc.id } },
          limit: 5000,
          depth: 0,
          req,
        })

        for (const w of docs) {
          let changed = false
          const exercises = (w.exercises || []).map((ex) => {
            const ref = typeof ex.exercise === 'string' ? ex.exercise : ex.exercise?.id
            if (ref !== doc.id) return ex
            changed = true
            return {
              ...ex,
              name: nameChanged ? doc.name : ex.name,
              exerciseType: typeChanged ? doc.exerciseType : ex.exerciseType,
            }
          })
          if (changed) {
            await req.payload.update({
              collection: 'workouts',
              id: w.id,
              data: { exercises },
              depth: 0,
              req,
            })
          }
        }
      },
    ],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Название упражнения',
    },
    {
      name: 'exerciseType',
      type: 'select',
      required: true,
      label: 'Тип упражнения',
      options: [
        {
          label: 'Силовое (вес + повторения)',
          value: 'strength',
        },
        {
          label: 'Кардио (время)',
          value: 'cardio',
        },
        {
          label: 'Техника (повторы/удары + время раунда)',
          value: 'technique',
        },
        {
          label: 'ЛФК (повторы + удержание)',
          value: 'lfk',
        },
      ],
      defaultValue: 'strength',
    },
    {
      name: 'muscleGroups',
      type: 'array',
      label: 'Группы мышц (с примерным вкладом в %)',
      labels: {
        singular: 'Группа мышц',
        plural: 'Группы мышц',
      },
      fields: [
        {
          name: 'muscleGroup',
          type: 'relationship',
          relationTo: 'muscle-groups',
          required: true,
          label: 'Группа',
        },
        {
          name: 'contribution',
          type: 'number',
          required: true,
          label: 'Вклад (%)',
          min: 1,
          max: 100,
          admin: {
            description: 'Примерный вклад группы мышц в удержание/выполнение позиции',
          },
        },
      ],
    },
    {
      name: 'photos',
      type: 'upload',
      relationTo: 'media',
      hasMany: true,
      maxRows: 6,
      label: 'Фото упражнения',
      admin: {
        description: 'Первые три идут в миниатюру карточки',
      },
    },
    {
      name: 'description',
      type: 'textarea',
      label: 'Описание упражнения',
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Заметки',
    },
  ],
}
