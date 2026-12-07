import type { CollectionConfig } from 'payload'

/**
 * Справочник веществ: что оператор принимает — витамины, лекарства,
 * спортивные добавки. Запись — то, что глотаешь за раз (таблетка, капсула,
 * порция); если внутри комплекс, его начинка лежит в `components`.
 * Сами приёмы по дням лежат в `substance-intakes`.
 */
export const Substances: CollectionConfig = {
  slug: 'substances',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'kind', 'dose', 'unit', 'active'],
  },
  hooks: {
    afterDelete: [
      /**
       * Отметки приёма без вещества бессмысленны — убираем их вместе с ним.
       * Хук на коллекции ловит удаление откуда угодно: наш API, админка, скрипты.
       */
      async ({ id, req }) => {
        await req.payload.delete({
          collection: 'substance-intakes',
          where: { substance: { equals: id } },
          depth: 0,
          req,
        })
      },
    ],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Название',
    },
    {
      name: 'kind',
      type: 'select',
      required: true,
      label: 'Вид',
      options: [
        { label: 'Витамин', value: 'vitamin' },
        { label: 'Лекарство', value: 'medication' },
        { label: 'Спортивная добавка', value: 'supplement' },
      ],
      defaultValue: 'vitamin',
    },
    {
      name: 'dose',
      type: 'number',
      label: 'Дозировка (за приём)',
      min: 0,
    },
    {
      name: 'unit',
      type: 'select',
      label: 'Единица',
      options: [
        { label: 'мг', value: 'mg' },
        { label: 'мкг', value: 'mcg' },
        { label: 'г', value: 'g' },
        { label: 'МЕ', value: 'iu' },
        { label: 'мл', value: 'ml' },
        { label: 'таблетка', value: 'tablet' },
        { label: 'капсула', value: 'capsule' },
        { label: 'капля', value: 'drop' },
        { label: 'порция (мерная ложка)', value: 'scoop' },
      ],
    },
    {
      name: 'active',
      type: 'checkbox',
      label: 'Принимаю сейчас',
      defaultValue: true,
      admin: {
        description: 'Снятая галочка убирает вещество из ежедневного списка приёма, история остаётся',
      },
    },
    {
      name: 'components',
      type: 'array',
      label: 'Состав (на одну дозу)',
      labels: {
        singular: 'Компонент',
        plural: 'Компоненты',
      },
      admin: {
        description:
          'Для комплексов: что внутри одной таблетки/порции. У простого вещества (один витамин) состав пуст',
      },
      fields: [
        {
          name: 'name',
          type: 'text',
          required: true,
          label: 'Вещество',
        },
        {
          name: 'amount',
          type: 'number',
          label: 'Количество',
          min: 0,
        },
        {
          name: 'unit',
          type: 'text',
          label: 'Единица',
          admin: {
            description: 'Как на этикетке: мг, мкг, мкг RE, мг α-TE, МЕ…',
          },
        },
        {
          name: 'nrv',
          type: 'number',
          label: '% от суточной нормы',
          min: 0,
        },
      ],
    },
    {
      name: 'notes',
      type: 'textarea',
      label: 'Заметки',
    },
  ],
}
