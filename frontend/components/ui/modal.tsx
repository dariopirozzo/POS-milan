"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { Toaster } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";

type ModalProps = {
  label: string;
  onClose: () => void;
  children: ReactNode;
};

export function Modal({ label, onClose, children }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const viewport = window.visualViewport;
    const syncViewport = () => {
      if (!viewport) return;
      dialog.style.setProperty("--modal-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--modal-left", `${viewport.offsetLeft}px`);
      dialog.style.setProperty("--modal-width", `${viewport.width}px`);
      dialog.style.setProperty("--modal-height", `${viewport.height}px`);
    };

    syncViewport();
    dialog.showModal();
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);

    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-label={label}
      className="modal-viewport fixed m-0 max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-black/50"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-frame flex h-full min-w-0 flex-col items-center">
        {children}
      </div>
      <Toaster />
    </dialog>
  );
}

export function ModalPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      tabIndex={0}
      className={cn(
        "my-auto max-h-full w-full min-w-0 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] bg-white shadow-2xl [overflow-wrap:anywhere] sm:rounded-3xl",
        className,
      )}
    >
      {children}
    </div>
  );
}
