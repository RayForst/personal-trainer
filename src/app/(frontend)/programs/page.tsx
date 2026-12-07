import { redirect } from 'next/navigation'
import React from 'react'

import { isAuthenticated } from '@/lib/auth'
import ProgramsListComponent from './components/ProgramsList'

export default async function ProgramsPage() {
  const authenticated = await isAuthenticated()
  if (!authenticated) {
    redirect('/login')
  }

  return <ProgramsListComponent />
}
