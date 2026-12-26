import type { ReactElement } from 'react'

export interface HomeWorkout {
  id: string | number
  title: string
  category: string
  note?: string
}

export interface RecentWorkout {
  id: string | number
  title: string
  category: string
  detail?: string | null
  date: string
}

export function SportIcon(props: { category: string; size?: number }): ReactElement
export function TabIcon(props: { name: 'home' | 'history' | 'builder' }): ReactElement
export function HomeContent(props: {
  workouts?: HomeWorkout[]
  recent?: RecentWorkout[]
  onStart?: (id: any) => void
}): ReactElement
