import { useEffect, useState } from 'react';
import { Loader2, HardDrive, Timer, Zap, MemoryStick, Cpu, Gauge, MonitorCog, PackageCheck } from 'lucide-react';
import * as api from '../api';
import { useStudio } from '../store';
import { Switch } from './StreamPage';
import type { KeepMode, DevicePref } from '../api';

const MODES: { id: KeepMode; title: string; desc: string; icon: typeof Zap }[] = [
  { id: 'always', title: '常驻显存', desc: '模型始终加载在显存中，响应最快（约 9 GB 显存）', icon: Zap },
  { id: 'idle', title: '闲置 5 分钟后卸载', desc: '使用后保留 5 分钟，之后自动释放显存，再次合成需短暂上载', icon: Timer },
  { id: 'on_use', title: '随用随加载', desc: '每次合成前上载、用完立即释放显存，空闲时占用最低', icon: HardDrive },
];

function SysRow({ label, value, dot }: { label: string; value: string; dot?: 'ok' | 'bad' }) {
  return (
    <div className="sys-row">
      <span>{label}</span>
      <b>
        {dot && <span className={`cs-dot ${dot === 'ok' ? 'cs-dot-ok' : 'cs-dot-bad'}`} style={{ marginRight: 7 }} />}
        {value || '—'}
      </b>
    </div>
  );
}

