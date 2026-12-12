"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createAfipTestTicket,
  diagnoseArca,
  changePassword,
  getSettings,
  type ChangePasswordInput,
  type SettingsResponse,
  type UpdateBusinessSettingsInput,
  type UpdateProfileInput,
  updateBusinessSettings,
  updateProfile,
} from "@/lib/api";
import { getStoredAuthSession, setStoredAuthSession } from "@/lib/auth/session";

function syncSessionFromSettings(settings: SettingsResponse) {
  const currentSession = getStoredAuthSession();

  if (!currentSession) {
    return;
  }

  setStoredAuthSession({
    ...currentSession,
    user: {
      ...currentSession.user,
      name: settings.profile.name,
      email: settings.profile.email,
      role: settings.profile.role,
    },
  });
}

export function useSettings() {
  return useQuery<SettingsResponse>({
    enabled: getStoredAuthSession()?.user.role === "admin",
    queryKey: ["settings"],
    queryFn: () => getSettings(),
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateProfileInput) => updateProfile(payload),
    onSuccess: (settings) => {
      syncSessionFromSettings(settings);
      queryClient.setQueryData(["settings"], settings);
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (payload: ChangePasswordInput) => changePassword(payload),
  });
}

export function useUpdateBusinessSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateBusinessSettingsInput) => updateBusinessSettings(payload),
    onSuccess: (settings) => {
      queryClient.setQueryData(["settings"], settings);
    },
  });
}

export function useCreateAfipTestTicket() {
  return useMutation({ mutationFn: createAfipTestTicket });
}

export function useDiagnoseArca() {
  return useMutation({ mutationFn: diagnoseArca });
}
