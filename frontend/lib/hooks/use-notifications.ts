"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { dismissNotification, getNotifications, type NotificationsResponse } from "@/lib/api";

export function useNotifications(limit = 5) {
  return useQuery<NotificationsResponse>({
    queryKey: ["notifications", { limit }],
    queryFn: () => getNotifications(limit),
    refetchInterval: 30_000,
  });
}

export function useDismissNotification() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (notificationId: string) => dismissNotification(notificationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}
