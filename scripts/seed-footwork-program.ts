/**
 * Заводит программу «Мобильность ног и боксёрский футворк»:
 * упражнения плана — в справочник, сама программа — в коллекцию programs.
 *
 *   pnpm program:seed            # dry-run: только показать, что будет создано
 *   pnpm program:seed --apply    # реально записать
 *   pnpm program:seed --sync-types [--apply]   # привести типы своих упражнений к плану
 *
 * Правила безопасности:
 *  - упражнения ищутся в справочнике по названию (без учёта регистра, пробелов,
 *    «ё/е» и префикса «ЛФК:») и по списку синонимов — существующие не дублируются
 *    и не изменяются
 *  - программа с таким названием уже есть → не трогаем (ручные отметки и правки
 *    из админки сохраняются); чтобы пересоздать — удали её в /admin
 *  - идемпотентен: повторный запуск ничего не меняет
 *
 * Запускать там, где живут данные: локально, либо на сервере
 * (`cd /opt/personal-trainer && pnpm program:seed --apply`).
 */

import 'dotenv/config'
import { getPayload } from 'payload'
import config from '../src/payload.config'
import type { ExerciseType } from '../src/lib/exercises'

const APPLY = process.argv.includes('--apply')
const SYNC_TYPES = process.argv.includes('--sync-types')

const PROGRAM_TITLE = 'Мобильность ног и боксёрский футворк'

/** Нормализация названия для поиска дублей */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/^лфк\s*[:\-–—]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()

interface CatalogEntry {
  name: string
  type: ExerciseType
  description?: string
  /** Другие названия того же упражнения, под которыми оно может уже быть в базе */
  aliases?: string[]
}

/**
 * Справочник плана. Типы — по способу записи подхода:
 *  technique — мобильность, баланс, пружинистость, прыжки, футворк («ловкость»):
 *              повторы и/или время подхода
 *  lfk       — только уже существующий в базе «ЛФК: Ягодичный мост»
 *  cardio    — ходьба на дистанцию (в тренировке дистанция пишется в км: 15 м = 0.015)
 */
