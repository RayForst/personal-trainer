import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-mongodb'

const MUSCLE_GROUPS_TO_SEED = [
  { name: 'Предплечья и мышцы хвата', order: 1 },
  { name: 'Широчайшие мышцы спины', order: 2 },
  { name: 'Нижняя и средняя трапеция, ромбовидные', order: 3 },
  { name: 'Стабилизация плеча (ротаторная манжета)', order: 4 },
  { name: 'Пресс и глубокие мышцы кора', order: 5 },
  { name: 'Задняя дельта и мышцы вокруг лопатки', order: 6 },
  { name: 'Грудные (стабилизация)', order: 7 },
  { name: 'Бицепс и плечелучевая', order: 8 },
  { name: 'Ягодицы и ноги (стабилизация)', order: 9 },
  { name: 'Грудь', order: 10 },
  { name: 'Спина', order: 11 },
  { name: 'Плечи', order: 12 },
  { name: 'Руки', order: 13 },
  { name: 'Ноги', order: 14 },
  { name: 'Пресс', order: 15 },
  { name: 'Кардио', order: 16 },
  { name: 'Другое', order: 17 },
]

export async function up({ payload, req }: MigrateUpArgs): Promise<void> {
  const existing = await payload.find({
    collection: 'muscle-groups',
    limit: 1,
  })
  if (existing.docs.length > 0) {
    return // Already seeded
  }

  for (const group of MUSCLE_GROUPS_TO_SEED) {
    await payload.create({
      collection: 'muscle-groups',
      data: group,
      req,
    })
  }
}

export async function down({ payload, req }: MigrateDownArgs): Promise<void> {
  const groups = await payload.find({
    collection: 'muscle-groups',
    limit: 500,
  })
  for (const group of groups.docs) {
    await payload.delete({
      collection: 'muscle-groups',
      id: group.id,
      req,
    })
  }
}
