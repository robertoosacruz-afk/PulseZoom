"""Evaluates a client's VPS against the installer's requirements (reported by verificar.sh / instalar.sh)."""

from pydantic import BaseModel, Field

OK, WARN, FAIL = "ok", "warn", "fail"


class VpsReport(BaseModel):
    os_id: str = Field("", max_length=40)
    os_version: str = Field("", max_length=20)
    os_name: str = Field("", max_length=120)
    arch: str = Field("", max_length=20)
    mem_mb: int = 0
    disk_gb: int = 0
    cpus: int = 0
    avx: bool = True
    internet: bool = True
    ports_busy: str = Field("", max_length=200)
    docker: bool = False
    panel: str = Field("", max_length=80)
    ip: str = Field("", max_length=60)
    source: str = Field("verificar", max_length=20)


def _os(r: VpsReport) -> tuple[str, str]:
    try:
        major = int((r.os_version or "0").split(".")[0])
    except ValueError:
        major = 0
    if r.os_id == "ubuntu":
        return (OK, "") if major >= 22 else (WARN, "Recomendado Ubuntu 22.04 ou 24.04") if major >= 20 else (FAIL, "Ubuntu muito antigo")
    if r.os_id == "debian":
        return (OK, "") if major >= 12 else (WARN, "Recomendado Debian 12") if major >= 11 else (FAIL, "Debian muito antigo")
    return FAIL, "Use Ubuntu 22.04/24.04 ou Debian 12"


def evaluate(r: VpsReport) -> dict:
    os_status, os_tip = _os(r)
    checks = [
        ("os", "Sistema", r.os_name or r.os_id or "?", os_status, os_tip),
        ("arch", "Processador", r.arch or "?", OK if r.arch in ("x86_64", "aarch64") else FAIL, "" if r.arch in ("x86_64", "aarch64") else "Só x86_64 ou ARM64"),
        ("mem", "Memória", f"{r.mem_mb} MB", OK if r.mem_mb >= 3500 else WARN if r.mem_mb >= 1800 else FAIL,
         "" if r.mem_mb >= 3500 else "Funciona com 2 GB (o instalador cria swap); recomendado 4 GB" if r.mem_mb >= 1800 else "Mínimo de 2 GB"),
        ("disk", "Disco livre", f"{r.disk_gb} GB", OK if r.disk_gb >= 20 else WARN if r.disk_gb >= 8 else FAIL,
         "" if r.disk_gb >= 20 else "Pouco espaço para fotos e backups" if r.disk_gb >= 8 else "Mínimo de 8 GB livres"),
        ("cpus", "Núcleos", str(r.cpus), OK if r.cpus >= 2 else WARN, "" if r.cpus >= 2 else "Recomendado 2 núcleos"),
        ("internet", "Internet", "ok" if r.internet else "sem acesso", OK if r.internet else FAIL, "" if r.internet else "O servidor não acessa a internet"),
        ("ports", "Portas 80/443", "livres" if not r.ports_busy else r.ports_busy, OK if not r.ports_busy else WARN,
         "" if not r.ports_busy else "Ocupadas; o instalador desliga Apache/Nginx, outros programas precisam ser removidos"),
        ("panel", "Painel instalado", r.panel or "nenhum", OK if not r.panel else FAIL, "" if not r.panel else "Use uma VPS com Ubuntu limpo, sem painel"),
        ("avx", "Banco de dados", "versão atual" if r.avx else "versão compatível", OK if r.avx else WARN, "" if r.avx else "Usa o MongoDB 4.4, compatível com este processador"),
    ]
    items = [{"key": k, "label": label, "value": v, "status": s, "tip": t} for k, label, v, s, t in checks]
    statuses = {i["status"] for i in items}
    overall = FAIL if FAIL in statuses else WARN if WARN in statuses else OK
    return {"overall": overall, "checks": items}
