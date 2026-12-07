/**
 * Черновые программы «Зал: верх» и «Зал: низ» — макет на упражнениях,
 * которые уже есть в справочнике. Цифры целей — прикидка по последним
 * тренировкам, а не методика: правь в /admin → Programs.
 *
 *   pnpm program:seed:gym            # dry-run
 *   pnpm program:seed:gym --apply    # записать
 *
 * Правила безопасности:
 *  - упражнения берутся из справочника по точному названию (без регистра/ё);
 *    позиция с ненайденным упражнением пропускается с предупреждением
 *  - для «низа» в справочнике почти пусто, поэтому упражнения с пометкой
 *    create заводятся под теми же названиями, что в истории тренировок —
 *    тогда `pnpm data:link --apply` привяжет к ним старые записи
 *  - программа с таким названием уже есть → не трогаем; идемпотентен
 */

import 'dotenv/config'
import { getPayload } from 'payload'
import config from '../src/payload.config'
import type { ExerciseType } from '../src/lib/exercises'

const APPLY = process.argv.includes('--apply')

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

interface ItemSeed {
  /** Название в справочнике */
  name: string
  /** Завести в справочнике, если нет (тип упражнения) */
  create?: ExerciseType
  sets?: number
  reps?: number
  seconds?: number
  weight?: number
}

interface StageSeed {
  title: string
  description?: string
  frequency?: string
  cautions?: string
  items: ItemSeed[]
}

interface ProgramSeed {
  title: string
  description: string
  finalGoal: string
  stages: StageSeed[]
}

const PROGRAMS: ProgramSeed[] = [
  {
    title: 'Зал: верх',
    description: 'Грудь, спина, плечи, руки. Макет на упражнениях из справочника.',
    finalGoal: 'Закрыть оба уровня: рабочие веса держатся во всех подходах, затем шаг вперёд.',
    stages: [
      {
        title: 'База: рабочие веса',
        description: 'Текущие рабочие веса — уверенно, во всех подходах.',
        frequency: '1–2 раза в неделю',
        items: [
          { name: 'ГРУДЬ - ЖИМ ГАНТЕЛЕЙ - 30°', sets: 4, reps: 10, weight: 18 },
          // Гравитрон — противовес (меньше = тяжелее), поэтому цель без веса
          { name: 'СПИНА - ГРАВИТРОН - ШИРОКИЙ ХВАТ', sets: 3, reps: 10 },
          { name: 'СПИНА - ГРАВИТРОН - УЗКИЙ ХВАТ', sets: 4, reps: 12 },
          { name: 'СРЕДНЯЯ ДЕЛЬТА - МЕДЛЕННЫЕ МАХИ ГАНТЕЛЯМИ', sets: 4, reps: 8, weight: 9 },
          { name: 'ШРАГИ ГАНТЕЛЯМИ', sets: 3, reps: 12 },
          { name: 'ТРИЦЕПС - ЭКСТЭНШН (ТРЕНАЖЕР)', sets: 3, reps: 10, weight: 45 },
          { name: 'БИЦЕПС - Медленный подъем стоя (двумя руками)', sets: 3, reps: 10 },
          { name: 'Бицепс - забив молоточками', sets: 3, reps: 12, weight: 8 },
          { name: 'АКТИВНЫЙ ВИС', sets: 3, seconds: 30 },
        ],
      },
      {
        title: 'Прогрессия: следующий шаг',
        description: 'Плюс вес или плюс подход к базе.',
        cautions: 'Добавлять по одному параметру за раз: либо вес, либо повторы.',
        items: [
          { name: 'ГРУДЬ - ЖИМ ГАНТЕЛЕЙ - 30°', sets: 4, reps: 10, weight: 20 },
          { name: 'СПИНА - ГРАВИТРОН - ШИРОКИЙ ХВАТ', sets: 4, reps: 10 },
          { name: 'СРЕДНЯЯ ДЕЛЬТА - МЕДЛЕННЫЕ МАХИ ГАНТЕЛЯМИ', sets: 4, reps: 10, weight: 9 },
          { name: 'ТРИЦЕПС - ЭКСТЭНШН (ТРЕНАЖЕР)', sets: 4, reps: 10, weight: 45 },
          { name: 'Бицепс - забив молоточками', sets: 3, reps: 12, weight: 10 },
          { name: 'АКТИВНЫЙ ВИС', sets: 3, seconds: 45 },
        ],
      },
    ],
  },
  {
    title: 'Зал: низ',
    description: 'Ягодицы и ноги. Макет: в справочнике по низу пока почти пусто.',
    finalGoal: 'Закрыть оба уровня без дискомфорта в пояснице и левой ноге.',
    stages: [
      {
        title: 'База',
        description: 'Объём без привязки к весу — веса впишем, когда появится история.',
        frequency: '1 раз в неделю',
        items: [
          { name: 'ЯГОДИЦЫ - Мост с дивана', sets: 3, reps: 15 },
          { name: 'ЛФК: Ягодичный мост', sets: 3, reps: 20 },
          { name: 'Ноги разгибание', create: 'strength', sets: 3, reps: 12 },
          { name: 'Сгибание ног в тренажоре', create: 'strength', sets: 3, reps: 12 },
          { name: 'Ноги сведение - абдукция', create: 'strength', sets: 3, reps: 12 },
          { name: 'Ноги разведение - аддукция', create: 'strength', sets: 3, reps: 12 },
          { name: 'Подьем веса на носочках сидя', create: 'strength', sets: 3, reps: 15 },
        ],
      },
      {
        title: 'Прогрессия',
        description: 'Плюс подход и повторы к базе.',
        items: [
          { name: 'ЯГОДИЦЫ - Мост с дивана', sets: 4, reps: 16 },
          { name: 'Ноги разгибание', sets: 4, reps: 12 },
          { name: 'Сгибание ног в тренажоре', sets: 4, reps: 12 },
          { name: 'Подьем веса на носочках сидя', sets: 4, reps: 15 },
        ],
      },
    ],
  },
]

