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

function formatLogMetric(row: WorkoutLog) {
  const parts: string[] = []
  if (row.weight_kg != null) parts.push(`${row.weight_kg} kg`)
  if (row.reps != null) parts.push(`${row.reps} reps`)
  if (row.duration_seconds != null) parts.push(`${row.duration_seconds}s`)
  return parts.length > 0 ? parts.join(' × ') : 'Completed'
}

function playTimerChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 880
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.18)
  } catch {
    // Ignore audio errors when autoplay is blocked
  }
}

export function WorkoutLogger({ userId, exercises, activeTemplate }: WorkoutLoggerProps) {
  const timer = useWorkoutTimer()
  const [selectedExerciseId, setSelectedExerciseId] = useState('')
  const [reps, setReps] = useState<string>('10')
  const [weightKg, setWeightKg] = useState<string>('40')
  const [durationSeconds, setDurationSeconds] = useState<string>('')
  const [restAfterSave, setRestAfterSave] = useState<number>(90)
  const [logs, setLogs] = useState<WorkoutLog[]>([])
  const [previousBest, setPreviousBest] = useState<WorkoutLog | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [restFinished, setRestFinished] = useState(false)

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

  async function loadPreviousExerciseLog(exerciseId: string) {
    if (!exerciseId) {
      setPreviousBest(null)
      return
    }

    const { data, error } = await supabase
      .from('workout_logs')
      .select(
        'id, user_id, workout_id, exercise_id, set_number, reps, weight_kg, duration_seconds, completed_at'
      )
      .eq('user_id', userId)
      .eq('exercise_id', exerciseId)
      .order('completed_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!error) {
      setPreviousBest((data as WorkoutLog | null) ?? null)
    }
  }

  useEffect(() => {
    loadRecentLogs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, activeTemplate?.id])

  useEffect(() => {
    loadPreviousExerciseLog(selectedExerciseId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, selectedExerciseId])

  function handleTimerTick() {
    const wasCountdown = timer.mode === 'countdown'
    const wasRunning = timer.isRunning
    const currentSeconds = timer.seconds
    timer.tick()
    if (wasCountdown && wasRunning && currentSeconds === 1) {
      setRestFinished(true)
      playTimerChime()
    }
  }

  const exerciseNameMap = new Map(exercises.map((e) => [e.id, e.name]))

  const nextSetNumber =
    logs
      .filter((l) => l.exercise_id === selectedExerciseId)
      .reduce((max, l) => Math.max(max, l.set_number), 0) + 1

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

    setRestFinished(false)
    setMessage(`Saved set #${nextSetNumber} for ${exerciseNameMap.get(selectedExerciseId) ?? 'exercise'}.`)
    await Promise.all([loadRecentLogs(), loadPreviousExerciseLog(selectedExerciseId)])

    if (restAfterSave > 0) {
      timer.startCountdown(restAfterSave)
    }
  }

  async function handleDeleteSet(logId: string) {
    setDeletingId(logId)
    const { error } = await supabase
      .from('workout_logs')
      .delete()
      .eq('id', logId)
      .eq('user_id', userId)

    setDeletingId(null)
    if (error) {
      setMessage(error.message)
      return
    }

    setLogs((prev) => prev.filter((row) => row.id !== logId))
    setMessage('Deleted set.')
    await loadPreviousExerciseLog(selectedExerciseId)
  }

  function applyPreviousValues() {
    if (!previousBest) return
    if (previousBest.reps != null) setReps(String(previousBest.reps))
    if (previousBest.weight_kg != null) setWeightKg(String(previousBest.weight_kg))
    if (previousBest.duration_seconds != null) setDurationSeconds(String(previousBest.duration_seconds))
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
          onClick={() => {
            setRestFinished(false)
            timer.startStopwatch()
          }}
          className="rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          Start hold stopwatch
        </button>
      </div>

      <RestTimer
        secondsLeft={timer.seconds}
        isRunning={timer.isRunning}
        mode={timer.mode}
        onTick={handleTimerTick}
        onToggle={() => {
          setRestFinished(false)
          timer.toggle()
        }}
        onReset={(sec) => {
          setRestFinished(false)
          timer.reset(sec)
        }}
      />

      {restFinished && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200 flex items-center justify-between">
          <span>Rest complete — ready for your next set.</span>
          <button
            type="button"
            onClick={() => setRestFinished(false)}
            className="underline hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      <form
        onSubmit={handleLogSet}
        className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-400">
            {previousBest ? (
              <>
                Last logged:{' '}
                <strong className="text-slate-200 font-mono">{formatLogMetric(previousBest)}</strong>{' '}
                (Set #{previousBest.set_number})
              </>
            ) : (
              'No previous log for this exercise yet'
            )}
          </span>
          {previousBest && (
            <button
              type="button"
              onClick={applyPreviousValues}
              className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
            >
              Use last values
            </button>
          )}
        </div>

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
            <div key={row.id} className="px-4 py-2.5 text-sm flex items-center justify-between gap-3">
              <div>
                <span className="font-medium text-white">
                  {exerciseNameMap.get(row.exercise_id) ?? row.exercise_id}
                </span>
                <span className="ml-2 text-slate-400">Set #{row.set_number}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-slate-200 font-mono text-xs">{formatLogMetric(row)}</span>
                <button
                  type="button"
                  disabled={deletingId === row.id}
                  onClick={() => handleDeleteSet(row.id)}
                  className="rounded bg-slate-800 px-2 py-1 text-xs text-rose-300 hover:bg-rose-950 hover:text-rose-200 disabled:opacity-50"
                >
                  {deletingId === row.id ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  )
}