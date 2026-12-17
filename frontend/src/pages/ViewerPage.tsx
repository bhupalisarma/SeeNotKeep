import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { Eye, FileX, RotateCcw, Timer, TriangleAlert, WifiOff } from 'lucide-react';
import { ApiError, getShareStatus, openShare } from '../lib/api';
import { parseShareLink } from '../lib/link';
import { formatExpiryShort } from '../lib/presets';
import {
  decryptShare, DecryptError, formatViewTime, unavailableContent, unavailableFromLink, unavailableFromStatus,
} from '../lib/viewer';
import type { Unavailable } from '../lib/viewer';
import { Button } from '../components/Button';
import { Countdown } from '../components/Countdown';
import { DocumentFrame } from '../components/DocumentFrame';
import { useSetHeaderClose } from '../components/HeaderAction';
import { Icon } from '../components/Icon';
import { SealedPlaceholder } from '../components/SealedPlaceholder';
import { Stamp } from '../components/Stamp';

type State =
  | { kind: 'checking' }
  | { kind: 'ready'; expiresAt: string }
  | { kind: 'opening'; expiresAt: string; step: 'open' | 'decrypt' }
  | { kind: 'viewing'; url: string; openedAt: Date; expiresAt: string }
  | { kind: 'unavailable'; reason: Unavailable; retry?: () => void };

function fromError(err: unknown): Unavailable {
  if (err instanceof ApiError && err.code === 'NETWORK') return { kind: 'NETWORK' };
  if (err instanceof ApiError && err.status === 429) return { kind: 'RATE_LIMITED', retryAfterSeconds: err.retryAfterSeconds };
  if (err instanceof ApiError) return { kind: 'ERROR', message: err.message };
  return { kind: 'ERROR', message: 'Something went wrong. Please try again.' };
}

export default function ViewerPage() {
  const { id } = useParams();
  // The key is read from the fragment, which the browser never sends to any server.
  const link = useMemo(() => parseShareLink(id, window.location.hash), [id]);
  const [state, setState] = useState<State>(() =>
    link.ok ? { kind: 'checking' } : { kind: 'unavailable', reason: unavailableFromLink(link.reason) });

  const checkStatus = useCallback(async () => {
    if (!link.ok) return;
    setState({ kind: 'checking' });
    try {
      const res = await getShareStatus(link.id);
      setState(res.status === 'ACTIVE'
        ? { kind: 'ready', expiresAt: res.expiresAt ?? '' }
        : { kind: 'unavailable', reason: unavailableFromStatus(res.status, res.expiresAt) });
    } catch (err) {
      setState({ kind: 'unavailable', reason: fromError(err), retry: () => void checkStatus() });
    }
  }, [link]);

  // Status only: link-preview bots that fetch this page never consume a view.
  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  // Revoke the object URL when it is replaced or the page unmounts.
  const viewingUrl = state.kind === 'viewing' ? state.url : null;
  useEffect(() => () => {
    if (viewingUrl) URL.revokeObjectURL(viewingUrl);
  }, [viewingUrl]);

  async function view(expiresAt: string) {
    if (!link.ok || state.kind === 'opening') return;
    setState({ kind: 'opening', expiresAt, step: 'open' });
    try {
      const res = await openShare(link.id);
      if (!res.ok) {
        return setState({ kind: 'unavailable', reason: unavailableFromStatus(res.status, expiresAt) });
      }
      const openedAt = new Date(); // the successful /open counted the view
      setState({ kind: 'opening', expiresAt, step: 'decrypt' });
      const blob = await decryptShare(link.key, res.iv, res.blob);
      setState({ kind: 'viewing', url: URL.createObjectURL(blob), openedAt, expiresAt });
    } catch (err) {
      // A decryption failure happens after the view was counted, so retrying is not offered.
      if (err instanceof DecryptError) return setState({ kind: 'unavailable', reason: { kind: 'DECRYPT', viewUsed: true } });
      setState({ kind: 'unavailable', reason: fromError(err), retry: () => void view(expiresAt) });
    }
  }

  // Closing discards the decrypted copy and shows the link's real state again (the view stays used).
  const close = useCallback(() => void checkStatus(), [checkStatus]);
  useSetHeaderClose(state.kind === 'viewing' ? close : null);

  // When the countdown runs out, ask the server instead of trusting the local clock. At most once
  // per expiry time, so a skewed client clock can never cause a request loop.
  const recheckedFor = useRef<string | null>(null);
  const recheckOnExpiry = useCallback(() => {
    if (state.kind !== 'ready' || recheckedFor.current === state.expiresAt) return;
    recheckedFor.current = state.expiresAt;
    void checkStatus();
  }, [state, checkStatus]);

  switch (state.kind) {
    case 'checking':
      return (
        <section className="viewer viewer--narrow" role="status" aria-busy="true">
          <SealedPlaceholder />
          <div className="viewer__head">
            <p className="mono-label">Checking link</p>
            <h1 className="h1-page">Checking this link…</h1>
            <p className="body-2">If the service was idle, it can take up to a minute to wake up.</p>
          </div>
        </section>
      );

    case 'ready':
    case 'opening': {
      const opening = state.kind === 'opening';
      const label = !opening ? 'View document' : state.step === 'open' ? 'Opening…' : 'Decrypting…';
      return (
        <section className="viewer viewer--narrow" aria-labelledby="viewer-title">
          <SealedPlaceholder />
          <div className="viewer__head">
            <p className="mono-label">Shared with you</p>
            <h1 id="viewer-title" className="h1-page">Someone shared a document with you.</h1>
            <p className="body-2">It’s watermarked for you and decrypts on this device only. Opening it uses one of its views.</p>
          </div>
          <div className="mono-row mono-data viewer__facts">
            <span>Expires <span className="value">{formatExpiryShort(new Date(state.expiresAt))}</span></span>
            <span>In <Countdown to={state.expiresAt} className="value" onExpire={recheckOnExpiry} /></span>
          </div>
          <div className="viewer__action">
            <Button
              variant="primary"
              icon={Eye}
              onClick={() => void view(state.expiresAt)}
              aria-disabled={opening || undefined}
              aria-busy={opening || undefined}
            >
              {label}
            </Button>
            <p className="small body-2">We never save it to your device.</p>
            <p className="visually-hidden" aria-live="polite">{opening ? label : ''}</p>
          </div>
        </section>
      );
    }

    case 'viewing':
      return <OpenDocument url={state.url} openedAt={state.openedAt} expiresAt={state.expiresAt} />;

    case 'unavailable':
      return <UnavailableView reason={state.reason} retry={state.retry} />;
  }
}

