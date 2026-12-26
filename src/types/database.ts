export type ExerciseCategory = 'Weights' | 'Core' | 'Yoga'
export type WorkoutCategory = 'Strength' | 'Core' | 'Yoga'

export interface Exercise {
  id: string
  user_id: string | null
  name: string
  category: ExerciseCategory
  muscle_group: string | null
  image_path: string | null
  instructions?: string | null
  created_at: string
}

export interface Workout {
 id: string
  user_id: string
  title: string
  category: WorkoutCategory
  notes: string | null
  created_at: string
}

export interface WorkoutExercise {
  id: string
  workout_id: string
  exercise_id: string
  order_index: number
  target_sets: number | null
  target_reps: string | null
  duration_seconds: number | null
  both_sides: boolean
  notes: string | null
  exercise?: Exercise
}

export interface WorkoutLog {
  id: string
  user_id: string
  workout_id: string | null
  session_id: string | null
  exercise_id: string
  order_index: number
  set_number: number
  reps: number | null
  weight_kg: number | null
  duration_seconds: number | null
  both_sides: boolean
  completed_at: string
}

export interface WorkoutSession {
  id: string
  user_id: string
  workout_id: string | null
  workout_title: string
  category: WorkoutCategory
  completed_at: string
}

export interface StravaActivity {
  strava_id: number
  user_id: string
  name: string
  type: 'Run' | 'Swim' | string
  distance_m: number | null
  moving_time_s: number | null
  average_pace: number | null
  start_date: string
  synced_at: string
}