import type { CollectionConfig } from 'payload'

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
    },
  ],
  upload: {
    // Миниатюра для списков (карточки упражнений); у старых файлов её нет — берём оригинал
    imageSizes: [{ name: 'thumb', width: 480, withoutEnlargement: true }],
  },
}
