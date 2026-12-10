import { useRef } from 'react';
import { ImagePlus, Palette, Trash2, Wand2, Eye, Contrast } from 'lucide-react';
import { useStudio, type WallEffect } from '../store';
import { Switch } from './StreamPage';
import { HelpTip } from './HelpTip';

const EFFECTS: { id: WallEffect; label: string; hint: string }[] = [
  { id: 'none', label: '不处理', hint: '原图直出' },
  { id: 'gauss', label: '高斯模糊', hint: '柔化整张图，强度即模糊半径' },
  { id: 'corrugate', label: '瓦楞透光', hint: '横向条纹折射，像压花玻璃' },
  { id: 'lens', label: '透镜', hint: '细密折射 + 轻微增艳，像毛玻璃透镜' },
  { id: 'ripple', label: '波纹', hint: '大尺度水面波纹扭曲' },
];

/**
 * 个性化页: wallpaper upload, its visual treatment, and the per-pane
 * readability knobs (backdrop blur / pane opacity). Everything persists to
 * localStorage; the image itself lives in the app's user-data dir via main.
 */
export function PersonalizePage() {
  const { wall, wallImg, setWall, attachWall, clearWall } = useStudio();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const hasImage = !!wallImg;

  const pick = async (f: File | undefined) => {
    if (!f) return;
    await attachWall(f);
  };

  return (
    <div className="cs-page">
      <div className="per-hero">
        <h1>个性化</h1>
        <p>上传一张自定义图片作为应用壁纸，调整它的处理效果，并控制每个功能窗格的背景模糊以保证文字可读。所有设置即时生效并自动保存。</p>
      </div>

      <section className="per-block">
        <div className="per-block-head">
          <Palette size={20} style={{ color: 'var(--md-primary)' }} />
          <b>壁纸</b>
          <span>支持 PNG / JPG / WebP / GIF，最大 40 MB</span>
        </div>
        <div className="per-preview">
          {wallImg
            ? <img src={wallImg} alt="壁纸预览" />
            : <span className="per-none">还没有设置壁纸</span>}
        </div>
        <div className="per-actions">
          <input
            ref={fileRef} type="file" accept="image/*" hidden
            onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }}
          />
          <button className="cs-primary" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={18} />{hasImage ? '更换图片' : '上传图片'}
          </button>
          {hasImage && (
            <button className="cs-ghost" onClick={() => void clearWall()}>
              <Trash2 size={18} />移除壁纸
            </button>
          )}
        </div>
        {hasImage && (
          <div className="per-row">
            <label>
              <Switch on={wall.enabled} onChange={(v) => setWall({ enabled: v })} label="显示壁纸" />
            </label>
            <span className="per-val">{wall.enabled ? '已启用' : '已停用'}</span>
          </div>
        )}
      </section>

      <section className="per-block">
        <div className="per-block-head">
          <Wand2 size={20} style={{ color: 'var(--md-primary)' }} />
          <b>处理效果</b>
          <span>作用在壁纸上，不改动原图</span>
          <HelpTip
            label="处理效果：查看说明"
            text="高斯模糊直接柔化壁纸；瓦楞透光、透镜和波纹用折射位移模拟玻璃质感，强度控制扭曲幅度。切换效果会立刻反映在上面的预览和应用背景上。"
          />
        </div>
        <div className="per-chips">
          {EFFECTS.map((e) => (
            <button
              key={e.id} type="button"
              className={`per-chip ${wall.effect === e.id ? 'on' : ''}`}
              aria-pressed={wall.effect === e.id}
              title={e.hint}
              onClick={() => setWall({ effect: e.id })}
            >
              {e.label}
            </button>
          ))}
        </div>
        {wall.effect !== 'none' && (
          <div className="per-row">
            <label>强度<em>{EFFECTS.find((e) => e.id === wall.effect)?.hint}</em></label>
            <input
              className="md-slider" type="range" min={0} max={100} step={1}
              value={wall.strength} aria-label="效果强度"
              onChange={(ev) => setWall({ strength: Number(ev.target.value) })}
            />
            <span className="per-val">{wall.strength}%</span>
          </div>
        )}
        <div className="per-row">
          <label>壁纸不透明度<em>调低可弱化壁纸的存在感</em></label>
          <input
            className="md-slider" type="range" min={20} max={100} step={1}
            value={Math.round(wall.opacity * 100)} aria-label="壁纸不透明度"
            onChange={(ev) => setWall({ opacity: Number(ev.target.value) / 100 })}
          />
          <span className="per-val">{Math.round(wall.opacity * 100)}%</span>
        </div>
      </section>

      <section className="per-block">
        <div className="per-block-head">
          <Eye size={20} style={{ color: 'var(--md-primary)' }} />
          <b>窗格可读性</b>
          <span>壁纸启用时，内容窗格会自动半透明并模糊背后的壁纸</span>
        </div>
        <div className="per-row">
          <label>
            <Contrast size={16} style={{ verticalAlign: -3, marginRight: 6 }} />
            窗格背景模糊<em>越高文字越清楚，壁纸越朦胧</em>
          </label>
          <input
            className="md-slider" type="range" min={0} max={24} step={1}
            value={wall.cardBlur} aria-label="窗格背景模糊"
            onChange={(ev) => setWall({ cardBlur: Number(ev.target.value) })}
          />
          <span className="per-val">{wall.cardBlur} px</span>
        </div>
        <div className="per-row">
          <label>窗格不透明度<em>越低壁纸透过越多</em></label>
          <input
            className="md-slider" type="range" min={30} max={100} step={1}
            value={wall.cardAlpha} aria-label="窗格不透明度"
            onChange={(ev) => setWall({ cardAlpha: Number(ev.target.value) })}
          />
          <span className="per-val">{wall.cardAlpha}%</span>
        </div>
      </section>
    </div>
  );
}
