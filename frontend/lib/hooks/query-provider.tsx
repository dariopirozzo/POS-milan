"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { getStoredAuthSession, subscribeToAuthSession } from "@/lib/auth/session";

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  useEffect(() => {
    let previous = getStoredAuthSession()?.token;
    return subscribeToAuthSession(() => {
      const token = getStoredAuthSession()?.token;
      if (previous !== token) {
        previous = token;
        queryClient.clear();
      }
    });
  }, [queryClient]);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
