"use client";

import { createContext, useCallback, useContext, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { createStore, useStore } from "zustand";
import type { CartItem, CreateSaleInput, SaleDetail } from "@/lib/api";

export type PosDraft = {
  id: number;
  number: number;
  cart: CartItem[];
  fields: Record<string, unknown>;
  scans: string[];
  pending?: CreateSaleInput;
  receipt?: SaleDetail;
};
type Workspace = { active: number; next: number; tabs: PosDraft[] };

const emptyDraft = (id: number, number: number): PosDraft => ({ id, number, cart: [], fields: {}, scans: [] });

export function createPosWorkspace(storage: Storage, key: string) {
  let initial: Workspace = { active: 1, next: 2, tabs: [emptyDraft(1, 1)] };
  const raw = storage.getItem(key);
  if (raw) {
    const saved: Workspace = JSON.parse(raw);
    if (!saved.tabs?.some(tab => tab.id === saved.active) || !Number.isInteger(saved.next)) {
      throw new Error("No se pudieron recuperar las ventas abiertas.");
    }
    initial = { ...saved, tabs: saved.tabs.map((tab, index) => ({ ...tab, number: tab.number ?? index + 1 })) };
  }
  const store = createStore<Workspace>(() => initial);
  function save(next: Workspace) {
    storage.setItem(key, JSON.stringify(next));
    store.setState(next, true);
  }
  function update(id: number, transform: (tab: PosDraft) => PosDraft) {
    const state = store.getState();
    if (state.tabs.some(tab => tab.id === id)) {
      save({ ...state, tabs: state.tabs.map(tab => tab.id === id ? transform(tab) : tab) });
    }
  }
  return {
    store, update,
    read: (id: number) => store.getState().tabs.find(tab => tab.id === id),
    select(id: number) { save({ ...store.getState(), active: id }); },
    add() {
      const state = store.getState();
      const numbers = new Set(state.tabs.map(tab => tab.number));
      let number = 2;
      while (numbers.has(number)) number++;
      save({ active: state.next, next: state.next + 1, tabs: [...state.tabs, emptyDraft(state.next, number)] });
    },
    close(id: number) {
      const state = store.getState();
      const target = state.tabs.find(tab => tab.id === id);
      if (!target || target.number === 1 || target.pending) return;
      const tabs = state.tabs.filter(tab => tab.id !== id);
      save({ ...state, tabs, active: state.active === id ? tabs[tabs.length - 1].id : state.active });
    },
  };
}

export type PosWorkspace = ReturnType<typeof createPosWorkspace>;
const emptyStore = createStore<Workspace>(() => ({ tabs: [], active: 0, next: 1 }));
export const PosContext = createContext<{ workspace: PosWorkspace; id: number } | null>(null);

// Keep the tab strip accessible while the cashier enters product or invoice details.
export function PosFormPanel({ label, children }: { label: string; children: ReactNode; onClose?: () => void }) {
  return <section role="region" aria-label={label} className="flex justify-center">{children}</section>;
}

// Shared dialogs also run outside POS, where their fields stay local to the dialog.
export function useDraftField<T>(name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const context = useContext(PosContext);
  const [fallback, setFallback] = useState(initial);
  const stored = useStore(context?.workspace.store ?? emptyStore, s => s.tabs.find(t => t.id === context?.id)?.fields[name]);
  const set = useCallback((action: SetStateAction<T>) => {
    if (!context) return setFallback(action);
    context.workspace.update(context.id, tab => {
      if (tab.pending || tab.receipt) return tab;
      const previous = Object.hasOwn(tab.fields, name) ? tab.fields[name] as T : fallback;
      const value = typeof action === "function" ? (action as (p: T) => T)(previous) : action;
      return { ...tab, fields: { ...tab.fields, [name]: value } };
    });
  }, [context, fallback, name]);
  return [stored === undefined ? fallback : stored as T, set];
}
