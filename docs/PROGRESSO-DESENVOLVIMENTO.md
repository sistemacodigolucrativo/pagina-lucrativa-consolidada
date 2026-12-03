# Progresso de desenvolvimento

## 2026-12-02 — Renomeação da cópia pública para Método VDI

- **Repositório:** sistemacodigolucrativo/pagina-lucrativa-consolidada.
- **Pedido:** substituir “Método Código Lucrativo” e “Código Lucrativo” por “Método VDI” na copy pública.
- **Status:** alteração registrada na branch rename-metodo-vdi-2026-12-02; aguardando revisão antes de mesclar no main.
- **Concluído:** criada a branch de backup antes das edições; atualizados título e SEO, textos da página de vendas, informações públicas e fluxo público de pedido, pagamento e personalização; atualizadas as expectativas dos testes relacionados.
- **Configuração salva:** textos antigos já salvos no editor de copy pública também são normalizados para “Método VDI” na leitura, sem alteração direta do banco de dados.
- **Verificação:** comparação remota confirmou que main e o backup continuam no commit original, e que a copy pública alvo não contém as expressões antigas. Build, typecheck e E2E não foram executados, pois a edição foi feita remotamente sem clonar o repositório.
- **Última etapa concluída:** alterações verificadas na branch de trabalho.
- **Próximo passo:** revisar a branch; mesclar no main somente com aprovação, pois push no main aciona o deploy da VPS.

## 2026-12-02 — Ajuste após a validação

- **Resultado do workflow:** 88 dos 89 arquivos de teste passaram; 363 dos 364 testes passaram. A falha era uma expectativa desatualizada no teste do fluxo de pagamento, ainda comparando o nome antigo.
- **Typecheck:** concluído antes da etapa de testes. O build e o deploy da VPS foram ignorados porque a validação falhou.
- **Correção:** atualizada a expectativa do teste para “Método VDI”.
- **Próximo passo:** validar novamente o main e confirmar que o workflow de publicação conclui o build e a atualização da VPS.

## 2026-12-02 — Alinhamento da identidade visual pública do Método VDI

    - **Repositório:** sistemacodigolucrativo/pagina-lucrativa-consolidada.
    - **Pedido:** alinhar as cores da página pública à logomarca atual do Método VDI.
    - **Status:** identidade visual aplicada e validação sem deploy aprovada na branch visual-identidade-metodo-vdi-2026-12-02; main não foi alterada e a VPS não foi acessada nem publicada.
    - **Escopo:** página pública de vendas e prévias/templates; sem alterar copy, áreas autenticadas/admin ou fluxo de publicação.
    - **Concluído:** azul elétrico/cobalto, ciano, prata e base navy/preta aplicados às variações pública oficial, Premium e jornada, com contraste do CTA Premium revisado.
    - **Última etapa concluída:** typecheck, testes e build aprovados no commit 4f1ab48 (89 arquivos e 364 testes).

    ## 2026-12-03 — Diagnóstico e validação da paleta VDI

