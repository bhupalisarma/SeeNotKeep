import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Lets a page put its one action in the header (the viewer's "Close document"). Pages pass a
 * stable callback (useCallback) or null; the header renders the button.
 */
interface HeaderActionState {
  onClose: (() => void) | null;
  setOnClose: (fn: (() => void) | null) => void;
}

const Ctx = createContext<HeaderActionState>({ onClose: null, setOnClose: () => {} });

export function HeaderActionProvider({ children }: { children: ReactNode }) {
  const [onClose, setState] = useState<(() => void) | null>(null);
  const setOnClose = (fn: (() => void) | null) => setState(() => fn);
  return <Ctx.Provider value={{ onClose, setOnClose }}>{children}</Ctx.Provider>;
}

export function useHeaderClose(): (() => void) | null {
  return useContext(Ctx).onClose;
}

/** Shows a header "Close document" button while `fn` is non-null. */
export function useSetHeaderClose(fn: (() => void) | null): void {
  const { setOnClose } = useContext(Ctx);
  useEffect(() => {
    setOnClose(fn);
    return () => setOnClose(null);
    // setOnClose changes identity on every provider render but always wraps the same state
    // setter, so it is deliberately left out of the deps (including it would loop).
  }, [fn]);
}
