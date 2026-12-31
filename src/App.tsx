import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import type {
  Exercise,
  ExerciseCategory,
  Workout,
  WorkoutCategory,
  WorkoutExercise,
} from './types/database'
import { WorkoutTemplates } from './components/WorkoutTemplates'
import { WorkoutLogger } from './components/WorkoutLogger'
import { WorkoutHistory } from './components/WorkoutHistory'
import { StravaPanel } from './components/StravaPanel'
import { ExerciseImage } from './components/ExerciseImage'
import { HomeContent, TabIcon } from './components/HomeUI'
import { PlanCalendar } from './components/PlanCalendar'
import { formatPace } from './lib/strava'
import { localDateKey } from './lib/localDate'

type Tab = 'home' | 'history' | 'plan' | 'builder'
type Route = Tab | 'settings' | 'workout'

interface ActiveTemplate {
  id: string
  title: string
  category: WorkoutCategory
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

interface RecentWorkout {
  id: string
  title: string
  category: string
  toneCategory: WorkoutCategory | 'Strava' | 'Swim'
  completedAt: string
  distanceM?: number | null
  pace?: string | null
}

function activeWorkoutStorageKey(userId: string) {
  return `fitness:active-workout:${userId}`
}

function getInitials(email?: string | null) {
  if (!email) return 'U'
  const local = email.split('@')[0] ?? 'U'
  const parts = local.split(/[._-]/).filter(Boolean)
  return (parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}` : local.slice(0, 2)).toUpperCase()
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const oauthCallbackHandled = useRef(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  const [tab, setTab] = useState<Tab>('home')
  const [route, setRoute] = useState<Route>('home')
  const [historyDetailOpen, setHistoryDetailOpen] = useState(false)
  const [activeTemplate, setActiveTemplate] = useState<ActiveTemplate | null>(null)

  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [workoutItems, setWorkoutItems] = useState<WorkoutExercise[]>([])
  const [workoutsLoading, setWorkoutsLoading] = useState(false)
  const [recentWorkouts, setRecentWorkouts] = useState<RecentWorkout[]>([])
  const [recentWorkoutsLoading, setRecentWorkoutsLoading] = useState(true)
  const [recentWorkoutsError, setRecentWorkoutsError] = useState<string | null>(null)

  const [exercises, setExercises] = useState<Exercise[]>([])
  const [categoryFilter, setCategoryFilter] = useState<'All' | ExerciseCategory>('All')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [newName, setNewName] = useState('')
  const [newCategory, setNewCategory] = useState<ExerciseCategory>('Weights')
  const [newMuscleGroup, setNewMuscleGroup] = useState('')

  useEffect(() => {
    if (!('wakeLock' in navigator)) return

    let wakeLock: WakeLockSentinel | null = null
    let requestPending = false
    let disposed = false

    async function requestWakeLock() {
      if (
        disposed ||
        document.visibilityState !== 'visible' ||
        wakeLock ||
        requestPending
      ) {
        return
      }

      requestPending = true
      try {
        const sentinel = await navigator.wakeLock.request('screen')
        if (disposed) {
          await sentinel.release()
          return
        }

        wakeLock = sentinel
        sentinel.addEventListener('release', () => {
          if (wakeLock === sentinel) wakeLock = null
        })
      } catch (wakeLockError) {
        console.warn('Could not keep the screen awake.', wakeLockError)
      } finally {
        requestPending = false
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') void requestWakeLock()
    }

    void requestWakeLock()
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (wakeLock) {
        void wakeLock.release().catch((wakeLockError: unknown) => {
          console.warn('Could not release the screen wake lock.', wakeLockError)
        })
      }
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthReady(true)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthReady(true)
    })

    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!authReady || oauthCallbackHandled.current) return
    oauthCallbackHandled.current = true

    const params = new URLSearchParams(window.location.search)
    const oauthError = params.get('error')
    if (oauthError) {
      const description = params.get('error_description')
      setAuthMessage(
        `Strava authorization failed: ${description || oauthError}`
      )
      window.history.replaceState({}, '', window.location.pathname)
      return
    }

    if (params.has('code') && params.has('scope')) {
      setRoute('settings')
    }
  }, [authReady])

  useEffect(() => {
    if (!session?.user) {
      setWorkouts([])
      setWorkoutItems([])
      return
    }

    const userId = session.user.id
    let active = true

    async function loadWorkouts() {
      setWorkoutsLoading(true)
      const { data, error: workoutsError } = await supabase
        .from('workouts')
        .select('id, user_id, title, category, notes, created_at')
        .order('created_at', { ascending: true })

      if (workoutsError) {
        if (!active) return
        setError(workoutsError.message)
        setWorkouts([])
        setWorkoutItems([])
        setWorkoutsLoading(false)
        return
      }

      const loadedWorkouts = (data as Workout[]) ?? []
      const workoutIds = loadedWorkouts.map((workout) => workout.id)
      let loadedItems: WorkoutExercise[] = []

      if (workoutIds.length > 0) {
        const { data: itemData, error: itemsError } = await supabase
          .from('workout_exercises')
          .select('*, exercise:exercises(*)')
          .in('workout_id', workoutIds)
          .order('order_index', { ascending: true })

        if (!active) return
        if (itemsError) {
          setError(itemsError.message)
          setWorkouts(loadedWorkouts)
          setWorkoutItems([])
          setWorkoutsLoading(false)
          return
        }
        loadedItems = (itemData as WorkoutExercise[]) ?? []
      }

      if (!active) return
      setWorkouts(loadedWorkouts)
      setWorkoutItems(loadedItems)
      setWorkoutsLoading(false)

      let savedWorkoutId: string | null = null
      try {
        savedWorkoutId = localStorage.getItem(activeWorkoutStorageKey(userId))
      } catch (storageError) {
        const message = storageError instanceof Error ? ` ${storageError.message}` : ''
        setError(`Could not restore the active workout.${message}`)
      }
      if (savedWorkoutId) {
        const savedWorkout = loadedWorkouts.find((workout) => workout.id === savedWorkoutId)
        if (savedWorkout) {
          setActiveTemplate({
            id: savedWorkout.id,
            title: savedWorkout.title,
            category: savedWorkout.category,
            items: loadedItems.filter((item) => item.workout_id === savedWorkout.id),
          })
          setRoute('workout')
        } else {
          try {
            localStorage.removeItem(activeWorkoutStorageKey(userId))
          } catch (storageError) {
            const message = storageError instanceof Error ? ` ${storageError.message}` : ''
            setError(`Could not clear the missing active workout.${message}`)
          }
        }
      }
    }

    loadWorkouts()
    return () => {
      active = false
    }
  }, [session])

  useEffect(() => {
    if (!session?.user) {
      setRecentWorkouts([])
      setRecentWorkoutsLoading(false)
      setRecentWorkoutsError(null)
      return
    }

    if (route !== 'home') return

    const userId = session.user.id
    let active = true

    async function loadRecentWorkouts() {
      setRecentWorkoutsLoading(true)
      setRecentWorkoutsError(null)

      const [sessionsRes, stravaRes, logsRes] = await Promise.all([
        supabase
          .from('workout_sessions')
          .select('id, workout_id, workout_title, category, completed_at')
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(200),
        supabase
          .from('strava_activities')
          .select('strava_id, name, type, distance_m, average_pace, start_date')
          .eq('user_id', userId)
          .order('start_date', { ascending: false })
          .limit(50),
        supabase
          .from('workout_logs')
          .select('id, workout_id, session_id, completed_at')
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(200),
      ])

      if (!active) return

      const items: RecentWorkout[] = []
      const sessionRows = sessionsRes.data ?? []
      const sessionsById = new Map(sessionRows.map((row) => [row.id, row]))
      const matchedSessionIds = new Set<string>()
      if (!sessionsRes.error) {
        for (const row of sessionRows) {
          items.push({
            id: `session-${row.id}`,
            title: row.workout_title,
            category: row.category,
            toneCategory: row.category,
            completedAt: row.completed_at,
          })
        }
      }
      if (!stravaRes.error) {
        for (const activity of stravaRes.data ?? []) {
          items.push({
            id: `strava-${activity.strava_id}`,
            title: activity.name,
            category: activity.type,
            toneCategory: activity.type === 'Swim' ? 'Swim' : 'Strava',
            completedAt: activity.start_date,
            distanceM: activity.distance_m,
            pace: formatPace({
              type: activity.type,
              average_pace: activity.average_pace,
            }),
          })
        }
      }
      if (!logsRes.error) {
        const groupedLogs = new Map<
          string,
          { workoutId: string | null; sessionId: string | null; completedAt: string }
        >()
        for (const row of logsRes.data ?? []) {
          const day = localDateKey(row.completed_at)
          const key = row.session_id
            ? `session:${row.session_id}`
            : `${day}::${row.workout_id ?? 'freestyle'}`
          if (!groupedLogs.has(key)) {
            groupedLogs.set(key, {
              workoutId: row.workout_id,
              sessionId: row.session_id,
              completedAt: row.completed_at,
            })
          }
        }

        for (const [key, row] of groupedLogs) {
          const day = localDateKey(row.completedAt)
          const matchingSessions = sessionRows.filter(
            (session) =>
              session.workout_id === row.workoutId &&
              localDateKey(session.completed_at) === day
          )
          const session = row.sessionId
            ? sessionsById.get(row.sessionId)
            : matchingSessions.length === 1
              ? matchingSessions[0]
              : undefined
          if (session) matchedSessionIds.add(session.id)
          const category = session?.category ?? 'Strength'
          items.push({
            id: `strength-${key}`,
            title:
              session?.workout_title ??
              (row.workoutId
                ? workouts.find((workout) => workout.id === row.workoutId)?.title ??
                  'Workout Session'
                : 'Freestyle Session'),
            category,
            toneCategory: category,
            completedAt: row.completedAt,
          })
        }
      }

      setRecentWorkouts(
        items
          .filter((item) => {
            if (!item.id.startsWith('session-')) return true
            return !matchedSessionIds.has(item.id.slice('session-'.length))
          })
          .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
          .slice(0, 3)
      )
      const errors = [sessionsRes.error, stravaRes.error, logsRes.error]
        .filter((queryError) => queryError !== null)
        .map((queryError) => queryError.message)
      setRecentWorkoutsError(
        errors.length ? `Could not load all recent workouts: ${errors.join('; ')}` : null
      )
      setRecentWorkoutsLoading(false)
    }

    void loadRecentWorkouts()
    return () => {
      active = false
    }
  }, [route, session, workouts])

  useEffect(() => {
    let active = true

    async function loadExercises() {
      setLoading(true)
      setError(null)

      let query = supabase
        .from('exercises')
        .select('id, user_id, name, category, muscle_group, image_path, created_at')
        .order('name', { ascending: true })

      if (categoryFilter !== 'All') {
        query = query.eq('category', categoryFilter)
      }

      const { data, error: queryError } = await query

      if (!active) return
      if (queryError) {
        setError(queryError.message)
      } else {
        setExercises((data as Exercise[]) ?? [])
      }
      setLoading(false)
    }

    loadExercises()
    return () => {
      active = false
    }
  }, [categoryFilter, session])

  async function handleSignIn(e: FormEvent) {
    e.preventDefault()
    setAuthMessage(null)
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    if (signInError) {
      setAuthMessage(signInError.message)
    }
  }

  async function handleSignUp() {
    setAuthMessage(null)
    const { error: signUpError } = await supabase.auth.signUp({
      email,
      password,
    })
    setAuthMessage(
      signUpError ? signUpError.message : 'Check your email to confirm your account.'
    )
  }

  async function handleSignOut() {
    setActiveTemplate(null)
    setRoute('home')
    await supabase.auth.signOut()
  }

  async function handleStartWorkoutFromHome(workout: Workout) {
    const currentUserId = session?.user.id
    if (!currentUserId) {
      setError('Sign in before starting a workout.')
      return
    }
    setError(null)

    const { data, error: itemsError } = await supabase
      .from('workout_exercises')
      .select('*, exercise:exercises(*)')
      .eq('workout_id', workout.id)
      .order('order_index', { ascending: true })

    if (itemsError) {
      setError(itemsError.message)
      return
    }

    try {
      localStorage.setItem(activeWorkoutStorageKey(currentUserId), workout.id)
    } catch (storageError) {
      const message = storageError instanceof Error ? ` ${storageError.message}` : ''
      setError(`Could not save the active workout for refresh.${message}`)
      return
    }

    setActiveTemplate({
      id: workout.id,
      title: workout.title,
      category: workout.category,
      items: (data as ActiveTemplate['items']) ?? [],
    })
    setRoute('workout')
  }

  function handleCloseWorkout() {
    if (!session?.user.id) return
    try {
      localStorage.removeItem(activeWorkoutStorageKey(session.user.id))
    } catch (storageError) {
      const message = storageError instanceof Error ? ` ${storageError.message}` : ''
      setError(`Could not clear the active workout.${message}`)
      return
    }
    setActiveTemplate(null)
    setRoute('home')
  }

  async function handleAddExercise(e: FormEvent) {
    e.preventDefault()
    if (!session?.user || !newName.trim()) return

    const { data, error: insertError } = await supabase
      .from('exercises')
      .insert({
        user_id: session.user.id,
        name: newName.trim(),
        category: newCategory,
        muscle_group: newMuscleGroup.trim() || null,
      })
      .select('id, user_id, name, category, muscle_group, image_path, created_at')
      .single()

    if (insertError) {
      setError(insertError.message)
      return
    }

    setExercises((prev) =>
      [...prev, data as Exercise].sort((a, b) => a.name.localeCompare(b.name))
    )
    setNewName('')
    setNewMuscleGroup('')
  }

  const hideBottomNav =
    !session ||
    route === 'workout' ||
    route === 'settings' ||
    (tab === 'history' && historyDetailOpen)

  const headerTitle =
    route === 'settings'
      ? 'Settings'
      : route === 'workout'
        ? activeTemplate?.title ?? 'Workout'
      : tab === 'home'
        ? 'Home'
        : tab === 'history'
          ? 'History'
          : tab === 'plan'
            ? 'Plan'
            : 'Builder'
  const footerTabs: { key: Tab | 'currentWorkout'; label: string }[] = [
    { key: 'home', label: 'Home' },
    ...(activeTemplate
      ? [{ key: 'currentWorkout' as const, label: activeTemplate.title }]
      : []),
    { key: 'history', label: 'History' },
    { key: 'plan', label: 'Plan' },
    { key: 'builder', label: 'Builder' },
  ]

  return (
    <div className={`app-shell bg-white text-slate-900 ${route === 'workout' ? 'workout-shell' : ''}`}>
      {route !== 'workout' && (
        <header className="app-header fx-header">
          <div className="app-container">
            <div className="flex items-center gap-2">
              {route === 'settings' && (
                <button
                  type="button"
                  onClick={() => setRoute(tab)}
                  aria-label="Back"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-xl text-slate-700 hover:bg-orange-100 hover:text-slate-950"
                >
                  ←
                </button>
              )}
              <div>
                <h1>{headerTitle}</h1>
                {!session && (
                  <p className="text-sm text-slate-600">MD Fitness · Sign in to continue</p>
                )}
              </div>
            </div>

            {session && (
              <button
                type="button"
                onClick={() => setRoute('settings')}
                aria-label="Open settings"
                title="Settings & Strava"
                className="fx-avatar"
              >
                {getInitials(session.user.email)}
              </button>
            )}
          </div>
        </header>
      )}

      <main
        className={
          route === 'workout'
            ? 'app-main workout-main wk'
            : `app-container app-main app-main-content space-y-4 ${
                tab === 'home' && route === 'home' ? 'home-main' : ''
              }`
        }
      >
        {authMessage && route !== 'workout' && (
          <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm text-orange-950">
            {authMessage}
          </div>
        )}

        {error && (route !== 'workout' || !activeTemplate) && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {session && activeTemplate && (
          <div className={route === 'workout' ? 'w-full' : 'hidden'}>
            <WorkoutLogger
              key={`${session.user.id}:${activeTemplate.id}`}
              userId={session.user.id}
              activeTemplate={activeTemplate}
              onCollapse={() => setRoute('home')}
              onExit={handleCloseWorkout}
              onFinish={handleCloseWorkout}
              externalError={error}
            />
          </div>
        )}

        {!authReady ? (
          <p className="text-sm text-slate-600">Checking session...</p>
        ) : !session ? (
          <div className="space-y-6">
            <form
              onSubmit={handleSignIn}
              className="space-y-3 rounded-2xl border border-orange-200 bg-orange-50 p-5"
            >
              <h2 className="font-semibold text-slate-900">Sign in</h2>
              <div className="space-y-3">
                <input
                  type="email"
                  required
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <input
                  type="password"
                  required
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={handleSignUp}
                  className="rounded-lg border border-orange-300 bg-white px-4 py-2 text-sm font-medium text-orange-900 hover:bg-orange-100"
                >
                  Sign up
                </button>
              </div>
            </form>

            <section className="space-y-3">
              <h2 className="text-base font-semibold text-slate-900">Default Exercise Library</h2>
              {loading ? (
                <p className="text-sm text-slate-600">Loading exercises...</p>
              ) : (
                <ul className="divide-y divide-orange-200 rounded-2xl border border-orange-200 bg-orange-50">
                  {exercises.map((ex) => (
                    <li key={ex.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                      <div className="flex min-w-0 items-center gap-3">
                        <ExerciseImage
                          exercise={ex}
                          className="h-12 w-12 shrink-0 rounded-lg object-cover"
                        />
                        <span className="font-medium text-slate-900">{ex.name}</span>
                      </div>
                      <span className="shrink-0 text-slate-600">{ex.category}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : route === 'settings' ? (
          <section className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-orange-200 bg-orange-50 p-4">
              <div>
                <p className="text-sm font-medium text-slate-900">{session.user.email}</p>
                <p className="text-xs text-slate-600">Signed in</p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-medium text-orange-900 hover:bg-orange-100"
              >
                Sign out
              </button>
            </div>

            <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
              <StravaPanel userId={session.user.id} />
            </div>
          </section>
        ) : route === 'workout' ? (
          activeTemplate ? null : (
            <p className="text-sm text-slate-600">Choose a workout from Home to get started.</p>
          )
        ) : tab === 'home' ? (
          <section className="space-y-3">
            {recentWorkoutsError && (
              <p className="text-sm text-red-700">{recentWorkoutsError}</p>
            )}
            {recentWorkoutsLoading && (
              <p className="text-sm text-slate-600">Loading recent workouts...</p>
            )}
            {workoutsLoading && (
              <p className="text-sm text-slate-600">Loading workouts...</p>
            )}
            {!workoutsLoading && workouts.length === 0 && (
              <p className="text-sm text-slate-600">
                No saved workouts yet. Build one to get started.
              </p>
            )}
            <HomeContent
              workouts={workouts.map(({ id, title, category }) => ({
                id,
                title,
                category,
                items: workoutItems.filter((item) => item.workout_id === id),
              }))}
              recent={recentWorkoutsLoading ? [] : recentWorkouts.map((workout) => ({
                id: workout.id,
                title: workout.title,
                category: workout.category,
                detail:
                  /run/i.test(workout.category) &&
                  workout.distanceM != null &&
                  workout.pace
                    ? `${(workout.distanceM / 1000).toFixed(2)} km at ${workout.pace}`
                    : undefined,
                date: workout.completedAt,
              }))}
              onStart={(id) => {
                const workout = workouts.find((item) => item.id === id)
                if (workout) void handleStartWorkoutFromHome(workout)
              }}
            />
          </section>
        ) : tab === 'history' ? (
          <WorkoutHistory
            userId={session.user.id}
            exercises={exercises}
            workouts={workouts}
            onDetailChange={setHistoryDetailOpen}
            onRepeatWorkout={(workoutId) => {
              setTab('home')
              setRoute('home')
              const workout = workouts.find((item) => item.id === workoutId)
              if (workout) void handleStartWorkoutFromHome(workout)
            }}
          />
        ) : tab === 'plan' ? (
          <PlanCalendar
            userId={session.user.id}
            workouts={workouts.map(({ id, title }) => ({ id, title }))}
          />
        ) : (
          <section className="space-y-4">
            <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
              <WorkoutTemplates
                userId={session.user.id}
                exercises={exercises}
              />
            </div>

            <form
              onSubmit={handleAddExercise}
              className="space-y-3 rounded-2xl border border-orange-200 bg-orange-50 p-4"
            >
              <h2 className="font-semibold text-slate-900">Add custom exercise</h2>
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Exercise name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ExerciseCategory)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="Weights">Weights</option>
                  <option value="Core">Core</option>
                  <option value="Yoga">Yoga</option>
                </select>
                <input
                  type="text"
                  placeholder="Muscle group (optional)"
                  value={newMuscleGroup}
                  onChange={(e) => setNewMuscleGroup(e.target.value)}
                  className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600"
              >
                Save exercise
              </button>
            </form>

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Exercises</h2>
              <div className="flex gap-1">
                {(['All', 'Weights', 'Core', 'Yoga'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-lg px-2.5 py-1 text-xs ${
                      categoryFilter === cat
                        ? 'bg-orange-500 text-white'
                        : 'border border-orange-200 bg-orange-50 text-slate-700 hover:bg-orange-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <p className="text-sm text-slate-600">Loading exercises...</p>
            ) : (
              <ul className="divide-y divide-orange-200 rounded-2xl border border-orange-200 bg-orange-50">
                {exercises.map((ex) => (
                  <li key={ex.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <div className="flex min-w-0 items-center gap-3">
                      <ExerciseImage
                        exercise={ex}
                        className="h-12 w-12 shrink-0 rounded-lg object-cover"
                      />
                      <span className="font-medium text-slate-900">{ex.name}</span>
                    </div>
                    <span className="shrink-0 text-slate-600">
                      {ex.category}
                      {ex.muscle_group ? ` · ${ex.muscle_group}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {!hideBottomNav && (
        <nav
          aria-label="Primary"
          className="app-footer fx-tabs"
        >
          <div className={`app-container grid ${activeTemplate ? 'grid-cols-5' : 'grid-cols-4'}`}>
            {footerTabs.map(({ key, label }) => {
              const workoutTab = key === 'currentWorkout'
              const tabRoute: Route = workoutTab ? 'workout' : key
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={route === tabRoute ? 'page' : undefined}
                  onClick={() => {
                    if (workoutTab) {
                      setRoute('workout')
                    } else {
                      setTab(key)
                      setRoute(key)
                    }
                  }}
                  className={`fx-tab${workoutTab ? ' fx-current-workout-tab' : ''}`}
                >
                  {workoutTab ? (
                    <span className="fx-current-workout-icon">
                      <TabIcon name="currentWorkout" />
                    </span>
                  ) : (
                    <TabIcon name={key} />
                  )}
                  {workoutTab ? (
                    <span className="fx-current-workout-label">{label}</span>
                  ) : (
                    label
                  )}
                </button>
              )
            })}
          </div>
        </nav>
      )}
    </div>
  )
}