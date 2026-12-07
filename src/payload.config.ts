// storage-adapter-import-placeholder
import { mongooseAdapter } from '@payloadcms/db-mongodb'
import { payloadCloudPlugin } from '@payloadcms/payload-cloud'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { Workouts } from './collections/Workouts'
import { WorkoutTemplates } from './collections/WorkoutTemplates'
import { Goals } from './collections/Goals'
import { GoalActivityRecords } from './collections/GoalActivityRecords'
import { Exercises } from './collections/Exercises'
import { MuscleGroups } from './collections/MuscleGroups'
import { BodyState } from './collections/BodyState'
import { BodyFat } from './collections/BodyFat'
import { BodyMeasurements } from './collections/BodyMeasurements'
import { BodyPhotos } from './collections/BodyPhotos'
import { Debts } from './collections/Debts'
import { PotentialDebts } from './collections/PotentialDebts'
import { PlannedPayments } from './collections/PlannedPayments'
import { DesiredExpenses } from './collections/DesiredExpenses'
import { Incomes } from './collections/Incomes'
import { Courses } from './collections/Courses'
import { Programs } from './collections/Programs'
import { Substances } from './collections/Substances'
import { SubstanceIntakes } from './collections/SubstanceIntakes'
import { AssistantNotes } from './collections/AssistantNotes'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [Users, Media, Workouts, WorkoutTemplates, Goals, GoalActivityRecords, Exercises, MuscleGroups, BodyState, BodyFat, BodyMeasurements, BodyPhotos, Debts, PotentialDebts, PlannedPayments, DesiredExpenses, Incomes, Courses, Programs, Substances, SubstanceIntakes, AssistantNotes],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: mongooseAdapter({
    url: process.env.DATABASE_URI || '',
  }),
  sharp,
  plugins: [
    payloadCloudPlugin(),
    // storage-adapter-placeholder
  ],
})
