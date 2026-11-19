"use client";

import { CheckCircle2, CircleAlert, Info, LoaderCircle, XCircle } from "lucide-react";
import { Toaster as SonnerToaster } from "sonner";

export function Toaster() {
  return (
    <SonnerToaster
      icons={{
        success: <CheckCircle2 className="h-5 w-5" />,
        error: <XCircle className="h-5 w-5" />,
        warning: <CircleAlert className="h-5 w-5" />,
        info: <Info className="h-5 w-5" />,
        loading: <LoaderCircle className="h-5 w-5 animate-spin" />,
      }}
      visibleToasts={4}
      gap={10}
      closeButton
      position="top-right"
      toastOptions={{
        style: {
          borderRadius: "16px",
          border: "1px solid rgba(199, 220, 214, 0.9)",
          background: "rgba(255,255,255,0.96)",
          color: "#172523",
          boxShadow: "0 22px 50px -24px rgba(23,57,51,0.42)",
          backdropFilter: "blur(18px)",
          padding: "14px 16px",
        },
      }}
    />
  );
}
