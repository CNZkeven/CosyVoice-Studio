import { Play, Square, Heart, Check, Trash2 } from 'lucide-react';
import type { Voice } from '../types';
import { CoverArt, coverTint } from '../art';
import { useStudio } from '../store';
import { favoriteVoice } from '../api';
import { useAudition } from '../audition';

export function VoiceCard({ voice }: { voice: Voice }) {
  const { currentVoiceId, selectVoice, refreshVoices, deleteVoice, showDialog } = useStudio();
  const [auditioning, toggleAudition] = useAudition(voice.id);
  const selected = voice.id === currentVoiceId;

  const toggleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await favoriteVoice(voice.id, !voice.favorite);
      await refreshVoices();
    } catch { /* preset voices may reject server-side */ }
  };

  // Presets are shipped files, so "delete" hides them and says so; clones are
  // the user's own samples and really go away. One button, two honest dialogs.
  const askDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    const preset = voice.source !== 'user';
    showDialog({
      tone: 'warn',
      title: preset ? `从音色库移除「${voice.name}」` : `删除音色「${voice.name}」`,
      message: preset
        ? '预设音色随安装包提供，移除只是把它从列表里藏起来，文件不会被删。之后可以在音色库标题旁点「恢复已移除的预设」找回来，用它合成过的历史音频也不受影响。'
        : '这会永久删除克隆样本，删掉后无法恢复。用它合成过的历史音频仍然保留。',
      confirmLabel: preset ? '移除' : '删除',
      cancelLabel: '取消',
      onConfirm: () => { void deleteVoice(voice.id); },
    });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      className={`cs-card ${selected ? 'sel' : ''}`}
      onClick={() => selectVoice(voice.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectVoice(voice.id); } }}
      title={`使用音色「${voice.name}」`}
      aria-pressed={selected}
    >
      <span className={`cs-cover ${auditioning ? 'auditioning' : ''}`} style={coverTint(voice.hue)}>
        <CoverArt name={voice.name} hue={voice.hue} kind={voice.art} />
        {selected
          ? <span className="cv-badge cv-badge-on"><Check size={12} />使用中</span>
          : <span className="cv-badge">CV3</span>}
        <span className="cv-play" aria-hidden="true">
          <span
            role="button" aria-label={auditioning ? '停止试听' : '播放试听'} tabIndex={0}
            className={auditioning ? 'playing' : ''}
            onClick={(e) => { e.stopPropagation(); toggleAudition(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); toggleAudition(); } }}
          >
            {auditioning ? <Square size={16} /> : <Play size={20} />}
          </span>
        </span>
        <button
          type="button"
          className="cv-del"
          aria-label={`删除或移除音色 ${voice.name}`}
          title={voice.source === 'user' ? '删除这个克隆音色' : '从音色库移除'}
          onClick={askDelete}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Trash2 size={15} />
        </button>
        <span
          className={`cs-heart ${voice.favorite ? 'on' : ''}`}
          role="button" aria-label={voice.favorite ? '取消收藏' : '收藏'} tabIndex={0}
          onClick={toggleFav}
          onKeyDown={(e) => { if (e.key === 'Enter') toggleFav(e as unknown as React.MouseEvent); }}
        >
          <Heart size={16} />
        </span>
      </span>
      <span className="cs-card-meta">
        <b>{voice.name}</b>
        <span className="cs-tags">
          {voice.tags.map((t, i) => <span key={t} className={`cs-tag ${i === 0 ? 'hl' : ''}`}>{t}</span>)}
        </span>
      </span>
    </div>
  );
}
