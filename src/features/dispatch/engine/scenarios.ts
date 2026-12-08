// 调度场景：接缝车尾阻塞 / 会车湾成功交会 / 并回头距不足 / 湾内容量
import type {Lane, TrackSpec, TruckSpec} from './types'
import {bayRoute, joinRoutes, ringPath, uniformTimeline} from './track'

export interface Scenario {
  id: string
  title: string
  description: string
  track: TrackSpec
  player: TruckSpec
  ai: TruckSpec
  maxDelay: number
}

/* ---------------- 场景一：车头路径不重叠，宽车车尾在接缝阻塞 ---------------- */

function seamScenario(): Scenario {
  const columns = 8
  const track: TrackSpec = {columns, lanes: [-1, 0, 1], bays: []}
  // 外侧车道入线，路径多取一格以包含越过扭转接缝后的格：
  // (0,1)..(7,1),(0,-1) —— 接缝两侧 (7,1) 与 (0,-1) 属于同一物理车道
  const path = ringPath(1, columns, 1, columns + 1)
  const seamIndex = columns // 车头索引 8：已越过接缝，车道翻转为 -1

  // 玩家车：宽 3 格，车头越过接缝后停车 6 tick；
  // 停车期间车头不动，车尾仍占住 (0,-1)、(7,1)、(6,1)。
  const player: TruckSpec = {
    id: 'P1', name: '玩家邮车', color: '#b5f6da', length: 3, speed: 1,
    path, headTimeline: uniformTimeline(path.length, 1, [{atIndex: seamIndex, ticks: 6}]),
    departure: 0,
  }
  // 班车：同型宽车，按选定班次 d 出发，全程匀速
  const ai: TruckSpec = {
    id: 'M2', name: '班次邮车', color: '#ffb9df', length: 3, speed: 1,
    path, headTimeline: uniformTimeline(path.length, 1),
    departure: 7, // d=7：车头时空路径与玩家全程不重叠，但仍撞上其跨缝车尾
  }
  return {
    id: 'seam-tail',
    title: '接缝车尾阻塞验证',
    description: '8 区环带、车长 3 格。玩家车车头越过扭转接缝后停车，车尾继续占住接缝两侧同一物理车道；班次 d=7 的车头路径与玩家完全不重叠，仍被跨缝车尾挡停。',
    track, player, ai, maxDelay: 10,
  }
}

/* ---------------- 场景二/三：共享会车湾，成功交会 / 并回头距不足 ---------------- */

function bayScenario(tight: boolean): Scenario {
  const columns = 12
  const entry = {column: 3, lane: -1 as Lane}
  const exit = {column: 8, lane: -1 as Lane}
  // 正常：并回头距 3 tick，湾内避让 3 tick 恰好满足；
  // 紧头距：标准提高到 4 tick，同样的避让节奏在近班次下违规
  const headway = tight ? 4 : 3
  const track: TrackSpec = {
    columns, lanes: [-1, 0, 1],
    bays: [{
      id: 'BAY1', name: '风湾会车点',
      switches: [
        {id: 'SW-IN', cell: entry, mergeHeadway: headway},
        {id: 'SW-OUT', cell: exit, mergeHeadway: headway},
      ],
    }],
  }
  const mainline = ringPath(0, columns, 1)
  const mainIndexOf = (column: number) => mainline.findIndex(c => c.column === column)
  const bayCells = [4, 5, 6, 7].map(column => ({column, lane: -1 as Lane}))
  const detour = bayRoute(entry, bayCells, exit)
  const bayPath = joinRoutes([
    mainline.slice(0, mainIndexOf(3) + 1),
    detour,
    mainline.slice(mainIndexOf(8) + 1),
  ])
  const holdIndex = bayPath.findIndex(c => c.column === 6 && c.lane === -1)
  const aiSwitchEvents = [
    {pathIndex: bayPath.findIndex(c => c.column === 3 && c.lane === -1), switchId: 'SW-IN'},
    {pathIndex: bayPath.findIndex(c => c.column === 8 && c.lane === -1), switchId: 'SW-OUT'},
  ]
  const playerSwitchEvents = [
    {pathIndex: mainIndexOf(3), switchId: 'SW-IN'},
    {pathIndex: mainIndexOf(8), switchId: 'SW-OUT'},
  ]
  const ai: TruckSpec = {
    id: 'M2', name: '班次邮车', color: '#ffb9df', length: 2, speed: 1,
    path: bayPath,
    headTimeline: uniformTimeline(bayPath.length, 1, [{atIndex: holdIndex, ticks: 3}]),
    bayId: 'BAY1', switchEvents: aiSwitchEvents,
    departure: tight ? 2 : 3,
  }
  const player: TruckSpec = {
    id: 'P1', name: '玩家邮车', color: '#b5f6da', length: 2, speed: 1,
    path: mainline, headTimeline: uniformTimeline(mainline.length, 1),
    switchEvents: playerSwitchEvents, departure: 0,
  }
  return {
    id: tight ? 'bay-tight' : 'bay-ok',
    title: tight ? '会车湾 · 并回头距不足' : '会车湾 · 成功交会',
    description: tight
      ? '并回头距标准提高到 4 tick。近班次两车在 SW-IN 道岔仅隔 0 tick，触发重新并回冲突，不予送达。'
      : '班车在风湾避让 3 tick，两车经同一道岔时保持 3 tick 并回头距，成功经过并给出真实送达时间。',
    track, player, ai, maxDelay: columns,
  }
}

