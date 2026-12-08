// Shared audition player: one audio element, mutually exclusive across cards.
import { useEffect, useState } from 'react';
import { voiceSampleUrl } from './api';

let sharedAudio: HTMLAudioElement | null = null;
let playingId: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

function toggle(id: string): void {
  if (!sharedAudio) sharedAudio = new Audio();
  if (playingId === id) {
    sharedAudio.pause();
    playingId = null;
    notify();
    return;
  }
  if (playingId) sharedAudio.pause();
  sharedAudio.src = voiceSampleUrl(id);
  playingId = id;
  sharedAudio.onended = () => {
    playingId = null;
    notify();
  };
  void sharedAudio.play().catch(() => {
    playingId = null;
    notify();
  });
  notify();
}

export function useAudition(id: string): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const l = () => setOn(playingId === id);
    listeners.add(l);
    l();
    return () => { listeners.delete(l); };
  }, [id]);
  return [on, () => toggle(id)];
}

export function stopAudition(): void {
  if (playingId) {
    sharedAudio?.pause();
    playingId = null;
    notify();
  }
}
