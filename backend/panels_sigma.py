"""Sigma reseller panel client: browser-style login (CAP proof-of-work) + reseller API routes."""
import asyncio
import hashlib

import httpx

HEADERS = {"Accept": "application/json", "X-App-Version": "4.0", "Locale": "pt", "Accept-Language": "pt-BR"}


class PanelError(Exception):
    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


def _mix(h: int) -> int:
    return ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) & 0xFFFFFFFF


def fnv1a(s: str, h: int = 2166136261) -> int:
    for unit in _utf16_units(s):
        h ^= unit
        h = (h + _mix(h)) & 0xFFFFFFFF
    return h


def _utf16_units(s: str) -> list[int]:
    b = s.encode("utf-16-le")
    return [b[i] | (b[i + 1] << 8) for i in range(0, len(b), 2)]


def prng(state: int, length: int) -> str:
    out = ""
    while len(out) < length:
        state ^= (state << 13) & 0xFFFFFFFF
        state ^= state >> 17
        state ^= (state << 5) & 0xFFFFFFFF
        out += f"{state:08x}"
    return out[:length]


def _pair(token: str, i: int, s: int, d: int) -> tuple[str, str]:
    salt_seed = fnv1a(str(i + 1), fnv1a(token))
    return prng(salt_seed, s), prng(fnv1a("d", salt_seed), d)


def solve(token: str, c: int, s: int, d: int) -> list[int]:
    out = []
    for i in range(c):
        salt, target = _pair(token, i, s, d)
        base = hashlib.sha256(salt.encode())
        n = 0
        while True:
            h = base.copy()
            h.update(str(n).encode())
            if h.hexdigest().startswith(target):
                out.append(n)
                break
            n += 1
    return out


def verify(token: str, i: int, s: int, d: int, nonce: int) -> bool:
    salt, target = _pair(token, i, s, d)
    return hashlib.sha256(f"{salt}{nonce}".encode()).hexdigest().startswith(target)


class Sigma:
    def __init__(self, url: str, username: str, password: str, token: str | None = None, proxy: str | None = None):
        self.url, self.username, self.password, self.token, self.proxy = url.rstrip("/"), username, password, token, proxy or None

    async def _req(self, method: str, path: str, auth: bool = True, **kw):
        headers = {**HEADERS, **kw.pop("headers", {})}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        try:
            async with httpx.AsyncClient(timeout=40, follow_redirects=True, proxy=self.proxy) as c:
                r = await c.request(method, self.url + path, headers=headers, **kw)
        except httpx.ProxyError:
            raise PanelError("O proxy informado não respondeu")
        except httpx.HTTPError:
            raise PanelError("Não foi possível falar com o painel (endereço errado ou fora do ar)")
        if r.status_code in (403, 503) and ("cloudflare" in r.headers.get("server", "").lower() or "cloudflare" in r.text.lower()) and "json" not in r.headers.get("content-type", ""):
            raise PanelError("O painel bloqueou o acesso do servidor (proteção Cloudflare). Informe um proxy brasileiro na integração.", r.status_code)
        try:
            data = r.json() if r.text.strip() else {}
        except ValueError:
            raise PanelError("O endereço não parece ser de um painel Sigma", r.status_code)
        if r.status_code >= 400:
            msg = data.get("message") or data.get("error") if isinstance(data, dict) else None
            if r.status_code == 429:
                msg = "O painel pediu para esperar um pouco antes de tentar de novo"
            raise PanelError(msg or f"O painel respondeu com erro {r.status_code}", r.status_code)
        return data

    async def login(self) -> str:
        ch = await self._req("POST", "/api/cap/challenge", auth=False)
        p = ch.get("challenge") or {}
        sols = await asyncio.to_thread(solve, ch["token"], int(p["c"]), int(p["s"]), int(p["d"]))
        red = await self._req("POST", "/api/cap/redeem", auth=False, json={"token": ch["token"], "solutions": sols})
        if not red.get("success") or not red.get("token"):
            raise PanelError("O painel recusou a verificação de segurança")
        try:
            res = await self._login(red["token"])
        except PanelError as e:
            if e.status in (401, 422):
                raise PanelError("Usuário ou senha do painel incorretos", 401)
            raise
        if not res.get("token"):
            raise PanelError(res.get("message") or "Usuário ou senha do painel incorretos", 401)
        self.token = res["token"]
        return self.token

    async def _login(self, cap: str) -> dict:
        return await self._req("POST", "/api/auth/login", auth=False, headers={"X-Cap-Capable": "1"}, json={
            "cap-token": cap, "username": self.username, "password": self.password, "twofactor_code": "",
            "twofactor_recovery_code": "", "twofactor_challenge": "", "twofactor_trusted_device_id": ""})

    async def call(self, method: str, path: str, **kw):
        """Reuses the saved session; logs in again once when it expired."""
        if not self.token:
            await self.login()
        try:
            return await self._req(method, path, **kw)
        except PanelError as e:
            if e.status != 401:
                raise
            await self.login()
            return await self._req(method, path, **kw)

    async def me(self) -> dict:
        d = await self.call("GET", "/api/auth/me")
        return d.get("data", d) if isinstance(d, dict) else {}

    async def credits(self) -> float | None:
        me = await self.me()
        for k in ("creditsBalance", "credits_balance", "credits"):
            if me.get(k) is not None:
                return me[k]
        return None

    async def find(self, username: str) -> dict:
        d = await self.call("GET", "/api/customers", params={"username": username, "perPage": 20})
        rows = [r for r in (d.get("data") or []) if str(r.get("username", "")).lower() == username.lower()]
        if not rows:
            raise PanelError(f"Usuário {username} não encontrado no painel", 404)
        return rows[0]

    async def renew(self, username: str) -> dict:
        c = await self.find(username)
        body = {"reference": "", "create_manual_customer_order": False, "manual_payment_total": None}
        if c.get("package_id"):
            body["package_id"] = c["package_id"]
        d = await self.call("POST", f"/api/customers/{c['id']}/renew", json=body)
        return (d.get("data") if isinstance(d, dict) else None) or c

    async def set_active(self, username: str, active: bool) -> bool:
        """Toggle only when the state differs (the panel route flips it). Returns True when it changed."""
        c = await self.find(username)
        if (str(c.get("status", "")).upper() == "ACTIVE") == active:
            return False
        await self.call("PUT", f"/api/customers/{c['id']}/toggle-status", json={})
        return True


