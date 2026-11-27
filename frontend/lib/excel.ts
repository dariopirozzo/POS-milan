import { apiRequest } from "@/lib/api/client";

export type ExcelCell = string | number | boolean | null;
export type ExcelSheet = {
  name: string;
  headers: string[];
  rows: ExcelCell[][];
};
export type ExcelExportOptions = {
  fileName: string;
  disabled?: boolean;
} & (
  | { sheets: () => ExcelSheet[] | Promise<ExcelSheet[]>; url?: never }
  | { url: string; sheets?: never }
);

export function excelTable<T>(
  name: string,
  records: readonly T[],
  columns: readonly (readonly [string, (row: T) => ExcelCell | undefined])[],
): ExcelSheet {
  return {
    name,
    headers: columns.map(([header]) => header),
    rows: records.map((row) => columns.map(([, value]) => value(row) ?? null)),
  };
}

export function excelFields(
  name: string,
  fields: Record<string, ExcelCell | undefined>,
): ExcelSheet {
  return {
    name,
    headers: ["Dato", "Valor"],
    rows: Object.entries(fields).map(([key, value]) => [key, value ?? null]),
  };
}

export function excelDate(value: string | Date | null | undefined) {
  if (!value) return "";
  const date = new Date(
    typeof value === "string" && value.length === 10
      ? value + "T12:00:00-03:00"
      : value,
  );
  return Number.isFinite(+date)
    ? new Intl.DateTimeFormat("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        dateStyle: "short",
        timeStyle: "short",
      }).format(date)
    : String(value);
}

export async function collectExcelPages<T>(
  fetchPage: (page: number) => Promise<{ items: T[]; total: number }>,
  key: (row: T) => string,
) {
  const rows: T[] = [];
  let page = 1;
  let total: number | undefined;
  const keys = new Set<string>();
  while (total === undefined || rows.length < total) {
    const result = await fetchPage(page++);
    if (total !== undefined && result.total !== total) {
      throw new Error(
        "El listado cambió durante la exportación. Volvé a intentarlo.",
      );
    }
    total = result.total;
    if (!result.items.length && rows.length < total)
      throw new Error(
        "El listado cambió durante la exportación. Volvé a intentarlo.",
      );
    for (const row of result.items) {
      const id = key(row);
      if (keys.has(id))
        throw new Error(
          "El listado cambió durante la exportación. Volvé a intentarlo.",
        );
      keys.add(id);
      rows.push(row);
    }
  }
  return rows;
}

export async function downloadExcel(options: ExcelExportOptions) {
  const blob =
    options.url !== undefined
      ? await apiRequest<Blob>(options.url, {
          responseType: "blob",
          timeoutMs: 180000,
        })
      : await apiRequest<Blob>("/exports/xlsx", {
          method: "POST",
          body: { sheets: await options.sheets() },
          responseType: "blob",
          timeoutMs: 180000,
        });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = options.fileName.replace(/\.xlsx$/i, "") + ".xlsx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
