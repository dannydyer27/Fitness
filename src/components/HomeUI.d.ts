import type { ReactElement } from 'react'

export interface HomeWorkout {
  id: string | number
  title: string
  category: string
  items?: HomeWorkoutExercise[]
}

export interface HomeWorkoutExercise {
  id?: string
  target_sets?: number | null
  target_reps?: string | null
  duration_seconds?: number | null
  both_sides?: boolean
  exercise?: { name: string } | null
}

export interface RecentWorkout {
  id: string | number
  title: string
  category: string
  detail?: string | null
  date: string
}

export function SportIcon(props: { category: string; size?: number }): ReactElement
export function TabIcon(props: {
  name: 'home' | 'history' | 'plan' | 'builder' | 'currentWorkout'
}): ReactElement
export function HomeContent(props: {
  workouts?: HomeWorkout[]
  recent?: RecentWorkout[]
  onStart?: (id: string | number) => void
}): ReactElement
