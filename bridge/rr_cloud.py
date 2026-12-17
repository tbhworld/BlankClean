"""One private Roborock session per selected robot. No listener or disk cache."""

import asyncio
import hashlib
import json
import os
import re
import ssl
import sys
from dataclasses import replace
from time import monotonic

import aiohttp
import certifi
from roborock import exceptions
from roborock.data import RoborockCategory, UserData
from roborock.devices.cache import CacheData, InMemoryCache
from roborock.devices.device_manager import (
    DeviceVersion,
    UserParams,
    create_device_manager,
)
from roborock.roborock_typing import RoborockCommand as Cmd
from roborock.web_api import RoborockApiClient
from rr_b01 import B01Robot
from rr_map import barrier, restrictions, revision, scene, shape_key
from rr_tools import EXPIRED, NO_MAP, OFFLINE, UNSUPPORTED, Refused, v1_dock, v1_history

INVALID = "Проверьте почту аккаунта Roborock."
LIMIT = "Слишком много запросов к Roborock. Повторите позже."
CODE = "Код Roborock неверный или истёк. Запросите новый код."
STATES = {
    2: 1,
    3: 1,
    4: 8,
    5: 4,
    6: 6,
    7: 8,
    8: 2,
    9: 15,
    10: 5,
    11: 4,
    12: 15,
    14: 11,
    15: 6,
    17: 4,
    18: 4,
    22: 12,
    23: 7,
    25: 7,
    26: 22,
    29: 10,
    100: 9,
    6301: 17,
}
COMMANDS = {
    "start": Cmd.APP_START,
    "resume": Cmd.APP_START,
    "pause": Cmd.APP_PAUSE,
    "home": Cmd.APP_CHARGE,
    "stop": Cmd.APP_STOP,
    "locate": Cmd.FIND_ME,
}
DOCK = {
    "dust": ("dust_collection", "start_dust_collection"),
    "wash": ("wash_towel_mode", "start_wash"),
    "stopWash": ("wash_towel_mode", "stop_wash"),
    "dry": ("mop_dryer", "start_dry"),
    "stopDry": ("mop_dryer", "stop_dry"),
}
FAN = {"quiet": 1, "balanced": 2, "turbo": 3, "max": 4}
WATER = {"low": 1, "mild": 1, "medium": 2, "standard": 2, "high": 3, "intense": 3}


def message(error):
    if isinstance(error, Refused):
        return str(error)
    if isinstance(error, (exceptions.RoborockAccountDoesNotExist, exceptions.RoborockInvalidEmail)):
        return INVALID
    if isinstance(
        error,
        (
            exceptions.RoborockInvalidCredentials,
            exceptions.RoborockNoUserAgreement,
            exceptions.RoborockInvalidUserAgreement,
        ),
    ):
        return EXPIRED
    if isinstance(error, exceptions.RoborockInvalidCode):
        return CODE
    if isinstance(
        error,
        (
            exceptions.RoborockRateLimit,
            exceptions.RoborockTooFrequentCodeRequests,
            exceptions.RoborockTooManyRequest,
        ),
    ):
        return LIMIT
    return OFFLINE


def unit_id(device):
    return "rr" + hashlib.sha256(device.duid.encode()).hexdigest()[:16]


def family(device, product):
    if device.pv == DeviceVersion.V1:
        return "V1"
    if device.pv == DeviceVersion.B01:
        suffix = product.model.rsplit(".", 1)[-1]
        if re.fullmatch(r"ss[0-9][a-zA-Z0-9_-]*", suffix):
            return "Q10"
        if re.fullmatch(r"sc[0-9][a-zA-Z0-9_-]*", suffix) and device.sn:
            return "Q7"
    return None


def supported(device, product):
    return (
        product.category == RoborockCategory.VACUUM
        and bool(re.fullmatch(r"roborock\.vacuum\.[\w-]{1,48}", product.model or "", re.ASCII))
        and family(device, product) is not None
    )


def choices(home):
    return [(d, p) for d, p in home.device_products.values() if p.category == RoborockCategory.VACUUM]


def settings(status):
    def options(mapping, names):
        return {names[label]: code for code, label in mapping.items() if label in names}

    return {
        "fan": options(status.fan_speed_mapping, FAN),
        "water": options(status.water_mode_mapping, WATER) if status.water_box_mode is not None else {},
    }


# Only expose optional V1 traits when their typed getter returned a usable value.
OPTIONS = {
    "volume": ("sound_volume", "volume"),
    "childLock": ("child_lock", "lock_status"),
    "led": ("led_status", "status"),
    "gentle": ("collision_avoidance", "status"),
}


