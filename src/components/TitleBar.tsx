import { useEffect, useRef, useState } from 'react';
import { AudioWaveform, Moon, Sun, Minus, Square, X, ChevronDown, Check, Loader2, Download } from 'lucide-react';
import { useStudio } from '../store';

const MODEL_DIR = 'pretrained_models/Fun-CosyVoice3-0.5B（放入 llm*.pt 即可）';

function modelShortLabel(id: string): string {
  if (id === 'llm.rl.pt') return 'RL';
  if (id === 'llm.pt') return 'Base';
  return id.replace(/^llm[._-]?/, '').replace(/\.(pt|pth|safetensors)$/, '');
}

export function TitleBar() {
  const {
    theme, toggleTheme, health, serverOnline, serverPhase, search, setSearch,
    models, modelSwitching, modelError, switchModel,
    devices, activeDevice,
  } = useStudio();
  const [maximized, setMaximized] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const backendLabel = devices.find((d) => d.id.startsWith('cuda'))?.label.split(' · ')[0] || 'GPU';
  const deviceText = activeDevice === 'cuda' ? `${backendLabel} 就绪` : 'CPU 就绪';

  useEffect(() => {
    window.studio?.win.onMaximized(setMaximized);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  const current = models.find((m) => m.id === health?.model);

  return (
    <div className="cs-titlebar">
      <div className="cs-brand">
        <span className="cs-logo"><AudioWaveform size={14} /></span>
        <b>CosyVoice</b><span className="cs-brand-sub">Studio</span>
      </div>
      <div className="cs-search">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索音色、历史文本…" aria-label="搜索" />
      </div>
      <div className="cs-title-right">
        <button className="cs-iconbtn" onClick={toggleTheme} aria-label="切换深浅模式">
          {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        <div className="cs-model-wrap" ref={menuRef}>
          <button
            className={`cs-model-pill ${modelSwitching ? 'switching' : ''}`}
            onClick={() => { useStudio.setState({ modelError: null }); setMenuOpen(!menuOpen); }}
            aria-haspopup="listbox" aria-expanded={menuOpen}
            title="切换推理模型"
          >
            {modelSwitching
              ? <><Loader2 size={12} className="spin" />切换中…</>
              : <>{current ? current.label : (health?.loaded === false ? '模型未加载' : modelShortLabel(health?.model || ''))} · CV3<ChevronDown size={12} /></>}
          </button>
          {menuOpen && (
            <div className="cs-model-menu" role="listbox" aria-label="模型选择">
              {health && !health.loaded && (
                <div className="cs-model-hint" style={{ color: 'var(--orange-deep)' }}>模型未加载：选择下方模型即自动加载</div>
              )}
              {models.map((m) => (
                <button
                  key={m.id} role="option" aria-selected={m.id === health?.model}
                  className={`cs-model-item ${m.id === health?.model ? 'active' : ''} ${m.size_gb === 0 ? 'missing' : ''}`}
                  disabled={modelSwitching || m.size_gb === 0}
                  onClick={() => { setMenuOpen(false); void switchModel(m.id); }}
                >
                  <span className="cs-model-item-name">
                    {m.label}
                    {m.size_gb > 0 && <em>{m.size_gb.toFixed(2)} GB</em>}
                  </span>
                  {m.id === health?.model && <Check size={14} />}
                </button>
              ))}
              {modelError && <div className="cs-model-error">{modelError}</div>}
              <div className="cs-model-hint">
                <Download size={12} />
                量化版等自定义权重：放入 {MODEL_DIR}
              </div>
            </div>
          )}
        </div>

        <span className={`cs-gpu ${!serverOnline && serverPhase === 'starting' ? 'booting' : ''}`}>
          <span className={`cs-dot ${serverOnline ? 'cs-dot-ok' : serverPhase === 'starting' ? 'cs-dot-warn' : 'cs-dot-bad'}`} />
          {serverOnline ? deviceText : serverPhase === 'starting' ? '后端启动中…' : '后端离线'}
        </span>
        <div className="cs-winbtns">
          <button className="cs-winbtn" onClick={() => window.studio?.win.minimize()} aria-label="最小化"><Minus size={14} /></button>
          <button className="cs-winbtn" onClick={() => window.studio?.win.maximize()} aria-label="最大化">
            {maximized ? <Minimize2Icon /> : <Square size={12} />}
          </button>
          <button className="cs-winbtn close" onClick={() => window.studio?.win.close()} aria-label="关闭"><X size={15} /></button>
        </div>
      </div>
    </div>
  );
}

function Minimize2Icon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <rect x="1.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 3.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
