"use client";

import { ExcelExport } from "@/components/ui/excel-export";
import { productSheet } from "@/lib/excel-sheets";
import { useState } from "react";
import Link from "next/link";
import { Boxes, Pencil, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Product } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

const PAGE_SIZE = 25;

type ProductTableProps = {
  products: Product[];
  onDelete: (id: string) => void;
};

export function ProductTable({ products, onDelete }: ProductTableProps) {
  const [requestedPage, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const visibleProducts = products.slice(start, start + PAGE_SIZE);

  const categoryLabel = (category?: string) => {
    return category?.trim() || "SIN RUBRO";
  };

  return (
    <Card className="border-[var(--whole-wheat)] bg-white/95">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--peach-soft)] text-[var(--primary-strong)]">
              <Boxes className="h-5 w-5" />
            </span>
            <CardTitle>Lista de productos</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="outline" tooltip="Cantidad de productos que coinciden con la búsqueda y los filtros actuales.">{products.length} resultados</Badge>
            <ExcelExport options={{
              fileName: "productos",
              sheets: () => [productSheet(products)],
            }} />
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="max-w-full overflow-x-auto overscroll-x-contain rounded-2xl border border-[var(--border)]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Código</TableHead>
                <TableHead>Precio</TableHead>
                <TableHead>Costo</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead>Margen</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleProducts.length ? visibleProducts.map((product) => {
                const margin =
                  product.price > 0 ? ((product.price - product.cost) / product.price) * 100 : 0;
                const lowStock = product.stock < (product.minimumStock ?? 10);

                return (
                  <TableRow key={product.id}>
                    <TableCell>
                      <div>
                        <p className="font-medium text-[var(--foreground)]">{product.name}</p>
                        <p className="text-xs text-[var(--muted)]">
                          {categoryLabel(product.category)}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      {product.barcode ? (
                        <Badge variant="outline" tooltip="Código de barras utilizado para identificar y escanear este producto.">{product.barcode}</Badge>
                      ) : (
                        <Badge variant="secondary" tooltip="Este producto no tiene código de barras y se agrega mediante búsqueda o carga manual.">Ítem manual</Badge>
                      )}
                    </TableCell>
                    <TableCell>{formatCurrency(product.price)}</TableCell>
                    <TableCell>{formatCurrency(product.cost)}</TableCell>
                    <TableCell>
                      {lowStock ? (
                        <Badge variant="warning" tooltip={`Quedan ${product.stock} unidades, por debajo del mínimo configurado de ${product.minimumStock ?? 10}.`}>{product.stock}</Badge>
                      ) : (
                        <Badge variant="default" tooltip={`Stock disponible: ${product.stock} unidades.`}>{product.stock}</Badge>
                      )}
                    </TableCell>
                    <TableCell>{margin.toFixed(1)}%</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button asChild variant="outline" size="icon" aria-label="Editar producto">
                          <Link href={`/products/${product.id}`}>
                            <Pencil className="h-4 w-4" />
                          </Link>
                        </Button>
                        <Button
                          variant="destructive"
                          size="icon"
                          aria-label="Eliminar producto"
                          onClick={() => onDelete(product.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              }) : (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-sm text-[var(--muted)]">
                    No hay productos que coincidan con los filtros.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {pageCount > 1 && (
          <nav aria-label="Páginas de productos" className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span aria-live="polite" className="text-sm text-[var(--muted)]">
              Página {page} de {pageCount} · {start + 1}–{start + visibleProducts.length} de {products.length}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</Button>
              <Button variant="outline" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Siguiente</Button>
            </div>
          </nav>
        )}
      </CardContent>
    </Card>
  );
}
