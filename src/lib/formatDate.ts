const shortMonths = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export function formatDate(value: string) {
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  let day: number
  let month: number
  let year: number

  if (dateOnlyMatch) {
    year = Number(dateOnlyMatch[1])
    month = Number(dateOnlyMatch[2])
    day = Number(dateOnlyMatch[3])
    const utcDate = new Date(Date.UTC(year, month - 1, day))
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() + 1 !== month ||
      utcDate.getUTCDate() !== day
    ) {
      return value
    }
  } else {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    day = date.getDate()
    month = date.getMonth() + 1
    year = date.getFullYear()
  }

  const shortYear = String(year).slice(-2).padStart(2, '0')
  return `${String(day).padStart(2, '0')}-${shortMonths[month - 1]}-${shortYear}`
}
