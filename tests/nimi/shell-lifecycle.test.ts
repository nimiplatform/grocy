import { describe, expect, it, vi } from 'vitest';

vi.mock('@nimiplatform/app-shell/runtime', () => ({
  registerNimiShellElements: vi.fn(),
}));

import {
  attachGrocyScopeLifecycle,
  type GrocyShellLifecycleTarget,
} from '../../src-nimi/shell-bootstrap.js';

function createFakeShell(snapshot?: {
  readonly revoked?: boolean;
  readonly view?: { readonly viewKey: string } | null;
}): GrocyShellLifecycleTarget & {
  snapshot?: {
    readonly revoked?: boolean;
    readonly view?: { readonly viewKey: string } | null;
  };
} {
  return Object.assign(new EventTarget(), { snapshot });
}

describe('Grocy App Shell 0.28.0 lifecycle handling', () => {
  it('invokes onAccountRevoked immediately on late mount when snapshot.revoked is true, and never treats view === null as revocation', () => {
    const revokedShell = createFakeShell({ revoked: true, view: null });
    const revokedReasons: string[] = [];
    const detachRevoked = attachGrocyScopeLifecycle(revokedShell, {
      onAccountRevoked: (detail) => revokedReasons.push(detail.reason ?? 'revoked'),
    });
    expect(revokedReasons).toEqual(['revoked']);
    detachRevoked();

    const guestShell = createFakeShell({ revoked: false, view: null });
    const guestEvents: string[] = [];
    const detachGuest = attachGrocyScopeLifecycle(guestShell, {
      onConnected: () => guestEvents.push('connected'),
      onTransientDisconnect: () => guestEvents.push('transient'),
      onAccountRevoked: () => guestEvents.push('revoked'),
    });
    expect(guestEvents).toEqual([]);
    detachGuest();
  });

  it('preserves drafts on first-time connect and same-view transient disconnect, while isolating direct connected account switches and session-changed', () => {
    const shell = createFakeShell({ revoked: false, view: null });
    const events: string[] = [];
    const detach = attachGrocyScopeLifecycle(shell, {
      onConnected: (detail) => events.push(`connected:${detail.viewKey ?? ''}`),
      onTransientDisconnect: (detail) => events.push(`transient:${detail.viewKey ?? ''}`),
      onAccountRevoked: (detail) => events.push(`revoked:${detail.reason ?? ''}:${detail.viewKey ?? ''}`),
    });

    // First-time connect (null -> view-a, retained: false) must NOT trigger revocation or wipe drafts.
    shell.snapshot = { revoked: false, view: { viewKey: 'view-a' } };
    shell.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: {
        scope: { signal: new AbortController().signal, viewKey: 'ignored-scope-key-1' },
        viewKey: 'view-a',
        retained: false,
        reason: 'connected',
      },
    }));

    // Same-view transient disconnect preserves view identity and does NOT revoke.
    shell.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: {
        scope: null,
        viewKey: 'view-a',
        retained: true,
        reason: 'transient-disconnect',
      },
    }));

    // Reconnect on same view-a (even if scope carries a different ephemeral field) does NOT revoke.
    shell.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: {
        scope: { signal: new AbortController().signal, viewKey: 'ignored-scope-key-2' },
        viewKey: 'view-a',
        retained: true,
        reason: 'connected',
      },
    }));

    // Direct connected switch view-a -> view-b triggers revocation BEFORE connected.
    shell.snapshot = { revoked: false, view: { viewKey: 'view-b' } };
    shell.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: {
        scope: { signal: new AbortController().signal },
        viewKey: 'view-b',
        retained: false,
        reason: 'connected',
      },
    }));

    // session-changed invokes onAccountRevoked immediately.
    shell.snapshot = { revoked: false, view: null };
    shell.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: {
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'session-changed',
      },
    }));

    // Explicit nimi:revoked also invokes onAccountRevoked.
    shell.snapshot = { revoked: true, view: null };
    shell.dispatchEvent(new CustomEvent('nimi:revoked'));

    expect(events).toEqual([
      'connected:view-a',
      'transient:view-a',
      'connected:view-a',
      'revoked:connected:view-b',
      'connected:view-b',
      'revoked:session-changed:',
      'revoked:revoked:',
    ]);

    detach();
    shell.dispatchEvent(new CustomEvent('nimi:revoked'));
    expect(events).toHaveLength(7);
  });

  it('initializes lastViewKey from snapshot.view.viewKey on late mount to detect a direct connected switch', () => {
    const shell = createFakeShell({ revoked: false, view: { viewKey: 'view-initial' } });
    const events: string[] = [];
    const detach = attachGrocyScopeLifecycle(shell, {
      onAccountRevoked: (detail) => events.push(`revoked:${detail.viewKey ?? ''}`),
      onConnected: (detail) => events.push(`connected:${detail.viewKey ?? ''}`),
    });

    shell.snapshot = { revoked: false, view: { viewKey: 'view-switched' } };
    shell.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: {
        scope: { signal: new AbortController().signal },
        viewKey: 'view-switched',
        retained: false,
        reason: 'connected',
      },
    }));

    expect(events).toEqual(['revoked:view-switched', 'connected:view-switched']);
    detach();
  });
});
