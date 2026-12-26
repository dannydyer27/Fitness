export function localDateKey(value: Date | string) {
  const date =
    typeof value === 'string'
      ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
      : value
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('Cannot create a local date key from an invalid date')
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
