import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import type { Exercise, ExerciseCategory, WorkoutExercise } from './types/database'
import { WorkoutTemplates } from './components/WorkoutTemplates'
import { WorkoutLogger } from './components/WorkoutLogger'
import { StravaPanel } from './components/StravaPanel'

type Tab = 'logger' | 'templates' | 'exercises' | 'strava'

interface ActiveTemplate {
  id: string
  title: string
  items: (WorkoutExercise & { exercise?: Exercise })[]
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  const [tab, setTab] = useState<Tab>('logger')
  const [activeTemplate, setActiveTemplate] = useState<ActiveTemplate | null>(null)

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
    await supabase.auth.signOut()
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

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">MD Fitness</h1>
            <p className="text-sm text-slate-400">
              {session
                ? `Signed in as ${session.user.email}`
                : 'Sign in to create templates and log sets'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {session && (
              <nav className="flex rounded-lg bg-slate-900 border border-slate-800 p-1">
                {(
                  [
                    ['logger', 'Logger'],
    ['templates', 'Templates'],
    ['exercises', 'Exercises'],
    ['strava', 'Strava'],
  ] as const
).map(([key, label]) => (
  <button
    key={key}
    type="button"
    onClick={() => setTab(key)}
    className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
      tab === key
        ? 'bg-emerald-600 text-white'
        : 'text-slate-300 hover:text-white'
    }`}
  >
    {label}
  </button>
))}
              </nav>
            )}

            {session && (
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700"
              >
                Sign out
              </button>
            )}
          </div>
        </header>

        {authMessage && (
          <div className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-emerald-300">
            {authMessage}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/50 bg-red-950/50 p-3 text-sm text-red-200">
            {error}
          </div>
        )}

        {!authReady ? (
          <p className="text-sm text-slate-400">Checking session...</p>
        ) : !session ? (
          <div className="space-y-6">
            <form
              onSubmit={handleSignIn}
              className="rounded-lg border border-slate-800 bg-slate-900 p-5 space-y-3"
            >
              <h2 className="font-semibold text-white">Sign in</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  required
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  type="password"
                  required
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={handleSignUp}
                  className="rounded bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700"
                >
                  Sign up
                </button>
              </div>
            </form>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">Default Exercise Library</h2>
              {loading ? (
                <p className="text-sm text-slate-400">Loading exercises...</p>
              ) : (
                <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900">
                  {exercises.map((ex) => (
                    <li key={ex.id} className="p-3 text-sm flex justify-between">
                      <span className="font-medium text-white">{ex.name}</span>
                      <span className="text-slate-400">{ex.category}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : tab === 'logger' ? (
          <WorkoutLogger
            userId={session.user.id}
            exercises={exercises}
            activeTemplate={activeTemplate}
          />
        ) : tab === 'templates' ? (
          <WorkoutTemplates
            userId={session.user.id}
            exercises={exercises}
            activeWorkoutId={activeTemplate?.id ?? null}
            onStartWorkout={(workout) => {
              setActiveTemplate({
                id: workout.id,
                title: workout.title,
                items: workout.items,
              })
              setTab('logger')
            }}
          />
          ) : tab === 'strava' ? (
          <StravaPanel userId={session.user.id} />
        ) : (
          <section className="space-y-4">
            {/* Existing Exercises tab content */}
          </section>
        )}
        ) : (
          <section className="space-y-4">
            <form
              onSubmit={handleAddExercise}
              className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3"
            >
              <h2 className="font-semibold text-white">Add custom exercise</h2>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Exercise name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                />
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ExerciseCategory)}
                  className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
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
                  className="rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
              >
                Save exercise
              </button>
            </form>

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-white">Exercises</h2>
              <div className="flex gap-1">
                {(['All', 'Weights', 'Core', 'Yoga'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded px-2.5 py-1 text-xs ${
                      categoryFilter === cat
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <p className="text-sm text-slate-400">Loading exercises...</p>
            ) : (
              <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900">
                {exercises.map((ex) => (
                  <li key={ex.id} className="flex items-center justify-between p-3 text-sm">
                    <span className="font-medium text-white">{ex.name}</span>
                    <span className="text-slate-400">
                      {ex.category}
                      {ex.muscle_group ? ` · ${ex.muscle_group}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      </div>
    </main>
  )
}