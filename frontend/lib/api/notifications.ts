import { apiRequest } from "@/lib/api/client";
import { type NotificationsResponse } from "@/lib/api/types";

export function getNotifications(limit = 5) {
  return apiRequest<NotificationsResponse>(`/notifications?limit=${limit}`);
}

export function dismissNotification(notificationId: string) {
  return apiRequest<{ success: true }>("/notifications/dismiss", {
    method: "POST",
    body: { notificationId },
  });
}
