import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ChangeEvent, FormEvent } from 'react';
import { FileImage } from 'lucide-react';
import { ApiError, createShare } from '../lib/api';
import { encrypt, exportKey, generateKey } from '../lib/crypto';
import { bytesToBase64 } from '../lib/encoding';
import { formatFileSize } from '../lib/format';
import { exportJpeg, loadImage, renderWatermarked } from '../lib/image';
import type { LoadedImage } from '../lib/image';
import { buildShareLink } from '../lib/link';
import { accessSummary, customSettings, maxExpiry, presetSettings, PRESETS, toDateInputValue, watermarkText } from '../lib/presets';
import type { LinkSettings, PresetId } from '../lib/presets';
import { addLink } from '../lib/storage';
import { Button } from '../components/Button';
import { DocumentFrame } from '../components/DocumentFrame';
import { DropZone } from '../components/DropZone';
import { LinkReady, PREVIEW_TRANSITION } from '../components/LinkReady';
import type { CreatedLink } from '../components/LinkReady';
import { Icon } from '../components/Icon';
import { Pill } from '../components/Pill';
import { ProgressButton } from '../components/ProgressButton';
import { TextField } from '../components/TextField';
import { WatermarkPreview } from '../components/WatermarkPreview';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_TEXT = 100;

/** The real async steps of creating a link, in order. */
type Step = 'strip' | 'encrypt' | 'upload';
const STEP_LABELS: Record<Step, string> = {
  strip: 'Removing metadata…',
  encrypt: 'Encrypting…',
  upload: 'Uploading…',
};
/** Bar position when each step starts: share of steps already completed (with a visible minimum). */
const STEP_PROGRESS: Record<Step, number> = { strip: 0.06, encrypt: 1 / 3, upload: 2 / 3 };

/** Resolves after the next frame (or 50 ms if frames are paused, e.g. in a background tab). */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => resolve();
    requestAnimationFrame(done);
    setTimeout(done, 50);
  });
}

interface ChosenFile {
  name: string;
  size: number;
  kind: 'JPEG' | 'PNG';
}

/**
 * Shared Layout Transition: runs the update inside a View Transition when supported and motion is
 * allowed; otherwise applies it directly (no-op fallback).
 */
function withViewTransition(update: () => void) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof document.startViewTransition !== 'function' || reduce) {
    update();
    return;
  }
  document.startViewTransition(() => flushSync(update));
}

