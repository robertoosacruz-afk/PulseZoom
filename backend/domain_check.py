"""Checks, before installing, whether a client's domain already points to their VPS (with plain-language fixes)."""
import asyncio
import ipaddress
import re
import socket

import httpx

# Cloudflare proxy ranges: an orange-cloud domain resolves here instead of to the VPS
CLOUDFLARE = [ipaddress.ip_network(n) for n in (
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
    "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22")]
SECOND_LEVEL = {"com.br", "net.br", "org.br", "app.br", "art.br", "blog.br", "eco.br", "ind.br", "inf.br", "srv.br", "tv.br",
                "com.pt", "co.uk", "com.ar", "com.mx", "com.co"}
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9](-?[a-z0-9])*\.)+[a-z]{2,}$")


def clean(domain: str) -> str:
    return re.sub(r"/.*$", "", re.sub(r"^https?://", "", (domain or "").strip().lower())).strip(".")


def record_name(domain: str) -> str:
    """Name to type in the DNS 'A' record: '@' for the root domain, else the sub-domain part."""
    parts = domain.split(".")
    root = 3 if ".".join(parts[-2:]) in SECOND_LEVEL else 2
    return ".".join(parts[:-root]) or "@"


async def resolve(domain: str) -> list[str]:
    """Fresh answer from public DNS (avoids this server's cache); falls back to the local resolver."""
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.get("https://cloudflare-dns.com/dns-query", params={"name": domain, "type": "A"}, headers={"accept": "application/dns-json"})
        return [a["data"] for a in r.json().get("Answer", []) if a.get("type") == 1]
    except Exception:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(domain, None, family=socket.AF_INET)
            return sorted({i[4][0] for i in infos})
        except OSError:
            return []


def _cloudflare(ip: str) -> bool:
    try:
        return any(ipaddress.ip_address(ip) in n for n in CLOUDFLARE)
    except ValueError:
        return False


async def check_domain(domain: str, server_ip: str = "") -> dict:
    d, ip = clean(domain), (server_ip or "").strip()
    out = {"domain": d, "server_ip": ip, "resolved": [], "record": None}
    if not DOMAIN_RE.match(d):
        return {**out, "status": "fail", "title": "Domínio inválido", "tips": ["Escreva só o endereço, sem https:// e sem barras. Ex.: atendimento.suaempresa.com.br"]}
    out["resolved"] = found = await resolve(d)
    name = record_name(d)
    out["record"] = {"type": "A", "name": name, "value": ip or "IP da VPS"}
    how = (f"No painel onde o domínio foi comprado (Hostinger, Registro.br, GoDaddy...), abra a zona DNS e crie um registro "
           f"tipo A com Nome \"{name}\" e Valor \"{ip or 'IP da VPS'}\" (TTL 300 ou o menor possível).")
    if not found:
        return {**out, "status": "fail", "title": "O domínio ainda não aponta para nenhum servidor", "tips": [how, "Depois de salvar, costuma levar de 5 a 30 minutos (às vezes até 24 h)."]}
    if any(_cloudflare(a) for a in found):
        return {**out, "status": "fail", "title": "O domínio passa pelo Cloudflare (nuvem laranja)",
                "tips": [f"No Cloudflare, abra DNS, edite o registro \"{name}\" e clique na nuvem até ficar cinza (Somente DNS).",
                         f"O valor do registro deve ser {ip or 'o IP da VPS'}."]}
    if not ip:
        return {**out, "status": "warn", "title": f"O domínio aponta para {', '.join(found)}",
                "tips": ["Confira se esse é o IP da VPS do cliente (aparece no painel da hospedagem ou no teste da VPS)."]}
    if ip not in found:
        return {**out, "status": "fail", "title": f"O domínio aponta para {', '.join(found)}, mas a VPS é {ip}",
                "tips": [f"Edite o registro tipo A \"{name}\" e troque o valor para {ip}. Apague outros registros A ou AAAA com o mesmo nome.",
                         "Depois de salvar, costuma levar de 5 a 30 minutos para atualizar."]}
    extra = [f"Também aponta para {', '.join(a for a in found if a != ip)}: apague esses registros extras."] if len(found) > 1 else []
    return {**out, "status": "warn" if extra else "ok", "title": "Tudo certo: o domínio já aponta para a VPS" if not extra else "Aponta para a VPS, mas tem registros a mais", "tips": extra}


def as_text(r: dict) -> str:
    icon = {"ok": "[OK]", "warn": "[ATENÇÃO]", "fail": "[FALHA]"}[r["status"]]
    return "\n".join([f"{icon} {r['title']}"] + [f"  - {t}" for t in r["tips"]]) + "\n"
