import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'

type Exercise = {
  id: string
  name: string
  category: string
  muscle_group: string | null
}

export default function App() {
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadExercises() {
      const { data, error: queryError } = await supabase
        .from('exercises')
        .select('id, name, category, muscle_group')
        .limit(10)

      if (!active) return
      if (queryError) {
        setError(queryError.message)
      } else {
        setExercises(data ?? [])
      }
      setLoading(false)
    }

    loadExercises()
    return () => {
      active = false
    }
  }, [])

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-8">
      <div className="max-w-xl mx-auto space-y-4">
        <h1 className="text-2xl font-bold">MD Fitness — Supabase Check</h1>

        {loading && <p className="text-slate-400">Checking exercises table...</p>}

        {error && (
          <div className="rounded border border-red-500/50 bg-red-950/50 p-4 text-sm text-red-200">
            Query error: {error}
          </div>
        )}

        {!loading && !error && (
          <div className="rounded border border-slate-800 bg-slate-900 p-4">
            <p className="text-sm text-emerald-400 mb-3">
              Connected. Rows returned: {exercises.length}
            </p>
            {exercises.length === 0 ? (
              <p className="text-sm text-slate-400">
                No rows visible yet (either empty or blocked by RLS until signed in).
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {exercises.map((ex) => (
                  <li key={ex.id}>
                    {ex.name} — <span className="text-slate-400">{ex.category}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </main>
  )
}