export function SettingsPage() {
  const {
    health, serverOnline,
    keepMode, setKeepMode, keepSaving, resident, refreshResidency,
    devicePref, setDevicePref, activeDevice, devices, deviceSaving,
    sysInfo, loadSystemInfo,
  } = useStudio();
  const [backendStatus, setBackendStatus] = useState<{ installed: boolean; dir: string; envKind: 'gpu' | 'cpu' | 'none'; envDir: string; gpuInstalled: boolean; cpuInstalled: boolean; gpuCompatible: boolean; cpuCompatible: boolean; autoLoad: boolean } | null>(null);
  const [backendBusy, setBackendBusy] = useState(false);
  const [backendMsg, setBackendMsg] = useState('');
  const [modelStatus, setModelStatus] = useState<{ found: boolean; dir: string } | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [modelMsg, setModelMsg] = useState('');

  const [installPct, setInstallPct] = useState<number | null>(null);
  useEffect(() => {
    void window.studio?.backend.status().then(setBackendStatus);
    void window.studio?.models.status().then(setModelStatus);
    window.studio?.backend.onInstallProgress((pct) => setInstallPct(pct));
  }, []);

  const gpuLabel = sysInfo?.gpus.length ? (sysInfo.rocm ? 'ROCm' : 'CUDA') : '';

  useEffect(() => {
    void loadSystemInfo();
    const t1 = setInterval(() => void refreshResidency(), 5000);
    const t2 = setInterval(() => void loadSystemInfo(), 5000);
    return () => { clearInterval(t1); clearInterval(t2); };
  }, [refreshResidency, loadSystemInfo]);

  const modelLabel = (id: string | undefined): string => {
    if (!id) return '—';
    if (id === 'llm.rl.pt') return 'CosyVoice3 · RL';
    if (id === 'llm.pt') return 'CosyVoice3 · Base';
    return id;
  };

  const DEVICE_DESC: Record<string, string> = {
    auto: '有 GPU 就用 GPU，没有则回退 CPU',
    cpu: '不依赖显卡，速度较慢（RTF 明显升高）',
  };

  return (
    <div className="settings-wrap">
      <h1 className="cs-h1">设置</h1>

      <div className="set-block">
        <div className="set-block-head">
          <MonitorCog size={16} />
          <div>
            <b>本机环境</b>
            <span>自动嗅探硬件与运行时信息</span>
          </div>
        </div>
        <div className="sys-grid">
          <SysRow label="后端服务" value={serverOnline ? 'FastAPI 已连接' : '未连接'} dot={serverOnline ? 'ok' : 'bad'} />
          <SysRow label="推理模型" value={modelLabel(health?.model)} />
          <SysRow label="操作系统" value={sysInfo?.os || ''} />
          <SysRow label="CPU" value={sysInfo ? `${sysInfo.cpu.name} · ${sysInfo.cpu.cores} 线程` : ''} />
          <SysRow label="内存" value={sysInfo ? `${sysInfo.ram_gb} GB` : ''} />
          <SysRow
            label={sysInfo && sysInfo.gpus.length > 1 ? `GPU（${sysInfo.gpus.length} 张）` : 'GPU'}
            value={sysInfo?.gpus.length
              ? sysInfo.gpus.map((g) => `${g.name}${sysInfo.gpus.length > 1 ? ` [${g.index}]` : ''}`).join('　')
              : '未检测到'}
          />
          <SysRow
            label="显存"
            value={sysInfo?.gpus.length
              ? sysInfo.gpus.map((g) =>
                  `${g.vram_used_gb >= 0 ? `${g.vram_used_gb} / ${g.vram_total_gb} GB` : `${g.vram_gb} GB`}` +
                  (g.util_pct >= 0 ? ` · ${g.util_pct}%` : '') +
                  (sysInfo.gpus.length > 1 ? ` [${g.index}]` : '')
                ).join('　') + (sysInfo.torch_alloc_gb > 0 ? `（本进程 ${sysInfo.torch_alloc_gb} GB）` : '')
              : '—'}
          />
          <SysRow label="显卡驱动" value={sysInfo?.driver || ''} />
          <SysRow label="CUDA" value={sysInfo ? (sysInfo.cuda_runtime ? `Runtime ${sysInfo.cuda_runtime}` : '未安装') : ''} />
          <SysRow label="ROCm" value={sysInfo ? (sysInfo.rocm ? `HIP ${sysInfo.rocm}` : '未安装') : ''} />
          <SysRow label="PyTorch" value={sysInfo ? `${sysInfo.pytorch}` : ''} />
          <SysRow label="onnxruntime" value={sysInfo?.onnxruntime || ''} />
        </div>
      </div>

      <div className="set-block">
        <div className="set-block-head">
          <PackageCheck size={16} />
          <div>
            <b>推理环境</b>
            <span>{backendStatus ? (backendStatus.installed
              ? (backendStatus.envKind === 'gpu' ? 'GPU 加速已启用 · ' + backendStatus.envDir
                : 'CPU 环境 · ' + backendStatus.envDir)
              : '未安装，请在下方安装推理环境包') : '检测中…'}</span>
          </div>
          {backendBusy && <Loader2 size={15} className="spin" style={{ marginLeft: 'auto' }} />}
        </div>
        <div className="st-env-grid">
          <div className="st-env-card">
            <div className="st-env-head"><b>GPU 推理环境</b><span className={`st-env-badge ${backendStatus?.gpuInstalled ? 'ok' : ''}`}>{backendStatus?.gpuInstalled ? '已安装' : '未安装'}</span></div>
            <p>CosyVoice_Env_GPU_*.7z · 约 2.3 GB · 含 CUDA 加速（需 N 卡）</p>
            {backendStatus && !backendStatus.gpuCompatible && (
              <p className="st-test fail" style={{ marginTop: 8 }}>推理环境与新版应用不兼容，请重新安装环境包</p>
            )}
            <button className="cs-ghost" disabled={backendBusy} onClick={async () => {
              setBackendBusy(true);
              if (backendStatus?.gpuInstalled) {
                const r = await window.studio?.backend.uninstall('gpu');
                setBackendMsg(r?.message || '完成');
                const st = await window.studio?.backend.status();
                if (st) setBackendStatus(st);
                setBackendBusy(false);
                return;
              }
              const pick = await window.studio?.backend.pickArchive('选择 GPU 推理环境包');
              if (!pick?.picked || !pick.path) { setBackendBusy(false); return; }
              const r = await window.studio?.backend.install(pick.path, 'gpu');
              setBackendMsg(r?.message || '完成');
              const st = await window.studio?.backend.status();
              if (st) setBackendStatus(st);
              setBackendBusy(false);
            }}>
              {backendStatus?.gpuInstalled ? '卸载' : '选择环境包并安装'}
            </button>
          </div>
          <div className="st-env-card">
            <div className="st-env-head"><b>CPU 推理环境</b><span className={`st-env-badge ${backendStatus?.cpuInstalled ? 'ok' : ''}`}>{backendStatus?.cpuInstalled ? '已安装' : '未安装'}</span></div>
            <p>CosyVoice_Env_CPU_*.7z · 约 1 GB · 无显卡也能跑，速度较慢</p>
            {backendStatus && !backendStatus.cpuCompatible && (
              <p className="st-test fail" style={{ marginTop: 8 }}>推理环境与新版应用不兼容，请重新安装环境包</p>
            )}
            <button className="cs-ghost" disabled={backendBusy} onClick={async () => {
              setBackendBusy(true);
              if (backendStatus?.cpuInstalled) {
                const r = await window.studio?.backend.uninstall('cpu');
                setBackendMsg(r?.message || '完成');
                const st = await window.studio?.backend.status();
                if (st) setBackendStatus(st);
                setBackendBusy(false);
                return;
              }
              const pick = await window.studio?.backend.pickArchive('选择 CPU 推理环境包');
              if (!pick?.picked || !pick.path) { setBackendBusy(false); return; }
              const r = await window.studio?.backend.install(pick.path, 'cpu');
              setBackendMsg(r?.message || '完成');
              const st = await window.studio?.backend.status();
              if (st) setBackendStatus(st);
              setBackendBusy(false);
            }}>
              {backendStatus?.cpuInstalled ? '卸载' : '选择环境包并安装'}
            </button>
          </div>
        </div>
        {backendMsg && <span className={backendMsg.includes('完成') ? 'st-test ok' : 'st-test'} style={{ marginTop: 10, display: 'inline-block' }}>{backendMsg}</span>}
        {backendBusy && installPct !== null && (
          <div className="st-progress" style={{ marginTop: 10 }}><div style={{ width: `${installPct}%` }} /></div>
        )}
        <div className="st-field" style={{ marginTop: 16, marginBottom: 0 }}>
          <label>打开软件自动加载模型<em>开启：启动后自动加载上次使用的模型；关闭：启动更快，需在右上角手动选择模型加载</em></label>
          <div className="st-row">
            <Switch on={backendStatus?.autoLoad ?? true} onChange={(v) => {
              setBackendStatus((st) => (st ? { ...st, autoLoad: v } : st));
              void api.postSettings({ auto_load: v });
            }} />
            <span className="st-switch-label">{(backendStatus?.autoLoad ?? true) ? '自动加载' : '手动加载'}</span>
          </div>
        </div>
      </div>

      <div className="set-blocks">
        <div className="set-block">
          <div className="set-block-head">
            <Cpu size={16} />
            <div>
              <b>推理设备</b>
              <span>当前生效：{activeDevice === 'cuda' ? `${gpuLabel} ${activeDevice}` : 'CPU'}</span>
            </div>
            {deviceSaving && <Loader2 size={15} className="spin" style={{ marginLeft: 'auto' }} />}
          </div>
          <div className="set-modes" role="radiogroup" aria-label="推理设备">
            {devices.map((d) => {
              const isCuda = d.id.startsWith('cuda');
              const desc = isCuda
                ? (d.available ? `${d.label}${d.name ? ' · ' + d.name : ''}（${sysInfo?.rocm ? 'ROCm' : 'CUDA'} 加速）` : '未检测到可用 GPU')
                : DEVICE_DESC[d.id] || '';
              return (
                <button
                  key={d.id}
                  role="radio"
                  aria-checked={devicePref === d.id}
                  className={`set-mode ${devicePref === d.id ? 'on' : ''}`}
                  disabled={deviceSaving || (isCuda && !d.available)}
                  onClick={() => void setDevicePref(d.id as DevicePref)}
                >
                  <span className="set-mode-icon"><Gauge size={17} /></span>
                  <span className="set-mode-txt">
                    <b>{isCuda ? (sysInfo?.rocm ? `ROCm${d.id.slice(4)}` : `GPU${d.id.slice(4)}`) : d.label}</b>
                    <span>{desc}</span>
                  </span>
                  <span className={`set-radio ${devicePref === d.id ? 'on' : ''}`} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <p className="set-note">
            {sysInfo?.rocm
              ? '当前为 ROCm 版 PyTorch，GPU 选项运行在 AMD 显卡上。'
              : 'AMD 显卡：Linux + ROCm 版 PyTorch 环境下，GPU 选项即走 ROCm；Windows 环境暂无官方 ROCm 轮子，AMD 显卡将以 CPU 模式运行。'}
          </p>
        </div>

        <div className="set-block">
          <div className="set-block-head">
            <MemoryStick size={16} />
            <div>
              <b>将模型保存在显存中</b>
              <span>选择显存占用策略 · 当前：{resident === 'cuda' ? '常驻显存' : '已释放（暂存内存）'}</span>
            </div>
            {keepSaving && <Loader2 size={15} className="spin" style={{ marginLeft: 'auto' }} />}
          </div>
          <div className="set-modes" role="radiogroup" aria-label="显存策略">
            {MODES.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={keepMode === m.id}
                className={`set-mode ${keepMode === m.id ? 'on' : ''}`}
                disabled={keepSaving || activeDevice === 'cpu'}
                onClick={() => void setKeepMode(m.id)}
              >
                <span className="set-mode-icon"><m.icon size={17} /></span>
                <span className="set-mode-txt">
                  <b>{m.title}</b>
                  <span>{m.desc}</span>
                </span>
                <span className={`set-radio ${keepMode === m.id ? 'on' : ''}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          {activeDevice === 'cpu' && <p className="set-note">当前为 CPU 推理，显存策略不生效。</p>}
        </div>

        <div className="set-block">
          <div className="set-block-head">
            <PackageCheck size={16} />
            <div>
              <b>模型文件</b>
              <span>{modelStatus ? (modelStatus.found ? `已就绪 · ${modelStatus.dir}` : '未找到，请安装模型包或手动放置') : '检测中…'}</span>
            </div>
            {modelBusy && <Loader2 size={15} className="spin" style={{ marginLeft: 'auto' }} />}
          </div>
          <div className="st-field" style={{ marginBottom: 0 }}>
            <label>安装模型包<em>选择 CosyVoice_Models_*.7z（Fun-CosyVoice3-0.5B，约 9 GB），自动解压到 %LOCALAPPDATA%\CosyVoiceStudio\models，完成后重启应用。也可手动放置到任意支持位置</em></label>
            <div className="st-row">
              <button className="cs-ghost" disabled={modelBusy} onClick={async () => {
                setModelBusy(true);
                const pick = await window.studio?.backend.pickArchive('选择模型包');
                if (!pick?.picked || !pick.path) { setModelBusy(false); return; }
                const r = await window.studio?.models.install(pick.path);
                setModelMsg(r?.message || '完成');
                const st = await window.studio?.models.status();
                if (st) setModelStatus(st);
                setModelBusy(false);
              }}>
                选择模型包并安装
              </button>
              {modelMsg && <span className={modelMsg.includes('完成') || modelMsg.includes('已存在') ? 'st-test ok' : 'st-test'} style={{ marginTop: 0 }}>{modelMsg}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