const CATALOG = {
  // --- Стартовый тест / мобильность / баланс ---
  calfBoth: {
    name: 'Подъёмы на носки (двумя ногами)',
    type: 'technique',
    aliases: ['Подъём на носки двумя ногами', 'Подъёмы на носки', 'Подъем на носки'],
  },
  calfLeft: { name: 'Подъём на носок левой ногой', type: 'technique' },
  calfRight: { name: 'Подъём на носок правой ногой', type: 'technique' },
  calfSingleSupport: { name: 'Подъёмы на носок одной ногой с опорой', type: 'technique' },
  oneLegStand: {
    name: 'Стойка на одной ноге',
    type: 'technique',
    description: 'Баланс на одной ноге. Удержание записывается временем подхода.',
    aliases: ['Баланс на одной ноге'],
  },
  squat: { name: 'Приседания без веса', type: 'technique', aliases: ['Приседания'] },
  stepUp: {
    name: 'Подъём на ступеньку',
    type: 'technique',
    description: 'Невысокая ступенька, подъём поочерёдно каждой ногой.',
    aliases: ['Подъём на невысокую ступеньку'],
  },
  toeWalk: {
    name: 'Ходьба на носках',
    type: 'cardio',
    description: 'Дистанция в тренировке пишется в километрах: 15 м = 0.015.',
  },
  heelWalk: {
    name: 'Ходьба на пятках',
    type: 'cardio',
    description: 'Дистанция в тренировке пишется в километрах: 15 м = 0.015.',
  },
  ankleCircles: { name: 'Круговые движения стопами', type: 'technique' },
  kneeToWall: {
    name: 'Knee to Wall',
    type: 'technique',
    description: 'Колено к стене без отрыва пятки.',
  },
  heelToeRolls: { name: 'Перекаты с пятки на носок', type: 'technique' },
  hipCars: { name: 'Контролируемые вращения тазобедренного сустава с опорой', type: 'technique' },
  kneeRaises: { name: 'Подъём коленей стоя', type: 'technique' },
  lateralShiftShallow: { name: 'Неглубокий боковой перенос веса', type: 'technique' },
  calfStretchDynamic: { name: 'Динамическая растяжка икроножных мышц', type: 'technique' },
  gluteBridge: {
    name: 'Ягодичный мостик',
    type: 'lfk',
    aliases: ['Ягодичный мост'],
  },
  reverseLunge: { name: 'Неглубокие обратные выпады', type: 'technique' },
  shiftForwardBack: { name: 'Перенос веса вперёд-назад', type: 'technique' },
  shiftSide: { name: 'Перенос веса вправо-влево', type: 'technique' },

  // --- Пружинистость ---
  calfRhythm: { name: 'Ритмичные подъёмы на носки', type: 'technique' },
  kneeSprings: { name: 'Пружинящие движения в коленях', type: 'technique' },
  ropeImitation: {
    name: 'Имитация прыжков на скакалке без отрыва стоп',
    type: 'technique',
  },
  stanceSprings: { name: 'Пружинящие движения в боксёрской стойке', type: 'technique' },
  quickSteps: { name: 'Быстрые переступания на месте', type: 'technique' },

  // --- Плиометрика ---
  pogo: { name: 'Pogo Jumps', type: 'technique', description: 'Низкие прыжки на двух ногах.' },
  hopsForwardBack: { name: 'Мелкие прыжки вперёд-назад', type: 'technique' },
  hopsSide: { name: 'Мелкие прыжки вправо-влево', type: 'technique' },
  lineHops: { name: 'Line Hops', type: 'technique', description: 'Прыжки через линию.' },
  fourPoint: { name: 'Прыжки по четырём точкам', type: 'technique' },
  rope: { name: 'Скакалка', type: 'technique', aliases: ['Прыжки на скакалке'] },

  // --- Базовый футворк ---
  fwForward: { name: 'Футворк: Forward Step', type: 'technique', description: 'Перемещение вперёд.' },
  fwBackward: { name: 'Футворк: Backward Step', type: 'technique', description: 'Отступление.' },
  fwLateral: { name: 'Футворк: Lateral Step', type: 'technique', description: 'Боковое перемещение.' },
  fwStepSlide: {
    name: 'Футворк: Step and Slide',
    type: 'technique',
    description: 'Сохранение боевой стойки.',
  },
  fwBox: { name: 'Футворк: Box Drill', type: 'technique', description: 'Движение по квадрату.' },
  fwDiamond: {
    name: 'Футворк: Diamond Drill',
    type: 'technique',
    description: 'Диагональные перемещения.',
  },
  fwCircle: {
    name: 'Футворк: Circle Drill',
    type: 'technique',
    description: 'Движение вокруг противника.',
  },
  fwPivot: {
    name: 'Футворк: Controlled Pivot',
    type: 'technique',
    description: 'Контролируемый разворот.',
  },

  // --- Динамический футворк ---
  dynInOut: { name: 'Футворк: In & Out', type: 'technique' },
  dynPendulum: { name: 'Футворк: Pendulum Step', type: 'technique' },
  dynL: { name: 'Футворк: L-Step', type: 'technique' },
  dynV: { name: 'Футворк: V-Step', type: 'technique' },
  dyn45: { name: 'Футворк: 45 Degree Angle Step', type: 'technique' },
  dynPivotExit: { name: 'Футворк: Pivot & Exit', type: 'technique' },
  dynSwitch: { name: 'Футворк: Switch Step', type: 'technique' },
  dynShuffle: { name: 'Футворк: Shuffle Step', type: 'technique' },
  dynLadder: {
    name: 'Футворк: Ladder Drills',
    type: 'technique',
    description: 'Координационная лестница.',
  },

  // --- Комплексные дриллы ---
  cmbInOutLateral: { name: 'Дрилл: In & Out + Lateral Step', type: 'technique' },
  cmbJabBackPivot: { name: 'Дрилл: Jab + Step Back + Pivot', type: 'technique' },
  cmbDoubleJabExit: { name: 'Дрилл: Double Jab + Angle Exit', type: 'technique' },
  cmbPendulumSwitch: { name: 'Дрилл: Pendulum Step + Switch Step', type: 'technique' },
  cmbLCounter: { name: 'Дрилл: L-Step + Counterattack', type: 'technique' },
  cmbReactive: { name: 'Дрилл: Reactive Footwork', type: 'technique' },
  cmbShadow: {
    name: 'Дрилл: Shadowboxing with Continuous Movement',
    type: 'technique',
    description: 'Бой с тенью с постоянным перемещением.',
  },
} satisfies Record<string, CatalogEntry>

