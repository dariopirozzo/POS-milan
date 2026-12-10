"""Export the restored DSI snapshot to independently verifiable NDJSON packages."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = Path(os.environ.get("DSI_EXPORT_DIR", ROOT / ".local/dsi"))
OUT.mkdir(mode=0o700, parents=True, exist_ok=True)
os.umask(0o077)

# Short aliases give the package a stable schema. Strings retain leading zeros.
queries = {
    "productos": """
SELECT a.Id,a.CodArticulo,a.Descripcion,a.SKU,a.Stock,a.StockCritico,a.Costo,
 a.LlevaStock,a.FechaBaja,a.FechaAlta,a.IdRubro,r.Descripcion categoria,
 dbo.fnPrecioVenta(a.CodArticulo,0,1,0,0) precio,
 JSON_QUERY((SELECT b.CodBarra,b.IdVariante FROM ArticulosCodBarra b WHERE b.IdArticulo=a.Id ORDER BY b.CodBarra,b.IdVariante FOR JSON PATH)) barras,
 JSON_QUERY((SELECT s.Id,s.IdDeposito,s.IdVariante,s.Stock,s.Minimo,s.Maximo,s.Unidades FROM ArticulosStock s WHERE s.IdArticulo=a.Id ORDER BY s.Id FOR JSON PATH)) existencias,
 JSON_QUERY((SELECT p.Id,p.IdLista,p.IdVariante,p.CantMinima,p.Precio FROM ArticulosPrecio p WHERE p.CodArticulo=a.CodArticulo ORDER BY p.Id FOR JSON PATH)) listas
""",
    "barras_huerfanas": "SELECT b.IdArticulo,b.CodBarra,b.IdVariante",
    "cajas": "SELECT t.*",
    "ventas": """
SELECT m.IdMovimiento,m.IdComprobante,m.IdPtoVenta,m.IdEntidad,m.Tipo,m.Letra,m.Numero,
 m.Fecha,m.FechaAlta,m.UserAlta,m.FechaBaja,m.UserBaja,m.Signo,m.ImpTotal,m.PorDescuento,m.ImpDescuento,
 m.CAE,m.VtoCAE,m.IdMoneda,m.Cotizacion,c.Descripcion comprobante,c.CodigoAFIP,
 JSON_QUERY((SELECT d.* FROM MovimientosDetalle d WHERE d.IdMovimiento=m.IdMovimiento ORDER BY d.Renglon FOR JSON PATH)) detalle,
 JSON_QUERY((SELECT i.IdImputacion,i.Tipo,i.Importe FROM Imputaciones i WHERE i.IdVenta=m.IdMovimiento ORDER BY i.IdImputacion,i.Tipo FOR JSON PATH)) imputaciones,
 JSON_QUERY((SELECT p.Item,p.Tipo,p.Importe,p.IdPago FROM MovimientosPagos p WHERE p.IdMovimiento=m.IdMovimiento ORDER BY p.Item FOR JSON PATH)) pagosDirectos
""",
    "recibos": """
SELECT m.IdMovimiento,m.IdPtoVenta,m.Numero,m.Letra,m.Fecha,m.FechaAlta,m.FechaBaja,
 m.UserAlta,m.IdEntidad,m.Signo,m.ImpTotal,
 JSON_QUERY((SELECT p.Item,p.Tipo,p.Importe,p.IdPago,t.IdEntidad,t.Anulado FROM MovimientosPagos p LEFT JOIN Tesoreria t ON t.IdTesoreria=p.IdPago WHERE p.IdMovimiento=m.IdMovimiento ORDER BY p.Item FOR JSON PATH)) pagos
""",
}
queries["clientes"] = """
SELECT e.*,
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdProvincia) AS [Provincia],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdCondIva) AS [CondicionIVA],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdCondVta) AS [CondicionVenta],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdLista) AS [ListaPrecios],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdVendedor) AS [Vendedor],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdTransporte) AS [Transporte],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdZona) AS [Zona],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdCredito) AS [ClasificacionCredito],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdRubro) AS [Rubro],
 (SELECT t.Descripcion FROM TablasDetalle t WHERE t.Id=e.IdCentroCosto) AS [CentroCosto],
 (SELECT h.Nombre FROM Entidades h WHERE h.Id=e.IdCabecera) AS Cabecera
"""
queries["proveedores"] = queries["clientes"]
queries["compras"] = """
SELECT m.*, c.Descripcion comprobante,
 JSON_QUERY((SELECT d.* FROM MovimientosDetalle d WHERE d.IdMovimiento=m.IdMovimiento ORDER BY d.Renglon FOR JSON PATH)) detalle,
 JSON_QUERY((SELECT i.* FROM Imputaciones i WHERE i.IdVenta=m.IdMovimiento ORDER BY i.IdImputacion,i.Tipo FOR JSON PATH)) imputaciones,
 JSON_QUERY((SELECT p.*, t.Anulado FROM MovimientosPagos p LEFT JOIN Tesoreria t ON t.IdTesoreria=p.IdPago WHERE p.IdMovimiento=m.IdMovimiento ORDER BY p.Item FOR JSON PATH)) pagos
