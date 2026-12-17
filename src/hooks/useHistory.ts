import { useCallback, useMemo, useState } from 'react';
import type { ScanHistoryItem } from '../../shared/types';

const HISTORY_STORAGE_KEY = 'seefood_scan_history_v1';
const MAX_HISTORY_ITEMS = 12;

function isValidHistoryItem(value: unknown): value is ScanHistoryItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    typeof item.timestamp !== 'number' ||
    typeof item.thumbnailDataUrl !== 'string' ||
    !item.result ||
    typeof item.result !== 'object'
  ) {
    return false;
  }
  const result = item.result as Record<string, unknown>;
  return typeof result.isHotdog === 'boolean' && typeof result.verdict === 'string';
}

function loadHistoryFromStorage(): ScanHistoryItem[] {
  try {
    if (typeof sessionStorage === 'undefined') {
      return [];
    }
    const raw = sessionStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidHistoryItem).slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function persistHistoryToStorage(items: ScanHistoryItem[]): void {
  try {
    if (typeof sessionStorage === 'undefined') {
      return;
    }
    sessionStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // QuotaExceededError or private browsing restriction: trim older items as fallback.
    try {
      if (typeof sessionStorage !== 'undefined' && items.length > 1) {
        sessionStorage.setItem(
          HISTORY_STORAGE_KEY,
          JSON.stringify(items.slice(0, Math.max(1, Math.floor(items.length / 2)))),
        );
      }
    } catch {
      // Ignore unrecoverable storage errors.
    }
  }
}

export interface UseHistoryResult {
  items: ScanHistoryItem[];
  addItem: (item: ScanHistoryItem) => void;
  clearHistory: () => void;
  hotdogCount: number;
  notHotdogCount: number;
}

export function useHistory(): UseHistoryResult {
  const [items, setItems] = useState<ScanHistoryItem[]>(loadHistoryFromStorage);

  const addItem = useCallback((item: ScanHistoryItem) => {
    setItems((prev) => {
      const deduped = prev.filter((existing) => existing.id !== item.id);
      const next = [item, ...deduped].slice(0, MAX_HISTORY_ITEMS);
      persistHistoryToStorage(next);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setItems([]);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(HISTORY_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const { hotdogCount, notHotdogCount } = useMemo(() => {
    let hotdogs = 0;
    for (const item of items) {
      if (item.result.isHotdog) {
        hotdogs += 1;
      }
    }
    return {
      hotdogCount: hotdogs,
      notHotdogCount: items.length - hotdogs,
    };
  }, [items]);

  return {
    items,
    addItem,
    clearHistory,
    hotdogCount,
    notHotdogCount,
  };
}
