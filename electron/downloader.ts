// ModelScope in-app downloader.
//
// Why this exists: the installer used to be a 91 MB shell and users had to
// fetch a 9 GB .7z by hand and pick it through a file dialog. That is the worst
// part of a first run, so models are now pulled straight from ModelScope with
// byte-level progress, pause/resume and a per-file SHA-256 check.
//
// Facts this module relies on (verified against the live API):
//   * `GET /api/v1/{models|datasets}/{repo}/repo/files?Revision=&Root=` is public,
//     no auth, and returns Size + Sha256 for every blob, LFS included.
//   * `GET /{models|datasets}/{repo}/resolve/{rev}/{path}` answers Range requests
//     (206 + Content-Range), but 302s to a signed CDN URL whose auth_key expires,
//     so a stale link has to be re-resolved instead of retried as-is.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as https from 'node:https';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { URL } from 'node:url';

export type RepoKind = 'models' | 'datasets';
export type ModelVariant = 'lite' | 'full' | 'ov';

export type RemoteFile = { path: string; size: number; sha256: string };

export type DlPhase = 'listing' | 'download' | 'verify' | 'extract' | 'done' | 'error' | 'paused';

export type DlProgress = {
  job: string;
  phase: DlPhase;
  percent: number;
  doneBytes: number;
  totalBytes: number;
  /** bytes/second over the last few seconds */
  speed: number;
  etaSec: number;
  file: string;
  fileIndex: number;
  fileCount: number;
  message?: string;
};

const UA = 'CosyVoiceStudio/1.0 (+https://github.com/yuukisnow1208)';
const API = 'https://modelscope.cn/api/v1';
const RESOLVE = 'https://modelscope.cn';
const MAX_REDIRECTS = 6;

// Inference only ever reads these. Everything else in the repo is a variant we
// do not need: llm.pt is the base LM (build_model prefers llm.rl.pt), the
// batch tokenizer is for batch jobs, and the fp32 ONNX flow is the export path.
// Kept as an explicit allow-list so a repo reshuffle cannot silently bloat the
// download: unknown files are excluded from 'lite' but included in 'full'.
const LITE_FILES = [
  'cosyvoice3.yaml',
  'configuration.json',
  'campplus.onnx',
  'speech_tokenizer_v3.onnx',
  'llm.rl.pt',
  'flow.pt',
  'hift.pt',
];
const LITE_DIRS = ['CosyVoice-BlankEN'];

// The OpenVINO drop is its own repo with its own layout: 10 IR graph files plus
// the tokenizer, config and the Qwen tokenizer folder. It also carries a stray
// upload directory and a README, so this is an allow-list rather than "all".
const OV_FILES = [
  'cosyvoice3.yaml',
  'configuration.json',
  'campplus.onnx',
  'speech_tokenizer_v3.onnx',
  'openvino_model.xml', 'openvino_model.bin',
  'openvino_text_embeddings_model.xml', 'openvino_text_embeddings_model.bin',
  'openvino_speech_embeddings_model.xml', 'openvino_speech_embeddings_model.bin',
  'openvino_flow_embeddings_model.xml', 'openvino_flow_embeddings_model.bin',
  'openvino_flow_estimator_model.xml', 'openvino_flow_estimator_model.bin',
  'openvino_hift_model.xml', 'openvino_hift_model.bin',
];
const OV_DIRS = ['CosyVoice-BlankEN'];

export function pickFiles(files: RemoteFile[], variant: ModelVariant): RemoteFile[] {
  if (variant === 'full') return files;
  if (variant === 'ov') {
    return files.filter(
      (f) => OV_FILES.includes(f.path) || OV_DIRS.some((d) => f.path.startsWith(d + '/')),
    );
  }
  return files.filter(
    (f) => LITE_FILES.includes(f.path) || LITE_DIRS.some((d) => f.path.startsWith(d + '/')),
  );
}

export function variantBytes(files: RemoteFile[]): { lite: number; full: number; ov: number } {
  const sum = (list: RemoteFile[]) => list.reduce((a, f) => a + f.size, 0);
  return { lite: sum(pickFiles(files, 'lite')), full: sum(files), ov: sum(pickFiles(files, 'ov')) };
}

