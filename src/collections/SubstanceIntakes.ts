import type { CollectionConfig } from 'payload'

/**
 * Отметка приёма: одна запись = вещество принято в этот день.
 * Нет записи — не принято. Дата — полночь UTC календарного дня (см. lib/substances).
 */
export const SubstanceIntakes: CollectionConfig = {
  slug: 'substance-intakes',
  admin: {
    useAsTitle: 'date',
    defaultColumns: ['substance', 'date', 'createdAt'],
  },
  fields: [
    {
      name: 'substance',
      type: 'relationship',
      relationTo: 'substances',
      required: true,
      index: true,
      label: 'Вещество',
    },
    {
      name: 'date',
      type: 'date',
      required: true,
      index: true,
      label: 'День приёма',
      admin: {
        date: {
          pickerAppearance: 'dayOnly',
        },
      },
    },
  ],
}
