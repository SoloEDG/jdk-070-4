// 双车调度仿真核心：宽车逐格占用、接缝同物理车道、会车湾容量、并回头距
import type {
  BandCell, BaySpec, ConflictInfo, DispatchResult, IntervalBlock,
  SweepSummary, TrackSpec, TruckFrame, TruckSpec,
} from './types'
import {cellId, laneName} from './types'
import {crossesSeam} from './track'

/** 取一辆车在指定车头索引处的整车占用格（车头在前，向后取 length 格，沿自身路径） */
export function occupiedAt(spec: TruckSpec, headIndex: number): BandCell[] {
  const cells: BandCell[] = []
  for (let k = 0; k < spec.length; k++) {
    const idx = headIndex - k
    if (idx < 0) break // 出发首帧车尾尚未进入环带的部分不占格
    cells.push(spec.path[idx])
  }
  return cells
}

/** 构造一辆车的完整逐 tick 帧序列（相对自身出发时刻） */
export function buildFrames(spec: TruckSpec, columns: number): TruckFrame[] {
  const switchByIndex = new Map((spec.switchEvents ?? []).map(e => [e.pathIndex, e.switchId]))
  return spec.headTimeline.map((headIndex, tick) => {
    const occupied = occupiedAt(spec, headIndex)
    const head = spec.path[headIndex]
    const prevIndex = tick === 0 ? headIndex : spec.headTimeline[tick - 1]
    const prev = spec.path[prevIndex]
    const seam = tick > 0 && headIndex !== prevIndex && crossesSeam(prev, head, columns)
    return {tick, head, occupied, headIndex, inBay: false, seam, switchId: switchByIndex.get(headIndex)}
  })
}

/** 判断某格是否位于指定会车湾（以路径构造时标注的 inBay 为准） */
function isInsideBay(bay: BaySpec | undefined, cell: BandCell): boolean {
  return !!bay && !!cell.inBay
}

/**
 * 单班次仿真。player 与 ai 在同一全局时钟下推进；
 * ai.departure 即相对玩家的出发延迟（发车间隔）。
 */