class FastPlay:
    """FastPlay / Painel Cliente API v2: every call is POST {base}/{route}/{token} with the secret in the JSON body."""
    BASE = "https://api.painelcliente.com"

    def __init__(self, token: str, secret: str):
        self.token, self.secret = token, secret

    async def call(self, route: str, **body) -> dict:
        try:
            async with httpx.AsyncClient(timeout=40) as c:
                r = await c.post(f"{self.BASE}/{route}/{self.token}", json={"secret": self.secret, **body}, headers={"Accept": "application/json"})
            d = r.json()
        except httpx.HTTPError:
            raise PanelError("Não foi possível falar com o painel FastPlay")
        except ValueError:
            raise PanelError("O painel FastPlay respondeu algo inesperado", r.status_code)
        if r.status_code == 429:
            raise PanelError("O painel pede 1 minuto entre renovações do mesmo cliente", 429)
        if not d.get("result"):
            msg = d.get("mens") or d.get("message") or "O painel FastPlay recusou o pedido"
            raise PanelError(msg, 401 if "inválido" in msg.lower() and "token" in msg.lower() else r.status_code)
        return d.get("data") if d.get("data") is not None else {}

    @staticmethod
    def _pick(d, words):
        """First number under a key containing one of the words (the API doesn't publish its response fields)."""
        if isinstance(d, dict):
            for k, v in d.items():
                if any(w in k.lower() for w in words) and isinstance(v, (int, float, str)) and str(v).replace(".", "", 1).isdigit():
                    return float(v) if "." in str(v) else int(v)
            for v in d.values():
                found = FastPlay._pick(v, words)
                if found is not None:
                    return found
        return None

    async def credits(self):
        return self._pick(await self.call("profile"), ("credit", "credito", "saldo", "balance"))

    async def renew(self, username: str, months: int = 1) -> dict:
        d = await self.call("renew_client", username=username, month=max(1, months))
        exp = self._pick(d, ("exp",))
        if isinstance(exp, int) and exp > 10**9:
            from datetime import datetime, timezone
            return {"expires_at": datetime.fromtimestamp(exp, timezone.utc).strftime("%Y-%m-%d")}
        return {}

    async def set_active(self, username: str, active: bool) -> bool:
        await self.call("block_client", username=username, status=not active)  # status true = bloqueado
        return True


