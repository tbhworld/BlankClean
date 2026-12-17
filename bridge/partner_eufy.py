"""Eufy Clean MQTT robots. Tuya-only models have a different transport."""

import asyncio
import re
import secrets

from eufy_mqtt import proto
from eufy_mqtt.api import EufyCloud, EufyMqtt
from partners import Entry, Failure, Partner, client

ACTIONS = {
    "spot": proto.START_SPOT_CLEAN,
    "start": proto.START_AUTO_CLEAN,
    "pause": proto.PAUSE_TASK,
    "resume": proto.RESUME_TASK,
    "stop": proto.STOP_TASK,
    "home": proto.START_GOHOME,
}


def readings(dps):
    if not dps.get("153"):
        raise Failure("unreachable")
    work = proto.parse_work_status(dps["153"])
    if not work:
        raise Failure("unreachable")
    status = {0: 1, 1: 1, 2: 15, 3: 2, 4: 4, 5: 4, 6: 8, 7: 6, 8: 4}.get(work.state, 0)
    if work.paused and status in (4, 6, 8):
        status = 5
    if work.go_wash_mode in (1, 2) and status == 4:
        status = 12
    fields = {"status": status}
    battery = dps.get("163", dps.get("8"))
    if str(battery).isdigit():
        fields["battery"] = int(battery)
    if "177" in dps:
        fields["faults"] = next(iter(proto.parse_error_code(dps["177"])), 0)
    return fields


class Eufy(Partner):
    commands = tuple(ACTIONS)
    mqtt = True
    interval = 60
    broker = None
    session = None

    async def discover(self, req, auth, verify):
        if not auth and ("@" not in req.get("account", "") or not req.get("password")):
            raise Failure("login")
        self.session = client()
        self.api = EufyCloud(
            self.session,
            req.pop("account", ""),
            req.pop("password", ""),
            auth["id"] if auth else secrets.token_hex(8),
        )
        if auth:
            self.api._user_center_token, self.api._gtoken = auth["token"], auth["user"]
            self.api.has_user_center = True
        else:
            try:
                await self.api.login()
            finally:
                self.api._password = self.api._email = ""
            if not self.api.has_user_center:
                raise Failure("mqttOnly")
        rows = []
        for d in await self.api.get_mqtt_devices():
            serial, model = d.get("device_sn", ""), d.get("device_model", "")
            if not (re.fullmatch(r"[a-zA-Z0-9_-]{4,80}", serial) and re.fullmatch(r"T2[A-Z0-9]{3,8}", model)):
                continue
            dps = d.get("dps") or {}
            rows.append(
                Entry(
                    serial,
                    model,
                    str(d.get("device_name") or "Eufy " + model)[:76],
                    d,
                    isinstance(dps, dict) and ("153" in dps or "152" in dps),
                )
            )
        return rows

    def record(self):
        return {"id": self.api.openudid, "token": self.api._user_center_token, "user": self.api._gtoken}

    async def select(self, d):
        self.sn = d["device_sn"]
        self.dps = dict(d["dps"])
        self.ready = asyncio.Event()
        creds = await self.api.get_mqtt_credentials()
        if not re.fullmatch(
            r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:amazonaws\.com(?:\.cn)?|eufylife\.com|eufy\.com)",
            creds["endpoint_addr"],
        ):
            raise Failure("unreachable")
        self.broker = EufyMqtt(
            creds,
            self.api.openudid,
            self.sn,
            d["device_model"],
            self.dps.update,
            lambda ok: self.ready.set() if ok else self.ready.clear(),
        )
        await self.broker.connect()
        await asyncio.wait_for(self.ready.wait(), 10)

    async def status(self, fresh):
        if fresh:
            device = await self.api.get_device(self.sn)
            if not device or device.get("is_online") is False:
                raise Failure("unreachable")
            self.dps.update(device.get("dps") or {})
        if not self.ready.is_set():
            raise Failure("unreachable")
        return readings(self.dps)

    async def command(self, op):
        if op == "spot":
            state = await self.status(True)
            if state["status"] != 1 or state.get("faults"):
                raise Failure("unsupported")
        await self.broker.send({"152": proto.mode_ctrl(ACTIONS[op])})

    async def close(self):
        if self.broker:
            await self.broker.disconnect()
        if self.session:
            await self.session.close()
