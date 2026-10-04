import * as migration_20260223_123924_seed_courses from './20260223_123924_seed_courses'
import * as migration_20260312_000000_seed_muscle_groups from './20260312_000000_seed_muscle_groups'

export const migrations = [
  {
    up: migration_20260223_123924_seed_courses.up,
    down: migration_20260223_123924_seed_courses.down,
    name: '20260223_123924_seed_courses',
  },
  {
    up: migration_20260312_000000_seed_muscle_groups.up,
    down: migration_20260312_000000_seed_muscle_groups.down,
    name: '20260312_000000_seed_muscle_groups',
  },
]
