import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getActivityTone } from '../lib/activityColors'
import { formatDate } from '../lib/formatDate'
import { formatPace } from '../lib/strava'
import { localDateKey } from '../lib/localDate'
import type {
  Exercise,
  StravaActivity,
  Workout,
  WorkoutCategory,
  WorkoutLog,
  WorkoutSession,
} from '../types/database'

interface WorkoutHistoryProps {
  userId: string
  exercises: Exercise[]
  workouts: Pick<Workout, 'id' | 'title'>[]
  onRepeatWorkout: (workoutId: string | null) => void
  onDetailChange?: (isOpen: boolean) => void
}

type HistoryItem =
  | {
      kind: 'strength'
      id: string
      dateKey: string
      timestamp: string
      title: string
      category: WorkoutCategory
      workoutId: string | null
      logs: WorkoutLog[]
    }
  | {
      kind: 'session'
      id: string
      dateKey: string
      timestamp: string
      session: WorkoutSession
    }
  | {
      kind: 'strava'
      id: string
      dateKey: string
      timestamp: string
      activity: StravaActivity
    }

function getHistoryTone(item: HistoryItem) {
  const category =
    item.kind === 'strava'
      ? item.activity.type === 'Swim'
        ? 'Swim'
        : 'Strava'
      : item.kind === 'session'
        ? item.session.category
        : item.category
  return getActivityTone(category)
}

