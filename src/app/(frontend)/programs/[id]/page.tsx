import { redirect } from 'next/navigation'
import React from 'react'

import { isAuthenticated } from '@/lib/auth'
import ProgramPageComponent from '../components/ProgramPage'

export default async function ProgramPage({ params }: { params: Promise<{ id: string }> }) {
  const authenticated = await isAuthenticated()
  if (!authenticated) {
    redirect('/login')
  }

  const { id } = await params
  return <ProgramPageComponent programId={id} />
}
