import { apiRequest } from "@/lib/api/client";
import {
  type AfipTestTicketResponse,
  type ArcaDiagnosticResponse,
  type ChangePasswordInput,
  type SettingsResponse,
  type UpdateBusinessSettingsInput,
  type UpdateProfileInput,
} from "@/lib/api/types";

export function getSettings() {
  return apiRequest<SettingsResponse>("/settings");
}

export function updateProfile(payload: UpdateProfileInput) {
  return apiRequest<SettingsResponse>("/settings/profile", {
    method: "PUT",
    body: payload,
  });
}

export function changePassword(payload: ChangePasswordInput) {
  return apiRequest<{ success: true }>("/settings/password", {
    method: "PUT",
    body: payload,
  });
}

export function updateBusinessSettings(payload: UpdateBusinessSettingsInput) {
  return apiRequest<SettingsResponse>("/settings/business", {
    method: "PUT",
    body: payload,
  });
}

export function diagnoseArca() {
  return apiRequest<ArcaDiagnosticResponse>("/settings/business/arca/diagnostic");
}

export function createAfipTestTicket(reference: string) {
  return apiRequest<AfipTestTicketResponse>("/settings/business/arca/test-ticket", {
    method: "POST",
    body: { reference },
  });
}
