import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, PointerEvent } from 'react';
import { Check, ChevronDown, Download, Link2Off, Plus, RotateCcw, TriangleAlert, Upload, X } from 'lucide-react';
import { ApiError, getShareDetails, revokeShare } from '../lib/api';
import type { ShareDetails } from '../lib/api';
import { describeUserAgent, formatLogTime, LOG_RESULT, restoreSummary, STATUS_MONO } from '../lib/format';
import { downloadBackup, loadLinks, mergeLinks, parseBackup, removeLink, saveLinks } from '../lib/storage';
import type { StoredLink } from '../lib/storage';
import { Button, ButtonLink } from '../components/Button';
import { Countdown } from '../components/Countdown';
import { HoldButton } from '../components/HoldButton';
import { Icon } from '../components/Icon';
import { RollingNumber } from '../components/RollingNumber';

type Remote =
  | { kind: 'loading' }
  | { kind: 'ok'; details: ShareDetails }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

type Notice = { kind: 'restore' | 'error'; text: string };

const CONCURRENCY = 4;
const SPRING_MS = 220;

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Could not load this link.';
}

async function fetchRemote(link: StoredLink): Promise<Remote> {
  try {
    const details = await getShareDetails(link.id, link.manageToken);
    return details ? { kind: 'ok', details } : { kind: 'missing' };
  } catch (err) {
    return { kind: 'error', message: errorText(err) };
  }
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function LinksPage() {
  const [links, setLinks] = useState<StoredLink[]>(() => loadLinks());
  const [remote, setRemote] = useState<Record<string, Remote>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [openLogs, setOpenLogs] = useState<Set<string>>(() => new Set());
  const [revoking, setRevoking] = useState<Set<string>>(() => new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  /** Fetches statuses, at most CONCURRENCY at a time. `silent` keeps current values on screen. */
  const refresh = useCallback(async (targets: StoredLink[], silent = false) => {
    if (!silent) {
      setRemote((r) => ({ ...r, ...Object.fromEntries(targets.map((l) => [l.id, { kind: 'loading' } as Remote])) }));
    }
    const queue = [...targets];
    const worker = async () => {
      for (let l = queue.shift(); l; l = queue.shift()) {
        const result = await fetchRemote(l);
        setRemote((r) => ({ ...r, [l.id]: result }));
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  }, []);

  useEffect(() => {
    void refresh(loadLinks());
  }, [refresh]);

  // ---- Layout Spring (FLIP): rows below a removed row glide up with a slight spring. ----
  const rowEls = useRef(new Map<string, HTMLLIElement>());
  const before = useRef<Map<string, number> | null>(null);
  const captureLayout = () => {
    before.current = new Map([...rowEls.current].map(([id, el]) => [id, el.getBoundingClientRect().top]));
  };
  useLayoutEffect(() => {
    const prev = before.current;
    before.current = null;
    if (!prev || reducedMotion()) return;
    // Read every position first, then write: interleaving reads and writes would force one
    // synchronous reflow per row (layout thrash).
    const moved: Array<[HTMLLIElement, number]> = [];
    for (const [id, el] of rowEls.current) {
      const top = prev.get(id);
      const delta = top === undefined ? 0 : top - el.getBoundingClientRect().top;
      if (delta) moved.push([el, delta]);
    }
    if (moved.length === 0) return;
    for (const [el, delta] of moved) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${delta}px)`;
    }
    void document.body.offsetHeight; // one reflow commits all inverted positions
    for (const [el] of moved) {
      el.style.transition = `transform ${SPRING_MS}ms var(--ease-spring)`;
      el.style.transform = '';
      el.addEventListener('transitionend', () => { el.style.transition = ''; }, { once: true });
    }
  }, [links]);

  // A countdown that reaches zero re-checks that link once (never loops on clock skew).
  const recheckedFor = useRef(new Map<string, string>());
  const onExpire = useCallback((link: StoredLink, expiresAt: string) => {
    if (recheckedFor.current.get(link.id) === expiresAt) return;
    recheckedFor.current.set(link.id, expiresAt);
    void refresh([link], true);
  }, [refresh]);

  async function onRevoke(link: StoredLink) {
    setRevoking((s) => new Set(s).add(link.id));
    try {
      const revoked = await revokeShare(link.id, link.manageToken);
      if (!revoked) {
        setRemote((r) => ({ ...r, [link.id]: { kind: 'missing' } }));
      } else {
        // Seal Morph: the 204 is the real confirmation; show REVOKED now, then re-sync quietly.
        setRemote((r) => {
          const cur = r[link.id];
          return cur?.kind === 'ok' ? { ...r, [link.id]: { kind: 'ok', details: { ...cur.details, status: 'REVOKED' } } } : r;
        });
        void refresh([link], true);
      }
    } catch (err) {
      setNotice({ kind: 'error', text: `Couldn’t revoke the link for ${link.recipient}. ${errorText(err)}` });
    } finally {
      setRevoking((s) => {
        const n = new Set(s);
        n.delete(link.id);
        return n;
      });
    }
  }

  function onRemove(link: StoredLink) {
    if (!window.confirm(`Remove the link for ${link.recipient} from this device?`)) return;
    captureLayout();
    removeLink(link.id);
    setLinks(loadLinks());
  }

  function toggleLog(id: string) {
    setOpenLogs((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function onRestore(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow choosing the same file again
    if (!file) return;
    const parsed = parseBackup(await file.text());
    if (!parsed.ok) return setNotice({ kind: 'error', text: parsed.error });
    const current = loadLinks();
    const { links: merged, added } = mergeLinks(current, parsed.links);
    saveLinks(merged);
    setLinks(merged);
    setNotice({ kind: 'restore', text: restoreSummary(added, parsed.links.length - added, parsed.skipped) });
    const currentIds = new Set(current.map((l) => l.id));
    void refresh(merged.filter((l) => !currentIds.has(l.id)));
  }

  const n = links.length;
  const chooseRestore = () => fileRef.current?.click();

  return (
    <section className="links-page" aria-labelledby="links-title">
      <div className="links-head">
        <div className="links-head__title">
          <p className="mono-label" data-testid="links-count">{n} link{n === 1 ? '' : 's'} on this device</p>
          <h1 id="links-title" className="h1-page">My links</h1>
        </div>
        <div className="links-head__actions">
          <Button variant="secondary" icon={Download} onClick={() => downloadBackup(links)} disabled={n === 0}>Back up</Button>
          <Button variant="secondary" icon={Upload} onClick={chooseRestore}>Restore</Button>
        </div>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onRestore} data-testid="restore-input" />
      </div>

      {notice && (
        <div className={`links-notice mono-data links-notice--${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          <Icon icon={notice.kind === 'error' ? TriangleAlert : Check} size={16} className="links-notice__icon" />
          <span className="links-notice__text">{notice.text}</span>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setNotice(null)}>
            <Icon icon={X} size={16} />
          </button>
        </div>
      )}

      {n === 0 ? (
        <div className="links-empty">
          <Icon icon={Link2Off} size={20} className="links-empty__icon" />
          <h2 className="h2">No links on this device yet</h2>
          <p className="body-2">
            Links you create here appear in this list. Made them in another browser? Restore them from your backup file.
          </p>
          <div className="links-empty__actions">
            <ButtonLink to="/" variant="primary" icon={Plus}>Create a link</ButtonLink>
            <Button variant="secondary" icon={Upload} onClick={chooseRestore}>Restore from backup</Button>
          </div>
        </div>
      ) : (
        <ul className="link-rows">
          {links.map((l) => (
            <LinkRow
              key={l.id}
              link={l}
              remote={remote[l.id] ?? { kind: 'loading' }}
              logOpen={openLogs.has(l.id)}
              revoking={revoking.has(l.id)}
              rowRef={(el) => {
                if (el) rowEls.current.set(l.id, el);
                else rowEls.current.delete(l.id);
              }}
              onToggleLog={() => toggleLog(l.id)}
              onRevoke={() => void onRevoke(l)}
              onRemove={() => onRemove(l)}
              onRetry={() => void refresh([l])}
              onExpire={onExpire}
            />
          ))}
        </ul>
      )}

      <p className="mono-label links-footer">
        Share links aren’t stored here — they contain the key. Keep the message you sent.
      </p>
    </section>
  );
}

function LinkRow({ link, remote, logOpen, revoking, rowRef, onToggleLog, onRevoke, onRemove, onRetry, onExpire }: {
  link: StoredLink;
  remote: Remote;
  logOpen: boolean;
  revoking: boolean;
  rowRef: (el: HTMLLIElement | null) => void;
  onToggleLog: () => void;
  onRevoke: () => void;
  onRemove: () => void;
  onRetry: () => void;
  onExpire: (link: StoredLink, expiresAt: string) => void;
}) {
  const d = remote.kind === 'ok' ? remote.details : null;
  const status = d ? d.status : remote.kind === 'missing' ? 'NOT_FOUND' : remote.kind === 'error' ? 'UNKNOWN' : null;
  const loading = remote.kind === 'loading';
  const logId = `log-${link.id}`;
  const expire = useCallback(() => d && onExpire(link, d.expiresAt), [d, link, onExpire]);

  // Directional Hover: the tint enters from (and leaves toward) the pointer's side.
  const [hoverFrom, setHoverFrom] = useState<'top' | 'bottom'>('top');
  const side = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHoverFrom(e.clientY < r.top + r.height / 2 ? 'top' : 'bottom');
  };

  const tone = status === 'ACTIVE' ? 'ok' : status === 'REVOKED' ? 'danger' : 'muted';
  const statusCell = loading ? <span className="skel skel--status" /> : (
    <span key={status} className={`status status--${tone} handoff`} data-testid="row-status">
      <span className="status__dot" aria-hidden="true" />
      {status === 'UNKNOWN' ? 'Unknown' : STATUS_MONO[status!]}
    </span>
  );
  const leftCell = loading ? <span className="skel skel--left" /> : (
    <span key={status} className="handoff">
      <span className="cell-label">Left </span>
      <span className="value" data-testid="row-left">
        {d?.status === 'ACTIVE' ? <Countdown to={d.expiresAt} variant="short" onExpire={expire} /> : '—'}
      </span>
    </span>
  );
  const viewsCell = loading ? <span className="skel skel--views" /> : (
    <span key={remote.kind} className="handoff">
      <span className="cell-label">Views </span>
      <span className="value" data-testid="row-views">
        {d ? <><RollingNumber value={d.viewCount} /> / {d.maxViews ?? 'NO LIMIT'}</> : '—'}
      </span>
    </span>
  );

  return (
    <li
      ref={rowRef}
      className="link-row"
      data-testid="link-card"
      data-hover-from={hoverFrom}
      onPointerEnter={side}
      onPointerLeave={side}
    >
      <div className="link-row__grid">
        <div className="link-row__status mono-data">{statusCell}</div>
        <div className="link-row__who">
          <span className="link-row__recipient">{link.recipient}</span>
          <span className="link-row__purpose">{link.purpose}</span>
          {remote.kind === 'error' && <span className="link-row__error">{remote.message}</span>}
          {remote.kind === 'missing' && (
            <span className="link-row__note">The server no longer has this link. Links are deleted 30 days after they expire.</span>
          )}
        </div>
        <div className="link-row__left mono-data">{leftCell}</div>
        <div className="link-row__views mono-data">{viewsCell}</div>
        <div className="link-row__actions">
          {d && (
            <button
              type="button"
              className="btn btn--text log-toggle"
              aria-expanded={logOpen}
              aria-controls={logId}
              onClick={onToggleLog}
            >
              <span className="hide-phone">Log</span>
              <span className="show-phone">Access log</span>
              <Icon icon={ChevronDown} size={16} className="log-toggle__chev" />
            </button>
          )}
          {d?.status === 'ACTIVE' && (
            <HoldButton
              label="Hold to revoke"
              ariaLabel={`Hold to revoke the link for ${link.recipient}`}
              busyLabel="Revoking…"
              busy={revoking}
              onConfirm={onRevoke}
            />
          )}
          {remote.kind === 'missing' && <Button variant="text" mobileBlock={false} onClick={onRemove}>Remove</Button>}
          {remote.kind === 'error' && <Button variant="text" mobileBlock={false} icon={RotateCcw} onClick={onRetry}>Retry</Button>}
        </div>
      </div>

      {d && (
        <div id={logId} className="log-region" data-open={logOpen} role="region" aria-label={`Access log for ${link.recipient}`}>
          <div className="log-region__inner">
            {d.logs.length === 0 ? (
              <p className="mono-data log-empty">No one has opened this link yet.</p>
            ) : (
              <ul className="log-list mono-data">
                {d.logs.map((e, i) => {
                  const r = LOG_RESULT[e.result] ?? { label: e.result, blocked: true };
                  return (
                    <li key={i} className="log-entry" data-testid="log-entry">
                      <span>{formatLogTime(e.viewedAt)}</span>
                      <span className={r.blocked ? 'log-entry__blocked' : 'value'}>{r.label}</span>
                      <span>{e.ip ?? '—'}</span>
                      <span title={e.userAgent ?? ''}>{describeUserAgent(e.userAgent)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
