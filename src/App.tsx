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
import { getActivityTone } from './lib/activityColors'
import { formatDate } from './lib/formatDate'
import { formatPace } from './lib/strava'

type Tab = 'home' | 'history' | 'builder'
type Route = Tab | 'settings' | 'workout'

interface ActiveTemplate {
  id: string
  title: string
  category?: WorkoutCategory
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
      return
    }

    let active = true

    async function loadWorkouts() {
      setWorkoutsLoading(true)
      const { data, error: workoutsError } = await supabase
        .from('workouts')
        .select('id, user_id, title, category, notes, created_at')
        .order('created_at', { ascending: true })

      if (!active) return
      if (workoutsError) {
        setError(workoutsError.message)
      } else {
        setWorkouts((data as Workout[]) ?? [])
      }
      setWorkoutsLoading(false)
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
          .select('id, workout_id, completed_at')
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(200),
      ])

      if (!active) return

      const items: RecentWorkout[] = []
      if (!sessionsRes.error) {
        for (const row of sessionsRes.data ?? []) {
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
          { workoutId: string | null; completedAt: string }
        >()
        for (const row of logsRes.data ?? []) {
          const day = row.completed_at.slice(0, 10)
          const key = `${day}::${row.workout_id ?? 'freestyle'}`
          if (!groupedLogs.has(key)) {
            groupedLogs.set(key, {
              workoutId: row.workout_id,
              completedAt: row.completed_at,
            })
          }
        }

        for (const [key, row] of groupedLogs) {
          items.push({
            id: `strength-${key}`,
            title: row.workoutId
              ? workouts.find((workout) => workout.id === row.workoutId)?.title ??
                'Workout Session'
              : 'Freestyle Session',
            category: 'Strength',
            toneCategory: 'Strength',
            completedAt: row.completedAt,
          })
        }
      }

      setRecentWorkouts(
        items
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

    setActiveTemplate({
      id: workout.id,
      title: workout.title,
      category: workout.category,
      items: (data as ActiveTemplate['items']) ?? [],
    })
    setRoute('workout')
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
    !session || route === 'settings' || route === 'workout' || (tab === 'history' && historyDetailOpen)

  const headerTitle =
    route === 'settings'
      ? 'Settings'
      : route === 'workout'
        ? activeTemplate?.title ?? 'Workout'
      : tab === 'home'
        ? 'Home'
        : tab === 'history'
          ? 'History'
          : 'Builder'
  return (
    <div className="app-shell bg-white text-slate-900">
      <header className="app-header border-b border-orange-200 bg-white">
        <div className="app-container">
          <div className="flex items-center gap-2">
            {(route === 'settings' || route === 'workout') && (
              <button
                type="button"
                onClick={() => setRoute(route === 'settings' ? tab : 'home')}
                aria-label={route === 'settings' ? 'Back' : 'Back to home'}
                className="flex h-10 w-10 items-center justify-center rounded-full text-xl text-slate-700 hover:bg-orange-100 hover:text-slate-950"
              >
                ←
              </button>
            )}
            <div>
              <h1 className="app-title font-semibold text-slate-900">{headerTitle}</h1>
              {!session && (
                <p className="text-sm text-slate-600">MD Fitness · Sign in to continue</p>
              )}
            </div>
          </div>

          {session && route !== 'workout' && (
            <button
              type="button"
              onClick={() => setRoute('settings')}
              aria-label="Open settings"
              title="Settings & Strava"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-500 text-sm font-semibold text-white ring-2 ring-orange-200 hover:bg-orange-600"
            >
              {getInitials(session.user.email)}
            </button>
          )}
        </div>
      </header>

      <main className="app-container app-main app-main-content space-y-4">
        {authMessage && (
          <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm text-orange-950">
            {authMessage}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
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
          activeTemplate ? (
            <WorkoutLogger
              key={activeTemplate.id}
              userId={session.user.id}
              activeTemplate={activeTemplate}
              onExit={() => setRoute('home')}
            />
          ) : (
            <p className="text-sm text-slate-600">Choose a workout from Home to get started.</p>
          )
        ) : tab === 'home' ? (
          <section className="space-y-3">
            <div className="home-workout-panel rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <h2 className="text-sm font-semibold text-slate-900">Last 3 workouts</h2>
              {recentWorkoutsError && (
                <p className="mt-1 text-sm text-red-700">{recentWorkoutsError}</p>
              )}
              {recentWorkoutsLoading ? (
                <p className="mt-1 text-sm text-slate-600">Loading recent workouts...</p>
              ) : recentWorkouts.length > 0 ? (
                <ul className="mt-1 divide-y divide-slate-200">
                  {recentWorkouts.map((workout) => {
                    const tone = getActivityTone(workout.toneCategory)
                    return (
                      <li
                        key={workout.id}
                        className="flex min-w-0 items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">
                              {workout.title}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${tone.badge}`}
                            >
                              {workout.category}
                            </span>
                          </div>
                          {(workout.distanceM != null || workout.pace) && (
                            <p className="mt-0.5 text-xs text-slate-600">
                              {workout.distanceM != null
                                ? `${(workout.distanceM / 1000).toFixed(2)} km`
                                : ''}
                              {workout.distanceM != null && workout.pace ? ' · ' : ''}
                              {workout.pace ? `Pace ${workout.pace}` : ''}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-xs text-slate-600">
                          {formatDate(workout.completedAt)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : !recentWorkoutsError ? (
                <p className="mt-1 text-sm text-slate-600">No completed workouts yet.</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Your workouts</h2>
              {workoutsLoading ? (
                <p className="text-sm text-slate-600">Loading workouts...</p>
              ) : workouts.length === 0 ? (
                <p className="text-sm text-slate-600">
                  No saved workouts yet. Build one to get started.
                </p>
              ) : (
                <div className="grid gap-2">
                  {workouts.map((workout) => {
                    const tone = getActivityTone(workout.category)
                    return (
                      <button
                        key={workout.id}
                        type="button"
                        onClick={() => handleStartWorkoutFromHome(workout)}
                        className={`w-full rounded-2xl border p-3 text-left transition ${tone.panel} ${tone.hover}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{workout.title}</span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${tone.badge}`}
                          >
                            {workout.category}
                          </span>
                        </div>
                        {workout.notes && (
                          <p className="mt-1 text-sm text-slate-600">{workout.notes}</p>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        ) : tab === 'history' ? (
          <WorkoutHistory
            userId={session.user.id}
            exercises={exercises}
            onDetailChange={setHistoryDetailOpen}
            onRepeatWorkout={(workoutId) => {
              setTab('home')
              setRoute('home')
              const workout = workouts.find((item) => item.id === workoutId)
              if (workout) void handleStartWorkoutFromHome(workout)
            }}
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
          className="app-footer border-t border-orange-200 bg-white"
        >
          <div className="app-container grid grid-cols-3">
            {(
              [
                ['home', 'Home'],
                ['history', 'History'],
                ['builder', 'Builder'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTab(key)
                  setRoute(key)
                }}
                className={`py-3 text-sm font-medium transition ${
                  tab === key
                    ? 'bg-orange-50 font-semibold text-orange-600'
                    : 'text-slate-600 hover:bg-orange-50/60 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}