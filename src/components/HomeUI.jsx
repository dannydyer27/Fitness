import './HomeUI.css'
import { useState } from 'react'

// Each symbol is a head (cx, cy, r) plus one stroked path on a 64 x 64 grid.
const SYMBOLS = {
  run: {
    head: [41, 9, 6],
    path: 'M36 21L29 37L42 41L39 55M29 37L23 49L9 50M36 21L46 29L54 24M36 21L24 21L18 31',
  },
  swim: {
    head: [49, 30, 6],
    path: 'M10 39L35 30L26 17L42 11M5 51Q11.75 44 18.5 51T32 51T45.5 51T59 51',
  },
  strength: {
    head: [32, 22, 5.5],
    path: 'M5 12H59M12 5V19M52 5V19M22 12L20 27L32 34L44 27L42 12M32 34V43M23 59L25 50L32 43L39 50L41 59',
  },
  yoga: {
    head: [32, 11, 6],
    path: 'M6 24H58M32 24V40L47 41V57H53M32 40L9 57',
  },
  core: {
    head: [14, 14, 6],
    path: 'M18 26L28 47L55 24M18 26L38 27M12 58H46',
  },
  cycle: {
    head: [44, 9, 6],
    path: 'M4 47a10 10 0 1 0 20 0a10 10 0 1 0-20 0M40 47a10 10 0 1 0 20 0a10 10 0 1 0-20 0M37 18L23 27L34 35L31 48M37 18L42 28H51',
  },
  other: { path: 'M5 34H18L26 14L38 52L46 34H59' },
}

// Accepts your own categories and Strava types such as "TrailRun" or "WeightTraining".
function sportKey(category) {
  const c = String(category ?? '').toLowerCase()
  if (/run/.test(c)) return 'run'
  if (/swim/.test(c)) return 'swim'
  if (/strength|weight/.test(c)) return 'strength'
  if (/yoga|mobility|stretch/.test(c)) return 'yoga'
  if (/core/.test(c)) return 'core'
  if (/ride|cycl|bike/.test(c)) return 'cycle'
  return 'other'
}

// "Today", "Yesterday", "Thu 24 Dec". Text it can't read as a date is shown unchanged.
function dayLabel(value) {
  if (!value) return ''
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const date = dateOnly
    ? new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3])
    : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)

  const now = new Date()
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const daysAgo = Math.round((midnight(now) - midnight(date)) / 86400000)
  if (daysAgo === 0) return 'Today'
  if (daysAgo === 1) return 'Yesterday'

  const options = { weekday: 'short', day: 'numeric', month: 'short' }
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric'
  return date.toLocaleDateString('en-AU', options).replace(/,/g, '')
}

export function SportIcon({ category, size = 30 }) {
  const { head, path } = SYMBOLS[sportKey(category)]
  return (
    <svg className="fx-icon" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      {head && <circle cx={head[0]} cy={head[1]} r={head[2]} />}
      <path d={path} />
    </svg>
  )
}

