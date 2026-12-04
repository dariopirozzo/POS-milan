import JSZip from 'jszip';

export type FixtureCell = string | number | { f: string; v?: number | string };
export type FixtureSheet = { name: string; rows: Record<number, Record<string, FixtureCell>>; extra?: string; hidden?: boolean };

/** Builds a small .xlsx with shared strings, formulas, a drawing and printer settings, like the supplier files. */
export async function buildXlsx(sheets: FixtureSheet[]) {
  const strings: string[] = [];
  const shared = (text: string) => {
    let index = strings.indexOf(text);
    if (index < 0) index = strings.push(text) - 1;
    return index;
  };
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const columns = (letters: string) => [...letters].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0);

  const sheetXml = sheets.map(sheet => {
    const rows = Object.entries(sheet.rows).map(([row, cells]) => {
      const xml = Object.entries(cells).sort(([a], [b]) => columns(a) - columns(b)).map(([col, cell]) => {
        const ref = `${col}${row}`;
        if (typeof cell === 'number') return `<c r="${ref}" s="1"><v>${cell}</v></c>`;
        if (typeof cell === 'string') return `<c r="${ref}" s="1" t="s"><v>${shared(cell)}</v></c>`;
        const cached = typeof cell.v === 'string' ? ` t="e"><f>${cell.f}</f><v>${cell.v}</v>` : `><f>${cell.f}</f><v>${cell.v ?? 0}</v>`;
        return `<c r="${ref}" s="1"${cached}</c>`;
      }).join('');
      return `<row r="${row}" spans="1:11">${xml}</row>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${sheet.extra ?? ''}<pageSetup paperSize="9"/></worksheet>`;
  });

  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, index) => `<sheet name="${escape(sheet.name)}" sheetId="${index + 1}"${sheet.hidden ? ' state="hidden"' : ''} r:id="rId${index + 1}"/>`).join('')}</sheets><calcPr calcId="144525"/></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}</Relationships>`);
  sheetXml.forEach((xml, index) => zip.file(`xl/worksheets/sheet${index + 1}.xml`, xml));
  zip.file('xl/sharedStrings.xml', `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${strings.map(text => `<si><t xml:space="preserve">${escape(text)}</t></si>`).join('')}</sst>`);
  zip.file('xl/styles.xml', '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>');
  zip.file('xl/drawings/drawing1.xml', '<drawing>logo del proveedor</drawing>');
  zip.file('xl/printerSettings/printerSettings1.bin', Buffer.from([1, 2, 3, 4, 5]));
  zip.file('xl/calcChain.xml', '<calcChain/>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

export const docFixture = () => buildXlsx([{
  name: 'Hoja1',
  rows: {
    1: { A: 'Codigo', B: 'Descripcion', C: 'Precio', D: 'Cantidad', G: 'TOTAL:', H: { f: 'SUM(F2:F3719)', v: 0 } },
    2: { A: '/  Tinturas  Sachet - Pomo' },
    3: { A: '18000', B: 'Sachet / Pomo' },
    4: { A: '18021', B: 'Inecto Tintura pomo+ox x75ml', C: 2300 },
    5: { A: '18030', B: 'Issue Sachet', C: 2090, D: 3 },
    3720: { A: '/ Cuidado personal' },
    3721: { A: '000820', B: 'Articulo posterior a la fila 3719', C: 1890.5 },
    3722: { A: '000821', B: 'Articulo sin precio con pedido previo', D: 2 },
  },
}]);

export const cannonNpFixture = () => buildXlsx([
  { name: 'Hoja1', hidden: true, rows: { 1: { A: 'Fragancias Cannon' }, 6: { A: '0001/2 x 80 x 6', B: 8 } } },
  {
    name: 'NP',
    rows: {
      1: { A: 'Fragancias CANNON', C: 'RAZON SOCIAL:', E: ' ZONA: ', F: 'CLTE Nº.: ', H: 'SUC 02' },
      2: { A: ' FECHA:', C: ' DOMICILIO:', E: ' ORD./C.Nº.: ', G: ' CONDICION:' },
      3: { A: 'LISTA ', C: ' LOCALIDAD:', E: ' ENVIAR POR : ' },
      4: { A: 'L   I  N  E  A  S      R  E  G  U  L  A  R  E  S' },
      5: { A: 'Familia Uno', C: 'Familia Dos', E: 'Familia Tres', G: 'Familia Cuatro' },
      6: { A: '0001/2 x 80 x 6', C: '900/2 x 50 x 3', E: 'EDC 8812/5 x 250 x 6', G: '870/1 x 60 x 3' },
      7: { A: 'No editable 2026', C: '100/1 Prob.', D: { f: 'B6', v: 0 }, E: '222/2 x 100', G: 'SUBTOTAL', H: { f: 'SUM(H6:H6)' } },
      8: { A: 'L  I  N  E  A  S     P  R  E  M  I  U  M' },
      9: { A: 'Familia Premium' },
      10: { A: '0001/2 Prob.', B: 4 },
      11: { A: 'INFORME COBRANZA FACTURA ANTERIOR', E: 'FORMA DE PAGO', G: 'LINEA PREMIUM' },
      12: { A: 'FECHA', G: 'SUBTOTAL' },
      13: { G: 'OF.:' },
      14: { A: 'OBSERVACIONES:', G: 'TOTAL' },
      15: { G: 'Fc. N°:' },
    },
    extra: '<mergeCells count="4"><mergeCell ref="A4:H4"/><mergeCell ref="E7:F7"/><mergeCell ref="E13:F13"/><mergeCell ref="A14:F15"/></mergeCells>',
  },
]);

export const ehmFixture = () => {
  const header = { A: 'Codigo', B: 'Pedido', C: 'Descripcion', D: 'P. Final', E: 'Total', F: 'P. Sugerido', G: 'NOVEDADES Y OFERTAS' };
  return buildXlsx([
    {
      name: 'PRODUCTOS',
      rows: {
        4: { A: 'LISTA DE PRECIOS PERFUMERIAS Y MAYORISTAS' },
        12: header,
        13: { C: 'KARSEELL' },
        14: { A: 'KAR01', C: 'Mascara Colageno', D: 23700, E: { f: 'B14*D14' }, F: 33800, G: '¡NUEVO!' },
        15: { D: 'COSTO S/I' },
        16: { A: 'IR001', B: { f: 'COLORACION!B20', v: 0 }, C: 'IGORA ROYAL Tintura Pomo', D: 10062.36, E: { f: 'D16*B16' }, F: 14907.2 },
        17: { A: '00.11', C: 'Tono Mezcla Atenua', D: 10062.36, F: 14907.2, G: '714604175193' },
      },
    },
    {
      name: 'COLORACION',
      rows: {
        9: header,
        10: { C: 'FIDELITE' },
        11: { A: '1', B: 6, C: 'NEGRO', D: 1964.14, E: { f: 'D11*B11', v: 11784.84 }, F: 3140.12 },
        12: { A: 'TOTAL', B: { f: 'SUM(B11:B11)', v: 6 } },
      },
    },
    {
      name: 'IDI MAKE UP - CUVAGE',
      rows: {
        1: { A: 'PRODUCTOS IDI MAKE UP', H: 'ESMALTES CUVAGE' },
        2: { A: 'Codigo Art-Tono', B: 'PEDIDO', C: 'DESCRIPCION', D: 'Precio C/IVA', E: 'Total Pedido', H: 'CODIGO', I: 'DESCRIPCION', J: 'PEDIDO', K: 'COLECCIÓN' },
        3: { A: '01-01', C: 'CORRECTOR GREEN', D: 5980, E: { f: 'D3*B3' }, F: 'SIN STOCK', H: 'CUV735', I: 'THE PISTOL PRINCESS', K: 'MOB WIFE' },
        4: { A: '01-02', C: 'CORRECTOR YELLOW', D: 5980, E: { f: 'D4*B4' }, H: 'CUV206', I: 'THE FEMME FATALE', K: 'MOB WIFE' },
      },
    },
  ]);
};

export const biobellusFixture = () => buildXlsx([{
  name: 'Sheet2',
  rows: {
    1: { B: 'PRECIOS BIOBELLUS OCTUBRE 2026 N°84' },
    2: { A: 'COMPLETAR EL ENCABEZADO (EXCLUYENTE)' },
    4: { A: '.', B: 'Razon Social: ' },
    5: { A: '.', B: 'Direccion: ' },
    6: { A: '.', B: 'CUIT- DNI ' },
    10: { A: 'CANTIDAD', B: 'Codigo', C: 'Nombre Articulo', D: 'Unid x bulto', E: 'MAYORISTA ', F: 'MAYORISTA SIN IVA', G: 'PROFESIONAL ', H: 'PUBLICO / WEB  ' },
    11: { B: '00101722', C: 'Probio Emulsion Rice Glow 100 ml', D: 80, E: 14435.5, F: 11930, G: 16700, H: 18500 },
    12: { A: 2, B: '00100578', C: 'Aceite Drenocirculatorio 250 ml', D: 24, E: 5129.19, F: 4239, G: 7080, H: 9420 },
    13: { A: 'Laboratorio HDM' },
  },
}]);

export const llFixture = () => buildXlsx([{
  name: '1312',
  rows: {
    1: { A: 'VIGENCIA DEL 09/11/26 AL 14/11/26' },
    6: { A: 'CODIGO', C: 'UNILEVER DE ARG.S.A.', D: 'OFERTA', E: 'U/B', F: 'CTDO.', G: 'PEDIDO PRECIO OFERTA', H: 'PEDIDO PRECIO COMUN' },
    63: { A: '01.014.4645', B: '    ', C: 'CIF EXPERT ANTIGRASA (DOY) 450 ml.', D: '           ', E: 15, F: 1763.16, G: { f: 'B63*D63', v: '#VALUE!' }, H: { f: 'B63*F63', v: '#VALUE!' } },
    64: { A: '01.014.4647', B: '    ', C: 'CIF EXPERT ANTIGRASA (DOY) 900 ml.', D: 2799.89, E: 12, F: 2911.33, G: { f: 'B64*D64', v: '#VALUE!' }, H: { f: 'B64*F64', v: '#VALUE!' } },
    65: { G: { f: 'SUM(G7:G64)', v: '#VALUE!' } },
    66: { A: 'CODIGO', C: 'S.C. JOHNSON', D: 'OFERTA', E: 'U/B', F: 'CTDO.', G: { f: 'B66', v: 0 }, H: { f: 'B66', v: 0 } },
    67: { A: '02.001.0001', B: 'dos', C: 'RAID MATA MOSCAS', E: 6, F: 5400, G: { f: 'B67*D67', v: 0 }, H: { f: 'B67*F67', v: 0 } },
  },
}]);
