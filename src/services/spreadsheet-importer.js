import ExcelJS from 'exceljs';
import { SPREADSHEET_DATASETS } from '../config/datasets.js';
import { parseMoneyToCents } from '../utils/money.js';

function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase('pt-BR');
}

function cellText(cell) {
  if (cell.value === null || cell.value === undefined) return '';
  if (cell.value instanceof Date) return cell.value.toISOString();
  return String(cell.text ?? cell.value).trim();
}

function rawCellValue(value) {
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    if ('formula' in value) return 'result' in value ? value.result : null;
    if ('result' in value) return value.result;
    if ('text' in value) return value.text;
    if (Array.isArray(value.richText)) {
      return value.richText.map((item) => item.text ?? '').join('');
    }
  }
  return value;
}

function rowValues(row, width) {
  return Array.from({ length: width }, (_, index) => cellText(row.getCell(index + 1)));
}

export function mapRowsToRecords(dataset, headers, rows) {
  const expectedHeaders = dataset.fields
    .filter((field) => Number.isInteger(field.sourceIndex))
    .sort((a, b) => a.sourceIndex - b.sourceIndex);
  if (headers.length !== expectedHeaders.length) {
    throw new Error(
      `${dataset.sourceFile}: esperadas ${expectedHeaders.length} colunas, encontradas ${headers.length}.`
    );
  }

  expectedHeaders.forEach((field, index) => {
    if (normalizeText(headers[index]) !== normalizeText(field.sourceHeader)) {
      throw new Error(
        `${dataset.sourceFile}: cabeçalho incompatível na coluna ${index + 1} (esperado "${field.sourceHeader}").`
      );
    }
  });

  const records = [];
  let blankRows = 0;
  let incompleteRows = 0;

  rows.forEach(({ rowNumber, values, rawValues }) => {
    if (!values.some((value) => String(value ?? '').trim())) {
      blankRows += 1;
      return;
    }

    const fields = Object.fromEntries(
      dataset.fields
        .filter((field) => !Number.isInteger(field.sourceIndex))
        .map((field) => [field.key, field.defaultValue ?? (field.type === 'checkbox' ? false : '')])
    );
    const sourceFormulas = {};
    for (const field of expectedHeaders) {
      const rawValue = rawValues?.[field.sourceIndex];
      if (rawValue && typeof rawValue === 'object' && 'formula' in rawValue && !('result' in rawValue)) {
        sourceFormulas[field.key] = rawValue.formula;
      }
      const sourceValue = rawCellValue(rawValue ?? values[field.sourceIndex] ?? '');
      fields[field.key] = field.type === 'money'
        ? parseMoneyToCents(sourceValue)
        : cellText({ value: sourceValue, text: values[field.sourceIndex] ?? '' });
    }

    if (expectedHeaders.some((field) => fields[field.key] === '' || fields[field.key] === null)) {
      incompleteRows += 1;
    }

    const record = {
      id: `${dataset.id}_row_${rowNumber}`,
      fields,
      sourceRow: rowNumber
    };
    if (Object.keys(sourceFormulas).length) record.sourceFormulas = sourceFormulas;
    records.push(record);
  });

  return { records, blankRows, incompleteRows };
}

export function datasetForFileName(fileName) {
  const normalized = normalizeText(fileName);
  const dataset = SPREADSHEET_DATASETS.find((item) => normalizeText(item.sourceFile) === normalized);
  if (!dataset) {
    throw new Error(`Planilha não reconhecida: ${fileName}`);
  }
  return dataset;
}

export async function readSpreadsheetFile(file) {
  const dataset = datasetForFileName(file.name);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());

  const worksheet = workbook.getWorksheet(dataset.sourceSheet);
  if (!worksheet) {
    throw new Error(`${file.name}: aba "${dataset.sourceSheet}" não encontrada.`);
  }

  const headerRow = worksheet.getRow(1);
  const sourceColumnCount = dataset.fields.filter((field) => Number.isInteger(field.sourceIndex)).length;
  const width = Math.max(sourceColumnCount, headerRow.cellCount);
  const headers = rowValues(headerRow, width);
  const rows = [];
  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    rows.push({
      rowNumber,
      values: rowValues(row, width),
      rawValues: Array.from({ length: width }, (_, index) => row.getCell(index + 1).value)
    });
  }

  return {
    dataset,
    ...mapRowsToRecords(dataset, headers, rows)
  };
}

export async function parseWorkbookFiles(files) {
  if (files.length === 1 && datasetForFileName(files[0].name).id === 'unidades') {
    return [await readSpreadsheetFile(files[0])];
  }
  if (files.length !== SPREADSHEET_DATASETS.length) {
    throw new Error(`Selecione exatamente ${SPREADSHEET_DATASETS.length} planilhas atuais.`);
  }

  const selected = files.map((file) => datasetForFileName(file.name));
  const selectedIds = new Set(selected.map((dataset) => dataset.id));
  if (selectedIds.size !== SPREADSHEET_DATASETS.length) {
    throw new Error('Cada planilha deve ser selecionada uma única vez.');
  }

  const parsed = await Promise.all(files.map(readSpreadsheetFile));
  const byDataset = new Map(parsed.map((item) => [item.dataset.id, item]));
  return SPREADSHEET_DATASETS.map((dataset) => byDataset.get(dataset.id));
}
