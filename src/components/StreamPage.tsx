import { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform, Loader2, Play, Square, Globe, KeyRound, Boxes, Gauge, Copy, RefreshCw, Wand2, ChevronDown, History, Check, Activity,
} from 'lucide-react';
import { useStudio } from '../store';
import * as api from '../api';
import type { ServiceConfig } from '../api';

const SAMPLE_RATE = 24000;

const GEN_DEFAULTS = {
  stream: true, speed: 1.0, top_k: 25, flow_steps: 10,
  max_ratio: 20, min_ratio: 2, sent_min_len: 18, text_frontend: true,
};

type SecId = 'api' | 'auth' | 'service' | 'params' | 'examples' | 'testrun' | 'metrics' | 'log';

const ALL_IDS: SecId[] = ['testrun', 'params', 'api', 'auth', 'service', 'examples', 'metrics', 'log'];
const LAYOUT_KEY = 'cosy-stream-layout-v3';
const MIN_COL_W = 460;   // px, below this reduce column count
const MAX_COLS = 3;

function loadOrder(): SecId[] {
  let saved: SecId[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '[]');
    if (Array.isArray(raw)) saved = raw.filter((x): x is SecId => typeof x === 'string' && ALL_IDS.includes(x as SecId));
  } catch { /* default */ }
  // self-heal: dedupe + append anything missing (also migrates the v2 key, whose
  // default order put the API endpoints first and the actual synthesis last)
  const seen = new Set<SecId>();
  const out: SecId[] = [];
  for (const id of saved) {
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  for (const id of ALL_IDS) {
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

function distribute(order: SecId[], colCount: number): SecId[][] {
  const cols: SecId[][] = Array.from({ length: colCount }, () => []);
  order.forEach((id, i) => cols[i % colCount].push(id));
  return cols;
}

/** M3 switch: 52×32 track, 16px handle that grows to 24px with a check mark. */
export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange(v: boolean): void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`cs-switch ${on ? 'on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span className="cs-switch-knob">{on && <Check size={14} strokeWidth={3} />}</span>
    </button>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="st-field">
      <label>{label}{hint && <em>{hint}</em>}</label>
      {children}
    </div>
  );
}

function StSec({ id, icon: Icon, title, note, extra, open, onToggle, draggable, dragProps, children }: {
  id: string;
  icon: typeof Globe;
  title: string;
  note?: string;
  extra?: React.ReactNode;
  open: boolean;
  onToggle(): void;
  draggable: boolean;
  dragProps: React.HTMLAttributes<HTMLElement>;
  children: React.ReactNode;
}) {
  return (
    <section
      id={`st-sec-${id}`}
      className={`st-sec ${open ? '' : 'collapsed'} ${draggable ? 'reorderable' : ''}`}
      draggable={draggable}
      {...(draggable ? dragProps : {})}
    >
      <div className="st-sec-head" role="button" aria-expanded={open} onClick={() => onToggle()}>
        <Icon size={20} /><span>{title}</span>
        {note && <em className="st-sec-em">{note}</em>}
        {extra}
        <ChevronDown size={20} className="st-sec-chevron" />
      </div>
      {open && <div className="st-sec-body">{children}</div>}
    </section>
  );
}

async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); } catch { /* clipboard unavailable */ }
}

export function StreamPage() {
  const {
    text, setText, status, generate, cancelGenerate, lastMetrics,
    serviceConfig, setServiceConfig, localApiKey, setLocalApiKey,
    voices, currentVoiceId, selectVoice,
    models, health, modelSwitching, switchModel, serverOnline,
  } = useStudio();

  const [synthLog, setSynthLog] = useState<api.SynthLogEntry[]>([]);
  useEffect(() => {
    const poll = () => { void api.getSynthLog().then(setSynthLog).catch(() => { /* offline */ }); };
    poll();
    const t = setInterval(poll, 3000);
    return () => clearInterval(t);
  }, []);

  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restartHint, setRestartHint] = useState(false);
  const [editPort, setEditPort] = useState<string>('');
  const [copied, setCopied] = useState<string>('');

  const [reorderMode, setReorderMode] = useState(false);
  const [order, setOrder] = useState<SecId[]>(loadOrder);
  const [, setDroppingId] = useState<SecId | null>(null);
  const [colCount, setColCount] = useState(2);
  const flowRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ idx: number; id: SecId } | null>(null);

  // adaptive column count: each column stays within ~400-700px
  useEffect(() => {
    const el = flowRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const n = Math.max(1, Math.min(MAX_COLS, Math.floor(el.clientWidth / MIN_COL_W)));
      setColCount(n);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const generating = status === 'generating';
  const playing = status === 'playing';
  const cfg = serviceConfig;
  const gd = cfg?.gen_defaults;
  const voice = voices.find((v) => v.id === currentVoiceId);

  const serviceEnabled = cfg?.tts_enabled ?? true;

  const effectivePort = cfg?.port ?? 51701;
  const configuredPort = cfg?.configured_port ?? effectivePort;
  const portDirty = editPort !== '' && Number(editPort) !== configuredPort;

  const persistOrder = (next: SecId[]) => {
    setOrder(next);
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
  };

  // from/to are insertion indices in the flat pre-move array
  const moveTo = (from: number, to: number) => {
    const next = [...order];
    const [id] = next.splice(from, 1);
    next.splice(from < to ? to - 1 : to, 0, id);
    persistOrder(next);
  };

  const clearDropHighlights = () => {
    document.querySelectorAll('#app .st-sec.dropping').forEach((x) => x.classList.remove('dropping'));
    document.querySelectorAll('#app .st-sec.drop-before').forEach((x) => x.classList.remove('drop-before'));
  };

  const dropOnCard = (flatIdx: number, e: React.DragEvent) => {
    e.preventDefault();
    clearDropHighlights();
    if (!dragRef.current) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const before = e.clientY < rect.top + rect.height / 2;
    moveTo(dragRef.current.idx, before ? flatIdx : flatIdx + 1);
    dragRef.current = null;
  };

  const patch = async (p: {
    tts_enabled?: boolean;
    listen?: 'local' | 'lan'; port?: number; api_key?: string;
    auth_enabled?: boolean; default_voice_id?: string;
    gen_defaults?: ServiceConfig['gen_defaults'];
  }) => {
    setSaving(true);
    const before = cfg?.listen;
    await setServiceConfig(p);
    const after = useStudio.getState().serviceConfig;
    if (before && after && before !== after.listen) setRestartHint(true);
    setSaving(false);
  };

  const patchGd = (k: string, v: number | boolean) => {
    if (!gd) return;
    void patch({ gen_defaults: { ...gd, [k]: v } as typeof gd });
  };

  const patchGdAll = (values: typeof GEN_DEFAULTS) => {
    void patch({ gen_defaults: { ...values } });
  };

  const genKey = () => {
    const arr = new Uint8Array(24);
    crypto.getRandomValues(arr);
    const key = 'sk-cosy-' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    setLocalApiKey(key);
    void patch({ api_key: key, auth_enabled: true });
  };

  const copyWithFeedback = (id: string, text: string) => {
    void copy(text);
    setCopied(id);
    setTimeout(() => setCopied((c) => (c === id ? '' : c)), 1600);
  };

  const apiUrl = cfg?.urls.lan || cfg?.urls.local || '';
  const authLine = cfg?.auth_enabled
    ? ` -H "Authorization: Bearer ${localApiKey || '<你的Key>'}"`
    : '';
  const curlExample = `curl -X POST "${apiUrl}/api/tts?voice_id=${currentVoiceId}&text=你好世界"${authLine} -o out.wav`;
  const wsExample = cfg?.auth_enabled
    ? `ws://${apiUrl.replace(/^https?:\/\//, '')}/api/ws?token=${localApiKey || '<你的Key>'}`
    : `ws://${apiUrl.replace(/^https?:\/\//, '')}/api/ws`;

  const startGenerate = () => (generating ? cancelGenerate() : void generate());

  // ---------- section bodies ----------
  const testrunBody = (
    <>
      <div className="st-field">
        <label>试跑音色<em>当前：{voice ? `${voice.name} · ${voice.tags.join(' · ')}` : '—'}</em></label>
        <div className="st-row">
          <select value={currentVoiceId} onChange={(e) => selectVoice(e.target.value)} aria-label="试跑音色">
            {voices.map((v) => (
              <option key={v.id} value={v.id}>{v.name} · {v.tags.join('/')}</option>
            ))}
          </select>
        </div>
      </div>
      <textarea
        className="st-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder="输入要合成的内容…"
        aria-label="试跑文本"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) startGenerate(); }}
      />
      <button
        className={`st-generate ${generating ? 'stop' : ''}`}
        disabled={!serverOnline || (!text.trim() && !generating)}
        onClick={startGenerate}
      >
        {generating ? <><Square size={18} />停止生成</> : <><AudioWaveform size={18} />开始合成</>}
      </button>
      <p className="st-hint">
        {generating ? '正在按服务默认参数逐句生成…' : playing ? '播放中，见底部播放栏。' : '用当前服务配置试跑一次合成。Ctrl + Enter 也可以触发。'}
      </p>
    </>
  );

  const paramsBody = gd && (
    <>
      <div className="st-params-grid">
        <Field label={`语速 ${gd.speed.toFixed(2)}×`} hint="0.5 – 2.0">
          <input type="range" min={0.5} max={2} step={0.05} value={gd.speed} aria-label="语速"
            onChange={(e) => patchGd('speed', Number(e.target.value))} />
        </Field>
        <Field label={`推理步数 ${gd.flow_steps}`} hint="流匹配解码步数，默认 10">
          <input type="range" min={4} max={20} step={1} value={gd.flow_steps} aria-label="推理步数"
            onChange={(e) => patchGd('flow_steps', Number(e.target.value))} />
        </Field>
        <Field label={`采样 Top-K ${gd.top_k}`} hint="LLM token 采样范围">
          <input type="range" min={1} max={100} step={1} value={gd.top_k} aria-label="采样 Top-K"
            onChange={(e) => patchGd('top_k', Number(e.target.value))} />
        </Field>
        <Field label={`切分长度 ${gd.sent_min_len} 字`} hint="越小首包越快">
          <input type="range" min={6} max={60} step={2} value={gd.sent_min_len} aria-label="切分长度"
            onChange={(e) => patchGd('sent_min_len', Number(e.target.value))} />
        </Field>
        <Field label={`长度上限 ${gd.max_ratio}×`} hint="语音/文本 token 最大比">
          <input type="range" min={5} max={40} step={1} value={gd.max_ratio} aria-label="长度上限"
            onChange={(e) => patchGd('max_ratio', Number(e.target.value))} />
        </Field>
        <Field label={`长度下限 ${gd.min_ratio}×`} hint="最小比">
          <input type="range" min={1} max={10} step={1} value={gd.min_ratio} aria-label="长度下限"
            onChange={(e) => patchGd('min_ratio', Number(e.target.value))} />
        </Field>
      </div>
      <div className="st-row" style={{ marginTop: 12 }}>
        <Switch on={gd.stream} onChange={(v) => patchGd('stream', v)} label="流式输出" />
        <span className="st-switch-label">流式输出 · {gd.stream ? '逐句边生成边推送' : '整段一次返回'}</span>
      </div>
      <div className="st-row" style={{ marginTop: 12 }}>
        <Switch on={gd.text_frontend} onChange={(v) => patchGd('text_frontend', v)} label="文本正则化" />
        <span className="st-switch-label">文本正则化 · 数字/符号自动转读法</span>
      </div>
    </>
  );

  const apiBody = (
    <>
      <Field label="本机地址" hint="供本机其他应用调用">
        <div className="st-row">
          <input readOnly value={cfg?.urls.local || ''} />
          <button className="cs-ghost sm" onClick={() => copyWithFeedback('local', cfg?.urls.local || '')}>
            {copied === 'local' ? <><Check size={18} />已复制</> : <><Copy size={18} />复制</>}
          </button>
        </div>
      </Field>
      <Field label="局域网地址" hint={cfg?.listen === 'lan' ? `局域网设备可经 ${cfg.urls.lan_ip} 访问` : '开启局域网监听后可用'}>
        <div className="st-row">
          <input readOnly value={cfg?.urls.lan || '（未开启）'} className={cfg?.urls.lan ? '' : 'placeholder'} />
          {cfg?.urls.lan && (
            <button className="cs-ghost sm" onClick={() => copyWithFeedback('lan', cfg.urls.lan!)}>
              {copied === 'lan' ? <><Check size={18} />已复制</> : <><Copy size={18} />复制</>}
            </button>
          )}
        </div>
      </Field>
      <Field label="服务端口" hint="修改后需重启应用生效（1024 - 65535）">
        <div className="st-row">
          <input
            type="number" min={1024} max={65535} aria-label="服务端口"
            value={editPort !== '' ? editPort : String(configuredPort)}
            onChange={(e) => setEditPort(e.target.value)}
          />
          <button
            className="cs-ghost sm"
            disabled={!portDirty || saving}
            onClick={async () => { await patch({ port: Number(editPort) }); setEditPort(''); }}
          >
            保存端口
          </button>
        </div>
        {(portDirty || restartHint || (cfg?.restart_required && configuredPort !== effectivePort)) && (
          <span className="st-test fail">端口已保存，重启应用后生效</span>
        )}
      </Field>
      <div className="st-row">
        <Switch
          on={cfg?.listen === 'lan'}
          disabled={saving}
          label="开放局域网监听"
          onChange={(v) => void patch({ listen: v ? 'lan' : 'local' })}
        />
        <span className="st-switch-label">
          监听范围 · {cfg?.listen === 'lan' ? '本机 + 局域网（0.0.0.0）' : '仅本机（127.0.0.1）'}
        </span>
      </div>
      {restartHint && <p className="st-test fail">监听范围已保存，重启应用后生效</p>}
    </>
  );

  const authBody = (
    <>
      <div className="st-row">
        <Switch
          on={!!cfg?.auth_enabled}
          disabled={saving}
          label="启用 API Key"
          onChange={(v) => void patch({ auth_enabled: v })}
        />
        <span className="st-switch-label">
          启用 API Key · {cfg?.auth_enabled ? '所有接口须携带 Bearer Key' : '接口当前对所有人开放'}
        </span>
      </div>
      <Field label="API Key" hint="公网暴露时务必启用；Key 只在服务端与本地保存，请妥善保管">
        <div className="st-row st-key-input">
          <input
            type={showKey ? 'text' : 'password'}
            value={localApiKey}
            onChange={(e) => setLocalApiKey(e.target.value)}
            onBlur={() => void patch({ api_key: localApiKey })}
            placeholder="未设置（启用鉴权前请先填写或生成）"
            aria-label="API Key"
          />
          <button className="cs-ghost sm" onClick={() => setShowKey(!showKey)}>{showKey ? '隐藏' : '显示'}</button>
          <button className="cs-tonal sm" onClick={genKey}><Wand2 size={18} />生成随机 Key</button>
        </div>
      </Field>
    </>
  );

  const serviceBody = (
    <>
      <Field label="模型名称" hint="全局 LLM 权重">
        <div className="st-row">
          <select value={health?.model || ''} disabled={modelSwitching} aria-label="模型名称"
            onChange={(e) => void switchModel(e.target.value)}>
            {models.filter((m) => m.size_gb > 0).map((m) => (
              <option key={m.id} value={m.id}>{m.label}（{m.size_gb} GB）</option>
            ))}
          </select>
          {modelSwitching && <Loader2 size={18} className="spin" />}
        </div>
      </Field>
      <Field label="默认音色" hint="客户端未指定 voice_id 时使用">
        <div className="st-row">
          <select
            value={cfg?.default_voice_id || ''}
            aria-label="默认音色"
            onChange={(e) => void patch({ default_voice_id: e.target.value })}
          >
            <option value="">（跟随本应用当前音色）</option>
            {voices.map((v) => (
              <option key={v.id} value={v.id}>{v.name} · {v.tags.join('/')}</option>
            ))}
          </select>
        </div>
      </Field>
    </>
  );

  const examplesBody = (
    <>
      <Field label="HTTP · 非流式" hint="返回 WAV">
        <pre className="st-code">{curlExample}</pre>
      </Field>
      <Field label="WebSocket · 流式" hint="发 JSON {type:'tts', voice_id, text}，收二进制 PCM 24kHz + done 事件">
        <pre className="st-code">{wsExample}</pre>
      </Field>
      <button className="cs-ghost sm" onClick={() => copyWithFeedback('ex', curlExample + '\n' + wsExample)}>
        {copied === 'ex' ? <><Check size={18} />已复制</> : <><Copy size={18} />复制示例</>}
      </button>
    </>
  );

  const logBody = (
    <div className="st-log">
      {synthLog.length === 0 && <div className="empty-tip">暂无合成请求，外部调用或本机试跑后显示在这里</div>}
      {synthLog.map((e) => (
        <div key={e.id} className={`st-log-item ${e.source}`}>
          <span className="st-log-src">{e.source === 'external' ? `外部 ${e.ip}` : '本机'}</span>
          <span className="st-log-main">
            <b>{e.voice}</b>
            <span>{e.text}</span>
          </span>
          <span className="st-log-stat">
            {e.ok === null ? <em className="run">进行中</em>
              : e.ok ? <em>已完成{e.duration != null ? ` · ${e.duration}s` : ''}</em>
              : <em className="fail">失败</em>}
            <i>{new Date(e.ts * 1000).toLocaleTimeString('zh-CN', { hour12: false })}</i>
          </span>
        </div>
      ))}
    </div>
  );

  const metricsBody = (
    <div className="st-metrics">
      <div className="st-metric"><span>首包延迟</span><b>{lastMetrics ? `${lastMetrics.first_ms} ms` : '—'}</b></div>
      <div className="st-metric"><span>总耗时</span><b>{lastMetrics ? `${(lastMetrics.total_ms / 1000).toFixed(1)} s` : '—'}</b></div>
      <div className="st-metric"><span>音频时长</span><b>{lastMetrics ? `${lastMetrics.duration} s` : '—'}</b></div>
      <div className="st-metric"><span>RTF</span><b>{lastMetrics?.rtf != null ? lastMetrics.rtf.toFixed(2) : '—'}</b></div>
    </div>
  );

  const bodies: Record<SecId, { icon: typeof Globe; title: string; note?: string; extra?: React.ReactNode; body: React.ReactNode }> = {
    testrun: { icon: AudioWaveform, title: '本地试跑', note: '用当前配置合成一句', body: testrunBody },
    params: {
      icon: Gauge, title: '合成默认参数', note: '客户端未传参时生效',
      extra: (
        <button className="cs-ghost sm" onClick={(e) => { e.stopPropagation(); patchGdAll(GEN_DEFAULTS); }}>
          <RefreshCw size={18} />恢复默认
        </button>
      ),
      body: paramsBody,
    },
    api: { icon: Globe, title: 'API 入口', body: apiBody },
    auth: { icon: KeyRound, title: 'API 鉴权', body: authBody },
    service: { icon: Boxes, title: '服务配置', body: serviceBody },
    examples: { icon: Play, title: '接入示例', body: examplesBody },
    metrics: { icon: Activity, title: '运行指标', body: metricsBody },
    log: { icon: History, title: '合成记录', body: logBody },
  };

  const [openSecs, setOpenSecs] = useState<Record<string, boolean>>({});
  const toggleSec = (id: string) => setOpenSecs((m) => ({ ...m, [id]: !(m[id] ?? true) }));

  const card = (id: SecId, flatIdx: number) => {
    const meta = bodies[id];
    return (
      <StSec
        key={id}
        id={id}
        icon={meta.icon}
        title={meta.title}
        note={meta.note}
        extra={meta.extra}
        open={openSecs[id] ?? true}
        onToggle={() => toggleSec(id)}
        draggable={reorderMode}
        dragProps={{
          onDragStart: (e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', id);
            dragRef.current = { idx: flatIdx, id };
          },
          onDragOver: (e) => {
            e.preventDefault();
            if (!dragRef.current || dragRef.current.id === id) return;
            const el = e.currentTarget as HTMLElement;
            if (el.classList.contains('drop-before')) return;
            clearDropHighlights();
            el.classList.add('drop-before');
            setDroppingId(id);
          },
          onDrop: (e) => dropOnCard(flatIdx, e),
          onDragEnd: () => {
            clearDropHighlights();
            setDroppingId(null);
            dragRef.current = null;
          },
        }}
      >
        {meta.body}
      </StSec>
    );
  };

  return (
    <div className="st-wrap">
      <div className="st-head-row">
        <h1 className="cs-h1">流式合成服务</h1>
        <div className="st-reorder-ctl" title="开启后可拖动卡片调整顺序（自动保存）。点击标题可折叠卡片。">
          <span>整理布局</span>
          <Switch on={reorderMode} onChange={setReorderMode} label="整理布局" />
        </div>
      </div>
      <p className="st-page-sub">本应用即 TTS 服务端：本机其他应用、局域网设备或公网客户端都可以通过下面的接口调用。先在「本地试跑」里试一句，再把接口交给别的程序。</p>

      <div className={`st-master ${serviceEnabled ? 'running' : 'stopped'}`}>
        <span className={`st-master-dot ${serviceEnabled ? 'ok' : 'off'}`} />
        <div className="st-master-txt">
          <b>对外合成服务</b>
          <span>{serviceEnabled
            ? (serverOnline ? '运行中 · 正在接受本机与外部请求' : '已启用 · 等待后端连接…')
            : '已停用 · 所有合成请求都会被拒绝'}</span>
        </div>
        <Switch on={serviceEnabled} disabled={saving} onChange={(v) => void patch({ tts_enabled: v })} label="对外合成服务" />
      </div>

      <div className="st-flow" ref={flowRef} style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}>
        {Array.from({ length: colCount }, (_, ci) => (
          <div className="st-flow-col" key={ci}>
            {distribute(order, colCount)[ci].map((id) => {
              const flatIdx = order.indexOf(id);
              return card(id, flatIdx);
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
