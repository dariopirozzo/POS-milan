import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const pesoFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(value: number) {
  return pesoFormatter.format(value);
}

export function normalizeSearchText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function matchesSearchTokens(search: string, ...fields: string[]) {
  const normalizedSearch = normalizeSearchText(search);

  if (!normalizedSearch) {
    return true;
  }

  const tokens = normalizedSearch.split(/\s+/).filter(Boolean);
  const haystack = normalizeSearchText(fields.join(" "));

  return tokens.every((token) => haystack.includes(token));
}

export function normalizeNumberInputValue(value: string) {
  return value.replace(/^(-?)0+(?=\d)/, "$1");
}
