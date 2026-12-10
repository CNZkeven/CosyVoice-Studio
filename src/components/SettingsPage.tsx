import { useEffect, useState } from 'react';
import {
  Loader2, HardDrive, Timer, Zap, MemoryStick, Cpu, Gauge, MonitorCog, PackageCheck, Server, Boxes,
  CloudDownload,
} from 'lucide-react';
import * as api from '../api';
import { useStudio } from '../store';
import { Switch } from './StreamPage';
import type { KeepMode, DevicePref } from '../api';
import { checkArchiveName, type ArchiveCheck } from '../installGuard';
import { HelpTip } from './HelpTip';

const MODES: { id: KeepMode; title: string; desc: string; icon: typeof Zap }[] = [
  { id: 'always', title: '常驻显存', desc: '模型始终加载在显存中，响应最快（约 9 GB 显存）', icon: Zap },
  { id: 'idle', title: '闲置 5 分钟后卸载', desc: '使用后保留 5 分钟，之后自动释放显存，再次合成需短暂上载', icon: Timer },
  { id: 'on_use', title: '随用随加载', desc: '每次合成前上载、用完立即释放显存，空闲时占用最低', icon: HardDrive },
];

interface BackendDiag {
  running: boolean;
  port: number;
  lastError: string;
  logPath: string;
  logPrev: string;
  phase: 'starting' | 'ready' | 'stopped' | 'error';
  startedAt: number | null;
  hint: string;
  python: string;
  pythonExists: boolean;
  codeDir: string;
  envKind: 'gpu' | 'cpu' | 'none';
  envPath: string;
}

function SysRow({ label, value, dot }: { label: string; value: string; dot?: 'ok' | 'bad' | 'warn' }) {
  return (
    <div className="sys-row">
      <span>{label}</span>
      <b>
        {dot && <span className={`cs-dot ${dot === 'ok' ? 'cs-dot-ok' : dot === 'warn' ? 'cs-dot-warn' : 'cs-dot-bad'}`} style={{ marginRight: 7 }} />}
        {value || '—'}
      </b>
    </div>
  );
}

/**
 * 设置 — regrouped around what the user is trying to do, not around what the
 * backend happens to expose: 服务状态 → 推理性能 → 环境与模型 → 本机信息.
 * Every control sits in a card row with its own one-line explanation, which is
 * the M3 settings pattern (list item + supporting text + control).
 */