async function main() {
  if (!process.env.DATABASE_URI) {
    console.error('Ошибка: DATABASE_URI не задан в .env')
    process.exit(1)
  }

  const payload = await getPayload({ config })
  const { docs: catalog } = await payload.find({ collection: 'exercises', limit: 2000, depth: 0 })
  const byName = new Map<string, string>()
  for (const ex of catalog) if (!byName.has(norm(ex.name))) byName.set(norm(ex.name), ex.id)

  console.log(APPLY ? '=== ПРИМЕНЯЮ ===' : '=== DRY-RUN (ничего не меняю; для записи добавь --apply) ===')

  for (const program of PROGRAMS) {
    console.log('')
    const { docs: existing } = await payload.find({
      collection: 'programs',
      where: { title: { equals: program.title } },
      limit: 1,
      depth: 0,
    })
    if (existing.length > 0) {
      console.log(`«${program.title}» уже есть — не трогаю.`)
      continue
    }
    console.log(`«${program.title}»`)

    const stages = []
    for (const [i, stage] of program.stages.entries()) {
      console.log(`  УР. ${i + 1}  ${stage.title}`)
      const items = []
      for (const { name, create, ...target } of stage.items) {
        let id = byName.get(norm(name))
        const t = `${target.sets} × ${target.seconds ? `${target.seconds} сек` : target.reps}${target.weight ? ` · ${target.weight} кг` : ''}`
        if (!id && create) {
          console.log(`    + в справочник (${create}): «${name}»`)
          if (APPLY) {
            const doc = await payload.create({
              collection: 'exercises',
              data: { name, exerciseType: create, muscleGroups: [], photos: [] },
            })
            id = doc.id
          } else {
            id = 'new'
          }
          byName.set(norm(name), id)
        }
        if (!id) {
          console.log(`    ⚠ нет в справочнике, пропускаю: «${name}»`)
          continue
        }
        console.log(`    · ${name} — ${t}`)
        items.push({ ...target, exercise: id, doneManually: false })
      }
      stages.push({
        kind: 'level' as const,
        title: stage.title,
        description: stage.description ?? null,
        frequency: stage.frequency ?? null,
        cautions: stage.cautions ?? null,
        gateCleared: false,
        items,
      })
    }

    if (APPLY) {
      await payload.create({
        collection: 'programs',
        data: {
          title: program.title,
          description: program.description,
          finalGoal: program.finalGoal,
          sessionsRequired: 1,
          stages,
        },
      })
      console.log(`  ✅ заведена`)
    }
  }

  if (!APPLY) {
    console.log('')
    console.log('Dry-run: ничего не записано.')
  }
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
