import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type {
  Exercise,
  WorkoutCategory,
  WorkoutExercise,
} from '../types/database'

interface ActiveTemplate {
  id: string
  title: string
  category?: WorkoutCategory
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface WorkoutLoggerProps {
  userId: string
  exercises: Exercise[]
  activeTemplate: ActiveTemplate | null
}

export function WorkoutLogger({
  userId,
  exercises,
  activeTemplate,
}: WorkoutLoggerProps) {
  const category: WorkoutCategory = activeTemplate?.category ?? 'Strength'
  const [selectedExerciseId, setSelectedExerciseId] = useState(
    activeTemplate?.items[0]?.exercise_id ?? exercises[0]?.id ?? ''
  )
  const [setNumber, setSetNumber] = useState('1')
  const [reps, setReps] = useState('8')
  const [weightKg, setWeightKg] = useState('')
  const [durationSeconds, setDurationSeconds] = useState('30')
  const [bothSides, setBothSides] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleLog(e: FormEvent) {
    e.preventDefault()
    if (!selectedExerciseId) return

    setError(null)
    setStatus(null)

    const payload = {
      user_id: userId,
      workout_id: activeTemplate?.id ?? null,
      exercise_id: selectedExerciseId,
      set_number: category === 'Yoga' ? 1 : Math.max(1, Number(setNumber) || 1),
      reps: category === 'Yoga' || !reps ? null : Number(reps),
      weight_kg: category === 'Strength' && weightKg ? Number(weightKg) : null,
      duration_seconds:
        category === 'Strength' || !durationSeconds
          ? null
          : Number(durationSeconds),
      both_sides: category === 'Yoga' ? false : bothSides,
    }

    const { error: insertErr } = await supabase.from('workout_logs').insert(payload)
    if (insertErr) {
      setError(insertErr.message)
      return
    }

    setStatus('Logged')
    setSetNumber((prev) => String((Number(prev) || 1) + 1))
  }

  return (
    <form onSubmit={handleLog} className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>Mode: {category}</span>
        {status && <span className="font-semibold text-orange-700">{status}</span>}
      </div>

      <select
        value={selectedExerciseId}
        onChange={(e) => setSelectedExerciseId(e.target.value)}
        className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
      >
        {exercises.map((ex) => (
          <option key={ex.id} value={ex.id}>
            {ex.name}
          </option>
        ))}
      </select>

      {category === 'Strength' && (
        <div className="grid grid-cols-3 gap-2">
          <input
            type="number"
            min={1}
            placeholder="Set #"
            value={setNumber}
            onChange={(e) => setSetNumber(e.target.value)}
            className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="number"
            min={1}
            placeholder="Reps"
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="number"
            step="0.5"
            placeholder="kg"
            value={weightKg}
            onChange={(e) => setWeightKg(e.target.value)}
            className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>
      )}

      {category === 'Core' && (
        <div className="grid grid-cols-3 gap-2">
          <input
            type="number"
            min={1}
            placeholder="Set #"
            value={setNumber}
            onChange={(e) => setSetNumber(e.target.value)}
            className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="number"
            min={0}
            placeholder="Reps (opt)"
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="number"
            min={0}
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
          className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
        />
      )}

      {category !== 'Yoga' && (
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={bothSides}
            onChange={(e) => setBothSides(e.target.checked)}
            className="rounded border-orange-300"
          />
          Both sides
        </label>
      )}

      {error && <p className="text-xs text-red-700">{error}</p>}

      <button
        type="submit"
        className="w-full rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-600"
      >
        Save log
      </button>
    </form>
  )
}