export function SettingsPage() {
  const {
    health, serverOnline, serverPhase, serverSince,
    keepMode, setKeepMode, keepSaving, resident, refreshResidency,
    devicePref, setDevicePref, activeDevice, devices, deviceSaving,
    engine, engines, engineSaving, setEngine, torchFp16, setTorchFp16, ovModelDir,
    sysInfo, loadSystemInfo,
    beginInstall, patchInstall, clearInstall, showDialog, reconnectBackend,
  } = useStudio();
  const [backendStatus, setBackendStatus] = useState<{ installed: boolean; dir: string; envKind: 'gpu' | 'cpu' | 'none'; envDir: string; gpuInstalled: boolean; cpuInstalled: boolean; cpuBundled: boolean; cpuDownloaded: boolean; gpuCompatible: boolean; cpuCompatible: boolean; autoLoad: boolean } | null>(null);
  const [backendBusy, setBackendBusy] = useState(false);
  const [backendMsg, setBackendMsg] = useState('');
  const [modelStatus, setModelStatus] = useState<{ found: boolean; dir: string } | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [modelMsg, setModelMsg] = useState('');
  const [diag, setDiag] = useState<BackendDiag | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [tick, setTick] = useState(0);

  // OpenVINO graphs are a separate 2.7 GB download, offered right where the
  // engine is picked — making the user hunt for it in the wizard would be worse.
  const [ovBusy, setOvBusy] = useState(false);
  const [ovProg, setOvProg] = useState<import('../types').DlProgress | null>(null);
  const [ovMsg, setOvMsg] = useState('');
  useEffect(() => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl) return;
    b.dl.onProgress((p) => { if (p.job === 'ov') setOvProg(p); });
  }, []);
  const startOv = async () => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl || ovBusy) return;
    setOvBusy(true);
    setOvMsg('');
    const r = await b.dl.start('ov');
    setOvBusy(false);
    if (!r.ok) setOvMsg(r.message || '下载失败');
    else {
      setOvProg(null);
      await refreshResidency();
    }
  };
  const needsOv = engines.some((e) => e.id !== 'torch' && !e.available && e.reason.includes('OpenVINO 模型'));

  // The GPU env archive lives in the same ModelScope model repo as the weights.
  // dl.start('env-gpu') downloads it and then runs the exact same extract /
  // install path as a hand-picked archive, so the install overlay keeps
  // working — only the download phase needs its own progress feed here.
  useEffect(() => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl) return;
    b.dl.onProgress((p) => {
      if (p.job !== 'env-gpu') return;
      const st = useStudio.getState();
      if (!st.installJob || st.installJob.kind !== 'env-gpu') return;
      if (p.phase === 'download' || p.phase === 'listing' || p.phase === 'verify') {
        const speed = p.speed > 0 ? ` · ${(p.speed / 1048576).toFixed(1)} MB/s` : '';
        st.patchInstall({ percent: Math.max(2, Math.round(p.percent)), stage: `下载中 ${Math.round(p.percent)}%${speed}` });
      }
    });
  }, []);

  const downloadEnvGpu = async () => {
    const b = typeof window !== 'undefined' ? window.studio : undefined;
    if (!b?.dl || backendBusy) return;
    setBackendBusy(true);
    setBackendMsg('');
    beginInstall({ kind: 'env-gpu', title: '正在下载 GPU 推理环境', subtitle: 'CosyVoice_Env_GPU.7z · 约 2.3 GB · 来自 ModelScope' });
    const r = await b.dl.start('env-gpu');
    if (!r.ok) {
      clearInstall();
      setBackendBusy(false);
      showDialog({ tone: 'error', title: 'GPU 环境包下载失败', message: r.message || '未知错误' });
      return;
    }
    patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
    const ok = await reconnectBackend();
    clearInstall();
    const st = await b.backend.status();
    if (st) setBackendStatus(st);
    setBackendMsg(ok ? 'GPU 推理环境安装完成，后端已连接' : 'GPU 推理环境安装完成');
    showDialog({
      tone: ok ? 'ok' : 'warn',
      title: ok ? '安装完成' : '安装完成，但后端未连接',
      message: ok
        ? 'GPU 推理环境已就绪，后端服务已自动启动并连接成功。建议重启应用让全部设置彻底生效。'
        : 'GPU 推理环境已安装，但后端没能自动连接。请重启应用，然后到设置页确认环境状态。',
      restart: true,
      cancelLabel: '稍后',
    });
    setBackendBusy(false);
  };

  // 1 s heartbeat only while the backend is booting, so "已等待 12s" is real
  useEffect(() => {
    if (serverOnline || serverPhase !== 'starting') return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [serverOnline, serverPhase]);

  const booting = !serverOnline && serverPhase === 'starting';
  const bootSecs = booting && serverSince ? Math.max(0, Math.round((Date.now() - serverSince) / 1000)) : 0;
  void tick;

  const refreshDiag = async () => {
    try { setDiag(await window.studio?.backend.diagnostics() ?? null); } catch { /* browser build */ }
  };

  useEffect(() => {
    void window.studio?.backend.status().then(setBackendStatus);
    void window.studio?.models.status().then(setModelStatus);
    void refreshDiag();
  }, []);

  // While the service is down, keep the failure reason fresh — the whole point
  // is that "未连接" alone tells the user nothing.
  useEffect(() => {
    if (serverOnline) return;
    const t = setInterval(() => { void refreshDiag(); }, 4000);
    return () => clearInterval(t);
  }, [serverOnline]);

  // Non-standard file names still install, but only after an explicit confirm.
  const confirmNonStandard = (check: ArchiveCheck): Promise<boolean> => new Promise((resolve) => {
    showDialog({
      tone: 'warn',
      title: '安装包名称不符合规范',
      message: `当前文件：${check.name}\n官方命名：${check.expected}\n\n该文件不像是本应用发布的安装包，继续安装可能失败或解压出错误的结构。仍要继续吗？`,
      confirmLabel: '仍要安装',
      cancelLabel: '取消',
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });

  const installEnv = async (kind: 'gpu' | 'cpu') => {
    const label = kind === 'gpu' ? 'GPU 推理环境' : 'CPU 推理环境';
    setBackendBusy(true);
    setBackendMsg('');
    try {
      const pick = await window.studio?.backend.pickArchive(`选择 ${label}包`);
      if (!pick?.picked || !pick.path) return;
      const check = checkArchiveName(pick.path, kind === 'gpu' ? 'env-gpu' : 'env-cpu');
      if (!check.ok && !(await confirmNonStandard(check))) return;

      beginInstall({ kind: kind === 'gpu' ? 'env-gpu' : 'env-cpu', title: `正在安装 ${label}`, subtitle: check.name });
      const r = await window.studio?.backend.install(pick.path, kind);
      if (!r?.ok) {
        clearInstall();
        showDialog({ tone: 'error', title: `${label}安装失败`, message: r?.message || '未知错误' });
        return;
      }
      patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
      const ok = await reconnectBackend();
      clearInstall();
      const st = await window.studio?.backend.status();
      if (st) setBackendStatus(st);
      setBackendMsg(ok ? `${r.message}，后端已连接` : r.message);
      showDialog({
        tone: ok ? 'ok' : 'warn',
        title: ok ? '安装完成' : '安装完成，但后端未连接',
        message: ok
          ? `${label}已就绪，后端服务已自动启动并连接成功。建议重启应用让全部设置彻底生效。`
          : `${label}已安装，但后端没能自动连接。请重启应用，然后到设置页确认环境状态；若仍失败，检查环境包是否完整。`,
        restart: true,
        cancelLabel: '稍后',
      });
    } finally {
      setBackendBusy(false);
    }
  };

  const uninstallEnv = async (kind: 'gpu' | 'cpu') => {
    const label = kind === 'gpu' ? 'GPU 推理环境' : 'CPU 推理环境';
    setBackendBusy(true);
    setBackendMsg('');
    try {
      const r = await window.studio?.backend.uninstall(kind);
      setBackendMsg(r?.message || '完成');
      const st = await window.studio?.backend.status();
      if (st) setBackendStatus(st);
      showDialog({ tone: 'ok', title: '已卸载', message: `${label}已移除。后端服务已停止，重新安装后可再次连接。` });
    } finally {
      setBackendBusy(false);
    }
  };

  const installModels = async () => {
    setModelBusy(true);
    setModelMsg('');
    try {
      const pick = await window.studio?.backend.pickArchive('选择模型包');
      if (!pick?.picked || !pick.path) return;
      const check = checkArchiveName(pick.path, 'models');
      if (!check.ok && !(await confirmNonStandard(check))) return;

      beginInstall({ kind: 'models', title: '正在安装模型包', subtitle: check.name });
      const r = await window.studio?.models.install(pick.path);
      if (!r?.ok) {
        clearInstall();
        showDialog({ tone: 'error', title: '模型包安装失败', message: r?.message || '未知错误' });
        return;
      }
      patchInstall({ percent: 100, phase: 'starting', stage: '正在启动后端服务…' });
      const ok = await reconnectBackend();
      clearInstall();
      const st = await window.studio?.models.status();
      if (st) setModelStatus(st);
      setModelMsg(r.message);
      showDialog({
        tone: ok ? 'ok' : 'warn',
        title: ok ? '模型安装完成' : '模型安装完成，但后端未连接',
        message: ok
          ? '模型文件已就绪，后端服务已自动连接。建议重启应用后再开始合成。'
          : '模型文件已就绪，但后端没能自动连接。请重启应用后在设置页确认模型与后端状态。',
        restart: true,
        cancelLabel: '稍后',
      });
    } finally {
      setModelBusy(false);
    }
  };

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
    cpu: '不依赖显卡，速度较慢',
  };

  return (
    <div className="settings-wrap">
      <div className="cs-page-head">
        <h1 className="cs-h1">
          设置
          <HelpTip
            label="设置：查看说明"
            text="后端状态、推理性能与环境安装都在这里。绝大多数选项保持默认即可；后端连不上时看第一组「推理服务」。"
          />
        </h1>
      </div>

      {/* ---------- 1. 服务状态 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><Server size={20} /></span>
          <div>
            <b>推理服务</b>
            <span>{serverOnline ? '后端已连接，可以正常合成' : booting ? '正在启动，通常需要 15–60 秒' : '后端没有运行'}</span>
          </div>
        </div>
        <div className="set-card">
          <div className="set-row">
            <div className="set-row-txt">
              <b>后端连接</b>
              <span>{serverOnline ? `FastAPI 已连接 · 端口 ${diag?.port ?? '—'}` : booting ? `启动中${bootSecs ? `，已等待 ${bootSecs}s` : '…'}` : '未连接'}</span>
            </div>
            <div className="set-row-ctl">
              <span className={`cs-dot ${serverOnline ? 'cs-dot-ok' : booting ? 'cs-dot-warn' : 'cs-dot-bad'}`} />
              <button className="cs-ghost sm" disabled={diagBusy} onClick={async () => {
                setDiagBusy(true);
                const ok = await reconnectBackend();
                await refreshDiag();
                setDiagBusy(false);
                if (!ok) setBackendMsg('后端仍未启动，请查看日志末尾的错误');
              }}>
                {diagBusy ? <><Loader2 size={18} className="spin" />正在重启…</> : '重启后端'}
              </button>
              <button className="cs-ghost sm" onClick={() => { void window.studio?.backend.openLog(); }}>打开日志</button>
            </div>
          </div>
          <div className="set-row">
            <div className="set-row-txt">
              <b>打开软件时自动加载模型</b>
              <span>{(backendStatus?.autoLoad ?? true) ? '启动后自动加载上次使用的模型' : '启动更快，需要在右上角手动选择模型'}</span>
            </div>
            <div className="set-row-ctl">
              <Switch on={backendStatus?.autoLoad ?? true} label="打开软件时自动加载模型" onChange={(v) => {
                setBackendStatus((st) => (st ? { ...st, autoLoad: v } : st));
                void api.postSettings({ auto_load: v });
              }} />
            </div>
          </div>

          {booting && (
            <div className="st-boot">
              <div className="st-boot-head">
                <b>后端正在启动</b>
                <span>首次启动要导入 PyTorch 并加载模型，通常需要 15–60 秒，请不要重复点击重启。</span>
              </div>
              <div className="st-boot-bar"><i style={{ animationDelay: '0s' }} /><i style={{ animationDelay: '0.16s' }} /><i style={{ animationDelay: '0.32s' }} /></div>
              <div className="st-diag-meta">
                <span>{diag?.hint || '正在初始化推理运行时…'}</span>
                <span>已等待 {bootSecs}s</span>
                <span>端口 {diag?.port ?? '—'}</span>
              </div>
            </div>
          )}

          {!serverOnline && !booting && (
            <div className="st-diag">
              <div className="st-diag-head">
                <b>后端启动失败</b>
                <span>环境已就绪，但推理进程没起来。下面是主进程捕获到的原因：</span>
              </div>
              <pre className="st-diag-err">{diag?.lastError || '尚未收到错误信息，可点「重启后端」再试一次。'}</pre>
              <div className="st-diag-meta">
                <span>环境：{diag?.envKind === 'none' ? '未检测到' : diag?.envKind === 'gpu' ? 'GPU' : 'CPU'}</span>
                <span>Python：{diag ? (diag.pythonExists ? '已就绪' : '缺失') : '—'}</span>
                <span>端口：{diag?.port ?? '—'}</span>
              </div>
              <div className="st-diag-actions">
                <button className="cs-primary" disabled={diagBusy} onClick={async () => {
                  setDiagBusy(true);
                  const ok = await reconnectBackend();
                  await refreshDiag();
                  setDiagBusy(false);
                  if (!ok) setBackendMsg('后端仍未启动，请查看日志末尾的错误');
                }}>
                  {diagBusy ? '正在重启…' : '重启后端'}
                </button>
                <button className="cs-ghost" onClick={() => { void window.studio?.backend.openLog(); }}>
                  打开日志
                </button>
                <button className="cs-ghost" onClick={() => { void window.studio?.backend.openLog('prev'); }}>
                  上次启动日志
                </button>
              </div>
            </div>
          )}
          {backendMsg && <div className="st-diag-meta" style={{ padding: '0 20px 16px' }}>{backendMsg}</div>}
        </div>
      </div>

      {/* ---------- 2. 推理性能 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><Gauge size={20} /></span>
          <div>
            <b>推理性能</b>
            <span>
              当前生效：{
                engine === 'torch'
                  ? (activeDevice === 'cuda' ? `${gpuLabel} ${activeDevice}` : 'CPU')
                  : (engines.find((e) => e.id === engine)?.label ?? engine)
              } · {engine !== 'torch' ? 'OpenVINO 图常驻内存' : resident === 'cuda' ? '模型常驻显存' : '模型已释放'}
            </span>
          </div>
          {(deviceSaving || keepSaving || engineSaving) && <Loader2 size={18} className="spin" style={{ marginLeft: 'auto' }} />}
        </div>
        <div className="set-card">
          <div className="set-sub">
            推理引擎 · 按你的硬件选择推理后端
            <HelpTip
              label="推理引擎：查看说明"
              text="PyTorch 在有独显（N 卡 / 部分 A 卡）时自动用独显加速，速度最快；OpenVINO 改用核显或 CPU，不占用独显——打游戏时推荐。OpenVINO 需要先下载一份转换好的模型（约 2.7 GB）；切换引擎会重新加载模型，需要十几秒。核显推理比独显慢约 4–5 倍。"
            />
          </div>
          <div className="set-modes" role="radiogroup" aria-label="推理引擎">
            {engines.map((e) => (
              <button
                key={e.id}
                role="radio"
                aria-checked={engine === e.id}
                className={`set-mode ${engine === e.id ? 'on' : ''}`}
                disabled={engineSaving || !e.available}
                onClick={() => void setEngine(e.id)}
              >
                <span className="set-mode-icon">{e.id === 'torch' ? <Zap size={20} /> : <MemoryStick size={20} />}</span>
                <span className="set-mode-txt">
                  <b>{e.label}</b>
                  <span>{e.available ? e.hint : e.reason}</span>
                </span>
                <span className={`set-radio ${engine === e.id ? 'on' : ''}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          {needsOv && (
            <div className="set-modes">
              <button
                className="set-mode"
                disabled={ovBusy}
                onClick={() => void startOv()}
              >
                <span className="set-mode-icon">{ovBusy ? <Loader2 size={20} className="spin" /> : <CloudDownload size={20} />}</span>
                <span className="set-mode-txt">
                  <b>{ovBusy ? `正在下载 ${Math.round(ovProg?.percent || 0)}%` : '下载 OpenVINO 模型（2.7 GB）'}</b>
                  <span>
                    {ovMsg || (ovBusy && ovProg
                      ? `${ovProg.file} · ${(ovProg.speed / 1048576).toFixed(1)} MB/s`
                      : '下载后即可用核显推理，把独显完整让给游戏')}
                  </span>
                </span>
              </button>
            </div>
          )}
          {engine === 'torch' && (
            <>
              <div className="set-sub">
                FP16 半精度 · 默认关闭
                <HelpTip
                  label="FP16 半精度：查看说明"
                  text="0.5B 的小模型瓶颈在调度而非算力，实测开 FP16 反而慢约 7%，所以默认关闭；切换时需要重新加载模型（十几秒）。"
                />
              </div>
              <div className="set-modes">
                <button
                  role="switch"
                  aria-checked={torchFp16}
                  className={`set-mode ${torchFp16 ? 'on' : ''}`}
                  disabled={engineSaving}
                  onClick={() => void setTorchFp16(!torchFp16)}
                >
                  <span className="set-mode-icon"><Gauge size={20} /></span>
                  <span className="set-mode-txt">
                    <b>{torchFp16 ? 'FP16 已开启' : 'FP16 已关闭'}</b>
                    <span>开启后切换需要重新加载模型</span>
                  </span>
                  <span className={`set-radio ${torchFp16 ? 'on' : ''}`} aria-hidden="true" />
                </button>
              </div>
            </>
          )}
          <div className="set-sub">
            推理设备 · 有独立显卡时选 GPU，速度快得多
            <HelpTip
              label="推理设备：查看说明"
              text={engine !== 'torch'
                ? 'OpenVINO 引擎自己管理设备（核显 / NPU / CPU），这里的选项不生效。'
                : sysInfo?.rocm
                ? '当前为 ROCm 版 PyTorch，GPU 选项运行在 AMD 显卡上。'
                : 'AMD 显卡：Linux + ROCm 版 PyTorch 环境下，GPU 选项即走 ROCm；Windows 环境暂无官方 ROCm 轮子，AMD 显卡将以 CPU 模式运行。'}
            />
          </div>
          <div className="set-modes" role="radiogroup" aria-label="推理设备">
            {devices.map((d) => {
              const isCuda = d.id.startsWith('cuda');
              const desc = engine !== 'torch'
                ? '由 OpenVINO 引擎接管'
                : isCuda
                ? (d.available ? `${d.label}${d.name ? ' · ' + d.name : ''}（${sysInfo?.rocm ? 'ROCm' : 'CUDA'} 加速）` : '未检测到可用 GPU')
                : DEVICE_DESC[d.id] || '';
              return (
                <button
                  key={d.id}
                  role="radio"
                  aria-checked={devicePref === d.id}
                  className={`set-mode ${devicePref === d.id ? 'on' : ''}`}
                  disabled={deviceSaving || engine !== 'torch' || (isCuda && !d.available)}
                  onClick={() => void setDevicePref(d.id as DevicePref)}
                >
                  <span className="set-mode-icon"><Cpu size={20} /></span>
                  <span className="set-mode-txt">
                    <b>{isCuda ? (sysInfo?.rocm ? `ROCm${d.id.slice(4)}` : `GPU${d.id.slice(4)}`) : d.label}</b>
                    <span>{desc}</span>
                  </span>
                  <span className={`set-radio ${devicePref === d.id ? 'on' : ''}`} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className="set-sub">
            显存策略 · {engine !== 'torch' ? 'OpenVINO 引擎不使用显存，此项不生效' : activeDevice === 'cpu' ? '当前为 CPU 推理，显存策略不生效' : '在「响应速度」和「显存占用」之间取舍'}
          </div>
          <div className="set-modes" role="radiogroup" aria-label="显存策略">
            {MODES.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={keepMode === m.id}
                className={`set-mode ${keepMode === m.id ? 'on' : ''}`}
                disabled={keepSaving || engine !== 'torch' || activeDevice === 'cpu'}
                onClick={() => void setKeepMode(m.id)}
              >
                <span className="set-mode-icon"><m.icon size={20} /></span>
                <span className="set-mode-txt">
                  <b>{m.title}</b>
                  <span>{m.desc}</span>
                </span>
                <span className={`set-radio ${keepMode === m.id ? 'on' : ''}`} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ---------- 3. 环境与模型 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><Boxes size={20} /></span>
          <div>
            <b>环境与模型</b>
            <span>{backendStatus ? (backendStatus.installed
              ? (backendStatus.envKind === 'gpu' ? 'GPU 加速已启用' : 'CPU 环境') + ' · ' + backendStatus.envDir
              : '尚未安装推理环境，请在下方安装') : '检测中…'}</span>
          </div>
          {(backendBusy || modelBusy) && <Loader2 size={18} className="spin" style={{ marginLeft: 'auto' }} />}
        </div>
        <div className="set-card">
          <div className="st-env-grid">
            <div className="st-env-card">
              <div className="st-env-head">
                <b>GPU 推理环境</b>
                <span className={`st-env-badge ${backendStatus?.gpuInstalled ? 'ok' : ''}`}>{backendStatus?.gpuInstalled ? '已安装' : '未安装'}</span>
              </div>
              <p>CosyVoice_Env_GPU.7z · 约 2.3 GB · 含 CUDA 加速（需 N 卡）与完整 OpenVINO</p>
              {backendStatus && !backendStatus.gpuCompatible && (
                <p className="st-test fail">推理环境与新版应用不兼容，请重新安装环境包</p>
              )}
              {backendStatus?.gpuInstalled ? (
                <button className="cs-ghost sm" disabled={backendBusy}
                  onClick={() => void uninstallEnv('gpu')}>
                  卸载
                </button>
              ) : (
                <div className="st-env-btns">
                  <button className="cs-tonal sm" disabled={backendBusy}
                    onClick={() => void downloadEnvGpu()}>
                    <CloudDownload size={18} />在线下载
                  </button>
                  <button className="cs-ghost sm" disabled={backendBusy}
                    onClick={() => void installEnv('gpu')}>
                    选择环境包并安装
                  </button>
                </div>
              )}
            </div>
            <div className="st-env-card">
              <div className="st-env-head">
                <b>CPU 推理环境</b>
                <span className={`st-env-badge ${backendStatus?.cpuInstalled ? 'ok' : ''}`}>
                  {backendStatus?.cpuBundled ? '已内置' : backendStatus?.cpuInstalled ? '已安装' : '未安装'}
                </span>
              </div>
              <p>{backendStatus?.cpuBundled ? '随安装包提供，无需额外下载 · 无显卡也能跑，速度约为实时的 1/3' : 'CosyVoice_Env_CPU_*.7z · 约 1 GB · 无显卡也能跑，速度较慢'}</p>
              {backendStatus && !backendStatus.cpuCompatible && (
                <p className="st-test fail">
                  检测到旧版 CPU 环境（无 OpenVINO），已自动改用内置环境；可卸载旧环境释放约 1 GB
                </p>
              )}
              {backendStatus?.cpuDownloaded && (
                <button className="cs-ghost sm" disabled={backendBusy}
                  onClick={() => void uninstallEnv('cpu')}>
                  卸载旧环境
                </button>
              )}
            </div>
          </div>
          <div className="set-row">
            <div className="set-row-txt">
              <b>模型文件</b>
              <span>{modelStatus ? (modelStatus.found ? `已就绪 · ${modelStatus.dir}` : '未找到，可从 ModelScope 在线下载，或导入离线模型包') : '检测中…'}</span>
            </div>
            <div className="set-row-ctl">
              <button
                className="cs-tonal sm"
                onClick={() => window.dispatchEvent(new Event('cosy:setup'))}
              >
                <CloudDownload size={18} />在线下载
              </button>
              <button className="cs-tonal sm" disabled={modelBusy} onClick={() => void installModels()}>
                <PackageCheck size={18} />选择模型包并安装
              </button>
            </div>
          </div>
          {modelMsg && (
            <div className="set-row">
              <span className={modelMsg.includes('完成') || modelMsg.includes('已存在') ? 'st-test ok' : 'st-test'} style={{ marginTop: 0 }}>{modelMsg}</span>
            </div>
          )}
          {backendBusy && (
            <div className="set-row">
              <span className="set-note" style={{ marginTop: 0 }}>安装期间请勿关闭应用，进度会显示在应用中央的浮层里。</span>
            </div>
          )}
        </div>
      </div>

      {/* ---------- 4. 本机信息 ---------- */}
      <div className="set-block">
        <div className="set-block-head">
          <span className="set-block-icon"><MonitorCog size={20} /></span>
          <div>
            <div className="set-block-title">
              <b>本机环境</b>
              <HelpTip
                label="本机环境：查看说明"
                text="自动嗅探硬件与运行时信息。排查问题、向别人描述故障时，可以对照这里的版本号。"
              />
            </div>
          </div>
        </div>
        <div className="set-card">
          <div className="sys-grid">
            <SysRow
              label="后端服务"
              value={serverOnline ? 'FastAPI 已连接' : booting ? `启动中${bootSecs ? ` ${bootSecs}s` : '…'}` : '未连接'}
              dot={serverOnline ? 'ok' : booting ? 'warn' : 'bad'}
            />
            <SysRow label="推理模型" value={`${modelLabel(health?.model)}${health?.model_version?.includes('2512') ? ' · 2512 版' : ''}`} />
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
      </div>
    </div>
  );
}
