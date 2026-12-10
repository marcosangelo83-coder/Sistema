import { BUDGET_LINK_TYPES } from '../services/budget-link.js';
import { formatCents } from '../utils/money.js';
import { DEMAND_STATUS_SUGGESTIONS, normalizeDemandStatus } from '../services/demand-status.js';

const text = (key, label, sourceHeader, sourceIndex, options = {}) => ({
  key,
  label,
  type: 'text',
  ...(sourceHeader !== undefined ? { sourceHeader, sourceIndex } : {}),
  ...options
});

const money = (key, label, sourceHeader, sourceIndex) => ({
  key,
  label,
  sourceHeader,
  sourceIndex,
  type: 'money'
});

const select = (key, label, options, settings = {}) => ({ key, label, type: 'select', options, ...settings });
const checkbox = (key, label) => ({ key, label, type: 'checkbox' });
const date = (key, label) => ({ key, label, type: 'date' });
const number = (key, label) => ({ key, label, type: 'number' });
const longText = (key, label) => ({ key, label, type: 'textarea' });

export const SPREADSHEET_DATASETS = [
  {
    id: 'demandas',
    collection: 'demandas',
    label: 'Iniciativas',
    sourceFile: 'demandas.xlsx',
    sourceSheet: 'Export',
    fields: [
      text('anoOrcamento', 'Ano', 'Ano Orçamento', 0, { lookup: true }),
      text('unidade', 'Unidade', 'Unidade', 1, { type: 'unit' }),
      text('area', 'Área', 'Área', 2, { lookup: true }),
      text('statusOrcamento', 'Situação / Status', 'Status / Orçamento', 3, {
        lookup: true,
        suggestions: DEMAND_STATUS_SUGGESTIONS
      }),
      money('valorEstimadoCentavos', 'Valor Estimado', 'Valor Estimado', 4),
      text('codigoDemanda', 'Cód. Iniciativa (Siged / clarity)', 'Cód. Demanda (Siged / clarity)', 5),
      text('objetoSistema', 'Objeto/Sistema', 'Objeto/Sistema', 6),
      text('categoriaEconomica', 'Categoria Econômica', 'Categoria Econômica', 7, { lookup: true }),
      text('contratacao', 'Contratação', 'Contratação', 8, { type: 'contract' }),
      text('itemContrato', 'Item do Contrato', 'Item do Contrato', 9, { type: 'contractItem' }),
      text('notaEmpenho', 'Nota de Empenho', 'Nota de Empenho', 10, { lookup: true }),
      money('valorEmpenhadoCentavos', 'Valor empenhado', 'Valor empenhado', 11),
      text('ordemServico', 'Ordem de Serviço', 'Ordem de Serviço ', 12, { lookup: true }),
      text('planoInterno', 'Plano Interno', 'Plano Interno', 13, { lookup: true }),
      text('justificativa', 'Justificativa', 'Justificativa', 14),
      select('tipoDespesa', 'Tipo de Iniciativa', [
        ['DESPESA_CONTINUADA', 'Despesa continuada'],
        ['PROJETO', 'Projeto']
      ], { required: true }),
      checkbox('exigenciaLegal', 'Há exigência legal ou de órgão de controle'),
      text('normaLegal', 'Norma / referência legal'),
      checkbox('urgente', 'Iniciativa urgente'),
      date('prazoUrgencia', 'Prazo da urgência'),
      longText('justificativaUrgencia', 'Justificativa da urgência'),
      select('vinculoOrcamentario', 'Vínculo orçamentário', BUDGET_LINK_TYPES),
      { key: 'orcamentoId', label: 'Recurso orçamentário vinculado', type: 'budget' }
    ]
  },
  {
    id: 'orcamentos',
    collection: 'orcamentos',
    label: 'Orçamentos de origem (planilha)',
    sourceFile: 'Cadastro de Orçamento.xlsx',
    sourceSheet: 'Planilha1',
    fields: [
      text('codigoTipo', 'Cód. Tipo', 'Cód. Tipo', 0),
      text('tipo', 'Tipo', 'Tipo', 1, { lookup: true }),
      text('documento', 'Documento', 'Documento', 2),
      text('codigoAcaoOrigem', 'Cpod. Ação', 'Cpod. Ação', 3),
      text('acao', 'Ação', 'Ação', 4, { lookup: true }),
      text('categoriaEconomica', 'Categoria Econômica', 'Categoria Econômica', 5, { lookup: true }),
      money('valorEmpenhadoCentavos', 'Valor empenhado', 'Valor empenhado', 6),
      money('valorVinculadoCentavos', 'Valor vinculado', 'Valor vinculado', 7),
      money('saldoCentavos', 'Saldo', 'Saldo', 8)
    ]
  },
  {
    id: 'unidades',
    collection: 'unidades',
    label: 'Unidades',
    sourceFile: 'Cadastro de Unidades.xlsx',
    sourceSheet: 'Estrutura',
    fields: [
      text('orgaoOrigem', 'Óugão', 'Óugão', 0),
      text('unidadeOrcamentaria', 'Unidade Orçamentária', 'Unidade Orçamentária', 1),
      text('diretorias', 'Diretorias', 'Diretorias', 2),
      text('coordenacaoNivel1', 'Coordenações (n1)', 'Coordenações (n1)', 3),
      text('coordenacaoNivel2', 'Coordenações (n2)', 'Coordenações (n2)', 4),
      text('nivel', 'Nível', 'Nível', 5),
      text('sigla', 'Sigla', 'Sigla', 6),
      text('unidade', 'Unidade', 'Unidade', 7),
      text('unidadePai', 'Unidade superior (hierarquia)', undefined, undefined, { type: 'unit' })
    ]
  },
  {
    id: 'usuarios',
    collection: 'usuarios',
    label: 'Usuários',
    sourceFile: 'Cadastro de usuários.xlsx',
    sourceSheet: 'Planilha1',
    fields: [
      text('nivelOrganizacional', 'Nível (organizacional)', 'Nível', 0),
      text('unidade', 'Unidade', 'Unidade', 1, { type: 'unit' }),
      text('nomeUsuario', 'Usuário', 'Usuário', 2),
      text('perfilOrigem', 'Perfil', 'Perfil', 3),
      text('nivelAcessoOrigem', 'Nível (acesso)', 'Nível', 4),
      text('email', 'Email', 'Email', 5)
    ]
  }
];

