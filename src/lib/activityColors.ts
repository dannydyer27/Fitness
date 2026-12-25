import type { WorkoutCategory } from '../types/database'

export function getActivityTone(category: WorkoutCategory | 'Strava' | 'Swim') {
  switch (category) {
    case 'Strava':
      return {
        panel: 'border-orange-200 bg-orange-50',
        badge: 'bg-orange-100 text-orange-900',
        filterSelected: 'border-orange-300 bg-orange-100 text-orange-900',
        filterIdle: 'border-orange-200 bg-orange-50 text-orange-900 hover:bg-orange-100',
        hover: 'hover:border-orange-300',
        divider: 'divide-orange-200',
      }
    case 'Swim':
      return {
        panel: 'border-blue-200 bg-blue-50',
        badge: 'bg-blue-100 text-blue-900',
        filterSelected: 'border-blue-300 bg-blue-100 text-blue-900',
        filterIdle: 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100',
        hover: 'hover:border-blue-300',
        divider: 'divide-blue-200',
      }
    case 'Strength':
      return {
        panel: 'border-red-200 bg-red-50',
        badge: 'bg-red-100 text-red-900',
        filterSelected: 'border-red-300 bg-red-100 text-red-900',
        filterIdle: 'border-red-200 bg-red-50 text-red-900 hover:bg-red-100',
        hover: 'hover:border-red-300',
        divider: 'divide-red-200',
      }
    case 'Yoga':
      return {
        panel: 'border-green-200 bg-green-50',
        badge: 'bg-green-100 text-green-900',
        filterSelected: 'border-green-300 bg-green-100 text-green-900',
        filterIdle: 'border-green-200 bg-green-50 text-green-900 hover:bg-green-100',
        hover: 'hover:border-green-300',
        divider: 'divide-green-200',
      }
    case 'Core':
      return {
        panel: 'border-purple-200 bg-purple-50',
        badge: 'bg-purple-100 text-purple-900',
        filterSelected: 'border-purple-300 bg-purple-100 text-purple-900',
        filterIdle: 'border-purple-200 bg-purple-50 text-purple-900 hover:bg-purple-100',
        hover: 'hover:border-purple-300',
        divider: 'divide-purple-200',
      }
  }
}
