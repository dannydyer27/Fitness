import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Exercise, WorkoutCategory, WorkoutExercise } from '../types/database'
import { localDateKey } from '../lib/localDate'
import { ExerciseImage } from './ExerciseImage'
import './workout-compact.css'

interface ActiveTemplate {
  id: string
  title: string
  category: WorkoutCategory
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface WorkoutLoggerProps {
  userId: string
  activeTemplate: ActiveTemplate
  onCollapse: () => void
  onExit: () => void
  onFinish: () => void
  externalError?: string | null
}

interface WorkoutSet {
  id: string
  weightKg: string
  reps: string
  seconds: string
  completed: boolean
  completedAt: string | null
  timerEndsAt: number | null
  touched: boolean
}

interface ExerciseProgress {
  sets: WorkoutSet[]
  skipped: boolean
}

interface PausedTimer {
  phase: 'exercise' | 'rest'
  exerciseId: string
  setId: string | null
  remainingMs: number
}

interface WorkoutProgress {
  sessionId: string
  startedAt: number
  pausedAt: number | null
  currentExerciseId: string
  exercises: Record<string, ExerciseProgress>
  saveAttempted: boolean
  restEndsAt: number | null
  setRestEndsAt: number | null
  pausedTimer: PausedTimer | null
  timedSide: 'left' | 'right'
}

interface HistoryLog {
  id: string
  exercise_id: string
  order_index: number
  set_number: number
  reps: number | null
  weight_kg: number | null
  duration_seconds: number | null
  completed_at: string
  both_sides: boolean
  session_id: string | null
  workout_id: string | null
}

interface ExerciseHistory {
  logs: HistoryLog[]
}

const TIMED_EXERCISE_REST_SECONDS = 5

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds))
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, '0')}`
}

function formatElapsed(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  if (hours === 0) return formatTime(seconds)

  const minutes = Math.floor((seconds % 3600) / 60)
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function parseNonNegativeNumber(value: string | number | null | undefined) {
  if (value == null || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function parseTargetNumber(value: string | null | undefined) {
  const match = value?.match(/\d+(?:\.\d+)?/)
  if (!match) return null
  return parseNonNegativeNumber(match[0])
}

function isTimed(item: WorkoutExercise, category: WorkoutCategory) {
  return (
    category === 'Yoga' ||
    item.duration_seconds != null ||
    /\b(?:sec|secs|second|seconds)\b/i.test(item.target_reps ?? '')
  )
}

function plannedSetCount(item: WorkoutExercise) {
  return Math.max(1, item.target_sets ?? 1)
}

function defaultSet(
  item: WorkoutExercise,
  category: WorkoutCategory,
  weight = 0,
  reps?: number | null
): WorkoutSet {
  const timed = isTimed(item, category)
  const target = parseTargetNumber(item.target_reps)
  const seconds = item.duration_seconds ?? (timed ? target ?? 0 : 0)

  return {
    id: crypto.randomUUID(),
    weightKg: String(weight),
    reps: timed ? '' : String(reps ?? target ?? 0),
    seconds: String(Math.max(0, seconds)),
    completed: false,
    completedAt: null,
    timerEndsAt: null,
    touched: false,
  }
}

function makeInitialProgress(
  items: ActiveTemplate['items'],
  category: WorkoutCategory
): WorkoutProgress {
  const exercises = Object.fromEntries(
    items.map((item) => [
      item.id,
      {
        sets: Array.from(
          { length: plannedSetCount(item) },
          () => defaultSet(item, category)
        ),
        skipped: false,
      },
    ])
  )

  return {
    sessionId: crypto.randomUUID(),
    startedAt: Date.now(),
    pausedAt: null,
    currentExerciseId: items[0]?.id ?? '',
    exercises,
    saveAttempted: false,
    restEndsAt: null,
    setRestEndsAt: null,
    pausedTimer: null,
    timedSide: 'left',
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeSet(value: unknown, fallback: WorkoutSet): WorkoutSet {
  if (!isRecord(value)) return fallback
  const validNumberText = (candidate: unknown, defaultValue: string) => {
    if (typeof candidate !== 'string' && typeof candidate !== 'number') return defaultValue
    return parseNonNegativeNumber(candidate) == null ? defaultValue : String(candidate)
  }

  return {
    id: typeof value.id === 'string' ? value.id : fallback.id,
    weightKg: validNumberText(value.weightKg, fallback.weightKg),
    reps: validNumberText(value.reps, fallback.reps),
    seconds: validNumberText(value.seconds, fallback.seconds),
    completed: value.completed === true,
    completedAt: typeof value.completedAt === 'string' ? value.completedAt : null,
    timerEndsAt:
      typeof value.timerEndsAt === 'number' && Number.isFinite(value.timerEndsAt)
        ? value.timerEndsAt
        : null,
    touched: value.touched === true,
  }
}

function loadProgress(
  storageKey: string,
  template: ActiveTemplate
): { progress: WorkoutProgress; error: string | null; loadedAt: number } {
  const loadedAt = Date.now()
  const initial = makeInitialProgress(template.items, template.category)

  try {
    const saved = localStorage.getItem(storageKey)
    if (!saved) return { progress: initial, error: null, loadedAt }
    const parsed: unknown = JSON.parse(saved)
    if (
      !isRecord(parsed) ||
      typeof parsed.sessionId !== 'string' ||
      typeof parsed.startedAt !== 'number' ||
      !Number.isFinite(parsed.startedAt) ||
      !isRecord(parsed.exercises)
    ) {
      throw new Error('Saved workout data has an invalid format.')
    }

    const savedExercises = parsed.exercises
    const exercises = Object.fromEntries(
      template.items.map((item) => {
        const savedExercise = savedExercises[item.id]
        const savedSets =
          isRecord(savedExercise) && Array.isArray(savedExercise.sets)
            ? savedExercise.sets
            : []
        const fallbackSets = Array.from(
          { length: plannedSetCount(item) },
          () => defaultSet(item, template.category)
        )
        const sets = savedSets.map((set, index) =>
          normalizeSet(set, fallbackSets[index] ?? defaultSet(item, template.category))
        )
        const progress: ExerciseProgress = {
          sets: sets.length ? sets : fallbackSets,
          skipped: isRecord(savedExercise) && savedExercise.skipped === true,
        }
        return [item.id, progress]
      })
    )
    const currentExerciseId =
      typeof parsed.currentExerciseId === 'string' &&
      template.items.some((item) => item.id === parsed.currentExerciseId)
        ? parsed.currentExerciseId
        : template.items[0]?.id ?? ''

    return {
      progress: {
        sessionId: parsed.sessionId,
        startedAt: parsed.startedAt,
        pausedAt:
          typeof parsed.pausedAt === 'number' && Number.isFinite(parsed.pausedAt)
            ? parsed.pausedAt
            : null,
        currentExerciseId,
        exercises,
        saveAttempted: parsed.saveAttempted === true,
        restEndsAt:
          typeof parsed.restEndsAt === 'number' && Number.isFinite(parsed.restEndsAt)
            ? parsed.restEndsAt
            : null,
        setRestEndsAt:
          typeof parsed.setRestEndsAt === 'number' && Number.isFinite(parsed.setRestEndsAt)
            ? parsed.setRestEndsAt
            : null,
        pausedTimer:
          isRecord(parsed.pausedTimer) &&
          (parsed.pausedTimer.phase === 'exercise' || parsed.pausedTimer.phase === 'rest') &&
          typeof parsed.pausedTimer.exerciseId === 'string' &&
          typeof parsed.pausedTimer.remainingMs === 'number' &&
          Number.isFinite(parsed.pausedTimer.remainingMs) &&
          (parsed.pausedTimer.setId === null || typeof parsed.pausedTimer.setId === 'string')
            ? {
                phase: parsed.pausedTimer.phase,
                exerciseId: parsed.pausedTimer.exerciseId,
                setId:
                  typeof parsed.pausedTimer.setId === 'string'
                    ? parsed.pausedTimer.setId
                    : null,
                remainingMs:
                  typeof parsed.pausedTimer.remainingMs === 'number'
                    ? Math.max(0, parsed.pausedTimer.remainingMs)
                    : 0,
              }
            : null,
        timedSide: parsed.timedSide === 'right' ? 'right' : 'left',
      },
      error: null,
      loadedAt,
    }
  } catch (storageError) {
    const detail = storageError instanceof Error ? ` ${storageError.message}` : ''
    return {
      progress: initial,
      error: `Could not restore the saved workout.${detail}`,
      loadedAt,
    }
  }
}

function updateExercise(
  progress: WorkoutProgress,
  exerciseId: string,
  update: (current: ExerciseProgress) => ExerciseProgress
): WorkoutProgress {
  const current = progress.exercises[exerciseId]
  if (!current) return progress

  return {
    ...progress,
    exercises: {
      ...progress.exercises,
      [exerciseId]: update(current),
    },
  }
}

function clearTimedState(progress: WorkoutProgress): WorkoutProgress {
  const exercises = Object.fromEntries(
    Object.entries(progress.exercises).map(([exerciseId, exercise]) => [
      exerciseId,
      {
        ...exercise,
        sets: exercise.sets.map((set) =>
          set.timerEndsAt == null ? set : { ...set, timerEndsAt: null }
        ),
      },
    ])
  )

  return {
    ...progress,
    exercises,
    restEndsAt: null,
    pausedTimer: null,
    timedSide: 'left',
  }
}

function timedSetDuration(set: WorkoutSet) {
  return Math.max(1, Math.ceil(parseNonNegativeNumber(set.seconds) ?? 1))
}

function startTimedExercise(
  progress: WorkoutProgress,
  item: ActiveTemplate['items'][number],
  startedAt: number
): WorkoutProgress {
  const itemProgress = progress.exercises[item.id]
  const nextSet = itemProgress?.sets.find((set) => !set.completed)
  if (!itemProgress || !nextSet) {
    return {
      ...progress,
      currentExerciseId: item.id,
      restEndsAt: null,
      pausedTimer: null,
      timedSide: 'left',
    }
  }

  return updateExercise(
    {
      ...progress,
      currentExerciseId: item.id,
      restEndsAt: null,
      pausedTimer: null,
      timedSide: 'left',
    },
    item.id,
    (current) => ({
      ...current,
      sets: current.sets.map((set) =>
        set.id === nextSet.id
          ? {
              ...set,
              timerEndsAt: startedAt + timedSetDuration(set) * 1000,
              touched: true,
            }
          : set
      ),
    })
  )
}

function advanceTimedSet(
  progress: WorkoutProgress,
  item: ActiveTemplate['items'][number],
  setId: string,
  completedAt: number,
  items: ActiveTemplate['items'],
  category: WorkoutCategory
): WorkoutProgress {
  const itemProgress = progress.exercises[item.id]
  const set = itemProgress?.sets.find((candidate) => candidate.id === setId)
  if (!itemProgress || !set) return progress

  if (item.both_sides && progress.timedSide === 'left') {
    return updateExercise(
      { ...progress, timedSide: 'right', restEndsAt: null, pausedTimer: null },
      item.id,
      (current) => ({
        ...current,
        sets: current.sets.map((candidate) =>
          candidate.id === setId
            ? {
                ...candidate,
                timerEndsAt: completedAt + timedSetDuration(candidate) * 1000,
              }
            : candidate
        ),
      })
    )
  }

  const completed = updateExercise(progress, item.id, (current) => ({
    ...current,
    sets: current.sets.map((candidate) =>
      candidate.id === setId
        ? {
            ...candidate,
            completed: true,
            completedAt: new Date(completedAt).toISOString(),
            timerEndsAt: null,
          }
        : candidate
    ),
  }))
  const nextSet = completed.exercises[item.id]?.sets.find((candidate) => !candidate.completed)
  if (nextSet) {
    return {
      ...completed,
      currentExerciseId: item.id,
      restEndsAt: completedAt + TIMED_EXERCISE_REST_SECONDS * 1000,
      pausedTimer: null,
      timedSide: 'left',
    }
  }

  const nextExerciseId = nextUnfinishedExerciseId(items, completed.exercises, item.id)
  const nextItem = items.find((candidate) => candidate.id === nextExerciseId)
  return {
    ...completed,
    currentExerciseId: nextExerciseId,
    restEndsAt:
      nextItem && nextItem.id !== item.id && isTimed(nextItem, category)
        ? completedAt + TIMED_EXERCISE_REST_SECONDS * 1000
        : null,
    pausedTimer: null,
    timedSide: 'left',
  }
}

function nextUnfinishedExerciseId(
  items: ActiveTemplate['items'],
  exercises: WorkoutProgress['exercises'],
  currentId: string
) {
  const startIndex = items.findIndex((item) => item.id === currentId)
  for (let offset = 1; offset <= items.length; offset += 1) {
    const item = items[(startIndex + offset) % items.length]
    const state = item ? exercises[item.id] : undefined
    if (state && !state.skipped && state.sets.some((set) => !set.completed)) {
      return item.id
    }
  }
  return currentId
}

function historyForExercises(logs: HistoryLog[]) {
  const grouped = new Map<string, HistoryLog[]>()
  const latestByExercise = new Map<string, ExerciseHistory>()

  for (const log of logs) {
    const date = localDateKey(log.completed_at)
    const sessionKey = log.session_id ?? `${log.workout_id ?? 'legacy'}:${date}`
    const groupKey = `${log.exercise_id}:${sessionKey}:${log.order_index}`
    const group = grouped.get(groupKey) ?? []
    group.push(log)
    grouped.set(groupKey, group)
    if (!latestByExercise.has(log.exercise_id)) {
      latestByExercise.set(log.exercise_id, { logs: group })
    }
  }

  return latestByExercise
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function ExercisePlaceholder({
  name,
  enlarged = false,
}: {
  name: string
  enlarged?: boolean
}) {
  return (
    <div
      role="img"
      aria-label={`${name} image unavailable`}
      className={`wk-placeholder${enlarged ? ' wk-image-large' : ''}`}
    >
      <span className="sr-only">Image unavailable</span>
    </div>
  )
}

export function WorkoutLogger({
  userId,
  activeTemplate,
  onCollapse,
  onExit,
  onFinish,
  externalError,
}: WorkoutLoggerProps) {
  const storageKey = `fitness:workout:${userId}:${activeTemplate.id}`
  const [initialState] = useState(() => loadProgress(storageKey, activeTemplate))
  const [progress, setProgress] = useState(initialState.progress)
  const [now, setNow] = useState(initialState.loadedAt)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [finishChoiceOpen, setFinishChoiceOpen] = useState(false)
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false)
  const [storageError, setStorageError] = useState(initialState.error)
  const [audioError, setAudioError] = useState<string | null>(null)
  const [historyByExercise, setHistoryByExercise] = useState(
    () => new Map<string, ExerciseHistory>()
  )
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [expandedImageFor, setExpandedImageFor] = useState<string | null>(null)
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({})
  const exerciseRefs = useRef<Record<string, HTMLElement | null>>({})
  const stepRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const priorExerciseRef = useRef<string | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const warningCueForRef = useRef<string | null>(null)
  const completionCueForRef = useRef<string | null>(null)
  const restTransitionForRef = useRef<number | null>(null)
  const isStrength = activeTemplate.category === 'Strength'
  const isWorkoutPaused = progress.pausedAt !== null
  const isLocked =
    isWorkoutPaused || progress.saveAttempted || isSaving || saveError !== null

  const prepareAudio = useCallback(() => {
    if (!('AudioContext' in window)) {
      setAudioError('This browser does not support workout audio cues.')
      return
    }

    try {
      audioContextRef.current ??= new window.AudioContext()
      if (audioContextRef.current.state === 'suspended') {
        void audioContextRef.current.resume().catch((audioFailure: unknown) => {
          setAudioError(`Could not enable workout audio. ${errorMessage(audioFailure)}`)
        })
      }
      setAudioError(null)
    } catch (audioFailure) {
      setAudioError(`Could not enable workout audio. ${errorMessage(audioFailure)}`)
    }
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
    } catch (audioFailure) {
      setAudioError(`Could not play workout audio. ${errorMessage(audioFailure)}`)
    }
  }, [])

  const playCompletionBeeps = useCallback(() => {
    for (const delay of [0, 300, 600]) {
      window.setTimeout(() => playBeep(880), delay)
    }
  }, [playBeep])
  const completedSets = activeTemplate.items.reduce(
    (total, item) =>
      total + (progress.exercises[item.id]?.sets.filter((set) => set.completed).length ?? 0),
    0
  )
  const totalSets = activeTemplate.items.reduce(
    (total, item) => total + (progress.exercises[item.id]?.sets.length ?? plannedSetCount(item)),
    0
  )
  const hasTimedActivity =
    progress.restEndsAt != null ||
    progress.pausedTimer != null ||
    activeTemplate.items.some((item) =>
      progress.exercises[item.id]?.sets.some((set) => set.timerEndsAt != null)
    )
  const totalVolume = activeTemplate.items.reduce((total, item) => {
    if (activeTemplate.category !== 'Strength') return total
    const itemState = progress.exercises[item.id]
    return (
      total +
      (itemState?.sets ?? [])
        .filter((set) => set.completed && !isTimed(item, activeTemplate.category))
        .reduce(
          (setTotal, set) =>
            setTotal +
            (parseNonNegativeNumber(set.weightKg) ?? 0) *
              (parseNonNegativeNumber(set.reps) ?? 0),
          0
        )
    )
  }, 0)
  const timerNow = progress.pausedAt ?? now
  const setRestSeconds =
    progress.setRestEndsAt == null
      ? null
      : Math.max(0, Math.ceil((progress.setRestEndsAt - timerNow) / 1000))
  const elapsedSeconds = Math.max(
    0,
    Math.floor((timerNow - progress.startedAt) / 1000)
  )
  const imageItem = activeTemplate.items.find((item) => item.id === expandedImageFor)
  const visibleError = [externalError, saveError, storageError, historyError, audioError]
    .filter(Boolean)
    .join(' ')

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    const previousExerciseId = priorExerciseRef.current
    priorExerciseRef.current = progress.currentExerciseId
    if (
      previousExerciseId === progress.currentExerciseId ||
      (previousExerciseId === null &&
        activeTemplate.items[0]?.id === progress.currentExerciseId)
    ) {
      return
    }
    exerciseRefs.current[progress.currentExerciseId]?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
    stepRefs.current[progress.currentExerciseId]?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    })
  }, [activeTemplate.items, progress.currentExerciseId])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress))
    } catch (storageError) {
      setStorageError(`Could not save the workout locally. ${errorMessage(storageError)}`)
    }
  }, [progress, storageKey])

  useEffect(() => {
    const hasActiveTimer = activeTemplate.items.some((item) =>
      progress.exercises[item.id]?.sets.some((set) => set.timerEndsAt != null)
    )
    if (
      progress.pausedAt != null ||
      progress.pausedTimer ||
      (!hasActiveTimer && progress.restEndsAt == null)
    ) {
      return
    }

    const interval = window.setInterval(() => {
      const tickAt = Date.now()
      if (progress.restEndsAt != null) {
        if (
          progress.restEndsAt > tickAt ||
          restTransitionForRef.current === progress.restEndsAt
        ) {
          return
        }
        restTransitionForRef.current = progress.restEndsAt
        const item = activeTemplate.items.find(
          (candidate) => candidate.id === progress.currentExerciseId
        )
        const nextSet = item
          ? progress.exercises[item.id]?.sets.find((set) => !set.completed)
          : undefined
        if (!item || !nextSet || !isTimed(item, activeTemplate.category)) return

        playBeep(880)
        setProgress((current) => {
          if (current.pausedAt != null || current.restEndsAt !== progress.restEndsAt) {
            return current
          }
          return startTimedExercise(current, item, tickAt)
        })
        return
      }

      const activeTimer = activeTemplate.items.flatMap((item) =>
        (progress.exercises[item.id]?.sets ?? [])
          .filter((set) => set.timerEndsAt != null)
          .map((set) => ({ item, set }))
      )[0]
      if (!activeTimer?.set.timerEndsAt) return

      const timerKey = `${activeTimer.item.id}:${activeTimer.set.id}:${progress.timedSide}`
      const remainingMs = activeTimer.set.timerEndsAt - tickAt
      if (
        timedSetDuration(activeTimer.set) >= 10 &&
        remainingMs <= 10_000 &&
        remainingMs > 0 &&
        warningCueForRef.current !== timerKey
      ) {
        warningCueForRef.current = timerKey
        playBeep(660)
      }
      if (remainingMs > 0 || completionCueForRef.current === timerKey) return

      completionCueForRef.current = timerKey
      playCompletionBeeps()
      if (activeTimer.item.both_sides && progress.timedSide === 'left') {
        playBeep(880)
      }
      setProgress((current) => {
        const currentSet = current.exercises[activeTimer.item.id]?.sets.find(
          (set) => set.id === activeTimer.set.id
        )
        if (
          current.pausedAt != null ||
          currentSet?.timerEndsAt !== activeTimer.set.timerEndsAt
        ) {
          return current
        }
        return advanceTimedSet(
          current,
          activeTimer.item,
          activeTimer.set.id,
          tickAt,
          activeTemplate.items,
          activeTemplate.category
        )
      })
    }, 250)

    return () => window.clearInterval(interval)
  }, [activeTemplate.category, activeTemplate.items, playBeep, playCompletionBeeps, progress])

  useEffect(() => {
    const exerciseIds = [...new Set(activeTemplate.items.map((item) => item.exercise_id))]
    if (!exerciseIds.length) return

    let active = true
    async function loadHistory() {
      const { data, error: queryError } = await supabase
        .from('workout_logs')
        .select(
          'id, exercise_id, order_index, set_number, reps, weight_kg, duration_seconds, completed_at, both_sides, session_id, workout_id'
        )
        .eq('user_id', userId)
        .in('exercise_id', exerciseIds)
        .order('completed_at', { ascending: false })
        .order('set_number', { ascending: false })
        .limit(500)

      if (!active) return
      if (queryError) {
        setHistoryError(`Could not load exercise history: ${queryError.message}`)
        return
      }

      const histories = historyForExercises((data ?? []) as HistoryLog[])
      setHistoryByExercise(histories)
      setProgress((current) => {
        const exercises = { ...current.exercises }
        for (const item of activeTemplate.items) {
          const latest = histories.get(item.exercise_id)?.logs[0]
          const currentExercise = exercises[item.id]
          if (!latest || !currentExercise) continue
          exercises[item.id] = {
            ...currentExercise,
            sets: currentExercise.sets.map((set) =>
              set.touched || set.completed
                ? set
                : {
                    ...set,
                    weightKg:
                      isStrength && latest.weight_kg != null
                        ? String(latest.weight_kg)
                        : set.weightKg,
                    reps:
                      isStrength && latest.reps != null
                        ? String(latest.reps)
                        : set.reps,
                  }
            ),
          }
        }
        return { ...current, exercises }
      })
    }

    void loadHistory()
    return () => {
      active = false
    }
  }, [activeTemplate.items, isStrength, userId])

  function chooseExercise(exerciseId: string) {
    if (isLocked) return
    if (progress.currentExerciseId === exerciseId) return
    const item = activeTemplate.items.find((candidate) => candidate.id === exerciseId)
    if (!item) return

    const now = Date.now()
    const cleared = clearTimedState(progress)
    const selected = updateExercise(
      { ...cleared, currentExerciseId: exerciseId },
      exerciseId,
      (exercise) => ({ ...exercise, skipped: false })
    )
    if (isTimed(item, activeTemplate.category)) {
      warningCueForRef.current = null
      completionCueForRef.current = null
      prepareAudio()
      setProgress(startTimedExercise(selected, item, now))
    } else {
      setProgress(selected)
    }
  }

  function toggleWorkoutPause() {
    const toggledAt = Date.now()
    setProgress((current) => {
      if (current.pausedAt == null) {
        return { ...current, pausedAt: toggledAt }
      }

      const pausedDuration = Math.max(0, toggledAt - current.pausedAt)
      return {
        ...current,
        startedAt: current.startedAt + pausedDuration,
        pausedAt: null,
        restEndsAt:
          current.restEndsAt == null
            ? null
            : current.restEndsAt + pausedDuration,
        exercises: Object.fromEntries(
          Object.entries(current.exercises).map(([exerciseId, exercise]) => [
            exerciseId,
            {
              ...exercise,
              sets: exercise.sets.map((set) => ({
                ...set,
                timerEndsAt:
                  set.timerEndsAt == null
                    ? null
                    : set.timerEndsAt + pausedDuration,
              })),
            },
          ])
        ),
      }
    })
  }

  function updateSet(
    exerciseId: string,
    setId: string,
    update: (set: WorkoutSet) => WorkoutSet
  ) {
    if (isLocked) return
    setProgress((current) =>
      updateExercise(current, exerciseId, (exercise) => ({
        ...exercise,
        skipped: false,
        sets: exercise.sets.map((set) =>
          set.id === setId ? { ...update(set), touched: true } : set
        ),
      }))
    )
  }

  function setRestTimer(seconds: number) {
    setProgress((current) => ({
      ...current,
      setRestEndsAt: Date.now() + seconds * 1000,
    }))
  }

  function addRestSeconds(seconds: number) {
    setProgress((current) => ({
      ...current,
      setRestEndsAt:
        Math.max(Date.now(), current.setRestEndsAt ?? Date.now()) + seconds * 1000,
    }))
  }

  function dismissRestTimer() {
    setProgress((current) => ({ ...current, setRestEndsAt: null }))
  }

  function completeSet(exerciseId: string, setId: string) {
    if (isLocked) return
    const item = activeTemplate.items.find((candidate) => candidate.id === exerciseId)
    const itemState = progress.exercises[exerciseId]
    const set = itemState?.sets.find((candidate) => candidate.id === setId)
    if (!item || !set) return

    const now = Date.now()
    if (isTimed(item, activeTemplate.category)) {
      if (set.completed) {
        warningCueForRef.current = null
        completionCueForRef.current = null
        let updated = clearTimedState(progress)
        updated = updateExercise(
          { ...updated, currentExerciseId: item.id },
          item.id,
          (exercise) => ({
            ...exercise,
            sets: exercise.sets.map((candidate) =>
              candidate.id === setId
                ? { ...candidate, completed: false, completedAt: null, touched: true }
                : candidate
            ),
          })
        )
        setProgress(updated)
        return
      }

      if (set.timerEndsAt != null) playCompletionBeeps()
      if (item.both_sides && progress.timedSide === 'left') playBeep(880)
      setProgress(
        advanceTimedSet(
          progress,
          item,
          setId,
          now,
          activeTemplate.items,
          activeTemplate.category
        )
      )
      return
    }

    let updated = updateExercise(progress, exerciseId, (exercise) => ({
      ...exercise,
      skipped: false,
      sets: exercise.sets.map((candidate) =>
        candidate.id === setId
          ? {
              ...candidate,
              completed: !candidate.completed,
              completedAt: candidate.completed ? null : new Date(now).toISOString(),
              timerEndsAt: null,
              touched: true,
            }
          : candidate
      ),
    }))
    const updatedItem = updated.exercises[exerciseId]
    if (!set.completed) {
      updated = { ...updated, setRestEndsAt: now + 60_000 }
    } else {
      const lastCompleted = updatedItem?.sets
        .filter((candidate) => candidate.completed && candidate.completedAt)
        .sort((a, b) =>
          (b.completedAt ?? '').localeCompare(a.completedAt ?? '')
        )[0]
      updated = {
        ...updated,
        setRestEndsAt: lastCompleted?.completedAt
          ? Date.parse(lastCompleted.completedAt) + 60_000
          : null,
      }
    }
    if (updatedItem?.sets.length && updatedItem.sets.every((candidate) => candidate.completed)) {
      const nextId = nextUnfinishedExerciseId(
        activeTemplate.items,
        updated.exercises,
        exerciseId
      )
      const nextItem = activeTemplate.items.find((candidate) => candidate.id === nextId)
      if (nextItem && isTimed(nextItem, activeTemplate.category)) {
        warningCueForRef.current = null
        completionCueForRef.current = null
        prepareAudio()
        updated = startTimedExercise(
          { ...updated, currentExerciseId: nextItem.id },
          nextItem,
          now
        )
      } else {
        updated = { ...updated, currentExerciseId: nextId }
      }
    }
    setProgress(updated)
  }

  function controlTimedSet(item: WorkoutExercise, set: WorkoutSet) {
    if (isLocked) return
    const now = Date.now()
    const paused = progress.pausedTimer

    if (paused?.exerciseId === item.id) {
      prepareAudio()
      if (paused.phase === 'rest') {
        setProgress({
          ...progress,
          restEndsAt: now + paused.remainingMs,
          pausedTimer: null,
        })
      } else if (paused.setId) {
        setProgress(
          updateExercise(
            { ...progress, pausedTimer: null },
            item.id,
            (exercise) => ({
              ...exercise,
              sets: exercise.sets.map((candidate) =>
                candidate.id === paused.setId
                  ? { ...candidate, timerEndsAt: now + paused.remainingMs }
                  : candidate
              ),
            })
          )
        )
      }
      return
    }

    if (progress.restEndsAt != null && progress.currentExerciseId === item.id) {
      setProgress({
        ...progress,
        restEndsAt: null,
        pausedTimer: {
          phase: 'rest',
          exerciseId: item.id,
          setId: null,
          remainingMs: Math.max(0, progress.restEndsAt - now),
        },
      })
      return
    }

    if (set.timerEndsAt != null) {
      setProgress(
        updateExercise(
          {
            ...progress,
            pausedTimer: {
              phase: 'exercise',
              exerciseId: item.id,
              setId: set.id,
              remainingMs: Math.max(0, set.timerEndsAt - now),
            },
          },
          item.id,
          (exercise) => ({
            ...exercise,
            sets: exercise.sets.map((candidate) =>
              candidate.id === set.id ? { ...candidate, timerEndsAt: null } : candidate
            ),
          })
        )
      )
      return
    }

    warningCueForRef.current = null
    completionCueForRef.current = null
    prepareAudio()
    const cleared = clearTimedState(progress)
    setProgress(startTimedExercise(cleared, item, now))
  }

  function addSet(item: WorkoutExercise) {
    if (isLocked) return
    setProgress((current) =>
      updateExercise(current, item.id, (exercise) => {
        const previous = exercise.sets[exercise.sets.length - 1] ?? defaultSet(
          item,
          activeTemplate.category
        )
        return {
          ...exercise,
          skipped: false,
          sets: [
            ...exercise.sets,
            {
              ...previous,
              id: crypto.randomUUID(),
              completed: false,
              completedAt: null,
              timerEndsAt: null,
              touched: true,
            },
          ],
        }
      })
    )
  }

  function removeSet(itemId: string, setId: string) {
    if (isLocked) return
    const item = activeTemplate.items.find((candidate) => candidate.id === itemId)
    if (!item) return
    setProgress((current) =>
      updateExercise(current, itemId, (exercise) => {
        const index = exercise.sets.findIndex((set) => set.id === setId)
        if (index < plannedSetCount(item)) return exercise
        return {
          ...exercise,
          sets: exercise.sets.filter((set) => set.id !== setId),
        }
      })
    )
  }

  function resetExercise(item: WorkoutExercise) {
    if (isLocked) return
    const logs = historyByExercise.get(item.exercise_id)?.logs
    const previousWeight = logs?.find((log) => log.weight_kg != null)?.weight_kg ?? 0
    const previousReps = logs?.find((log) => log.reps != null)?.reps
    setProgress((current) => {
      const resetProgress =
        current.currentExerciseId === item.id ? clearTimedState(current) : current
      return updateExercise(resetProgress, item.id, () => ({
        sets: Array.from({ length: plannedSetCount(item) }, () =>
          defaultSet(item, activeTemplate.category, previousWeight, previousReps)
        ),
        skipped: false,
      }))
    })
  }

  function skipExercise(itemId: string) {
    if (isLocked) return
    const previousItem = activeTemplate.items.find((item) => item.id === itemId)
    if (!previousItem) return
    if (progress.currentExerciseId !== itemId) {
      setProgress((current) =>
        updateExercise(current, itemId, (exercise) => ({ ...exercise, skipped: true }))
      )
      return
    }
    const now = Date.now()
    let updated = updateExercise(clearTimedState(progress), itemId, (exercise) => ({
      ...exercise,
      skipped: true,
    }))
    const nextId = nextUnfinishedExerciseId(
      activeTemplate.items,
      updated.exercises,
      itemId
    )
    const nextItem = activeTemplate.items.find((item) => item.id === nextId)
    if (nextItem && isTimed(nextItem, activeTemplate.category)) {
      updated = { ...updated, currentExerciseId: nextItem.id }
      if (isTimed(previousItem, activeTemplate.category)) {
        updated = {
          ...updated,
          restEndsAt: now + TIMED_EXERCISE_REST_SECONDS * 1000,
          timedSide: 'left',
        }
      } else {
        warningCueForRef.current = null
        completionCueForRef.current = null
        prepareAudio()
        updated = startTimedExercise(updated, nextItem, now)
      }
    } else {
      updated = { ...updated, currentExerciseId: nextId }
    }
    setProgress(updated)
  }

  function persistBeforeSave(nextProgress: WorkoutProgress) {
    localStorage.setItem(storageKey, JSON.stringify(nextProgress))
  }

  async function saveWorkout(snapshot: WorkoutProgress) {
    if (isSaving) return
    const attemptedProgress = { ...snapshot, saveAttempted: true }
    setIsSaving(true)
    setSaveError(null)

    try {
      persistBeforeSave(attemptedProgress)
      setProgress(attemptedProgress)

      const { error: sessionError } = await supabase.from('workout_sessions').insert({
        id: attemptedProgress.sessionId,
        user_id: userId,
        workout_id: activeTemplate.id,
        workout_title: activeTemplate.title,
        category: activeTemplate.category,
      })
      if (sessionError && sessionError.code !== '23505') {
        throw new Error(sessionError.message)
      }

      for (const item of activeTemplate.items) {
        const itemState = attemptedProgress.exercises[item.id]
        if (!itemState) continue
        for (const [index, set] of itemState.sets.entries()) {
          if (!set.completed) continue
          const timed = isTimed(item, activeTemplate.category)
          const reps = timed
            ? null
            : Math.trunc(parseNonNegativeNumber(set.reps) ?? 0)
          const weightKg = isStrength
            ? parseNonNegativeNumber(set.weightKg) ?? 0
            : null
          const durationSeconds = timed
            ? Math.trunc(parseNonNegativeNumber(set.seconds) ?? 0)
            : null
          const { error: logError } = await supabase.from('workout_logs').insert({
            id: set.id,
            session_id: attemptedProgress.sessionId,
            user_id: userId,
            workout_id: activeTemplate.id,
            exercise_id: item.exercise_id,
            order_index: item.order_index,
            set_number: index + 1,
            reps,
            weight_kg: weightKg,
            duration_seconds: durationSeconds,
            both_sides: item.both_sides,
            completed_at: set.completedAt ?? new Date().toISOString(),
          })
          if (logError && logError.code !== '23505') {
            throw new Error(logError.message)
          }
        }
      }

      localStorage.removeItem(storageKey)
      onFinish()
    } catch (saveError) {
      setSaveError(`Could not save this workout. ${errorMessage(saveError)}`)
    } finally {
      setIsSaving(false)
    }
  }

  function saveFromFinish() {
    setFinishChoiceOpen(false)
    if (progress.saveAttempted) {
      void saveWorkout(progress)
      return
    }

    if (completedSets === 0) {
      if (window.confirm('No sets are complete. Discard this workout instead of saving it?')) {
        discardWorkout(true)
      }
      return
    }

    if (completedSets < totalSets) {
      const shouldFinish = window.confirm(
        'Some sets are incomplete. Finish and save only the completed sets?'
      )
      if (!shouldFinish) return
    }
    void saveWorkout(progress)
  }

  function discardWorkout(alreadyConfirmed = false) {
    if (
      !alreadyConfirmed &&
      !window.confirm('Discard this workout and all unsaved sets?')
    ) {
      return
    }
    try {
      localStorage.removeItem(storageKey)
      onExit()
    } catch (discardError) {
      setStorageError(`Could not discard the saved workout. ${errorMessage(discardError)}`)
    }
  }

  function updateNumber(
    itemId: string,
    setId: string,
    field: 'weightKg' | 'reps' | 'seconds',
    value: string
  ) {
    updateSet(itemId, setId, (set) => ({ ...set, [field]: value }))
  }

  function adjustNumber(
    itemId: string,
    set: WorkoutSet,
    field: 'weightKg' | 'reps' | 'seconds',
    amount: number
  ) {
    const currentValue = parseNonNegativeNumber(set[field]) ?? 0
    const next = Math.max(0, currentValue + amount)
    updateNumber(itemId, set.id, field, String(field === 'weightKg' ? next : Math.trunc(next)))
  }

  function renderNumberControl(
    item: WorkoutExercise,
    set: WorkoutSet,
    field: 'weightKg' | 'reps' | 'seconds',
    label: string,
    step: number
  ) {
    return (
      <div className="wk-stepper">
          <button
            type="button"
            aria-label={`Decrease ${label.toLowerCase()}`}
            disabled={isLocked}
            onClick={() => adjustNumber(item.id, set, field, -step)}
          >
            −
          </button>
          <input
            id={`${item.id}-${set.id}-${field}`}
            type="number"
            inputMode={field === 'weightKg' ? 'decimal' : 'numeric'}
            min={0}
            step={step}
            value={set[field]}
            disabled={isLocked}
            onChange={(event) => updateNumber(item.id, set.id, field, event.target.value)}
            aria-label={`Set value ${label.toLowerCase()}`}
          />
          <button
            type="button"
            aria-label={`Increase ${label.toLowerCase()}`}
            disabled={isLocked}
            onClick={() => adjustNumber(item.id, set, field, step)}
          >
            +
          </button>
      </div>
    )
  }

  function historyHint(item: WorkoutExercise) {
    if (historyError) return 'Previous session history is unavailable.'
    const history = historyByExercise.get(item.exercise_id)
    const logs = history?.logs
    if (!logs?.length) {
      return 'Nothing logged yet, so this session sets the baseline.'
    }

    const itemTimed = isTimed(item, activeTemplate.category)
    const target = itemTimed
      ? item.duration_seconds ?? parseTargetNumber(item.target_reps)
      : parseTargetNumber(item.target_reps)
    const requiredSets = plannedSetCount(item)
    const lastSets = [...logs].sort((a, b) => a.set_number - b.set_number).slice(0, requiredSets)
    const hitTarget =
      target != null &&
      lastSets.length === requiredSets &&
      lastSets.every((log) => {
        const result = itemTimed ? log.duration_seconds : log.reps
        return result != null && result >= target && (log.weight_kg ?? 0) > 0
      })
    if (isStrength) {
      const lastWeight = logs.find((log) => log.weight_kg != null)?.weight_kg
      const lastReps = logs.find((log) => log.reps != null)?.reps
      const lastPerformance = [
        lastWeight == null ? null : `${lastWeight} kg`,
        lastReps == null ? null : `${lastReps} reps`,
      ]
        .filter((value): value is string => value != null)
        .join(' × ')
      if (hitTarget) {
        return lastPerformance
          ? `Last: ${lastPerformance}. You hit every set. Try +2.5 kg.`
          : 'You hit every set last time. Try +2.5 kg.'
      }
      if (lastWeight == null && lastReps == null) return 'Repeat your last performance.'
      if (lastWeight == null) return `Repeat last reps: ${lastReps} reps.`
      if (lastReps == null) return `Repeat last weight: ${lastWeight} kg.`
      return `Repeat last: ${lastWeight} kg × ${lastReps} reps.`
    }

    const lastSet = logs[0]
    const value = itemTimed ? lastSet.duration_seconds : lastSet.reps
    const unit = itemTimed ? 'sec' : 'reps'
    return value == null
      ? 'Repeat your last performance.'
      : `Last time: ${value} ${unit}.`
  }

  function renderExerciseImage(item: ActiveTemplate['items'][number], enlarged = false) {
    const failed = failedImages[item.id] === true
    if (!item.exercise?.image_path || failed) {
      return (
        <ExercisePlaceholder
          name={item.exercise?.name ?? 'Exercise'}
          enlarged={enlarged}
        />
      )
    }

    return (
      <ExerciseImage
        exercise={item.exercise}
        className={enlarged ? 'wk-image-large' : 'wk-thumb-image'}
        onError={() =>
          setFailedImages((current) => ({ ...current, [item.id]: true }))
        }
      />
    )
  }

  if (!activeTemplate.items.length) {
    return (
      <section className="wk-card">
        <p className="text-sm text-slate-700">This workout has no exercises yet.</p>
        <button
          type="button"
          onClick={onCollapse}
          className="wk-current"
        >
          Minimise workout
        </button>
      </section>
    )
  }

  return (
    <>
      <header className="wk-head">
        <div className="wk-bar">
          <button
            type="button"
            className="wk-icon wk-back"
            aria-label="Minimise workout"
            onClick={onCollapse}
          >
            {'<'}
          </button>
          <div className="wk-titles">
            <h1 className="wk-title">
              {activeTemplate.title}
            </h1>
            <div className="wk-sub">
              {isWorkoutPaused ? 'Paused · ' : ''}
              {formatElapsed(elapsedSeconds)} · {completedSets}/{totalSets} sets
            </div>
          </div>
          <button
            type="button"
            className="wk-pause"
            aria-pressed={isWorkoutPaused}
            disabled={isSaving || progress.saveAttempted}
            onClick={toggleWorkoutPause}
          >
            {isWorkoutPaused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={() => setFinishChoiceOpen(true)}
            disabled={isSaving}
            className="wk-finish"
          >
            {isSaving ? 'Saving' : progress.saveAttempted ? 'Retry' : 'Finish'}
          </button>
        </div>

        <div className="wk-progress">
          <div
            role="progressbar"
            aria-label="Workout set progress"
            aria-valuemin={0}
            aria-valuemax={totalSets}
            aria-valuenow={completedSets}
            className="wk-track"
          >
            <div
              className="wk-fill"
              style={{ width: `${totalSets ? (completedSets / totalSets) * 100 : 0}%` }}
            />
          </div>
          <span className="wk-volume">{Number(totalVolume.toFixed(1))} kg</span>
        </div>

        <nav className="wk-steps" aria-label="Exercises">
          {activeTemplate.items.map((item, index) => {
            const itemState = progress.exercises[item.id]
            const isCurrent = item.id === progress.currentExerciseId
            const isComplete = Boolean(
              itemState?.sets.length && itemState.sets.every((set) => set.completed)
            )
            return (
              <button
                key={item.id}
                ref={(element) => {
                  stepRefs.current[item.id] = element
                }}
                type="button"
                aria-label={`Go to exercise ${index + 1}${isComplete ? ', completed' : ''}${isCurrent ? ', current' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => chooseExercise(item.id)}
                className={`wk-step${isComplete ? ' is-done' : ''}`}
              >
                {index + 1}
              </button>
            )
          })}
        </nav>
      </header>

      {visibleError && (
        <p className="wk-hint wk-error" role="alert">
          {visibleError}
        </p>
      )}

      {activeTemplate.items.map((item, index) => {
        const itemState = progress.exercises[item.id]
        if (!itemState) return null
        const isCurrent = item.id === progress.currentExerciseId
        const itemTimed = isTimed(item, activeTemplate.category)
        const itemName = item.exercise?.name ?? 'Exercise'
        const targetText = itemTimed
          ? item.duration_seconds ?? parseTargetNumber(item.target_reps) ?? 0
          : item.target_reps ?? '—'

        return (
          <article
            key={item.id}
            ref={(element) => {
              exerciseRefs.current[item.id] = element
            }}
            className={`wk-card${isCurrent ? ' is-current' : ''}`}
          >
            <div className="wk-row">
              <span className="wk-count">
                Exercise {index + 1} / {activeTemplate.items.length}
              </span>
              <div className="wk-row">
                {isCurrent && (
                  <span className="wk-badge">
                    Current
                  </span>
                )}
                {!isCurrent && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => chooseExercise(item.id)}
                    className="wk-current"
                  >
                    Set current
                  </button>
                )}
              </div>
            </div>

            <div className="wk-row wk-main">
              <button
                type="button"
                aria-label={`Enlarge ${itemName} thumbnail`}
                onClick={() => setExpandedImageFor(item.id)}
                className="wk-thumb"
              >
                {renderExerciseImage(item)}
              </button>
              <h2 className="wk-name">{itemName}</h2>
              <details className="wk-menu">
                <summary
                  className="wk-icon"
                  aria-label={`Exercise ${index + 1} options`}
                >
                  ⋯
                </summary>
                <div className="wk-menu-list">
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => skipExercise(item.id)}
                  >
                    Skip exercise
                  </button>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => resetExercise(item)}
                  >
                    Reset sets
                  </button>
                </div>
              </details>
            </div>

            <p className="wk-meta">
              <span>
                Plan: {plannedSetCount(item)} × {targetText}{itemTimed ? ' sec' : ''}
                {item.both_sides ? ' · Each side' : ''}
              </span>
              {item.exercise?.muscle_group && <span>{item.exercise.muscle_group}</span>}
            </p>

            <p className="wk-hint">{historyHint(item)}</p>

            <div className={`wk-sets${isStrength ? '' : ' no-weight'}`}>
              <div className="wk-set wk-labels">
                <span />
                {isStrength && <span>Weight (kg)</span>}
                <span>{itemTimed ? 'Seconds' : 'Reps'}</span>
                <span />
              </div>
              {itemState.sets.map((set, setIndex) => {
                const nextUncompletedSetId = itemState.sets.find(
                  (candidate) => !candidate.completed
                )?.id
                const isRestSet =
                  itemTimed &&
                  progress.currentExerciseId === item.id &&
                  (progress.restEndsAt != null || progress.pausedTimer?.phase === 'rest') &&
                  nextUncompletedSetId === set.id
                const isPausedSet =
                  progress.pausedTimer?.exerciseId === item.id &&
                  (progress.pausedTimer.phase === 'rest'
                    ? isRestSet
                    : progress.pausedTimer.setId === set.id)
                const hasTimerActive = hasTimedActivity
                const isTimerControl =
                  set.timerEndsAt != null ||
                  isRestSet ||
                  (progress.pausedTimer?.phase === 'exercise' &&
                    progress.pausedTimer.setId === set.id)
                const remainingSeconds = isRestSet && progress.restEndsAt != null
                  ? Math.max(0, Math.ceil((progress.restEndsAt - timerNow) / 1000))
                  : isPausedSet
                    ? Math.ceil((progress.pausedTimer?.remainingMs ?? 0) / 1000)
                    : set.timerEndsAt == null
                      ? timedSetDuration(set)
                      : Math.max(0, Math.ceil((set.timerEndsAt - timerNow) / 1000))
                const timerIsActive = set.timerEndsAt != null || isRestSet
                return (
                  <div key={set.id} className="wk-set-block">
                    <div className="wk-set">
                      <span className="wk-num">{setIndex + 1}</span>
                      {isStrength &&
                        renderNumberControl(item, set, 'weightKg', 'Weight (kg)', 2.5)}
                      {itemTimed ? (
                        <span className="wk-timed-value" aria-label={`Timer ${formatTime(remainingSeconds)}`}>
                          {formatTime(remainingSeconds)}
                          {item.both_sides && set.timerEndsAt != null && (
                            <small>{progress.timedSide === 'left' ? 'Left' : 'Right'}</small>
                          )}
                        </span>
                      ) : (
                        renderNumberControl(item, set, 'reps', 'Reps', 1)
                      )}
                      <button
                        type="button"
                        className="wk-check"
                        aria-pressed={set.completed}
                        aria-label={`${set.completed ? 'Undo' : 'Complete'} ${itemTimed ? 'timed ' : ''}set ${setIndex + 1}`}
                        disabled={isLocked}
                        onClick={() => completeSet(item.id, set.id)}
                      >
                        ✓
                      </button>
                    </div>
                    {itemTimed && (
                      <button
                        type="button"
                        className="wk-timer"
                        disabled={
                          isLocked ||
                          (set.completed && !isPausedSet) ||
                          (hasTimerActive && !isTimerControl)
                        }
                        onClick={() => controlTimedSet(item, set)}
                      >
                        {isPausedSet
                          ? `Resume · ${formatTime(remainingSeconds)}`
                          : timerIsActive
                            ? `Pause · ${formatTime(remainingSeconds)}`
                            : 'Start timer'}
                      </button>
                    )}
                    {setIndex >= plannedSetCount(item) && (
                      <button
                        type="button"
                        className="wk-remove-set"
                        aria-label={`Remove added set ${setIndex + 1}`}
                        disabled={isLocked}
                        onClick={() => removeSet(item.id, set.id)}
                      >
                        Remove added set
                      </button>
                    )}
                  </div>
                )
              })}
              <button
                type="button"
                className="wk-add"
                disabled={isLocked}
                onClick={() => addSet(item)}
              >
                + Add set
              </button>
            </div>

            {itemState.skipped && (
              <p className="wk-meta">Exercise skipped</p>
            )}
          </article>
        )
      })}

      {imageItem && (
        <div
          role="presentation"
          onClick={() => setExpandedImageFor(null)}
          className="wk-image-overlay"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${imageItem.exercise?.name ?? 'Exercise'} image`}
            onClick={(event) => event.stopPropagation()}
            className="wk-image-dialog"
          >
            <button
              type="button"
              aria-label="Close enlarged image"
              onClick={() => setExpandedImageFor(null)}
              className="wk-icon wk-image-close"
            >
              ×
            </button>
            {renderExerciseImage(imageItem, true)}
          </div>
        </div>
      )}
      {finishChoiceOpen && (
        <div
          role="presentation"
          className="wk-dialog-overlay"
          onClick={() => setFinishChoiceOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="finish-choice-title"
            className="wk-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="finish-choice-title">Finish workout</h2>
            <p>Save your completed sets or discard this workout.</p>
            <div className="wk-dialog-actions">
              <button type="button" onClick={saveFromFinish}>
                Save
              </button>
              <button
                type="button"
                className="wk-dialog-danger"
                onClick={() => {
                  setFinishChoiceOpen(false)
                  setDiscardConfirmOpen(true)
                }}
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
      {discardConfirmOpen && (
        <div role="presentation" className="wk-dialog-overlay">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="discard-confirm-title"
            aria-describedby="discard-confirm-description"
            className="wk-dialog"
          >
            <h2 id="discard-confirm-title">Are you sure?</h2>
            <p id="discard-confirm-description">
              Discard this workout and all unsaved sets?
            </p>
            <div className="wk-dialog-actions">
              <button type="button" onClick={() => setDiscardConfirmOpen(false)}>
                No
              </button>
              <button
                type="button"
                className="wk-dialog-danger"
                onClick={() => {
                  setDiscardConfirmOpen(false)
                  discardWorkout(true)
                }}
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}
      {setRestSeconds != null && (
        <div className="wk-rest-footer" role="timer" aria-live="polite">
          <div className="wk-rest-main">
            <span className="wk-rest-label">Rest timer</span>
            <span className="wk-rest-time">{formatTime(setRestSeconds)}</span>
          </div>
          <div className="wk-rest-controls">
            {[60, 90, 120].map((seconds) => (
              <button
                key={seconds}
                type="button"
                className={seconds === 60 ? 'is-default' : ''}
                onClick={() => setRestTimer(seconds)}
              >
                {seconds}s
              </button>
            ))}
            <button type="button" onClick={() => addRestSeconds(15)}>
              +15s
            </button>
            <button type="button" onClick={dismissRestTimer}>
              {setRestSeconds === 0 ? 'Done' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
