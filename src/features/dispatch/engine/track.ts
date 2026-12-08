// 环带与路线构造：接缝（扭转）处车道与朝向翻转；会车湾经道岔接入主线
import type {BandCell, TrackSpec} from './types'
import type {Facing, Lane} from '../../../shared/document'

export const ringColumns = 12
export const ringLanes: Lane[] = [-1, 0, 1]

/**
 * 沿指定车道顺行的车头路径，默认走满一周（columns 格）。
 * steps > columns 时会包含越过扭转接缝后的格：接缝处车道翻转、朝向翻转，
 * 即同一物理车道在接缝两侧的标号互为相反数（physicalLaneAcrossSeam）。
 */
export function ringPath(lane: Lane, columns: number = ringColumns, facing: Facing = 1, steps?: number): BandCell[] {
  const total = steps ?? columns
  const cells: BandCell[] = []
  let column = 0
  let curLane = lane
  let curFacing = facing
  for (let step = 0; step < total; step++) {
    cells.push({column, lane: curLane})
    const next = column + curFacing
    if (next < 0 || next === columns) {
      // 跨越扭转接缝：物理车道与朝向同时翻转
      curLane = (-curLane) as Lane
      curFacing = (-curFacing) as Facing
    }
    column = (next + columns) % columns
  }
  return cells
}

/** 接缝两侧同一物理车道的标号换算 */
export function physicalLaneAcrossSeam(lane: Lane): Lane {
  return (-lane) as Lane
}

/** 任意格路径上是否包含接缝跨越（路径构造时由调用方在 steps 中标注，这里用环带规则推断） */
export function crossesSeam(a: BandCell, b: BandCell, columns: number): boolean {
  return Math.abs(a.column - b.column) === columns - 1
}

/**
 * 拼接一段会车湾支线：从主线道岔格驶入，湾内依次停靠，再由另一道岔回到主线。
 * 湾内格自动标注 inBay=true（道岔格不标注，由 switchEvents 管理并回头距）。
 */
export function bayRoute(
  entry: BandCell,
  bayCells: BandCell[],
  exit: BandCell,
): BandCell[] {
  return [entry, ...bayCells.map(c => ({...c, inBay: true})), exit]
}

/**
 * 把若干“路段”（各自为闭合或开放的格序列）按给定锚点拼成完整车头路径。
 * anchor 表示前一路段末尾与后一路段开头是同一个物理格，需要去重。
 */
export function joinRoutes(segments: BandCell[][]): BandCell[] {
  const out: BandCell[] = []
  for (const seg of segments) {
    for (const cell of seg) {
      if (out.length && out[out.length - 1].column === cell.column && out[out.length - 1].lane === cell.lane) continue
      out.push(cell)
    }
  }
  return out
}

/** 匀速走行时间线：在 path 上每 tick 前进 speed 格；停车（holdTicks）期间车头索引不变，末索引停车同样生效 */
export function uniformTimeline(pathLength: number, speed: number, holds: { atIndex: number; ticks: number }[] = []): number[] {
  const holdAt = new Map(holds.map(h => [h.atIndex, h.ticks]))
  const timeline: number[] = []
  let index = 0
  timeline.push(index)
  while (index < pathLength - 1) {
    const wait = holdAt.get(index) ?? 0
    for (let k = 0; k < wait; k++) timeline.push(index)
    index = Math.min(pathLength - 1, index + speed)
    timeline.push(index)
  }
  // 末索引处的停车（到达后仍占格等待）
  const tailWait = holdAt.get(pathLength - 1) ?? 0
  for (let k = 0; k < tailWait; k++) timeline.push(pathLength - 1)
  return timeline
}

/** 默认环带轨道描述（无湾） */
export function plainTrack(columns: number = ringColumns): TrackSpec {
  return {columns, lanes: [...ringLanes], bays: []}
}
