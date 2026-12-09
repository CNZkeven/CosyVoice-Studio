import { Compass, AudioWaveform, Server, Mic, History, Settings, Plus } from 'lucide-react';
import { useStudio } from '../store';

const NAV = [
  { id: 'square', label: '声音广场', icon: Compass },
  { id: 'synth', label: '合成', icon: AudioWaveform },
  { id: 'stream', label: '合成服务', icon: Server },
  { id: 'clone', label: '克隆工作台', icon: Mic },
  { id: 'history', label: '合成历史', icon: History },
] as const;

/**
 * M3 navigation rail. Five destinations max, each a 56×32 pill indicator plus a
 * 12px label — the shape Google uses for desktop/tablet. The old 248px sidebar
 * is gone: "我的音色" now lives on the 声音广场 page where you actually browse
 * voices, and 设置 sits at the bottom of the rail like every other M3 app.
 */
export function Sidebar() {
  const { view, setView, history } = useStudio();

  return (
    <aside className="cs-side">
      <button className="cs-rail-fab" onClick={() => setView('clone')} title="克隆一个新音色" aria-label="克隆一个新音色">
        <Plus size={24} />
      </button>

      <nav className="cs-nav" aria-label="主导航">
        {NAV.map((n) => (
          <button
            key={n.id}
            className={`cs-nav-item ${view === n.id ? 'active' : ''}`}
            aria-current={view === n.id ? 'page' : undefined}
            onClick={() => setView(n.id)}
          >
            <span className="cs-nav-ind"><n.icon size={22} /></span>
            {n.label}
          </button>
        ))}
      </nav>

      <div className="cs-side-foot">
        <button
          className={`cs-nav-item ${view === 'settings' ? 'active' : ''}`}
          aria-current={view === 'settings' ? 'page' : undefined}
          onClick={() => setView('settings')}
        >
          <span className="cs-nav-ind"><Settings size={22} /></span>
          设置
        </button>
      </div>
    </aside>
  );
}