export function WorkoutHistory({
  userId,
  exercises,
  workouts,
  onRepeatWorkout,
  onDetailChange,
}: WorkoutHistoryProps) {
  const [logs, setLogs] = useState<WorkoutLog[]>([])
  const [sessions, setSessions] = useState<WorkoutSession[]>([])
  const [activities, setActivities] = useState<StravaActivity[]>([])
  const [filter, setFilter] = useState<
    'all' | 'strength' | WorkoutCategory | 'Run' | 'Swim'
  >('all')
  const [selected, setSelected] = useState<HistoryItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [historyError, setHistoryError] = useState<string | null>(null)

  const exerciseMap = useMemo(
    () => new Map(exercises.map((e) => [e.id, e.name])),
    [exercises]
  )
  const workoutMap = useMemo(
    () => new Map(workouts.map((workout) => [workout.id, workout.title])),
    [workouts]
  )

  useEffect(() => {
    onDetailChange?.(selected !== null)
  }, [selected, onDetailChange])

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setHistoryError(null)
      const [logsRes, stravaRes, sessionsRes] = await Promise.all([
        supabase
          .from('workout_logs')
          .select(
            'id, user_id, workout_id, session_id, exercise_id, set_number, reps, weight_kg, duration_seconds, completed_at'
          )
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(200),
        supabase
          .from('strava_activities')
          .select(
            'strava_id, user_id, name, type, distance_m, moving_time_s, average_pace, start_date, synced_at'
          )
          .eq('user_id', userId)
          .order('start_date', { ascending: false })
          .limit(50),
        supabase
          .from('workout_sessions')
          .select('id, user_id, workout_id, workout_title, category, completed_at')
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(200),
      ])
      if (cancelled) return
      if (!logsRes.error) setLogs((logsRes.data as WorkoutLog[]) ?? [])
      if (!stravaRes.error) setActivities((stravaRes.data as StravaActivity[]) ?? [])
      if (sessionsRes.error) {
        setHistoryError(sessionsRes.error.message)
      } else {
        setSessions((sessionsRes.data as WorkoutSession[]) ?? [])
      }
      setLoading(false)
    }
    load()
    return () => {
      cancelled = true
    }
  }, [userId])

  const items = useMemo<HistoryItem[]>(() => {
    const grouped = new Map<string, WorkoutLog[]>()
    for (const row of logs) {
      const day = localDateKey(row.completed_at)
      const key = row.session_id
        ? `session:${row.session_id}`
        : `${day}::${row.workout_id ?? 'freestyle'}`
      const bucket = grouped.get(key) ?? []
      bucket.push(row)
      grouped.set(key, bucket)
    }

    const sessionsById = new Map(sessions.map((session) => [session.id, session]))
    const matchedSessionIds = new Set<string>()
    const strengthItems: HistoryItem[] = Array.from(grouped.entries()).map(
      ([key, rows]) => {
        const firstLog = rows[0]
        const orderedLogs = [...rows].sort(
          (a, b) =>
            a.completed_at.localeCompare(b.completed_at) ||
            a.order_index - b.order_index ||
            a.set_number - b.set_number
        )
        const day = firstLog ? localDateKey(firstLog.completed_at) : key.split('::')[0]
        const matchingSessions = sessions.filter(
          (session) =>
            session.workout_id === (firstLog?.workout_id ?? null) &&
            localDateKey(session.completed_at) === day
        )
        const session =
          (firstLog?.session_id
            ? sessionsById.get(firstLog.session_id)
            : undefined) ??
          (matchingSessions.length === 1 ? matchingSessions[0] : undefined)
        if (session) matchedSessionIds.add(session.id)

        const latest = rows[0]?.completed_at ?? `${day}T00:00:00Z`
        return {
          kind: 'strength',
          id: key,
          dateKey: day,
          timestamp: latest,
          title:
            session?.workout_title ??
            (firstLog?.workout_id
              ? workoutMap.get(firstLog.workout_id) ?? 'Workout'
              : 'Freestyle Session'),
          category: session?.category ?? 'Strength',
          workoutId: firstLog?.workout_id ?? null,
          logs: orderedLogs,
        }
      }
    )

    const stravaItems: HistoryItem[] = activities.map((a) => ({
      kind: 'strava',
      id: String(a.strava_id),
      dateKey: localDateKey(a.start_date),
      timestamp: a.start_date,
      activity: a,
    }))

    const sessionItems: HistoryItem[] = sessions
      .filter((session) => !matchedSessionIds.has(session.id))
      .map((session) => ({
        kind: 'session' as const,
        id: session.id,
        dateKey: localDateKey(session.completed_at),
        timestamp: session.completed_at,
        session,
      }))

    return [...strengthItems, ...sessionItems, ...stravaItems]
      .filter((item) => {
        if (filter === 'all') return true
        if (filter === 'strength') {
          return item.kind === 'strength' && item.category === 'Strength'
        }
        if (filter === 'Core' || filter === 'Yoga') {
          return (
            (item.kind === 'session' && item.session.category === filter) ||
            (item.kind === 'strength' && item.category === filter)
          )
        }
        return item.kind === 'strava' && item.activity.type === filter
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 10)
  }, [logs, sessions, activities, filter, workoutMap])

  async function handleDeleteLog(logId: string) {
    const { error } = await supabase
      .from('workout_logs')
      .delete()
      .eq('id', logId)
      .eq('user_id', userId)
    if (error) return

    setLogs((prev) => prev.filter((r) => r.id !== logId))
    setSelected((prev) => {
      if (!prev || prev.kind !== 'strength') return prev
      const remaining = prev.logs.filter((r) => r.id !== logId)
      return remaining.length ? { ...prev, logs: remaining } : null
    })
  }

  // Full-screen replacement detail view
  if (selected) {
    const tone = getHistoryTone(selected)
    return (
      <section className="min-h-[calc(100dvh-4rem)] space-y-4 pb-8">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <span>←</span>
            <span>History</span>
          </button>
          <span className="text-xs font-mono text-slate-600">
            {formatDate(selected.dateKey)}
          </span>
        </div>

        {selected.kind === 'strava' ? (
          <div className={`history-panel rounded-2xl border p-4 space-y-3 ${tone.panel}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">{selected.activity.name}</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone.badge}`}>
                {selected.activity.type}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/70 p-3">
                <p className="text-[11px] text-slate-600">Distance</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {selected.activity.distance_m != null
                    ? `${(selected.activity.distance_m / 1000).toFixed(2)} km`
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-white/70 p-3">
                <p className="text-[11px] text-slate-600">Time</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {selected.activity.moving_time_s != null
                    ? `${Math.round(selected.activity.moving_time_s / 60)} min`
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-white/70 p-3">
                <p className="text-[11px] text-slate-600">Pace</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {formatPace(selected.activity) ?? '—'}
                </p>
              </div>
            </div>
          </div>
        ) : selected.kind === 'session' ? (
          <div className={`history-panel space-y-3 rounded-2xl border p-4 ${tone.panel}`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {selected.session.workout_title}
                </h2>
                <p className="text-xs text-slate-600">Workout completed</p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone.badge}`}>
                {selected.session.category}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onRepeatWorkout(selected.session.workout_id)}
              className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Repeat
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className={`history-panel flex items-center justify-between gap-2 rounded-2xl border p-4 ${tone.panel}`}>
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{selected.title}</h2>
                <p className="text-xs text-slate-600">{selected.logs.length} logged sets</p>
              </div>
              <button
                type="button"
                onClick={() => onRepeatWorkout(selected.workoutId)}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Repeat
              </button>
            </div>

            <div className={`divide-y rounded-2xl border ${tone.divider} ${tone.panel}`}>
              {selected.logs.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      {exerciseMap.get(row.exercise_id) ?? row.exercise_id}
                    </p>
                    <p className="text-xs text-slate-600">Set #{row.set_number}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-700 tabular-nums">
                      {[
                        row.weight_kg != null ? `${row.weight_kg} kg` : null,
                        row.reps != null ? `${row.reps} reps` : null,
                        row.duration_seconds != null ? `${row.duration_seconds}s` : null,
                      ]
                        .filter(Boolean)
                        .join(' × ') || 'Done'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteLog(row.id)}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-100"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    )
  }

  return (
    <section className="space-y-4 pb-24">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ['all', 'All'],
            ['strength', 'Strength'],
            ['Core', 'Core'],
            ['Yoga', 'Yoga'],
            ['Run', 'Runs'],
            ['Swim', 'Swims'],
          ] as const
        ).map(([key, label]) => {
          const category: WorkoutCategory | 'Strava' | 'Swim' | null =
            key === 'all'
              ? null
              : key === 'strength'
                ? 'Strength'
                : key === 'Swim'
                  ? 'Swim'
                  : key === 'Run'
                  ? 'Strava'
                  : key
          const tone = category ? getActivityTone(category) : null
          const filterTone = tone
            ? filter === key
              ? tone.filterSelected
              : tone.filterIdle
            : filter === key
              ? 'border-slate-300 bg-slate-200 text-slate-900'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'

          return (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium ${filterTone}`}
            >
              {label}
            </button>
          )
        })}
      </div>

      {historyError && (
        <p className="rounded-xl border border-rose-800 bg-rose-950/50 p-3 text-sm text-rose-300">
          Could not load completed workouts: {historyError}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-400">Loading history...</p>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-sm text-slate-400">
          No logged workouts or Strava activities yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const tone = getHistoryTone(item)
            const pace = item.kind === 'strava' ? formatPace(item.activity) : null
            return (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                onClick={() => setSelected(item)}
                className={`w-full rounded-2xl border p-4 text-left transition active:scale-[0.99] ${tone.panel} ${tone.hover}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {item.kind === 'strava'
                        ? item.activity.name
                        : item.kind === 'session'
                          ? item.session.workout_title
                          : item.title}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tone.badge}`}
                    >
                      {item.kind === 'strava'
                        ? item.activity.type
                        : item.kind === 'session'
                          ? item.session.category
                          : item.category}
                    </span>
                  </div>
                  <span className="text-slate-500 text-sm">›</span>
                </div>
                <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                  {formatDate(item.dateKey)}
                  {item.kind === 'strava' && item.activity.distance_m != null
                    ? ` · ${(item.activity.distance_m / 1000).toFixed(2)} km`
                    : ''}
                  {pace ? ` · Pace ${pace}` : ''}
                  {item.kind === 'strength'
                    ? ` · ${item.logs.length} sets`
                    : item.kind === 'session'
                      ? ' · Workout complete'
                      : ''}
                </p>
                {item.kind === 'strength' && (
                  <p className="mt-1 text-xs text-slate-600">
                    {Array.from(
                      new Set(
                        item.logs.map(
                          (row) =>
                            exerciseMap.get(row.exercise_id) ?? row.exercise_id
                        )
                      )
                    ).join(', ')}
                  </p>
                )}
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}