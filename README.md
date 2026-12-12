# Painel de Gestão de Iniciativas - SEGES

## 1.1 Objetivo

Aplicação web modular em HTML, CSS e JavaScript, com Firebase Authentication e Cloud Firestore, para transformar as planilhas atuais em cadastros editáveis e produzir relatórios anuais.

## 1.2 Documentação

Consulte [visão geral](docs/01-VISAO-GERAL.md), [arquitetura](docs/03-ARQUITETURA.md), [modelo de dados](docs/04-MODELO-DADOS.md), [regras iniciais](docs/05-REGRAS-NEGOCIO.md) e [pendências](docs/15-PENDENCIAS.md).

## 1.3 Requisitos locais

1. Node.js compatível com Vite.
2. npm disponível como `npm.cmd` no PowerShell.
3. Projeto Firebase de desenvolvimento, ou Firebase Emulator Suite.
4. Uma conta Firebase Authentication provisionada e um perfil inicial de administrador.

## 1.4 Configuração Firebase

1. Copie `.env.example` para `.env.local` (o arquivo local deste ambiente já está preparado).
2. No Firebase Console, abra as configurações do aplicativo Web registrado e preencha `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID` e `VITE_FIREBASE_APP_ID`. O ID deste projeto é `demandas-a6aa3`; os demais valores devem ser copiados da configuração do aplicativo Web, sem suposições.
3. Não comite `.env.local`; ele é ignorado pelo Git.
4. Habilite o provedor de e-mail e senha no Firebase Authentication.
5. Publique `firestore.rules` antes de usar os cadastros.
6. Crie uma conta no Firebase Authentication por um processo administrativo autorizado.
7. No Firestore, crie `perfisAcesso/{uid}` para a conta administrativa com `nome`, `email`, `perfil: "ADMINISTRADOR"`, `ativo: true` e `unidadeId: null`.
8. Não existe criação pública de contas, criação de senhas a partir da planilha nem bootstrap automático de administrador.

Cadastre o usuário com órgão, unidade orçamentária e área e vincule-o a um perfil `USUARIO` na administração de perfis. A lista `unidadesPermitidas` é calculada a partir da área e suas subordinadas, usando as siglas das iniciativas. Perfis antigos preservam seu escopo até a revisão; lista vazia permite apenas consulta.

Um JSON de Service Account é uma credencial administrativa de servidor e não substitui a configuração da aplicação web. Nunca o copie para `.env.local`, `src/`, `public/` ou `dist/`; a interface usa os campos `VITE_FIREBASE_*` da configuração de aplicativo Web no Firebase Console. Arquivos de Service Account são ignorados pelo Git.

Para usar os emuladores, configure `VITE_USE_FIREBASE_EMULATOR=true` e os endereços/portas do Auth e Firestore no `.env.local`; inicie o Firebase Emulator Suite em outro terminal.

## 1.5 Execução e validação

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd test
node --test legacy\legacy.test.cjs
npm.cmd run build
```

## 1.6 Importação das planilhas

1. Entre com perfil `ADMINISTRADOR`.
2. Abra **Importar planilhas** e selecione os arquivos atuais. Nenhum dado pessoal está embutido no bundle web.
3. Revise contagens de linhas vazias/incompletas antes de confirmar.
4. Importe os novos registros para as coleções `demandas`, `orcamentos`, `unidades` e `usuarios`.
5. Edite e desative/restaure os cadastros pelas telas correspondentes. Contratos e itens de contrato são cadastros manuais.

A planilha de unidades pode ser enviada separadamente: a prévia concilia áreas pela sigla, apresenta alterações e perfis afetados e exige confirmação. Áreas ausentes não são excluídas. As demais planilhas ignoram linhas vazias e preservam registros existentes na reimportação. Valores monetários são persistidos em centavos; fórmulas sem resultado são mantidas como metadados. Importar usuários não cria contas de autenticação.

## Consulta pública

A página inicial é pública e apresenta a visão geral e a consulta de iniciativas em modo somente leitura. O menu superior **Acesso restrito** leva à autenticação; a rota `/consulta-publica` continua disponível diretamente para filtrar e exportar CSV. A área pública consulta exclusivamente `demandasPublicas`, uma projeção sincronizada pelo sistema. Quando habilitados os detalhes da planilha, a projeção inclui código da iniciativa, nota de empenho, ordem de serviço e justificativa, além dos campos públicos anteriores. Esses dados ficam acessíveis publicamente, inclusive fora da interface. Os demais cadastros e dados orçamentários continuam restritos aos perfis autorizados.

A **Visão geral** combina busca, seleção múltipla e filtros por coluna com indicadores, resumos e exportação Excel dos registros visíveis. A tabela analítica inclui as colunas da planilha de iniciativas, exceto valor empenhado. O cartão **Total** soma os cartões de despesas de capital e correntes, sem outras categorias. Os indicadores e resumos mantêm os cálculos existentes: o valor aprovado usa o valor estimado das iniciativas nessa situação, e os valores por situação empenhada usam o campo de valor empenhado. Valores ausentes ou aguardando sincronização são sinalizados nas tabelas.

Os painéis de filtros começam recolhidos; o número no botão conta apenas os campos ativos do painel, sem incluir busca ou filtros de coluna. As tabelas começam com dez linhas por página e permitem selecionar 10, 25, 50 ou 100 e ordenar pelas colunas disponíveis. Ao alterar a busca ou os filtros, retornam à primeira página. Totais e exportações consideram todos os registros filtrados; o Excel da visão geral e o CSV público seguem a ordenação da tabela analítica correspondente.

Os filtros incluem objeto/sistema, plano interno e tipo de iniciativa. O cadastro exige selecionar **Despesa continuada** ou **Projeto**; registros antigos ou importados sem essa informação permanecem não classificados até serem editados. Os cartões **Iniciativas em análise** e **Iniciativas aprovadas** somam o valor estimado das iniciativas em cada situação; **Iniciativas concluídas** corresponde ao valor empenhado na situação **Entregue**. O resumo por objeto/sistema utiliza os mesmos filtros e cálculos dos demais relatórios.

O cartão **Iniciativas autorizadas** indica que o cálculo por vínculos orçamentários ainda não está disponível. O fluxo atual de reservas e vinculações ainda não implementa a distribuição de saldo entre empenhos, ordens de serviço e iniciativas.

Os cartões e as tabelas de resumo apresentam, na mesma ordem, iniciativas em análise, aprovadas, autorizadas, suspensas, canceladas e concluídas. Nas tabelas, o valor autorizado também permanece indisponível; situações históricas **Empenhada** e **Em andamento** não são automaticamente consideradas autorizações. A tabela analítica mantém o detalhamento original dos registros.

O relatório anual separa cada ano por **Projeto**, **Despesa continuada** e demais classificações presentes. Iniciativas sem tipo são apresentadas como **Não classificada**, sem serem atribuídas automaticamente a outro grupo.

O campo **Situação / Status** corresponde à coluna **Status / Orçamento** da planilha. Ele oferece **Em análise**, **Aprovada**, **Em andamento**, **Empenhada**, **Cancelada**, **Suspensa** e **Entregue**, preservando outros valores importados. Os valores antigos “A empenha” e “A empenhar” são exibidos e agrupados como **Aprovada**, sem alterar os registros originais; variações como “Empenhado” e “Empenhada” também são agrupadas. O antigo campo independente `statusDemanda` permanece preservado nos registros existentes, mas não determina a situação exibida.

O build de produção habilita em `.env.production` as opções públicas de categoria econômica, situação, contratação, valor empenhado, plano interno e detalhes da planilha. Publique as regras atualizadas antes do aplicativo e sincronize as projeções existentes pela reimportação administrativa das planilhas. A reimportação também pode criar registros ainda não existentes; revise a prévia antes de confirmar. Enquanto as projeções antigas não forem sincronizadas, as novas colunas indicam que aguardam sincronização. Com as configurações ausentes ou `false`, as gravações mantêm o formato anterior compatível com as regras antigas. Desabilitar uma opção não remove dados já publicados até que as projeções sejam novamente sincronizadas.

Para validar os cartões públicos antes dessa sincronização, inicie o servidor local e acesse `http://127.0.0.1:5173/?previa=planilha` (ajuste a porta conforme exibida no terminal). Essa prévia, disponível somente no servidor de desenvolvimento, usa a planilha local `demandas.xlsx`, não grava no Firebase e pode diferir dos registros atuais da base.

