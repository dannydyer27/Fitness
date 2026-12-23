import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const clientId = Deno.env.get('STRAVA_CLIENT_ID')!
  const clientSecret = Deno.env.get('STRAVA_CLIENT_SECRET')!

  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace('Bearer ', '')
  const supabase = createClient(supabaseUrl, serviceRoleKey)

  const { data: authData, error: authError } = await supabase.auth.getUser(token)
  if (authError || !authData.user) {
    return new Response('Unauthorized', { status: 401, headers: corsHeaders })
  }

  const userId = authData.user.id
  const { data: integration, error: intError } = await supabase
    .from('user_integrations')
    .select('*')
    .eq('user_id', userId)
    .eq('provider', 'strava')
    .single()

  if (intError || !integration) {
    return new Response('Strava not linked', { status: 400, headers: corsHeaders })
  }

  let accessToken = integration.access_token as string
  const expiresAtMs = new Date(integration.expires_at).getTime()

  if (expiresAtMs - Date.now() < 60_000) {
    const refreshRes = await fetch('https://www.strava.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: integration.refresh_token,
      }),
    })
    if (!refreshRes.ok) {
      return new Response('Failed to refresh Strava token', { status: 400, headers: corsHeaders })
    }
    const refreshed = await refreshRes.json()
    accessToken = refreshed.access_token
    await supabase
      .from('user_integrations')
      .update({
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_at: new Date(refreshed.expires_at * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
  }

  const activitiesRes = await fetch(
    'https://www.strava.com/api/v3/athlete/activities?per_page=50',
    { headers: { Authorization: `Bearer ${accessToken}` } }
  )

  if (!activitiesRes.ok) {
    return new Response('Failed to fetch Strava activities', { status: 400, headers: corsHeaders })
  }

  const rawActivities = await activitiesRes.json()
  const mapped = rawActivities
    .filter((a: { type?: string }) => a.type === 'Run' || a.type === 'Swim')
    .map((a: {
      id: number
      name: string
      type: 'Run' | 'Swim'
      distance?: number
      moving_time?: number
      start_date: string
    }) => {
      const distanceM = a.distance ?? null
      const movingTimeS = a.moving_time ?? null
      let averagePace: number | null = null
      if (distanceM && movingTimeS && distanceM > 0) {
        averagePace =
          a.type === 'Run'
            ? Number((movingTimeS / (distanceM / 1000)).toFixed(2)) // sec/km
            : Number((movingTimeS / (distanceM / 100)).toFixed(2)) // sec/100m
      }
      return {
        strava_id: a.id,
        user_id: userId,
        name: a.name,
        type: a.type,
        distance_m: distanceM ? Number(distanceM.toFixed(2)) : null,
        moving_time_s: movingTimeS,
        average_pace: averagePace,
        start_date: a.start_date,
        synced_at: new Date().toISOString(),
      }
    })

  if (mapped.length > 0) {
    const { error: upsertError } = await supabase
      .from('strava_activities')
      .upsert(mapped, { onConflict: 'strava_id' })

    if (upsertError) {
      return new Response(upsertError.message, { status: 500, headers: corsHeaders })
    }
  }

  return Response.json({ ok: true, synced: mapped.length }, { headers: corsHeaders })
})