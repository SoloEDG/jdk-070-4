// 画布绘制冒烟测试：用无副作用 Proxy 模拟 CanvasRenderingContext2D
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {drawDispatch} from '../src/features/dispatch/lib/drawTrack'
import {scenarios, simulate} from '../src/features/dispatch/engine/index'

function mockCtx() {
  const ctx: Record<string, unknown> = {}
  return new Proxy(ctx, {
    get(target, prop) {
      if (prop === 'canvas') return {width: 880, height: 492}
      if (prop in target) return target[prop]
      // 属性赋值（fillStyle 等）由 set 捕获；方法调用返回无操作函数
      return () => {}
    },
    set(target, prop, value) {
      target[prop] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

test('全部场景在成功与冲突班次下均能完整绘制不抛异常', () => {
  for (const s of scenarios) {
    for (const delay of [0, s.ai.departure, s.maxDelay]) {
      const result = simulate(s.track, s.player, {...s.ai, departure: delay})
      const lastTick = Math.max(...Object.values(result.frames).map(f => f.at(-1)?.tick ?? 0))
      for (const tick of [0, Math.floor(lastTick / 2), lastTick, result.conflict?.tick ?? 0]) {
        assert.doesNotThrow(() =>
          drawDispatch(mockCtx(), s.track, [s.player, s.ai], result, tick))
      }
    }
  }
})
