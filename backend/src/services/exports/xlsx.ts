import JSZip from 'jszip';
import { AppError } from '../../utils/appError';
import { encodeXml } from '../purchase-orders/xlsx';

export type ExcelCell = string | number | boolean | null;
export type ExcelSheet = {
  name: string;
  headers: string[];
  rows: ExcelCell[][];
};

function xml(value: string) {
  return encodeXml(value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''));
}

function columnName(index: number) {
  let name = '';
  for (
    let number = index + 1;
    number > 0;
    number = Math.floor((number - 1) / 26)
  ) {
    name = String.fromCharCode(65 + ((number - 1) % 26)) + name;
  }
  return name;
}

function cellXml(value: ExcelCell, address: string, header = false) {
  const style = header ? ' s="1"' : '';
  if (value === null) return `<c r="${address}"/>`;
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new AppError('La exportación contiene un número inválido', 400);
    return `<c r="${address}" s="2"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean')
    return `<c r="${address}" t="b"><v>${Number(value)}</v></c>`;
  // Inline strings keep EANs, document numbers and formula-like text literal.
  return `<c r="${address}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

export async function buildExcel(sheets: ExcelSheet[]) {
  if (!sheets.length)
    throw new AppError('La exportación debe incluir al menos una hoja', 400);
  const zip = new JSZip();
  const names = new Set<string>();
  const definitions: string[] = [];
  for (const [index, sheet] of sheets.entries()) {
    if (
      !sheet.headers.length ||
      sheet.headers.length > 16384 ||
      sheet.rows.length > 1048575
    ) {
      throw new AppError(
        'El tamaño de la exportación supera los límites de Excel',
        400,
      );
    }
    let name =
      sheet.name
        .replace(/[\\/*?:\[\]]/g, ' ')
        .replace(/^'+|'+$/g, '')
        .trim()
        .slice(0, 31) || 'Datos';
    const baseName = name;
    let suffix = 1;
    while (names.has(name.toLowerCase())) {
      const tail = ` (${++suffix})`;
      name = baseName.slice(0, 31 - tail.length) + tail;
    }
    names.add(name.toLowerCase());
    const last = columnName(sheet.headers.length - 1);
    const rows = [sheet.headers, ...sheet.rows]
      .map((row, rowIndex) => {
        if (row.length !== sheet.headers.length)
          throw new AppError(
            'Las columnas de la exportación no coinciden',
            400,
          );
        return `<row r="${rowIndex + 1}">${row.map((value, col) => cellXml(value, columnName(col) + (rowIndex + 1), rowIndex === 0)).join('')}</row>`;
      })
      .join('');
    const cols = sheet.headers
      .map((header, col) => {
        const width = Math.min(
          48,
          Math.max(
            14,
            header.length + 3,
            ...sheet.rows
              .slice(0, 100)
              .map((row) => String(row[col] ?? '').length + 2),
          ),
        );
        return `<col min="${col + 1}" max="${col + 1}" width="${width}" customWidth="1"/>`;
      })
      .join('');
    zip.file(
      `xl/worksheets/sheet${index + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${last}${sheet.rows.length + 1}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData><autoFilter ref="A1:${last}${sheet.rows.length + 1}"/></worksheet>`,
    );
    definitions.push(
      `<sheet name="${xml(name).replace(/"/g, '&quot;')}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
    );
  }
  const relationships = sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('');
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${definitions.join('')}</sheets></workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}<Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    '_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="workbook" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  zip.file(
    'xl/styles.xml',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.########"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3B2A20"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  );
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