export default function CreatePage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<LoadedImage | null>(null);
  const [file, setFile] = useState<ChosenFile | null>(null);
  const [recipient, setRecipient] = useState('');
  const [purpose, setPurpose] = useState('');
  const [mode, setMode] = useState<PresetId | 'custom'>('landlord');
  const [customDate, setCustomDate] = useState('');
  const [unlimited, setUnlimited] = useState(true);
  const [customViews, setCustomViews] = useState(3);
  const [step, setStep] = useState<Step | null>(null);
  const [progress, setProgress] = useState(0);
  /** True only once exportJpeg() has actually produced the metadata-free JPEG. */
  const [metadataRemoved, setMetadataRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatedLink | null>(null);

  const today = useMemo(() => new Date(), []);
  const busy = step !== null;

  // Release decoded image memory when replaced or on unmount.
  useEffect(() => () => image?.bitmap.close(), [image]);
  // Revoke the link-ready preview's object URL when it is replaced or on unmount.
  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.previewUrl);
  }, [result]);

  async function acceptFile(f: File) {
    setError(null);
    if (!['image/jpeg', 'image/png'].includes(f.type)) {
      setError('Please choose a JPEG or PNG image.');
      return;
    }
    try {
      setImage(await loadImage(f));
      setFile({ name: f.name, size: f.size, kind: f.type === 'image/png' ? 'PNG' : 'JPEG' });
      setMetadataRemoved(false);
    } catch (err) {
      setImage(null);
      setFile(null);
      setError(err instanceof Error ? err.message : 'Could not read that image.');
    }
  }

  function onFileInput(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = ''; // allow choosing the same file again
    if (f) void acceptFile(f);
  }

  function settings(now: Date): LinkSettings | string {
    if (mode === 'custom') return customSettings(customDate, unlimited ? null : customViews, now);
    return presetSettings(PRESETS.find((p) => p.id === mode)!, now);
  }
  const currentSettings = settings(new Date());

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const r = recipient.trim();
    const p = purpose.trim();
    if (!image) return setError('Choose an image first.');
    if (!r || !p) return setError('Fill in who it’s for and the purpose.');
    const s = settings(new Date());
    if (typeof s === 'string') return setError(s);

    /**
     * Shows a step's label before running it. flushSync commits it immediately and nextFrame lets
     * it paint, so fast steps (encryption is often sub-millisecond) are not batched away unseen.
     */
    const begin = async (next: Step) => {
      flushSync(() => {
        setStep(next);
        setProgress(STEP_PROGRESS[next]);
      });
      await nextFrame();
    };

    try {
      // 1. Watermark with the exact submitted text and export a metadata-free JPEG.
      await begin('strip');
      const canvas = document.createElement('canvas');
      renderWatermarked(canvas, image, watermarkText(r, p, today));
      const jpeg = await exportJpeg(canvas);
      setMetadataRemoved(true);

      // 2. Encrypt locally.
      await begin('encrypt');
      const key = await generateKey();
      const { iv, ciphertext } = await encrypt(key, jpeg);
      if (ciphertext.length > MAX_UPLOAD_BYTES) {
        throw new Error('This image is too large after encryption (over 5 MB). Please choose a smaller image.');
      }

      // 3. Upload only the ciphertext.
      await begin('upload');
      const created = await createShare({
        ciphertext, ivBase64: bytesToBase64(iv), recipient: r, purpose: p, expiresAt: s.expiresAt, maxViews: s.maxViews,
      });
      setProgress(1);

      const link = buildShareLink(window.location.origin, created.id, await exportKey(key));
      addLink({
        id: created.id, manageToken: created.manageToken, recipient: r, purpose: p,
        expiresAt: created.expiresAt, maxViews: s.maxViews, createdAt: new Date().toISOString(),
      });
      const previewUrl = URL.createObjectURL(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
      withViewTransition(() => {
        setStep(null);
        setResult({ link, recipient: r, expiresAt: created.expiresAt, maxViews: s.maxViews, previewUrl });
      });
    } catch (err) {
      setMetadataRemoved(false);
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setStep(null);
    }
  }

  function reset() {
    setResult(null);
    setImage(null);
    setFile(null);
    setRecipient('');
    setPurpose('');
    setMetadataRemoved(false);
    setError(null);
  }

  if (result) return <LinkReady created={result} onCreateAnother={reset} />;

  const summary = typeof currentSettings === 'string' ? currentSettings.toUpperCase() : accessSummary(currentSettings);

  return (
    <form className="create" onSubmit={onSubmit} noValidate>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFileInput}
      />

      <div className="create__head">
        <p className="mono-label">New link</p>
        <h1 className="h1">Share a view,<br />not a copy.</h1>
        <p className="create__lede body-2">
          Your ID is watermarked for one recipient and encrypted on this device. The link stops working on your terms.
        </p>
      </div>

      <div className="create__side">
        {image && file ? (
          <div className="preview-panel">
            <div className="file-row" data-testid="file-row">
              <Icon icon={FileImage} size={20} className="file-row__icon" />
              <div className="file-row__text">
                <span className="file-row__name">{file.name}</span>
                <span className="mono-data">
                  {formatFileSize(file.size)} · {file.kind} ·{' '}
                  {metadataRemoved ? <span className="value">Location data removed</span> : 'Location data will be removed'}
                </span>
              </div>
              <Button variant="text" mobileBlock={false} onClick={() => fileInput.current?.click()} disabled={busy}>
                Replace
              </Button>
            </div>
            <div className="mono-row mono-label">
              <span>Preview</span>
              <span>What they will see</span>
            </div>
            <DocumentFrame transitionName={PREVIEW_TRANSITION}>
              <WatermarkPreview image={image} text={watermarkText(recipient, purpose, today)} />
            </DocumentFrame>
            <p className="mono-data watermark-line" data-testid="watermark-line">
              Watermark · {watermarkText(recipient, purpose, today)}
            </p>
          </div>
        ) : (
          <div className="drop-panel">
            <DropZone onChoose={() => fileInput.current?.click()} onDropFile={(f) => void acceptFile(f)} />
            <div className="mono-row mono-label">
              <span>Stays on this device until encrypted</span>
              <span>Photo location data will be removed</span>
            </div>
          </div>
        )}
      </div>

      <div className="create__form">
        <div className="fields">
          <TextField label="For" placeholder="Who are you sharing with?" value={recipient} maxLength={MAX_TEXT}
            onChange={(e) => setRecipient(e.target.value)} autoComplete="off" required />
          <TextField label="Purpose" placeholder="e.g. Check-in, rental agreement" value={purpose} maxLength={MAX_TEXT}
            onChange={(e) => setPurpose(e.target.value)} autoComplete="off" required />
        </div>

        <div className="access" role="group" aria-labelledby="access-label">
          <span id="access-label" className="field__label">Access</span>
          <div className="pills">
            {PRESETS.map((p) => (
              <Pill key={p.id} selected={mode === p.id} onClick={() => setMode(p.id)}>{p.label}</Pill>
            ))}
            <Pill selected={mode === 'custom'} onClick={() => setMode('custom')}>Custom</Pill>
          </div>
          {mode === 'custom' && (
            <div className="custom-access">
              <TextField label="Expires on" type="date" value={customDate} min={toDateInputValue(today)}
                max={toDateInputValue(maxExpiry(today))} onChange={(e) => setCustomDate(e.target.value)} required />
              <div className="custom-access__views">
                <label className="check">
                  <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
                  No view limit
                </label>
                {!unlimited && (
                  <TextField label="View limit" type="number" min={1} step={1} value={customViews}
                    onChange={(e) => setCustomViews(Number(e.target.value))} />
                )}
              </div>
            </div>
          )}
          <p className="mono-data" data-testid="access-summary" aria-live="polite">{summary}</p>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="submit">
          <ProgressButton busy={busy} stepLabel={step ? STEP_LABELS[step] : null} progress={progress} disabled={!image}>
            Create link
          </ProgressButton>
          <p className="submit__caption small body-2">
            {image ? 'Only the encrypted copy leaves this device.' : 'Choose a document to continue'}
          </p>
        </div>
      </div>
    </form>
  );
}