/* ---------------- 场景四：会车湾同一车位只能停一辆 ---------------- */

function bayDualScenario(): Scenario {
  const columns = 8
  const track: TrackSpec = {
    columns, lanes: [-1, 0, 1],
    bays: [{
      id: 'BAY-D', name: '礁湾会车点',
      switches: [
        {id: 'SW-IN', cell: {column: 2, lane: -1}, mergeHeadway: 1},
        {id: 'SW-OUT', cell: {column: 5, lane: -1}, mergeHeadway: 1},
      ],
    }],
  }
  // 玩家车：3 区道岔入湾、湾内 (3,-1) 停车避让，5 区道岔出湾
  const playerPath: { column: number; lane: Lane; inBay?: boolean }[] = [
    {column: 0, lane: 0}, {column: 1, lane: 0}, {column: 2, lane: -1},
    {column: 3, lane: -1, inBay: true}, {column: 4, lane: -1, inBay: true},
    {column: 5, lane: -1}, {column: 6, lane: 0}, {column: 7, lane: 0},
  ]
  const player: TruckSpec = {
    id: 'P1', name: '玩家邮车', color: '#b5f6da', length: 2, speed: 1,
    path: playerPath,
    headTimeline: uniformTimeline(playerPath.length, 1, [{atIndex: 3, ticks: 4}]),
    bayId: 'BAY-D',
    switchEvents: [
      {pathIndex: 2, switchId: 'SW-IN'}, {pathIndex: 5, switchId: 'SW-OUT'},
    ],
    departure: 0,
  }
  // 班车：反向从 5 区道岔驶入同一会车湾，车头格与玩家永不重合
  const aiPath: { column: number; lane: Lane; inBay?: boolean }[] = [
    {column: 7, lane: 0}, {column: 6, lane: 0}, {column: 5, lane: -1},
    {column: 4, lane: -1, inBay: true}, {column: 3, lane: -1, inBay: true},
    {column: 2, lane: -1}, {column: 1, lane: 0}, {column: 0, lane: 0},
  ]
  const ai: TruckSpec = {
    id: 'M2', name: '班次邮车', color: '#ffb9df', length: 2, speed: 1,
    path: aiPath, headTimeline: uniformTimeline(aiPath.length, 1),
    bayId: 'BAY-D',
    switchEvents: [
      {pathIndex: 2, switchId: 'SW-OUT'}, {pathIndex: 5, switchId: 'SW-IN'},
    ],
    departure: 1,
  }
  return {
    id: 'bay-dual',
    title: '会车湾 · 车位独占',
    description: '两车车头格全程不相交，却在 tick 4 同时身处礁湾湾内（不同格）。会车湾车位只允许停一辆，判湾内容量冲突；把班次拉远错开湾内占用后可成功经过。',
    track, player, ai, maxDelay: 16,
  }
}

export const scenarios: Scenario[] = [seamScenario(), bayScenario(false), bayScenario(true), bayDualScenario()]