type Key = keyof typeof CATALOG

interface ItemSeed {
  ex: Key
  /** Название из плана, если в справочнике упражнение названо иначе */
  label?: string
  sets?: number
  reps?: number
  repsMax?: number
  seconds?: number
  secondsMax?: number
  meters?: number
  each?: 'leg' | 'direction'
  difficulty?: number
  develops?: string
}

interface StageSeed {
  kind: 'test' | 'level'
  title: string
  description?: string
  frequency?: string
  cautions?: string
  gate?: string
  items: ItemSeed[]
}

/** Уровень 5: каждое по 30–60 секунд в медленном темпе */
const slow = (ex: Key, develops: string): ItemSeed => ({ ex, seconds: 30, secondsMax: 60, develops })
const stars = (ex: Key, difficulty: number): ItemSeed => ({ ex, difficulty })

const STAGES: StageSeed[] = [
  {
    kind: 'test',
    title: 'Стартовый тест',
    description: 'Насколько восстановилась левая нога.',
    cautions:
      'Это ориентиры, а не медицинские критерии. Не до утомления и не через боль. При выраженной слабости левой икры — перед прыжками проверка у невролога или спортивного физиотерапевта.',
    items: [
      { ex: 'calfBoth', label: 'Подъём на носки двумя ногами', reps: 25 },
      { ex: 'calfLeft', reps: 15, repsMax: 25 },
      { ex: 'calfRight', reps: 15, repsMax: 25 },
      { ex: 'oneLegStand', label: 'Баланс на одной ноге', seconds: 30 },
      { ex: 'squat', reps: 20 },
      { ex: 'stepUp', reps: 10, each: 'leg' },
      { ex: 'toeWalk', meters: 15 },
      { ex: 'heelWalk', meters: 15 },
    ],
  },
  {
    kind: 'level',
    title: 'Мобильность',
    description: 'Свобода движения ног без компенсации за счёт поясницы.',
    frequency: '15 минут ежедневно',
    items: [
      { ex: 'ankleCircles', reps: 15, each: 'direction' },
      { ex: 'kneeToWall', sets: 2, reps: 12 },
      { ex: 'heelToeRolls', sets: 2, reps: 20 },
      { ex: 'hipCars', sets: 2, reps: 8 },
      { ex: 'kneeRaises', sets: 2, reps: 15 },
      { ex: 'lateralShiftShallow', sets: 2, reps: 10 },
      { ex: 'calfStretchDynamic', sets: 2, reps: 10 },
    ],
  },
  {
    kind: 'level',
    title: 'Баланс и контроль тела',
    description: 'Учимся уверенно принимать вес тела каждой ногой по отдельности.',
    frequency: '15–20 минут, 3–4 раза в неделю',
    items: [
      { ex: 'oneLegStand', sets: 3, seconds: 30 },
      { ex: 'calfBoth', label: 'Подъёмы на носки', sets: 3, reps: 15 },
      { ex: 'calfSingleSupport', sets: 3, reps: 8 },
      { ex: 'gluteBridge', sets: 3, reps: 15 },
      { ex: 'stepUp', label: 'Подъём на невысокую ступеньку', sets: 3, reps: 10 },
      { ex: 'reverseLunge', sets: 2, reps: 10 },
      { ex: 'shiftForwardBack', sets: 3, seconds: 30 },
      { ex: 'shiftSide', sets: 3, seconds: 30 },
    ],
  },
  {
    kind: 'level',
    title: 'Пружинистость',
    description: 'Готовим ноги к прыжкам, пока без обязательного отрыва от пола.',
    cautions: 'Особое внимание — симметрии работы ног.',
    items: [
      { ex: 'calfRhythm', sets: 3, reps: 20 },
      { ex: 'kneeSprings', sets: 3, seconds: 20 },
      { ex: 'ropeImitation', sets: 3, seconds: 30 },
      { ex: 'stanceSprings', sets: 3, seconds: 30 },
      { ex: 'quickSteps', sets: 3, seconds: 15 },
    ],
  },
  {
    kind: 'level',
    title: 'Плиометрика',
    description:
      'Прыжковая нагрузка. Дальше можно добавлять прыжки на одной ноге, смену стойки в прыжке, более резкие перемещения.',
    cautions:
      'Вводить упражнения по одному, не все за одну тренировку. Между прыжковыми тренировками — минимум 48 часов.',
    gate: 'сила ног восстановлена, есть допуск к ударной нагрузке',
    items: [
      { ex: 'pogo', sets: 2, reps: 10 },
      { ex: 'hopsForwardBack', sets: 2, reps: 10 },
      { ex: 'hopsSide', sets: 2, reps: 10 },
      { ex: 'lineHops', sets: 2, reps: 10 },
      { ex: 'fourPoint', sets: 2, seconds: 15 },
      { ex: 'rope', sets: 3, seconds: 30 },
    ],
  },
  {
    kind: 'level',
    title: 'Базовый боксёрский футворк',
    description: 'Каждое упражнение — по 30–60 секунд в медленном темпе.',
    cautions:
      'Развороты — за счёт стоп и тазобедренных суставов, а не резкого скручивания поясницы.',
    items: [
      slow('fwForward', 'Перемещение вперёд'),
      slow('fwBackward', 'Отступление'),
      slow('fwLateral', 'Боковое перемещение'),
      slow('fwStepSlide', 'Сохранение боевой стойки'),
      slow('fwBox', 'Движение по квадрату'),
      slow('fwDiamond', 'Диагональные перемещения'),
      slow('fwCircle', 'Движение вокруг противника'),
      slow('fwPivot', 'Контролируемый разворот'),
    ],
  },
  {
    kind: 'level',
    title: 'Динамический футворк',
    description:
      'Постепенно добавляем скорость, смену направления, обманные движения, ускорения.',
    items: [
      stars('dynInOut', 2),
      stars('dynPendulum', 3),
      stars('dynL', 3),
      stars('dynV', 3),
      stars('dyn45', 3),
      stars('dynPivotExit', 4),
      stars('dynSwitch', 4),
      stars('dynShuffle', 4),
      stars('dynLadder', 4),
    ],
  },
  {
    kind: 'level',
    title: 'Комплексные боксёрские дриллы',
    items: [
      stars('cmbInOutLateral', 3),
      stars('cmbJabBackPivot', 4),
      stars('cmbDoubleJabExit', 4),
      stars('cmbPendulumSwitch', 4),
      stars('cmbLCounter', 5),
      stars('cmbReactive', 5),
      stars('cmbShadow', 5),
    ],
  },
]

