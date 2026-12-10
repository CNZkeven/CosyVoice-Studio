import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Power, X } from 'lucide-react';
import { useStudio } from './store';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { WallpaperLayer } from './components/WallpaperLayer';
import { VoiceSquare } from './components/VoiceSquare';
import { SynthPage } from './components/SynthPage';
import { StreamPage } from './components/StreamPage';
import { BottomBar } from './components/BottomBar';
import { HistoryDrawer } from './components/HistoryDrawer';
import { ClonePage } from './components/ClonePage';
import { HistoryPage } from './components/HistoryPage';
import { DownloadsPage } from './components/DownloadsPage';
import { SettingsPage } from './components/SettingsPage';
import { PersonalizePage } from './components/PersonalizePage';
import { AboutPage } from './components/AboutPage';
import { AppDialogHost, InstallOverlay } from './components/InstallOverlay';
import { SetupWizard } from './components/SetupWizard';
import { BootCard } from './components/BootCard';

export default function App() {
  const { view, theme, bootstrap, serverOnline, serverPhase, serverAttempt, restartHint, clearRestartHint, wall, wallImg } = useStudio();
  const wallOn = wall.enabled && !!wallImg;

  useEffect(() => {
    void bootstrap();
    const bridge = window.studio;
    if (!bridge) return;
    // Main owns the boot state machine; pull once at mount (the window may have
    // been created before the renderer subscribed) and then follow the stream.
    void bridge.server.state().then((s) => useStudio.getState().applyServerState(s));
    bridge.server.onState((s) => {
      const st = useStudio.getState();
      st.applyServerState(s);
      if (s.running) void st.bootstrap();
    });
  }, [bootstrap]);

  // Self-heal. The backend is started from main on launch; if that attempt died
  // (crash, port taken, process killed) the window would sit offline forever
  // until someone hit "重启后端". Ask main to boot it again — up to 3 times.
  // `stopped` is deliberately ignored: that state only comes from an explicit
  // stop (tray menu / quit), so re-starting it would fight the user.
  const tries = useRef(0);
  useEffect(() => {
    if (serverOnline) { tries.current = 0; return; }
    if (!window.studio?.server) return;
    if (serverPhase !== 'error') return;
    if (tries.current >= 3) return;
    const t = setTimeout(() => {
      tries.current += 1;
      void useStudio.getState().ensureBackend();
    }, 1500);
    return () => clearTimeout(t);
  }, [serverOnline, serverPhase, serverAttempt]);

  // While the model is warming up, refresh health so the card can flip to
  // "已就绪" instead of leaving the ring spinning.
  const warmup = useStudio((s) => s.health?.warmup);
  useEffect(() => {
    if (!serverOnline || warmup !== 'loading') return;
    const t = setInterval(() => { void useStudio.getState().refreshHealth(); }, 2500);
    return () => clearInterval(t);
  }, [serverOnline, warmup]);

  // Package installs report progress from the main process (7za -bsp1), so the
  // overlay lives at app level instead of inside the settings page — switching
  // pages mid-install must not lose the indicator.
  useEffect(() => {
    window.studio?.backend.onInstallProgress((p) => {
      const st = useStudio.getState();
      if (!st.installJob || st.installJob.kind !== p.kind) return;
      st.patchInstall({
        percent: p.percent,
        phase: p.phase,
        stage: p.phase === 'finalize' ? '正在校验并写入…' : `正在解压… ${p.percent}%`,
      });
    });
  }, []);

  return (
    <div
      id="app"
      data-theme={theme}
      className={wallOn ? 'has-wall' : ''}
      style={{
        '--wall-card-blur': `${wall.cardBlur}px`,
        '--wall-card-alpha': String(wall.cardAlpha),
      } as CSSProperties}
    >
      <WallpaperLayer />
      <TitleBar />
      <div className="cs-body">
        <Sidebar />
        <main className="cs-main">
          {restartHint && (
            <div className="restart-banner" role="status">
              <span className="restart-banner-txt">{restartHint}</span>
              <button
                className="cs-tonal sm"
                onClick={() => void window.studio?.app.relaunch()}
              >
                <Power size={16} />立即重启
              </button>
              <button className="cs-iconbtn" aria-label="暂不重启" onClick={clearRestartHint}>
                <X size={16} />
              </button>
            </div>
          )}
          {/* key={view} replays the page-in transition on every switch; the
              pages already remount per view, so no state survives anyway */}
          <div className="cs-page-anim" key={view}>
            {view === 'square' && <VoiceSquare />}
            {view === 'synth' && <SynthPage />}
            {view === 'stream' && <StreamPage />}
            {view === 'clone' && <ClonePage />}
            {view === 'settings' && <SettingsPage />}
            {view === 'about' && <AboutPage />}
            {view === 'history' && <HistoryPage />}
            {view === 'downloads' && <DownloadsPage />}
            {view === 'personalize' && <PersonalizePage />}
          </div>
        </main>
        <HistoryDrawer />
      </div>
      <BottomBar />
      <BootCard />
      <SetupWizard />
      <InstallOverlay />
      <AppDialogHost />
    </div>
  );
}
