import { describe, it, expect } from 'vitest'
import type { Workout } from '@/payload-types'
import {
  BUFF_TTL_MS,
  NEW_EXERCISE_GAP_DAYS,
  buffsAsOf,
  computeBuffs,
  formatBuffDelta,
  formatBuffTimeLeft,
} from '@/lib/buffs'

type Entry = NonNullable<Workout['exercises']>[number]
type SetInput = { reps?: string; weight?: string; duration?: string; distance?: string }

let seq = 0

function entry(name: string, sets: SetInput[], exerciseType: Entry['exerciseType'] = 'strength'): Entry {
  return { name, exerciseType, sets }
}

/** Тренировка, внесённая задним числом: якорь баффа = локальный полдень дня */
function workout(day: string, exercises: Entry[], extra: Partial<Workout> = {}): Workout {
  return {
    id: `w${++seq}`,
    name: 'Тренировка',
    date: `${day}T00:00:00.000Z`,
    exercises,
    createdAt: '2020-01-01T00:00:00.000Z',
    updatedAt: '2020-01-01T00:00:00.000Z',
    ...extra,
  }
}

const noon = (day: string) => new Date(`${day}T12:00:00`).getTime()
const HOUR = 60 * 60 * 1000

describe('computeBuffs', () => {
  it('главная цифра — общий прогресс: сумма по всем подходам', () => {
    const hang = (durations: string[]) =>
      entry(
        'Активный вис',
        durations.map((duration) => ({ duration })),
        'cardio',
      )
    const buffs = computeBuffs(
      [
        workout('2026-02-25', [hang(['20', '20', '20'])]),
        workout('2026-02-28', [hang(['27', '25', '24'])]),
      ],
      noon('2026-02-28') + HOUR,
    )

    expect(buffs).toHaveLength(1)
    expect(buffs[0]).toMatchObject({
      exerciseName: 'Активный вис',
      stat: 'end',
      isNew: false,
      progress: { kind: 'duration', from: 60, to: 76 },
      day: '2026-02-28',
      prevDay: '2026-02-25',
    })
    expect(formatBuffDelta(buffs[0])).toBe('+16 с')
    // Лучший подход — в деталях
    expect(buffs[0].details).toEqual([
      { label: 'Общее время', from: '1:00', to: '1:16' },
      { label: 'Лучший подход', from: '20 с', to: '27 с' },
    ])
    expect(buffs[0].expiresAt - buffs[0].startedAt).toBe(BUFF_TTL_MS)
  })

  it('силовое: общий прогресс — тоннаж', () => {
    const buffs = computeBuffs(
      [
        workout('2026-02-23', [
          entry('Тяга верхнего блока', [
            { reps: '12', weight: '45' },
            { reps: '10', weight: '45' },
            { reps: '8', weight: '45' },
            { reps: '6', weight: '45' },
          ]),
        ]),
        workout('2026-02-28', [
          entry('Тяга верхнего блока', [
            { reps: '12', weight: '45' },
            { reps: '10', weight: '45' },
            { reps: '9', weight: '45' },
            { reps: '8', weight: '45' },
          ]),
        ]),
      ],
      noon('2026-02-28') + HOUR,
    )

    expect(buffs[0]).toMatchObject({
      stat: 'str',
      progress: { kind: 'volume', from: 1620, to: 1755 },
    })
    expect(formatBuffDelta(buffs[0])).toBe('+135 кг')
    expect(buffs[0].details.map((d) => d.label)).toEqual([
      'Тоннаж',
      'Всего повторов',
      'Лучший подход',
    ])
    expect(buffs[0].details[2]).toMatchObject({ from: '45 кг × 12', to: '45 кг × 12' })
  })

  it('общий итог не вырос, но лучший подход стал лучше → бафф по лучшему подходу', () => {
    const asOf = noon('2026-02-27') + HOUR
    const heavier = computeBuffs(
      [
        workout('2026-02-20', [entry('Жим лёжа', [{ reps: '8', weight: '80' }])]),
        workout('2026-02-27', [entry('Жим лёжа', [{ reps: '6', weight: '85' }])]),
      ],
      asOf,
    )
    expect(heavier[0]).toMatchObject({
      progress: { kind: 'weight', from: 80, to: 85 },
      records: ['weight'],
      isRecord: true,
    })
    expect(formatBuffDelta(heavier[0])).toBe('+5 кг')

    const moreReps = computeBuffs(
      [
        workout('2026-02-20', [
          entry('Тяга', [
            { reps: '8', weight: '45' },
            { reps: '8', weight: '45' },
          ]),
        ]),
        workout('2026-02-27', [entry('Тяга', [{ reps: '10', weight: '45' }])]),
      ],
      asOf,
    )
    expect(moreReps[0]).toMatchObject({ progress: { kind: 'topReps', from: 8, to: 10 } })
  })

  it('новое упражнение — бафф «НОВОЕ» на 72 часа', () => {
    const workouts = [
      workout('2026-02-20', [entry('Жим', [{ reps: '8', weight: '80' }])]),
      workout('2026-02-27', [entry('Кошка-корова', [{ reps: '10' }], 'lfk')]),
    ]
    const start = noon('2026-02-27')
    const buffs = computeBuffs(workouts, start + HOUR)

    expect(buffs).toHaveLength(1)
    expect(buffs[0]).toMatchObject({
      exerciseName: 'Кошка-корова',
      stat: 'hp',
      isNew: true,
      progress: null,
      isRecord: false,
      prevDay: null,
      details: [{ label: 'Всего повторов', from: null, to: '10 повт.' }],
    })
    expect(formatBuffDelta(buffs[0])).toBe('НОВОЕ')
    expect(computeBuffs(workouts, start + BUFF_TTL_MS)).toEqual([])
  })

  it('не делал упражнение больше 20 дней — «НОВОЕ», даже без прогресса', () => {
    const cat = (reps: string) => entry('ЛФК: Кошка-корова', [{ reps }], 'lfk')
    const buffs = computeBuffs(
      [
        workout('2026-09-13', [cat('10')]),
        workout('2026-10-04', [cat('10')]),
      ],
      noon('2026-10-04') + HOUR,
    )

    expect(buffs).toHaveLength(1)
    expect(buffs[0]).toMatchObject({
      isNew: true,
      progress: null,
      day: '2026-10-04',
      prevDay: '2026-09-13',
      details: [{ label: 'Всего повторов', from: null, to: '10 повт.' }],
    })
  })

  it('граница: перерыв ровно NEW_EXERCISE_GAP_DAYS — ещё не новое, на день больше — новое', () => {
    expect(NEW_EXERCISE_GAP_DAYS).toBe(20)
    const cat = entry('Кошка-корова', [{ reps: '10' }], 'lfk')
    const first = workout('2026-09-01', [cat])

    const twentyDays = computeBuffs([first, workout('2026-09-21', [cat])], noon('2026-09-21') + HOUR)
    expect(twentyDays).toEqual([])

    const twentyOneDays = computeBuffs(
      [first, workout('2026-09-22', [cat])],
      noon('2026-09-22') + HOUR,
    )
    expect(twentyOneDays[0]).toMatchObject({ isNew: true, day: '2026-09-22', prevDay: '2026-09-01' })
  })

  it('после перерыва с прогрессом — бафф прогресса, а не «НОВОЕ»', () => {
    const buffs = computeBuffs(
      [
        workout('2025-09-10', [entry('Разгибания ног', [{ reps: '14', weight: '25' }])]),
        workout('2026-02-28', [entry('Разгибания ног', [{ reps: '16', weight: '30' }])]),
      ],
      noon('2026-02-28') + HOUR,
    )

    expect(buffs[0]).toMatchObject({
      isNew: false,
      progress: { kind: 'volume', from: 350, to: 480 },
      prevDay: '2025-09-10',
    })
  })

  it('новое упражнение считается и без цифр в подходах', () => {
    const buffs = computeBuffs(
      [workout('2026-02-27', [entry('Поза ребёнка', [{}], 'lfk')])],
      noon('2026-02-27') + HOUR,
    )

    expect(buffs[0]).toMatchObject({ isNew: true, details: [] })
  })

  it('вторая сессия нового упражнения с прогрессом заменяет «НОВОЕ»', () => {
    const cat = (reps: string) => entry('Кошка-корова', [{ reps }], 'lfk')
    const workouts = [workout('2026-02-26', [cat('10')]), workout('2026-02-27', [cat('12')])]

    const progressed = computeBuffs(workouts, noon('2026-02-27') + HOUR)
    expect(progressed).toHaveLength(1)
    expect(progressed[0]).toMatchObject({
      isNew: false,
      progress: { kind: 'totalReps', from: 10, to: 12 },
    })

    // Без прогресса во второй сессии остаётся бафф первой записи
    const same = computeBuffs(
      [workout('2026-02-26', [cat('10')]), workout('2026-02-27', [cat('10')])],
      noon('2026-02-27') + HOUR,
    )
    expect(same[0]).toMatchObject({ isNew: true, day: '2026-02-26' })
  })

  it('нет баффа, если делал недавно и не улучшил', () => {
    expect(
      computeBuffs(
        [
          workout('2026-02-10', [entry('Жим', [{ reps: '8', weight: '80' }])]),
          workout('2026-02-25', [entry('Жим', [{ reps: '8', weight: '80' }])]),
          workout('2026-02-27', [entry('Жим', [{ reps: '8', weight: '80' }])]),
        ],
        noon('2026-02-28') + HOUR,
      ),
    ).toEqual([])
  })

  it('бафф живёт ровно 72 часа', () => {
    const workouts = [
      workout('2026-02-20', [entry('Жим', [{ reps: '8', weight: '80' }])]),
      workout('2026-02-27', [entry('Жим', [{ reps: '8', weight: '85' }])]),
    ]
    const start = noon('2026-02-27')

    expect(computeBuffs(workouts, start - 1)).toHaveLength(0)
    expect(computeBuffs(workouts, start)).toHaveLength(1)
    expect(computeBuffs(workouts, start + BUFF_TTL_MS - 1)).toHaveLength(1)
    expect(computeBuffs(workouts, start + BUFF_TTL_MS)).toHaveLength(0)
  })

  it('отсчёт идёт от времени записи, если тренировку внесли в тот же день', () => {
    const createdAt = new Date(2026, 1, 27, 20, 30).toISOString()
    const buffs = computeBuffs(
      [
        workout('2026-02-20', [entry('Жим', [{ reps: '8', weight: '80' }])]),
        workout('2026-02-27', [entry('Жим', [{ reps: '8', weight: '85' }])], { createdAt }),
      ],
      new Date(2026, 1, 27, 21, 0).getTime(),
    )

    expect(buffs[0].startedAt).toBe(new Date(createdAt).getTime())
  })

  it('лучше прошлого раза, но хуже исторического максимума — бафф без рекорда', () => {
    const buffs = computeBuffs(
      [
        workout('2026-02-10', [entry('Жим', [{ reps: '5', weight: '100' }])]),
        workout('2026-02-20', [entry('Жим', [{ reps: '5', weight: '80' }])]),
        workout('2026-02-27', [entry('Жим', [{ reps: '5', weight: '90' }])]),
      ],
      noon('2026-02-27') + HOUR,
    )

    expect(buffs[0]).toMatchObject({
      progress: { kind: 'volume', from: 400, to: 450 },
      records: [],
      isRecord: false,
    })
  })

  it('рекорд в лучшем подходе помечает бафф, даже если главная цифра — общий прогресс', () => {
    const buffs = computeBuffs(
      [
        workout('2026-02-10', [
          entry('Жим', [
            { reps: '10', weight: '60' },
            { reps: '10', weight: '60' },
            { reps: '10', weight: '60' },
          ]),
        ]),
        workout('2026-02-20', [
          entry('Жим', [
            { reps: '10', weight: '60' },
            { reps: '10', weight: '60' },
          ]),
        ]),
        workout('2026-02-27', [
          entry('Жим', [
            { reps: '5', weight: '70' },
            { reps: '10', weight: '60' },
            { reps: '5', weight: '60' },
          ]),
        ]),
      ],
      noon('2026-02-27') + HOUR,
    )

    expect(buffs[0]).toMatchObject({
      progress: { kind: 'volume', from: 1200, to: 1250 },
      records: ['weight'],
      isRecord: true,
    })
  })

  it('пропуски и пустые записи не считаются сессиями для сравнения', () => {
    const buffs = computeBuffs(
      [
        workout('2026-02-20', [entry('Жим', [{ reps: '8', weight: '80' }])]),
        workout('2026-02-25', [entry('Жим', [{}])]),
        workout('2026-02-26', [], { isSkip: true }),
        workout('2026-02-27', [entry('Жим', [{ reps: '8', weight: '82,5' }])]),
      ],
      noon('2026-02-27') + HOUR,
    )

    expect(buffs[0]).toMatchObject({
      progress: { kind: 'volume', from: 640, to: 660 },
      prevDay: '2026-02-20',
    })
  })

  it('кардио: та же дистанция быстрее → темп; медленнее — не прогресс', () => {
    const run = (duration: string) => entry('Бег', [{ duration, distance: '5' }], 'cardio')
    const faster = computeBuffs(
      [workout('2026-02-20', [run('30:00')]), workout('2026-02-27', [run('29:00')])],
      noon('2026-02-27') + HOUR,
    )
    expect(faster[0]).toMatchObject({ stat: 'end', progress: { kind: 'pace', from: 360, to: 348 } })
    expect(formatBuffDelta(faster[0])).toBe('−12 с/км')

    const slower = computeBuffs(
      [
        workout('2026-02-20', [run('30:00')]),
        workout('2026-02-25', [run('30:00')]),
        workout('2026-02-27', [run('31:00')]),
      ],
      noon('2026-02-28') + HOUR,
    )
    expect(slower).toEqual([])
  })

  it('на прошедшую дату не учитывает более поздние тренировки', () => {
    const workouts = [
      workout('2026-02-20', [entry('Жим', [{ reps: '8', weight: '80' }])]),
      workout('2026-02-23', [entry('Жим', [{ reps: '8', weight: '85' }])]),
      workout('2026-02-27', [entry('Жим', [{ reps: '8', weight: '90' }])]),
    ]
    const { asOf, live } = buffsAsOf('2026-02-24', noon('2026-03-10'))

    expect(live).toBe(false)
    expect(computeBuffs(workouts, asOf)[0]).toMatchObject({
      progress: { from: 640, to: 680 },
      day: '2026-02-23',
    })
  })

  it('рекорды идут первыми', () => {
    const buffs = computeBuffs(
      [
        workout('2026-02-10', [entry('Присед', [{ reps: '5', weight: '120' }])]),
        workout('2026-02-20', [
          entry('Присед', [{ reps: '5', weight: '100' }]),
          entry('Жим', [{ reps: '5', weight: '80' }]),
        ]),
        workout('2026-02-27', [
          entry('Присед', [{ reps: '5', weight: '110' }]),
          entry('Жим', [{ reps: '5', weight: '85' }]),
        ]),
      ],
      noon('2026-02-27') + HOUR,
    )

    expect(buffs.map((b) => [b.exerciseName, b.isRecord])).toEqual([
      ['Жим', true],
      ['Присед', false],
    ])
  })
})

describe('buffsAsOf', () => {
  it('сегодня и будущее — «сейчас»', () => {
    const now = noon('2026-03-10')
    expect(buffsAsOf('2026-03-10', now)).toEqual({ asOf: now, live: true })
    expect(buffsAsOf('2026-03-15', now)).toEqual({ asOf: now, live: true })
  })
})

describe('formatBuffTimeLeft', () => {
  it('часы и минуты', () => {
    expect(formatBuffTimeLeft(BUFF_TTL_MS)).toBe('72ч')
    expect(formatBuffTimeLeft(67.5 * HOUR)).toBe('68ч')
    expect(formatBuffTimeLeft(43 * 60 * 1000)).toBe('43м')
    expect(formatBuffTimeLeft(-5)).toBe('0м')
  })
})
