import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

interface PlanCalendarProps {
  userId: string
  workouts: { id: string; title: string }[]
}

interface PlannedWorkout {
  id: string
  user_id: string
  workout_id: string | null
  workout_title: string
  activity_type: 'workout' | 'run' | 'swim'
  scheduled_date: string
}

function monthDateKey(year: number, month: number, day = 1) {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
}

function startOfWeek(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function PlanCalendar({ userId, workouts }: PlanCalendarProps) {
  const [currentMonth] = useState(() => new Date())
  const [month, setMonth] = useState(
    () => new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1)
  )
  const [currentWeek] = useState(() => startOfWeek(new Date()))
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [activityDays, setActivityDays] = useState<Set<string>>(() => new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [plannedWorkouts, setPlannedWorkouts] = useState<PlannedWorkout[]>([])
  const [plansLoading, setPlansLoading] = useState(true)
  const [plansError, setPlansError] = useState<string | null>(null)
  const [addingDate, setAddingDate] = useState<string | null>(null)
  const [savingDate, setSavingDate] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  const { days, leadingDays, monthLabel, isCurrentMonth } = useMemo(() => {
    const year = month.getFullYear()
    const monthIndex = month.getMonth()
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
    const firstWeekday = new Date(year, monthIndex, 1).getDay()
    return {
      days: Array.from({ length: daysInMonth }, (_, index) => index + 1),
      leadingDays: (firstWeekday + 6) % 7,
      monthLabel: month.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
      isCurrentMonth:
        year === currentMonth.getFullYear() &&
        monthIndex === currentMonth.getMonth(),
    }
  }, [currentMonth, month])

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = new Date(weekStart)
        date.setDate(date.getDate() + index)
        return date
      }),
    [weekStart]
  )
  const weekEnd = weekDays[6]
  const isCurrentWeek = weekStart.getTime() === currentWeek.getTime()
  const weekLabel = `${weekStart.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })} – ${weekEnd.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`

  useEffect(() => {
    let active = true
    const startKey = monthDateKey(month.getFullYear(), month.getMonth())
    const endKey = monthDateKey(month.getFullYear(), month.getMonth() + 1)
    const start = `${startKey}T00:00:00.000Z`
    const end = `${endKey}T00:00:00.000Z`

    async function loadActivityDays() {
      setLoading(true)
      setError(null)
      setActivityDays(new Set())
      const [sessionsRes, logsRes, stravaRes] = await Promise.all([
        supabase
          .from('workout_sessions')
          .select('completed_at')
          .eq('user_id', userId)
          .gte('completed_at', start)
          .lt('completed_at', end),
        supabase
          .from('workout_logs')
          .select('completed_at')
          .eq('user_id', userId)
          .gte('completed_at', start)
          .lt('completed_at', end),
        supabase
          .from('strava_activities')
          .select('start_date')
          .eq('user_id', userId)
          .gte('start_date', start)
          .lt('start_date', end),
      ])
      if (!active) return

      const queryErrors = [sessionsRes.error, logsRes.error, stravaRes.error]
        .filter((queryError) => queryError !== null)
        .map((queryError) => queryError.message)
      if (queryErrors.length) {
        setError(`Could not load all activity days: ${queryErrors.join('; ')}`)
      }

      const dates = new Set<string>()
      for (const date of sessionsRes.data ?? []) {
        dates.add(date.completed_at.slice(0, 10))
      }
      for (const date of logsRes.data ?? []) {
        dates.add(date.completed_at.slice(0, 10))
      }
      for (const date of stravaRes.data ?? []) {
        dates.add(date.start_date.slice(0, 10))
      }
      setActivityDays(dates)
      setLoading(false)
    }

    void loadActivityDays()
    return () => {
      active = false
    }
  }, [month, userId])

  useEffect(() => {
    let active = true
    const startDate = localDateKey(weekStart)
    const endDate = localDateKey(weekEnd)

    async function loadPlannedWorkouts() {
      setPlansLoading(true)
      setPlansError(null)
      const { data, error: queryError } = await supabase
        .from('planned_workouts')
        .select('id, user_id, workout_id, workout_title, activity_type, scheduled_date')
        .eq('user_id', userId)
        .gte('scheduled_date', startDate)
        .lte('scheduled_date', endDate)
        .order('scheduled_date')

      if (!active) return
      if (queryError) {
        setPlansError(`Could not load planned workouts: ${queryError.message}`)
        setPlannedWorkouts([])
      } else {
        setPlannedWorkouts((data as PlannedWorkout[]) ?? [])
      }
      setPlansLoading(false)
    }

    void loadPlannedWorkouts()
    return () => {
      active = false
    }
  }, [userId, weekStart, weekEnd])

  async function addPlannedWorkout(date: string, selection: string) {
    if (!selection) return
    const workout = workouts.find((item) => item.id === selection)
    const activityType: PlannedWorkout['activity_type'] = workout
      ? 'workout'
      : selection === 'run'
        ? 'run'
        : 'swim'
    const workoutTitle = workout
      ? workout.title
      : activityType === 'run'
        ? 'Run'
        : 'Swim'

    setSavingDate(date)
    setPlansError(null)
    const { data, error: insertError } = await supabase
      .from('planned_workouts')
      .insert({
        user_id: userId,
        workout_id: workout?.id ?? null,
        workout_title: workoutTitle,
        activity_type: activityType,
        scheduled_date: date,
      })
      .select('id, user_id, workout_id, workout_title, activity_type, scheduled_date')
      .single()

    if (insertError) {
      setPlansError(`Could not add planned workout: ${insertError.message}`)
    } else {
      setPlannedWorkouts((current) => [...current, data as PlannedWorkout])
      setAddingDate(null)
    }
    setSavingDate(null)
  }

  async function removePlannedWorkout(id: string) {
    setRemovingId(id)
    setPlansError(null)
    const { error: deleteError } = await supabase
      .from('planned_workouts')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)

    if (deleteError) {
      setPlansError(`Could not remove planned workout: ${deleteError.message}`)
    } else {
      setPlannedWorkouts((current) => current.filter((item) => item.id !== id))
    }
    setRemovingId(null)
  }

  return (
    <>
      <section className="plan-calendar" aria-label="Activity calendar">
        <div className="plan-calendar-header">
          <button
            type="button"
            className="plan-month-arrow"
            aria-label="Previous month"
            onClick={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))}
          >
            ‹
          </button>
          <h2>{monthLabel}</h2>
          <button
            type="button"
            className="plan-month-arrow"
            aria-label="Next month"
            disabled={isCurrentMonth}
            onClick={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))}
          >
            ›
          </button>
        </div>

        <div className="plan-calendar-grid" aria-label={`${monthLabel} calendar`}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((weekday) => (
            <span key={weekday} className="plan-weekday">
              {weekday}
            </span>
          ))}
          {Array.from({ length: leadingDays }, (_, index) => (
            <span key={`blank-${index}`} aria-hidden="true" />
          ))}
          {days.map((day) => {
            const dateKey = monthDateKey(month.getFullYear(), month.getMonth(), day)
            const hasActivity = activityDays.has(dateKey)
            return (
              <div
                key={dateKey}
                className={`plan-day${hasActivity ? ' has-activity' : ''}`}
                role="img"
                aria-label={`${monthLabel} ${day}${hasActivity ? ', activity' : ', no activity'}`}
              >
                <span>{day}</span>
                {hasActivity && <span className="plan-day-tick" aria-hidden="true">✓</span>}
              </div>
            )
          })}
        </div>

        {loading && <p className="plan-calendar-message">Loading activity...</p>}
        {error && <p className="plan-calendar-error" role="alert">{error}</p>}
      </section>

      <section className="plan-week" aria-label="Weekly workout plan">
        <header className="plan-week-header">
          <div>
            <h2>Weekly plan</h2>
            <p>{isCurrentWeek ? 'This week' : weekLabel}</p>
          </div>
          <div className="plan-week-navigation">
            <button
              type="button"
              className="plan-month-arrow"
              aria-label="Previous week"
              onClick={() => setWeekStart((value) => new Date(value.getFullYear(), value.getMonth(), value.getDate() - 7))}
            >
              ‹
            </button>
            <button
              type="button"
              className="plan-month-arrow"
              aria-label="Next week"
              onClick={() => setWeekStart((value) => new Date(value.getFullYear(), value.getMonth(), value.getDate() + 7))}
            >
              ›
            </button>
          </div>
        </header>

        {plansError && <p className="plan-calendar-error" role="alert">{plansError}</p>}
        {plansLoading ? (
          <p className="plan-calendar-message">Loading weekly plan...</p>
        ) : (
          <div className="plan-week-days">
            {weekDays.map((date) => {
              const dateKey = localDateKey(date)
              const dayPlans = plannedWorkouts.filter(
                (item) => item.scheduled_date === dateKey
              )
              return (
                <div key={dateKey} className="plan-week-day">
                  <div className="plan-week-day-header">
                    <span className="plan-week-day-name">
                      {date.toLocaleDateString(undefined, { weekday: 'short' })}
                    </span>
                    <span className="plan-week-day-date">
                      {date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </span>
                    <button
                      type="button"
                      className="plan-add-button"
                      aria-label={`Add workout on ${date.toLocaleDateString()}`}
                      onClick={() => setAddingDate((current) => current === dateKey ? null : dateKey)}
                    >
                      +
                    </button>
                  </div>
                  {dayPlans.map((item) => (
                    <div key={item.id} className="plan-entry">
                      <span>{item.workout_title}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${item.workout_title}`}
                        disabled={removingId === item.id}
                        onClick={() => void removePlannedWorkout(item.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {addingDate === dateKey && (
                    <select
                      className="plan-workout-select"
                      aria-label={`Choose a workout for ${date.toLocaleDateString()}`}
                      value=""
                      disabled={savingDate === dateKey}
                      onChange={(event) => void addPlannedWorkout(dateKey, event.target.value)}
                      onBlur={(event) => {
                        if (!event.target.value) setAddingDate(null)
                      }}
                    >
                      <option value="">Choose workout or activity</option>
                      {workouts.length > 0 && (
                        <optgroup label="Saved workouts">
                          {workouts.map((workout) => (
                            <option key={workout.id} value={workout.id}>
                              {workout.title}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="run">Run</option>
                      <option value="swim">Swim</option>
                    </select>
                  )}
                  {dayPlans.length === 0 && addingDate !== dateKey && (
                    <span className="plan-no-workout">No workout planned</span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}