const FINAL_GOAL =
  'Выдерживать 3–5 трёхминутных раундов боя с тенью с постоянным перемещением, сохраняя баланс, скорость и технику.'

async function main() {
  if (!process.env.DATABASE_URI) {
    console.error('Ошибка: DATABASE_URI не задан в .env')
    process.exit(1)
  }

  const payload = await getPayload({ config })

  const { docs: existing } = await payload.find({ collection: 'exercises', limit: 2000, depth: 0 })
  const byName = new Map<string, { id: string; name: string; type: string }>()
  for (const ex of existing) {
    const key = norm(ex.name)
    if (!byName.has(key)) byName.set(key, { id: ex.id, name: ex.name, type: ex.exerciseType })
  }

  console.log(APPLY ? '=== ПРИМЕНЯЮ ===' : '=== DRY-RUN (ничего не меняю; для записи добавь --apply) ===')
  console.log(`Справочник сейчас: ${existing.length} упражнений`)
  console.log('')

  // 1. Упражнения
  const ids = new Map<Key, string>()
  let created = 0
  let reused = 0
  let retyped = 0
  for (const key of Object.keys(CATALOG) as Key[]) {
    const entry: CatalogEntry = CATALOG[key]
    const hit = [entry.name, ...(entry.aliases ?? [])]
      .map((n) => byName.get(norm(n)))
      .find(Boolean)
    if (hit) {
      reused++
      ids.set(key, hit.id)
      // --sync-types: привести тип к плану, но только у упражнений, заведённых этим
      // скриптом (точное совпадение названия); синонимы — чужие записи, их не трогаем
      const own = norm(hit.name) === norm(entry.name)
      if (SYNC_TYPES && own && hit.type !== entry.type) {
        console.log(`  ~ тип: «${hit.name}» ${hit.type} → ${entry.type}`)
        retyped++
        if (APPLY) {
          await payload.update({
            collection: 'exercises',
            id: hit.id,
            data: { exerciseType: entry.type },
          })
        }
        continue
      }
      const typeNote = hit.type !== entry.type ? `  ⚠ тип в базе: ${hit.type}, в плане: ${entry.type}` : ''
      console.log(`  = уже есть: «${hit.name}»${hit.name !== entry.name ? ` (в плане: «${entry.name}»)` : ''}${typeNote}`)
      continue
    }
    created++
    console.log(`  + ${entry.type.padEnd(9)} «${entry.name}»`)
    if (APPLY) {
      const doc = await payload.create({
        collection: 'exercises',
        data: {
          name: entry.name,
          exerciseType: entry.type,
          description: entry.description ?? null,
          muscleGroups: [],
          photos: [],
        },
      })
      ids.set(key, doc.id)
      byName.set(norm(entry.name), { id: doc.id, name: doc.name, type: doc.exerciseType })
    }
  }
  console.log('')
  console.log(`Упражнения: создать ${created}, уже есть ${reused}, сменить тип ${retyped}`)

  // 2. Программа
  const { docs: programs } = await payload.find({
    collection: 'programs',
    where: { title: { equals: PROGRAM_TITLE } },
    limit: 1,
    depth: 0,
  })
  const itemsTotal = STAGES.reduce((s, st) => s + st.items.length, 0)
  console.log('')
  if (programs.length > 0) {
    console.log(`Программа «${PROGRAM_TITLE}» уже есть — не трогаю.`)
    process.exit(0)
  }
  console.log(`Программа «${PROGRAM_TITLE}»: ${STAGES.length} этапов, ${itemsTotal} позиций`)
  let level = 0
  for (const st of STAGES) {
    const tag = st.kind === 'test' ? 'ТЕСТ ' : `УР. ${++level}`
    console.log(`  ${tag}  ${st.title} — ${st.items.length} упр.${st.gate ? '  [допуск]' : ''}`)
  }

  if (!APPLY) {
    console.log('')
    console.log('Dry-run: ничего не записано.')
    process.exit(0)
  }

  await payload.create({
    collection: 'programs',
    data: {
      title: PROGRAM_TITLE,
      description:
        'Подготовительная программа: от восстановления и мобильности ног к боксёрскому перемещению.',
      finalGoal: FINAL_GOAL,
      sessionsRequired: 1,
      stages: STAGES.map((st) => ({
        kind: st.kind,
        title: st.title,
        description: st.description ?? null,
        frequency: st.frequency ?? null,
        cautions: st.cautions ?? null,
        gate: st.gate ?? null,
        gateCleared: false,
        items: st.items.map(({ ex, ...rest }) => ({
          ...rest,
          exercise: ids.get(ex)!,
          doneManually: false,
        })),
      })),
    },
  })

  console.log('')
  console.log(`✅ Готово: упражнений создано ${created}, программа заведена`)
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
