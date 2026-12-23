export type ExerciseCategory = 'Weights' | 'Core' | 'Yoga'
export type StravaActivityType = 'Run' | 'Swim'

export interface Exercise {
  id: string
  user_id: string | null
  name: string
  category: ExerciseCategory
  muscle_group: string | null
  created_at: string
}

export interface Workout {
  id: string
  user_id: string
  title: string
  type: string | null
  date_scheduled: string | null
  created_at: string
}

export interface WorkoutExercise {
  id: string
  workout_id: string
  exercise_id: string
  order_index: number
  target_sets: number | null
  target_reps: string | null
}

export interface WorkoutLog {
  id: string
  user_id: string
  workout_id: string | null
  exercise_id: string
  set_number: number
  reps: number | null
  weight_kg: number | null
  duration_seconds: number | null
  completed_at: string
}

export interface StravaActivity {
  strava_id: number
  user_id: string
  name: string
  type: StravaActivityType
  distance_m: number | null
  moving_time_s: number | null
  average_pace: number | null
  start_date: string
  synced_at: string
}