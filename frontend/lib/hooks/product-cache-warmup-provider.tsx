"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

import { getProducts } from "@/lib/api/products";
import { getStoredAuthSession, subscribeToAuthSession } from "@/lib/auth/session";

const WARMUP_INTERVAL_MS = 5 * 60 * 1000;

export function ProductCacheWarmupProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const runningRef = useRef(false);

  const runWarmup = useCallback(async () => {
    if (runningRef.current) {
      return;
    }

    if (!getStoredAuthSession()?.token) {
      return;
    }

    if (pathname === "/login") {
      return;
    }

    runningRef.current = true;

    try {
      await queryClient.fetchQuery({
        queryKey: ["products"],
        queryFn: () => getProducts(),
        staleTime: 60_000,
      });
    } catch {
      // Silent by design: this warmup should never block navigation or UI actions.
    } finally {
      runningRef.current = false;
    }
  }, [pathname, queryClient]);

  useEffect(() => {
    void runWarmup();

    const intervalId = window.setInterval(() => {
      void runWarmup();
    }, WARMUP_INTERVAL_MS);

    const handleOnline = () => {
      void runWarmup();
    };

    window.addEventListener("online", handleOnline);
    const unsubscribeAuth = subscribeToAuthSession(() => {
      void runWarmup();
    });

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("online", handleOnline);
      unsubscribeAuth();
    };
  }, [runWarmup]);

  return <>{children}</>;
}
