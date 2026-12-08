import { X, Play, Download, Trash2 } from 'lucide-react';
import { useStudio } from '../store';
import { idbGet } from '../idb';
import { CoverArt, coverTint } from '../art';

function fmtDur(sec: number): string {
  const s = Math.floor(sec);
  return `0${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function ago(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  if (m < 1440) return `${Math.floor(m / 60)} 小时前`;
  return `${Math.floor(m / 1440)} 天前`;
}

export function HistoryDrawer() {
  const { historyOpen, setHistoryOpen, history, removeHistory, clearHistory } = useStudio();
  if (!historyOpen) return null;

  return (
    <>
      <div className="cs-scrim" onClick={() => setHistoryOpen(false)} />
      <aside className={`cs-drawer ${historyOpen ? 'open' : ''}`} aria-label="合成历史">
        <div className="cs-drawer-head">
          <b>合成历史</b>
          <button className="cs-iconbtn" onClick={() => setHistoryOpen(false)} aria-label="关闭"><X size={16} /></button>
        </div>
        <div className="cs-drawer-list">
          {history.length === 0 && <div className="empty-tip">还没有合成记录</div>}
          {history.map((h) => (
            <div key={h.id} className="cs-hitem" role="button" tabIndex={0}>
              <span className="cs-hcover" style={coverTint(h.hue)}>
                <CoverArt name={h.voiceName} hue={h.hue} kind={h.art} />
              </span>
              <span className="cs-hmeta">
                <b>{h.text}</b>
                <span>{h.voiceName} · {fmtDur(h.duration)} · {ago(h.createdAt)}</span>
              </span>
              <button className="cs-iconbtn" aria-label="重播" onClick={async () => {
                let blob = h.audio;
                if (!blob) blob = await idbGet(h.id);
                if (!blob) return;
                const a = new Audio(URL.createObjectURL(blob));
                void a.play();
              }}><Play size={13} /></button>
              <button className="cs-iconbtn" aria-label="删除" onClick={() => removeHistory(h.id)}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
        {history.length > 0 && (
          <button className="cs-drawer-clear" onClick={clearHistory}>清空历史</button>
        )}
      </aside>
    </>
  );
}
