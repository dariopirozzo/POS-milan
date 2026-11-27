"use client";
import { excelTable } from "@/lib/excel";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { useProductCategories, useSaveProductCategory } from "@/lib/hooks/use-products";
import type { ProductCategory } from "@/lib/api/products";

export default function ProductCategoriesPage() {
  const { data: categories = [], isPending, isError, refetch } = useProductCategories();
  const saveCategory = useSaveProductCategory();
  const [editor, setEditor] = useState<{ id?: string; name: string } | null>(null);
  const [error, setError] = useState("");

  const openEditor = (category?: ProductCategory) => {
    setError("");
    setEditor({ id: category?._id, name: category?.name ?? "" });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor) return;
    setError("");
    try {
      await saveCategory.mutateAsync({ ...editor, name: editor.name.trim() });
      toast.success(editor.id ? "Categoría actualizada" : "Categoría creada");
      setEditor(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo guardar la categoría");
    }
  };

  const toggleCategory = async (category: ProductCategory) => {
    try {
      await saveCategory.mutateAsync({ id: category._id, name: category.name, active: !category.active });
      toast.success(category.active ? "Categoría desactivada" : "Categoría activada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo actualizar la categoría");
    }
  };

  return (
    <AppShell
      excelExport={{
        fileName: "categorias",
        disabled: isPending || isError,
        sheets: () => [
          excelTable("Categorías", categories, [
            ["Nombre", (c) => c.name],
            ["Estado", (c) => (c.active ? "Activa" : "Inactiva")],
            ["ID DSI", (c) => c.dsiId],
            ["Código DSI", (c) => c.code],
          ]),
        ],
      }}
      title="Categorías"
      subtitle="Organizá el catálogo de productos"
      headerVariant="products"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between gap-3">
          <Button asChild variant="outline"><Link href="/products">Volver a productos</Link></Button>
          <Button onClick={() => openEditor()}>Nueva categoría</Button>
        </div>
        <p className="text-sm text-[var(--muted)]">
          Al cambiar un nombre se actualizan sus productos. Las categorías inactivas conservan sus productos y dejan de ofrecerse para nuevas asignaciones.
        </p>
        {isPending ? <p role="status">Cargando categorías…</p> : null}
        {isError ? (
          <div role="alert" className="space-y-2">
            <p>No se pudieron cargar las categorías.</p>
            <Button variant="outline" onClick={() => void refetch()}>Reintentar</Button>
          </div>
        ) : null}
        {!isPending && !isError && categories.length === 0 ? <p>Todavía no hay categorías. Creá la primera para agregar productos.</p> : null}
        <Card>
          <CardContent className="divide-y divide-[var(--border)]">
            {categories.map((category) => (
              <div key={category._id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{category.name}</p>
                  <p className="text-sm text-[var(--muted)]">
                    {category.active ? "Activa" : "Inactiva"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={saveCategory.isPending} onClick={() => openEditor(category)} aria-label={`Editar ${category.name}`}>Editar</Button>
                  <Button variant="outline" size="sm" disabled={saveCategory.isPending} onClick={() => void toggleCategory(category)} aria-label={`${category.active ? "Desactivar" : "Activar"} ${category.name}`}>
                    {category.active ? "Desactivar" : "Activar"}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
      {editor ? (
        <Modal label={editor.id ? "Editar categoría" : "Nueva categoría"} onClose={() => { if (!saveCategory.isPending) setEditor(null); }}>
          <ModalPanel className="max-w-lg p-5">
            <form onSubmit={handleSubmit} className="space-y-4">
              <h2 className="text-xl font-semibold">{editor.id ? "Editar categoría" : "Nueva categoría"}</h2>
              <div className="space-y-2">
                <Label htmlFor="category-name">Nombre</Label>
                <Input id="category-name" autoFocus required maxLength={100} value={editor.name} disabled={saveCategory.isPending} onChange={(event) => setEditor({ ...editor, name: event.target.value })} />
              </div>
              {error ? <p role="alert" className="text-sm text-[var(--danger)]">{error}</p> : null}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={saveCategory.isPending} onClick={() => setEditor(null)}>Cancelar</Button>
                <Button type="submit" disabled={saveCategory.isPending || !editor.name.trim()}>{saveCategory.isPending ? "Guardando…" : "Guardar categoría"}</Button>
              </div>
            </form>
          </ModalPanel>
        </Modal>
      ) : null}
    </AppShell>
  );
}
