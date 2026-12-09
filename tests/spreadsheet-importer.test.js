import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { getDataset } from '../src/config/datasets.js';
import { mapRowsToRecords, parseWorkbookFiles } from '../src/services/spreadsheet-importer.js';
import { listPublicSpreadsheetPreview } from '../src/services/public-spreadsheet-preview.js';

describe('mapRowsToRecords', () => {
  it('maps monetary fields to cents and skips blank rows', () => {
    const dataset = getDataset('demandas');
    const headers = dataset.fields
      .filter((field) => Number.isInteger(field.sourceIndex))
      .map((field) => field.sourceHeader);
    const row = Array(dataset.fields.length).fill('');
    row[1] = 'Unidade X';
    row[3] = 'Empenhado';
    row[4] = 'R$ 2.345,67';
    row[10] = 'NE-1';

    const result = mapRowsToRecords(dataset, headers, [
      { rowNumber: 2, values: row },
      { rowNumber: 3, values: Array(dataset.fields.length).fill('') }
    ]);

    expect(result.records).toHaveLength(1);
    expect(result.records[0].id).toBe('demandas_row_2');
    expect(result.records[0].fields.valorEstimadoCentavos).toBe(234567);
    expect(result.records[0].fields.notaEmpenho).toBe('NE-1');
    expect(result.records[0].fields.statusOrcamento).toBe('Empenhado');
    expect(result.records[0].fields).not.toHaveProperty('statusDemanda');
    expect(result.records[0].fields.exigenciaLegal).toBe(false);
    expect(result.blankRows).toBe(1);
    expect(result.incompleteRows).toBe(1);
  });

  describe('prévia pública local da planilha', () => {
    it('projeta categoria e valores sem expor campos internos', async () => {
      const dataset = getDataset('demandas');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(dataset.sourceSheet);
      sheet.addRow(dataset.fields.filter((field) => Number.isInteger(field.sourceIndex)).map((field) => field.sourceHeader));
      const row = Array(15).fill('');
      row[1] = 'Unidade';
      row[3] = 'Suspenso';
      row[4] = 123.45;
      row[7] = 'Despesas Correntes';
      row[14] = 'Informação interna';
      sheet.addRow(row);
      const buffer = await workbook.xlsx.writeBuffer();
      const fetchSpreadsheet = vi.fn(async () => ({ ok: true, arrayBuffer: async () => buffer }));
      const records = await listPublicSpreadsheetPreview(fetchSpreadsheet);
      expect(fetchSpreadsheet).toHaveBeenCalledWith('/demandas.xlsx', { cache: 'no-store' });
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        unidade: 'Unidade',
        schemaVersion: 2,
        situacao: 'Suspenso',
        categoriaEconomica: 'Despesas Correntes',
        valorEstimadoCentavos: 12345
      });
      expect(records[0]).not.toHaveProperty('justificativa');
    });

    it('informa falha de leitura em vez de mostrar totais vazios', async () => {
      await expect(listPublicSpreadsheetPreview(async () => ({ ok: false, status: 404 })))
        .rejects.toThrow('HTTP 404');
    });
  });

  describe('parseWorkbookFiles', () => {
    it('requires all four current spreadsheets', async () => {
      await expect(parseWorkbookFiles([])).rejects.toThrow('Selecione exatamente 4 planilhas atuais');
    });

    it('rejects selecting the same dataset more than once', async () => {
      const repeatedFile = { name: 'demandas.xlsx' };
      await expect(parseWorkbookFiles([
        repeatedFile,
        repeatedFile,
        repeatedFile,
        repeatedFile
      ])).rejects.toThrow('Cada planilha deve ser selecionada uma única vez');
    });
  });

  it('uses the column position to disambiguate repeated source headers', () => {
    const dataset = getDataset('usuarios');
    const headers = dataset.fields
      .filter((field) => Number.isInteger(field.sourceIndex))
      .map((field) => field.sourceHeader);
    const row = ['N1', 'U1', 'Nome', 'GESTOR', 'L2', 'pessoa@example.invalid'];
    const result = mapRowsToRecords(dataset, headers, [{ rowNumber: 2, values: row }]);

    expect(result.records[0].fields.nivelOrganizacional).toBe('N1');
    expect(result.records[0].fields.nivelAcessoOrigem).toBe('L2');
    expect(result.records[0].fields.email).toBe('pessoa@example.invalid');
  });

  it('rejects headers that could silently discard columns', () => {
    const dataset = getDataset('orcamentos');
    expect(() => mapRowsToRecords(dataset, ['Tipo'], [])).toThrow('esperadas 9 colunas');
  });

  it('preserves formulas without cached results as source metadata', () => {
    const dataset = getDataset('orcamentos');
    const headers = dataset.fields
      .filter((field) => Number.isInteger(field.sourceIndex))
      .map((field) => field.sourceHeader);
    const values = Array(dataset.fields.length).fill('');
    values[2] = 'DOC-1';
    const rawValues = [...values];
    rawValues[6] = { formula: 'SUM(A1:A2)' };
    const result = mapRowsToRecords(dataset, headers, [
      { rowNumber: 2, values, rawValues }
    ]);

    expect(result.records[0].fields.valorEmpenhadoCentavos).toBeNull();
    expect(result.records[0].sourceFormulas.valorEmpenhadoCentavos).toBe('SUM(A1:A2)');
  });
});
