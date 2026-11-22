"""Build a review list from the exact NDJSON used by the importer."""
from collections import defaultdict
from pathlib import Path
import json
import os
import tempfile

root = Path(__file__).resolve().parents[3] / ".local/dsi"

def rows(name):
    with (root / (name + ".ndjson")).open() as src:
        for line in src:
            yield json.loads(line)

owners = defaultdict(set)
for row in rows("productos"):
    if row.get("FechaBaja"):
        continue
    for code in [row["CodArticulo"], *(b["CodBarra"] for b in row.get("barras", []))]:
        owners["".join(code.split()).lower()].add(row["Id"])

report = {
    "codigos_compartidos": {code: sorted(ids) for code, ids in owners.items() if len(ids) > 1},
    "barras_sin_articulo": list(rows("barras_huerfanas")),
    "turnos_sin_cierre": [r["Id"] for r in rows("cajas") if not r.get("Cierre")],
    "ventas_vigentes_sin_imputacion": [r["IdMovimiento"] for r in rows("ventas") if r["Tipo"] == "F" and not r.get("FechaBaja") and not r.get("imputaciones")],
}
with tempfile.NamedTemporaryFile(mode="w", dir=root, delete=False) as dest:
    json.dump(report, dest, indent=2)
os.replace(dest.name, root / "incidencias.json")
print({key: len(value) for key, value in report.items()})
