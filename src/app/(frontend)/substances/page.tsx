import { redirect } from 'next/navigation'

import { isAuthenticated } from '@/lib/auth'

// Раздел живёт вкладкой в «Теле»; прямой адрес /substances ведёт туда же
export default async function SubstancesPage() {
  const authenticated = await isAuthenticated()
  if (!authenticated) {
    redirect('/login')
  }

  redirect('/state?tab=substances')
}
