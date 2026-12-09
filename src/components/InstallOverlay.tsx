import { Check, TriangleAlert, CircleX } from 'lucide-react';
import { useStudio } from '../store';

const R = 46;
const CIRC = 2 * Math.PI * R;

/**
 * Full-screen install indicator. Sits above every page with a blurred backdrop
 * so a long extraction cannot be mistaken for a frozen window.
 */
export function InstallOverlay() {
  const job = useStudio((s) => s.installJob);
  if (!job) return null;

  const indeterminate = job.phase === 'starting';
  const pct = Math.max(0, Math.min(100, job.percent));
  const dash = indeterminate ? CIRC * 0.28 : (CIRC * pct) / 100;

  return (
    <div className="ovl-mask install-ovl" role="dialog" aria-modal="true" aria-label={job.title}>
      <div className="ovl-card install-card">
        <div className="install-ring-wrap">
          <svg className={`install-ring ${indeterminate ? 'spin-ring' : ''}`} viewBox="0 0 112 112" width="112" height="112" aria-hidden="true">
            <circle className="install-ring-bg" cx="56" cy="56" r={R} />
            <circle
              className={`install-ring-fg ${job.phase === 'error' ? 'bad' : ''}`}
              cx="56" cy="56" r={R}
              strokeDasharray={`${dash} ${CIRC}`}
              strokeDashoffset={CIRC * 0.25}
            />
          </svg>
          <span className="install-pct">{indeterminate ? '…' : `${Math.round(pct)}%`}</span>
        </div>

        <b className="install-title">{job.title}</b>
        {job.subtitle && <span className="install-sub">{job.subtitle}</span>}
        <span className={`install-stage ${job.phase === 'error' ? 'bad' : ''}`}>{job.error || job.stage}</span>

        {job.phase === 'starting' && (
          <div className="install-dots" aria-hidden="true"><i /><i /><i /></div>
        )}
      </div>
    </div>
  );
}

/** Blocking confirm / success dialog with the same blurred backdrop. */
export function AppDialogHost() {
  const dialog = useStudio((s) => s.dialog);
  const close = useStudio((s) => s.closeDialog);
  const relaunch = () => {
    close();
    void window.studio?.app?.relaunch();
  };
  if (!dialog) return null;

  const { tone, title, message, confirmLabel, cancelLabel, restart, onConfirm, onCancel } = dialog;

  const dismiss = () => {
    close();
    onCancel?.();
  };

  return (
    <div className="ovl-mask dialog-ovl" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`ovl-card dialog-card ${tone}`}>
        <div className={`dialog-mark ${tone}`} aria-hidden="true">
          {tone === 'ok' ? <Check size={24} strokeWidth={2.6} /> : tone === 'warn' ? <TriangleAlert size={24} /> : <CircleX size={24} />}
        </div>
        <b className="dialog-title">{title}</b>
        <p className="dialog-msg">{message}</p>
        <div className="dialog-actions">
          {cancelLabel && (
            <button className="cs-text" onClick={dismiss}>{cancelLabel}</button>
          )}
          {restart && (
            <button className="cs-primary" onClick={relaunch}>立即重启</button>
          )}
          {confirmLabel && (
            <button
              className="cs-primary"
              onClick={() => { close(); onConfirm?.(); }}
            >
              {confirmLabel}
            </button>
          )}
          {!confirmLabel && !restart && (
            <button className="cs-primary" onClick={dismiss}>知道了</button>
          )}
        </div>
      </div>
    </div>
  );
}
