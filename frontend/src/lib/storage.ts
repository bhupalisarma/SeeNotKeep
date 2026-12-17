/** Owner-side record. NEVER contains the decryption key. */
export interface StoredLink {
  id: string;
  manageToken: string;
  recipient: string;
  purpose: string;
  expiresAt: string;
  maxViews: number | null;
  createdAt: string;
}

export const STORAGE_KEY = 'seenotkeep.links';

export function isStoredLink(v: unknown): v is StoredLink {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const isStr = (x: unknown) => typeof x === 'string' && x.length > 0;
  return (
    isStr(o.id) && isStr(o.manageToken) && isStr(o.recipient) && isStr(o.purpose) &&
    isStr(o.expiresAt) && isStr(o.createdAt) &&
    (o.maxViews === null || (typeof o.maxViews === 'number' && Number.isInteger(o.maxViews) && o.maxViews >= 1))
  );
}

function pick(l: StoredLink): StoredLink {
  // Copy known fields only, so nothing unexpected (e.g. a key) is ever persisted.
  return {
    id: l.id, manageToken: l.manageToken, recipient: l.recipient, purpose: l.purpose,
    expiresAt: l.expiresAt, maxViews: l.maxViews, createdAt: l.createdAt,
  };
}

export function loadLinks(store: Storage = localStorage): StoredLink[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isStoredLink).map(pick) : [];
  } catch {
    return [];
  }
}

export function saveLinks(links: StoredLink[], store: Storage = localStorage): void {
  store.setItem(STORAGE_KEY, JSON.stringify(links.map(pick)));
}

export function addLink(link: StoredLink, store: Storage = localStorage): void {
  saveLinks([pick(link), ...loadLinks(store).filter((l) => l.id !== link.id)], store);
}

/** Downloads stored links (manage tokens, never keys) as a JSON backup file. */
export function downloadBackup(links: StoredLink[] = loadLinks()): void {
  const blob = new Blob([JSON.stringify(links.map(pick), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `seenotkeep-links-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function removeLink(id: string, store: Storage = localStorage): void {
  saveLinks(loadLinks(store).filter((l) => l.id !== id), store);
}

/**
 * Merges imported links into existing ones, deduplicated by id. Existing entries win (they are
 * the same share; this keeps local data authoritative). Result is newest first.
 */
export function mergeLinks(existing: StoredLink[], incoming: StoredLink[]): { links: StoredLink[]; added: number } {
  const byId = new Map(existing.map((l) => [l.id, pick(l)]));
  let added = 0;
  for (const l of incoming) {
    if (!byId.has(l.id)) {
      byId.set(l.id, pick(l));
      added++;
    }
  }
  const links = [...byId.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return { links, added };
}

export const MAX_BACKUP_BYTES = 1024 * 1024;

export type ParsedBackup = { ok: true; links: StoredLink[]; skipped: number } | { ok: false; error: string };

/** Validates a backup file's text: a JSON array of links. Invalid entries are skipped and counted. */
export function parseBackup(text: string): ParsedBackup {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, error: 'That file is too large to be a SeeNotKeep backup.' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!Array.isArray(data)) return { ok: false, error: 'That file is not a SeeNotKeep backup (expected a list of links).' };
  const links = data.filter(isStoredLink).map(pick);
  if (data.length > 0 && links.length === 0) return { ok: false, error: 'No valid links were found in that file.' };
  return { ok: true, links, skipped: data.length - links.length };
}