export function TabIcon({ name }) {
  const paths = {
    home: 'M4 11L12 4L20 11V20H14.5V14.5H9.5V20H4Z',
    history: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7V12L15.5 14',
    plan: 'M7 3V6M17 3V6M4 9H20M5 5H19A1 1 0 0 1 20 6V19A1 1 0 0 1 19 20H5A1 1 0 0 1 4 19V6A1 1 0 0 1 5 5Z',
    builder: 'M4 7H20M4 12H13M4 17H11M18 13V21M14 17H22',
    currentWorkout: 'M8 5V19L19 12Z',
  }
  return (
    <svg className={`fx-tab-icon fx-tab-icon-${name}`} viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

function formatExerciseTarget(item) {
  const targets = []
  if (item.target_sets) {
    targets.push(
      item.target_reps
        ? `${item.target_sets} x ${item.target_reps} reps`
        : `${item.target_sets} sets`
    )
  } else if (item.target_reps) {
    targets.push(`${item.target_reps} reps`)
  }
  if (item.duration_seconds) {
    targets.push(`${item.duration_seconds}s`)
  }
  if (item.both_sides) targets.push('both sides')
  return targets.join(' · ')
}

function workoutDuration(items = []) {
  if (items.length === 0) return null

  const totalSeconds = items.reduce((total, item) => {
    if (item.duration_seconds) {
      return total + item.duration_seconds * (item.both_sides ? 2 : 1)
    }

    const sets = Math.max(1, item.target_sets ?? 1)
    const reps = (item.target_reps?.match(/\d+/g) ?? ['8'])
      .map(Number)
      .reduce((sum, value, _, values) => sum + value / values.length, 0)
    return total + sets * reps * 3 + Math.max(0, sets - 1) * 60
  }, 0)

  return `~${Math.max(1, Math.ceil(totalSeconds / 60))} min`
}

function ExerciseList({ items = [], namesOnly = false }) {
  if (items.length === 0) {
    return <p className="fx-exercise-empty">No exercises added yet.</p>
  }

  if (namesOnly) {
    return (
      <p className="fx-exercise-names">
        {items.map((item) => item.exercise?.name ?? 'Exercise').join(' · ')}
      </p>
    )
  }

  return (
    <ul className="fx-exercises">
      {items.map((item, index) => {
        const target = formatExerciseTarget(item)
        return (
          <li key={item.id ?? `${item.exercise?.name}-${index}`} className="fx-exercise">
            <span className="fx-exercise-name">
              {item.exercise?.name ?? 'Exercise'}
            </span>
            {target && <span className="fx-exercise-target">{target}</span>}
          </li>
        )
      })}
    </ul>
  )
}

export function HomeContent({ workouts = [], recent = [], onStart }) {
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedWorkoutId, setSelectedWorkoutId] = useState(null)
  const categories = [...new Set(workouts.map((workout) => workout.category))]
  const selectedWorkout = workouts.find((workout) => workout.id === selectedWorkoutId)

  return (
    <div className="fx-home">
      {selectedWorkout ? (
        <section className="fx-drilldown">
          <button
            type="button"
            className="fx-back"
            onClick={() => setSelectedWorkoutId(null)}
          >
            ‹ {selectedCategory}
          </button>
          <h2 className="fx-heading">{selectedWorkout.title}</h2>
          <button
            type="button"
            className="fx-start"
            onClick={() => onStart?.(selectedWorkout.id)}
          >
            Start workout
          </button>
          <h3 className="fx-section-title">Exercises</h3>
          <div className="fx-exercise-box">
            <ExerciseList items={selectedWorkout.items} />
          </div>
        </section>
      ) : selectedCategory ? (
        <section className="fx-drilldown">
          <button
            type="button"
            className="fx-back"
            onClick={() => setSelectedCategory(null)}
          >
            ‹ All categories
          </button>
          <h2 className="fx-heading">{selectedCategory} workouts</h2>
          <div className="fx-workout-list">
            {workouts
              .filter((workout) => workout.category === selectedCategory)
              .map((workout) => (
                <article
                  key={workout.id}
                  className="fx-workout-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedWorkoutId(workout.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedWorkoutId(workout.id)
                    }
                  }}
                >
                  <div className="fx-workout-card-header">
                    <span className="fx-workout-title">{workout.title}</span>
                    <span className="fx-workout-duration">
                      {workoutDuration(workout.items) ?? '—'}
                    </span>
                  </div>
                  <div className="fx-exercise-box">
                    <ExerciseList items={workout.items} namesOnly />
                  </div>
                </article>
              ))}
          </div>
        </section>
      ) : (
        <>
          <h2 className="fx-heading">Choose a category</h2>
          <div className="fx-tiles">
            {categories.map((category) => {
              const count = workouts.filter((workout) => workout.category === category).length
              return (
                <button
                  key={category}
                  type="button"
                  className={`fx-tile fx-${sportKey(category)}`}
                  onClick={() => setSelectedCategory(category)}
                >
                  <span className="fx-tile-title">{category}</span>
                  <span className="fx-tile-note">
                    {count} {count === 1 ? 'workout' : 'workouts'}
                  </span>
                  <SportIcon category={category} size={78} />
                </button>
              )
            })}
          </div>

          <h2 className="fx-heading fx-heading-recent">Last 3 workouts</h2>
          {recent.length === 0 && <p className="fx-empty">Finish a workout and it will show here.</p>}
          <ul className="fx-recent">
            {recent.slice(0, 3).map((r) => (
              <li key={r.id} className="fx-row">
                <span className={`fx-chip fx-${sportKey(r.category)}`}>
                  <SportIcon category={r.category} />
                </span>
                <span className="fx-row-text">
                  <span className="fx-row-title">{r.title}</span>
                  {r.detail && <span className="fx-row-detail">{r.detail}</span>}
                </span>
                <span className="fx-row-date">{dayLabel(r.date)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