export function simulate(track: TrackSpec, player: TruckSpec, ai: TruckSpec): DispatchResult {
  const delay = ai.departure
  const pf = buildFrames(player, track.columns)
  const af = buildFrames(ai, track.columns)
  const horizon = Math.max(pf.length, af.length + delay)
  const frames: Record<string, TruckFrame[]> = {[player.id]: [], [ai.id]: []}

  const frameAt = (all: TruckFrame[], localTick: number): TruckFrame | undefined =>
    localTick >= 0 && localTick < all.length ? all[localTick] : undefined

  let conflict: ConflictInfo | null = null

  // 每个道岔按车辆分别记录最近一次经过的全局 tick（同车重复经过不得覆盖跨车记录）
  const lastSwitchUse = new Map<string, Map<string, number>>()

  const noteSwitch = (switchId: string, truckId: string, tick: number) => {
    const byTruck = lastSwitchUse.get(switchId) ?? new Map<string, number>()
    byTruck.set(truckId, tick)
    lastSwitchUse.set(switchId, byTruck)
  }

  for (let tick = 0; tick < horizon && !conflict; tick++) {
    const pFrame = frameAt(pf, tick - player.departure)
    const aFrame = frameAt(af, tick - ai.departure)
    if (pFrame) frames[player.id].push({...pFrame, tick})
    if (aFrame) frames[ai.id].push({...aFrame, tick})

    const active = [
      pFrame ? {spec: player, frame: {...pFrame, tick}} : null,
      aFrame ? {spec: ai, frame: {...aFrame, tick}} : null,
    ].filter(Boolean) as { spec: TruckSpec; frame: TruckFrame }[]

    // 1) 同一物理格占用冲突（接缝两侧按同一物理车道比较；宽车车尾持续占格）
    const claims = new Map<string, { truck: string; cell: BandCell }>()
    for (const {spec, frame} of active) {
      for (const cell of frame.occupied) {
        const key = cellId(cell)
        const holder = claims.get(key)
        if (holder && holder.truck !== spec.id) {
          conflict = {
            kind: 'cell', tick, cell,
            place: `第 ${cell.column + 1} 区 · ${laneName(cell.lane)}车道`,
            message: `${tick} tick：${spec.name} 与${holder.truck === player.id ? player.name : ai.name}在 ${key} 格碰撞（含跨接缝宽车车尾占用）`,
          }
          break
        }
        claims.set(key, {truck: spec.id, cell})
      }
      if (conflict) break
    }
    if (conflict) break

    // 2) 会车湾容量：湾内同一时刻只能停一辆
    for (const bay of track.bays) {
      const inside = active.filter(({spec, frame}) => {
        const usesBay = spec.bayId === bay.id
        if (!usesBay) return false
        return frame.occupied.some(c => isInsideBay(bay, c))
      })
      const users = new Set(inside.map(x => x.spec.id))
      if (users.size > 1) {
        conflict = {
          kind: 'bay', tick, bayId: bay.id,
          place: `${bay.name}（会车湾）`,
          message: `${tick} tick：${[...users].join('、')} 同时进入 ${bay.name}，会车湾车位只允许停一辆`,
        }
        break
      }
    }
    if (conflict) break

    // 3) 重新并回头距：同一道岔上两车任意相邻两次使用间隔必须不小于 mergeHeadway
    for (const {spec, frame} of active) {
      if (!frame.switchId) continue
      const sw = track.bays.flatMap(b => b.switches).find(s => s.id === frame.switchId)
      if (!sw) continue
      const byTruck = lastSwitchUse.get(sw.id)
      if (byTruck) {
        for (const [otherTruck, otherTick] of byTruck) {
          if (otherTruck === spec.id) continue
          if (tick - otherTick < sw.mergeHeadway) {
            conflict = {
              kind: 'headway', tick, switchId: sw.id, cell: sw.cell,
              place: `道岔 ${sw.id}（第 ${sw.cell.column + 1} 区）`,
              message: `${tick} tick：${spec.name} 经道岔 ${sw.id} 并入，距${otherTruck === player.id ? player.name : ai.name}仅 ${tick - otherTick} tick，须留出 ${sw.mergeHeadway} tick 并回头距`,
            }
            break
          }
        }
        if (conflict) break
      }
      noteSwitch(sw.id, spec.id, tick)
    }
  }

  const ok = !conflict
  const result: DispatchResult = {delay, ok, conflict, frames}
  if (ok) {
    result.delivery = [player, ai].map(spec => {
      const localLength = spec.headTimeline.length - 1
      return {truckId: spec.id, globalTick: spec.departure + localLength, relativeTick: localLength}
    })
  }
  return result
}

/** 扫描出发延迟 0..maxDelay 的全部班次，聚合为连续可行/冲突区间 */
export function sweep(track: TrackSpec, player: TruckSpec, aiTemplate: TruckSpec, maxDelay: number): SweepSummary {
  const results: DispatchResult[] = []
  for (let delay = 0; delay <= maxDelay; delay++) {
    results.push(simulate(track, player, {...aiTemplate, departure: delay}))
  }
  const blocks: IntervalBlock[] = []
  for (const r of results) {
    const last = blocks.at(-1)
    if (last && last.kind === (r.ok ? 'ok' : 'conflict')) {
      last.to = r.delay
    } else {
      blocks.push({
        kind: r.ok ? 'ok' : 'conflict', from: r.delay, to: r.delay,
        conflict: r.conflict ?? undefined, delivery: r.delivery,
      })
    }
  }
  return {
    maxDelay, results, blocks,
    executableIntervals: blocks.filter(b => b.kind === 'ok').map(b => ({from: b.from, to: b.to})),
  }
}
