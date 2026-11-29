#!/usr/bin/env bash
# Deploy EXCLUSIVO da instalação VDI existente; não é instalador.
set -Eeuo pipefail
exec python3 - "$@" <<'PY'
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess as sp
import sys
import tempfile
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

PROD = Path("/srv/pagina-lucrativa-vdi")
SERVICE = "pagina-lucrativa-vdi.service"
REMOTE = "https://github.com/sistemacodigolucrativo/pagina-lucrativa-consolidada.git"
BACKUPS = Path("/root/pagina-vdi-deploy-backups")
STATE = Path("/root/pagina-vdi-deploy-state")
CHECK_PLAN = STATE / "checked-code.json"
CHECK_TTL = 1800
STAMP = PROD / ".deployed-sha"
DB = "pagina_lucrativa_vdi"
LOCAL = "http://127.0.0.1:3101/healthz"
PUBLIC = "https://ocodigolucrativo.site/vdi/"
USER = "ubuntu"
SHA = re.compile(r"^[0-9a-f]{40}$")
HASH = re.compile(r"^[0-9a-f]{64}$")
BUILD_ROOTS = {"client", "server", "shared", "drizzle", "patches"}
BUILD_FILES = {"package.json", "pnpm-lock.yaml", "vite.config.ts", "tsconfig.json",
               "tsconfig.node.json", "vitest.config.ts", "drizzle.config.ts", ".npmrc"}
PROTECTED = {".git", ".env", ".local-storage", "node_modules", "dist",
             ".deployed-sha", "backups", "storage", "uploads", "logs", "cache"}
os.umask(0o077)

def fail(message):
    raise RuntimeError(message)

def run(*args, cwd=None, capture=False, input=None, env=None):
    return sp.run([str(a) for a in args], cwd=cwd, input=input, env=env,
                  stdout=sp.PIPE if capture else None, check=True).stdout

def out(*args, cwd=None):
    return run(*args, cwd=cwd, capture=True).decode().strip()

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def safe_path(root, relative):
    p = Path(relative)
    if p.is_absolute() or not p.parts or ".." in p.parts or "." in p.parts:
        fail("Caminho inseguro: " + relative)
    current = root
    for part in p.parts:
        current = current / part
        if current.is_symlink():
            fail("Link simbólico não autorizado: " + str(current))
        if current != root / p and current.exists() and not current.is_dir():
            fail("Diretório intermediário inválido: " + str(current))
    return root / p

def regular(path):
    return path.is_file() and not path.is_symlink()

def blob_id(path):
    if not regular(path):
        return None
    with path.open("rb") as f:
        h = hashlib.sha1()
        h.update(("blob %d\0" % path.stat().st_size).encode())
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
        return h.hexdigest()

def protected(path):
    top = Path(path).parts[0]
    return top in PROTECTED or top.startswith((".env.", ".dist-", ".deploy-"))

def build_input(path):
    return Path(path).parts[0] in BUILD_ROOTS or path in BUILD_FILES

def sql_path(path):
    p = Path(path)
    return p.suffix == ".sql" and (p.parent == Path("drizzle") or
                                   p.parent == Path("drizzle/migrations"))

def db_input(path):
    return path.startswith("drizzle/") or path == "drizzle.config.ts"

def verify_layout():
    if os.geteuid() != 0:
        fail("Execute como root.")
    for cmd in ("git", "tar", "rsync", "systemctl", "ss", "curl", "runuser",
                "corepack", "node", "mariadb", "mariadb-dump", "cp", "chown"):
        if not shutil.which(cmd):
            fail("Dependência existente não encontrada: " + cmd)
    if PROD.resolve() != PROD or not PROD.is_dir():
        fail("Instalação VDI não encontrada no caminho fixo.")
    for name in (".env", ".deployed-sha", "package.json", "pnpm-lock.yaml", "dist/index.js"):
        if not regular(safe_path(PROD, name)):
            fail("Arquivo obrigatório ausente: " + name)
    for name in ("dist", "node_modules", ".local-storage"):
        if not safe_path(PROD, name).is_dir():
            fail("Diretório obrigatório ausente: " + name)
    sha = STAMP.read_text().strip()
    if not SHA.fullmatch(sha):
        fail("SHA instalado inválido; não será inferido.")
    return sha

