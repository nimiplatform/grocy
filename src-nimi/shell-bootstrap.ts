import { registerNimiShellElements } from '@nimiplatform/app-shell/runtime';

declare const __NIMI_APP_SHELL_BOOTSTRAP__: unknown;

export const GROCY_APP_ID = 'io.github.nimiplatform.grocy';

export interface NimiScopeChangeDetail {
  readonly scope: { readonly signal?: AbortSignal } | null;
  readonly viewKey?: string | null;
  readonly retained?: boolean;
  readonly reason?: string;
}

export interface NimiShellSnapshotView {
  readonly viewKey: string;
}

export interface NimiShellSnapshotLike {
  readonly revoked?: boolean;
  readonly view?: NimiShellSnapshotView | null;
}

export interface GrocyShellLifecycleTarget extends EventTarget {
  readonly snapshot?: NimiShellSnapshotLike | null;
}

export interface GrocyScopeLifecycleHandlers {
  readonly onConnected?: (detail: NimiScopeChangeDetail) => void;
  readonly onTransientDisconnect?: (detail: NimiScopeChangeDetail) => void;
  readonly onAccountRevoked?: (detail: NimiScopeChangeDetail) => void;
}

let initialized = false;

/**
 * Registers the native `<nimi-shell>` custom elements once, injects
 * `#nimi-shell-bootstrap` into `<head>`, and mounts a single empty
 * `<nimi-shell>` sibling on `document.body` outside Grocy's layout chrome.
 */
export function initNimiShellForGrocy(): void {
  if (initialized || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  if (
    !document.getElementById('nimi-shell-bootstrap')
    && typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== 'undefined'
  ) {
    const script = document.createElement('script');
    script.type = 'application/json';
    script.id = 'nimi-shell-bootstrap';
    script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
    document.head.appendChild(script);
  }

  registerNimiShellElements();

  if (!document.querySelector('nimi-shell') && document.body) {
    const shell = document.createElement('nimi-shell');
    shell.setAttribute('app-id', GROCY_APP_ID);
    document.body.appendChild(shell);
  }
}

/**
 * Attaches passive App Shell 0.28.0 lifecycle handling to `<nimi-shell>`.
 * - Late mount checks `snapshot.revoked` immediately and initializes `lastViewKey`
 *   from `snapshot.view?.viewKey ?? null` (never treating `view === null` as revocation).
 * - Same-view transient disconnect (`retained: true`, unchanged `viewKey`) cancels in-flight
 *   AI streams without wiping user prompt or generated drafts.
 * - Explicit revocation, sign-out, `session-changed`, or `viewKey` switch immediately aborts
 *   active work and clears account-scoped AI & Mealie handoff state while preserving local Grocy SQLite data.
 */
export function attachGrocyScopeLifecycle(
  shellElement: GrocyShellLifecycleTarget | null,
  handlers: GrocyScopeLifecycleHandlers,
): () => void {
  if (!shellElement) {
    return () => undefined;
  }

  const readSnapshotViewKey = (): string | null =>
    shellElement.snapshot?.view?.viewKey ?? null;

  let lastViewKey: string | null = null;

  if (shellElement.snapshot?.revoked === true) {
    handlers.onAccountRevoked?.({
      scope: null,
      viewKey: null,
      retained: false,
      reason: 'revoked',
    });
  } else {
    lastViewKey = readSnapshotViewKey();
  }

  const handleScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<NimiScopeChangeDetail>).detail;
    if (!detail) return;

    const previousViewKey = lastViewKey;
    const nextViewKey = detail.viewKey !== undefined
      ? detail.viewKey
      : readSnapshotViewKey();
    const viewSwitched = previousViewKey !== null
      && nextViewKey !== null
      && nextViewKey !== previousViewKey;

    if (detail.scope) {
      lastViewKey = nextViewKey;
      if (viewSwitched) {
        handlers.onAccountRevoked?.(detail);
      }
      handlers.onConnected?.(detail);
      return;
    }

    const isAccountBoundary =
      shellElement.snapshot?.revoked === true
      || detail.reason === 'signed-out'
      || detail.reason === 'revoked'
      || detail.reason === 'session-changed'
      || viewSwitched;

    if (isAccountBoundary) {
      lastViewKey =
        shellElement.snapshot?.revoked === true
        || detail.reason === 'revoked'
        || detail.reason === 'signed-out'
          ? null
          : nextViewKey;
      handlers.onAccountRevoked?.(detail);
      return;
    }

    if (nextViewKey !== null) {
      lastViewKey = nextViewKey;
    }
    handlers.onTransientDisconnect?.(detail);
  };

  const handleRevoked = (): void => {
    lastViewKey = null;
    handlers.onAccountRevoked?.({
      scope: null,
      viewKey: null,
      retained: false,
      reason: 'revoked',
    });
  };

  shellElement.addEventListener('nimi:scope-change', handleScopeChange);
  shellElement.addEventListener('nimi:revoked', handleRevoked);

  return () => {
    shellElement.removeEventListener('nimi:scope-change', handleScopeChange);
    shellElement.removeEventListener('nimi:revoked', handleRevoked);
  };
}
