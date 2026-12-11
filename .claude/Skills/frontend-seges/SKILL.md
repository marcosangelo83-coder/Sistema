---
name: frontend-seges
description: modernizar interfaces do sistema de gestao de demandas e iniciativas da seges em javascript modular e vite, com firebase, incluindo menus, busca recolhivel, filtros expansivos, tabelas, dashboards, formularios e responsividade. usar ao criar, revisar ou alterar arquivos em src/views, src/components, src/styles, src/app.js e index.html, preservando regras de negocio, permissoes e exportacoes.
---

# Frontend SEGES

## Contexto confirmado
- Projeto `gestao-demandas` em `C:\Projetos\Sistema`.
- Stack: JavaScript ES modules, Vite 8, Firebase 13, ExcelJS 4 e Vitest 5. `package.json` nao declara React, Redux, Next.js, Tailwind ou bibliotecas de componentes. **Nao aplicar exemplos React da skill `frontend-patterns` neste projeto sem mudanca de arquitetura expressamente autorizada.**
- Entradas e estrutura: `index.html`, `script.js`, `src/app.js`, `src/components/dom.js`, `src/styles/main.css`, `src/views/*.js`.
- Views: `auth-view.js`, `budget-view.js`, `dashboard-view.js`, `import-view.js`, `profiles-view.js`, `public-view.js`, `records-view.js`, `shell-view.js`.
- Camada de dados e regras em `src/services/*.js`; configuracao em `src/config/*.js`. Nao editar essas camadas para mudancas apenas visuais.
- Referencia estetica: organizacao clara e discreta do CifrasEnsaio, **sem copiar marca ou cores**. Manter identidade SEGES azul-escuro, azul, cinza e branco, reutilizando cores e estilos reais de `main.css`.

## Processo obrigatorio
1. Inspecionar a view solicitada, seus eventos, manipulacao de DOM, estado de filtros, chamadas a servicos, estilos e testes relacionados. Nunca presumir nomes de funcoes ou seletores antes de ler o codigo.
2. Explicar o diagnostico e listar arquivos a modificar, riscos e testes previstos. **Pedir aprovacao antes de editar codigo**.
3. Fazer mudancas pequenas, mantendo contratos de DOM e API, comportamento de busca, ordenacao, paginacao, exportacao e estado atual.
4. Nao adicionar dependencias, migrar para React, alterar Firestore, fazer deploy, publicar no GitHub ou mudar configuracoes sem autorizacao.
5. Rodar `npm test` e `npm run build` quando possivel; verificar fluxo visual e teclado. Relatar falhas e limites de verificacao.

## Padrao de filtros recolhiveis
- Em telas de listagem, iniciar o painel de filtros avancados fechado. Mostrar botao `Filtros` com contagem de filtros ativos e uma barra de acoes compacta.
- Ao clicar, expandir ou recolher o painel sem redefinir selecoes, perder estado ou disparar consultas duplicadas. A abertura e o fechamento sao **somente mudancas de visibilidade**.
- Manter todos os filtros existentes. No painel de iniciativas, preservar quando presentes: Ano, Unidade, Area, Cod. Iniciativa, Objeto/Sistema, Plano Interno, Tipo de Iniciativa, Situacao/Status, Categoria economica e Contratacao.
- Exibir resumo compacto/chips dos filtros ativos quando util. Permitir limpar individualmente somente se a logica atual comportar isso com seguranca.
- Manter o comando `Limpar filtros` com a mesma semantica atual. Nunca limpar ao recolher.
- Preservar a contagem de resultados e o comportamento de `Exportar Excel`, inclusive escopo dos registros exportados.
- Se filtros aplicam imediatamente, manter; se exigem `Aplicar`, manter. Nao mudar semantica sem pedido.

## Busca compacta
- Permitir campo de busca compacto ou botao `Buscar` que revela input sob demanda. Focar o input quando aberto.
- Nao apagar o texto ao recolher. Se a busca estiver ativa, deixar o termo perceptivel e acessivel.
- Preservar busca nas colunas, normalizacao, combinacao com filtros e comportamento de consulta vazia. Nao introduzir debounce sem analisar o fluxo atual.

## Design e interacao
- Usar espacamento consistente, hierarquia clara, cartoes discretos, bordas suaves, contrastes adequados e botoes padronizados; evitar gradientes e animacoes excessivas.
- Preferir reutilizacao de funcoes e utilitarios de `src/components/dom.js` quando compativel; evitar duplicacao de listeners e re-render que perca foco/estado.
- Usar HTML semantico, labels associados, `aria-expanded`, `aria-controls`, foco visivel e operacao por teclado.
- Para painel inline, nao usar semantica de modal; para drawer/modal, tratar Escape, foco e retorno ao acionador.
- Em telas pequenas, empilhar controles sem rolagem horizontal da pagina. Respeitar `prefers-reduced-motion`.
- Preservar mensagens de erro, estados vazios e carregamento.

## Protecao funcional
- Nao alterar autenticacao, autorizacao, perfis, hierarquia de unidades, regras do Firestore ou visibilidade de dados por unidade.
- Nao alterar orcamento, limites, reservas, alocacoes, PI, ordens de servico, empenhos, contratos, demandas, calculos ou relatorios por motivo estetico.
- Nao alterar `src/services`, `src/config`, `firestore.rules`, colecoes, APIs ou estrutura de dados sem autorizacao explicita e justificativa tecnica.
- Esconder controles na interface **nao** substitui autorizacao no backend.

## Criterios de aceite
- [ ] Painel de filtros inicia fechado e abre/fecha por clique e teclado.
- [ ] Selecao e resultados permanecem iguais apos fechar/reabrir.
- [ ] Busca compacta preserva termo e combinacao de filtros.
- [ ] Contagem de filtros e de registros esta correta.
- [ ] Limpar filtros so limpa quando acionado.
- [ ] Exportar Excel, paginacao, ordenacao e permissoes continuam funcionando.
- [ ] Identidade azul/cinza preservada; mobile e acessibilidade verificados.
- [ ] `npm test` e `npm run build` executados quando disponiveis; resultados informados.

## Exemplo de ativacao
"Modernize os filtros e a busca em `src/views/dashboard-view.js` com um painel recolhivel e barra compacta, mantendo azul e cinza, sem alterar servicos, resultados, exportacao nem permissoes. Primeiro mostre o plano."
