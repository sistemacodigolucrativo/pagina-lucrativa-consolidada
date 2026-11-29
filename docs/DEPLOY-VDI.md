# Deploy exclusivo da instalação VDI

Este script atende somente /srv/pagina-lucrativa-vdi, pagina-lucrativa-vdi.service, usuário ubuntu, porta 3101, prefixo /vdi e MariaDB pagina_lucrativa_vdi. Não instala dependências de sistema, não modifica Nginx, certificados, .env, rotas, LinkFree ou configurações MariaDB. Não utiliza a estrutura legada de releases/current.

## Primeira homologação

Copie scripts/deploy-vdi.sh para /root/atualizar-pagina-lucrativa.sh por meio de acesso autenticado ao GitHub. Execute como root:

    bash /root/atualizar-pagina-lucrativa.sh --status
    bash /root/atualizar-pagina-lucrativa.sh --check && bash /root/atualizar-pagina-lucrativa.sh --deploy

O --check registra os SHAs instalado e remoto em arquivo privado de root, válido por 30 minutos. O --deploy consome esse registro uma única vez, repete todas as verificações e exige que ambos os SHAs continuem iguais. Se a main mudou, houve conflito, o registro expirou ou existem migrações pendentes, o deploy é bloqueado. Uma nova checagem de código ou tentativa de migração invalida o registro anterior. O SHA explícito continua opcional, mas deve coincidir com o registro. Após falha, execute --check novamente. O --check-db não autoriza deploy de código.

A autenticação Git usa os mecanismos já disponíveis na VPS; nunca coloque tokens no script ou na URL. A simulação usa clone temporário isolado, verifica o SHA de produção, a ancestralidade da main e conflitos. Não modifica arquivos da aplicação. Não execute simultaneamente atualizações manuais, workers ou outro deploy. O lock protege apenas instâncias deste script.

O deploy prepara o build em /tmp, testa sem credenciais de produção e sem prefixo de implantação (VITE_DEV_PREFIX vazio), compila exclusivamente com VITE_DEV_PREFIX=/vdi conforme o histórico da VPS, informa o progresso de cada etapa, reproduz o bind loopback, faz dump lógico e backup de arquivos, atualiza arquivos modificados/novos no caminho existente, sincroniza somente diretórios gerados dist e node_modules (este último apenas se dependências mudarem), reinicia exclusivamente o serviço VDI, valida os endpoints e registra o SHA. Exclusões, alterações em arquivos protegidos, divergências locais e tipos especiais são bloqueados. Não move a instalação nem cria novos caminhos públicos.

## Banco de dados: operação independente

    bash /root/atualizar-pagina-lucrativa.sh --check-db
    bash /root/atualizar-pagina-lucrativa.sh --deploy-db SHA_DA_MAIN drizzle/migrations/0028_exemplo.sql SHA256_DO_SQL

O exemplo de arquivo é ilustrativo. Somente SQL novo relativamente ao SHA instalado, em drizzle/ ou drizzle/migrations/, explicitamente aprovado pelo caminho e SHA-256, pode ser aplicado. A ordem e compatibilidade retroativa precisam ser revisadas antes de autorizar. Não execute SQL histórico em massa nem drizzle-kit migrate/db:push. Não execute seeds ou sincronizações automáticas. Novas mudanças de schema sem SQL identificado bloqueiam a publicação. O registro de migrações fica sob /root/pagina-vdi-deploy-state, separado do SHA de código. O modo --deploy não aplica SQL. O modo --deploy-db não publica código.

O script verifica que o banco da aplicação e o banco do dump são o mesmo servidor local. A migração utiliza a conexão da aplicação, não altera contas, grants ou configuração de servidor. SQL deve ser revisado integralmente; a checagem textual é apenas defesa adicional, não sandbox SQL. O serviço VDI é parado durante a migração; falha potencialmente parcial exige intervenção, pois MariaDB pode fazer commits implícitos em DDL. Não restaure banco automaticamente. Verifique efeitos concretos de cada migração e teste restauração do dump em banco isolado antes de autorizar mudanças de produção.

## Recuperação e limites

--backup gera dump lógico em /root/pagina-vdi-deploy-backups. O script guarda cópias de arquivos alterados, SHA e diretórios gerados antes da publicação; rollback de código em falhas tratáveis não restaura dados. Não há garantia de recuperação automática após SIGKILL, perda de energia ou disco cheio. Mantenha cópia externa dos backups. Confirme espaço livre para clone, build e backup antes de executar. A checagem pública testa o endereço existente /vdi/ e o healthcheck local, não substitui homologação funcional no navegador. A primeira execução de --check deve ocorrer antes de qualquer publicação; a VPS real ainda não foi acessada por esta implementação.

A implementação é exclusiva da instalação VDI, não substitui os scripts legados nem ativa GitHub Actions. Não altere os mecanismos existentes sem auditoria específica.