def runtime():
    props = {}
    for key in ("User", "Group", "WorkingDirectory", "MainPID", "ActiveState", "ExecStart"):
        props[key] = out("systemctl", "show", SERVICE, "-p", key, "--value")
    if (props["User"], props["Group"], props["WorkingDirectory"], props["ActiveState"]) != (USER, USER, str(PROD), "active"):
        fail("Configuração ou estado do serviço VDI diverge do histórico.")
    if str(PROD / "dist/index.js") not in props["ExecStart"]:
        fail("ExecStart VDI inesperado.")
    pid = int(props["MainPID"])
    if pid <= 0 or Path("/proc/%d/cwd" % pid).resolve() != PROD:
        fail("Processo VDI não corresponde à instalação.")
    cmdline = Path("/proc/%d/cmdline" % pid).read_bytes().split(b"\0")
    if os.fsencode(PROD / "dist/index.js") not in cmdline:
        fail("Processo Node não corresponde ao entrypoint VDI.")
    env = dict(x.split(b"=", 1) for x in Path("/proc/%d/environ" % pid).read_bytes().split(b"\0") if b"=" in x)
    if env.get(b"PORT") != b"3101" or env.get(b"VITE_DEV_PREFIX") != b"/vdi":
        fail("Porta ou prefixo ativo divergente; nenhuma configuração será alterada.")
    url = env.get(b"DATABASE_URL", b"").decode()
    parsed = urlsplit(url)
    if (parsed.scheme != "mysql" or parsed.hostname not in ("localhost", "127.0.0.1")
            or parsed.port not in (None, 3306) or parsed.path != "/" + DB
            or not parsed.username or parsed.username == "root"):
        fail("DATABASE_URL ativa não corresponde ao banco local VDI.")
    listeners = out("ss", "-H", "-ltnp", "sport = :3101").splitlines()
    if not listeners or any("127.0.0.1:3101" not in line or ("pid=%d," % pid) not in line for line in listeners):
        fail("Porta 3101 não está restrita ao processo VDI em loopback.")
    return url

NODE_DB = """
const fs = require('node:fs');
const mysql = require('mysql2/promise');
(async () => {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const c = await mysql.createConnection({uri: input.url, multipleStatements: true});
  try {
    const [r] = await c.query('SELECT DATABASE() db, @@hostname host, @@port port, @@server_id sid, @@socket sock');
    if (r[0].db !== input.db) throw new Error('Banco incorreto');
    if (input.sql !== undefined) await c.query(input.sql);
    process.stdout.write([r[0].db,r[0].host,r[0].port,r[0].sid,r[0].sock].join('\\t'));
  } finally { await c.end(); }
})().catch(e => { console.error('Operação MariaDB falhou: ' + (e.code || 'erro')); process.exit(1); });
"""
def db_query(url, sql=None):
    payload = {"url": url, "db": DB}
    if sql is not None:
        payload["sql"] = sql
    return run("runuser", "-u", USER, "--", "node", "-e", NODE_DB, cwd=PROD,
               input=json.dumps(payload).encode(), capture=True).decode().strip()

def verify_database(url):
    actual = db_query(url)
    socket = out("mariadb", "--protocol=socket", "--batch", "--skip-column-names",
                 DB, "-e", "SELECT DATABASE(), @@hostname, @@port, @@server_id, @@socket")
    if actual != socket:
        fail("Banco conectado pelo processo e banco de backup são diferentes.")

