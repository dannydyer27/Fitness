import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getActivityTone } from '../lib/activityColors'
import { formatPace } from '../lib/strava'
import type { StravaActivity } from '../types/database'

interface StravaPanelProps {
  userId: string
}

const STRAVA_CLIENT_ID = import.meta.env.VITE_STRAVA_CLIENT_ID || '311956'

export function StravaPanel({ userId }: StravaPanelProps) {
  const [activities, setActivities] = useState<StravaActivity[]>([])
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const oauthCodeHandled = useRef(false)

  async function loadActivities() {
    const { data, error } = await supabase
      .from('strava_activities')
      .select('strava_id, user_id, name, type, distance_m, moving_time_s, average_pace, start_date, synced_at')
      .eq('user_id', userId)
      .order('start_date', { ascending: false })
      .limit(20)

    if (!error) setActivities((data as StravaActivity[]) ?? [])
  }

  async function exchangeCodeIfPresent() {
    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    if (!code || !params.has('scope') || oauthCodeHandled.current) return
    oauthCodeHandled.current = true

    setBusy(true)
    setStatus('Connecting Strava...')
    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token

    const { error } = await supabase.functions.invoke('strava-exchange', {
      body: { code },
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })

    // Clean OAuth query params from URL
    window.history.replaceState({}, '', window.location.pathname)

    if (error) {
      setStatus(error.message)
    } else {
      setStatus('Strava linked. Syncing activities...')
      await handleSync()
    }
    setBusy(false)
  }

  async function handleSync() {
    setBusy(true)
    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token

    const { error } = await supabase.functions.invoke('sync-strava', {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })

    if (error) {
      setStatus(error.message)
    } else {
      setStatus('Synced latest runs & swims.')
      await loadActivities()
    }
    setBusy(false)
  }

  function handleConnectStrava() {
    const redirectUri = `${window.location.origin}/`
    const url = new URL('https://www.strava.com/oauth/authorize')
    url.searchParams.set('client_id', STRAVA_CLIENT_ID)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('approval_prompt', 'auto')
    url.searchParams.set('scope', 'activity:read_all')
    window.location.href = url.toString()
  }

  useEffect(() => {
    loadActivities()
    exchangeCodeIfPresent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  return (
    <section className="space-y-4">
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-white">Strava</h2>
          <p className="text-xs text-slate-400">Link your account and sync runs & swims.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleConnectStrava}
            className="rounded bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50"
          >
            Connect Strava
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSync}
            className="rounded bg-slate-800 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            {busy ? 'Working...' : 'Sync now'}
          </button>
        </div>
      </div>

      {status && <p className="text-xs text-emerald-400">{status}</p>}

      <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900">
        {activities.length === 0 ? (
          <li className="p-4 text-sm text-slate-400">No synced Strava activities yet.</li>
        ) : (
          activities.map((a) => {
            const pace = formatPace(a)
            const tone = getActivityTone(a.type === 'Swim' ? 'Swim' : 'Strava')
            return (
              <li key={a.strava_id} className="p-3 text-sm flex items-center justify-between">
                <div>
                  <span className="font-medium text-white">{a.name}</span>
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-xs ${tone.badge}`}
                  >
                    {a.type}
                  </span>
                </div>
                <span className="font-mono text-xs text-slate-200">
                  {a.distance_m != null ? `${(a.distance_m / 1000).toFixed(2)} km` : ''}
                  {a.distance_m != null && pace ? ' · ' : ''}
                  {pace ? `Pace ${pace}` : ''}
                </span>
              </li>
            )
          })
        )}
      </ul>
    </section>
  )
}