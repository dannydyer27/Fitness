import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { Exercise, WorkoutCategory, WorkoutExercise } from '../types/database'

interface ActiveTemplate {
  id: string
  title: string
  category?: WorkoutCategory
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface WorkoutLoggerProps {
  userId: string
  activeTemplate: ActiveTemplate
  onExit: () => void
}

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function WorkoutLogger({
  userId,
  activeTemplate,
  onExit,
}: WorkoutLoggerProps) {
  const isStrength = (activeTemplate.category ?? 'Strength') === 'Strength'
  const initialDuration = isStrength
    ? 0
    : Math.max(1, activeTemplate.items[0]?.duration_seconds ?? 30)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [currentSet, setCurrentSet] = useState(1)
  const [reps, setReps] = useState('')
  const [weightKg, setWeightKg] = useState('')
  const [remainingSeconds, setRemainingSeconds] = useState(initialDuration)
  const [timerRunning, setTimerRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remainingRef = useRef(initialDuration)

  const currentItem = activeTemplate.items[currentIndex]
  const totalSets = Math.max(1, currentItem?.target_sets ?? 1)

  const advanceExercise = useCallback(() => {
    const nextItem = activeTemplate.items[currentIndex + 1]
    const nextDuration =
      !isStrength && nextItem
        ? Math.max(1, nextItem.duration_seconds ?? 30)
        : 0
    remainingRef.current = nextDuration
    setRemainingSeconds(nextDuration)
    setTimerRunning(false)
    setCurrentIndex(currentIndex + 1)
    setCurrentSet(1)
    setReps('')
    setWeightKg('')
    setError(null)
  }, [activeTemplate.items, currentIndex, isStrength])

  const saveTimedExercise = useCallback(async () => {
    if (!currentItem || isStrength || saving) return

    setError(null)
    setSaving(true)
    const { error: insertError } = await supabase.from('workout_logs').insert({
      user_id: userId,
      workout_id: activeTemplate.id,
      exercise_id: currentItem.exercise_id,
      set_number: 1,
      reps: null,
      weight_kg: null,
      duration_seconds: currentItem.duration_seconds ?? 30,
      both_sides: currentItem.both_sides,
    })

    if (insertError) {
      setError(insertError.message)
    } else {
      advanceExercise()
    }
    setSaving(false)
  }, [
    activeTemplate.id,
    advanceExercise,
    currentItem,
    isStrength,
    saving,
    userId,
  ])

  useEffect(() => {
    if (!timerRunning) return
    const interval = window.setInterval(() => {
      const next = Math.max(0, remainingRef.current - 1)
      remainingRef.current = next
      setRemainingSeconds(next)
      if (next === 0) {
        setTimerRunning(false)
        void saveTimedExercise()
      }
    }, 1000)
    return () => window.clearInterval(interval)
  }, [saveTimedExercise, timerRunning])

  async function handleLogSet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!currentItem || !isStrength || saving) return

    setError(null)
    setSaving(true)
    const { error: insertError } = await supabase.from('workout_logs').insert({
      user_id: userId,
      workout_id: activeTemplate.id,
      exercise_id: currentItem.exercise_id,
      set_number: currentSet,
      reps: Number(reps),
      weight_kg: weightKg ? Number(weightKg) : null,
      duration_seconds: null,
      both_sides: currentItem.both_sides,
    })

    if (insertError) {
      setError(insertError.message)
    } else if (currentSet >= totalSets) {
      advanceExercise()
    } else {
      setCurrentSet((set) => set + 1)
      setReps('')
      setWeightKg('')
    }
    setSaving(false)
  }

  function handleSkipExercise() {
    if (saving) return
    setError(null)
    advanceExercise()
  }

  if (activeTemplate.items.length === 0) {
    return (
      <section className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50 p-5">
        <p className="text-sm text-slate-700">This workout has no exercises yet.</p>
        <button
          type="button"
          onClick={onExit}
          className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600"
        >
          Back to home
        </button>
      </section>
    )
  }

  if (!currentItem) {
    return (
      <section className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50 p-5 text-center">
        <p className="text-2xl" aria-hidden="true">✓</p>
        <h2 className="text-lg font-semibold text-slate-900">Workout complete</h2>
        <p className="text-sm text-slate-600">Nice work. Your completed exercises have been saved.</p>
        <button
          type="button"
          onClick={onExit}
          className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600"
        >
          Finish workout
        </button>
      </section>
    )
  }

  const exerciseName = currentItem.exercise?.name ?? 'Exercise'

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>{activeTemplate.title}</span>
          <span>
            Exercise {currentIndex + 1} of {activeTemplate.items.length}
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-orange-100">
          <div
            className="h-full rounded-full bg-orange-500 transition-all"
            style={{
              width: `${((currentIndex + 1) / activeTemplate.items.length) * 100}%`,
            }}
          />
        </div>
        <h2 className="mt-5 text-xl font-semibold text-slate-900">{exerciseName}</h2>
        <p className="mt-1 text-sm text-slate-600">
          {isStrength
            ? `${totalSets} ${totalSets === 1 ? 'set' : 'sets'} · ${currentItem.target_reps ?? 'reps'} reps`
            : `Timed · ${formatTime(Math.max(1, currentItem.duration_seconds ?? 30))}`}
          {currentItem.both_sides ? ' · Both sides' : ''}
        </p>
        {currentItem.notes && (
          <p className="mt-2 rounded-lg bg-white/80 px-3 py-2 text-sm text-slate-700">
            {currentItem.notes}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
        {isStrength ? (
          <form onSubmit={handleLogSet} className="space-y-4">
            <p className="text-sm font-medium text-slate-700">
              Set {currentSet} of {totalSets}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Reps
                <input
                  type="number"
                  min={1}
                  required
                  value={reps}
                  onChange={(event) => setReps(event.target.value)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2.5 text-base text-slate-900"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                Weight (kg)
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={weightKg}
                  onChange={(event) => setWeightKg(event.target.value)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2.5 text-base text-slate-900"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
            >
              {saving ? 'Saving...' : currentSet < totalSets ? 'Save set' : 'Save and continue'}
            </button>
          </form>
        ) : (
          <div className="space-y-4 text-center">
            <p className="font-mono text-5xl font-semibold tabular-nums text-slate-900">
              {formatTime(remainingSeconds)}
            </p>
            {remainingSeconds === 0 && error ? (
              <button
                type="button"
                onClick={() => void saveTimedExercise()}
                disabled={saving}
                className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Retry save'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTimerRunning((running) => !running)}
                disabled={saving}
                className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
              >
                {timerRunning ? 'Pause' : 'Start'}
              </button>
            )}
          </div>
        )}

        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

        <button
          type="button"
          onClick={handleSkipExercise}
          disabled={saving}
          className="mt-3 w-full rounded-xl border border-orange-300 bg-white px-4 py-3 text-sm font-semibold text-orange-900 hover:bg-orange-100 disabled:opacity-60"
        >
          Skip exercise
        </button>
      </div>
    </section>
  )
}
