"use client";

import { create } from "zustand";

type PendingBarcodeScan = {
  id: string;
  code: string;
};

type AppState = {
  mobileSidebarOpen: boolean;
  pendingBarcodeScan: PendingBarcodeScan | null;
  setMobileSidebarOpen: (open: boolean) => void;
  queuePendingBarcodeScan: (code: string) => void;
  clearPendingBarcodeScan: (id?: string) => void;
};

export const useStore = create<AppState>((set) => ({
  mobileSidebarOpen: false,
  pendingBarcodeScan: null,

  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),


  queuePendingBarcodeScan: (code) =>
    set({
      pendingBarcodeScan: {
        id:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        code,
      },
    }),

  clearPendingBarcodeScan: (id) =>
    set((state) => {
      if (!state.pendingBarcodeScan) {
        return state;
      }

      if (id && state.pendingBarcodeScan.id !== id) {
        return state;
      }

      return {
        pendingBarcodeScan: null,
      };
    }),
}));