def health(retries=1):
    for i in range(retries):
        try:
            run("curl", "-fsS", "--max-time", "10", "-o", "/dev/null", LOCAL)
            run("curl", "-fsS", "--max-time", "15", "-o", "/dev/null", PUBLIC)
            runtime()
            return
        except (RuntimeError, sp.CalledProcessError):
            if i + 1 == retries:
                raise
            time.sleep(2)

def secure_dir(path):
    if path.is_symlink():
        fail("Diretório privado é link simbólico: " + str(path))
    path.mkdir(mode=0o700, exist_ok=True)
    info = path.stat()
    if not path.is_dir() or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o700:
        fail("Diretório privado deve pertencer a root e ter modo 0700: " + str(path))

def git_tree(repo, sha):
    entries = {}
    for item in run("git", "ls-tree", "-r", "-z", sha, cwd=repo, capture=True).split(b"\0"):
        if not item:
            continue
        meta, raw = item.split(b"\t", 1)
        mode, typ, oid = meta.decode().split()
        entries[os.fsdecode(raw)] = (mode, typ, oid)
    return entries

def load_git(work, installed):
    repo = work / "repo"
    # Não usa nem modifica o checkout temporário histórico.
    run("git", "clone", "--no-checkout", "--no-tags", "--single-branch",
        "--branch", "main", "--", REMOTE, repo)
    target = out("git", "rev-parse", "refs/remotes/origin/main", cwd=repo)
    if not SHA.fullmatch(target):
        fail("SHA remoto inválido.")
    run("git", "merge-base", "--is-ancestor", installed, target, cwd=repo)
    return repo, target

def receipt_path(relative):
    return STATE / (hashlib.sha256(os.fsencode(relative)).hexdigest() + ".json")

def receipt(relative):
    p = receipt_path(relative)
    if p.is_symlink():
        fail("Registro de migração inválido.")
    return json.loads(p.read_text()) if p.exists() else None

def migration_hash(repo, target, path):
    return hashlib.sha256(run("git", "show", target + ":" + path, cwd=repo, capture=True)).hexdigest()

def plan(repo, installed, target):
    base, new = git_tree(repo, installed), git_tree(repo, target)
    changes = []
    errors = []
    migrations = []
    for path in sorted(set(base) | set(new)):
        old, nxt = base.get(path), new.get(path)
        if old == nxt:
            if old and build_input(path):
                if old[0] not in ("100644", "100755") or blob_id(safe_path(PROD, path)) != old[2]:
                    errors.append("Fonte local divergente do SHA instalado: " + path)
            continue
        kind = "A" if old is None else "D" if nxt is None else "M"
        changes.append((kind, path))
        print(kind, path)
        if protected(path):
            errors.append("Arquivo protegido: " + path)
            continue
        if kind == "D":
            errors.append("Exclusão exige revisão manual; não será removido: " + path)
            continue
        if nxt[0] not in ("100644", "100755") or (old and old[0] not in ("100644", "100755")):
            errors.append("Tipo de arquivo não suportado: " + path)
            continue
        p = safe_path(PROD, path)
        if old is None:
            if p.exists():
                errors.append("Novo arquivo já existe localmente: " + path)
        elif blob_id(p) != old[2]:
            errors.append("Conflito com arquivo local: " + path)
        if sql_path(path):
            if kind != "A":
                errors.append("SQL histórico alterado; reconciliação manual: " + path)
            else:
                sha256 = migration_hash(repo, target, path)
                rec = receipt(path)
                if rec and (rec.get("sha256") != sha256 or rec.get("status") != "applied"):
                    errors.append("Migração com registro divergente/incompleto: " + path)
                applied = bool(rec and rec.get("status") == "applied" and rec.get("sha256") == sha256)
                migrations.append((path, sha256, applied))
    # O build de uma árvore limpa não pode ignorar código local não versionado.
    for directory in ("client", "server", "shared", "drizzle", "patches"):
        root = PROD / directory
        if not root.exists():
            continue
        for parent, dirs, files in os.walk(root, followlinks=False):
            for name in dirs + files:
                p = Path(parent) / name
                if p.is_symlink():
                    errors.append("Link local em árvore de build: " + str(p.relative_to(PROD)))
                if (p.is_file() or p.is_symlink()) and str(p.relative_to(PROD)) not in base:
                    errors.append("Fonte local não versionada: " + str(p.relative_to(PROD)))
    schema_changed = any(db_input(path) for _, path in changes)
    if schema_changed and not migrations:
        errors.append("Mudança Drizzle sem nova migração SQL reconhecida.")
    for path, sha256, applied in migrations:
        print("DB", "APLICADA" if applied else "PENDENTE", sha256, path)
    for error in errors:
        print("BLOQUEIO:", error, file=sys.stderr)
    return changes, migrations, errors

