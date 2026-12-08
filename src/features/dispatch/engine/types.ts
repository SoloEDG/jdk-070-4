// 双邮车共享会车湾调度引擎 —— 领域类型
import type {Facing, Lane} from '../../../shared/document'
export type {Facing, Lane}

/** 环带上的一个物理格（列号 + 物理车道号；车道号取 -1/0/1） */
export interface BandCell {
  column: number
  lane: Lane
  /** 是否位于会车湾湾内（含湾内道岔格由场景显式标注；默认 false 为主线） */
  inBay?: boolean
}

/** 道岔：会车湾与主线的接入点，占用该格即视为经过道岔 */
export interface SwitchSpec {
  id: string
  /** 道岔所在物理格 */
  cell: BandCell
  /** 并入主线所需的最小重新并回头距（tick） */
  mergeHeadway: number
}

/** 会车湾：唯一允许双车交会的支线，同一时刻只能停一辆 */
export interface BaySpec {
  id: string
  name: string
  switches: SwitchSpec[]
}

/** 一辆宽邮车的静态参数 */
export interface TruckSpec {
  id: string
  name: string
  color: string
  /** 车身占用的格数（车头 + 车尾，宽车 > 1） */
  length: number
  /** 每 tick 车头前进的格数（0 表示该 tick 停车，由 hold 决定） */
  speed: number
  /** 车头依次经过的物理格序列（含接缝翻面后的车道） */
  path: BandCell[]
  /** 车头在 path 上逐 tick 的位置索引；长度即总走行 tick 数 */
  headTimeline: number[]
  /** 会车湾 id：途经湾内格才计入湾容量，undefined 表示全程走主线 */
  bayId?: string
  /** 车头路径索引 -> 经过的道岔 id（主线车与支线车在同一物理道岔处各自上报） */
  switchEvents?: { pathIndex: number; switchId: string }[]
  /** 计划出发班次（相对全局时刻的 tick，玩家车一般为 0） */
  departure: number
}

/** 逐 tick 的车辆快照，用于回放与首冲突定位 */
export interface TruckFrame {
  tick: number
  /** 车头格 */
  head: BandCell
  /** 整车当前占住的全部物理格（车头在前，车尾在后） */
  occupied: BandCell[]
  /** 车头在 path 上的索引；停车时保持不变，车尾仍占格 */
  headIndex: number
  inBay: boolean
  /** 本 tick 经过的道岔 id（若有） */
  switchId?: string
  /** 本 tick 是否跨越接缝 */
  seam: boolean
}

export type ConflictKind = 'cell' | 'bay' | 'headway'

export interface ConflictInfo {
  kind: ConflictKind
  /** 首次冲突的全局 tick */
  tick: number
  /** 冲突位置（物理格或道岔/会车湾描述） */
  place: string
  cell?: BandCell
  bayId?: string
  switchId?: string
  message: string
}

/** 单个出发班次（延迟 d 个 tick）的仿真结论 */
export interface DispatchResult {
  delay: number
  ok: boolean
  conflict: ConflictInfo | null
  frames: Record<string, TruckFrame[]>
  /** 仅成功经过时给出的真实送达 tick（全局 / 相对出发） */
  delivery?: { truckId: string; globalTick: number; relativeTick: number }[]
}

/** 发车间隔扫描结论中的一段 */
export interface IntervalBlock {
  kind: 'ok' | 'conflict'
  from: number
  to: number
  /** 冲突段的代表性首次冲突（取段内最小延迟班次的冲突） */
  conflict?: ConflictInfo
  /** 可行段的真实送达时间（取段内最小延迟班次） */
  delivery?: { truckId: string; globalTick: number; relativeTick: number }[]
}

export interface SweepSummary {
  maxDelay: number
  results: DispatchResult[]
  blocks: IntervalBlock[]
  executableIntervals: { from: number; to: number }[]
}

export interface TrackSpec {
  columns: number
  lanes: Lane[]
  bays: BaySpec[]
}

export const laneName = (lane: Lane): string => (['内侧', '中央', '外侧'])[lane + 1]
export const cellId = (c: BandCell): string => `${c.column}:${c.lane}`
export const sameCell = (a: BandCell, b: BandCell): boolean => a.column === b.column && a.lane === b.lane
export const facingName = (f: Facing): string => (f === 1 ? '顺行' : '逆行')
