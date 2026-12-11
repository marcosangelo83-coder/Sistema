# 1. Arquitetura

## 1.1 Índice

1. [Aplicação web](#2-aplicação-web)
2. [Persistência e acesso](#3-persistência-e-acesso)
3. [Importação](#4-importação)
4. [Limites da versão inicial](#5-limites-da-versão-inicial)

## 2. Aplicação web

O painel inicial foi preservado em `legacy/`. A aplicação ativa usa Vite, HTML, CSS e JavaScript modular sem framework de interface. `src/app.js` coordena login e eventos; views separadas cuidam do shell, dashboard, cadastros e consulta pública. `src/config/datasets.js` separa os quatro formatos de planilha dos cadastros manuais de contratos e itens.

Valores dos registros são apresentados com `textContent` e controles DOM; conteúdo de planilha não é interpolado como HTML. Estilos ficam em `src/styles/main.css`.

## 3. Persistência e acesso

Firebase Authentication estabelece a sessão. Cloud Firestore mantém `demandas`, `orcamentos` (cadastro legado importado), `limitesOrcamentarios`, `reservasOrcamentarias`, `vinculacoesFinanceiras`, `movimentacoesOrcamentarias`, `unidades`, `usuarios`, `contratos`, `itensContrato`, `demandasPublicas`, `perfisAcesso` e `auditoria`. Credenciais e identificação do projeto são fornecidas pelo ambiente Vite; não há valores reais no repositório.

Perfis ativos consultam todas as demandas; operações de escrita são permitidas a `ADMINISTRADOR` ou a usuários cujo `unidadesPermitidas` contenha o nome exato da unidade da demanda. As regras do Firestore aplicam a mesma validação da interface. A rota pública lê apenas a projeção restrita `demandasPublicas`, com leitura limitada a registros ativos. Criação, edição, desativação e restauração gravam eventos de auditoria; exclusões físicas são bloqueadas.

O módulo financeiro usa coleções próprias para não migrar nem sobrescrever os documentos legados de `orcamentos`. Operações de limite, reserva, conversão, cancelamento e empenho usam transações Firestore e criam movimentações append-only; os totais calculados são alterados junto com a movimentação relacionada. A interface e as regras locais restringem essas operações ao `ADMINISTRADOR`.

## 4. Importação

O navegador lê XLSX escolhido pelo operador, valida nome, aba, número e ordem dos cabeçalhos, apresenta contagens antes de gravar e cria somente documentos ausentes. Linhas vazias são ignoradas; linhas parciais são preservadas. IDs de origem combinam cadastro e linha. Valores monetários são normalizados para centavos inteiros.

As planilhas não são incluídas no bundle. A importação de usuários não cria contas; o administrador vincula explicitamente os cadastros a `perfisAcesso`.

## 5. Limites da versão inicial

1. O projeto Firebase ainda requer configuração, validação das regras no Emulator Suite e provisionamento pelo responsável; as regras desta etapa não foram publicadas.
2. A hierarquia não é inferida automaticamente: a administração deve manter o campo `Unidade superior` e incluir em `unidadesPermitidas` a unidade do usuário e seus descendentes autorizados.
3. O sistema não implementa Cloud Functions, anexos nem integração real com SIAFI.
4. A importação é não destrutiva: não substitui demandas já editadas; a reimportação atualiza somente a projeção pública a partir dos dados internos.
5. O painel anterior permanece acessível em desenvolvimento por `legacy/index.html`; a cópia e a planilha não são incluídas no build público.
