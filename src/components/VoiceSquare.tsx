import { ChevronRight } from 'lucide-react';
import { useStudio } from '../store';
import { CAT_LABELS } from '../types';
import { VoiceCard } from './VoiceCard';

export function VoiceSquare() {
  const { voices, search, setView } = useStudio();
  const q = search.trim().toLowerCase();
  const filtered = q
    ? voices.filter((v) => v.name.toLowerCase().includes(q) || v.tags.join(' ').toLowerCase().includes(q))
    : voices;
  const cats = ['hot', 'dialect', 'lang', 'emo', 'user'].filter((c) => filtered.some((v) => v.cat === c));

  return (
    <div>
      <h1 className="cs-h1">让文字栩栩如「声」</h1>

      <div className="cs-banners">
        <button className="cs-banner cs-bn1" onClick={() => setView('stream')}>
          <div className="cs-bn-art" aria-hidden="true"><i /><i /><i /></div>
          <div className="cs-bn-txt"><b>流式合成</b><span>配置参数、管理接口，边生成边播放 →</span></div>
        </button>
        <button className="cs-banner cs-bn2" onClick={() => setView('clone')}>
          <div className="cs-bn-art" aria-hidden="true"><i /><i /><i /></div>
          <div className="cs-bn-txt"><b>声音克隆</b><span>3 秒样本，你的声音随身携带 →</span></div>
        </button>
      </div>

      {cats.length === 0 && <div className="empty-tip">没有匹配「{search}」的音色</div>}
      {cats.map((cat) => (
        <section className="cs-sec" key={cat}>
          <div className="cs-sec-head">
            <h2>{CAT_LABELS[cat] || cat}</h2>
            <button className="cs-more">发现更多 <ChevronRight size={14} /></button>
          </div>
          <div className={cat === 'hot' ? 'cs-grid' : 'cs-row'}>
            {filtered.filter((v) => v.cat === cat).map((v) => <VoiceCard key={v.id} voice={v} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
