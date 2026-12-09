import { Headphones, Play, Square, Heart, Check } from 'lucide-react';
import type { Voice } from '../types';
import { CoverArt, coverTint } from '../art';
import { useStudio } from '../store';
import { favoriteVoice } from '../api';
import { useAudition } from '../audition';

export function VoiceCard({ voice }: { voice: Voice }) {
  const { currentVoiceId, selectVoice, refreshVoices } = useStudio();
  const [auditioning, toggleAudition] = useAudition(voice.id);
  const selected = voice.id === currentVoiceId;

  const toggleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await favoriteVoice(voice.id, !voice.favorite);
      await refreshVoices();
    } catch { /* preset voices may reject server-side */ }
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
        <span className="cv-plays"><Headphones size={12} />{voice.plays || '新'}</span>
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
