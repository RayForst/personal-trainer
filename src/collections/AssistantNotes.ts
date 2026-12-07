import type { CollectionConfig } from 'payload'

/**
 * Память секретаря между сессиями: короткие заметки, которые она сама
 * оставляет по ходу разговора («обещал в четверг пойти на ноги»). Свежие
 * заметки приходят ей в первое сообщение новой сессии (см. insights.ts).
 */
export const AssistantNotes: CollectionConfig = {
  slug: 'assistant-notes',
  admin: {
    useAsTitle: 'text',
    defaultColumns: ['text', 'createdAt'],
  },
  fields: [
    {
      name: 'text',
      type: 'text',
      required: true,
      maxLength: 300,
      label: 'Заметка',
    },
  ],
}
