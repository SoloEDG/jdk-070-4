import {useState} from 'react'
import {Workspace} from './Workspace'
import {DispatchPanel} from '../features/dispatch'
import './topNav.css'

export function App() {
  const [mode, setMode] = useState<'twin' | 'single'>('twin')
  return <>
    <nav className="topNav" aria-label="模式切换">
      <button className={mode === 'twin' ? 'active' : ''} onClick={() => setMode('twin')}>双车调度</button>
      <button className={mode === 'single' ? 'active' : ''} onClick={() => setMode('single')}>单车邮路</button>
    </nav>
    {mode === 'twin' ? <DispatchPanel /> : <Workspace />}
  </>
}
