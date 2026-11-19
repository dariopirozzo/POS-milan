"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getApiBaseUrl, type LiveEvent } from "@/lib/api";

function getWebSocketUrl() {
  if (process.env.NEXT_PUBLIC_WS_URL) {
    return process.env.NEXT_PUBLIC_WS_URL;
  }

  const apiUrl = getApiBaseUrl();
  const isLocalMockApi = apiUrl.startsWith("/api");

  if (isLocalMockApi) {
    return null;
  }

  const wsBase = apiUrl.replace(/^http/, "ws");

  return `${wsBase}/ws`;
}

export function LiveUpdatesProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const reconnectRef = useRef<number | null>(null);

  useEffect(() => {
    const webSocketUrl = getWebSocketUrl();

    if (!webSocketUrl) {
      return;
    }

    let closedManually = false;
    let socket: WebSocket | null = null;

    const connect = () => {
      socket = new WebSocket(webSocketUrl);

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as LiveEvent;

          if (message.type === "sale.created") {
            queryClient.invalidateQueries({ queryKey: ["analytics"] });
            queryClient.invalidateQueries({ queryKey: ["sales"] });
            queryClient.invalidateQueries({ queryKey: ["cash-register"] });
            return;
          }

          if (message.type === "stock.updated") {
            queryClient.invalidateQueries({ queryKey: ["products"] });
            return;
          }
        } catch {
          // Ignore malformed realtime payloads.
        }
      };

      socket.onerror = () => {
        socket?.close();
      };

      socket.onclose = () => {
        if (closedManually) {
          return;
        }

        if (reconnectRef.current) {
          window.clearTimeout(reconnectRef.current);
        }

        reconnectRef.current = window.setTimeout(connect, 3000);
      };
    };

    connect();

    return () => {
      closedManually = true;

      if (reconnectRef.current) {
        window.clearTimeout(reconnectRef.current);
      }

      socket?.close();
    };
  }, [queryClient]);

  return <>{children}</>;
}
