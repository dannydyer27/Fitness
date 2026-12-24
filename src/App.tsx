import { useEffect, useState, type FormEvent } from 'react'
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

type Tab = 'home' | 'history' | 'builder'
type Route = Tab | 'settings'

interface ActiveTemplate {
  id: string
  title: string
  category?: WorkoutCategory
  items: (WorkoutExercise & { exercise?: Exercise })[]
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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  const [tab, setTab] = useState<Tab>('home')
  const [route, setRoute] = useState<Route>('home')
  const [historyDetailOpen, setHistoryDetailOpen] = useState(false)
  const [activeTemplate, setActiveTemplate] = useState<ActiveTemplate | null>(null)
  const [loggerOpen, setLoggerOpen] = useState(false)

  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [workoutsLoading, setWorkoutsLoading] = useState(false)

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
    let active = true

    async function loadExercises() {
      setLoading(true)
      setError(null)

      let query = supabase
        .from('exercises')
        .select('id, user_id, name, category, muscle_group, created_at')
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
    setLoggerOpen(false)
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
    setLoggerOpen(true)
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
      .select('id, user_id, name, category, muscle_group, created_at')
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
    !session || route === 'settings' || (tab === 'history' && historyDetailOpen)

  const headerTitle =
    route === 'settings'
      ? 'Settings'
      : tab === 'home'
        ? 'Home'
        : tab === 'history'
          ? 'History'
          : 'Builder'

  return (
    <div className="min-h-dvh bg-white text-slate-900">
      <header className="sticky top-0 z-20 border-b border-orange-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            {route === 'settings' && (
              <button
                type="button"
                onClick={() => setRoute(tab)}
                aria-label="Back"
                className="rounded-full p-1.5 text-slate-700 hover:bg-orange-100 hover:text-slate-950"
              >
                ←
              </button>
            )}
            <div>
              <h1 className="text-base font-semibold text-slate-900">{headerTitle}</h1>
              {!session && (
                <p className="text-xs text-slate-600">MD Fitness · Sign in to continue</p>
              )}
            </div>
          </div>

          {session && (
            <button
              type="button"
              onClick={() => setRoute('settings')}
              aria-label="Open settings"
              title="Settings & Strava"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-orange-500 text-xs font-semibold text-white ring-2 ring-orange-200 hover:bg-orange-600"
            >
              {getInitials(session.user.email)}
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-4 pb-24">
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
                    <li key={ex.id} className="flex justify-between p-3 text-sm">
                      <span className="font-medium text-slate-900">{ex.name}</span>
                      <span className="text-slate-600">{ex.category}</span>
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
        ) : tab === 'home' ? (
          <section className="space-y-4">
            {loggerOpen ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {activeTemplate ? activeTemplate.title : 'Freestyle Session'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setLoggerOpen(false)}
                    className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-medium text-orange-900 hover:bg-orange-100"
                  >
                    Minimize
                  </button>
                </div>
                <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
                  <WorkoutLogger
                    userId={session.user.id}
                    exercises={exercises}
                    activeTemplate={activeTemplate}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between rounded-2xl border border-orange-200 bg-orange-50 p-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Start a workout</h2>
                    <p className="text-xs text-slate-600">
                      Pick a workout below or start freestyle
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('builder')
                        setRoute('builder')
                      }}
                      className="rounded-xl border border-orange-300 bg-white px-3 py-2 text-xs font-semibold text-orange-900 hover:bg-orange-100"
                    >
                      Builder
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTemplate(null)
                        setLoggerOpen(true)
                      }}
                      className="rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600"
                    >
                      Freestyle
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h2 className="text-sm font-semibold text-slate-900">Your workouts</h2>
                  {workoutsLoading ? (
                    <p className="text-sm text-slate-600">Loading workouts...</p>
                  ) : workouts.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      No workouts found. Add some in Builder or Supabase.
                    </p>
                  ) : (
                    <div className="grid gap-2.5">
                      {workouts.map((workout) => (
                        <button
                          key={workout.id}
                          type="button"
                          onClick={() => handleStartWorkoutFromHome(workout)}
                          className="w-full rounded-2xl border border-orange-200 bg-white p-4 text-left transition hover:border-orange-400 hover:bg-orange-50/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{workout.title}</span>
                            <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-medium text-orange-900">
                              {workout.category}
                            </span>
                          </div>
                          {workout.notes && (
                            <p className="mt-1 text-xs text-slate-600">{workout.notes}</p>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        ) : tab === 'history' ? (
          <WorkoutHistory
            userId={session.user.id}
            exercises={exercises}
            onDetailChange={setHistoryDetailOpen}
            onRepeatWorkout={() => {
              setTab('home')
              setRoute('home')
              setLoggerOpen(true)
            }}
          />
        ) : (
          <section className="space-y-4">
            <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
              <WorkoutTemplates
                userId={session.user.id}
                exercises={exercises}
                activeWorkoutId={activeTemplate?.id ?? null}
                onStartWorkout={(workout) => {
                  setActiveTemplate({
                    id: workout.id,
                    title: workout.title,
                    category: workout.category,
                    items: workout.items,
                  })
                  setTab('home')
                  setRoute('home')
                  setLoggerOpen(true)
                }}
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
                  <li key={ex.id} className="flex items-center justify-between p-3 text-sm">
                    <span className="font-medium text-slate-900">{ex.name}</span>
                    <span className="text-slate-600">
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
          className="fixed inset-x-0 bottom-0 z-20 border-t border-orange-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
        >
          <div className="mx-auto grid max-w-md grid-cols-3">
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
                className={`py-3 text-xs font-medium transition ${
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