function OpenDocument({ url, openedAt, expiresAt }: { url: string; openedAt: Date; expiresAt: string }) {
  // Redaction Sweep starts only once the decrypted image has actually decoded.
  const [revealed, setRevealed] = useState(false);
  // The copy already on screen stays; the server refuses any further opens after expiry.
  const [linkExpired, setLinkExpired] = useState(false);
  const onExpire = useCallback(() => setLinkExpired(true), []);
  return (
    <section className="viewer viewer--wide" aria-label="Shared document">
      <div className="mono-row mono-data">
        <span>View counted · <span className="value">{formatViewTime(openedAt)}</span></span>
        {linkExpired
          ? <span className="value">Link expired</span>
          : <span>Link expires in <Countdown to={expiresAt} className="value" onExpire={onExpire} /></span>}
      </div>
      <DocumentFrame className="viewer__doc">
        <img
          src={url}
          alt="Shared document"
          draggable={false}
          onLoad={() => setRevealed(true)}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
        />
        <span className={['redaction', revealed && 'is-revealed'].filter(Boolean).join(' ')} aria-hidden="true" data-testid="redaction" />
      </DocumentFrame>
      <p className="small body-2">
        This copy is watermarked for the person it was shared with. Closing it doesn’t give the view back.
      </p>
    </section>
  );
}

const ICONS = { 'file-x': FileX, alert: TriangleAlert, 'wifi-off': WifiOff, timer: Timer } as const;

function UnavailableView({ reason, retry }: { reason: Unavailable; retry?: () => void }) {
  const c = unavailableContent(reason);
  return (
    <section className="viewer viewer--narrow viewer--unavailable" aria-labelledby="viewer-title" data-state={reason.kind}>
      <div className="viewer__visual">
        {'stamp' in c.visual ? (
          <Stamp tone={c.visual.tone} impact>{c.visual.stamp}</Stamp>
        ) : (
          <Icon icon={ICONS[c.visual.icon]} size={20} className={`viewer__icon viewer__icon--${c.visual.icon}`} />
        )}
      </div>
      <div className="viewer__head">
        <p className="mono-label">{c.label}</p>
        <h1 id="viewer-title" className="h1-page">{c.title}</h1>
        <p className="body-2">{c.body}</p>
      </div>
      {c.retry && retry && (
        <Button variant="secondary" icon={RotateCcw} onClick={retry}>Try again</Button>
      )}
    </section>
  );
}
