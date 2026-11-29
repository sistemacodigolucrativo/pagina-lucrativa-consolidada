# Auditoria corretiva — Toast flutuante / SSOT

Data: 29/11/2026. Base confirmada: `7599e2072d4688cfaee7c6c6abc07817676ce632`. Branch: `fix/toast-ssot-audit`. Último commit de código antes deste relatório: `d7de26e31f7cc000bf9fca6d592b343daa470ae8`.

**Status: implementação registrada, homologação completa pendente; não autoriza deploy ou merge.**

## 1. Referência e causas confirmadas

Na base, AdminToast persistia o JSON em managedContent, categoria public-toast-config. A API recuperava as configurações, mas o frontend impunha forceSimulationNotice, cabeçalho e rodapé fixos; preview usava campos administrativos. Frontend e API retornavam seeds quando faltavam configurações ou modelos publicados, inclusive em falhas. O tempo inicial era limitado a 4 s. O script de sync substituía textos e avisos, excluía registros por título e recriava seeds excluindo arquivados da verificação. A configuração era buscada somente na montagem. A âncora dependia de menu fixo ou CTA, que pode não existir no desktop. CSS limitava altura a 54 px. A leitura de conteúdo retornava todas as publicações.

Não foi possível executar baseline completa: ambiente local sem acesso DNS ao GitHub, sem pnpm e sem dependências do projeto. O status combinado e a consulta de workflows PR da base não retornaram verificações. Isso não prova que nunca houve CI. A referência é análise estática, não execução de baseline.

## 2. Correções e escopo

| Arquivo | Justificativa |
| --- | --- |
| client/src/components/PublicSocialProofToast.tsx | Remove sobrescrita, consulta somente configuração válida; atualiza a cada 15 s e no foco, timeout de 5 s, cancela timers/requests; não reinicia agenda se resposta idêntica; respeita primeira exibição, intervalos e duração; preview usa a mesma renderização com normalização; posicionamento alternativo junto ao header, sem frames aninhados. |
| client/src/components/PublicSocialProofToast.css | Mantém aviso independente e elimina limite rígido de altura que poderia cortar textos. |
| client/src/pages/AdminToast.tsx | Não cria seeds automaticamente ao abrir painel; preparação explícita de modelos como rascunho; impede salvamento antes da consulta ou diante de registros globais concorrentes; alerta para configuração inválida/rascunho; acessibilidade dos toggles; preserva edição, duplicação, restauração e controle de status. |
| server/_core/publicToastConfig.ts | API no-store; somente modelos publicados e não vazios; 503 e lista vazia quando configuração inexistente, inválida, não publicada ou concorrente, ou banco indisponível. |
| server/db.ts | Adiciona exclusivamente getPublicToastContent, consulta filtrada por categoria/tipos; restante do arquivo confirmado idêntico à base. |
| shared/publicToastSystem.ts | Defaults apenas de inicialização, desativados; valida configuração e resposta, limites dos tempos e cores; não usa padrões para autorizar exibição. |
| shared/publicSocialProof.ts | Identificação de atividade fictícia obrigatória, independente dos campos comerciais; não representa evento real. |
| scripts/sync-public-toast-content.mjs | Migra apenas categoria legada; não exclui registros, não reescreve body/status; inicializa somente instalação sem registros Toast, com global desativado; função testável. |
| server/adminToast.responsive.test.ts, server/publicHeader.responsive.test.ts | Atualiza expectativas antigas que exigiam cap de 4 s e protege contrato de renderização e fallback. |
| server/publicToastConfig.test.ts, server/publicToastSync.test.ts | Novas suítes Vitest de configuração, filtros, falha segura, atualização e idempotência com banco simulado. |

O campo persistido showSimulationNotice mantém compatibilidade de nome: passa a controlar apenas os textos comerciais. O aviso obrigatório de simulação é sempre renderizado. Nenhum dado de produção foi consultado ou modificado. O valor padrão novo não altera configurações existentes.

## 3. Evidência efetivamente executada

Cópias locais de três arquivos foram verificadas por git hash-object contra blobs do GitHub:
- shared/publicToastSystem.ts: fd02f3c7e753a0a947f9942824474d2d34e8e1cf.
- server/_core/publicToastConfig.ts: 92bf3a50d8112be604823623928574df206fcf51.
- scripts/sync-public-toast-content.mjs: 187421fcd3678dca74cd7ee4559989f9eafaefaf.

