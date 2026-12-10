import { createPublicDemandProjection } from './public-demand-projection.js';
import { readSpreadsheetFile } from './spreadsheet-importer.js';

export async function listPublicSpreadsheetPreview(fetchSpreadsheet = fetch) {
  const response = await fetchSpreadsheet('/demandas.xlsx', { cache: 'no-store' });
  if (!response.ok) throw new Error(`Não foi possível ler a planilha local (HTTP ${response.status}).`);
  const { records } = await readSpreadsheetFile({
    name: 'demandas.xlsx',
    arrayBuffer: () => response.arrayBuffer()
  });
  return records.map((record) =>
    createPublicDemandProjection(record.id, record.fields, true, {
      includeEconomicCategory: true,
      useSpreadsheetStatus: true,
      includeContractSummary: true,
      includeCommitmentAmount: true,
      includeInternalPlan: true,
      includeSpreadsheetDetails: true
    })
  );
}
