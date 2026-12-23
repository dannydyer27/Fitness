import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { Exercise, Workout, WorkoutExercise } from '../types/database'

interface TemplateWithItems extends Workout {
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface WorkoutTemplatesProps {
  userId: string
  exercises: Exercise[]
  activeWorkoutId: string | null
  onStartWorkout: (workout: TemplateWithItems) => void
}

export function WorkoutTemplates({
  userId,
  exercises,
  activeWorkoutId,
  onStartWorkout,
}: WorkoutTemplatesProps) {
  const [templates, setTemplates] = useState<TemplateWithItems[]>([])
  const [title, setTitle] = useState('')
  const [type, setType] = useState('Strength')
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<string>('')
  const [exerciseId, setExerciseId] = useState<string>('')
  const [targetSets, setTargetSets] = useState(3)
  const [targetReps, setTargetReps] = useState('8-12')
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    if (exercises.length > 0 && !exerciseId) {
      setExerciseId(exercises[0].id)
    }
  }, [exercises, exerciseId])

  async function loadTemplates() {
    const { data: workoutsData, error: wErr } = await supabase
      .from('workouts')
      .select('id, user_id, title, type, date_scheduled, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    if (wErr) {
      setStatus(wErr.message)
      return
    }

    const workoutsList = (workoutsData as Workout[]) ?? []
    if (workoutsList.length === 0) {
      setTemplates([])
      return
    }

    const ids = workoutsList.map((w) => w.id)
    const { data: itemsData, error: iErr } = await supabase
      .from('workout_exercises')
      .select('id, workout_id, exercise_id, order_index, target_sets, target_reps')
      .in('workout_id', ids)
      .order('order_index', { ascending: true })

    if (iErr) {
      setStatus(iErr.message)
      return
    }

    const exerciseMap = new Map(exercises.map((e) => [e.id, e]))
    const grouped = new Map<string, (WorkoutExercise & { exercise?: Exercise })[]>()
    for (const row of (itemsData as WorkoutExercise[]) ?? []) {
      const list = grouped.get(row.workout_id) ?? []
      list.push({ ...row, exercise: exerciseMap.get(row.exercise_id) })
      grouped.set(row.workout_id, list)
    }

    const merged: TemplateWithItems[] = workoutsList.map((w) => ({
      ...w,
      items: grouped.get(w.id) ?? [],
    }))

    setTemplates(merged)
    if (!selectedWorkoutId && merged[0]) {
      setSelectedWorkoutId(merged[0].id)
    }
  }

  useEffect(() => {
    loadTemplates()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, exercises.length])

  async function handleCreateTemplate(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return

    const { data, error } = await supabase
      .from('workouts')
      .insert({
        user_id: userId,
        title: title.trim(),
        type: type.trim() || null,
      })
      .select('id, user_id, title, type, date_scheduled, created_at')
      .single()

    if (error) {
      setStatus(error.message)
      return
    }

    setTitle('')
    setSelectedWorkoutId((data as Workout).id)
    setStatus('Template created.')
    await loadTemplates()
  }

  async function handleAddExerciseToTemplate(e: FormEvent) {
    e.preventDefault()
    if (!selectedWorkoutId || !exerciseId) return

    const current = templates.find((t) => t.id === selectedWorkoutId)
    const nextOrder = current ? current.items.length : 0

    const { error } = await supabase.from('workout_exercises').insert({
      workout_id: selectedWorkoutId,
      exercise_id: exerciseId,
      order_index: nextOrder,
      target_sets: targetSets,
      target_reps: targetReps.trim() || null,
    })

    if (error) {
      setStatus(error.message)
      return
    }

    setStatus('Exercise added to template.')
    await loadTemplates()
  }

  return (
    <section className="space-y-4">
      <div className="grid md:grid-cols-2 gap-4">
        <form
          onSubmit={handleCreateTemplate}
          className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3"
        >
          <h3 className="font-semibold text-white">New Workout Template</h3>
          <input
            type="text"
            required
            placeholder="e.g. Upper Body A"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Type (Strength, Mobility, Hybrid)"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
          >
            Create template
          </button>
        </form>

        <form
          onSubmit={handleAddExerciseToTemplate}
          className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3"
        >
          <h3 className="font-semibold text-white">Add Exercise to Template</h3>
          <select
            value={selectedWorkoutId}
            onChange={(e) => setSelectedWorkoutId(e.target.value)}
            className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <select
            value={exerciseId}
            onChange={(e) => setExerciseId(e.target.value)}
            className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          >
            {exercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.category})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={1}
              value={targetSets}
              onChange={(e) => setTargetSets(Number(e.target.value))}
              placeholder="Sets"
              className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={targetReps}
              onChange={(e) => setTargetReps(e.target.value)}
              placeholder="Reps (e.g. 8-12 or 45s)"
              className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={!selectedWorkoutId || !exerciseId}
            className="rounded bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            Add to template
          </button>
        </form>
      </div>

      {status && <p className="text-xs text-emerald-400">{status}</p>}

      <div className="space-y-3">
        {templates.map((t) => (
          <div
            key={t.id}
            className="rounded-lg border border-slate-800 bg-slate-900 p-4 flex flex-wrap items-start justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h4 className="font-semibold text-white">{t.title}</h4>
                {t.type && (
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    {t.type}
                  </span>
                )}
              </div>
              {t.items.length === 0 ? (
                <p className="text-xs text-slate-400">No exercises attached yet.</p>
              ) : (
                <ol className="list-decimal list-inside text-xs text-slate-300 space-y-0.5">
                  {t.items.map((item) => (
                    <li key={item.id}>
                      {item.exercise?.name ?? item.exercise_id} — {item.target_sets ?? '?'} ×{' '}
                      {item.target_reps ?? '?'}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <button
              type="button"
              onClick={() => onStartWorkout(t)}
              className={`rounded px-3 py-1.5 text-sm font-medium ${
                activeWorkoutId === t.id
                  ? 'bg-emerald-700 text-white'
                  : 'bg-emerald-600 text-white hover:bg-emerald-500'
              }`}
            >
              {activeWorkoutId === t.id ? 'Active session' : 'Start workout'}
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}