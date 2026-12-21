import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GrocyBackend,
  buildPhpIniContent,
  renderBackendErrorPageHtml,
  resolvePhpBinaryPath,
  resolveStaticFileInside,
} from '../../src-electron/backend.js';
import {
  GROCY_PANTRY_INTEGRATION_ID,
  PANTRY_OPERATIONS,
  PantryCompanion,
  type PantryIntegrationClient,
} from '../../src-electron/pantry-companion.js';
import {
  buildKitchenAssistantMessages,
  extractSuggestedShoppingItems,
} from '../../src-nimi/kitchen-assistant.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(testDir, '..', '..');

function isoDaysFromNow(days: number): string {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

describe('Real Upstream Grocy PHP + SQLite Backend & Pantry Companion', () => {
  let tempUserDataDir: string;
  let backend: GrocyBackend;
  let readyPort: number;
  let dataDir: string;

  beforeAll(async () => {
    const composerAutoload = path.join(appRoot, 'packages', 'autoload.php');
    if (!existsSync(composerAutoload)) {
      throw new Error(
        `Missing Grocy Composer artifacts at ${composerAutoload} (composer.json uses vendor-dir "packages"). Run "pnpm run build:grocy-runtime" (or "composer install --no-dev") before running tests.`,
      );
    }
    tempUserDataDir = await mkdtemp(path.join(os.tmpdir(), 'grocy-nimi-test-'));
    backend = new GrocyBackend({
      appRoot,
      userDataDir: tempUserDataDir,
      packaged: false,
      injectNimiOverlay: false,
    });
    const state = await backend.waitForReady();
    readyPort = state.port;
    dataDir = state.dataDir;
  });

  afterAll(async () => {
    backend?.stop();
    if (tempUserDataDir) {
      await rm(tempUserDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('starts real upstream Grocy PHP + SQLite, runs migrations, and rejects missing host keys', async () => {
    expect(existsSync(path.join(dataDir, 'grocy.db'))).toBe(true);

    const unauthorized = await fetch(`http://127.0.0.1:${readyPort}/api/system/info`);
    expect(unauthorized.status).toBe(403);

    const infoResp = await backend.apiRequest('/api/system/info');
    expect(infoResp.status).toBe(200);
    const info = (await infoResp.json()) as {
      grocy_version: { Version: string };
      php_version: string;
      sqlite_version: string;
    };
    expect(info.grocy_version.Version).toBe('4.8.0');
    expect(info.php_version).toMatch(/^8\.5\./u);
    expect(info.sqlite_version).toMatch(/^3\./u);
  });

  it('creates real SQLite master data, adds expiring stock, queries via PantryCompanion, adds shopping items, and consumes stock', async () => {
    // 1. Create a real storage location and quantity unit in Grocy SQLite
    const locResp = await backend.apiRequest('/api/objects/locations', '', {
      method: 'POST',
      body: JSON.stringify({ name: 'Main Fridge', description: 'Chilled shelf' }),
    });
    expect(locResp.status).toBe(200);
    const { created_object_id: locationId } = (await locResp.json()) as { created_object_id: string };

    const quResp = await backend.apiRequest('/api/objects/quantity_units', '', {
      method: 'POST',
      body: JSON.stringify({ name: 'Carton', name_plural: 'Cartons' }),
    });
    expect(quResp.status).toBe(200);
    const { created_object_id: quId } = (await quResp.json()) as { created_object_id: string };

    // 2. Create a real product in Grocy SQLite
    const productResp = await backend.apiRequest('/api/objects/products', '', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Organic Oat Milk',
        description: 'Unsweetened barista blend',
        location_id: Number(locationId),
        qu_id_purchase: Number(quId),
        qu_id_stock: Number(quId),
        min_stock_amount: 1,
        default_best_before_days: 7,
      }),
    });
    expect(productResp.status).toBe(200);
    const { created_object_id: createdProductId } = (await productResp.json()) as { created_object_id: string };
    const productId = Number(createdProductId);
    expect(productId).toBeGreaterThan(0);

    // 3. Add a real expiring stock batch (due in 2 days)
    const dueDate = isoDaysFromNow(2);
    const addStockResp = await backend.apiRequest(`/api/stock/products/${productId}/add`, '', {
      method: 'POST',
      body: JSON.stringify({
        amount: 3,
        best_before_date: dueDate,
        transaction_type: 'purchase',
        price: 4.5,
      }),
    });
    expect(addStockResp.status).toBe(200);

    // 4. Exercise PantryCompanion operations directly against the live PHP + SQLite backend
    const mockIntegration: PantryIntegrationClient = {
      registerProvider: vi.fn(),
      pollProvider: vi.fn(),
      completeProvider: vi.fn(),
      unregisterProvider: vi.fn(),
    };
    const companion = new PantryCompanion(mockIntegration, backend);
    const signal = new AbortController().signal;

    const stockResult = (await companion.executeOperation('pantry.list_stock', '{}', signal)) as {
      items: Array<{ product_id: number; product_name: string; amount: number; best_before_date: string }>;
      count: number;
    };
    expect(stockResult.count).toBeGreaterThanOrEqual(1);
    const oatMilkRow = stockResult.items.find((item) => item.product_id === productId);
    expect(oatMilkRow).toBeDefined();
    expect(oatMilkRow?.product_name).toBe('Organic Oat Milk');
    expect(oatMilkRow?.amount).toBe(3);
    expect(oatMilkRow?.best_before_date).toBe(dueDate);

    const expiringResult = (await companion.executeOperation(
      'pantry.list_expiring_stock',
      JSON.stringify({ due_soon_days: 5 }),
      signal,
    )) as {
      due_soon_days: number;
      due_products: Array<{ product_id: number; product_name: string; amount: number; best_before_date: string }>;
      overdue_products: unknown[];
      expired_products: unknown[];
      missing_products: unknown[];
    };
    expect(expiringResult.due_soon_days).toBe(5);
    expect(expiringResult.due_products.some((p) => p.product_id === productId && p.product_name === 'Organic Oat Milk')).toBe(true);

    // 5. Add a freeform shopping list note via PantryCompanion and verify it persisted in SQLite
    const noteAdd = (await companion.executeOperation(
      'pantry.add_shopping_item',
      JSON.stringify({ note: 'Fresh Basil', amount: 2 }),
      signal,
    )) as { added: boolean; mode: string; created_object_id: number; note: string; amount: number };
    expect(noteAdd.added).toBe(true);
    expect(noteAdd.mode).toBe('note');
    expect(noteAdd.created_object_id).toBeGreaterThan(0);

    // 6. Add a product-linked shopping item via PantryCompanion
    const prodAdd = (await companion.executeOperation(
      'pantry.add_shopping_item',
      JSON.stringify({ note: 'Backup carton', amount: 1, product_id: productId }),
      signal,
    )) as { added: boolean; mode: string; product_id: number };
    expect(prodAdd.added).toBe(true);
    expect(prodAdd.mode).toBe('product');

    const shopResp = await backend.apiRequest('/api/objects/shopping_list');
    expect(shopResp.status).toBe(200);
    const shopItems = (await shopResp.json()) as Array<{ note?: string; product_id?: number; amount?: number }>;
    expect(shopItems.some((item) => item.note === 'Fresh Basil' && Number(item.amount) === 2)).toBe(true);
    expect(shopItems.some((item) => Number(item.product_id) === productId)).toBe(true);

    // 7. Consume 1 unit of stock via PantryCompanion and verify SQLite stock updates from 3 -> 2
    const consumeResult = (await companion.executeOperation(
      'pantry.consume_stock',
      JSON.stringify({ product_id: productId, amount: 1 }),
      signal,
    )) as { consumed: boolean; product_id: number; amount: number };
    expect(consumeResult.consumed).toBe(true);

    const stockAfterConsume = (await companion.executeOperation('pantry.list_stock', '{}', signal)) as {
      items: Array<{ product_id: number; amount: number }>;
    };
    expect(stockAfterConsume.items.find((item) => item.product_id === productId)?.amount).toBe(2);

    // 8. Validate fail-closed input guards
    await expect(
      companion.executeOperation('pantry.add_shopping_item', JSON.stringify({ note: '   ' }), signal),
    ).rejects.toThrow('PANTRY_INVALID_INPUT');
    await expect(
      companion.executeOperation('pantry.list_expiring_stock', JSON.stringify({ due_soon_days: 0 }), signal),
    ).rejects.toThrow('PANTRY_INVALID_INPUT');
    await expect(
      companion.executeOperation('pantry.consume_stock', JSON.stringify({ product_id: productId, amount: -1 }), signal),
    ).rejects.toThrow('PANTRY_INVALID_INPUT');
    await expect(
      companion.executeOperation('pantry.list_stock', JSON.stringify({ unexpected: true }), signal),
    ).rejects.toThrow('PANTRY_INVALID_INPUT');

    // 9. Verify canceled and duplicate consume_stock calls NEVER double-deduct inventory
    let consumePollCount = 0;
    let resolveDuplicateTestDone!: () => void;
    const duplicateTestDone = new Promise<void>((resolve) => {
      resolveDuplicateTestDone = resolve;
    });
    const consumeComplete = vi.fn().mockImplementation(async () => {
      resolveDuplicateTestDone();
      return {};
    });
    const dedupIntegration: PantryIntegrationClient = {
      registerProvider: vi.fn().mockResolvedValue({ targetRef: 'target:grocy-dedup-1' }),
      unregisterProvider: vi.fn().mockResolvedValue({}),
      completeProvider: consumeComplete,
      pollProvider: vi.fn().mockImplementation(async () => {
        consumePollCount += 1;
        if (consumePollCount === 1) {
          // One canceled call (must deduct 0) + one real call
          return {
            calls: [
              {
                callId: 'consume-canceled-1',
                targetRef: 'target:grocy-dedup-1',
                consumerRef: 'consumer:mealie',
                operation: 'pantry.consume_stock',
                inputJson: JSON.stringify({ product_id: productId, amount: 1 }),
              },
              {
                callId: 'consume-once-1',
                targetRef: 'target:grocy-dedup-1',
                consumerRef: 'consumer:mealie',
                operation: 'pantry.consume_stock',
                inputJson: JSON.stringify({ product_id: productId, amount: 1 }),
              },
            ],
            canceledCallIds: ['consume-canceled-1'],
          };
        }
        if (consumePollCount === 2) {
          await duplicateTestDone;
          // Re-deliver the exact same callId — must NOT deduct a second time!
          return {
            calls: [
              {
                callId: 'consume-once-1',
                targetRef: 'target:grocy-dedup-1',
                consumerRef: 'consumer:mealie',
                operation: 'pantry.consume_stock',
                inputJson: JSON.stringify({ product_id: productId, amount: 1 }),
              },
            ],
            canceledCallIds: [],
          };
        }
        dedupCompanion.stop();
        return { calls: [], canceledCallIds: [] };
      }),
    };
    const dedupCompanion = new PantryCompanion(dedupIntegration, backend);
    await dedupCompanion.serve();

    expect(consumeComplete).toHaveBeenCalledTimes(1);
    expect(consumeComplete).toHaveBeenCalledWith(
      expect.objectContaining({ callId: 'consume-once-1', errorCode: '' }),
    );
    const stockAfterDedup = (await companion.executeOperation('pantry.list_stock', '{}', signal)) as {
      items: Array<{ product_id: number; amount: number }>;
    };
    // Started at 3 -> consumed 1 in step 7 -> consumed 1 in step 9 (canceled + duplicate ignored) -> 1 remaining
    expect(stockAfterDedup.items.find((item) => item.product_id === productId)?.amount).toBe(1);
  });

  it('persists SQLite stock and shopping list cleanly across backend stop and reopen', async () => {
    backend.stop();
    const reopenedBackend = new GrocyBackend({
      appRoot,
      userDataDir: tempUserDataDir,
      packaged: false,
      injectNimiOverlay: false,
    });
    backend = reopenedBackend;
    const reopenedState = await reopenedBackend.waitForReady();
    readyPort = reopenedState.port;
    dataDir = reopenedState.dataDir;

    const stockResp = await reopenedBackend.apiRequest('/api/stock');
    expect(stockResp.status).toBe(200);
    const stockRows = (await stockResp.json()) as Array<{ amount?: unknown; product?: { name?: string } }>;
    const oatMilk = stockRows.find((row) => row.product?.name === 'Organic Oat Milk');
    expect(oatMilk).toBeDefined();
    expect(Number(oatMilk?.amount)).toBe(1);

    const shopResp = await reopenedBackend.apiRequest('/api/objects/shopping_list');
    expect(shopResp.status).toBe(200);
    const shopItems = (await shopResp.json()) as Array<{ note?: string; amount?: unknown }>;
    expect(shopItems.some((item) => item.note === 'Fresh Basil' && Number(item.amount) === 2)).toBe(true);
  });

  it('blocks path traversal, backslash escape, and direct PHP/private-data static serving in grocy-router.php', async () => {
    for (const badPath of [
      '/..%5capp.php',
      '/%5c..%5ccomposer.json',
      '/css%2f..%2f..%2fcomposer.json',
      '/css/app.css::$DATA',
    ]) {
      const resp = await backend.apiRequest(badPath);
      expect(resp.status).toBe(400);
      const body = await resp.text();
      expect(body).not.toContain('"vendor-dir"');
      expect(body).not.toContain('<?php');
    }

    for (const collapsedPath of ['/../composer.json', '/%2e%2e/composer.json']) {
      const resp = await backend.apiRequest(collapsedPath);
      expect([400, 404]).toContain(resp.status);
      expect(await resp.text()).not.toContain('"vendor-dir"');
    }

    for (const blockedPhpPath of ['/index.php', '/index.php.', '/index.php%20']) {
      const resp = await backend.apiRequest(blockedPhpPath);
      expect(resp.status).not.toBe(200);
      const body = await resp.text();
      expect(body).not.toContain('<?php');
    }
  });

  it('registers io.github.nimiplatform.grocy.pantry.v1 with strict retryPolicy none and supportsCancel false', async () => {
    const registerProvider = vi.fn().mockResolvedValue({ targetRef: 'target:grocy-pantry-1' });
    const unregisterProvider = vi.fn().mockResolvedValue({});
    let resolveCompleted!: () => void;
    const completedPromise = new Promise<void>((resolve) => {
      resolveCompleted = resolve;
    });
    const completeProvider = vi.fn().mockImplementation(async () => {
      resolveCompleted();
      return {};
    });
    let pollCount = 0;

    const integration: PantryIntegrationClient = {
      registerProvider,
      unregisterProvider,
      completeProvider,
      pollProvider: vi.fn().mockImplementation(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target:grocy-pantry-1',
                consumerRef: 'consumer:mealie',
                operation: 'pantry.list_stock',
                inputJson: '{}',
              },
            ],
            canceledCallIds: [],
          };
        }
        await completedPromise;
        companion.stop();
        return { calls: [], canceledCallIds: [] };
      }),
    };

    const companion = new PantryCompanion(integration, backend);
    await companion.serve();

    expect(registerProvider).toHaveBeenCalledTimes(1);
    const registerArg = registerProvider.mock.calls[0]?.[0];
    expect(registerArg.integrationId).toBe(GROCY_PANTRY_INTEGRATION_ID);
    expect(PANTRY_OPERATIONS.every((op) => op.retryPolicy === 'none' && op.supportsCancel === false)).toBe(true);
    expect(completeProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'call-1',
        errorCode: '',
      }),
    );
    const completedPayload = JSON.parse(completeProvider.mock.calls[0]?.[0]?.resultJson ?? '{}') as {
      items?: unknown[];
      count?: number;
    };
    expect(Array.isArray(completedPayload.items)).toBe(true);
    expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target:grocy-pantry-1' });
  });

  it('renders upstream Grocy Stock Overview HTML page cleanly', async () => {
    const htmlResp = await backend.apiRequest('/stockoverview', '', {
      headers: {
        'x-nimi-forwarded-host': 'grocy.invalid',
        'x-forwarded-proto': 'https',
      },
    });
    expect(htmlResp.status).toBe(200);
    const html = await htmlResp.text();
    expect(html).toContain('Stock overview');
    expect(html).toContain("Grocy.BaseUrl = 'https://grocy.invalid/'");
    expect(html).toContain('/packages/bootstrap/dist/css/bootstrap.min.css');
  });
});

