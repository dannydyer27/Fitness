import type { StravaActivity } from '../types/database'

export function formatPace(
  activity: Pick<StravaActivity, 'average_pace' | 'type'>
) {
  if (!activity.average_pace) return null
  const mins = Math.floor(activity.average_pace / 60)
  const secs = Math.round(activity.average_pace % 60)
  const unit = activity.type === 'Run' ? '/km' : '/100m'
  return `${mins}:${String(secs).padStart(2, '0')}${unit}`
}