def stage_build(repo, target, work, dependencies_changed):
    stage = work / "source"
    stage.mkdir()
    entries = git_tree(repo, target)
    if any(entry[0] not in ("100644", "100755") for entry in entries.values()):
        fail("Árvore remota contém symlink/submódulo; revisão exigida.")
    print("[BUILD] Extraindo código do SHA aprovado...", flush=True)
    archive = work / "source.tar"
    run("git", "archive", "--format=tar", "-o", archive, target, cwd=repo)
    run("tar", "-xf", archive, "-C", stage)
    archive.unlink()
    for path, entry in entries.items():
        if build_input(path) and blob_id(safe_path(stage, path)) != entry[2]:
            fail("Fonte de build não corresponde ao Git: " + path)
    if not dependencies_changed:
        print("[BUILD] Copiando dependências existentes para o ambiente isolado...", flush=True)
        run("cp", "-a", "--reflink=auto", PROD / "node_modules", stage / "node_modules")
    print("[BUILD] Preparando permissões do ambiente isolado...", flush=True)
    run("chown", "-R", USER + ":" + USER, stage)
    def pnpm(*args, prefix=""):
        # Conforme o histórico da VPS: testes na raiz, prefixo somente no build.
        print("[BUILD] pnpm " + " ".join(args) + " | prefixo: " + (prefix or "/"), flush=True)
        run("runuser", "-u", USER, "--", "env", "-i", "HOME=/home/ubuntu",
            "PATH=/usr/local/bin:/usr/bin:/bin", "CI=true", "VITE_DEV_PREFIX=" + prefix,
            "corepack", "pnpm", *args, cwd=stage)
    if dependencies_changed:
        pnpm("install", "--frozen-lockfile")
    pnpm("check")
    pnpm("test")
    pnpm("build", prefix="/vdi")
    print("[BUILD] Validando bind loopback e prefixo compilado...", flush=True)
    # Reproduz exclusivamente a adaptação de bind da instalação existente.
    entry = stage / "dist/index.js"
    if not regular(entry):
        fail("Build não produziu dist/index.js.")
    code = entry.read_text()
    old = '  server.listen(port, () => {\n    console.log('
    new = '  server.listen(port, "127.0.0.1", () => {\n    console.log('
    if code.count(old) != 1:
        fail("Formato do listen mudou; revisão obrigatória do bind loopback.")
    entry.write_text(code.replace(old, new, 1))
    run("runuser", "-u", USER, "--", "node", "--check", entry)
    html = stage / "dist/public/index.html"
    if not regular(html) or "/vdi/assets/" not in html.read_text():
        fail("Build não confirma prefixo /vdi.")
    return stage

def new_backup(installed, target, kind):
    secure_dir(BACKUPS)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    b = Path(tempfile.mkdtemp(prefix=stamp + "-" + kind + "-", dir=BACKUPS))
    (b / "meta.json").write_text(json.dumps({"base": installed, "target": target, "kind": kind}, indent=2))
    return b

