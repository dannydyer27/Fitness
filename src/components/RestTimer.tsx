import { useEffect, useState } from 'react'

interface RestTimerProps {
  secondsLeft: number
  isRunning: boolean
  mode: 'countdown' | 'stopwatch'
  onTick: () => void
  onToggle: () => void
  onReset: (seconds?: number) => void
}

function formatClock(totalSeconds: number) {
  const safe = Math.max(0, totalSeconds)
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function RestTimer({
  secondsLeft,
  isRunning,
  mode,
  onTick,
  onToggle,
  onReset,
}: RestTimerProps) {
  useEffect(() => {
    if (!isRunning) return
    const id = window.setInterval(onTick, 1000)
    return () => window.clearInterval(id)
  }, [isRunning, onTick])

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-xs uppercase tracking-wider text-slate-400">
          {mode === 'countdown' ? 'Rest Timer' : 'Hold Stopwatch'}
        </p>
        <p className="text-3xl font-mono font-bold text-white">{formatClock(secondsLeft)}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onToggle}
          className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500"
        >
          {isRunning ? 'Pause' : 'Start'}
        </button>
        <button
          type="button"
          onClick={() => onReset(mode === 'countdown' ? 60 : 0)}
          className="rounded bg-slate-800 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700"
        >
          Reset
        </button>
        {mode === 'countdown' &&
          [60, 90, 120].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onReset(preset)}
              className="rounded bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
            >
              {preset}s
            </button>
          ))}
      </div>
    </div>
  )
}

export function useWorkoutTimer() {
  const [mode, setMode] = useState<'countdown' | 'stopwatch'>('countdown')
  const [seconds, setSeconds] = useState(90)
  const [isRunning, setIsRunning] = useState(false)

  function startCountdown(durationSec = 90) {
    setMode('countdown')
    setSeconds(durationSec)
    setIsRunning(true)
  }

  function startStopwatch() {
    setMode('stopwatch')
    setSeconds(0)
    setIsRunning(true)
  }

  function tick() {
    setSeconds((prev) => {
      if (mode === 'stopwatch') return prev + 1
      if (prev <= 1) {
        setIsRunning(false)
        return 0
      }
      return prev - 1
    })
  }

  function reset(nextSeconds = 90) {
    setIsRunning(false)
    setSeconds(nextSeconds)
  }

  return {
    mode,
    seconds,
    isRunning,
    setMode,
    startCountdown,
    startStopwatch,
    tick,
    toggle: () => setIsRunning((r) => !r),
    reset,
  }
}