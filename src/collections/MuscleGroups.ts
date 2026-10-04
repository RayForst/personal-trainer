import type { CollectionConfig } from 'payload'

export const MuscleGroups: CollectionConfig = {
  slug: 'muscle-groups',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'order', 'createdAt'],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Название группы мышц',
    },
    {
      name: 'order',
      type: 'number',
      label: 'Порядок сортировки',
      defaultValue: 0,
      admin: {
        description: 'Меньшее число — выше в списке',
      },
    },
    {
      name: 'description',
      type: 'textarea',
      label: 'Описание (опционально)',
    },
  ],
}
