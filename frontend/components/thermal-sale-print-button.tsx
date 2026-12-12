"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { buildSaleReceiptThermalRaster } from "@/lib/printing/sale-receipt";
import { sendThermalRaster } from "@/lib/printing/thermal-printer";

type PrintableSale = Parameters<typeof buildSaleReceiptThermalRaster>[0];

type Props = ({ sale: PrintableSale; loadSale?: never } | { sale?: never; loadSale: () => Promise<PrintableSale> }) & {
  creditNote?: Parameters<typeof buildSaleReceiptThermalRaster>[1];
  className?: string;
};

export function ThermalSalePrintButton({ sale, loadSale, creditNote, className }: Props) {
  const printingRef = useRef(false);
  const [printing, setPrinting] = useState(false);

  async function print() {
    if (printingRef.current) return;
    printingRef.current = true;
    setPrinting(true);
    try {
      const raster = await buildSaleReceiptThermalRaster(loadSale ? await loadSale() : sale, creditNote);
      await sendThermalRaster(raster);
      toast.success(creditNote ? "Nota de crédito enviada a la impresora térmica" : "Ticket enviado a la impresora térmica");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo enviar el ticket.");
    } finally {
      printingRef.current = false;
      setPrinting(false);
    }
  }

  return (
    <Button type="button" variant="outline" disabled={printing} onClick={print} className={className}>
      {printing ? "Enviando a térmica…" : "Imprimir en térmica"}
    </Button>
  );
}