class Warez:
    """Warez (wwpanel / wfast) API: x-api-key wz_... on every call."""
    BASE = "https://mcapi.knewcms.com:2087"

    def __init__(self, key: str):
        self.key = key

    async def call(self, method: str, path: str, **kw):
        try:
            async with httpx.AsyncClient(timeout=40) as c:
                r = await c.request(method, self.BASE + path, headers={"x-api-key": self.key, "Accept": "application/json"}, **kw)
            d = r.json() if r.text.strip() else {}
        except httpx.HTTPError:
            raise PanelError("Não foi possível falar com o painel Warez")
        except ValueError:
            raise PanelError("O painel Warez respondeu algo inesperado", r.status_code)
        if r.status_code >= 400:
            raise PanelError({401: "API Key do Warez inválida", 403: "Sem permissão para este cliente no Warez", 404: "Cliente não encontrado no Warez",
                              429: "O Warez pediu para esperar um pouco"}.get(r.status_code) or str(d.get("message") or f"O Warez respondeu com erro {r.status_code}"), r.status_code)
        return d

    async def credits(self):
        await self.call("GET", "/lines", params={"quantityPerPage": 1})  # validates the key; the API has no balance route
        return None

    async def find(self, username: str) -> dict:
        for trial in (0, 1):
            d = await self.call("GET", "/lines", params={"generalSearch": username, "quantityPerPage": 50, "is_trial": trial})
            rows = [x for x in d.get("items") or [] if str(x.get("username", "")).lower() == username.lower()]
            if rows:
                return rows[0]
        raise PanelError(f"Usuário {username} não encontrado no Warez", 404)

    async def renew(self, username: str, months: int = 1) -> dict:
        c = await self.find(username)
        d = await self.call("PATCH", f"/lines/v2/extend/{c['id']}", json={"months": max(1, months)})
        return {"expires_at": str(d.get("exp_date") or "")[:10]}

    async def set_active(self, username: str, active: bool) -> bool:
        c = await self.find(username)
        if int(c.get("status") or 0) == (1 if active else 0):
            return False
        await self.call("PATCH", f"/lines/{c['id']}", json={"status": 1 if active else 0})
        return True


class SigmaApi:
    """Official Sigma Reseller API (Bearer token from the panel's integration page): saldo e renovação."""

    def __init__(self, url: str, token: str):
        u = url.rstrip("/")
        self.base = u if "/api/reseller-api/" in u else u + "/api/reseller-api/v1"
        self.token = token

    async def call(self, method: str, path: str, **kw):
        try:
            async with httpx.AsyncClient(timeout=40) as c:
                r = await c.request(method, self.base + path, headers={"Authorization": f"Bearer {self.token}", "Accept": "application/json"}, **kw)
            d = r.json() if r.text.strip() else {}
        except httpx.HTTPError:
            raise PanelError("Não foi possível falar com o painel Sigma (confira a URL)")
        except ValueError:
            raise PanelError("A URL não parece ser de um painel Sigma", r.status_code)
        if r.status_code >= 400:
            code = str(d.get("error") or d.get("code") or "")
            msg = {401: "Token da API Sigma inválido", 404: "Cliente não encontrado no Sigma", 409: "Há mais de um cliente com esse usuário no Sigma",
                   429: "O Sigma pediu para esperar um pouco"}.get(r.status_code)
            if r.status_code == 403:
                msg = {"insufficient_scope": "O token não tem permissão para esta ação (marque o escopo no painel)", "ip_not_allowed": "O token está limitado a outro IP",
                       "panel_expired": "A assinatura do painel Sigma venceu"}.get(code, "O Sigma negou o acesso a esta ação")
            raise PanelError(msg or str(d.get("message") or f"O Sigma respondeu com erro {r.status_code}"), r.status_code)
        return d.get("data", d) if isinstance(d, dict) else d

    async def credits(self):
        return (await self.call("GET", "/me")).get("creditsBalance")

    async def find(self, username: str) -> dict:
        from urllib.parse import quote
        return await self.call("GET", f"/customers/by-username/{quote(username, safe='')}")

    async def renew(self, username: str) -> dict:
        c = await self.find(username)
        return await self.call("POST", f"/customers/{c['id']}/renew", json={})

    async def set_active(self, username: str, active: bool) -> bool:
        raise PanelError("A API oficial do Sigma não tem bloquear/desbloquear. Para isso, preencha também usuário e senha do painel na integração.")
