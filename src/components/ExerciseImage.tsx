import type { Exercise } from '../types/database'
import { supabase } from '../lib/supabase'

interface ExerciseImageProps {
  exercise: Pick<Exercise, 'image_path' | 'name'>
  className: string
  onError?: () => void
}

export function ExerciseImage({ exercise, className, onError }: ExerciseImageProps) {
  const url = exercise.image_path
    ? supabase.storage.from('exercise-images').getPublicUrl(exercise.image_path).data.publicUrl
    : null

  if (!url) return null

  return (
    <img
      src={url}
      alt={exercise.name}
      loading="lazy"
      className={className}
      onError={onError}
    />
  )
}
