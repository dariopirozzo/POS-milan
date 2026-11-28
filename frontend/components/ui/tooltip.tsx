"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

type TooltipProps = {
  content: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  triggerLabel?: string;
};

type TooltipPosition = {
  left: number;
  top: number;
  placement: "top" | "bottom";
};

export function Tooltip({ content, children, className, triggerLabel }: TooltipProps) {
  const id = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const setTrigger = useCallback((element: HTMLElement | null) => {
    triggerRef.current = element;
  }, []);
  const Trigger = triggerLabel ? "button" : "span";
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [position, setPosition] = useState<TooltipPosition>({ left: 0, top: 0, placement: "top" });

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const tooltip = tooltipRef.current;
    const viewport = window.visualViewport;
    const viewLeft = viewport?.offsetLeft ?? 0;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewWidth = viewport?.width ?? window.innerWidth;
    const viewHeight = viewport?.height ?? window.innerHeight;
    const inset = 12;
    const halfWidth = (tooltip?.offsetWidth ?? 0) / 2;
    const height = tooltip?.offsetHeight ?? 0;
    const fitsAbove = rect.top - viewTop >= height + inset;
    const fitsBelow = viewTop + viewHeight - rect.bottom >= height + inset;
    const placement = fitsAbove || !fitsBelow ? "top" : "bottom";

    setPosition({
      left: Math.min(Math.max(rect.left + rect.width / 2, viewLeft + inset + halfWidth), viewLeft + viewWidth - inset - halfWidth),
      top: placement === "top"
        ? Math.max(rect.top - 10, viewTop + height + inset)
        : rect.bottom + 10,
      placement,
    });
  }, []);

  useLayoutEffect(() => {
    if (!portalTarget) return;

    updatePosition();
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !triggerRef.current?.contains(event.target)) {
        setPortalTarget(null);
      }
    };
    if (triggerLabel) document.addEventListener("pointerdown", dismissOutside);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    window.visualViewport?.addEventListener("resize", updatePosition);
    window.visualViewport?.addEventListener("scroll", updatePosition);

    return () => {
      if (triggerLabel) document.removeEventListener("pointerdown", dismissOutside);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.visualViewport?.removeEventListener("resize", updatePosition);
      window.visualViewport?.removeEventListener("scroll", updatePosition);
    };
  }, [portalTarget, triggerLabel, updatePosition]);

  const showTooltip = () => {
    setPortalTarget(triggerRef.current?.closest("dialog[open]") ?? document.body);
  };

  return (
    <>
      <Trigger
        ref={setTrigger}
        type={triggerLabel ? "button" : undefined}
        tabIndex={triggerLabel ? undefined : 0}
        aria-label={triggerLabel}
        aria-describedby={portalTarget ? id : undefined}
        className={cn(
          "inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2",
          className,
        )}
        onMouseEnter={showTooltip}
        onMouseLeave={() => setPortalTarget(null)}
        onFocus={showTooltip}
        onClick={triggerLabel ? showTooltip : undefined}
        onBlur={() => setPortalTarget(null)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && portalTarget) {
            event.preventDefault();
            setPortalTarget(null);
          }
        }}
      >
        {children}
      </Trigger>

      {portalTarget
        ? createPortal(
            <span
              ref={tooltipRef}
              id={id}
              role="tooltip"
              className="pointer-events-none fixed z-[100] w-max max-w-[min(320px,calc(100dvw-24px))] rounded-xl bg-[var(--primary-strong)] px-3 py-2 text-center text-xs font-medium leading-5 text-white [overflow-wrap:anywhere] shadow-[0_18px_40px_-18px_rgba(10,28,25,0.7)]"
              style={{
                left: position.left,
                top: position.top,
                transform:
                  position.placement === "top"
                    ? "translate(-50%, -100%)"
                    : "translate(-50%, 0)",
              }}
            >
              {content}
            </span>,
            portalTarget,
          )
        : null}
    </>
  );
}
