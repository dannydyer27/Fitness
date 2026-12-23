import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type {
  Exercise,
  Workout,
  WorkoutCategory,
  WorkoutExercise,
} from '../types/database'

export interface WorkoutWithItems extends Workout {
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface WorkoutTemplatesProps {
  userId: string
  exercises: Exercise[]
  activeWorkoutId: string | null
  onStartWorkout: (workout: WorkoutWithItems) => void
}

export function WorkoutTemplates({
  userId,
  exercises,
  activeWorkoutId,
  onStartWorkout,
}: WorkoutTemplatesProps) {
  const [workouts, setWorkouts] = useState<WorkoutWithItems[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<WorkoutCategory>('Strength')
  const [exerciseId, setExerciseId] = useState('')
  const [targetSets, setTargetSets] = useState('3')
  const [targetReps, setTargetReps] = useState('8-10')
  const [durationSeconds, setDurationSeconds] = useState('30')
  const [bothSides, setBothSides] = useState(false)
  const [notes, setNotes] = useState('')
  const [draftItems, setDraftItems] = useState<
    {
      exercise_id: string
      target_sets: number | null
      target_reps: string | null
      duration_seconds: number | null
      both_sides: boolean
      notes: string | null
    }[]
  >([])

  useEffect(() => {
    if (!exerciseId && exercises.length > 0) {
      setExerciseId(exercises[0].id)
    }
  }, [exercises, exerciseId])

  useEffect(() => {
    if (category === 'Strength') {
      setTargetSets((prev) => prev || '3')
      setTargetReps((prev) => prev || '8-10')
      setDurationSeconds('')
    } else if (category === 'Core') {
      setTargetSets('')
      setTargetReps((prev) => prev || '10')
      setDurationSeconds((prev) => prev || '30')
    } else {
      setTargetSets('')
      setTargetReps('')
      setDurationSeconds((prev) => prev || '45')
    }
    setDraftItems([])
  }, [category])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError(null)

      const { data: workoutRows, error: wErr } = await supabase
        .from('workouts')
        .select('id, user_id, title, category, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })

      if (wErr) {
        if (active) {
          setError(wErr.message)
          setLoading(false)
        }
        return
      }

      const ids = (workoutRows ?? []).map((w) => w.id)
      let itemsByWorkout = new Map<string, WorkoutExercise[]>()

      if (ids.length > 0) {
        const { data: itemRows, error: iErr } = await supabase
          .from('workout_exercises')
          .select(
            'id, workout_id, exercise_id, order_index, target_sets, target_reps, duration_seconds, both_sides, notes'
          )
          .in('workout_id', ids)
          .order('order_index', { ascending: true })

        if (iErr) {
          if (active) {
            setError(iErr.message)
            setLoading(false)
          }
          return
        }

        for (const row of (itemRows as WorkoutExercise[]) ?? []) {
          const list = itemsByWorkout.get(row.workout_id) ?? []
          list.push(row)
          itemsByWorkout.set(row.workout_id, list)
        }
      }

      const exerciseMap = new Map(exercises.map((e) => [e.id, e]))
      const hydrated: WorkoutWithItems[] = ((workoutRows as Workout[]) ?? []).map((w) => ({
        ...w,
        category: (w.category as WorkoutCategory) ?? 'Strength',
        items: (itemsByWorkout.get(w.id) ?? []).map((item) => ({
          ...item,
          exercise: exerciseMap.get(item.exercise_id),
        })),
      }))

      if (active) {
        setWorkouts(hydrated)
        setLoading(false)
      }
    }

    load()
    return () => {
      active = false
    }
  }, [userId, exercises])

  function handleAddDraftItem() {
    if (!exerciseId) return

    const parsedSets =
      category === 'Strength' ? Math.max(1, Number(targetSets) || 3) : null
    const parsedReps =
      category === 'Yoga' ? null : targetReps.trim() || null
    const parsedDuration =
      category === 'Strength'
        ? null
        : Math.max(1, Number(durationSeconds) || 30)

    if (category === 'Strength' && !parsedReps) {
      setError('Strength workouts require target reps.')
      return
    }
    if (category === 'Core' && !parsedReps && !parsedDuration) {
      setError('Core workouts require reps or duration in seconds.')
      return
    }
    if (category === 'Yoga' && !parsedDuration) {
      setError('Yoga workouts require duration in seconds.')
      return
    }

    setError(null)
    setDraftItems((prev) => [
      ...prev,
      {
        exercise_id: exerciseId,
        target_sets: parsedSets,
        target_reps: parsedReps,
        duration_seconds: parsedDuration,
        both_sides: bothSides,
        notes: notes.trim() || null,
      },
    ])
    setNotes('')
  }

  async function handleCreateTemplate(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || draftItems.length === 0) {
      setError('Add a workout title and at least one exercise.')
      return
    }