"""

sources = {
    "clientes": ("Entidades e WHERE e.Tipo='CL'", "e.Id"),
    "proveedores": ("Entidades e WHERE e.Tipo='PR'", "e.Id"),
    "compras": ("Movimientos m LEFT JOIN Comprobantes c ON c.Id=m.IdComprobante WHERE m.TipoMov='C'", "m.IdMovimiento"),
    "productos": ("Articulos a LEFT JOIN TablasDetalle r ON r.Id=a.IdRubro", "a.Id"),
    "barras_huerfanas": ("ArticulosCodBarra b WHERE NOT EXISTS (SELECT 1 FROM Articulos a WHERE a.Id=b.IdArticulo)", "b.IdArticulo,b.CodBarra,b.IdVariante"),
    "cajas": ("Turnos t", "t.Id"),
    "ventas": ("Movimientos m LEFT JOIN Comprobantes c ON c.Id=m.IdComprobante WHERE m.TipoMov='V' AND m.Tipo IN ('F','C')", "m.IdMovimiento"),
    "recibos": ("Movimientos m WHERE m.TipoMov='V' AND m.Tipo='P'", "m.IdMovimiento"),
}

default_queries = list(queries)
queries.update({
    "rubros": "SELECT r.Id,r.Codigo,r.Descripcion,r.FechaBaja",
    "articulos_fiscales": "SELECT a.Id,a.IdProveedor,a.IdIva, i.Descripcion iva",
    "ajustes_stock": """SELECT m.IdMovimiento,m.Tipo,m.Fecha,m.FechaAlta,m.FechaBaja,
 d.Renglon,d.CodArticulo,d.Cantidad,d.LlevaStock,d.IdStock,
 s.IdDeposito,s.IdArticulo""",
    "otros_comprobantes": queries["compras"],
    "transferencias_stock": """SELECT t.*,
 JSON_QUERY((SELECT d.* FROM TransferenciasStockDetalle d WHERE d.IdTransferencia=t.Id ORDER BY d.Id FOR JSON PATH)) detalle""",
})
sources.update({
    "rubros": ("TablasDetalle r WHERE r.Tabla='RUBROS'", "r.Id"),
    "articulos_fiscales": ("Articulos a LEFT JOIN TablasDetalle i ON i.Id=a.IdIva", "a.Id"),
    "ajustes_stock": ("MovimientosDetalle d JOIN Movimientos m ON m.IdMovimiento=d.IdMovimiento "
                      "LEFT JOIN ArticulosStock s ON s.Id=d.IdStock "
                      "WHERE m.TipoMov='V' AND m.Tipo IN ('I','E')", "m.IdMovimiento,d.Renglon"),
    "otros_comprobantes": ("Movimientos m LEFT JOIN Comprobantes c ON c.Id=m.IdComprobante "
                           "WHERE m.TipoMov='V' AND m.Tipo NOT IN ('F','C','P','I','E')", "m.IdMovimiento"),
    "transferencias_stock": ("TransferenciasStock t", "t.Id"),
})
selected = sys.argv[1:] or default_queries
if any(name not in queries for name in selected):
    sys.exit("Nombre de exportación desconocido.")
with tempfile.TemporaryDirectory(dir=OUT) as temp:
    previous = OUT / "manifest.json"
    manifest = json.loads(previous.read_text()) if previous.exists() else {}
    for name in selected:
        fields = queries[name]
        source, order = sources[name]
        # FOR JSON yields one object per row, not one large result truncated by sqlcmd.
        sql = f"SET NOCOUNT ON; SELECT ({fields} FOR JSON PATH,WITHOUT_ARRAY_WRAPPER) FROM {source} ORDER BY {order}; SELECT COUNT_BIG(*) FROM {source};\n"
        dest = Path(temp, name + ".ndjson")
        digest = hashlib.sha256()
        count = 0
        expected = None
        with tempfile.TemporaryFile() as query, dest.open("wb") as out:
            query.write(sql.encode())
            query.seek(0)
            with subprocess.Popen([HERE / "sql.sh"], stdin=query, stdout=subprocess.PIPE) as proc:
                pending = b""
                for line in proc.stdout:
                    row = line.rstrip(b"\r\n")
                    if not row and not pending:
                        continue
                    if not pending and row.strip().isdigit():
                        expected = int(row.strip())
                        continue
                    if not pending and not row.startswith(b"{"):
                        raise ValueError(row[:200])
                    pending += row
                    try:
                        json.loads(pending)
                    except json.JSONDecodeError:
                        continue
                    out.write(pending + b"\n")
                    digest.update(pending + b"\n")
                    pending = b""
                    count += 1
                if proc.wait() or pending or expected != count:
                    sys.exit(f"Exportación incompleta de {name}: {count}/{expected}")
        manifest[name] = {"count": count, "sha256": digest.hexdigest()}
        print(name, count, flush=True)
    Path(temp, "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    for name in [*(n + ".ndjson" for n in selected), "manifest.json"]:
        os.replace(Path(temp, name), OUT / name)
