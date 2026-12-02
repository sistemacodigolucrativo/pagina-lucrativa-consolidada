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

## 2026-12-02 — Publicação bloqueada pela conexão SSH

- **Resultado da integração:** typecheck, testes e build passaram para o commit 0b6489d.
- **Publicação:** o workflow não conseguiu conectar por SSH à VPS durante a etapa de preparação; o envio do artefato e o deploy atômico foram ignorados. A limpeza temporária também não conectou.
- **Efeito:** nenhum comando remoto de limpeza ou implantação foi executado; a VPS não recebeu esta release e continua com a versão anterior.
- **Próximo passo:** corrigir a conectividade/configuração de SSH da VPS e então repetir o workflow de publicação.
