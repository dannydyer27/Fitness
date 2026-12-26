import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Exercise, WorkoutCategory, WorkoutExercise } from '../types/database'
import { ExerciseImage } from './ExerciseImage'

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

interface WorkoutProgress {
  sessionId: string
  startedAt: number
  currentExerciseId: string
  exercises: Record<string, ExerciseProgress>
  saveAttempted: boolean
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

function defaultSet(item: WorkoutExercise, category: WorkoutCategory, weight = 0): WorkoutSet {
  const timed = isTimed(item, category)
  const target = parseTargetNumber(item.target_reps)
  const seconds = item.duration_seconds ?? (timed ? target ?? 0 : 0)

  return {
    id: crypto.randomUUID(),
    weightKg: String(weight),
    reps: timed ? '' : String(target ?? 0),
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
    currentExerciseId: items[0]?.id ?? '',
    exercises,
    saveAttempted: false,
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
        currentExerciseId,
        exercises,
        saveAttempted: parsed.saveAttempted === true,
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
    const date = log.completed_at.slice(0, 10)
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

function ExercisePlaceholder({ name }: { name: string }) {
  return (
    <div
      role="img"
      aria-label={`${name} image unavailable`}
      className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-center text-xs text-slate-500"
    >
      Image unavailable
    </div>
  )
}

export function WorkoutLogger({
  userId,
  activeTemplate,
  onCollapse,
  onExit,
  onFinish,
}: WorkoutLoggerProps) {
  const storageKey = `fitness:workout:${userId}:${activeTemplate.id}`
  const [initialState] = useState(() => loadProgress(storageKey, activeTemplate))
  const [progress, setProgress] = useState(initialState.progress)
  const [now, setNow] = useState(initialState.loadedAt)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [storageError, setStorageError] = useState(initialState.error)
  const [historyByExercise, setHistoryByExercise] = useState(
    () => new Map<string, ExerciseHistory>()
  )
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [expandedImageFor, setExpandedImageFor] = useState<string | null>(null)
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({})
  const exerciseRefs = useRef<Record<string, HTMLElement | null>>({})
  const priorExerciseRef = useRef(progress.currentExerciseId)
  const isStrength = activeTemplate.category === 'Strength'
  const isLocked = progress.saveAttempted || isSaving || saveError !== null
  const completedSets = activeTemplate.items.reduce(
    (total, item) =>
      total + (progress.exercises[item.id]?.sets.filter((set) => set.completed).length ?? 0),
    0
  )
  const totalSets = activeTemplate.items.reduce(
    (total, item) => total + (progress.exercises[item.id]?.sets.length ?? plannedSetCount(item)),
    0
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
  const elapsedSeconds = Math.max(0, Math.floor((now - progress.startedAt) / 1000))
  const imageItem = activeTemplate.items.find((item) => item.id === expandedImageFor)

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (priorExerciseRef.current === progress.currentExerciseId) return
    priorExerciseRef.current = progress.currentExerciseId
    exerciseRefs.current[progress.currentExerciseId]?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }, [progress.currentExerciseId])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress))
    } catch (storageError) {
      setStorageError(`Could not save the workout locally. ${errorMessage(storageError)}`)
    }
  }, [progress, storageKey])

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

  useEffect(() => {
    const interval = window.setInterval(() => {
      const tickAt = Date.now()
      setNow(tickAt)
      setProgress((current) => {
        let updatedExercises = current.exercises
        let changed = false

        for (const item of activeTemplate.items) {
          const itemState = current.exercises[item.id]
          if (!itemState) continue
          let updatedSets = itemState.sets
          for (const [index, set] of itemState.sets.entries()) {
            if (set.timerEndsAt == null || set.timerEndsAt > tickAt || set.completed) continue
            if (!changed) updatedExercises = { ...current.exercises }
            if (updatedSets === itemState.sets) updatedSets = [...itemState.sets]
            updatedSets[index] = {
              ...set,
              completed: true,
              completedAt: new Date(tickAt).toISOString(),
              timerEndsAt: null,
            }
            changed = true
          }
          if (updatedSets !== itemState.sets) {
            updatedExercises[item.id] = { ...itemState, sets: updatedSets }
          }
        }

        if (!changed) return current
        const currentExercise = updatedExercises[current.currentExerciseId]
        const currentItemIsDone =
          currentExercise?.sets.length &&
          currentExercise.sets.every((set) => set.completed)
        const nextId = currentItemIsDone
          ? nextUnfinishedExerciseId(
              activeTemplate.items,
              updatedExercises,
              current.currentExerciseId
            )
          : current.currentExerciseId
        return {
          ...current,
          currentExerciseId: nextId,
          exercises: updatedExercises,
        }
      })
    }, 500)

    return () => window.clearInterval(interval)
  }, [activeTemplate.items])

  function chooseExercise(exerciseId: string) {
    if (isLocked) return
    setProgress((current) =>
      updateExercise(
        { ...current, currentExerciseId: exerciseId },
        exerciseId,
        (exercise) => ({ ...exercise, skipped: false })
      )
    )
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

  function completeSet(exerciseId: string, setId: string) {
    if (isLocked) return
    setProgress((current) => {
      let updated = updateExercise(current, exerciseId, (exercise) => ({
        ...exercise,
        skipped: false,
        sets: exercise.sets.map((set) =>
          set.id === setId
            ? {
                ...set,
                completed: !set.completed,
                completedAt: set.completed ? null : new Date().toISOString(),
                timerEndsAt: null,
                touched: true,
              }
            : set
        ),
      }))
      const state = updated.exercises[exerciseId]
      if (state?.sets.length && state.sets.every((set) => set.completed)) {
        updated = {
          ...updated,
          currentExerciseId: nextUnfinishedExerciseId(
            activeTemplate.items,
            updated.exercises,
            exerciseId
          ),
        }
      }
      return updated
    })
  }

  function startStopTimer(item: WorkoutExercise, set: WorkoutSet) {
    if (isLocked) return
    const deadline =
      set.timerEndsAt == null
        ? Date.now() + (parseNonNegativeNumber(set.seconds) ?? 0) * 1000
        : null
    if (deadline != null && deadline <= Date.now()) return
    updateSet(item.id, set.id, (current) => ({
      ...current,
      timerEndsAt: deadline,
      completed: false,
      completedAt: null,
    }))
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
    const previousWeight =
      historyByExercise.get(item.exercise_id)?.logs.find((log) => log.weight_kg != null)
        ?.weight_kg ?? 0
    setProgress((current) =>
      updateExercise(current, item.id, () => ({
        sets: Array.from({ length: plannedSetCount(item) }, () =>
          defaultSet(item, activeTemplate.category, previousWeight)
        ),
        skipped: false,
      }))
    )
  }

  function skipExercise(itemId: string) {
    if (isLocked) return
    setProgress((current) => {
      const updated = updateExercise(current, itemId, (exercise) => ({
        ...exercise,
        skipped: true,
        sets: exercise.sets.map((set) => ({ ...set, timerEndsAt: null })),
      }))
      return {
        ...updated,
        currentExerciseId: nextUnfinishedExerciseId(
          activeTemplate.items,
          updated.exercises,
          itemId
        ),
      }
    })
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

  function finishWorkout() {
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
      <div className="min-w-0">
        <label
          htmlFor={`${item.id}-${set.id}-${field}`}
          className="mb-1 block text-xs font-medium text-slate-600"
        >
          {label}
        </label>
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-label={`Decrease ${label.toLowerCase()}`}
            disabled={isLocked}
            onClick={() => adjustNumber(item.id, set, field, -step)}
            className="h-11 w-11 shrink-0 rounded-lg border border-orange-200 bg-white text-lg text-slate-800 disabled:opacity-50"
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
            className="h-11 min-w-0 w-full rounded-lg border border-orange-200 bg-white px-1 text-center text-base text-slate-900 disabled:bg-slate-100"
          />
          <button
            type="button"
            aria-label={`Increase ${label.toLowerCase()}`}
            disabled={isLocked}
            onClick={() => adjustNumber(item.id, set, field, step)}
            className="h-11 w-11 shrink-0 rounded-lg border border-orange-200 bg-white text-lg text-slate-800 disabled:opacity-50"
          >
            +
          </button>
        </div>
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
      if (hitTarget) return 'You hit every set last time. Try +2.5 kg.'
      const lastWeight = logs.find((log) => log.weight_kg != null)?.weight_kg
      return lastWeight == null
        ? 'Repeat your last performance.'
        : `Repeat last weight: ${lastWeight} kg.`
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
      return <ExercisePlaceholder name={item.exercise?.name ?? 'Exercise'} />
    }

    return (
      <ExerciseImage
        exercise={item.exercise}
        className={
          enlarged
            ? 'max-h-[70vh] max-w-full rounded-xl object-contain'
            : 'h-28 w-28 shrink-0 rounded-xl object-cover'
        }
        onError={() =>
          setFailedImages((current) => ({ ...current, [item.id]: true }))
        }
      />
    )
  }

  if (!activeTemplate.items.length) {
    return (
      <section className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50 p-5">
        <p className="text-sm text-slate-700">This workout has no exercises yet.</p>
        <button
          type="button"
          onClick={onCollapse}
          className="min-h-11 w-full rounded-xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-600"
        >
          Back to home
        </button>
      </section>
    )
  }

  return (
    <section className="space-y-4">
      <header className="sticky top-0 z-20 space-y-3 rounded-2xl border border-orange-200 bg-orange-50 p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Collapse workout"
            title="Collapse workout"
            onClick={onCollapse}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-orange-200 bg-white text-xl text-slate-800"
          >
            ‹
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-slate-900">
              {activeTemplate.title}
            </h2>
            <p className="text-xs text-slate-600">
              {formatElapsed(elapsedSeconds)} · {completedSets}/{totalSets} sets
            </p>
          </div>
          <details className="relative">
            <summary
              aria-label="Workout menu"
              className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-orange-200 bg-white text-xl text-slate-800"
            >
              ...
            </summary>
            <div className="absolute right-0 top-12 z-30 w-44 rounded-xl border border-orange-200 bg-white p-1 shadow-lg">
              <button
                type="button"
                onClick={() => discardWorkout()}
                className="min-h-11 w-full rounded-lg px-3 text-left text-sm text-red-700 hover:bg-orange-50"
              >
                Discard workout
              </button>
            </div>
          </details>
          <button
            type="button"
            onClick={finishWorkout}
            disabled={isSaving}
            className="min-h-11 shrink-0 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
          >
            {isSaving ? 'Saving' : progress.saveAttempted ? 'Retry' : 'Finish'}
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>{completedSets} / {totalSets} sets</span>
            <span>{totalVolume.toFixed(1)} kg total volume</span>
          </div>
          <div
            role="progressbar"
            aria-label="Workout set progress"
            aria-valuemin={0}
            aria-valuemax={totalSets}
            aria-valuenow={completedSets}
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-orange-100"
          >
            <div
              className="h-full rounded-full bg-orange-500 transition-all"
              style={{ width: `${totalSets ? (completedSets / totalSets) * 100 : 0}%` }}
            />
          </div>
        </div>

        <nav aria-label="Workout exercises" className="flex flex-wrap gap-2">
          {activeTemplate.items.map((item, index) => {
            const itemState = progress.exercises[item.id]
            const isCurrent = item.id === progress.currentExerciseId
            const isComplete = Boolean(
              itemState?.sets.length && itemState.sets.every((set) => set.completed)
            )
            return (
              <button
                key={item.id}
                type="button"
                aria-label={`Go to exercise ${index + 1}${isComplete ? ', completed' : ''}${isCurrent ? ', current' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => chooseExercise(item.id)}
                className={`flex h-11 w-11 items-center justify-center rounded-full border text-sm font-semibold ${
                  isComplete
                    ? 'border-orange-500 bg-orange-500 text-white'
                    : isCurrent
                      ? 'border-orange-500 bg-white text-orange-900 ring-2 ring-orange-200'
                      : 'border-orange-200 bg-white text-slate-700'
                }`}
              >
                {index + 1}
              </button>
            )
          })}
        </nav>
        {(saveError || storageError || historyError) && (
          <div role="alert" className="space-y-1 text-sm text-red-700">
            {saveError && <p>{saveError}</p>}
            {storageError && <p>{storageError}</p>}
            {historyError && <p>{historyError}</p>}
          </div>
        )}
      </header>

      {activeTemplate.items.map((item, index) => {
        const itemState = progress.exercises[item.id]
        if (!itemState) return null
        const isCurrent = item.id === progress.currentExerciseId
        const itemTimed = isTimed(item, activeTemplate.category)
        const itemName = item.exercise?.name ?? 'Exercise'
        const targetText = itemTimed
          ? item.duration_seconds ?? parseTargetNumber(item.target_reps) ?? 0
          : item.target_reps ?? '—'
        const allComplete =
          itemState.sets.length > 0 && itemState.sets.every((set) => set.completed)

        return (
          <article
            key={item.id}
            ref={(element) => {
              exerciseRefs.current[item.id] = element
            }}
            className={`scroll-mt-48 space-y-3 rounded-2xl border p-4 ${
              isCurrent
                ? 'border-orange-400 bg-orange-50'
                : 'border-orange-200 bg-white'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-600">
                Exercise {index + 1} / {activeTemplate.items.length}
              </p>
              <div className="flex items-center gap-2">
                {isCurrent && (
                  <span className="rounded-full bg-orange-200 px-3 py-1 text-xs font-semibold text-orange-950">
                    Current
                  </span>
                )}
                {allComplete && (
                  <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-900">
                    Completed
                  </span>
                )}
                {!isCurrent && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => chooseExercise(item.id)}
                    className="min-h-11 rounded-full border border-orange-300 bg-white px-3 text-xs font-semibold text-orange-900 disabled:opacity-50"
                  >
                    Set current
                  </button>
                )}
                <details className="relative">
                  <summary
                    aria-label={`Exercise ${index + 1} menu`}
                    className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-orange-200 bg-white text-xl text-slate-800"
                  >
                    ...
                  </summary>
                  <div className="absolute right-0 top-12 z-10 w-44 rounded-xl border border-orange-200 bg-white p-1 shadow-lg">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => skipExercise(item.id)}
                      className="min-h-11 w-full rounded-lg px-3 text-left text-sm text-slate-800 hover:bg-orange-50 disabled:opacity-50"
                    >
                      Skip exercise
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => resetExercise(item)}
                      className="min-h-11 w-full rounded-lg px-3 text-left text-sm text-slate-800 hover:bg-orange-50 disabled:opacity-50"
                    >
                      Reset sets
                    </button>
                  </div>
                </details>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <button
                type="button"
                aria-label={`Enlarge ${itemName} thumbnail`}
                onClick={() => setExpandedImageFor(item.id)}
                className="min-h-11 min-w-11 rounded-xl text-left"
              >
                {renderExerciseImage(item)}
              </button>
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold leading-tight text-slate-900">
                  {itemName}
                </h3>
                {item.exercise?.muscle_group && (
                  <p className="mt-1 text-sm text-slate-600">
                    {item.exercise.muscle_group}
                  </p>
                )}
                <p className="mt-2 text-sm text-slate-700">
                  Plan: {plannedSetCount(item)} x {targetText}
                  {itemTimed ? ' sec' : ''}{item.both_sides ? ' each side' : ''}
                </p>
              </div>
            </div>

            <p className="rounded-lg bg-white/80 px-3 py-2 text-sm text-slate-700">
              {historyHint(item)}
            </p>

            <div className="space-y-2">
              {itemState.sets.map((set, setIndex) => {
                const remainingSeconds =
                  set.timerEndsAt == null
                    ? parseNonNegativeNumber(set.seconds) ?? 0
                    : Math.max(0, Math.ceil((set.timerEndsAt - now) / 1000))
                return (
                  <div
                    key={set.id}
                    className="space-y-2 rounded-xl border border-orange-100 bg-white p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-700">
                        Set {setIndex + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        {setIndex >= plannedSetCount(item) && (
                          <button
                            type="button"
                            aria-label={`Remove added set ${setIndex + 1}`}
                            disabled={isLocked}
                            onClick={() => removeSet(item.id, set.id)}
                            className="min-h-11 rounded-lg px-2 text-xs text-red-700 disabled:opacity-50"
                          >
                            Remove
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`${set.completed ? 'Undo' : 'Complete'} set ${setIndex + 1}`}
                          aria-pressed={set.completed}
                          disabled={isLocked}
                          onClick={() => completeSet(item.id, set.id)}
                          className={`flex h-11 w-11 items-center justify-center rounded-full border text-lg font-bold disabled:opacity-50 ${
                            set.completed
                              ? 'border-orange-500 bg-orange-500 text-white'
                              : 'border-orange-300 bg-white text-orange-900'
                          }`}
                        >
                          {set.completed ? '✓' : ''}
                        </button>
                      </div>
                    </div>
                    <div className={`grid gap-3 ${isStrength ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      {isStrength &&
                        renderNumberControl(item, set, 'weightKg', 'Weight (kg)', 2.5)}
                      {renderNumberControl(
                        item,
                        set,
                        itemTimed ? 'seconds' : 'reps',
                        itemTimed ? 'Seconds' : 'Reps',
                        1
                      )}
                    </div>
                    {itemTimed && (
                      <button
                        type="button"
                        disabled={isLocked || set.completed}
                        onClick={() => startStopTimer(item, set)}
                        className="min-h-11 w-full rounded-lg border border-orange-300 bg-orange-50 px-2 text-sm font-semibold text-orange-900 disabled:opacity-50"
                      >
                        {set.timerEndsAt == null
                          ? 'Start timer'
                          : `Stop · ${formatTime(remainingSeconds)}`}
                      </button>
                    )}
                  </div>
                )
              })}
              <button
                type="button"
                disabled={isLocked}
                onClick={() => addSet(item)}
                className="min-h-11 w-full rounded-xl border border-orange-300 bg-white px-4 text-sm font-semibold text-orange-900 disabled:opacity-50"
              >
                + Add set
              </button>
            </div>

            {itemState.skipped && (
              <p className="text-sm font-medium text-slate-600">Exercise skipped</p>
            )}
          </article>
        )
      })}

      {imageItem && (
        <div
          role="presentation"
          onClick={() => setExpandedImageFor(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${imageItem.exercise?.name ?? 'Exercise'} image`}
            onClick={(event) => event.stopPropagation()}
            className="relative rounded-2xl bg-white p-4"
          >
            <button
              type="button"
              aria-label="Close enlarged image"
              onClick={() => setExpandedImageFor(null)}
              className="absolute right-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl text-slate-900 shadow"
            >
              ×
            </button>
            {renderExerciseImage(imageItem, true)}
          </div>
        </div>
      )}
    </section>
  )
}
