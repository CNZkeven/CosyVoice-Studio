import { useMemo, useState } from 'react';
import { Search, Play, Pause, Download, Trash2, Repeat, History, X, FolderDown } from 'lucide-react';
import { useStudio } from '../store';
import { CoverArt, coverTint } from '../art';
import { fmtDur, ago, clock, dayBucket, type DayBucket } from '../historyFormat';
import type { HistoryItem } from '../types';

const GROUP_ORDER: DayBucket[] = ['今天', '昨天', '更早'];

type RangeKey = 'all' | 'today' | '7d' | '30d';
const RANGE_LABEL: Record<RangeKey, string> = {
  all: '全部时间',
  today: '今天',
  '7d': '近 7 天',
  '30d': '近 30 天',
};

function rangeStart(key: RangeKey): number {
  if (key === 'all') return 0;
  if (key === 'today') {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return Date.now() - (key === '7d' ? 7 : 30) * 86_400_000;
}

export function HistoryPage() {
  const {
    history, removeHistory, clearHistory, setView, voices, selectVoice, setText,
    histId, histPlaying, histProgress, histElapsed, histDuration, histError,
    toggleHistoryPlay, stopHistory, downloadHistory, exportHistory,
  } = useStudio();
  const [q, setQ] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [voiceFilter, setVoiceFilter] = useState('all');
  const [range, setRange] = useState<RangeKey>('all');
  const [exporting, setExporting] = useState(false);
  const [note, setNote] = useState('');

  // Voices that actually appear in the history, most used first.
  const voiceOptions = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    history.forEach((h) => {
      const cur = map.get(h.voiceId) || { name: h.voiceName, count: 0 };
      cur.count += 1;
      map.set(h.voiceId, cur);
    });
    return [...map.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [history]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const since = rangeStart(range);
    return history.filter((h) => {
      if (since && h.createdAt < since) return false;
      if (voiceFilter !== 'all' && h.voiceId !== voiceFilter) return false;
      if (!needle) return true;
      return (
        h.text.toLowerCase().includes(needle) ||
        h.voiceName.toLowerCase().includes(needle) ||
        h.chips.join(' ').toLowerCase().includes(needle)
      );
    });
  }, [history, q, voiceFilter, range]);

  const groups = useMemo(() => {
    const map = new Map<DayBucket, HistoryItem[]>();
    filtered.forEach((h) => {
      const k = dayBucket(h.createdAt);
      const arr = map.get(k) || [];
      arr.push(h);
      map.set(k, arr);
    });
    return GROUP_ORDER.filter((k) => map.has(k)).map((k) => ({ key: k, items: map.get(k)! }));
  }, [filtered]);

  const totalSec = history.reduce((a, h) => a + (h.duration || 0), 0);

  const reuse = (h: HistoryItem) => {
    if (voices.some((v) => v.id === h.voiceId)) selectVoice(h.voiceId);
    setText(h.text);
    setView('square');
  };

  return (
    <div className="hist-wrap">
      <div className="hist-head">
        <div>
          <h1 className="cs-h1" style={{ marginBottom: 6 }}>合成历史</h1>
          <p className="hist-sub">
            共 {history.length} 条 · 累计 {fmtDur(totalSec)} · 音频保存在本机，可随时重播或导出
            {filtered.length !== history.length && <> · <b className="hist-sub-filter">当前筛选 {filtered.length} 条</b></>}
          </p>
        </div>
        <div className="hist-head-actions">
          <div className="hist-search">
            <Search size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索文本 / 音色 / 指令" />
            {q && <button className="cs-iconbtn" aria-label="清除搜索" onClick={() => setQ('')}><X size={13} /></button>}
          </div>

          <label className="hist-select">
            <select value={voiceFilter} onChange={(e) => setVoiceFilter(e.target.value)} aria-label="按音色筛选">
              <option value="all">全部音色（{history.length}）</option>
              {voiceOptions.map(([id, v]) => (
                <option key={id} value={id}>{v.name}（{v.count}）</option>
              ))}
            </select>
          </label>

          <label className="hist-select">
            <select value={range} onChange={(e) => setRange(e.target.value as RangeKey)} aria-label="按时间筛选">
              {(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => (
                <option key={k} value={k}>{RANGE_LABEL[k]}</option>
              ))}
            </select>
          </label>

          {history.length > 0 && (
            <button className="cs-ghost hist-export" disabled={exporting || filtered.length === 0}
              onClick={async () => {
                setExporting(true);
                setNote('');
                const r = await exportHistory(filtered.map((h) => h.id));
                setExporting(false);
                if (r.canceled) { setNote('已取消导出'); return; }
                setNote(r.failed
                  ? `已导出 ${r.ok} 条，${r.failed} 条音频缺失`
                  : `已导出 ${r.ok} 条 WAV`);
              }}>
              <FolderDown size={14} />
              {exporting ? '导出中…' : `导出 ${filtered.length} 条`}
            </button>
          )}

          {history.length > 0 && (
            confirmClear ? (
              <div className="hist-confirm">
                <span>清空全部 {history.length} 条？</span>
                <button className="hist-confirm-yes" onClick={() => { clearHistory(); setConfirmClear(false); setNote(''); }}>清空</button>
                <button className="hist-confirm-no" onClick={() => setConfirmClear(false)}>取消</button>
              </div>
            ) : (
              <button className="cs-ghost" onClick={() => setConfirmClear(true)}>清空历史</button>
            )
          )}
        </div>
      </div>

      {note && <div className="hist-note">{note}</div>}

      {histError && <div className="cs-hist-err">{histError}</div>}

      {history.length === 0 && (
        <div className="hist-empty">
          <div className="hist-empty-art"><History size={34} /></div>
          <b>还没有合成记录</b>
          <span>在声音广场选一个音色，输入一句话，合成的结果会出现在这里。</span>
          <button className="cs-primary" onClick={() => setView('square')}>去合成</button>
        </div>
      )}

      {history.length > 0 && filtered.length === 0 && (
        <div className="empty-tip">
          {q ? `没有匹配「${q}」的记录` : '当前筛选条件下没有记录'}
          {(q || voiceFilter !== 'all' || range !== 'all') && (
            <button className="cs-ghost" style={{ marginLeft: 12, padding: '4px 10px', fontSize: 12 }}
              onClick={() => { setQ(''); setVoiceFilter('all'); setRange('all'); }}>重置筛选</button>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section className="hist-group" key={g.key}>
          <div className="hist-group-head">
            <b>{g.key}</b>
            <span>{g.items.length} 条</span>
          </div>
          <div className="hist-list">
            {g.items.map((h) => {
              const active = histId === h.id;
              const playing = active && histPlaying;
              const pct = active ? Math.round(histProgress * 100) : 0;
              return (
                <div key={h.id} className={`hist-row ${active ? 'active' : ''}`}>
                  <button className="hist-cover" style={coverTint(h.hue)} aria-label={playing ? '暂停' : '播放'}
                    onClick={() => void toggleHistoryPlay(h.id)}>
                    <CoverArt name={h.voiceName} hue={h.hue} kind={h.art} />
                    <span className="hist-cover-btn">
                      {playing ? <Pause size={15} /> : <Play size={15} />}
                    </span>
                  </button>

                  <div className="hist-main" onClick={() => void toggleHistoryPlay(h.id)}>
                    <div className="hist-text" title={h.text}>{h.text}</div>
                    <div className="hist-meta">
                      <span className="hist-voice">{h.voiceName}</span>
                      <span>{fmtDur(h.duration)}</span>
                      {h.chips.length > 0 && <span className="hist-chips">{h.chips.join(' · ')}</span>}
                      <span>{clock(h.createdAt)} · {ago(h.createdAt)}</span>
                    </div>
                    {active && (
                      <div className="hist-player">
                        <div className="hist-bar"><i style={{ width: `${pct}%` }} /></div>
                        <span className="hist-time">
                          {fmtDur(histElapsed)} / {fmtDur(histDuration || h.duration)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="hist-actions">
                    <button className="cs-iconbtn" aria-label="用同样内容再合成一次" title="用同样内容再合成"
                      onClick={() => reuse(h)}><Repeat size={15} /></button>
                    <button className="cs-iconbtn" aria-label="下载 WAV" title="下载 WAV"
                      onClick={() => void downloadHistory(h.id)}><Download size={15} /></button>
                    <button className="cs-iconbtn" aria-label="删除" title="删除"
                      onClick={() => removeHistory(h.id)}><Trash2 size={15} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {histId && (
        <button className="hist-stop" onClick={stopHistory}>停止播放</button>
      )}
    </div>
  );
}
