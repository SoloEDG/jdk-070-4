// 双车调度引擎测试：node --test，先经 esbuild 打包为 ESM 再执行
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  buildFrames, occupiedAt, physicalLaneAcrossSeam, ringPath, simulate, sweep, scenarios,
} from '../src/features/dispatch/engine/index'
import type {TruckSpec} from '../src/features/dispatch/engine/index'

const byId = Object.fromEntries(scenarios.map(s => [s.id, s]))
const runWithDelay = (id: string, delay: number) => {
  const s = byId[id]
  return simulate(s.track, s.player, {...s.ai, departure: delay})
}

test('环带路径：接缝处物理车道翻转', () => {
  const path = ringPath(1, 8, 1, 9)
  assert.deepEqual({column: path.at(-1)!.column, lane: path.at(-1)!.lane}, {column: 0, lane: -1})
  assert.equal(physicalLaneAcrossSeam(1), -1)
  const frames = buildFrames({...byId['seam-tail'].player}, 8)
  assert.ok(frames.some(f => f.seam), '应检测到接缝跨越帧')
})

test('宽车停车时车尾继续占格（车头离开后格子仍被占用）', () => {
  const spec: TruckSpec = byId['seam-tail'].player
  const frames = buildFrames(spec, 8)
  // 车头越过接缝停在索引 8（tick 8 到达，tick 9..14 停车），车长 3：占 (0,-1) (7,1) (6,1)
  const parked = frames.find(f => f.headIndex === 8 && f.tick === 10)!
  assert.deepEqual(parked.occupied.map(c => `${c.column}:${c.lane}`), ['0:-1', '7:1', '6:1'])
  assert.deepEqual(occupiedAt(spec, 8).map(c => `${c.column}:${c.lane}`), ['0:-1', '7:1', '6:1'])
})

test('场景一：车头路径完全不重叠的班次仍被接缝车尾阻塞', () => {
  const s = byId['seam-tail']
  const res = runWithDelay('seam-tail', 7)
  assert.equal(res.ok, false)
  assert.equal(res.conflict!.kind, 'cell')
  assert.equal(res.conflict!.tick, 13)
  assert.equal(res.conflict!.cell!.column, 6)
  assert.equal(res.conflict!.cell!.lane, 1)
  // 两车车头在任意同时在线的 tick 上都不重合（车头时空路径完全不重叠）
  const pf = res.frames['P1'], af = res.frames['M2']
  for (const a of af) {
    const p = pf.find(f => f.tick === a.tick)!
    assert.notEqual(`${p.head.column}:${p.head.lane}`, `${a.head.column}:${a.head.lane}`)
  }
  // 冲突时玩家车头早已越过接缝，肇事的是其跨缝车尾
  const p13 = pf.find(f => f.tick === 13)!
  assert.equal(p13.head.column, 0)
  assert.equal(p13.head.lane, -1)
  assert.ok(p13.occupied.some(c => c.column === 6 && c.lane === 1))

  const summary = sweep(s.track, s.player, s.ai, s.maxDelay)
  const d7 = summary.results.find(r => r.delay === 7)!
  assert.equal(d7.ok, false)
  assert.equal(d7.conflict!.kind, 'cell')
  const d9 = summary.results.find(r => r.delay === 9)!
  assert.equal(d9.ok, true)
  assert.ok(d9.delivery?.length === 2, '成功经过才给出真实送达时间')
  assert.deepEqual(summary.executableIntervals, [{from: 9, to: 10}])
})

test('场景二：留足并回头距的会车湾班次成功经过并给出真实送达时间', () => {
  const s = byId['bay-ok']
  const res = simulate(s.track, s.player, s.ai)
  assert.equal(res.ok, true)
  assert.ok(res.delivery)
  const p = res.delivery!.find(d => d.truckId === 'P1')!
  const a = res.delivery!.find(d => d.truckId === 'M2')!
  assert.equal(p.globalTick, 11)
  assert.equal(a.globalTick, 18) // 出发班次 3 + 走行 15 tick（含湾内避让 3 tick）
  assert.equal(a.relativeTick, 15)

  const summary = sweep(s.track, s.player, s.ai, s.maxDelay)
  assert.equal(summary.results.find(r => r.delay === 0)!.conflict!.kind, 'cell')
  assert.equal(summary.results.find(r => r.delay === 1)!.conflict!.kind, 'cell')
  // d=2：两车 SW-IN 相隔恰好 3 tick，满足并回头距，且无格子冲突
  assert.equal(summary.results.find(r => r.delay === 2)!.ok, true)
  assert.deepEqual(summary.executableIntervals.at(0), {from: 2, to: 12})
})

test('场景三：并回头距不足触发重新并回冲突', () => {
  const s = byId['bay-tight']
  const res = simulate(s.track, s.player, s.ai)
  assert.equal(res.ok, false)
  assert.equal(res.conflict!.kind, 'headway')
  assert.equal(res.conflict!.switchId, 'SW-IN')
  assert.equal(res.conflict!.tick, 6)
  assert.equal(res.delivery, undefined, '冲突班次不得给出送达时间')
})

test('场景四：车头格不相交但同时在湾内，触发会车湾容量冲突', () => {
  const s = byId['bay-dual']
  const res = simulate(s.track, s.player, s.ai)
  assert.equal(res.ok, false)
  assert.equal(res.conflict!.kind, 'bay')
  assert.equal(res.conflict!.bayId, 'BAY-D')
  assert.equal(res.conflict!.tick, 4)
  // 同场景下班次拉远、错开湾内占用后可成功，才给出真实送达
  const later = runWithDelay('bay-dual', 12)
  assert.equal(later.ok, true)
  assert.equal(later.delivery!.length, 2)
})
