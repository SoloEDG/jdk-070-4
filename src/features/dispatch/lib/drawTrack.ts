// 调度回放画布：环形车道网格 + 接缝 + 会车湾支线 + 宽车逐格占用
import type {BandCell, DispatchResult, TrackSpec, TruckFrame, TruckSpec} from '../engine'
import {cellId, laneName} from '../engine'

const CX = 440
const CY = 246
const LANE_RADIUS: Record<number, number> = {1: 202, 0: 156, [-1]: 110}
const BAY_RADIUS = 62

function angleOf(column: number, columns: number): number {
  return (column / columns) * Math.PI * 2 - Math.PI / 2
}
function radiusOf(cell: BandCell): number {
  return cell.inBay ? BAY_RADIUS : LANE_RADIUS[cell.lane]
}
function pos(cell: BandCell, columns: number): { x: number; y: number } {
  const a = angleOf(cell.column, columns)
  const r = radiusOf(cell)
  return {x: CX + r * Math.cos(a), y: CY + r * Math.sin(a)}
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.beginPath()
  ctx.moveTo(x, y - size); ctx.lineTo(x + size, y); ctx.lineTo(x, y + size); ctx.lineTo(x - size, y)
  ctx.closePath(); ctx.fillStyle = color; ctx.fill()
  ctx.strokeStyle = '#14233b'; ctx.lineWidth = 1; ctx.stroke()
}

function cellKeySet(cells: BandCell[]): Set<string> {
  return new Set(cells.map(cellId))
}

