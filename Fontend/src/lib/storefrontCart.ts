'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

export interface PendingCartItem {
  batchId: string;
  medicineId: string;
  medicineName: string;
  quantity: number;
  slug: string;
  addedAt: number;
  unitPrice?: number;
  packshot?: string;
  maxQty?: number;
  genericName?: string;
  strength?: string;
  requiresPrescription?: boolean;
}

export const PENDING_CART_STORAGE_KEY = 'pharmacloud_pending_cart_items';
const CART_EVENT_NAME = 'pharmacloud:storefront-cart-changed';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const EMPTY_ITEMS: PendingCartItem[] = [];

let cachedRawSnapshot: string | null = null;
let cachedParsedSnapshot: PendingCartItem[] = EMPTY_ITEMS;

function emitCartChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CART_EVENT_NAME));
  }
}

export function peekPendingCartItems(): PendingCartItem[] {
  if (typeof window === 'undefined') return EMPTY_ITEMS;
  try {
    const raw = window.localStorage.getItem(PENDING_CART_STORAGE_KEY);
    if (!raw) return EMPTY_ITEMS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_ITEMS;
    const now = Date.now();
    return parsed.filter(
      (item): item is PendingCartItem =>
        Boolean(item) &&
        typeof item.batchId === 'string' &&
        item.batchId.trim().length > 0 &&
        typeof item.quantity === 'number' &&
        Number.isFinite(item.quantity) &&
        item.quantity > 0 &&
        typeof item.addedAt === 'number' &&
        now - item.addedAt <= MAX_AGE_MS
    );
  } catch {
    return EMPTY_ITEMS;
  }
}

function writePendingCartItems(items: PendingCartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(PENDING_CART_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PENDING_CART_STORAGE_KEY, JSON.stringify(items));
    }
    emitCartChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function addPendingCartItem(item: PendingCartItem): void {
  if (typeof window === 'undefined') return;
  const existing = [...peekPendingCartItems()];
  const qty = Math.max(1, Math.floor(item.quantity));
  const idx = existing.findIndex((p) => p.batchId === item.batchId);
  if (idx >= 0) {
    const nextQty = existing[idx].quantity + qty;
    const cappedQty =
      typeof item.maxQty === 'number' && item.maxQty > 0
        ? Math.min(item.maxQty, nextQty)
        : nextQty;
    existing[idx] = {
      ...existing[idx],
      medicineId: item.medicineId || existing[idx].medicineId,
      medicineName: item.medicineName || existing[idx].medicineName,
      quantity: cappedQty,
      slug: item.slug || existing[idx].slug,
      unitPrice: item.unitPrice ?? existing[idx].unitPrice,
      packshot: item.packshot ?? existing[idx].packshot,
      maxQty: item.maxQty ?? existing[idx].maxQty,
      genericName: item.genericName ?? existing[idx].genericName,
      strength: item.strength ?? existing[idx].strength,
      requiresPrescription: item.requiresPrescription ?? existing[idx].requiresPrescription,
      addedAt: Date.now(),
    };
  } else {
    const cappedQty =
      typeof item.maxQty === 'number' && item.maxQty > 0
        ? Math.min(item.maxQty, qty)
        : qty;
    existing.push({
      ...item,
      quantity: cappedQty,
      addedAt: item.addedAt || Date.now(),
    });
  }
  writePendingCartItems(existing);
}

export function setPendingCartItemQty(batchId: string, nextQty: number): void {
  if (typeof window === 'undefined') return;
  const existing = [...peekPendingCartItems()];
  const idx = existing.findIndex((p) => p.batchId === batchId);
  if (idx < 0) return;

  if (nextQty <= 0) {
    existing.splice(idx, 1);
  } else {
    const maxCap = existing[idx].maxQty;
    const clamped =
      typeof maxCap === 'number' && maxCap > 0
        ? Math.min(maxCap, Math.floor(nextQty))
        : Math.floor(nextQty);
    existing[idx] = {
      ...existing[idx],
      quantity: clamped,
      addedAt: Date.now(),
    };
  }
  writePendingCartItems(existing);
}

export function removePendingCartItem(batchId: string): void {
  setPendingCartItemQty(batchId, 0);
}

export function clearPendingCartItems(): void {
  writePendingCartItems([]);
}

export function buildCartMapFromPendingAndParams(searchParams: {
  get(key: string): string | null;
}): { quantities: Record<string, number>; addedNames: string[]; hadPending: boolean } {
  const quantities: Record<string, number> = {};
  const addedNames: string[] = [];

  const pending = peekPendingCartItems();
  for (const item of pending) {
    quantities[item.batchId] = Math.max(quantities[item.batchId] || 0, item.quantity);
    if (item.medicineName && !addedNames.includes(item.medicineName)) {
      addedNames.push(item.medicineName);
    }
  }

  const paramBatch = (searchParams.get('add_batch') || '').trim();
  const paramQtyRaw = Number(searchParams.get('add_qty') || '1');
  const paramQty = Number.isFinite(paramQtyRaw) && paramQtyRaw > 0 ? Math.floor(paramQtyRaw) : 1;
  const paramName = (searchParams.get('add_name') || '').trim();

  if (paramBatch) {
    if (!(paramBatch in quantities)) {
      quantities[paramBatch] = paramQty;
    }
    if (paramName && !addedNames.includes(paramName)) {
      addedNames.push(paramName);
    }
  }

  return {
    quantities,
    addedNames,
    hadPending: Object.keys(quantities).length > 0,
  };
}

function getClientCartSnapshot(): PendingCartItem[] {
  if (typeof window === 'undefined') return EMPTY_ITEMS;
  try {
    const raw = window.localStorage.getItem(PENDING_CART_STORAGE_KEY) || '';
    if (raw === cachedRawSnapshot) {
      return cachedParsedSnapshot;
    }
    cachedRawSnapshot = raw;
    cachedParsedSnapshot = raw ? peekPendingCartItems() : EMPTY_ITEMS;
    return cachedParsedSnapshot;
  } catch {
    return EMPTY_ITEMS;
  }
}

function getServerCartSnapshot(): PendingCartItem[] {
  return EMPTY_ITEMS;
}

function subscribeCart(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onChange = () => callback();
  window.addEventListener(CART_EVENT_NAME, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CART_EVENT_NAME, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useStorefrontCart(slug?: string) {
  const allItems = useSyncExternalStore(
    subscribeCart,
    getClientCartSnapshot,
    getServerCartSnapshot
  );

  const normalizedSlug = (slug || '').trim().toLowerCase();
  const items = useMemo(() => {
    if (!normalizedSlug) return allItems;
    return allItems.filter(
      (item) => !item.slug || item.slug.toLowerCase() === normalizedSlug
    );
  }, [allItems, normalizedSlug]);

  const totalItems = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + Number(item.unitPrice || 0) * item.quantity,
        0
      ),
    [items]
  );

  const getQty = useCallback(
    (batchId: string) => items.find((i) => i.batchId === batchId)?.quantity ?? 0,
    [items]
  );

  const addItem = useCallback((item: PendingCartItem) => {
    addPendingCartItem(item);
  }, []);

  const updateQty = useCallback((batchId: string, nextQty: number) => {
    setPendingCartItemQty(batchId, nextQty);
  }, []);

  const removeItem = useCallback((batchId: string) => {
    removePendingCartItem(batchId);
  }, []);

  const clearCart = useCallback(() => {
    clearPendingCartItems();
  }, []);

  return {
    items,
    totalItems,
    subtotal,
    getQty,
    addItem,
    updateQty,
    removeItem,
    clearCart,
  };
}
