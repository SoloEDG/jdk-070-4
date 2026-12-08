import {useEffect, useRef} from 'react'
import {cellId, laneName, type DispatchResult, type Scenario, type SweepSummary} from '../engine'
import {drawDispatch} from '../lib/drawTrack'
import {useDispatch} from '../lib/useDispatch'
import './dispatch.css'

function Verdict({result}: { result: DispatchResult }) {
  if (result.ok) {
    return <section className="verdict ok" data-testid="verdict">
      <h3>班次可行 · 两车成功经过</h3>
      <table className="delivery">
        <thead><tr><th>车辆</th><th>出发班次</th><th>走行 tick</th><th>真实送达（全局 tick）</th></tr></thead>
        <tbody>{result.delivery!.map(d => <tr key={d.truckId}>
          <td>{d.truckId}</td><td>{d.globalTick - d.relativeTick}</td><td>{d.relativeTick}</td><td><b>{d.globalTick}</b></td>
        </tr>)}</tbody>
      </table>
      <p className="hint">只有成功经过的班次才给出真实送达时间。</p>
    </section>
  }
  const c = result.conflict!
  const kindName = {cell: '同物理格占用冲突', bay: '会车湾容量冲突', headway: '重新并回头距不足'}[c.kind]
  return <section className="verdict bad" data-testid="verdict">
    <h3>首次冲突 · t={c.tick} · {kindName}</h3>
    <p>{c.message}</p>
    <p className="hint">位置：{c.place}{c.cell ? `（格 ${cellId(c.cell)} · ${laneName(c.cell.lane)}）` : ''}</p>
    <p className="hint">冲突班次不产生送达时间，调整出发间隔后重新仿真。</p>
  </section>
}

function SweepStrip({summary, delay, onPick}: { summary: SweepSummary; delay: number; onPick: (d: number) => void }) {
  return <section className="sweep">
    <h3>发车间隔扫描（0–{summary.maxDelay} tick）</h3>
    <div className="intervals">
      <span>可执行班次区间：</span>
      {summary.executableIntervals.length
        ? summary.executableIntervals.map(i => <button key={i.from} className="chip ok" onClick={() => onPick(i.from)}>
          {i.from === i.to ? `d=${i.from}` : `d=${i.from}–${i.to}`}
        </button>)
        : <span className="chip none">扫描范围内无可执行班次</span>}
    </div>
    <div className="strip" role="list" aria-label="各班次仿真结果">
      {summary.results.map(r => <button
        key={r.delay}
        role="listitem"
        className={`cell ${r.ok ? 'ok' : r.conflict!.kind} ${r.delay === delay ? 'sel' : ''}`}
        title={r.ok ? `d=${r.delay} 可行` : `d=${r.delay} ${r.conflict!.kind}@t${r.conflict!.tick}`}
        onClick={() => onPick(r.delay)}
      >{r.delay}<i>{r.ok ? '✓' : {cell: '碰', bay: '湾', headway: '距'}[r.conflict!.kind]}</i></button>)}
    </div>
    <p className="hint">点击色块切换班次；✓ 可行，碰＝同格冲突，湾＝会车湾双车，距＝并回头距不足。</p>
  </section>
}

function TickLog({scenario, result, tick}: { scenario: Scenario; result: DispatchResult; tick: number }) {
  return <section className="tickLog">
    <h3>t={tick} 占用明细</h3>
    {[scenario.player, scenario.ai].map(spec => {
      const f = result.frames[spec.id].find(fr => fr.tick === tick)
      if (!f) return <p key={spec.id}><i style={{background: spec.color}} />{spec.id} 尚未出发 / 已离场</p>
      return <p key={spec.id}><i style={{background: spec.color}} />{spec.id} 车头 {cellId(f.head)}
        ，占格 {f.occupied.map(cellId).join('、')}
        {f.seam ? '，正在跨越扭转接缝（物理车道翻转）' : ''}
        {f.switchId ? `，经过道岔 ${f.switchId}` : ''}</p>
    })}
  </section>
}

function TrackCanvas({scenario, result, tick}: { scenario: Scenario; result: DispatchResult; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (ctx) drawDispatch(ctx, scenario.track, [scenario.player, scenario.ai], result, tick)
  }, [scenario, result, tick])
  return <canvas ref={ref} width={880} height={492} role="img" aria-label="双车调度回放图"/>
}

export function DispatchPanel() {
  const d = useDispatch()
  return <main className="dispatch">
    <header className="mast">
      <div><span className="subtitle">双邮车调度 / TWIN DISPATCH</span><h1>共享会车湾 · 双车班次</h1></div>
    </header>
    <nav className="scenarioTabs">
      {d.scenarios.map(s => <button key={s.id} className={s.id === d.scenario.id ? 'active' : ''} onClick={() => d.setScenarioId(s.id)}>{s.title}</button>)}
    </nav>
    <p className="scenarioDesc">{d.scenario.description}</p>

    <div className="dispatchGrid">
      <div className="left">
        <div className="mapBox"><TrackCanvas scenario={d.scenario} result={d.result} tick={d.tick}/></div>
        <div className="playBar">
          <button onClick={() => d.setPlaying(!d.playing)}>{d.playing ? '暂停' : '播放'}</button>
          <button onClick={() => { d.setPlaying(false); d.setTick(0) }}>复位</button>
          <label>全局 tick
            <input type="range" min={0} max={d.maxTick} value={d.tick} onChange={e => { d.setPlaying(false); d.setTick(+e.target.value) }}/>
            <b>{d.tick}/{d.maxTick}</b>
          </label>
        </div>
        <TickLog scenario={d.scenario} result={d.result} tick={d.tick}/>
      </div>

      <aside className="right">
        <section className="delayBox">
          <h3>班车出发间隔</h3>
          <label className="delaySlider">d = <b>{d.delay}</b> tick
            <input type="range" min={0} max={d.scenario.maxDelay} value={d.delay} onChange={e => d.setDelay(+e.target.value)}/>
          </label>
          <p className="hint">玩家车 t=0 出发；班车按选定班次 t={d.delay} 出发，沿已走路线自动行驶。</p>
        </section>
        <Verdict result={d.result}/>
        <SweepStrip summary={d.summary} delay={d.delay} onPick={d.setDelay}/>
      </aside>
    </div>
  </main>
}
