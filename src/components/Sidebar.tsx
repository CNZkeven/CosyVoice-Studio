import { Compass, AudioWaveform, Server, Mic, History, CloudDownload, Palette, Settings, Info } from 'lucide-react';
import { useStudio } from '../store';

const NAV = [
  { id: 'square', label: '声音广场', icon: Compass },
  { id: 'synth', label: '合成', icon: AudioWaveform },
  { id: 'stream', label: '合成服务', icon: Server },
  { id: 'clone', label: '克隆工作台', icon: Mic },
  { id: 'history', label: '合成历史', icon: History },
  { id: 'downloads', label: '下载管理', icon: CloudDownload },
  { id: 'personalize', label: '个性化', icon: Palette },
] as const;

/**
 * M3 navigation rail. Six destinations, each a 56×56 rounded-square indicator
 * plus a 12px label — the tile Google uses for an active rail destination. The
 * old 248px sidebar is gone: "我的音色" now lives on the 声音广场 page where you
 * actually browse voices, and 设置 sits at the bottom of the rail like every
 * other M3 app. The empty "+" tile that used to sit on top was a shortcut to
 * 克隆工作台, which is already the fourth destination two rows below it.
 */
export function Sidebar() {
  const { view, setView } = useStudio();

  return (
    <aside className="cs-side">
      <nav className="cs-nav" aria-label="主导航">
        {NAV.map((n) => (
          <button
            key={n.id}
            className={`cs-nav-item ${view === n.id ? 'active' : ''}`}
            aria-current={view === n.id ? 'page' : undefined}
            aria-label={n.label}
            title={n.label}
            onClick={() => setView(n.id)}
          >
            <span className="cs-nav-ind"><n.icon size={22} /></span>
            <span className="cs-nav-label">{n.label}</span>
          </button>
        ))}
      </nav>

      <div className="cs-side-foot">
        <button
          className={`cs-nav-item ${view === 'about' ? 'active' : ''}`}
          aria-current={view === 'about' ? 'page' : undefined}
          aria-label="详情"
          title="详情"
          onClick={() => setView('about')}
        >
          <span className="cs-nav-ind"><Info size={22} /></span>
          <span className="cs-nav-label">详情</span>
        </button>
        <button
          className={`cs-nav-item ${view === 'settings' ? 'active' : ''}`}
          aria-current={view === 'settings' ? 'page' : undefined}
          aria-label="设置"
          title="设置"
          onClick={() => setView('settings')}
        >
          <span className="cs-nav-ind"><Settings size={22} /></span>
          <span className="cs-nav-label">设置</span>
        </button>
      </div>
    </aside>
  );
}
