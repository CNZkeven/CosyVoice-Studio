import type { InstallKind } from './types';

export interface ArchiveCheck {
  ok: boolean;
  name: string;
  expected: string;
}

const PATTERNS: Partial<Record<InstallKind, RegExp>> = {
  'env-gpu': /^CosyVoice_Env_GPU_[\w.\-]+\.(7z|zip)$/i,
  'env-cpu': /^CosyVoice_Env_CPU_[\w.\-]+\.(7z|zip)$/i,
  models: /^CosyVoice_Models_[\w.\-]+\.(7z|zip)$/i,
};

const EXPECT_LABEL: Partial<Record<InstallKind, string>> = {
  'env-gpu': 'CosyVoice_Env_GPU_<版本>.7z',
  'env-cpu': 'CosyVoice_Env_CPU_<版本>.7z',
  models: 'CosyVoice_Models_<版本>.7z',
};

export function fileNameOf(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/**
 * Official packages are named by build-env.ps1 / build-models.ps1. A renamed or
 * hand-made archive still installs, but the user has to confirm it explicitly.
 */
export function checkArchiveName(archivePath: string, kind: InstallKind): ArchiveCheck {
  const name = fileNameOf(archivePath);
  // 'app-update' has no hand-picked archive path, so an unknown kind counts as
  // non-standard and goes through the explicit confirm instead of crashing.
  const ok = PATTERNS[kind]?.test(name) ?? false;
  return { ok, name, expected: EXPECT_LABEL[kind] ?? fileNameOf(archivePath) };
}
