"""ECOVACS HOME on the Deebot client API. Poll only the selected vacuum."""

import asyncio
import re
import secrets

from deebot_client.api_client import ApiClient
from deebot_client.authentication import Authenticator, create_rest_config
from deebot_client.capabilities import DeviceType
from deebot_client.event_bus import EventBus
from deebot_client.events import BatteryEvent, StateEvent, ChildLockEvent, CarpetAutoFanBoostEvent, VolumeEvent
from deebot_client.exceptions import DeviceVerificationRequiredError
from deebot_client.models import AccountCredentials, CleanAction, State
from deebot_client.util import md5
from partners import Entry, Failure, Partner, client

STATUS = {
    State.CLEANING: 4,
    State.IDLE: 1,
    State.PAUSED: 5,
    State.RETURNING: 6,
    State.DOCKED: 2,
    State.ERROR: 15,
}


class Ecovacs(Partner):
    session = auth = events = None

    async def discover(self, req, auth, verify):
        self.region = auth["country"] if auth else req.get("region", "")
        if not re.fullmatch("[a-z]{2}", self.region) or (
            not auth and ("@" not in req.get("account", "") or not req.get("password"))
        ):
            raise Failure("login")
        self.device_id = auth["id"] if auth else secrets.token_hex(16)
        self.session = client()
        config = create_rest_config(
            self.session, device_id=self.device_id, alpha_2_country=self.region.upper()
        )
        self.auth = Authenticator(
            config,
            req.pop("account", ""),
            md5(req.pop("password", "")) if not auth else "",
            account_credentials=AccountCredentials(auth["token"], auth["user"]) if auth else None,
        )
        try:
            await self.auth.authenticate()
        except DeviceVerificationRequiredError:
            if auth:
                raise Failure("expired") from None
            await self.auth.request_device_verification_code()
            code = await verify(codeSent=True)
            if not re.fullmatch("[0-9]{4,10}", code):
                raise Failure("login")
            await self.auth.verify_device(code)
        # Discard the login hash. All further calls use the account token.
        credentials = self.auth.account_credentials
        if not credentials:
            raise Failure("expired")
        await self.auth.teardown()
        self.auth = Authenticator(config, "", "", account_credentials=credentials)
        result = await ApiClient(self.auth).get_devices()
        choices = []
        for info in result.mqtt:
            row = info.api
            if info.static.capabilities.device_type == DeviceType.VACUUM:
                model = row["class"]
                if re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", model):
                    choices.append(
                        Entry(
                            row["did"],
                            model,
                            str(row.get("nick") or row.get("deviceName") or "DEEBOT")[:76],
                            info,
                        )
                    )
        return choices

    def record(self):
        creds = self.auth.account_credentials
        return {
            "country": self.region,
            "id": self.device_id,
            "user": creds.user_id,
            "token": creds.access_token,
        }

    async def select(self, device):
        self.cap = device.static.capabilities
        self.api = device.api
        self.options = {
            k: (cap, event)
            for k, event, attr in (
                ("childLock", ChildLockEvent, "child_lock"),
                ("boost", CarpetAutoFanBoostEvent, "carpet_auto_fan_boost"),
                ("volume", VolumeEvent, "volume"),
            )
            if (cap := getattr(self.cap.settings, attr, None)) is not None
        }
        self.writes = {}
        self.events = EventBus(self.send, self.cap)

    async def send(self, cmd):
        return await cmd.execute(self.auth, self.api, self.events)

    async def status(self, fresh):
        # A previous event is not evidence that the unit answered this poll.
        # The SDK coalesces equal events. Scope the cache to this poll so that
        # unchanged settings remain visible and missing replies never look fresh.
        await self.events.teardown()
        self.events = EventBus(self.send, self.cap)
        result = {}
        for event in (StateEvent, BatteryEvent):
            commands = self.cap.get_refresh_commands(event)
            replies = await asyncio.gather(*(self.send(c) for c in commands), return_exceptions=True)
            value = self.events.get_last_event(event)
            if not value or not any(getattr(r, "device_reached", False) for r in replies):
                continue
            if event == StateEvent:
                result["status"] = STATUS.get(value.state, 0)
            else:
                result["battery"] = value.value
        self.writes.clear()
        if fresh and "status" in result:
            async def read(key, event):
                try:
                    async with asyncio.timeout(3):
                        replies = await asyncio.gather(*(self.send(c) for c in self.cap.get_refresh_commands(event)))
                    if not any(getattr(r, "device_reached", False) for r in replies):
                        return
                    value = self.events.get_last_event(event)
                    if value is None:
                        return
                    if event is VolumeEvent:
                        if value.maximum != 100 or type(value.volume) is not int or not 0 <= value.volume <= 100:
                            return
                        result[key] = value.volume
                        self.writes[key] = [0, 100]
                    elif type(value.enabled) is bool:
                        result[key] = int(value.enabled)
                        self.writes[key] = [0, 1]
                except (TimeoutError, AttributeError, ValueError, TypeError):
                    return
            await asyncio.gather(*(read(k, event) for k, (_, event) in self.options.items()), return_exceptions=True)
        return result

    async def setting(self, key, value):
        if key not in self.writes:
            raise Failure("unsupported")
        cmd = self.options[key][0].set(value if key == "volume" else bool(value))
        if not (await self.send(cmd)).device_reached:
            raise Failure("unreachable")

    async def command(self, op):
        cmd = self.cap.charge.execute() if op == "home" else self.cap.clean.action.command(CleanAction(op))
        result = await self.send(cmd)
        if not result.device_reached:
            raise Failure("unreachable")

    async def close(self):
        if self.events:
            await self.events.teardown()
        if self.auth:
            await self.auth.teardown()
        if self.session:
            await self.session.close()
