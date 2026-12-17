"""One private pipe per cloud account. Only the selected unit accepts commands."""

import asyncio
import hashlib
import json
import ssl
import sys
import time
from contextlib import suppress
from dataclasses import dataclass

import aiohttp
import certifi

PREFIX = {"ecovacs": "ec", "eufy": "eu", "tuya": "ty"}
COMMANDS = ("start", "pause", "resume", "stop", "home")


class Failure(Exception):
    """Fixed codes only. SDK exceptions may contain credentials."""


@dataclass
class Entry:
    uid: str
    model: str
    name: str
    device: object
    supported: bool = True

    def unit(self, service):
        return PREFIX[service] + hashlib.sha256((service + ":" + self.uid).encode()).hexdigest()[:16]

    def choice(self):
        return {"name": str(self.name or self.model)[:76], "model": self.model, "supported": self.supported}


def mark():
    print("BC_REQUEST", file=sys.stderr, flush=True)


async def metered(_session, _context, _params):
    mark()


def client():
    trace = aiohttp.TraceConfig()
    trace.on_request_start.append(metered)
    trace.on_request_redirect.append(metered)
    tls = ssl.create_default_context(cafile=certifi.where())
    return aiohttp.ClientSession(
        connector=aiohttp.TCPConnector(ssl=tls),
        timeout=aiohttp.ClientTimeout(total=16),
        trace_configs=[trace],
    )


class Partner:
    commands = COMMANDS
    mqtt = False
    interval = 18
    renewed = False

    async def close(self):
        pass


async def run(req, stream, output, sdk):
    service = req["op"]
    saved = req.pop("resume", None)
    if saved is not None and (saved.get("provider") != service or not saved.get("auth")):
        raise Failure("expired")
    selected = None
    persist = bool(saved)
    snapshot = None
    writes = {}
    last_read = float("-inf")

    async def read():
        line = await asyncio.to_thread(stream.readline)
        return json.loads(line) if line else None

    async def verify(**prompt):
        if saved:
            raise Failure("expired")
        output(provider=service, **prompt)
        msg = await read()
        if not msg or msg.get("op") != "verify":
            raise Failure("expired")
        return msg.get("code", "")

    def save():
        sdk.renewed = False
        return {"provider": service, "auth": sdk.record()}

    try:
        try:
            entries = await sdk.discover(req, saved and saved["auth"], verify)
        finally:
            req.pop("password", None)
            req.pop("account", None)
        if saved:
            if sdk.renewed:
                output(_renew=save())
            index = next(
                (
                    i
                    for i, entry in enumerate(entries)
                    if entry.unit(service) == req["unit"] and entry.model == saved["model"]
                ),
                None,
            )
            if index is None:
                raise Failure("missing")
            msg = {"op": "select", "index": index}
        else:
            output(provider=service, devices=[e.choice() for e in entries])
            msg = await read()
        while msg is not None:
            op = msg.get("op")
            try:
                pairing = op == "select"
                if pairing:
                    i = msg.get("index")
                    if (
                        selected
                        or type(i) is not int
                        or not 0 <= i < len(entries)
                        or not entries[i].supported
                    ):
                        raise Failure("unsupported")
                    selected = entries[i]
                    persist = persist or msg.get("save") is True
                    await asyncio.wait_for(sdk.select(selected.device), 23)
                elif not selected or msg.get("unit") != selected.unit(service):
                    raise Failure("expired")
                if pairing or op in ("poll", "refresh"):
                    fresh = op != "poll" or time.monotonic() - last_read >= sdk.interval
                    if fresh or sdk.mqtt:
                        fields = await asyncio.wait_for(sdk.status(fresh), 20)
                        if not isinstance(fields.get("status"), int):
                            raise Failure("unreachable")
                        snapshot = {"status": fields["status"]}
                        if type(fields.get("faults")) is int:
                            snapshot["faults"] = [fields["faults"]] if fields["faults"] else []
                        for key in ("battery", "time", "area"):
                            if type(fields.get(key)) in (float, int) and 0 <= fields[key] <= (
                                100 if key == "battery" else 10**7
                            ):
                                snapshot[key] = fields[key]
                        writes = {}
                        for k, allowed in getattr(sdk, "writes", {}).items():
                            if k in ("childLock", "boost", "volume", "fan", "water") and type(fields.get(k)) is int:
                                writes[k] = allowed
                                snapshot[k] = fields[k]
                        if fresh:
                            last_read = time.monotonic()
                    result = {
                        **snapshot,
                        "writes": writes,
                        "reported": list(snapshot),
                        "unit": selected.unit(service),
                        "model": selected.model,
                        "provider": service,
                        "product": selected.name,
                        "commands": list(sdk.commands),
                        "cloud": False,
                        "hasCloud": False,
                        "mqtt": sdk.mqtt,
                        "rooms": [],
                    }
                elif (op in writes and not msg.get("rooms") and type(msg.get("value")) is int
                      and (0 <= msg["value"] <= 100 if op == "volume" else msg["value"] in writes[op])):
                    await asyncio.wait_for(sdk.setting(op, msg["value"]), 12)
                    last_read = float("-inf")
                    result = {"ok": True}
                elif (op in COMMANDS or (service == "eufy" and op == "spot" and snapshot.get("status") == 1
                      and not snapshot.get("faults"))) and op in sdk.commands and not msg.get("rooms") and not msg.get("value"):
                    await asyncio.wait_for(sdk.command(op), 18)
                    last_read = float("-inf")
                    result = {"ok": True}
                else:
                    raise Failure("unsupported")
                if persist and (pairing or sdk.renewed):
                    result["_renew"] = save()
                output(**result)
            except Exception as exc:
                if persist and sdk.renewed and not pairing:
                    output(_renew=save())
                output(error="partner." + (str(exc) if isinstance(exc, Failure) else "unreachable"))
                if pairing:
                    return
            msg = await read()
    finally:
        with suppress(Exception):
            await sdk.close()


def serve(req, stream, output):
    # Lazy imports keep existing providers independent of these three SDKs.
    try:
        if req["op"] == "ecovacs":
            from partner_ecovacs import Ecovacs as Adapter
        elif req["op"] == "eufy":
            from partner_eufy import Eufy as Adapter
        else:
            from partner_tuya import Tuya as Adapter
        asyncio.run(run(req, stream, output, Adapter()))
    except ImportError:
        output(error="partner.missingSDK")
    except Failure as exc:
        output(error="partner." + str(exc))
    except Exception:
        output(error="partner.expired" if req.get("unit") else "partner.login")
