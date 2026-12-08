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

export default function App() {
  const { view, theme, bootstrap, serverOnline } = useStudio();

  useEffect(() => { void bootstrap(); }, [bootstrap]);
  useEffect(() => {
    if (serverOnline) return;
    const t = setInterval(() => { void bootstrap(); }, 2500);
    return () => clearInterval(t);
  }, [serverOnline, bootstrap]);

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
    </div>
  );
}