class Robot:
    def __init__(self, device):
        self.device = device
        self.api = device.v1_properties
        self.unit = unit_id(device.device_info)
        self.last = self.counters = None
        self.rooms = []
        self.floor = None
        self.stats = {}
        self.options = {}
        self.option_time = None

    async def read_options(self):
        async def read_one(key, name, attr):
            trait = getattr(self.api, name, None)
            if trait is None:
                return
            try:
                async with asyncio.timeout(3):
                    await trait.refresh()
                value = getattr(trait, attr, None)
                if type(value) is int and 0 <= value <= (100 if key == "volume" else 1):
                    return key, value
            except (exceptions.RoborockException, TimeoutError, ValueError, TypeError, OSError, AttributeError):
                return

        rows = await asyncio.gather(*(read_one(key, *pair) for key, pair in OPTIONS.items()))
        self.options = dict(row for row in rows if row)
        self.option_time = monotonic()

    async def set_option(self, key, value):
        if key not in self.options or not 0 <= value <= (100 if key == "volume" else 1):
            raise Refused(UNSUPPORTED)
        trait = getattr(self.api, OPTIONS[key][0], None)
        if trait is None:
            raise Refused(UNSUPPORTED)
        self.option_time = None
        self.options.pop(key)
        if key == "volume":
            await trait.set_volume(value)
        elif value:
            await trait.enable()
        else:
            await trait.disable()
        return {"ok": True}

    async def read_counters(self):
        for trait, kind in [(self.api.consumables, "life"), (self.api.clean_summary, "summary")]:
            try:
                async with asyncio.timeout(5):
                    await trait.refresh()
                if kind == "summary":
                    if trait.clean_count is not None:
                        self.stats["lifetime"] = {
                            "count": trait.clean_count,
                            "area": trait.square_meter_clean_area,
                            "seconds": trait.clean_time,
                        }
                    continue
                for field, attr in [("brush", "main_brush"), ("side", "side_brush"), ("filter", "filter")]:
                    left = getattr(trait, attr + "_time_left", None)
                    used = getattr(trait, attr + "_work_time", None)
                    if left is not None and used is not None and left + used > 0:
                        self.stats[field] = max(0, min(100, round(100 * left / (left + used))))
                        self.stats[field + "Hours"] = max(0, left // 3600)
            except (exceptions.RoborockException, TimeoutError, ValueError, TypeError, OSError):
                # Optional counters can be absent on older models.
                pass
        self.counters = monotonic()

    async def read(self, force=False):
        status = self.api.status
        # The library also updates status via push. Avoid polling the cloud every UI tick.
        if (
            force
            or self.last is None
            or monotonic() - self.last >= (8 if self.device.is_local_connected else 30)
        ):
            self.last = None
            await status.refresh()
            if status.state is None or int(status.state) == 101:
                raise Refused(OFFLINE)
            self.last = monotonic()
        if self.counters is None or monotonic() - self.counters >= 900:
            await self.read_counters()
        if force or self.option_time is None or monotonic() - self.option_time > 120:
            await self.read_options()
        if status.current_map != self.floor:
            self.rooms = []
        state = int(status.state)
        if state == 101:
            raise Refused(OFFLINE)
        result = dict(
            provider="roborock",
            protocol="V1",
            dockSettings=any(
                getattr(self.api, k, None) is not None
                for k in ("dust_collection", "dust_collection_mode", "wash_towel_mode", "mop_dryer")
            ),
            unit=self.unit,
            model=self.device.product.model,
            product=str(self.device.product.name or "")[:72],
            fw=self.device.device_info.fv,
            local=self.device.is_local_connected,
            rooms=self.rooms,
            floor=status.current_map,
            status=STATES.get(state, 0),
            battery=status.battery,
            time=status.clean_time,
            area=round(status.clean_area / 10000) if status.clean_area is not None else None,
            faults=[int(status.error_code)] if status.error_code else [],
            cloud=False,
            hasCloud=True,
            station=[op for op, (trait, _) in DOCK.items() if getattr(self.api, trait, None) is not None],
            targets=True,
            writes={k: [0, 100] if k == "volume" else [0, 1] for k in self.options},
            **self.options,
            **self.stats,
        )
        for key, values in settings(status).items():
            current = status.fan_power if key == "fan" else status.water_box_mode
            if current in values.values():
                result[key] = next(k for k, code in values.items() if code == current)
                result["writes"][key] = sorted(values)
        return result

    async def fetch_map(self):
        self.rooms = []
        try:
            await self.api.status.refresh()
            floor = self.api.status.current_map
            await self.api.map_content.refresh()
            result, segments = scene(self.api.map_content)
            try:
                await self.api.rooms.refresh()
                names = {r.segment_id: r.raw_name or "" for r in self.api.rooms.rooms or []}
            except (exceptions.RoborockException, TimeoutError, ValueError, TypeError, OSError):
                names = {}
            await self.api.status.refresh()
            if floor != self.api.status.current_map:
                raise Refused(NO_MAP)
            if floor is None:
                names = {}
            self.floor = floor
            # Only offer rooms present in both the current map and device mapping.
            self.rooms = [{"id": i, "name": names[i][:80]} for i in sorted(segments & names.keys())]
            return dict(
                result,
                rooms=self.rooms,
                floor=floor,
                revision=revision(self.api.map_content, floor, result["scene"]),
            )
        except Exception as error:
            raise Refused(NO_MAP) from error

    async def floors(self):
        maps = self.api.maps
        await maps.refresh()
        await self.api.status.refresh()
        current = self.api.status.current_map
        floors = [
            {"id": f.map_flag, "name": str(f.name or "")[:64]}
            for f in maps.map_info or []
            if type(f.map_flag) is int and 0 <= f.map_flag <= 255
        ]
        if current not in [f["id"] for f in floors] or len({f["id"] for f in floors}) != len(floors):
            raise Refused(NO_MAP)
        return {"floors": floors, "current": current}

    async def select_floor(self, args):
        info = await self.floors()
        target = args.get("id")
        if (
            type(target) is not int
            or type(args.get("from")) is not int
            or info["current"] != args["from"]
            or target == info["current"]
            or target not in [f["id"] for f in info["floors"]]
            or self.api.status.state not in (3, 8, 100)
        ):
            raise Refused(NO_MAP)
        self.rooms, self.floor, self.last = [], None, None
        await self.api.maps.set_current_map(target)
        for _ in range(5):
            if self.api.status.current_map == target:
                return {"ok": True, "current": target}
            await asyncio.sleep(0.6)
            await self.api.status.refresh()
        raise Refused(NO_MAP)

    async def add_barrier(self, args):
        expected = args.get("revision")
        if not expected or self.floor is None or self.floor != args.get("floor"):
            raise Refused(NO_MAP)
        fresh = await self.fetch_map()
        if (
            expected != fresh["revision"]
            or args["floor"] != fresh["floor"]
            or self.api.status.state not in (3, 8, 100)
        ):
            raise Refused(NO_MAP)
        existing = restrictions(fresh["scene"])
        try:
            new = barrier(fresh["scene"], args.get("kind"), args.get("coords"))
        except ValueError as exc:
            raise Refused(UNSUPPORTED) from exc
        if shape_key(new) in {shape_key(r) for r in existing}:
            raise Refused(UNSUPPORTED)
        if "wallIndex" in args:
            # revision binds the exact ordered restriction list. Only translations are allowed.
            idx = args["wallIndex"]
            view = fresh["scene"]
            if args["kind"] != "wall" or type(idx) is not int or not 0 <= idx < len(view["walls"]):
                raise Refused(UNSUPPORTED)
            slot = len(view["restricted"]) + idx
            old = existing[slot]
            if old[0] != 1 or any(new[i] - old[i] != new[i + 2] - old[i + 2] for i in (1, 2)):
                raise Refused(UNSUPPORTED)
            payload = existing.copy()
            payload[slot] = new
        else:
            payload = [*existing, new]
        await self.api.status.refresh()
        if self.api.status.current_map != self.floor or self.api.status.state not in (3, 8, 100):
            raise Refused(NO_MAP)
        self.rooms, self.floor = [], None
        # The command is sent once. A missing acknowledgement must never replay it.
        await self.api.command.send(Cmd.SAVE_MAP, params=payload)
        for delay in (0.6, 1.2):
            await asyncio.sleep(delay)
            current = await self.fetch_map()
            if current["floor"] != args["floor"]:
                break
            if sorted(map(shape_key, restrictions(current["scene"]))) == sorted(map(shape_key, payload)):
                return {"ok": True}
        raise Refused(NO_MAP)

    async def target(self, args):
        # Re-read the selected floor immediately before moving. No fallback or automatic retry.
        floor, expected = args.get("floor"), args.get("revision")
        kind, coords = args.get("kind"), args.get("coords")
        if (not expected or type(floor) is not int or self.floor != floor
                or kind not in ("goto", "clean") or not isinstance(coords, list)
                or len(coords) != (2 if kind == "goto" else 4)
                or any(type(v) is not int for v in coords)):
            raise Refused(UNSUPPORTED)
        fresh = await self.fetch_map()
        view = fresh["scene"]
        status = self.api.status
        if (fresh["floor"] != floor or fresh["revision"] != expected
                or status.state not in (3, 8, 100) or status.error_code != 0
                or any(not 0 <= v < view["width" if i % 2 == 0 else "height"]
                       for i, v in enumerate(coords))):
            raise Refused(NO_MAP)
        x, y = coords[:2]
        a, b = coords[-2:]
        if kind == "clean" and (a - x < 10 or b - y < 10):
            raise Refused(UNSUPPORTED)
        if not any(k >= 0 and i <= (x+a)/2 < i+w and j <= (y+b)/2 < j+h
                   for i, j, w, h, k in view["blocks"]):
            raise Refused(NO_MAP)
        for shape in view["restricted"] + view["walls"] + view["dry"]:
            xx, yy = zip(*shape)
            if x <= max(xx) and a >= min(xx) and y <= max(yy) and b >= min(yy):
                raise Refused(NO_MAP)
        left, _, _, top = view["bounds"]
        values = [left + x*50, top - b*50, left + a*50, top - y*50]
        if not all(0 <= v <= 65535 for v in values):
            raise Refused(NO_MAP)
        self.last = None
        if kind == "goto":
            await self.api.command.send(Cmd.APP_GOTO_TARGET, values[:2])
        else:
            await self.api.command.send(Cmd.APP_ZONED_CLEAN, [[*values, 1]])
        return {"ok": True}

    async def request(self, req):
        if req.get("unit") != self.unit:
            raise Refused(EXPIRED)
        op, rooms, value = req.get("op"), req.get("rooms", []), req.get("value", 0)
        if (
            not isinstance(rooms, list)
            or type(value) is not int
            or (rooms and op != "start")
            or (value and op not in ("fan", "water", *OPTIONS))
        ):
            raise Refused(UNSUPPORTED)
        if op in ("poll", "refresh"):
            return await self.read(op == "refresh")
        if op in OPTIONS:
            return await self.set_option(op, value)
        if op == "rrTarget":
            return await self.target(req.get("args", {}))
        if op == "rrFloors":
            return await self.floors()
        if op == "rrFloor":
            return await self.select_floor(req.get("args", {}))
        if op == "rrBarrier":
            return await self.add_barrier(req.get("args", {}))
        if op == "rrHistory":
            return await v1_history(self.api.clean_summary)
        if op == "rrDock":
            return await v1_dock(self.api)
        if op == "rrSetDock":
            await self.api.status.refresh()
            if self.api.status.state not in (3, 8, 100):
                raise Refused(UNSUPPORTED)
            return await v1_dock(self.api, req.get("args", {}))
        if op == "map":
            return await self.fetch_map()
        if rooms:
            ids = {r["id"] for r in self.rooms}
            if (
                len(rooms) > 31
                or not all(type(i) is int and i in ids for i in rooms)
                or len(set(rooms)) != len(rooms)
            ):
                raise Refused(NO_MAP)
            await self.api.status.refresh()
            if self.floor is None or self.floor != self.api.status.current_map:
                self.rooms = []
                raise Refused(NO_MAP)
            await self.api.rooms.refresh()
            if not set(rooms) <= {r.segment_id for r in self.api.rooms.rooms or []}:
                raise Refused(NO_MAP)
            await self.api.rooms.clean_segments(rooms)
        elif op in COMMANDS:
            await self.api.command.send(COMMANDS[op])
        elif op in DOCK:
            trait, method = DOCK[op]
            obj = getattr(self.api, trait, None)
            if obj is None:
                raise Refused(UNSUPPORTED)
            await self.api.status.refresh()
            state = int(self.api.status.state)
            if state not in ((23, 25) if op == "stopWash" else (8, 100)):
                raise Refused(UNSUPPORTED)
            await getattr(obj, method)()
        elif op in ("fan", "water"):
            code = settings(self.api.status)[op].get(value)
            if code is None:
                raise Refused(UNSUPPORTED)
            await self.api.command.send(
                Cmd.SET_CUSTOM_MODE if op == "fan" else Cmd.SET_WATER_BOX_CUSTOM_MODE, [code]
            )
        else:
            raise Refused(UNSUPPORTED)
        self.last = None
        return {"ok": True}


async def line(stream):
    value = json.loads(await asyncio.to_thread(stream.readline))
    if not isinstance(value, dict):
        raise Refused(EXPIRED)
    return value


async def run(req, stream, emit, http):
    saved = req.get("resume")
    email = (saved or req).get("account", "").strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email) > 254:
        raise Refused(INVALID)
    client = RoborockApiClient(username=email, session=http)
    if saved:
        user = UserData.from_dict(saved["session"])
    else:
        async with asyncio.timeout(45):
            await client.request_code_v4()
        emit(provider="roborock", codeSent=True)
        challenge = await line(stream)
        code = challenge.pop("code", "")
        if challenge.get("op") != "verify" or not re.fullmatch(r"[0-9]{4,10}", code):
            raise Refused(CODE)
        async with asyncio.timeout(45):
            user = await client.code_login_v4(code)
        del code
    async with asyncio.timeout(30):
        home = await client.get_home_data_v3(user)
    devices = choices(home)
    if saved:
        index = next(
            (
                i
                for i, (d, p) in enumerate(devices)
                if unit_id(d) == req["unit"] and p.model == saved["model"]
            ),
            -1,
        )
        save = False
    else:
        emit(
            provider="roborock",
            devices=[
                {
                    "name": str(d.name or p.name)[:80],
                    "model": p.model,
                    "supported": supported(d, p),
                    "protocol": "B01" if d.pv == DeviceVersion.B01 else "V1",
                }
                for d, p in devices
            ],
        )
        selection = await line(stream)
        if selection.get("op") != "select":
            raise Refused(EXPIRED)
        index, save = selection.get("index"), selection.get("save") is True
    if type(index) is not int or not 0 <= index < len(devices):
        raise Refused(EXPIRED)
    device, product = devices[index]
    if not supported(device, product):
        raise Refused(UNSUPPORTED)
    # Scope discovery before connecting: no connections to other devices on this account.
    cache = InMemoryCache()
    subset = replace(
        home,
        devices=[d for d in (home.devices or []) if d.duid == device.duid],
        received_devices=[d for d in (home.received_devices or []) if d.duid == device.duid],
    )
    await cache.set(CacheData(home_data=subset))
    manager = await create_device_manager(
        UserParams(username=email, user_data=user), cache=cache, session=http
    )
    try:
        dev = await manager.get_device(device.duid)
        if not dev or dev.product.model != product.model or dev.device_info.duid != device.duid:
            raise Refused(UNSUPPORTED)
        ready = asyncio.Event()
        dev.add_ready_callback(lambda _: ready.set())
        await asyncio.wait_for(ready.wait(), timeout=20)
        kind = family(device, product)
        if kind == "V1":
            if not dev.v1_properties:
                raise Refused(UNSUPPORTED)
            robot = Robot(dev)
        else:
            robot = B01Robot(dev, unit_id(device), kind)
        status = await robot.read()
        if save:
            status["_renew"] = {
                "account": email,
                "session": user.as_dict(exclude={"nickname", "avatarurl"}),
            }
        emit(**status)
        del status
        while raw := await asyncio.to_thread(stream.readline):
            try:
                async with asyncio.timeout(45):
                    reply = await robot.request(json.loads(raw))
                emit(**reply)
            except Exception as error:  # noqa: BLE001 - never forward raw cloud errors to the UI
                emit(error=message(error))
    finally:
        await manager.close()


async def main(req, stream, emit):
    async def marker(*args):
        print("BC_REQUEST", file=sys.stderr, flush=True)

    trace = aiohttp.TraceConfig()
    trace.on_request_start.append(marker)
    # The packaged MQTT client also uses the default OpenSSL trust store.
    os.environ.setdefault("SSL_CERT_FILE", certifi.where())
    tls = ssl.create_default_context(cafile=certifi.where())
    async with aiohttp.ClientSession(
        trace_configs=[trace],
        connector=aiohttp.TCPConnector(ssl=tls),
        timeout=aiohttp.ClientTimeout(total=18),
    ) as http:
        await run(req, stream, emit, http)


def serve(req, stream, emit):
    try:
        factory = asyncio.SelectorEventLoop if sys.platform == "win32" else None
        asyncio.run(main(req, stream, emit), loop_factory=factory)
    except Exception as error:  # noqa: BLE001 - keep credentials and provider errors inside the worker
        emit(error=message(error))
