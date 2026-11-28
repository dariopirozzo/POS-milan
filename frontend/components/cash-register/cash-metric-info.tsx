import { Info } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";

export function CashMetricInfo({ label, explanation }: { label: string; explanation: string }) {
  return (
    <Tooltip
      content={explanation}
      triggerLabel={`Información sobre ${label.toLowerCase()}`}
      className="grid h-7 w-7 shrink-0 cursor-help place-items-center hover:bg-current/10 focus-visible:ring-current focus-visible:ring-offset-0"
    >
      <Info aria-hidden="true" className="h-4 w-4" />
    </Tooltip>
  );
}
