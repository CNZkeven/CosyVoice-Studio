import { useRef } from 'react';
import {
  AudioWaveform, Play, Pause, Square, Download, Type, UserRound, Check, Server,
} from 'lucide-react';
import { useStudio } from '../store';
import { CoverArt, coverTint } from '../art';
import { INSTRUCT_CHIPS, TAG_INSERTS } from '../types';
import { HelpTip } from './HelpTip';

const BARS = 48;

const CHIP_GROUPS = [
  { id: 'd', label: '方言' },
  { id: 'e', label: '情绪' },
  { id: 's', label: '语速' },
] as const;

/**
 * 合成 — the composer as a page of its own.
 *
 * It used to be a pop-over sheet docked to the bottom bar, which meant the two
 * things you always need (which voice, which tone) were either outside the
 * sheet or crammed into one wrapping row. As a real destination it can show
 * the voice list, group the tone chips by kind, and keep the result next to
 * the text you just wrote.
 *
 * The docked bar keeps playback and a shortcut into this page.
 */
export function SynthPage() {
  const {
    voices, currentVoiceId, selectVoice,
    text, setText, chips, toggleChip,
    status, genProgress, generate, serverOnline,
    waveBars, liveBars, playedRatio, timeLabel, paused, hasAudio,
    togglePlay, replay, downloadWav, lastMetrics, setView,
  } = useStudio();

  const taRef = useRef<HTMLTextAreaElement>(null);
  const generating = status === 'generating';
  const playing = status === 'playing';
  const voice = voices.find((v) => v.id === currentVoiceId) || voices[0];
  const canGenerate = serverOnline && (text.trim().length > 0 || generating);
  const pct = Math.round(genProgress * 100);

  const insertTag = (tag: string) => {
    const el = taRef.current;
    const at = el && document.activeElement === el ? el.selectionStart : text.length;
    const next = text.slice(0, at) + tag + text.slice(at);
    setText(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(at + tag.length, at + tag.length);
    });
  };

  return (
    <div className="synth-wrap">
      <div className="cs-page-head">
        <h1 className="cs-h1">
          合成工作台
          <HelpTip
            label="合成工作台：查看说明"
            text="选一个音色，写下要说的内容，点「开始合成」即可。语气与插入标记会作为指令交给模型；同一组语气只能选一个。合成结果会立刻播放，同时存入合成历史。"
          />
        </h1>
      </div>

      <div className="synth-grid">
        {/* ---------- composer ---------- */}
        <section className="synth-card">
          <div className="synth-card-head">
            <span className="synth-card-icon"><Type size={18} /></span>
            <b>文本</b>
            <span className="synth-count">{text.length} 字</span>
          </div>

          <textarea
            ref={taRef}
            className="synth-textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void generate(); }}
            placeholder="输入或粘贴要合成的文字…"
            aria-label="合成文本"
            spellCheck={false}
          />

          <div className="synth-block">
            <div className="synth-block-head">
              <span>语气</span>
              <em>同一组只能选一个，可跨组组合</em>
            </div>
            {CHIP_GROUPS.map((g) => (
              <div className="synth-chip-row" key={g.id}>
                <span className="synth-chip-label">{g.label}</span>
                <div className="synth-chips">
                  {INSTRUCT_CHIPS.filter((c) => c.group === g.id).map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      className={`chip ${chips.includes(c.label) ? 'on' : ''}`}
                      aria-pressed={chips.includes(c.label)}
                      onClick={() => toggleChip(c.label, c.group)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="synth-block">
            <div className="synth-block-head">
              <span>插入</span>
              <em>在光标处插入停顿、笑声等标记</em>
            </div>
            <div className="synth-tags">
              {TAG_INSERTS.map((t) => (
                <button key={t.label} type="button" className="synth-tag" onClick={() => insertTag(t.tag)}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="synth-actions">
            <span className="synth-kbd">
              {generating
                ? `正在逐句生成 · ${pct}%`
                : text.trim()
                  ? 'Ctrl + Enter 立即合成'
                  : '先在上面写下要合成的文字'}
            </span>
            <button
              className={`cs-primary ${generating ? 'stop' : ''}`}
              disabled={!canGenerate}
              onClick={() => void generate()}
            >
              {generating ? <><Square size={18} />停止</> : <><AudioWaveform size={18} />开始合成</>}
            </button>
          </div>
        </section>

        {/* ---------- voice + result ---------- */}
        <div className="synth-aside">
          <section className="synth-card">
            <div className="synth-card-head">
              <span className="synth-card-icon"><UserRound size={18} /></span>
              <b>音色</b>
              <button className="cs-text sm synth-more" onClick={() => setView('square')}>
                声音广场
              </button>
            </div>
            <div className="synth-voices" role="listbox" aria-label="选择音色">
              {voices.map((v) => {
                const on = v.id === currentVoiceId;
                return (
                  <button
                    key={v.id}
                    role="option"
                    aria-selected={on}
                    className={`synth-voice ${on ? 'on' : ''}`}
                    onClick={() => selectVoice(v.id)}
                  >
                    <span className="synth-voice-cover" style={coverTint(v.hue)}>
                      <CoverArt name={v.name} hue={v.hue} kind={v.art} />
                    </span>
                    <span className="synth-voice-meta">
                      <b>{v.name}</b>
                      <span>{v.tags.join(' · ') || '自定义音色'}</span>
                    </span>
                    {on && <Check size={18} className="synth-voice-check" />}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="synth-card">
            <div className="synth-card-head">
              <span className="synth-card-icon"><AudioWaveform size={18} /></span>
              <b>本次结果</b>
              {voice && <span className="synth-count">{voice.name}</span>}
            </div>

            {generating ? (
              <div className="synth-progress">
                <div className="synth-prog-bar"><i style={{ width: `${pct}%` }} /></div>
                <span>已生成 {pct}%</span>
              </div>
            ) : hasAudio ? (
              <div className="synth-result">
                <div className="synth-result-row">
                  <button
                    className="synth-play"
                    onClick={playing || paused ? togglePlay : replay}
                    aria-label={playing && !paused ? '暂停' : '播放'}
                  >
                    {playing && !paused ? <Pause size={20} /> : <Play size={20} />}
                  </button>
                  <div className="cs-wave synth-wave" aria-hidden="true">
                    {waveBars.map((h, i) => {
                      let cls = '';
                      if (playing) cls = i / BARS <= playedRatio ? 'done' : '';
                      else if (hasAudio) cls = 'done';
                      return <i key={i} className={cls} style={{ height: `${Math.round(h * 100)}%` }} />;
                    })}
                  </div>
                  <button className="cs-iconbtn" onClick={downloadWav} aria-label="下载 WAV" title="下载 WAV">
                    <Download size={18} />
                  </button>
                </div>
                <div className="synth-result-meta">
                  <span>{timeLabel}</span>
                  {lastMetrics && <span>时长 {lastMetrics.duration.toFixed(1)} s</span>}
                  {lastMetrics?.rtf != null && <span>RTF {lastMetrics.rtf.toFixed(2)}</span>}
                </div>
              </div>
            ) : (
              <p className="synth-empty">
                还没有合成过。写好文字、选好音色，点「开始合成」，结果会出现在这里并存入历史。
              </p>
            )}
          </section>

          <button className="synth-service-link" onClick={() => setView('stream')}>
            <span className="synth-card-icon"><Server size={18} /></span>
            <span>
              <b>调整合成参数</b>
              <span>语速、推理步数等默认参数在「合成服务」页</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