export const MANUAL_DATASETS = [
  {
    id: 'contratos',
    collection: 'contratos',
    label: 'Contratos',
    fields: [
      text('numeroContrato', 'Número do contrato'),
      text('objeto', 'Objeto'),
      text('fornecedor', 'Fornecedor'),
      text('unidade', 'Unidade', undefined, undefined, { type: 'unit' }),
      date('vigenciaInicio', 'Início da vigência'),
      date('vigenciaFim', 'Fim da vigência'),
      money('valorTotalCentavos', 'Valor total')
    ]
  },
  {
    id: 'itensContrato',
    collection: 'itensContrato',
    label: 'Itens de contrato',
    fields: [
      text('contratoId', 'Contrato', undefined, undefined, { type: 'contractRef' }),
      text('numeroItem', 'Número do item'),
      text('descricao', 'Descrição'),
      text('unidadeMedida', 'Unidade de medida'),
      number('quantidade', 'Quantidade'),
      money('valorUnitarioCentavos', 'Valor unitário'),
      money('valorTotalCentavos', 'Valor total')
    ]
  }
];

export const DATASETS = [...SPREADSHEET_DATASETS, ...MANUAL_DATASETS];

export function getDataset(datasetId) {
  const dataset = DATASETS.find((item) => item.id === datasetId);
  if (!dataset) {
    throw new Error(`Conjunto de dados desconhecido: ${datasetId}`);
  }
  return dataset;
}

export function formatFieldValue(field, value) {
  if (value === null || value === undefined || value === '') return '';
  if (field.key === 'statusOrcamento') return normalizeDemandStatus(value);
  if (field.type === 'money') return formatCents(value);
  if (field.type === 'checkbox') return value ? 'Sim' : 'Não';
  return String(value);
}