def backup_db(b, url):
    verify_database(url)
    dump = b / "banco.sql"
    with dump.open("xb") as f:
        sp.run(["mariadb-dump", "--protocol=socket", "--single-transaction", "--quick",
                "--routines", "--triggers", "--events", DB], stdout=f, check=True)
    if dump.stat().st_size < 100:
        fail("Backup MariaDB vazio.")
    with dump.open("rb") as f:
        f.seek(max(0, dump.stat().st_size - 4096))
        if b"Dump completed" not in f.read():
            fail("Final do dump MariaDB não confirmado.")
    checksum = digest(dump)
    (b / "banco.sha256").write_text(checksum + "  banco.sql\n")
    if digest(dump) != checksum:
        fail("Checksum do dump divergente.")
    print("Backup lógico MariaDB:", b, flush=True)

def atomic_json(path, data):
    temp = path.with_suffix(".tmp")
    if temp.is_symlink():
        fail("Arquivo de estado temporário inseguro.")
    with temp.open("w") as f:
        json.dump(data, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(temp, path)

def invalidate_check():
    if STATE.exists() or STATE.is_symlink():
        secure_dir(STATE)
        CHECK_PLAN.unlink(missing_ok=True)

def record_check(installed, target):
    secure_dir(STATE)
    atomic_json(CHECK_PLAN, {"base": installed, "target": target, "checked_at": int(time.time())})

def consume_check():
    if not STATE.exists() or STATE.is_symlink():
        fail("Sem verificação válida. Execute --check primeiro.")
    secure_dir(STATE)
    if not regular(CHECK_PLAN):
        fail("Sem verificação válida. Execute --check primeiro.")
    info = CHECK_PLAN.stat()
    if info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600:
        fail("Registro de verificação não é privado.")
    try:
        checked = json.loads(CHECK_PLAN.read_text())
    finally:
        CHECK_PLAN.unlink()
    if (not isinstance(checked, dict)
            or not isinstance(checked.get("base"), str)
            or not SHA.fullmatch(checked["base"])
            or not isinstance(checked.get("target"), str)
            or not SHA.fullmatch(checked["target"])
            or type(checked.get("checked_at")) is not int
            or not 0 <= time.time() - checked["checked_at"] <= CHECK_TTL):
        fail("Verificação inválida ou expirada. Execute --check novamente.")
    return checked

def copy_file(src, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    run("cp", "-a", "--", src, dest)

def sync_generated(src, dest):
    if src.is_symlink() or dest.is_symlink() or not src.is_dir() or not dest.is_dir():
        fail("Diretório gerado inválido.")
    run("rsync", "-a", "--delete", "--", str(src) + "/", str(dest) + "/")

def stop_service():
    run("systemctl", "stop", SERVICE)
    if out("systemctl", "show", SERVICE, "-p", "MainPID", "--value") != "0":
        fail("Serviço não foi totalmente parado.")

def start_service():
    run("systemctl", "start", SERVICE)
    health(15)

def deploy_code(repo, target, installed, work, changes, migrations, url):
    if any(not applied for _, _, applied in migrations):
        fail("Migrações pendentes: use --deploy-db antes do código.")
    if not changes:
        print("Nenhuma atualização.")
        return
    deps = any(p in ("package.json", "pnpm-lock.yaml", ".npmrc") or p.startswith("patches/") for _, p in changes)
    stage = stage_build(repo, target, work, deps)
    tree = git_tree(repo, target)
    for _, path in changes:
        if blob_id(safe_path(stage, path)) != tree[path][2]:
            fail("Build modificou arquivo versionado ou arquivo ausente: " + path)
    if STAMP.read_text().strip() != installed or plan(repo, installed, target)[2]:
        fail("Produção mudou durante preparação.")
    print("[DEPLOY] Testes e build aprovados. Preparando backups...", flush=True)
    b = new_backup(installed, target, "codigo")
    backup_db(b, url)
    copy_file(STAMP, b / ".deployed-sha")
    for kind, path in changes:
        if kind == "M":
            copy_file(safe_path(PROD, path), b / "files" / path)
            if digest(b / "files" / path) != digest(safe_path(PROD, path)):
                fail("Backup de código divergente.")
    (b / "changes.json").write_text(json.dumps(changes, indent=2))
    run("cp", "-a", "--reflink=auto", PROD / "dist", b / "dist")
    if deps:
        run("cp", "-a", "--reflink=auto", PROD / "node_modules", b / "node_modules")
    # Confere novamente antes da primeira mutação da aplicação.
    if STAMP.read_text().strip() != installed or plan(repo, installed, target)[2]:
        fail("Conflito após backup.")
    stopped = False
    changed = False
    created_dirs = []
    try:
        print("[DEPLOY] Parando exclusivamente o serviço VDI para publicar...", flush=True)
        stopped = True
        stop_service()
        changed = True
        for kind, path in changes:
            dest = safe_path(PROD, path)
            parent = dest.parent
            missing = []
            while not parent.exists():
                missing.append(parent)
                parent = parent.parent
            for folder in reversed(missing):
                folder.mkdir(mode=0o755)
                run("chown", USER + ":" + USER, folder)
                created_dirs.append(folder)
            src = safe_path(stage, path)
            copy_file(src, dest)
            run("chown", USER + ":" + USER, dest)
            if blob_id(dest) != tree[path][2]:
                fail("Falha de verificação pós-cópia: " + path)
        if deps:
            sync_generated(stage / "node_modules", PROD / "node_modules")
        print("[DEPLOY] Sincronizando dist...", flush=True)
        sync_generated(stage / "dist", PROD / "dist")
        print("[DEPLOY] Iniciando serviço VDI e verificando saúde...", flush=True)
        start_service()
        with STAMP.open("w") as f:
            f.write(target + "\n")
            f.flush()
            os.fsync(f.fileno())
        print("DEPLOY VALIDADO:", target, "backup:", b)
    except BaseException:
        print("Falha de publicação; iniciando retorno de código.", file=sys.stderr)
        if changed:
            stop_service()
            for kind, path in reversed(changes):
                dest = safe_path(PROD, path)
                if kind == "A":
                    if dest.exists():
                        dest.unlink()
                else:
                    copy_file(b / "files" / path, dest)
            for folder in reversed(created_dirs):
                if folder.exists() and not any(folder.iterdir()):
                    folder.rmdir()
            sync_generated(b / "dist", PROD / "dist")
            if deps:
                sync_generated(b / "node_modules", PROD / "node_modules")
            copy_file(b / ".deployed-sha", STAMP)
        if stopped:
            start_service()
        print("Código anterior restaurado; backup preservado:", b, file=sys.stderr)
        raise

def deploy_db(repo, target, installed, migrations, relative, expected, url):
    candidates = {p: (h, applied) for p, h, applied in migrations}
    if relative not in candidates or candidates[relative][0] != expected:
        fail("SQL não é nova migração do SHA aprovado, ou checksum diverge.")
    if candidates[relative][1]:
        print("Migração já aplicada; nada alterado.")
        return
    secure_dir(STATE)
    if receipt(relative) is not None:
        fail("Registro de migração existente exige revisão.")
    sql = run("git", "show", target + ":" + relative, cwd=repo, capture=True).decode()
    if not sql.strip():
        fail("SQL vazio.")
    # SQL é revisão explícita, não execução automática do histórico.
    if re.search(r"(?im)^\s*(USE\b|SOURCE\b|DELIMITER\b|CREATE\s+DATABASE\b|DROP\s+DATABASE\b|GRANT\b|REVOKE\b)", sql):
        fail("SQL contém operação de infraestrutura não permitida.")
    b = new_backup(installed, target, "db")
    # Interrompe apenas o serviço VDI para evitar gravações concorrentes da aplicação.
    stop_service()
    try:
        backup_db(b, url)
    except BaseException:
        start_service()
        raise
    rec = {"path": relative, "sha256": expected, "target": target, "backup": str(b), "status": "started"}
    try:
        atomic_json(receipt_path(relative), rec)
        db_query(url, sql)
        verify_database(url)
        rec["status"] = "applied"
        atomic_json(receipt_path(relative), rec)
    except BaseException:
        print("Migração pode ter sido parcialmente aplicada. VDI permanece parado para revisão; não restaure o dump automaticamente.", file=sys.stderr)
        print("Backup:", b, file=sys.stderr)
        raise
    start_service()
    print("MIGRAÇÃO REGISTRADA:", relative, "SHA de código inalterado:", installed)

def interrupted(signum, frame):
    raise InterruptedError("Sinal recebido: " + str(signum))

def main():
    parser = argparse.ArgumentParser(description="Deploy exclusivo VDI; somente main, sem reconfiguração de infraestrutura.")
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--status", action="store_true")
    modes.add_argument("--check", action="store_true")
    modes.add_argument("--check-db", action="store_true")
    modes.add_argument("--deploy", nargs="?", const="checked", metavar="SHA",
                       help="Publica o SHA validado por --check (SHA explícito opcional).")
    modes.add_argument("--deploy-db", nargs=3, metavar=("SHA", "SQL", "SHA256"))
    modes.add_argument("--backup", action="store_true")
    args = parser.parse_args()
    if os.geteuid() != 0:
        fail("Execute como root.")
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    with open("/run/lock/pagina-lucrativa-vdi-deploy.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        # Invalida simulações anteriores antes de qualquer nova checagem ou migração.
        if args.check or args.deploy_db:
            invalidate_check()
        checked = consume_check() if args.deploy is not None else None
        installed = verify_layout()
        if checked is not None and checked["base"] != installed:
            fail("A versão instalada mudou. Execute --check novamente.")
        url = runtime()
        verify_database(url)
        health()
        print("Produção:", PROD, "| SHA instalado:", installed, flush=True)
        if args.status:
            return
        if args.backup:
            backup_db(new_backup(installed, installed, "manual"), url)
            return
        if STATE.exists():
            secure_dir(STATE)
        with tempfile.TemporaryDirectory(prefix="pagina-vdi-deploy-", dir="/tmp") as tmp:
            work = Path(tmp)
            work.chmod(0o711)
            repo, target = load_git(work, installed)
            print("SHA main:", target, flush=True)
            changes, migrations, errors = plan(repo, installed, target)
            print("Arquivos:", len(changes), "| SQL novos:", len(migrations))
            if errors:
                fail("Conflitos encontrados. Nenhuma publicação autorizada.")
            if args.check or args.check_db:
                print("SIMULAÇÃO: não altera produção nem banco.")
                pending = any(not done for _, _, done in migrations)
                if pending:
                    print("Código bloqueado até a aplicação individual das migrações.")
                    if args.check:
                        fail("Migrações pendentes; consulte --check-db.")
                if args.check:
                    record_check(installed, target)
                    print("SHA validado por 30 minutos; execute --deploy.")
                return
            expected = checked["target"] if checked is not None else args.deploy_db[0]
            if checked is not None and args.deploy != "checked" and args.deploy != expected:
                fail("SHA informado difere da verificação. Execute --check novamente.")
            if not SHA.fullmatch(expected) or expected != target:
                fail("Main mudou ou SHA inválido. Execute --check novamente.")
            if checked is not None:
                deploy_code(repo, target, installed, work, changes, migrations, url)
            else:
                _, relative, checksum = args.deploy_db
                if not HASH.fullmatch(checksum):
                    fail("Checksum SHA-256 inválido.")
                deploy_db(repo, target, installed, migrations, relative, checksum, url)

if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt) as error:
        print("ERRO:", str(error), file=sys.stderr)
        sys.exit(1)
PY
