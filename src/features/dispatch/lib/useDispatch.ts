import {useEffect, useMemo, useState} from 'react'
import {scenarios, simulate, sweep} from '../engine'
import type {Scenario} from '../engine'

export function useDispatch() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id)
  const scenario: Scenario = scenarios.find(s => s.id === scenarioId) ?? scenarios[0]
  const [delay, setDelay] = useState(scenario.ai.departure)
  const [tick, setTick] = useState(0)
  const [playing, setPlaying] = useState(false)

  // 切换场景时回到该场景默认班次并复位回放
  useEffect(() => {
    setDelay(scenario.ai.departure)
    setTick(0)
    setPlaying(false)
  }, [scenarioId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setTick(0)
    setPlaying(false)
  }, [delay])

  const result = useMemo(
    () => simulate(scenario.track, scenario.player, {...scenario.ai, departure: delay}),
    [scenario, delay],
  )
  const summary = useMemo(
    () => sweep(scenario.track, scenario.player, scenario.ai, scenario.maxDelay),
    [scenario],
  )
  const maxTick = Math.max(...Object.values(result.frames).map(frames => frames.at(-1)?.tick ?? 0))

  useEffect(() => {
    if (!playing) return
    if (tick >= maxTick) { setPlaying(false); return }
    const timer = window.setTimeout(() => setTick(t => Math.min(t + 1, maxTick)), 480)
    return () => clearTimeout(timer)
  }, [playing, tick, maxTick])

  return {
    scenarios, scenario, setScenarioId,
    delay, setDelay, tick, setTick, playing, setPlaying, maxTick,
    result, summary,
  }
}
