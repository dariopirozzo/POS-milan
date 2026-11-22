"use client";

import { create } from "zustand";

import type { Product } from "@/lib/api";

type CartItem = {
  product: Product;
  quantity: number;
  price: number;
};

type PendingBarcodeScan = {
  id: string;
  code: string;
};

type AppState = {
  cart: CartItem[];
  mobileSidebarOpen: boolean;
  suppressGlobalScanner: boolean;
  pendingBarcodeScan: PendingBarcodeScan | null;
  addToCart: (product: Product) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  updatePrice: (productId: string, price: number) => void;
  clearCart: () => void;
  cartTotal: () => number;
  cartCount: () => number;
  setMobileSidebarOpen: (open: boolean) => void;
  setSuppressGlobalScanner: (suppress: boolean) => void;
  queuePendingBarcodeScan: (code: string) => void;
  clearPendingBarcodeScan: (id?: string) => void;
};

export const useStore = create<AppState>((set, get) => ({
  cart: [],
  mobileSidebarOpen: false,
  suppressGlobalScanner: false,
  pendingBarcodeScan: null,

  addToCart: (product) => {
    set((state) => {
      const existing = state.cart.find((item) => item.product.id === product.id);
      if (existing) {
        return {
          cart: state.cart.map((item) =>
            item.product.id === product.id
              ? { ...item, quantity: item.quantity + 1 }
              : item,
          ),
        };
      }

      return {
        cart: [...state.cart, { product, quantity: 1, price: product.price }],
      };
    });
  },

  removeFromCart: (productId) => {
    set((state) => ({
      cart: state.cart.filter((item) => item.product.id !== productId),
    }));
  },

  updateQuantity: (productId, quantity) => {
    if (quantity <= 0) {
      get().removeFromCart(productId);
      return;
    }

    set((state) => ({
      cart: state.cart.map((item) =>
        item.product.id === productId ? { ...item, quantity } : item,
      ),
    }));
  },

  updatePrice: (productId, price) => {
    const safePrice = Number.isFinite(price) ? Math.max(0, Number(price.toFixed(2))) : 0;

    set((state) => ({
      cart: state.cart.map((item) =>
        item.product.id === productId ? { ...item, price: safePrice } : item,
      ),
    }));
  },

  clearCart: () => set({ cart: [] }),

  cartTotal: () =>
    get().cart.reduce((acc, item) => acc + item.price * item.quantity, 0),

  cartCount: () => get().cart.reduce((acc, item) => acc + item.quantity, 0),

  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

  setSuppressGlobalScanner: (suppress) => set({ suppressGlobalScanner: suppress }),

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
