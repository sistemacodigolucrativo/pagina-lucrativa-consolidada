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
- **Pedido/orientação:** o usuário pediu merge após a implementação da paleta e informou que fará a publicação na VPS manualmente.
- **Bloqueio seguro:** a main segue intacta; o workflow atual inicia em push para main e pode publicar depois da validação. O merge foi adiado até decidir como evitar publicação automática.
- **Próximo passo:** confirmar se devo tornar o deploy manual antes do merge ou manter a branch sem mesclar.
