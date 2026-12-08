import { Headphones, Play, Square, Heart } from 'lucide-react';
import type { Voice } from '../types';
import { CoverArt, coverTint } from '../art';
import { useStudio } from '../store';
import { favoriteVoice } from '../api';
import { useAudition } from '../audition';

export function VoiceCard({ voice }: { voice: Voice }) {
  const { currentVoiceId, selectVoice, refreshVoices } = useStudio();
  const [auditioning, toggleAudition] = useAudition(voice.id);

  const toggleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await favoriteVoice(voice.id, !voice.favorite);
      await refreshVoices();
    } catch { /* preset voices may reject server-side */ }
  };

  return (
    <button
      type="button"
      className={`cs-card ${voice.id === currentVoiceId ? 'sel' : ''}`}
      onClick={() => selectVoice(voice.id)}
      title={`使用音色「${voice.name}」`}
    >
      <span className={`cs-cover ${auditioning ? 'auditioning' : ''}`} style={coverTint(voice.hue)}>
        <CoverArt name={voice.name} hue={voice.hue} kind={voice.art} />
        <span className="cv-badge">CV3</span>
        <span className="cv-plays"><Headphones size={11} />{voice.plays || '新'}</span>
        <span className="cv-play" aria-hidden="true">
          <span
            role="button" aria-label={auditioning ? '停止试听' : '播放试听'} tabIndex={0}
            className={auditioning ? 'playing' : ''}
            onClick={(e) => { e.stopPropagation(); toggleAudition(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); toggleAudition(); } }}
          >
            {auditioning ? <Square size={15} /> : <Play size={17} />}
          </span>
        </span>
        <span
          className={`cs-heart ${voice.favorite ? 'on' : ''}`}
          role="button" aria-label="收藏" tabIndex={0}
          onClick={toggleFav}
          onKeyDown={(e) => { if (e.key === 'Enter') toggleFav(e as unknown as React.MouseEvent); }}
        >
          <Heart size={13} />
        </span>
      </span>
      <span className="cs-card-meta">
        <b>{voice.name}</b>
        <span className="cs-tags">
          {voice.tags.map((t, i) => <span key={t} className={`cs-tag ${i === 0 ? 'hl' : ''}`}>{t}</span>)}
        </span>
      </span>
    </button>
  );
}