- **Base confirmada:** main em 0b6489d; alterações isoladas na branch visual-identidade-metodo-vdi-2026-12-02.
- **Falha inicial:** o workflow sem deploy no commit b30b27d passou pelo typecheck, mas três testes (361/364) falharam por expectativas acopladas à paleta anterior e à ordem exata das declarações CSS; não houve falha de compilação ou de comportamento visual. O build foi pulado após a etapa de testes.
- **Correção:** testes agora verificam a estrutura e os tokens atuais da paleta em vez de cores antigas e ordem textual rígida. O workflow também é acionado quando os testes visuais ou sua própria configuração mudam.
- **Commits da identidade visual:** 0ddee99 (registro inicial), c0d2ed4 (página oficial), a5bdd70 (prévia Premium), 2811ee2 (template jornada), b3eac90 (escopo dos tokens Premium), 93e149e (paleta clara da jornada), b29b6aa (validação sem deploy), b30b27d (contraste do CTA Premium) e 4f1ab48 (ajuste dos testes e do gatilho).
- **Validação final:** execução [47005620269](https://github.com/sistemacodigolucrativo/pagina-lucrativa-consolidada/actions/runs/47005620269) aprovada no commit 4f1ab48: instalação, typecheck, 89/89 arquivos de teste, 364/364 testes e build. Nenhuma publicação foi executada.
- **Orientação:** o usuário fará manualmente a publicação na VPS; validações automáticas permanecem ativas, e o job de deploy exige workflow_dispatch.
- **Merge:** branch integrada na main no commit d04a7a6.
- **Validação da branch:** execução [47007296348](https://github.com/sistemacodigolucrativo/pagina-lucrativa-consolidada/actions/runs/47007296348) aprovada; typecheck, testes (89/89 arquivos; 364/364 testes) e build passaram.
- **Validação da main:** execução [47007480670](https://github.com/sistemacodigolucrativo/pagina-lucrativa-consolidada/actions/runs/47007480670) aprovada; typecheck, testes e build passaram; o job de publicação foi ignorado no push. Nenhuma publicação na VPS foi executada.
- **Próximo passo:** publicação manual na VPS pelo usuário.


## 2026-12-03 — Faixa horizontal de recursos na página inicial

- **Repositório:** sistemacodigolucrativo/pagina-lucrativa-consolidada; alteração feita somente na branch main.
- **Pedido:** transformar a seção “O que a estrutura reúne” em uma faixa marquee premium, responsiva, contínua e acessível.
- **Status:** implementação concluída na main e validada; nenhuma publicação na VPS foi executada. O job de deploy permanece manual.
- **Escopo:** mudança limitada à seção inicial e aos estilos correspondentes. Os campos structure_summary, group1, group1items, group2 e group2items e seus valores foram preservados; os seis rótulos continuam derivados do conteúdo editável no painel.
- **Comportamento:** faixa contínua sem intervalo, títulos em destaque discreto e separadores verticais; pausa em hover/foco; sem cartões, quebra de linha ou barra visível. Movimento reduzido desativa a animação e mantém a navegação horizontal por toque/teclado.
- **Validação:** execução [47080072158](https://github.com/sistemacodigolucrativo/pagina-lucrativa-consolidada/actions/runs/47080072158) aprovada no commit 9e38ed8: typecheck, testes e build passaram; o job “Publicar release na VPS” foi ignorado.
- **Última etapa concluída:** validação automática aprovada; os estilos usam os tokens de tema existentes para preservar contraste.
- **Próximo passo:** publicação manual na VPS pelo usuário, quando desejar.

## 2026-12-03 — Efeito animado da marca Método VDI

- **Repositório:** sistemacodigolucrativo/pagina-lucrativa-consolidada, branch main.
- **Pedido:** padronizar as menções visíveis de “Método VDI” com a identidade metálica azul/prata da marca e brilho horizontal animado, sem alterar conteúdo ou funcionalidades.
- **Status:** auditoria remota concluída; implementação iniciada. Nenhum deploy ou acesso à VPS.
- **Escopo mapeado:** lockup oficial compartilhado, textos renderizados na página pública e páginas de pedido/pagamento, título de hero alterado pelo runtime, ativação e prova social, além do template estático do dashboard.
- **Última etapa concluída:** branch, instruções remotas, logo existente, pontos de renderização e fluxo de publicação conferidos; a main estava em d8f5141.
- **Próximo passo:** implementar o tratamento compartilhado para texto e imagem, cobrir movimento reduzido e os pontos de atualização dinâmica, sem tocar em dados comerciais ou na VPS.


## 2026-12-03 — Implementação do brilho animado Método VDI

- **Repositório:** sistemacodigolucrativo/pagina-lucrativa-consolidada, branch main.
- **Status:** implementação preparada e enviada; validação automática da main pendente. Nenhum deploy na VPS.
- **Implementado:** tratamento compartilhado de menções renderizadas; brilho da esquerda para a direita no texto e no lockup oficial; tratamento do título atualizado pelo runtime; aplicações nas páginas públicas, informativas e de pedido/pagamento, toast e dashboard-template; movimento reduzido sem animação. Os assets oficiais, textos, dados e funcionalidades foram preservados.
- **Testes acrescentados:** divisão de menções sem alterar texto/espaçamento e contratos de uso, animação e movimento reduzido.
- **Limite tipográfico:** a main contém lockups rasterizados, mas nenhum arquivo de fonte oficial. O CSS mantém a paleta e o acabamento de referência; os contornos tipográficos do logo continuam exatos apenas nos lockups de imagem.
- **Última etapa concluída:** implementação, testes e documentação enviados à main; resultado do workflow ainda não observado.
- **Próximo passo:** conferir typecheck, testes e build no workflow; corrigir qualquer falha, gerar e inspecionar a prévia animada e registrar o resultado final.