function getJson(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        getJson(new URL(res.headers.location, url).toString()).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`清单请求失败 HTTP ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          reject(new Error('清单返回的不是 JSON'));
        }
      });
    });
    req.setTimeout(30000, () => req.destroy(new Error('清单请求超时')));
    req.on('error', reject);
  });
}

/**
 * Fetch a small JSON file straight through the resolve endpoint (no listing,
 * no checksum bookkeeping) — used for the app-update manifest `latest.json`.
 */
export async function fetchRepoJson(kind: RepoKind, repo: string, file: string, revision = 'master'): Promise<any> {
  const url =
    `${RESOLVE}/${kind}/${repo}/resolve/` +
    `${encodeURIComponent(revision)}/` +
    file.split('/').map(encodeURIComponent).join('/');
  return getJson(url);
}

/** Recursively list blobs of a repo folder (trees are walked, not returned). */export async function listRepo(
  kind: RepoKind,
  repo: string,
  revision = 'master',
  root = '',
): Promise<RemoteFile[]> {
  const url =
    `${API}/${kind}/${repo}/repo/files?Revision=${encodeURIComponent(revision)}` +
    `&Root=${encodeURIComponent(root)}`;
  const json = await getJson(url);
  const entries = json?.Data?.Files;
  if (!Array.isArray(entries)) throw new Error('无法解析模型仓库文件清单');
  const out: RemoteFile[] = [];
  for (const e of entries) {
    const p: string = e.Path || e.Name;
    if (!p || p.startsWith('.')) continue;
    if (e.Type === 'tree') {
      const sub = await listRepo(kind, repo, revision, p);
      out.push(...sub);
    } else if (e.Type === 'blob') {
      out.push({ path: p, size: Number(e.Size) || 0, sha256: String(e.Sha256 || '') });
    }
  }
  return out;
}

type Opened = { res: http.IncomingMessage; url: string; req: http.ClientRequest };

/** GET with redirect following, manual so the final signed URL can be re-resolved. */
function open(url: string, headers: Record<string, string>, redirects = 0): Promise<Opened> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, ...headers } }, (res) => {
      const code = res.statusCode || 0;
      if (code >= 300 && code < 400 && res.headers.location) {
        res.resume();
        if (redirects >= MAX_REDIRECTS) {
          reject(new Error('重定向次数过多'));
          return;
        }
        const next = new URL(res.headers.location, url).toString();
        open(next, headers, redirects + 1).then(resolve, reject);
        return;
      }
      resolve({ res, url, req });
    });
    req.setTimeout(45000, () => req.destroy(new Error('连接超时')));
    req.on('error', reject);
  });
}

function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file, { highWaterMark: 1 << 22 });
    s.on('data', (c) => h.update(c));
    s.on('error', reject);
    s.on('end', () => resolve(h.digest('hex')));
  });
}

export type JobSpec = {
  /** stable id: 'models' | 'env-gpu' ... */
  job: string;
  kind: RepoKind;
  repo: string;
  revision?: string;
  /** final folder on disk; files are written under it with their repo paths */
  dest: string;
  variant?: ModelVariant;
  /** optional: only these repo paths (used for env archives) */
  only?: string[];
};

export class RepoDownloader {
  private spec: JobSpec;
  private onProgress: (p: DlProgress) => void;
  private paused = false;
  private cancelled = false;
  private active: import('node:http').ClientRequest | null = null;
  private running = false;
  private doneBytes = 0;
  private totalBytes = 0;
  private fileIndex = 0;
  private fileCount = 0;
  private currentFile = '';
  private recent: { t: number; b: number }[] = [];
  private files: RemoteFile[] = [];

  constructor(spec: JobSpec, onProgress: (p: DlProgress) => void) {
    this.spec = spec;
    this.onProgress = onProgress;
  }

  get isRunning(): boolean {
    return this.running;
  }

  pause(): void {
    if (!this.running) return;
    this.paused = true;
    this.active?.destroy(new Error('paused'));
    this.emit('paused', '已暂停');
  }

  cancel(): void {
    this.cancelled = true;
    this.paused = false;
    this.active?.destroy(new Error('cancelled'));
  }

  private emit(phase: DlPhase, message?: string, percent?: number): void {
    const now = Date.now();
    this.recent.push({ t: now, b: this.doneBytes });
    while (this.recent.length > 2 && now - this.recent[0].t > 5000) this.recent.shift();
    const first = this.recent[0];
    const dt = (now - first.t) / 1000;
    const speed = dt > 0.5 ? (this.doneBytes - first.b) / dt : 0;
    const remaining = Math.max(0, this.totalBytes - this.doneBytes);
    this.onProgress({
      job: this.spec.job,
      phase,
      percent:
        percent !== undefined
          ? percent
          : this.totalBytes > 0
            ? Math.min(100, (this.doneBytes / this.totalBytes) * 100)
            : 0,
      doneBytes: this.doneBytes,
      totalBytes: this.totalBytes,
      speed,
      etaSec: speed > 0 ? remaining / speed : 0,
      file: this.currentFile,
      fileIndex: this.fileIndex,
      fileCount: this.fileCount,
      message,
    });
  }

  /** Download one file to `<dest>/<path>`, resuming from a `.part` sibling. */
  private async fetchFile(file: RemoteFile): Promise<void> {
    const target = path.join(this.spec.dest, file.path);
    const part = target + '.part';
    fs.mkdirSync(path.dirname(target), { recursive: true });

    // already complete and verified? skip entirely
    if (fs.existsSync(target) && fs.statSync(target).size === file.size) {
      if (!file.sha256 || (await sha256File(target)) === file.sha256) {
        this.doneBytes += file.size;
        this.emit('download');
        return;
      }
    }

    let start = fs.existsSync(part) ? fs.statSync(part).size : 0;
    if (start > file.size) {
      fs.rmSync(part, { force: true });
      start = 0;
    }
    this.doneBytes += start;

    let attempt = 0;
    for (;;) {
      if (this.cancelled) throw new Error('cancelled');
      if (this.paused) throw new Error('paused');
      try {
        await this.streamOnce(file, part, start);
        break;
      } catch (e) {
        const msg = (e as Error).message;
        if (msg === 'cancelled' || msg === 'paused') throw e;
        attempt += 1;
        if (attempt > 3) throw e;
        // re-read what actually landed; a CDN hiccup usually kept most of it
        const now = fs.existsSync(part) ? fs.statSync(part).size : 0;
        this.doneBytes -= Math.max(0, now - start);
        start = now;
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    }

    // verify before renaming so a bad download never looks installed
    const size = fs.statSync(part).size;
    if (size !== file.size) throw new Error(`${file.path} 大小不符（${size}/${file.size}）`);
    if (file.sha256) {
      this.emit('verify', `校验 ${path.basename(file.path)}`);
      const got = await sha256File(part);
      if (got !== file.sha256) {
        fs.rmSync(part, { force: true });
        throw new Error(`${file.path} 校验失败（SHA-256 不匹配）`);
      }
    }
    fs.renameSync(part, target);
  }

  private streamOnce(file: RemoteFile, part: string, start: number): Promise<void> {
    const resolveUrl =
      `${RESOLVE}/${this.spec.kind}/${this.spec.repo}/resolve/` +
      `${encodeURIComponent(this.spec.revision || 'master')}/` +
      file.path.split('/').map(encodeURIComponent).join('/');

    return new Promise<void>((resolve, reject) => {
      open(resolveUrl, start > 0 ? { Range: `bytes=${start}-` } : {}).then(({ res, req }) => {
        const code = res.statusCode || 0;
        if (code !== 200 && code !== 206) {
          res.resume();
          reject(new Error(`下载失败 HTTP ${code}`));
          return;
        }
        // server ignored Range → restart this file from zero
        let offset = start;
        if (code === 200 && start > 0) {
          this.doneBytes -= start;
          offset = 0;
        }
        this.active = req;
        const ws = fs.createWriteStream(part, { flags: offset > 0 ? 'a' : 'w' });
        res.on('data', (c: Buffer) => {
          this.doneBytes += c.length;
          this.emit('download');
        });
        res.pipe(ws);
        ws.on('error', reject);
        res.on('error', reject);
        res.on('aborted', () => reject(new Error('连接中断')));
        ws.on('finish', () => {
          this.active = null;
          resolve();
        });
      }, reject);
    });
  }

  async run(): Promise<{ ok: boolean; message: string; dir?: string }> {
    if (this.running) return { ok: false, message: '已有下载任务在进行' };
    this.running = true;
    this.paused = false;
    this.cancelled = false;
    this.doneBytes = 0;
    this.totalBytes = 0;
    try {
      this.emit('listing', '正在获取文件清单');
      const all = await listRepo(this.spec.kind, this.spec.repo, this.spec.revision);
      let files = this.spec.only
        ? all.filter((f) => this.spec.only!.includes(f.path))
        : pickFiles(all, this.spec.variant || 'full');
      if (!files.length) throw new Error('清单为空，仓库地址可能不对');
      this.files = files;
      this.fileCount = files.length;
      this.totalBytes = files.reduce((a, f) => a + f.size, 0);
      fs.mkdirSync(this.spec.dest, { recursive: true });
      this.emit('download', `共 ${files.length} 个文件`);

      for (let i = 0; i < files.length; i += 1) {
        this.fileIndex = i + 1;
        this.currentFile = files[i].path;
        await this.fetchFile(files[i]);
      }

      const meta = {
        repo: this.spec.repo,
        revision: this.spec.revision || 'master',
        variant: this.spec.variant || 'full',
        files: files.length,
        bytes: this.totalBytes,
        finished_at: Date.now(),
      };
      fs.writeFileSync(path.join(this.spec.dest, '.cosyvoice-download.json'), JSON.stringify(meta, null, 2));
      this.emit('done', '下载完成');
      return { ok: true, message: '下载完成', dir: this.spec.dest };
    } catch (e) {
      const msg = (e as Error).message;
      if (msg === 'paused') return { ok: false, message: '已暂停', dir: this.spec.dest };
      if (msg === 'cancelled') {
        this.emit('error', '已取消');
        return { ok: false, message: '已取消' };
      }
      this.emit('error', msg);
      return { ok: false, message: msg, dir: this.spec.dest };
    } finally {
      this.running = false;
    }
  }
}

/** Remove partial downloads so a cancelled job does not leave 9 GB behind. */
export function cleanPartials(dest: string): number {
  let removed = 0;
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.part')) {
        fs.rmSync(p, { force: true });
        removed += 1;
      }
    }
  };
  walk(dest);
  return removed;
}