    setError(null)
    const { data: createdWorkout, error: wErr } = await supabase
      .from('workouts')
      .insert({
        user_id: userId,
        title: title.trim(),
        category,
      })
      .select('id, user_id, title, category, created_at')
      .single()

    if (wErr || !createdWorkout) {
      setError(wErr?.message ?? 'Failed to create workout.')
      return
    }

    const payload = draftItems.map((item, idx) => ({
      workout_id: createdWorkout.id,
      exercise_id: item.exercise_id,
      order_index: idx + 1,
      target_sets: item.target_sets,
      target_reps: item.target_reps,
      duration_seconds: item.duration_seconds,
      both_sides: item.both_sides,
      notes: item.notes,
    }))

    const { data: insertedItems, error: iErr } = await supabase
      .from('workout_exercises')
      .insert(payload)
      .select(
        'id, workout_id, exercise_id, order_index, target_sets, target_reps, duration_seconds, both_sides, notes'
      )

    if (iErr) {
      setError(iErr.message)
      return
    }

    const exerciseMap = new Map(exercises.map((ex) => [ex.id, ex]))
    const hydrated: WorkoutWithItems = {
      ...(createdWorkout as Workout),
      items: ((insertedItems as WorkoutExercise[]) ?? []).map((item) => ({
        ...item,
        exercise: exerciseMap.get(item.exercise_id),
      })),
    }

    setWorkouts((prev) => [hydrated, ...prev])
    setTitle('')
    setDraftItems([])
  }

  const exerciseMap = new Map(exercises.map((ex) => [ex.id, ex.name]))

  return (
    <div className="space-y-4">
      <form onSubmit={handleCreateTemplate} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">New workout template</h2>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as WorkoutCategory)}
            className="rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
          >
            <option value="Strength">Strength (sets + reps)</option>
            <option value="Core">Core (reps or time)</option>
            <option value="Yoga">Yoga (time only)</option>
          </select>
        </div>

        <input
          type="text"
          required
          placeholder="Template title (e.g. Base Workout)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
        />

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            value={exerciseId}
            onChange={(e) => setExerciseId(e.target.value)}
            className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {exercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>

          {category === 'Strength' && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                placeholder="Sets"
                value={targetSets}
                onChange={(e) => setTargetSets(e.target.value)}
                className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
              <input
                type="text"
                placeholder="Reps (e.g. 8-10)"
                value={targetReps}
                onChange={(e) => setTargetReps(e.target.value)}
                className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
          )}

          {category === 'Core' && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Reps (opt)"
                value={targetReps}
                onChange={(e) => setTargetReps(e.target.value)}
                className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
              <input
                type="number"
                min={1}
                placeholder="Secs (opt)"
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value)}
                className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
          )}

          {category === 'Yoga' && (
            <input
              type="number"
              min={1}
              placeholder="Duration (secs)"
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(e.target.value)}
              className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            placeholder="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <label className="flex items-center gap-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={bothSides}
              onChange={(e) => setBothSides(e.target.checked)}
              className="rounded border-orange-300"
            />
            Both sides
          </label>
          <button
            type="button"
            onClick={handleAddDraftItem}
            className="rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs font-semibold text-orange-900 hover:bg-orange-100"
          >
            + Add
          </button>
        </div>

        {draftItems.length > 0 && (
          <ul className="divide-y divide-orange-200 rounded-xl border border-orange-200 bg-white text-xs">
            {draftItems.map((item, idx) => (
              <li
                key={`${item.exercise_id}-${idx}`}
                className="flex items-center justify-between px-3 py-2"
              >
                <span className="font-medium text-slate-900">
                  {idx + 1}. {exerciseMap.get(item.exercise_id) ?? item.exercise_id}
                </span>
                <span className="text-slate-600">
                  {item.target_sets ? `${item.target_sets}×` : ''}
                  {item.target_reps ? `${item.target_reps} reps` : ''}
                  {item.duration_seconds ? ` ${item.duration_seconds}s` : ''}
                  {item.both_sides ? ' · both sides' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}

        <button
          type="submit"
          className="w-full rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-600"
        >
          Save template
        </button>
      </form>

      {error && <p className="text-xs text-red-700">{error}</p>}

      {loading ? (
        <p className="text-xs text-slate-600">Loading templates...</p>
      ) : (
        <div className="space-y-2 pt-2">
          {workouts.map((w) => (
            <div
              key={w.id}
              className="flex items-center justify-between rounded-xl border border-orange-200 bg-white p-3"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">{w.title}</p>
                <p className="text-xs text-slate-600">
                  {w.category} · {w.items.length} exercises
                </p>
              </div>
              <button
                type="button"
                onClick={() => onStartWorkout(w)}
                className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
              >
                {activeWorkoutId === w.id ? 'Active' : 'Start'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}