TypeScript isolado: tsc --strict --target es2022 --module esnext --noEmit publicToastSystem.ts → exit 0.
Sintaxe do script: node --check sync-public-toast-content.mjs → exit 0.
Transpilação isolada do endpoint TypeScript: zero diagnósticos.
Node.js 22.16.0, node:test, banco/Express simulados: **9 testes, 9 passaram, 0 falharam**.
1. Configuração persistida, paleta, tempos, filtro de publicados e rota /vdi.
2. Lista vazia não recria seeds.
3. Desativação global e nova leitura.
4. Configuração ausente, incompleta, inválida, rascunho, arquivada e duplicada retornam 503.
5. Falha do banco retorna 503 (log esperado).
6. Validador rejeita tempos, tipos, cores e respostas inválidas.
7. Sync preserva textos, status e registros externos, migra apenas categoria, reexecução idempotente.
8. Bootstrap vazio e desativado, paridade de seeds, reexecução idempotente.
9. Sync não recria registros arquivados.

Estes são testes isolados do código identificado pelos hashes, não execução da suíte Vitest nem de MySQL real. O fluxo de UI, o agendamento real no navegador, a persistência após restart e o deploy não foram homologados. Nenhuma afirmação de ausência total de regressões.

## 4. Validação obrigatória antes da consolidação

Executar em clone ou worktree de homologação separado, nunca diretamente no release corrente. Sem credenciais ou conexão de produção.

```bash
git fetch origin main fix/toast-ssot-audit
git worktree add ../toast-baseline origin/main
git worktree add ../toast-homologacao origin/fix/toast-ssot-audit
# Em cada worktree, registrar o SHA e resultados:
git rev-parse HEAD
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
# Na branch de correção:
git diff --check origin/main...HEAD
pnpm exec vitest run server/publicToastConfig.test.ts server/publicToastSync.test.ts server/adminToast.responsive.test.ts server/publicHeader.responsive.test.ts shared/publicSocialProof.test.ts
```

Validar com banco de homologação copiado/anonimizado:
- Ativar/desativar, alterar textos, cores, tempos (inclusive primeira exibição > 4 s), visualizar/desativar/arquivar/restaurar modelos; comparar prévia e público com aviso independente.
- Desabilitar cabeçalho/rodapé; aviso de simulação precisa permanecer.
- Sem modelos publicados: nenhuma notificação. API 503, offline e JSON inválido: nenhuma notificação após detecção.
- Testar página aberta após salvamento (consulta a cada 15 s, timeout 5 s; foco antecipa leitura); verificar mudanças, ausência de timers duplicados e estabilidade com configuração inalterada.
- Testar mobile e desktop, menu fixo, viewport estreita, textos longos, acessibilidade e outros fluxos afetados.
- Conferir backup e registros do Toast antes/depois de reiniciar e executar sync duas vezes no banco de homologação. Dry-run: node scripts/sync-public-toast-content.mjs. Aplicação somente em homologação autorizada: node scripts/sync-public-toast-content.mjs --apply.
- Verificar se há mais de uma configuração global não arquivada, valores legados incompletos ou categorias legadas. Conflitos ficam pausados para revisão; não há limpeza automática de registros. A atualização pública não é instantânea entre sessões: até o próximo ciclo de consulta, sujeito à latência e ao agendamento do navegador.
- Registrar matriz de resultados e comparar com baseline; somente após aprovação solicitar autorização para merge/deploy.

## 5. Integridade e reversão

A comparação remota mostrou alterações restritas a Toast e testes pertinentes, sem schema, dependências ou workflows. Main permaneceu em 7599e2072d46 durante auditoria. O workflow existente aciona deploy em push na main ou dispatch; não foi disparado por esta execução. Não usar merge como método de teste.

Antes de produção, obter backup verificável e autorização. Se necessário reverter a branch isolada, basta não mesclar; produção não foi modificada. Após eventual publicação autorizada, usar o release anterior conhecido e processo atômico de rollback da VPS, sem executar o script antigo de sync (ele é destrutivo e reescreve personalizações). Avaliar restauração pontual com backup, sem reverter o banco inteiro automaticamente.

**Gate de conclusão: pnpm check/test/build, Git diff --check local, testes reais de navegador e banco/restart/deploy em homologação pendentes. Não promover para produção antes da validação e da autorização.**