describe('AI Kitchen Assistant Helpers', () => {
  it('builds grounded prompts from expiring stock and parses missing ingredient JSON', () => {
    const messages = buildKitchenAssistantMessages('Make breakfast', {
      dueSoonDays: 7,
      dueProducts: [{ productId: 1, productName: 'Organic Oat Milk', amount: 2, bestBeforeDate: '2026-12-21' }],
      overdueProducts: [],
      expiredProducts: [],
      missingProducts: [],
      allStock: [{ productId: 1, productName: 'Organic Oat Milk', amount: 2, bestBeforeDate: '2026-12-21' }],
    });
    expect(messages[0]?.text).toContain('Organic Oat Milk');
    expect(messages[1]?.text).toBe('Make breakfast');

    const parsed = extractSuggestedShoppingItems(
      'Try oat pancakes!\n```json\n{"missing_ingredients":[{"name":"Blueberries","amount":1},{"name":"Maple Syrup","amount":1}]}\n```',
    );
    expect(parsed).toEqual([
      { name: 'Blueberries', amount: 1 },
      { name: 'Maple Syrup', amount: 1 },
    ]);
  });
});

describe('Packaging, Path Containment, Startup Error UX, and Session Invalidation Guards', () => {
  it('fails closed when packaged PHP binary or required Windows extension DLLs are missing', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'grocy-pkg-guard-'));
    try {
      expect(() => resolvePhpBinaryPath(appRoot, true, undefined, tempDir)).toThrow(
        /Bundled Grocy PHP 8\.5 runtime was not found/u,
      );
      expect(() => resolvePhpBinaryPath(appRoot, false, path.join(tempDir, 'missing-php.exe'))).toThrow(
        /Configured Grocy PHP binary was not found/u,
      );

      const fakePhpDir = path.join(tempDir, 'php');
      const fakeExtDir = path.join(fakePhpDir, 'ext');
      await mkdir(fakeExtDir, { recursive: true });
      const fakePhpExe = path.join(fakePhpDir, 'php.exe');
      await writeFile(fakePhpExe, 'stub', 'utf8');
      await writeFile(path.join(fakeExtDir, 'php_pdo_sqlite.dll'), 'stub', 'utf8');

      expect(() => buildPhpIniContent(fakePhpExe, tempDir, { packaged: true })).toThrow(
        /missing required extension DLL\(s\).*php_fileinfo\.dll/u,
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects missing Composer packages and missing PHP binaries with actionable startup errors and renders an escaped error page', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'grocy-err-ux-'));
    try {
      const missingComposerBackend = new GrocyBackend({
        appRoot: tempDir,
        userDataDir: tempDir,
        packaged: false,
      });
      await expect(missingComposerBackend.waitForReady()).rejects.toThrow(
        /packages[\\/]autoload\.php.*build:grocy-runtime/u,
      );
      missingComposerBackend.stop();

      const missingPhpBackend = new GrocyBackend({
        appRoot,
        userDataDir: tempDir,
        packaged: false,
        phpBin: path.join(tempDir, 'nope-php.exe'),
      });
      await expect(missingPhpBackend.waitForReady()).rejects.toThrow(
        /Configured Grocy PHP binary was not found/u,
      );
      missingPhpBackend.stop();

      const html = renderBackendErrorPageHtml({
        message: '<script>alert("xss")</script> Missing php_intl.dll',
        logPath: 'C:\\Users\\demo\\grocy-data\\php-errors.log',
      });
      expect(html).toContain('role="alert"');
      expect(html).toContain('action="/_nimi/retry-backend"');
      expect(html).toContain('Retry Startup');
      expect(html).toContain('grocy.db');
      expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; Missing php_intl.dll');
      expect(html).not.toContain('<script>');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('enforces canonical static file containment and blocks traversal, PHP files, dotfiles, and symlink escapes', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'grocy-static-guard-'));
    try {
      const publicDir = path.join(tempDir, 'public');
      const secretDir = path.join(tempDir, 'grocy-data');
      await mkdir(path.join(publicDir, 'css'), { recursive: true });
      await mkdir(secretDir, { recursive: true });
      const cssFile = path.join(publicDir, 'css', 'app.css');
      const phpFile = path.join(publicDir, 'index.php');
      const dotFile = path.join(publicDir, '.htaccess');
      const secretDb = path.join(secretDir, 'grocy.db');
      await writeFile(cssFile, 'body {}', 'utf8');
      await writeFile(phpFile, '<?php echo 1;', 'utf8');
      await writeFile(dotFile, 'Deny from all', 'utf8');
      await writeFile(secretDb, 'sqlite-secret', 'utf8');

      expect(resolveStaticFileInside(publicDir, '/css/app.css')).toBeTruthy();
      expect(resolveStaticFileInside(publicDir, '/../grocy-data/grocy.db')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/%2e%2e/grocy-data/grocy.db')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/..\\grocy-data\\grocy.db')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/index.php')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/index.php.')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/index.php%20')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/.htaccess')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/css/app.css%00.png')).toBeNull();
      expect(resolveStaticFileInside(publicDir, '/css/app.css::$DATA')).toBeNull();

      // Test symlink escape if permitted on the current OS
      const linkPath = path.join(publicDir, 'css', 'escape.css');
      let symlinkCreated = false;
      try {
        await symlink(secretDb, linkPath);
        symlinkCreated = true;
      } catch {
        // Windows without Developer Mode may disallow unprivileged file symlinks.
      }
      if (symlinkCreated) {
        expect(resolveStaticFileInside(publicDir, '/css/escape.css')).toBeNull();
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('resets renderer unconditionally on session invalidation without relying on cause.retryable', async () => {
    const mainSource = await readFile(path.join(appRoot, 'src-electron', 'main.ts'), 'utf8');
    expect(mainSource).toContain('onSessionInvalidated: () => {');
    expect(mainSource).toContain('void resetAccountScopedRenderer();');
    expect(mainSource).not.toContain('retryable');
  });
});
