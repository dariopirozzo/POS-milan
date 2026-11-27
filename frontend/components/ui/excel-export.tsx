"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadExcel, type ExcelExportOptions } from "@/lib/excel";

export function ExcelExport({
  options,
  label = "Exportar Excel",
}: {
  options: ExcelExportOptions;
  label?: string;
}) {
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadExcel(options);
      toast.success("Excel descargado");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo exportar el Excel",
      );
    } finally {
      setExporting(false);
    }
  };
  return (
    <Button
      type="button"
      variant="outline"
      disabled={options.disabled || exporting}
      onClick={() => void handleExport()}
    >
      <FileSpreadsheet className="h-4 w-4" />
      {exporting ? "Exportando…" : label}
    </Button>
  );
}
