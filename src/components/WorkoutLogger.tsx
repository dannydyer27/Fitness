import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { Exercise, WorkoutExercise, WorkoutLog } from '../types/database'
import { RestTimer, useWorkoutTimer } from './RestTimer'

interface ActiveTemplate {
  id: string
  title: string
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface WorkoutLoggerProps {
  userId: string
  exercises: Exercise[]
  activeTemplate: ActiveTemplate | null
}

export function WorkoutLogger({ userId, exercises, activeTemplate }: WorkoutLoggerProps) {
  const timer = useWorkoutTimer()
  const [selectedExerciseId, setSelectedExerciseId] = useState('')
  const [reps, setReps] = useState<string>('10')
  const [weightKg, setWeightKg] = useState<string>('40')
  const [durationSeconds, setDurationSeconds] = useState<string>('')
  const [restAfterSave, setRestAfterSave] = useState<number>(90)
  const [logs, setLogs] = useState<WorkoutLog[]>([])
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const firstTemplateEx = activeTemplate?.items[0]?.exercise_id
    if (firstTemplateEx) {
      setSelectedExerciseId(firstTemplateEx)
    } else if (exercises[0] && !selectedExerciseId) {
      setSelectedExerciseId(exercises[0].id)
    }
  }, [activeTemplate, exercises, selectedExerciseId])

  async function loadRecentLogs() {
    let query = supabase
      .from('workout_logs')
      .select(
        'id, user_id, workout_id, exercise_id, set_number, reps, weight_kg, duration_seconds, completed_at'
      )
      .eq('user_id', userId)
      .order('completed_at', { ascending: false })
      .limit(25)

    if (activeTemplate?.id) {
      query = query.eq('workout_id', activeTemplate.id)
    }

    const { data, error } = await query
    if (!error) {
      setLogs((data as WorkoutLog[]) ?? [])
    }
  }

  useEffect(() => {
    loadRecentLogs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, activeTemplate?.id])

  const exerciseNameMap = new Map(exercises.map((e) => [e.id, e.name]))

  const nextSetNumber =
    logs.filter((l) => l.exercise_id === selectedExerciseId).reduce((max, l) => Math.max(max, l.set_number), 0) +
    1

  async function handleLogSet(e: FormEvent) {
    e.preventDefault()
    if (!selectedExerciseId) return

    const parsedReps = reps.trim() ? Number(reps) : null
    const parsedWeight = weightKg.trim() ? Number(weightKg) : null
    const parsedDuration = durationSeconds.trim() ? Number(durationSeconds) : null

    const { error } = await supabase.from('workout_logs').insert({
      user_id: userId,
      workout_id: activeTemplate?.id ?? null,
      exercise_id: selectedExerciseId,
      set_number: nextSetNumber,
      reps: parsedReps,
      weight_kg: parsedWeight,
      duration_seconds: parsedDuration,
    })

    if (error) {
      setMessage(error.message)
      return
    }

    setMessage(`Saved set #${nextSetNumber} for ${exerciseNameMap.get(selectedExerciseId) ?? 'exercise'}.`)
    await loadRecentLogs()

    if (restAfterSave > 0) {
      timer.startCountdown(restAfterSave)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-white">
            {activeTemplate ? `Session: ${activeTemplate.title}` : 'Freestyle Session'}
          </h3>
          <p className="text-xs text-slate-400">Next set for selected exercise: #{nextSetNumber}</p>
        </div>
        <button
          type="button"
          onClick={() => timer.startStopwatch()}
          className="rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          Start hold stopwatch
        </button>
      </div>

      <RestTimer
        secondsLeft={timer.seconds}
        isRunning={timer.isRunning}
        mode={timer.mode}
        onTick={timer.tick}
        onToggle={timer.toggle}
        onReset={timer.reset}
      />

      <form
        onSubmit={handleLogSet}
        className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3"
      >
        <div className="grid sm:grid-cols-5 gap-3">
          <select
            value={selectedExerciseId}
            onChange={(e) => setSelectedExerciseId(e.target.value)}
            className="sm:col-span-2 rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          >
            {activeTemplate && activeTemplate.items.length > 0 && (
              <optgroup label="Template Exercises">
                {activeTemplate.items.map((item) => (
                  <option key={item.id} value={item.exercise_id}>
                    {item.exercise?.name ?? item.exercise_id} ({item.target_sets ?? '?'}×
                    {item.target_reps ?? '?'})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="All Exercises">
              {exercises.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </optgroup>
          </select>

          <input
            type="number"
            min={0}
            placeholder="Reps"
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          />

          <input
            type="number"
            step="0.5"
            min={0}
            placeholder="Weight (kg)"
            value={weightKg}
            onChange={(e) => setWeightKg(e.target.value)}
            className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          />

          <input
            type="number"
            min={0}
            placeholder="Hold (sec)"
            value={durationSeconds}
            onChange={(e) => setDurationSeconds(e.target.value)}
            className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            Auto-rest after save:
            <select
              value={restAfterSave}
              onChange={(e) => setRestAfterSave(Number(e.target.value))}
              className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs"
            >
              <option value={0}>Off</option>
              <option value={45}>45s</option>
              <option value={60}>60s</option>
              <option value={90}>90s</option>
              <option value={120}>120s</option>
            </select>
          </label>

          <button
            type="submit"
            className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
          >
            Save set #{nextSetNumber}
          </button>
        </div>
      </form>

      {message && <p className="text-xs text-emerald-400">{message}</p>}

      <div className="rounded-lg border border-slate-800 bg-slate-900 divide-y divide-slate-800">
        {logs.length === 0 ? (
          <p className="p-4 text-sm text-slate-400">No sets logged yet.</p>
        ) : (
          logs.map((row) => (
            <div key={row.id} className="px-4 py-2.5 text-sm flex items-center justify-between">
              <div>
                <span className="font-medium text-white">
                  {exerciseNameMap.get(row.exercise_id) ?? row.exercise_id}
                </span>
                <span className="ml-2 text-slate-400">Set #{row.set_number}</span>
              </div>
              <div className="text-slate-200 font-mono text-xs">
                {row.weight_kg != null ? `${row.weight_kg} kg` : ''}
                {row.weight_kg != null && row.reps != null ? ' × ' : ''}
                {row.reps != null ? `${row.reps} reps` : ''}
                {row.duration_seconds != null ? ` (${row.duration_seconds}s)` : ''}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  )
}