export function drawDispatch(
  ctx: CanvasRenderingContext2D,
  track: TrackSpec,
  trucks: TruckSpec[],
  result: DispatchResult,
  tick: number,
) {
  const {columns} = track
  ctx.clearRect(0, 0, 880, 492)

  // 车道导引环
  for (const r of Object.values(LANE_RADIUS)) {
    ctx.beginPath(); ctx.arc(CX, CY, r, 0, Math.PI * 2)
    ctx.strokeStyle = '#2c3d61'; ctx.lineWidth = 1; ctx.stroke()
  }

  // 扭转接缝（最后一区与第一区之间）紫色虚线
  const seamA = angleOf(0, columns) - Math.PI / columns
  ctx.save()
  ctx.setLineDash([7, 6])
  ctx.strokeStyle = '#d894fa'; ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(CX + 86 * Math.cos(seamA), CY + 86 * Math.sin(seamA))
  ctx.lineTo(CX + 226 * Math.cos(seamA), CY + 226 * Math.sin(seamA))
  ctx.stroke(); ctx.restore()
  ctx.fillStyle = '#d894fa'; ctx.font = '12px monospace'; ctx.textAlign = 'center'
  ctx.save()
  ctx.translate(CX + 240 * Math.cos(seamA), CY + 240 * Math.sin(seamA))
  ctx.rotate(seamA + Math.PI / 2)
  ctx.fillText('扭转接缝', 0, 4)
  ctx.restore()

  // 区编号
  ctx.fillStyle = '#7f93bb'; ctx.font = '10px monospace'
  for (let c = 0; c < columns; c++) {
    const a = angleOf(c, columns)
    ctx.fillText(String(c + 1).padStart(2, '0'), CX + 228 * Math.cos(a), CY + 228 * Math.sin(a) + 3)
  }

  // 全部路径格底图（先铺底，湾线与道岔再叠加其上）
  const allCells = cellKeySet(trucks.flatMap(t => t.path))
  for (const key of allCells) {
    const [column, lane] = key.split(':').map(Number)
    const cell: BandCell = {column, lane: lane as -1 | 0 | 1, inBay: trucks.some(t => t.path.some(c => cellId(c) === key && c.inBay))}
    const p = pos(cell, columns)
    ctx.beginPath(); ctx.rect(p.x - 13, p.y - 13, 26, 26)
    ctx.fillStyle = cell.inBay ? '#352a4d' : '#24395c'
    ctx.fill(); ctx.strokeStyle = '#3a4f78'; ctx.lineWidth = 0.8; ctx.stroke()
    ctx.fillStyle = '#5f739c'; ctx.font = '9px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(laneName(cell.lane), p.x, p.y)
  }

  // 会车湾支线
  for (const bay of track.bays) {
    const bayCells = trucks.flatMap(t => t.bayId === bay.id ? t.path.filter(c => c.inBay) : [])
    if (bayCells.length) {
      ctx.beginPath()
      const ordered = [...new Map(bayCells.map(c => [c.column, c])).values()].sort((a, b) => a.column - b.column)
      const entrySw = bay.switches[0], exitSw = bay.switches[1]
      const p0 = pos(entrySw.cell, columns)
      ctx.moveTo(p0.x, p0.y)
      for (const c of ordered) { const p = pos(c, columns); ctx.lineTo(p.x, p.y) }
      const p1 = pos(exitSw.cell, columns)
      ctx.lineTo(p1.x, p1.y)
      ctx.strokeStyle = '#8e6bb3'; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.globalAlpha = 0.35; ctx.stroke()
      ctx.globalAlpha = 1
      const mid = ordered[Math.floor(ordered.length / 2)]
      if (mid) {
        const mp = pos(mid, columns)
        ctx.fillStyle = '#c9a7e8'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center'
        ctx.fillText(bay.name, mp.x, mp.y - 12)
      }
    }
    for (const sw of bay.switches) {
      const p = pos(sw.cell, columns)
      diamond(ctx, p.x, p.y, 7, '#aaccfa')
      ctx.fillStyle = '#aaccfa'; ctx.font = '10px monospace'
      ctx.fillText(`${sw.id}·头距${sw.mergeHeadway}`, p.x, p.y + 20)
    }
  }

  // 当前 tick 的两车占用
  const conflictCell = result.conflict && 'cell' in result.conflict && result.conflict.cell ? result.conflict.cell : null
  for (const spec of trucks) {
    const frame: TruckFrame | undefined = result.frames[spec.id].find(f => f.tick === tick)
    if (!frame) continue
    frame.occupied.forEach((cell, i) => {
      const p = pos(cell, columns)
      const isHead = i === 0
      ctx.beginPath(); ctx.rect(p.x - 12, p.y - 12, 24, 24)
      ctx.fillStyle = spec.color; ctx.globalAlpha = isHead ? 0.95 : 0.55; ctx.fill()
      ctx.globalAlpha = 1
      ctx.strokeStyle = isHead ? '#ffffff' : '#14233b'; ctx.lineWidth = isHead ? 1.6 : 1; ctx.stroke()
      if (isHead) {
        // 车头三角：沿路径下一格方向
        const nextCell = spec.path[frame.headIndex + 1] ?? spec.path[frame.headIndex]
        const a = Math.atan2(pos(nextCell, columns).y - p.y, pos(nextCell, columns).x - p.x)
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a)
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-2, -6); ctx.lineTo(-2, 6); ctx.closePath()
        ctx.fillStyle = '#14233b'; ctx.fill(); ctx.restore()
      }
    })
    const hp = pos(frame.head, columns)
    ctx.fillStyle = spec.color; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left'
    ctx.fillText(spec.id, hp.x + 14, hp.y - 12)
    if (frame.seam) {
      ctx.fillStyle = '#d894fa'; ctx.font = '11px monospace'; ctx.textAlign = 'left'
      ctx.fillText(`${spec.id} 过接缝`, hp.x + 14, hp.y + 22)
    }
  }

  // 冲突格红色闪烁圈
  if (conflictCell && result.conflict!.tick === tick) {
    const p = pos(conflictCell, columns)
    ctx.beginPath(); ctx.arc(p.x, p.y, 19, 0, Math.PI * 2)
    ctx.strokeStyle = '#ff6b81'; ctx.lineWidth = 3; ctx.stroke()
  }

  // 图例
  ctx.textAlign = 'left'; ctx.font = '12px sans-serif'
  trucks.forEach((t, i) => {
    ctx.fillStyle = t.color; ctx.fillRect(18, 18 + i * 22, 16, 12)
    ctx.fillStyle = '#ccdcf6'; ctx.fillText(`${t.id} ${t.name}（车长 ${t.length} 格）`, 40, 28 + i * 22)
  })
}
