import { getNimiShell } from '@nimiplatform/app-shell';
import {
  addImportedMealieRecipeToShoppingList,
  addShoppingNoteToGrocy,
  fetchLiveGrocyPantrySnapshot,
  planImportedMealieRecipe,
  runKitchenAssistantStream,
  sendRecipeToMealie,
  type GrocyPantrySnapshot,
  type MealieShoppingListSummary,
  type SuggestedShoppingItem,
} from './kitchen-assistant.js';
import { attachGrocyScopeLifecycle, initNimiShellForGrocy } from './shell-bootstrap.js';

function isEmbeddedGrocyFrame(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return true;
  }
  if (window.self !== window.top) {
    return true;
  }
  return document.body?.classList.contains('embedded') ?? false;
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function mountAiKitchenModal(): void {
  if (document.getElementById('grocy-ai-kitchen-root')) {
    return;
  }

  const root = createElement('div');
  root.id = 'grocy-ai-kitchen-root';

  // On-demand floating trigger button — never modifies Grocy's navbar or chrome.
  const fab = createElement('button', 'grocy-ai-fab');
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Open AI Kitchen Assistant');
  fab.title = 'AI Kitchen Assistant (Alt+K)';
  fab.textContent = 'AI Kitchen';

  const backdrop = createElement('div', 'grocy-ai-backdrop');
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'grocy-ai-dialog-title');

  const panel = createElement('div', 'grocy-ai-panel');

  const header = createElement('div', 'grocy-ai-header');
  const titleWrap = createElement('div');
  const title = createElement('h2', 'grocy-ai-title', 'AI Kitchen Assistant');
  title.id = 'grocy-ai-dialog-title';
  const subtitle = createElement(
    'p',
    'grocy-ai-subtitle',
    'Uses your live Grocy SQLite stock and expiring items on demand.',
  );
  titleWrap.append(title, subtitle);

  const closeBtn = createElement('button', 'grocy-ai-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close AI Kitchen Assistant');
  header.append(titleWrap, closeBtn);

  const body = createElement('div', 'grocy-ai-body');
  const stockSummaryBox = createElement('div', 'grocy-ai-summary');
  const presetsRow = createElement('div', 'grocy-ai-presets');

  const promptInput = createElement('textarea', 'grocy-ai-input');
  promptInput.rows = 3;
  promptInput.placeholder = 'Ask for rescue meals using expiring stock, quick dinner ideas, or meal prep plans...';
  promptInput.setAttribute('aria-label', 'Kitchen assistant prompt');

  const actionsRow = createElement('div', 'grocy-ai-actions');
  const generateBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-primary', 'Generate Ideas');
  generateBtn.type = 'button';
  const cancelBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-secondary', 'Stop');
  cancelBtn.type = 'button';
  cancelBtn.hidden = true;
  const refreshBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-secondary', 'Refresh Stock');
  refreshBtn.type = 'button';
  actionsRow.append(generateBtn, cancelBtn, refreshBtn);

  const noticeBox = createElement('div', 'grocy-ai-notice');
  noticeBox.hidden = true;

  const outputBox = createElement('pre', 'grocy-ai-output');
  outputBox.hidden = true;

  const shoppingSection = createElement('div', 'grocy-ai-shopping');
  shoppingSection.hidden = true;

  const mealieRow = createElement('div', 'grocy-ai-mealie-row');
  mealieRow.hidden = true;
  const sendMealieBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-secondary', 'Send Recipe to Mealie');
  sendMealieBtn.type = 'button';
  sendMealieBtn.setAttribute('data-testid', 'grocy-mealie-import-btn');
  const mealieStatus = createElement('span', 'grocy-ai-mealie-status');
  mealieStatus.setAttribute('data-testid', 'grocy-mealie-import-status');
  mealieRow.append(sendMealieBtn, mealieStatus);

  const mealieFollowups = createElement('div', 'grocy-ai-mealie-followups');
  mealieFollowups.hidden = true;
  mealieFollowups.setAttribute('data-testid', 'grocy-mealie-followups');

  const importedHeader = createElement('div', 'grocy-ai-mealie-followup-title');
  importedHeader.setAttribute('data-testid', 'grocy-mealie-imported-recipe');

  const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const planRow = createElement('div', 'grocy-ai-mealie-followup-row');
  const planDateInput = createElement('input', 'grocy-ai-control-input');
  planDateInput.type = 'date';
  planDateInput.value = tomorrowIso;
  planDateInput.setAttribute('aria-label', 'Mealie meal plan date');
  planDateInput.setAttribute('data-testid', 'grocy-mealie-plan-date');
  const planMealieBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-small', 'Add to Mealie Meal Plan');
  planMealieBtn.type = 'button';
  planMealieBtn.setAttribute('data-testid', 'grocy-mealie-plan-btn');
  const planStatus = createElement('span', 'grocy-ai-mealie-status');
  planStatus.setAttribute('data-testid', 'grocy-mealie-plan-status');
  planRow.append(planDateInput, planMealieBtn, planStatus);

  const shopRow = createElement('div', 'grocy-ai-mealie-followup-row');
  const shopListSelect = createElement('select', 'grocy-ai-control-input');
  shopListSelect.setAttribute('aria-label', 'Mealie shopping list');
  shopListSelect.setAttribute('data-testid', 'grocy-mealie-list-select');
  const shopMealieBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-small', 'Add Ingredients to Mealie List');
  shopMealieBtn.type = 'button';
  shopMealieBtn.setAttribute('data-testid', 'grocy-mealie-shop-btn');
  const shopStatus = createElement('span', 'grocy-ai-mealie-status');
  shopStatus.setAttribute('data-testid', 'grocy-mealie-shop-status');
  shopRow.append(shopListSelect, shopMealieBtn, shopStatus);

  mealieFollowups.append(importedHeader, planRow, shopRow);

  body.append(
    stockSummaryBox,
    presetsRow,
    promptInput,
    actionsRow,
    noticeBox,
    outputBox,
    shoppingSection,
    mealieRow,
    mealieFollowups,
  );
  panel.append(header, body);
  backdrop.append(panel);
  root.append(fab, backdrop);
  document.body.append(root);

  let latestSnapshot: GrocyPantrySnapshot | null = null;
  let latestGeneratedText = '';
  let activeImportedMealieTargetRef = '';
  let activeImportedMealieRecipeId = '';
  let activeImportedMealieRecipeName = '';
  let activeAbort: AbortController | null = null;
  let accountEpoch = 0;

  const populateMealieLists = (lists: readonly MealieShoppingListSummary[]) => {
    shopListSelect.replaceChildren();
    if (lists.length === 0) {
      const emptyOpt = createElement('option', undefined, 'No Mealie shopping lists found');
      emptyOpt.value = '';
      shopListSelect.append(emptyOpt);
      shopListSelect.disabled = true;
      shopMealieBtn.disabled = true;
      return;
    }
    shopListSelect.disabled = false;
    shopMealieBtn.disabled = false;
    for (const list of lists) {
      const opt = createElement('option', undefined, list.name);
      opt.value = list.id;
      shopListSelect.append(opt);
    }
  };

  const setNotice = (message: string | null, isError = false) => {
    if (!message) {
      noticeBox.hidden = true;
      noticeBox.textContent = '';
      noticeBox.classList.remove('grocy-ai-notice-error');
      return;
    }
    noticeBox.hidden = false;
    noticeBox.textContent = message;
    noticeBox.classList.toggle('grocy-ai-notice-error', isError);
  };

  const resetMealieHandoffState = () => {
    activeImportedMealieTargetRef = '';
    activeImportedMealieRecipeId = '';
    activeImportedMealieRecipeName = '';
    mealieFollowups.hidden = true;
    importedHeader.textContent = '';
    planStatus.textContent = '';
    shopStatus.textContent = '';
    shopListSelect.replaceChildren();
    planMealieBtn.disabled = false;
    shopMealieBtn.disabled = false;
  };

  const clearAccountScopedAiState = () => {
    accountEpoch += 1;
    activeAbort?.abort();
    activeAbort = null;
    generateBtn.disabled = false;
    cancelBtn.hidden = true;
    sendMealieBtn.disabled = false;
    latestGeneratedText = '';
    promptInput.value = '';
    outputBox.hidden = true;
    outputBox.textContent = '';
    shoppingSection.hidden = true;
    shoppingSection.replaceChildren();
    mealieRow.hidden = true;
    mealieStatus.textContent = '';
    resetMealieHandoffState();
    setNotice(null);
  };

  attachGrocyScopeLifecycle(getNimiShell(), {
    onTransientDisconnect: () => {
      // Transient disconnect on the same view: abort active AI stream while preserving user drafts.
      activeAbort?.abort();
    },
    onAccountRevoked: () => {
      clearAccountScopedAiState();
    },
  });

  const presetPrompts = [
    {
      label: 'Rescue expiring items',
      prompt: 'Suggest 2 zero-waste rescue recipes that prioritize my soon-to-expire and overdue Grocy stock first.',
    },
    {
      label: '20-min weeknight dinner',
      prompt: 'Give me one fast 20-minute dinner recipe using what is currently in my Grocy stock.',
    },
    {
      label: 'Smart restock checklist',
      prompt: 'Review my low-stock and expiring items and recommend a concise restock plan.',
    },
  ];

  for (const preset of presetPrompts) {
    const chip = createElement('button', 'grocy-ai-chip', preset.label);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      promptInput.value = preset.prompt;
      promptInput.focus();
    });
    presetsRow.append(chip);
  }

  const renderStockSummary = (snapshot: GrocyPantrySnapshot) => {
    stockSummaryBox.replaceChildren();
    const heading = createElement(
      'div',
      'grocy-ai-summary-head',
      `Live Grocy Stock: ${snapshot.allStock.length} in stock · ${snapshot.dueProducts.length} due within ${snapshot.dueSoonDays}d · ${snapshot.overdueProducts.length} overdue · ${snapshot.expiredProducts.length} expired`,
    );
    stockSummaryBox.append(heading);

    const urgent = [...snapshot.dueProducts, ...snapshot.overdueProducts].slice(0, 6);
    if (urgent.length > 0) {
      const list = createElement('div', 'grocy-ai-summary-tags');
      for (const item of urgent) {
        const tag = createElement(
          'span',
          'grocy-ai-summary-tag',
          `${item.productName} (${item.amount}${item.bestBeforeDate ? `, due ${item.bestBeforeDate}` : ''})`,
        );
        list.append(tag);
      }
      stockSummaryBox.append(list);
    } else if (snapshot.allStock.length === 0) {
      stockSummaryBox.append(
        createElement('div', 'grocy-ai-summary-empty', 'No stock entries recorded yet. Add products and purchases in Grocy first.'),
      );
    }
  };

  const renderShoppingSuggestions = (items: readonly SuggestedShoppingItem[]) => {
    shoppingSection.replaceChildren();
    if (items.length === 0) {
      shoppingSection.hidden = true;
      return;
    }
    shoppingSection.hidden = false;
    shoppingSection.append(createElement('div', 'grocy-ai-shopping-title', 'Suggested Missing Ingredients'));
    for (const item of items) {
      const row = createElement('div', 'grocy-ai-shopping-row');
      const label = createElement('span', undefined, `${item.name} (×${item.amount})`);
      const addBtn = createElement('button', 'grocy-ai-btn grocy-ai-btn-small', 'Add to Shopping List');
      addBtn.type = 'button';
      addBtn.addEventListener('click', async () => {
        addBtn.disabled = true;
        addBtn.textContent = 'Adding...';
        try {
          await addShoppingNoteToGrocy(item.name, item.amount);
          addBtn.textContent = 'Added';
        } catch (error) {
          addBtn.disabled = false;
          addBtn.textContent = 'Add to Shopping List';
          setNotice(error instanceof Error ? error.message : 'Failed to add to shopping list.', true);
        }
      });
      row.append(label, addBtn);
      shoppingSection.append(row);
    }
  };

  const loadSnapshot = async () => {
    stockSummaryBox.textContent = 'Loading live stock from Grocy SQLite...';
    try {
      latestSnapshot = await fetchLiveGrocyPantrySnapshot(7);
      renderStockSummary(latestSnapshot);
    } catch (error) {
      stockSummaryBox.textContent = error instanceof Error ? error.message : 'Unable to read Grocy stock.';
    }
  };

  const openModal = () => {
    backdrop.hidden = false;
    setNotice(null);
    void loadSnapshot();
    promptInput.focus();
  };

  const closeModal = () => {
    activeAbort?.abort();
    activeAbort = null;
    backdrop.hidden = true;
  };

  fab.addEventListener('click', openModal);
  closeBtn.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      closeModal();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.altKey && (event.key === 'k' || event.key === 'K')) {
      event.preventDefault();
      if (backdrop.hidden) openModal();
      else closeModal();
    } else if (event.key === 'Escape' && !backdrop.hidden) {
      closeModal();
    }
  });

  refreshBtn.addEventListener('click', () => {
    void loadSnapshot();
  });

  cancelBtn.addEventListener('click', () => {
    activeAbort?.abort();
  });

  generateBtn.addEventListener('click', async () => {
    if (activeAbort) return;
    setNotice(null);
    shoppingSection.hidden = true;
    mealieRow.hidden = true;
    mealieStatus.textContent = '';
    resetMealieHandoffState();

    if (!latestSnapshot) {
      await loadSnapshot();
    }
    if (!latestSnapshot) {
      setNotice('Could not read live Grocy pantry stock.', true);
      return;
    }

    const controller = new AbortController();
    const runEpoch = accountEpoch;
    activeAbort = controller;
    generateBtn.disabled = true;
    cancelBtn.hidden = false;
    outputBox.hidden = false;
    outputBox.textContent = 'Generating kitchen ideas via Nimi Runtime...';

    try {
      const result = await runKitchenAssistantStream({
        prompt: promptInput.value,
        snapshot: latestSnapshot,
        signal: controller.signal,
        onDelta: (text) => {
          if (runEpoch !== accountEpoch) return;
          outputBox.textContent = text;
        },
      });

      if (runEpoch !== accountEpoch) {
        return;
      }

      if (result.status === 'completed') {
        latestGeneratedText = result.text;
        outputBox.textContent = result.text;
        renderShoppingSuggestions(result.suggestedShoppingItems);
        if (result.text.trim()) {
          mealieRow.hidden = false;
        }
      } else if (result.status === 'connection-required') {
        outputBox.hidden = true;
        setNotice('Configure the Kitchen Assistant model in Nimi Center to run AI generation. Your Grocy SQLite data remains untouched.');
      } else if (result.status === 'canceled') {
        setNotice('Generation canceled.');
      } else {
        setNotice(result.message, true);
      }
    } catch (error) {
      if (runEpoch !== accountEpoch) {
        return;
      }
      setNotice(error instanceof Error ? error.message : 'AI request failed.', true);
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
        generateBtn.disabled = false;
        cancelBtn.hidden = true;
      }
    }
  });

  sendMealieBtn.addEventListener('click', async () => {
    if (!latestGeneratedText.trim()) return;
    const reqEpoch = accountEpoch;
    sendMealieBtn.disabled = true;
    resetMealieHandoffState();
    mealieStatus.textContent = 'Sending to Mealie...';
    try {
      const resp = await sendRecipeToMealie(latestGeneratedText);
      if (reqEpoch !== accountEpoch) {
        return;
      }
      if (!resp.ok) {
        mealieStatus.textContent = resp.message;
        return;
      }
      mealieStatus.textContent = resp.slug
        ? `Imported to Mealie (${resp.slug}).`
        : 'Imported to Mealie.';
      if (resp.recipeId) {
        activeImportedMealieTargetRef = resp.targetRef;
        activeImportedMealieRecipeId = resp.recipeId;
        activeImportedMealieRecipeName = resp.recipeName || resp.slug || 'Imported Recipe';
        importedHeader.textContent = `Mealie Handoff Ready: ${activeImportedMealieRecipeName} (${resp.slug})`;
        populateMealieLists(resp.shoppingLists);
        mealieFollowups.hidden = false;
      }
    } catch (error) {
      if (reqEpoch !== accountEpoch) {
        return;
      }
      mealieStatus.textContent = error instanceof Error ? error.message : 'Could not send to Mealie.';
    } finally {
      if (reqEpoch === accountEpoch) {
        sendMealieBtn.disabled = false;
      }
    }
  });

  planMealieBtn.addEventListener('click', async () => {
    if (!activeImportedMealieRecipeId) return;
    const reqEpoch = accountEpoch;
    planMealieBtn.disabled = true;
    planStatus.textContent = 'Adding to Meal Plan...';
    try {
      const resp = await planImportedMealieRecipe(
        activeImportedMealieRecipeId,
        planDateInput.value,
        activeImportedMealieTargetRef,
      );
      if (reqEpoch !== accountEpoch) {
        return;
      }
      planStatus.textContent = resp.ok
        ? `Planned "${activeImportedMealieRecipeName}" for ${planDateInput.value}.`
        : resp.message;
    } catch (error) {
      if (reqEpoch !== accountEpoch) {
        return;
      }
      planStatus.textContent = error instanceof Error ? error.message : 'Could not update Mealie Meal Plan.';
    } finally {
      if (reqEpoch === accountEpoch) {
        planMealieBtn.disabled = false;
      }
    }
  });

  shopMealieBtn.addEventListener('click', async () => {
    if (!activeImportedMealieRecipeId || !shopListSelect.value) return;
    const reqEpoch = accountEpoch;
    shopMealieBtn.disabled = true;
    shopStatus.textContent = 'Adding ingredients...';
    try {
      const resp = await addImportedMealieRecipeToShoppingList(
        activeImportedMealieRecipeId,
        shopListSelect.value,
        activeImportedMealieTargetRef,
      );
      if (reqEpoch !== accountEpoch) {
        return;
      }
      shopStatus.textContent = resp.ok
        ? `Added ingredients to "${resp.listName}".`
        : resp.message;
    } catch (error) {
      if (reqEpoch !== accountEpoch) {
        return;
      }
      shopStatus.textContent = error instanceof Error ? error.message : 'Could not update Mealie shopping list.';
    } finally {
      if (reqEpoch === accountEpoch) {
        shopMealieBtn.disabled = false;
      }
    }
  });
}

function boot(): void {
  if (isEmbeddedGrocyFrame()) {
    return;
  }
  initNimiShellForGrocy();
  mountAiKitchenModal();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
