import { Compass, AudioLines, Mic, History, Settings, Plus, Sparkles } from 'lucide-react';
import { useStudio } from '../store';
import { CoverArt, coverTint } from '../art';
import type { Voice } from '../types';

const NAV = [
  { id: 'square', label: '声音广场', icon: Compass },
  { id: 'stream', label: '流式合成', icon: AudioLines },
  { id: 'clone', label: '克隆工作台', icon: Mic },
  { id: 'history', label: '合成历史', icon: History },
  { id: 'settings', label: '设置', icon: Settings },
] as const;

export function Sidebar() {
  const { view, setView, voices, currentVoiceId, selectVoice } = useStudio();
  const mine = voices.filter((v) => v.source === 'user' || v.favorite);

  return (
    <aside className="cs-side">
      <nav className="cs-nav" aria-label="主导航">
        {NAV.map((n) => (
          <button key={n.id} className={`cs-nav-item ${view === n.id ? 'active' : ''}`} onClick={() => setView(n.id)}>
            <n.icon size={19} />{n.label}
          </button>
        ))}
      </nav>
      <div className="cs-side-sec">
        <div className="cs-side-sec-head">
          我的音色
          <Plus size={15} style={{ cursor: 'pointer' }} onClick={() => setView('clone')} />
        </div>
        {mine.length === 0 && <div className="empty-tip" style={{ padding: '10px 0' }}>克隆或收藏后出现在这里</div>}
        {mine.map((v: Voice) => (
          <button key={v.id} className={`cs-mine-item ${v.id === currentVoiceId ? 'sel' : ''}`} onClick={() => selectVoice(v.id)}>
            <span className="cs-mine-dot" style={coverTint(v.hue)}><CoverArt name={v.name} hue={v.hue} kind={v.art} /></span>
            {v.name}
          </button>
        ))}
      </div>
      <div className="cs-side-foot">
        <button className="cs-cta-sub" onClick={() => setView('clone')}>
          <Sparkles size={14} />3 秒克隆你的声音
        </button>
      </div>
    </aside>
  );
}