## Orçamento, reservas e vinculações

Os menus superiores agrupam as funções em **Iniciativas** e **Orçamento**. O módulo **Orçamento** usa coleções separadas para limites, reservas, vinculações financeiras e movimentações; o cadastro de `orcamentos` importado da planilha permanece preservado como origem legada. O disponível é calculado em centavos como limite atualizado menos reservas em aberto e valores vinculados; empenhos são uma parcela do vinculado. Somente `ADMINISTRADOR` executa operações orçamentárias. A unidade da iniciativa deve estar na hierarquia atendida pelo limite; revise limites existentes após alterações na hierarquia.

Na visão orçamentária, exercício e unidade responsável restringem os registros por seu limite associado. A busca filtra as linhas de cada tabela; indicadores e relatório consolidado consideram também os limites ativos associados aos resultados, sem duplicação. Registros sem limite associado continuam visíveis quando não há filtro por exercício ou unidade.

Valide `firestore.rules` com o Emulator Suite e confirme a matriz de permissões antes de habilitar o módulo em qualquer projeto Firebase.

## Acesso e segurança

`ADMINISTRADOR` pode gerenciar todos os cadastros. Perfis ativos com `unidadesPermitidas` podem consultar todas as iniciativas, mas criar, alterar e desativar somente iniciativas cuja unidade esteja exatamente na lista provisionada. As regras do Firestore repetem a validação. O orçamento legado e o ledger financeiro são restritos ao administrador.

No cadastro de iniciativas, administradores podem selecionar registros ativos em várias páginas e alterar um campo por vez. Cada iniciativa é salva em uma transação independente; conflitos, dados inválidos e outras falhas são informados individualmente, sem desfazer os sucessos. Contratos e itens utilizados na alteração em massa devem estar previamente cadastrados, e os campos dependentes continuam sujeitos às validações existentes.

Todos os usuários autenticados com perfil ativo podem consultar o histórico das iniciativas, incluindo valores anteriores, novos e a identificação do usuário. Os detalhes dos campos passam a ser registrados a partir desta versão; eventos antigos podem não contê-los, e importações antigas não permitem reconstruir o histórico por iniciativa. A consulta depende da publicação autorizada das regras atualizadas do Firestore antes do aplicativo; não fica disponível para visitantes sem autenticação.

O painel legado e sua planilha ficam fora do build de Hosting para não publicar os dados-fonte. Eles podem ser abertos no servidor de desenvolvimento pelo link **Abrir painel legado**.

Na interface, os registros são chamados de iniciativas. Para manter a compatibilidade, permanecem os nomes técnicos existentes, incluindo `demandas.xlsx`, sua coluna `Cód. Demanda (Siged / clarity)` e as coleções `demandas` e `demandasPublicas`.

Não publique sem configurar Firebase, revisar e publicar as regras, provisionar as listas de unidades autorizadas e validar a projeção da consulta pública. A aplicação não contém credenciais nem integrações externas reais.
