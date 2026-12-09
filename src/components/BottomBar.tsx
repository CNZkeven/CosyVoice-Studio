import { useEffect, useRef, useState } from 'react';
import { ChevronUp, PenLine, Play, Pause, AudioWaveform, Download, History as HistoryIcon, Check } from 'lucide-react';
import { useStudio } from '../store';
import { CoverArt, coverTint } from '../art';
import { CAT_LABELS } from '../types';

const BARS = 48;

/**
 * Docked player with a shortcut into the composer.
 *
 * The composer itself is a page now (合成工作台): as a pop-over sheet it had to
 * hide the voice list and squeeze nine tone chips into two wrapping rows. The
 * bar keeps what is genuinely global — which voice is selected, playback of the
 * last result, and a one-click way back into the editor.
 *
 * The FAB is hidden on the composer page so the primary action there is the
 * page's own button; everywhere else it stays the single "make sound" button.
 */
export function BottomBar() {
  const {
    view, setView,
    voices, currentVoiceId, selectVoice, text, chips,
    status, genProgress, setHistoryOpen, serverOnline,
    waveBars, liveBars, playedRatio, timeLabel, paused, hasAudio,
    generate, togglePlay, replay, downloadWav,
  } = useStudio();

  const voice = voices.find((v) => v.id === currentVoiceId) || voices[0];
  const [voicePopOpen, setVoicePopOpen] = useState(false);
  const voicePopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!voicePopOpen) return;
    const close = (e: MouseEvent) => {
      if (voicePopRef.current && !voicePopRef.current.contains(e.target as Node)) setVoicePopOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setVoicePopOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [voicePopOpen]);

  const generating = status === 'generating';
  const playing = status === 'playing';

  const popSections = [
    { id: 'mine', label: '我的克隆 · 收藏', items: voices.filter((v) => v.source === 'user' || v.favorite) },
    { id: 'hot', label: CAT_LABELS.hot, items: voices.filter((v) => v.cat === 'hot' && v.source === 'preset') },
    { id: 'dialect', label: CAT_LABELS.dialect, items: voices.filter((v) => v.cat === 'dialect') },
    { id: 'lang', label: CAT_LABELS.lang, items: voices.filter((v) => v.cat === 'lang') },
    { id: 'emo', label: CAT_LABELS.emo, items: voices.filter((v) => v.cat === 'emo') },
  ].filter((s) => s.items.length > 0);

  const canGenerate = serverOnline && (text.trim().length > 0 || generating);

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
            <ChevronUp size={18} className="cs-cur-chevron" />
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
                        {v.id === currentVoiceId && <Check size={18} className="cs-vitem-check" />}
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
        <button
          className="cs-input"
          onClick={() => setView('synth')}
          title="打开合成工作台"
          aria-label="打开合成工作台"
        >
          <PenLine size={18} />
          <span className="cs-input-text">{text.length > 60 ? text.slice(0, 60) + '…' : text || '写点什么，开始合成…'}</span>
          <span className="cs-input-chips">
            {chips.map((c) => <span key={c} className="cs-tag hl">{c}</span>)}
          </span>
        </button>
      </div>

      <div className="cs-out">
        <button id="cs-play" className={paused || !playing ? 'paused' : ''} disabled={!hasAudio && !playing}
          onClick={playing || paused ? togglePlay : replay} aria-label="播放已合成语音" title="播放已合成语音">
          {playing && !paused ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <div className="cs-wave" aria-hidden="true">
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
        {generating && <span className="cs-gen-badge">{(genProgress * 100).toFixed(0)}%</span>}
        <button className="cs-iconbtn" onClick={downloadWav} disabled={!hasAudio} aria-label="下载 WAV" title="下载 WAV"><Download size={20} /></button>
        <button className="cs-iconbtn" onClick={() => setHistoryOpen(true)} aria-label="历史队列" title="历史队列"><HistoryIcon size={20} /></button>
      </div>

      {view !== 'synth' && (
        <button
          className={`cs-gen ${generating ? 'stop' : ''}`}
          disabled={!canGenerate}
          onClick={() => void generate()}
          aria-label={generating ? '停止合成' : '开始合成'}
          title={generating ? '停止合成' : serverOnline ? '开始合成' : '后端未连接'}
        >
          {generating && (
            <svg className="cs-ring" viewBox="0 0 66 66" aria-hidden="true">
              <circle className="cs-ring-track" cx="33" cy="33" r="31" />
              <circle
                className="cs-ring-fill" cx="33" cy="33" r="31"
                strokeDashoffset={194 - 194 * genProgress}
              />
            </svg>
          )}
          {generating ? <span className="sq" /> : <AudioWaveform size={24} />}
        </button>
      )}
    </div>
  );
}
