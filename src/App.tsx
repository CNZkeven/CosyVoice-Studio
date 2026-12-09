import { useEffect } from 'react';
import { useStudio } from './store';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { VoiceSquare } from './components/VoiceSquare';
import { StreamPage } from './components/StreamPage';
import { BottomBar } from './components/BottomBar';
import { HistoryDrawer } from './components/HistoryDrawer';
import { ClonePage } from './components/ClonePage';
import { HistoryPage } from './components/HistoryPage';
import { SettingsPage } from './components/SettingsPage';
import { AppDialogHost, InstallOverlay } from './components/InstallOverlay';

export default function App() {
  const { view, theme, bootstrap, serverOnline } = useStudio();

  useEffect(() => { void bootstrap(); }, [bootstrap]);
  useEffect(() => {
    if (serverOnline) return;
    const t = setInterval(() => { void bootstrap(); }, 2500);
    return () => clearInterval(t);
  }, [serverOnline, bootstrap]);

  // Package installs report progress from the main process (7za -bsp1), so the
  // overlay lives at app level instead of inside the settings page — switching
  // pages mid-install must not lose the indicator.
  useEffect(() => {
    const bridge = window.studio;
    bridge?.backend.onInstallProgress((p) => {
      const st = useStudio.getState();
      if (!st.installJob || st.installJob.kind !== p.kind) return;
      st.patchInstall({
        percent: p.percent,
        phase: p.phase,
        stage: p.phase === 'finalize' ? '正在校验并写入…' : `正在解压… ${p.percent}%`,
      });
    });
    bridge?.server.onState((s) => {
      if (s.running) void useStudio.getState().bootstrap();
      else useStudio.setState({ serverOnline: false });
    });
  }, []);

  return (
    <div id="app" data-theme={theme}>
      <TitleBar />
      <div className="cs-body">
        <Sidebar />
        <main className="cs-main">
          {view === 'square' && <VoiceSquare />}
          {view === 'stream' && <StreamPage />}
          {view === 'clone' && <ClonePage />}
          {view === 'settings' && <SettingsPage />}
          {view === 'history' && <HistoryPage />}
        </main>
        <HistoryDrawer />
      </div>
      <BottomBar />
      <InstallOverlay />
      <AppDialogHost />
    </div>
  );
}
