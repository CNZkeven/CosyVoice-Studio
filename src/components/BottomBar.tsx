import { useEffect, useRef, useState } from 'react';
import { ChevronUp, PenLine, Play, Pause, Square, AudioWaveform, Download, History as HistoryIcon, Check } from 'lucide-react';
import { useStudio } from '../store';
import { CoverArt, coverTint } from '../art';
import { INSTRUCT_CHIPS, TAG_INSERTS, CAT_LABELS } from '../types';

const BARS = 48;

export function BottomBar() {
  const {
    voices, currentVoiceId, selectVoice, text, setText, chips, toggleChip,
    status, genProgress, setHistoryOpen, serverOnline,
    waveBars, liveBars, playedRatio, timeLabel, paused, hasAudio,
    generate, togglePlay, replay, downloadWav,
  } = useStudio();

  const voice = voices.find((v) => v.id === currentVoiceId) || voices[0];
  const [editorOpen, setEditorOpen] = useState(false);
  const [voicePopOpen, setVoicePopOpen] = useState(false);
  const voicePopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!voicePopOpen) return;
    const close = (e: MouseEvent) => {
      if (voicePopRef.current && !voicePopRef.current.contains(e.target as Node)) setVoicePopOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [voicePopOpen]);

  const generating = status === 'generating';
  const playing = status === 'playing';

  const insertTag = (tag: string) => setText(text + tag);

  const popSections = [
    { id: 'mine', label: '我的克隆 · 收藏', items: voices.filter((v) => v.source === 'user' || v.favorite) },
    { id: 'hot', label: CAT_LABELS.hot, items: voices.filter((v) => v.cat === 'hot' && v.source === 'preset') },
    { id: 'dialect', label: CAT_LABELS.dialect, items: voices.filter((v) => v.cat === 'dialect') },
    { id: 'lang', label: CAT_LABELS.lang, items: voices.filter((v) => v.cat === 'lang') },
    { id: 'emo', label: CAT_LABELS.emo, items: voices.filter((v) => v.cat === 'emo') },
  ].filter((s) => s.items.length > 0);

  return (
    <div className="cs-bar">
      {voice && (
        <div className="cs-cur-wrap" ref={voicePopRef}>
          <button
            className={`cs-cur ${voicePopOpen ? 'open' : ''}`}
            aria-label="切换音色"
            aria-haspopup="listbox"
            aria-expanded={voicePopOpen}
            onClick={() => setVoicePopOpen(!voicePopOpen)}
          >
            <span className="cs-cover cs-cover-sm" style={coverTint(voice.hue)}>
              <CoverArt name={voice.name} hue={voice.hue} kind={voice.art} />
            </span>
            <span className="cs-cur-meta">
              <b>{voice.name}</b>
              <span>{voice.tags.join(' · ')}</span>
            </span>
            <ChevronUp size={15} className="cs-cur-chevron" />
          </button>
          {voicePopOpen && (
            <div className="cs-voice-pop" role="listbox" aria-label="音色列表">
              <div className="cs-voice-pop-head">
                <b>切换音色</b>
                <span>{voices.length} 个</span>
              </div>
              <div className="cs-voice-pop-list">
                {popSections.map((sec) => (
                  <div key={sec.id} className="cs-voice-pop-sec">
                    <div className="cs-voice-pop-sec-head">{sec.label}</div>
                    {sec.items.map((v) => (
                      <button
                        key={v.id}
                        role="option"
                        aria-selected={v.id === currentVoiceId}
                        className={`cs-vitem ${v.id === currentVoiceId ? 'active' : ''}`}
                        onClick={() => { selectVoice(v.id); setVoicePopOpen(false); }}
                      >
                        <span className="cs-vitem-cover" style={coverTint(v.hue)}>
                          <CoverArt name={v.name} hue={v.hue} kind={v.art} />
                        </span>
                        <span className="cs-vitem-meta">
                          <b>{v.name}</b>
                          <span>{v.tags.join(' · ')}</span>
                        </span>
                        {v.id === currentVoiceId && <Check size={14} className="cs-vitem-check" />}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="cs-mid">
        {editorOpen && (
          <div className="cs-editor" onClick={(e) => e.stopPropagation()}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void generate(); }}
              rows={3} autoFocus
            />
            <div className="cs-editor-tools">
              <span className="cs-tool-label">插入</span>
              {TAG_INSERTS.map((t) => (
                <button key={t.label} type="button" onClick={() => insertTag(t.tag)}>{t.label}</button>
              ))}
            </div>
            <div className="cs-editor-chips">
              <span className="cs-tool-label">指令</span>
              {INSTRUCT_CHIPS.map((c) => (
                <button key={c.label} type="button" className={`chip ${chips.includes(c.label) ? 'on' : ''}`}
                  onClick={() => toggleChip(c.label, c.group)}>{c.label}</button>
              ))}
            </div>
            <div className="cs-editor-foot">
              <span>Ctrl+Enter 合成 · 右侧播放键试听已合成语音</span>
              <div className="cs-editor-actions">
                <button className="cs-collapse" onClick={() => setEditorOpen(false)}>收起</button>
                <button
                  className={`st-generate st-gen-inline ${generating ? 'stop' : ''}`}
                  disabled={!serverOnline || (!text.trim() && !generating)}
                  onClick={() => void generate()}
                >
                  {generating ? <><Square size={14} />停止</> : <><AudioWaveform size={14} />开始合成</>}
                </button>
              </div>
            </div>
          </div>
        )}
        <button className="cs-input" onClick={() => setEditorOpen(!editorOpen)}>
          <PenLine size={14} />
          <span className="cs-input-text">{text.length > 46 ? text.slice(0, 46) + '…' : text}</span>
          <span className="cs-input-chips">
            {chips.map((c) => <span key={c} className="cs-tag">{c}</span>)}
          </span>
        </button>
      </div>

      <div className="cs-out">
        <button id="cs-play" className={paused || !playing ? 'paused' : ''} disabled={!hasAudio && !playing}
          onClick={playing || paused ? togglePlay : replay} aria-label="播放已合成语音">
          {playing && !paused ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <div className="cs-wave cs-wave-lg" aria-hidden="true">
          {waveBars.map((h, i) => {
            let cls = '';
            if (generating) {
              const live = Math.min(BARS, liveBars);
              if (i < live) cls = i >= live - 3 ? 'live' : 'done';
            } else if (playing) {
              cls = i / BARS <= playedRatio ? 'done' : '';
            } else if (hasAudio) {
              cls = 'done';
            }
            const height = generating && i >= Math.min(BARS, liveBars) ? '7%' : `${Math.round(h * 100)}%`;
            return <i key={i} className={cls} style={{ height }} />;
          })}
        </div>
        <span className="cs-time" aria-live="polite">{timeLabel}</span>
        {generating && <span className="cs-gen-badge">生成中 {(genProgress * 100).toFixed(0)}%</span>}
        <button className="cs-iconbtn" onClick={downloadWav} disabled={!hasAudio} aria-label="下载 WAV"><Download size={16} /></button>
        <button className="cs-iconbtn" onClick={() => setHistoryOpen(true)} aria-label="历史队列"><HistoryIcon size={16} /></button>
      </div>
    </div>
  );
}
