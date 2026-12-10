"use client";

export async function sendThermalRaster(raster: Uint8Array<ArrayBuffer>) {
  let response: Response;
  try {
    response = await fetch("http://127.0.0.1:17358/print", {
      method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: raster,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("No hubo respuesta del asistente térmico. Revisá si salió un ticket antes de reintentar y verificá que el asistente esté abierto en Windows.");
  }
  if (!response.ok) throw new Error(response.status === 502 ? await response.text() : "El asistente térmico rechazó el ticket. Revisá su configuración en Windows.");
}
