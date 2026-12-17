import { useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { formatViewCount } from '../lib/format';
import { formatExpiryShort, stopsWorkingText } from '../lib/presets';
import { downloadBackup } from '../lib/storage';
import { Button } from './Button';
import { CopyButton } from './CopyButton';
import { Countdown } from './Countdown';
import { DocumentFrame } from './DocumentFrame';
import { Icon } from './Icon';
import { Stamp } from './Stamp';

export interface CreatedLink {
  link: string;
  recipient: string;
  /** From the API response, not the form. */
  expiresAt: string;
  maxViews: number | null;
  /** Object URL of the exact JPEG that was encrypted and uploaded. Owned and revoked by the page. */
  previewUrl: string;
}

export const PREVIEW_TRANSITION = 'doc-preview';

/** Link ready: everything shown comes from the real creation result. */
export function LinkReady({ created, onCreateAnother }: { created: CreatedLink; onCreateAnother: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const expires = new Date(created.expiresAt);

  return (
    <section className="ready" aria-labelledby="ready-title">
      <div className="ready__main">
        <div className="ready__head">
          <p className="mono-label mono-label--accent">Link ready</p>
          <h1 id="ready-title" className="h1">Sealed for {created.recipient}.</h1>
          <p className="body-2">{stopsWorkingText(created.maxViews, expires)}</p>
        </div>

        <div className={['linkfield', canShare && 'linkfield--share'].filter(Boolean).join(' ')}>
          <input
            className="linkfield__input"
            readOnly
            value={created.link}
            aria-label="Share link"
            onFocus={(e) => e.currentTarget.select()}
          />
          <CopyButton text={created.link} onError={setError} className="linkfield__copy" />
          {canShare && (
            <button
              type="button"
              className="btn linkfield__share"
              onClick={() => navigator.share({ title: 'Document link', url: created.link }).catch(() => {})}
            >
              <Icon icon={Share2} size={16} />
              Share
            </button>
          )}
        </div>

        <div className="mono-row mono-data" data-testid="ready-facts">
          <span>Expires in <Countdown to={created.expiresAt} className="value" /></span>
          <span>Views <span className="value">{formatViewCount(0, created.maxViews)}</span></span>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="backup-prompt">
          <Icon icon={Download} size={18} className="backup-prompt__icon" />
          <div className="backup-prompt__body">
            <p className="backup-prompt__title">Back up your links</p>
            <p className="small body-2">
              Revoking needs a token saved in this browser. If you clear it or switch devices, restore from a backup file.
            </p>
            <Button variant="secondary" icon={Download} onClick={() => downloadBackup()}>Download backup</Button>
          </div>
        </div>

        <Button variant="text" mobileBlock={false} className="ready__again" onClick={onCreateAnother}>
          Create another link
        </Button>
      </div>

      <div className="ready__side">
        <DocumentFrame
          transitionName={PREVIEW_TRANSITION}
          stamp={<Stamp tone="accent" impact detail={`Expires ${formatExpiryShort(expires)}`}>Seen · Not kept</Stamp>}
        >
          <img src={created.previewUrl} alt={`Watermarked preview shared with ${created.recipient}`} draggable={false} />
        </DocumentFrame>
      </div>
    </section>
  );
}
