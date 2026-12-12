"use client";

import { useSyncExternalStore } from "react";
import { getStoredAuthSession, subscribeToAuthSession } from "./session";

export function useRole() {
  return useSyncExternalStore(subscribeToAuthSession, () => getStoredAuthSession()?.user.role ?? null, () => null);
}

export function employeePage(path: string) {
  return ["/pos", "/sales", "/customers", "/suppliers", "/purchases", "/purchase-orders", "/cash-register", "/products"].includes(path)
    || path === "/products/new" || /^\/(?:products|purchase-orders)\/[a-f\d]{24}$/i.test(path);
}
