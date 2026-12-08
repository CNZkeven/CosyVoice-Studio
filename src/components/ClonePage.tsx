import { useRef, useState } from 'react';
import { Upload, Mic, Square, Check } from 'lucide-react';
import { useStudio } from '../store';
import * as api from '../api';
import { toWavFile } from '../wav';

export function ClonePage() {
  const { refreshVoices, setView, selectVoice } = useStudio();
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const acceptFile = (f: File) => {
    setFile(f);
    setAudioUrl(URL.createObjectURL(f));
    setDuration(0);
    setStep(2);
    setError('');
  };

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => chunksRef.current.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        acceptFile(new File([blob], 'recording.webm', { type: 'audio/webm' }));
        stream.getTracks().forEach((t) => t.stop());
      };
      mediaRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError('无法访问麦克风，请检查系统权限');
    }
  };

  const stopRec = () => {
    mediaRef.current?.stop();
    setRecording(false);
  };

  const submit = async () => {
    if (!file || !promptText.trim()) { setError('请填写与音频一致的文本'); return; }
    if (duration > 0 && duration < 2) { setError('样本太短（不足 2 秒），请提供 3~30 秒的清晰人声'); return; }
    setBusy(true);
    setError('');
    try {
      // normalise to mono 24 kHz WAV in the renderer: clean machines have no
      // ffmpeg, and a browser recording is webm/opus
      let payload = file;
      setBusyText('正在转码音频…');
      try {
        payload = await toWavFile(file);
      } catch {
        /* exotic container the browser can't decode — let the server try */
      }
      setBusyText('正在入库…');
      const v = await api.cloneVoice(payload, promptText, name || '我的音色', tags);
      await refreshVoices();
      selectVoice(v.id);
      setStep(4);
    } catch (e) {
      setError(e instanceof Error ? e.message : '克隆失败');
    } finally {
      setBusy(false);
      setBusyText('');
    }
  };

  return (
    <div className="clone-wrap">
      <h1 className="cs-h1">克隆工作台</h1>
      <div className="clone-steps">
        {[1, 2, 3].map((s) => <span key={s} className={`clone-step ${step >= s ? 'on' : ''}`} />)}
      </div>

      <div className="clone-card">
        <h3>第一步 · 提供声音样本</h3>
        <p className="hint">上传 3~30 秒清晰人声，或直接录音。内容尽量自然、无背景噪音。</p>
        <div
          className="clone-drop"
          onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
          onDragLeave={(e) => e.currentTarget.classList.remove('over')}
          onDrop={(e) => {
            e.preventDefault();
            e.currentTarget.classList.remove('over');
            const f = e.dataTransfer.files[0];
            if (f) acceptFile(f);
          }}
        >
          <Upload />
          <div>{file ? file.name : '拖拽音频文件到此处，或'}</div>
          <div style={{ marginTop: 12, display: 'flex', gap: 12, justifyContent: 'center' }}>
            <label className="cs-ghost" style={{ cursor: 'pointer' }}>
              选择文件
              <input type="file" accept="audio/*" style={{ display: 'none' }}
                onChange={(e) => e.target.files?.[0] && acceptFile(e.target.files[0])} />
            </label>
            <button className={`rec-btn ${recording ? 'recording' : ''}`} onClick={recording ? stopRec : startRec}>
              {recording ? <><Square size={15} />停止录音</> : <><Mic size={15} />开始录音</>}
            </button>
          </div>
        </div>
        {audioUrl && (
          <audio className="clone-audio-preview" src={audioUrl} controls
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)} />
        )}
        {file && (
          <p className="hint" style={{ marginTop: 10 }}>
            已选择 {file.name}
            {duration > 0 && ` · ${duration.toFixed(1)} 秒`}
            {duration > 30 && ' · 超过 30 秒会被截断'}
          </p>
        )}
      </div>

      <div className="clone-grid">
      <div className="clone-card" style={{ opacity: step >= 2 ? 1 : 0.5, pointerEvents: step >= 2 ? 'auto' : 'none' }}>
        <h3>第二步 · 核对样本文本</h3>
        <p className="hint">输入与音频内容完全一致的文字（用于对齐声音特征）。</p>
        <div className="clone-field">
          <textarea value={promptText} onChange={(e) => setPromptText(e.target.value)}
            placeholder="例如：希望你以后能够做的比我还好呦。" />
        </div>
      </div>

      <div className="clone-card" style={{ opacity: step >= 2 ? 1 : 0.5, pointerEvents: step >= 2 ? 'auto' : 'none' }}>
        <h3>第三步 · 命名并入库</h3>
        <div className="clone-field">
          <label>音色名称</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：我的主播腔" />
        </div>
        <div className="clone-field">
          <label>标签（空格分隔，最多 4 个）</label>
          <input type="text" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="例如：中文 男 沉稳" />
        </div>
        {error && <p style={{ color: '#E8695A', fontSize: 13, marginBottom: 10 }}>{error}</p>}
        <div className="clone-actions">
          <button className="cs-primary" onClick={submit} disabled={busy || !file} style={{ opacity: busy ? 0.6 : 1 }}>
            <Check size={14} />{busy ? (busyText || '处理中…') : '完成克隆'}
          </button>
        </div>
        {step === 4 && <p style={{ color: '#4EB85C', fontSize: 13, marginTop: 12 }}>克隆完成！已设为当前音色，去声音广场看看吧。</p>}
      </div>
      </div>
    </div>
  );
}
