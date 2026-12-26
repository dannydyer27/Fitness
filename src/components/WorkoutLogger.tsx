import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { Exercise, WorkoutCategory, WorkoutExercise } from '../types/database'
import { ExerciseImage } from './ExerciseImage'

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

interface SetEntry {
  reps: string
  weightKg: string
}

type PreviousPerformance =
  | {
      exerciseId: string
      status: 'loaded'
      result: { reps: number | null; weight_kg: number | null } | null
    }
  | { exerciseId: string; status: 'error'; message: string }

function createSetEntries(item?: WorkoutExercise): SetEntry[] {
  return Array.from({ length: Math.max(1, item?.target_sets ?? 1) }, () => ({
    reps: '',
    weightKg: '',
  }))
}

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function formatElapsed(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  if (hours === 0) return formatTime(seconds)

  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

const TIMED_EXERCISE_REST_SECONDS = 5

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
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [instructionsOpenFor, setInstructionsOpenFor] = useState<string | null>(null)
  const [setEntries, setSetEntries] = useState(() =>
    createSetEntries(activeTemplate.items[0])
  )
  const [remainingSeconds, setRemainingSeconds] = useState(initialDuration)
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerPhase, setTimerPhase] = useState<'exercise' | 'rest'>('exercise')
  const [currentSide, setCurrentSide] = useState<'left' | 'right'>('left')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [audioMessage, setAudioMessage] = useState<string | null>(null)
  const [wakeLockMessage, setWakeLockMessage] = useState<string | null>(() =>
    typeof navigator !== 'undefined' && !('wakeLock' in navigator)
      ? 'This browser cannot keep the screen awake during workouts.'
      : null
  )
  const remainingRef = useRef(initialDuration)
  const audioContextRef = useRef<AudioContext | null>(null)
  const completionIdRef = useRef<string | null>(null)
  const exerciseRefs = useRef<(HTMLElement | null)[]>([])
  const previousIndexRef = useRef(currentIndex)
  const [previousPerformance, setPreviousPerformance] =
    useState<PreviousPerformance | null>(null)

  const currentItem = activeTemplate.items[currentIndex]
  const totalSets = Math.max(1, currentItem?.target_sets ?? 1)

  useEffect(() => {
    const startedAt = Date.now()
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (previousIndexRef.current === currentIndex) return
    previousIndexRef.current = currentIndex
    exerciseRefs.current[currentIndex]?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }, [currentIndex])

  useEffect(() => {
    const exerciseId = currentItem?.exercise_id
    if (!isStrength || !exerciseId) return

    let active = true

    async function loadPreviousPerformance() {
      const { data, error: queryError } = await supabase
        .from('workout_logs')
        .select('reps, weight_kg')
        .eq('user_id', userId)
        .eq('exercise_id', exerciseId)
        .order('completed_at', { ascending: false })
        .order('set_number', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (!active) return
      if (queryError) {
        setPreviousPerformance({
          exerciseId,
          status: 'error',
          message: queryError.message,
        })
      } else {
        setPreviousPerformance({
          exerciseId,
          status: 'loaded',
          result: data,
        })
      }
    }

    void loadPreviousPerformance()
    return () => {
      active = false
    }
  }, [currentItem?.exercise_id, isStrength, userId])

  const prepareAudio = useCallback(() => {
    let message: string | null = null
    if (!('AudioContext' in window)) {
      message = 'This browser does not support workout audio cues.'
    } else {
      try {
        audioContextRef.current ??= new window.AudioContext()
        if (audioContextRef.current.state === 'suspended') {
          void audioContextRef.current.resume().catch((audioError: unknown) => {
            const detail = audioError instanceof Error ? ` ${audioError.message}` : ''
            setAudioMessage((current) =>
              [current, `Could not enable workout audio.${detail}`]
                .filter(Boolean)
                .join(' ')
            )
          })
        }
      } catch (audioError) {
        const detail = audioError instanceof Error ? ` ${audioError.message}` : ''
        message = `Could not enable workout audio.${detail}`
      }
    }

    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      message = [message, 'Voice announcements are not supported by this browser.']
        .filter(Boolean)
        .join(' ')
    }
    setAudioMessage(message)
  }, [])

  const playBeep = useCallback((frequency: number) => {
    const context = audioContextRef.current
    if (!context) return

    try {
      const oscillator = context.createOscillator()
      const volume = context.createGain()
      oscillator.frequency.value = frequency
      oscillator.type = 'sine'
      volume.gain.setValueAtTime(0.18, context.currentTime)
      volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.2)
      oscillator.connect(volume)
      volume.connect(context.destination)
      oscillator.start()
      oscillator.stop(context.currentTime + 0.2)
    } catch (audioError) {
      const message = audioError instanceof Error ? ` ${audioError.message}` : ''
      setAudioMessage(`Could not play workout audio.${message}`)
    }
  }, [])

  const playCompletionBeeps = useCallback(() => {
    for (const delay of [0, 300, 600]) {
      window.setTimeout(() => playBeep(880), delay)
    }
  }, [playBeep])

  const announceNextExercise = useCallback(() => {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      setAudioMessage('Voice announcements are not supported by this browser.')
      return
    }

    const currentItem = activeTemplate.items[currentIndex]
    const nextItem = activeTemplate.items[currentIndex + 1]
    const announcement =
      currentItem?.both_sides && currentSide === 'left'
        ? `Switch to the right side: ${currentItem.exercise?.name ?? 'this exercise'}`
        : nextItem
          ? `Next exercise: ${nextItem.exercise?.name ?? 'the next exercise'}`
          : 'Final exercise. Workout complete after this.'

    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(announcement)
      utterance.onerror = () => {
        setAudioMessage('Could not announce the next exercise.')
      }
      window.speechSynthesis.speak(utterance)
    } catch (speechError) {
      const message = speechError instanceof Error ? ` ${speechError.message}` : ''
      setAudioMessage(`Could not announce the next exercise.${message}`)
    }
  }, [activeTemplate.items, currentIndex, currentSide])

  const saveWorkoutCompletion = useCallback(async () => {
    setError(null)
    setSaving(true)
    const completionId = completionIdRef.current ?? crypto.randomUUID()
    completionIdRef.current = completionId

    const { error: insertError } = await supabase.from('workout_sessions').upsert(
      {
        id: completionId,
        user_id: userId,
        workout_id: activeTemplate.id,
        workout_title: activeTemplate.title,
        category: activeTemplate.category ?? 'Strength',
      },
      { onConflict: 'id', ignoreDuplicates: true }
    )

    if (insertError) {
      setError(insertError.message)
    }
    setSaving(false)
  }, [activeTemplate.category, activeTemplate.id, activeTemplate.title, userId])

  const advanceExercise = useCallback((startNextTimedExercise = false) => {
    const nextItem = activeTemplate.items[currentIndex + 1]
    const nextDuration =
      !isStrength && nextItem
        ? Math.max(1, nextItem.duration_seconds ?? 30)
        : 0
    const shouldStartNext = !isStrength && Boolean(nextItem) && startNextTimedExercise
    if (shouldStartNext) {
      prepareAudio()
      playBeep(880)
    }
    remainingRef.current = nextDuration
    setRemainingSeconds(nextDuration)
    setTimerRunning(shouldStartNext)
    setCurrentIndex(currentIndex + 1)
    setSetEntries(createSetEntries(nextItem))
    setError(null)
  }, [activeTemplate.items, currentIndex, isStrength, playBeep, prepareAudio])

  const advanceTimedItem = useCallback(() => {
    const nextIndex = currentIndex + 1
    if (nextIndex >= activeTemplate.items.length) {
      setTimerRunning(false)
      setCurrentIndex(activeTemplate.items.length)
      void saveWorkoutCompletion()
      return
    }

    setCurrentIndex(nextIndex)
    setCurrentSide('left')
    setTimerPhase('rest')
    remainingRef.current = TIMED_EXERCISE_REST_SECONDS
    setRemainingSeconds(TIMED_EXERCISE_REST_SECONDS)
    setTimerRunning(true)
    setError(null)
  }, [activeTemplate.items.length, currentIndex, saveWorkoutCompletion])

  const advanceTimedExercise = useCallback(() => {
    const item = activeTemplate.items[currentIndex]
    if (item?.both_sides && currentSide === 'left') {
      const duration = Math.max(1, item.duration_seconds ?? 30)
      setCurrentSide('right')
      remainingRef.current = duration
      setRemainingSeconds(duration)
      playBeep(880)
      return
    }

    advanceTimedItem()
  }, [activeTemplate.items, advanceTimedItem, currentIndex, currentSide, playBeep])

  useEffect(() => {
    if (!('wakeLock' in navigator)) return

    let active = true
    let wakeLock: WakeLockSentinel | null = null
    const wakeLockApi = navigator.wakeLock

    async function requestWakeLock() {
      try {
        wakeLock = await wakeLockApi.request('screen')
        if (!active) {
          await wakeLock.release()
          return
        }
        setWakeLockMessage(null)
        wakeLock.addEventListener(
          'release',
          () => {
            wakeLock = null
            if (active && document.visibilityState === 'visible') {
              setWakeLockMessage('The screen may lock during your workout.')
            }
          },
          { once: true }
        )
      } catch (wakeLockError) {
        if (active) {
          const message =
            wakeLockError instanceof Error ? ` ${wakeLockError.message}` : ''
          setWakeLockMessage(`Could not keep the screen awake.${message}`)
        }
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible' && !wakeLock) {
        void requestWakeLock()
      }
    }

    void requestWakeLock()
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      active = false
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (wakeLock) void wakeLock.release()
    }
  }, [])

  useEffect(() => {
    if (!timerRunning) return
    const interval = window.setInterval(() => {
      const next = Math.max(0, remainingRef.current - 1)
      remainingRef.current = next
      setRemainingSeconds(next)
      if (timerPhase === 'exercise' && next === 10) {
        playBeep(660)
        announceNextExercise()
      }
      if (next === 0) {
        if (timerPhase === 'rest') {
          const duration = Math.max(1, currentItem?.duration_seconds ?? 30)
          setTimerPhase('exercise')
          remainingRef.current = duration
          setRemainingSeconds(duration)
          playBeep(880)
        } else {
          playCompletionBeeps()
          advanceTimedExercise()
        }
      }
    }, 1000)
    return () => window.clearInterval(interval)
  }, [
    advanceTimedExercise,
    announceNextExercise,
    currentItem?.duration_seconds,
    playCompletionBeeps,
    playBeep,
    timerPhase,
    timerRunning,
  ])

  async function handleLogSet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!currentItem || !isStrength || saving) return
    if (setEntries.length !== totalSets || setEntries.some((set) => !set.reps)) {
      setError('Enter reps for every set before saving.')
      return
    }

    setError(null)
    setSaving(true)
    const { error: insertError } = await supabase.from('workout_logs').insert(
      setEntries.map((set, index) => ({
        user_id: userId,
        workout_id: activeTemplate.id,
        exercise_id: currentItem.exercise_id,
        set_number: index + 1,
        reps: Number(set.reps),
        weight_kg: set.weightKg ? Number(set.weightKg) : null,
        duration_seconds: null,
        both_sides: currentItem.both_sides,
      }))
    )

    if (insertError) {
      setError(insertError.message)
    } else {
      advanceExercise()
    }
    setSaving(false)
  }

  function handleSkipExercise() {
    if (saving) return
    setError(null)
    if (isStrength) {
      advanceExercise()
    } else if (timerPhase === 'rest') {
      const duration = Math.max(1, currentItem?.duration_seconds ?? 30)
      setTimerPhase('exercise')
      remainingRef.current = duration
      setRemainingSeconds(duration)
      prepareAudio()
      playBeep(880)
      setTimerRunning(true)
    } else {
      advanceTimedItem()
    }
  }

  function handleTimerToggle() {
    if (timerRunning) {
      setTimerRunning(false)
      return
    }
    prepareAudio()
    setTimerRunning(true)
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
        <p className="text-sm text-slate-600">
          {isStrength
            ? 'Nice work. Your completed exercises have been saved.'
            : saving
              ? 'Saving your workout completion...'
              : error
                ? 'Your workout is complete, but the completion could not be saved.'
                : 'Nice work. Your workout completion has been saved.'}
        </p>
        {!isStrength && error && (
          <>
            <p className="text-sm text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => void saveWorkoutCompletion()}
              disabled={saving}
              className="w-full rounded-xl border border-orange-300 bg-white px-4 py-3 text-sm font-semibold text-orange-900 hover:bg-orange-100 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Retry saving completion'}
            </button>
          </>
        )}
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

  return (
    <section className="space-y-4">
      {wakeLockMessage && (
        <p className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-slate-700">
          {wakeLockMessage}
        </p>
      )}
      {audioMessage && (
        <p className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-slate-700">
          {audioMessage}
        </p>
      )}
      <div className="sticky top-0 z-20 rounded-2xl border border-orange-200 bg-orange-50 p-4 shadow-sm">
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>{activeTemplate.title}</span>
          <div className="text-right">
            <span className="block">
              Exercise {currentIndex + 1} of {activeTemplate.items.length}
            </span>
            <span className="block font-semibold text-slate-700">
              Elapsed {formatElapsed(elapsedSeconds)}
            </span>
          </div>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-orange-100">
          <div
            className="h-full rounded-full bg-orange-500 transition-all"
            style={{
              width: `${((currentIndex + 1) / activeTemplate.items.length) * 100}%`,
            }}
          />
        </div>
      </div>

      {activeTemplate.items.map((item, index) => {
        const isCurrent = index === currentIndex
        const itemName = item.exercise?.name ?? 'Exercise'
        const itemInstructions =
          item.exercise?.instructions?.trim() || item.notes?.trim()
        const itemInstructionsOpen = instructionsOpenFor === item.id
        const itemSets = Math.max(1, item.target_sets ?? 1)
        const nextItem = activeTemplate.items[index + 1]

        return (
          <article
            key={`${item.id ?? item.exercise_id}-${index}`}
            ref={(element) => {
              exerciseRefs.current[index] = element
            }}
            aria-current={isCurrent ? 'step' : undefined}
            className={`scroll-mt-32 rounded-2xl border p-4 ${
              isCurrent
                ? 'border-orange-400 bg-orange-50'
                : 'border-orange-200 bg-white'
            }`}
          >
            <p className="mb-2 text-xs font-medium text-slate-600">
              Exercise {index + 1} of {activeTemplate.items.length}
            </p>
            {item.exercise && (
              <div className="flex items-start gap-3">
                <ExerciseImage
                  exercise={item.exercise}
                  className="max-h-56 min-w-0 flex-1 rounded-xl object-cover"
                />
                <button
                  type="button"
                  aria-label={`Show instructions for ${itemName}`}
                  aria-expanded={itemInstructionsOpen}
                  aria-controls={`exercise-instructions-${item.id}`}
                  title="Exercise instructions"
                  onClick={() =>
                    setInstructionsOpenFor((openFor) =>
                      openFor === item.id ? null : item.id
                    )
                  }
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-orange-300 bg-white text-orange-900 hover:bg-orange-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700"
                >
                  <span aria-hidden="true" className="text-lg font-bold">i</span>
                </button>
              </div>
            )}
            <div
              id={`exercise-instructions-${item.id}`}
              hidden={!itemInstructionsOpen}
              className="mt-3 whitespace-pre-wrap rounded-lg border border-orange-200 bg-white/80 px-3 py-2 text-sm text-slate-700"
            >
              {itemInstructions || 'No instructions have been added for this exercise.'}
            </div>
            <h2 className="mt-5 text-xl font-semibold text-slate-900">{itemName}</h2>
            {isStrength && isCurrent && (
              <p className="mt-1 text-sm text-slate-600">
                {previousPerformance?.exerciseId !== item.exercise_id ? (
                  'Loading previous performance...'
                ) : previousPerformance.status === 'error' ? (
                  `Could not load previous performance: ${previousPerformance.message}`
                ) : previousPerformance.result ? (
                  `Last time: ${previousPerformance.result.reps ?? '—'} reps · ${
                    previousPerformance.result.weight_kg != null
                      ? `${previousPerformance.result.weight_kg} kg`
                      : 'weight not recorded'
                  }`
                ) : (
                  'No previous performance logged.'
                )}
              </p>
            )}
            {isStrength ? (
              <p className="mt-1 text-sm text-slate-600">
                {itemSets} {itemSets === 1 ? 'set' : 'sets'} · {item.target_reps ?? 'reps'} reps
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-600">
                {isCurrent && timerPhase === 'rest'
                  ? `Rest · next exercise ${formatTime(Math.max(1, item.duration_seconds ?? 30))}`
                  : `Timed${item.both_sides ? ` · ${isCurrent && currentSide === 'right' ? 'Right' : 'Left'} side` : ''}`}
              </p>
            )}
            {!isStrength && isCurrent && (
              <div className="mt-4 space-y-3 rounded-xl border border-orange-200 bg-white p-3 text-center">
                {timerPhase === 'rest' && (
                  <p className="text-sm font-medium text-slate-700">Rest before next exercise</p>
                )}
                <p className="font-mono text-5xl font-semibold tabular-nums text-slate-900">
                  {formatTime(remainingSeconds)}
                </p>
                <button
                  type="button"
                  onClick={handleTimerToggle}
                  disabled={saving}
                  className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
                >
                  {timerRunning
                    ? timerPhase === 'rest'
                      ? 'Pause rest'
                      : 'Pause'
                    : timerPhase === 'rest'
                      ? 'Start rest'
                      : 'Start'}
                </button>
                <button
                  type="button"
                  onClick={handleSkipExercise}
                  disabled={saving}
                  className="w-full rounded-xl border border-orange-300 bg-white px-4 py-3 text-sm font-semibold text-orange-900 hover:bg-orange-100 disabled:opacity-60"
                >
                  {timerPhase === 'rest' ? 'Skip rest' : 'Skip exercise'}
                </button>
                {error && <p className="text-sm text-red-700">{error}</p>}
              </div>
            )}
            {isCurrent && (
              <p className="mt-2 text-sm text-slate-700">
                <span className="font-medium">{timerPhase === 'rest' ? 'Starting:' : 'Next:'}</span>{' '}
                {timerPhase === 'rest'
                  ? itemName
                  : !isStrength && item.both_sides && currentSide === 'left'
                    ? `Right side — ${itemName}`
                    : nextItem?.exercise?.name ?? (nextItem ? 'Next exercise' : 'Workout complete')}
              </p>
            )}
            {isStrength && isCurrent && (
              <div className="mt-4 rounded-xl border border-orange-200 bg-white p-4">
                <form onSubmit={handleLogSet} className="space-y-4">
                  <div className="grid grid-cols-[3rem_1fr_1fr] gap-2 text-xs font-medium text-slate-600">
                    <span>Set</span>
                    <span>Reps</span>
                    <span>Weight (kg)</span>
                  </div>
                  {setEntries.map((set, setIndex) => (
                    <div
                      key={setIndex}
                      className="grid grid-cols-[3rem_1fr_1fr] items-center gap-2"
                    >
                      <span className="text-sm font-medium text-slate-700">{setIndex + 1}</span>
                      <input
                        type="number"
                        min={1}
                        required
                        aria-label={`Set ${setIndex + 1} reps`}
                        value={set.reps}
                        onChange={(event) =>
                          setSetEntries((entries) =>
                            entries.map((entry, entryIndex) =>
                              entryIndex === setIndex
                                ? { ...entry, reps: event.target.value }
                                : entry
                            )
                          )
                        }
                        className="w-full rounded-lg border border-orange-200 bg-white px-2 py-2.5 text-base text-slate-900"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        aria-label={`Set ${setIndex + 1} weight in kg`}
                        value={set.weightKg}
                        onChange={(event) =>
                          setSetEntries((entries) =>
                            entries.map((entry, entryIndex) =>
                              entryIndex === setIndex
                                ? { ...entry, weightKg: event.target.value }
                                : entry
                            )
                          )
                        }
                        className="w-full rounded-lg border border-orange-200 bg-white px-2 py-2.5 text-base text-slate-900"
                      />
                    </div>
                  ))}
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Save sets and continue'}
                  </button>
                </form>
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
            )}
          </article>
        )
      })}
    </section>
  )
}
