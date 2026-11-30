/**
 * Sell-Car wizard draft handoff across the CUSTOMER_LOGIN redirect (tab-scoped sessionStorage).
 * Read without clearing: React StrictMode runs state initializers twice, so the wizard clears it in an effect.
 */
const SELL_CAR_DRAFT_KEY = 'reride.sellCarDraft';

export function saveSellCarDraft(draft: object): void {
  try {
    sessionStorage.setItem(SELL_CAR_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage unavailable: user re-enters details after login */
  }
}

export function readSellCarDraft<T extends object>(): Partial<T> | null {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(SELL_CAR_DRAFT_KEY) ?? 'null');
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : null;
  } catch {
    return null;
  }
}

export function clearSellCarDraft(): void {
  try {
    sessionStorage.removeItem(SELL_CAR_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
