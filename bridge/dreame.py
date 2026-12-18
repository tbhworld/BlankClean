"""One private pipe, one Dreamehome, TROUVER or MOVAhome session. Never send credentials to the WebView."""

import hashlib
import json
import re
import secrets
from pathlib import Path
from threading import Lock
from time import monotonic, sleep

import dreame_map
from dreame_api import EXPIRED, OFFLINE, Cloud, Failure
from xiaomi_vacuum_sdk.map.coordinate_system import CoordinateSystem

MODELS = json.loads(Path(__file__).with_name("dreame_models.json").read_text(encoding="utf-8"))
TROUVER_MODELS = json.loads(Path(__file__).with_name("trouver_models.json").read_text(encoding="utf-8"))
MOVA_MODELS = json.loads(Path(__file__).with_name("mova_models.json").read_text(encoding="utf-8"))
# Some MOVA vacuums are linked to Dreamehome. Never infer the account from the model prefix.
DREAME_CATALOG = {**MODELS, **MOVA_MODELS}
UNSUPPORTED = "Это устройство Dreamehome пока не поддерживается."
REJECTED = "Dreamehome не подтвердил команду. Проверьте состояние робота."
# Property and action IDs from Tasshack/dreame-vacuum, types.py (MIT).
FIELDS = {
    (2, 1): ("status", "0"),
    (2, 2): ("faults", "1"),
    (3, 1): ("battery", "2"),
    (4, 2): ("time", "6"),
    (4, 3): ("area", "7"),
    (4, 4): ("fan", "8"),
    (4, 23): ("mode", "27"),
    (28, 1): ("water", "191"),
    (4, 25): ("dock", "29"),
    (15, 5): ("dustState", "140"),
    (9, 2): ("brush", "120"),
    (10, 2): ("side", "122"),
    (11, 1): ("filter", "123"),
    (18, 1): ("mop", "145"),
    (20, 1): ("detergent", "150"),
    (4, 1): ("activity", "5"),
    (4, 7): ("task", "11"),
}
HOURS = {
    (9, 1): ("brushHours", "119"),
    (10, 1): ("sideHours", "121"),
    (11, 2): ("filterHours", "124"),
    (18, 2): ("mopHours", "146"),
    (20, 2): ("detergentHours", "151"),
}
# Keep regular reads within the 15-property limit. Probe optional controls
# separately so an unsupported property cannot break status or reconnection.
PREFERENCES = {(7, 1): ("volume", "91"), (4, 27): ("childLock", "31")}
MOISTURE = {"pad": (28, 1), "onboard": (4, 105)}
EXTRA = {k: FIELDS[k] for k in ((18, 1), (20, 1))}
PERIODIC = {**HOURS, **EXTRA, **PREFERENCES}
STATUS = {k: v for k, v in FIELDS.items() if k not in EXTRA}
# These profiles have no verified room, station or remote command layout.
BASIC = {(2, 1), (2, 2), (3, 1), (4, 2), (4, 3)}
D9 = ("d9plain", "d9")
D9_WATER = (4, 5)
D9_STATUS = {
    k: v for k, v in STATUS.items() if k not in {(4, 23), (4, 25), (28, 1), (15, 5)}
}
D9_STATUS[D9_WATER] = ("water", "9")
D9_COUNTERS = {k: v for k, v in HOURS.items() if k[0] in (9, 10, 11)}
BASIC_EXTRA = {**PREFERENCES, **D9_COUNTERS, **{k: FIELDS[k] for k in ((4, 4), (9, 2), (10, 2), (11, 1))}}
READS = {**FIELDS, **HOURS, **PREFERENCES, D9_WATER: ("water", "9"), (4, 105): ("water", "71")}
COUNTER_MAX = {
    "volume": 100,
    "childLock": 1,
    "battery": 100,
    "dock": 7,
    "dustState": 7,
    **{name.removesuffix("Hours"): 100 for name, _ in HOURS.values()},
    **{name: 20000 for name, _ in HOURS.values()},
}
MODES = {2: 1, 1: 2, 0: 3, 3: 4}  # low bits with mop lifting
WRITES = {"wetness": (28, 1), "fan": (4, 4), "mode": (4, 23), "water": (28, 1)}
WRITES.update({name: key for key, (name, _) in PREFERENCES.items()})
DOCK = {"wash": "2,1", "pauseWash": "1,0", "resumeWash": "1,1", "dry": "3,1", "stopDry": "3,0"}
ACTIONS = {"start": (2, 1), "resume": (2, 1), "pause": (2, 2), "stop": (4, 2), "home": (3, 1)}
STATES = {
    1: 4,
    2: 1,
    3: 5,
    4: 15,
    5: 6,
    6: 2,
    7: 17,
    8: 12,
    9: 7,
    10: 6,
    11: 10,
    12: 16,
    13: 9,
    14: 11,
    16: 12,
    17: 6,
    18: 6,
    21: 12,
    22: 12,
    23: 8,
    24: 2,
    25: 4,
    27: 4,
    28: 6,
    29: 1,
    30: 12,
    31: 6,
    32: 12,
    33: 12,
    34: 12,
    35: 12,
    36: 12,
    38: 4,
}


def paused_task(task, activity):
    return task in (6, 7, 8, 9, 12, 13, 14, 15) or (activity == 1 and task != 0)


def readings(rows, layout="gen5", moisture=None):
    out = {}
    task = activity = None
    if not isinstance(rows, list):
        return out
    for row in rows:
        if not isinstance(row, dict) or row.get("code", 0) != 0:
            continue
        key = (row.get("siid"), row.get("piid"))
        value = row.get("value")
        if not all(type(v) is int for v in key) or key not in READS:
            continue
        if key == (4, 27) and type(value) is bool:
            value = int(value)
        if type(value) is not int:
            continue
        if layout == "basic" and key not in BASIC and key not in BASIC_EXTRA and key != moisture:
            continue
        if layout in D9 and key not in D9_STATUS and key not in D9_COUNTERS and key not in PREFERENCES:
            continue
        if key in MOISTURE.values() and key != ((28, 1) if layout == "gen5" else moisture):
            continue
        if key == D9_WATER and layout not in D9:
            continue
        name = READS[key][0]
        if layout == "l10" and key[0] == 20:
            continue
        if name == "task":
            task = value
        elif name == "activity":
            activity = value
        elif name == "status":
            out[name] = STATES.get(value, 0)
        elif name == "faults" and 0 <= value <= 65535:
            out[name] = [value] if value else []
        elif name in ("time", "area") and 0 <= value <= 100000:
            out[name] = value * (60 if name == "time" else 100)
        elif name == "fan" and 0 <= value <= 3:
            out[name] = value + 1
        elif key == D9_WATER and 1 <= value <= 3:
            out[name] = value
        elif key in MOISTURE.values() and 1 <= value <= 32:
            out["wetness"] = value
            out[name] = 1 if value < 6 else 3 if value > 26 else 2
        elif name == "mode" and 0 <= value <= 0x7FFFFFFF:
            if layout == "gen5" or (value & 3) != 3:
                out[name] = MODES[value & 3]
            if layout != "gen5" and 1 <= value >> 16 <= 3:
                out["water"] = value >> 16
        elif 0 <= value <= COUNTER_MAX.get(name, -1):
            out[name] = value
    # Some firmwares report idle or the previous cleaning mode in 2.1 while a room
    # or zone task is paused. Prefer an explicit paused task over that stale value.
    if out.get("status") in (None, 1, 4, 5, 16, 17):
        if task == 0 and activity in (0, 17):
            out["status"] = 1
        elif paused_task(task, activity):
            out["status"] = 5
    return out


def unit_id(region, did, mova=False, trouver=False):
    return ("tr" if trouver else "mv" if mova else "dh") + hashlib.sha256(f"{region}:{did}".encode()).hexdigest()[:16]


class Robot:
    def __init__(self, api):
        self.api = api
        self.mova = getattr(api, "mova", False) is True
        self.trouver = getattr(api, "trouver", False) is True
        self.catalog = TROUVER_MODELS if self.trouver else MOVA_MODELS if self.mova else DREAME_CATALOG
        self.robots = []
        self.unit = None
        self.lock = Lock()
        self.pending = {}
        self.values = {}
        self.rooms = []
        self.floor = None
        self.frame = None
        self.armed_until = 0
        self.neutral_pending = False
        self.home_lock_until = 0
        self.optional = {}
        self.next_optional = 0
        self.dirty = False
        self.last = None

    @property
    def layout(self):
        profile = self.catalog.get(getattr(self.api, "model", None))
        if profile is None:
            raise Failure(UNSUPPORTED)
        return profile["layout"]

    @property
    def map_format(self):
        layout = self.layout
        return self.catalog[self.api.model].get("mapFormat", layout)

    @property
    def moisture(self):
        return MOISTURE.get(self.catalog[self.api.model].get("moisture"))

    def discover(self):
        choices = []
        for d in self.api.devices():
            if not isinstance(d, dict):
                continue
            model, did = d.get("model"), str(d.get("did") or "")
            if not isinstance(model, str):
                continue
            if not model.startswith(("dreame.vacuum.", "mova.vacuum.", "trouver.vacuum.")) or not re.fullmatch("[a-zA-Z0-9_-]{1,80}", did):
                continue
            self.robots.append((did, model))
            choices.append(
                {
                    "name": str(d.get("customName") or self.catalog.get(model, {}).get("name") or model)[:80],
                    "model": model,
                    "supported": model in self.catalog,
                }
            )
        return {"devices": choices}

    def changed(self, rows):
        with self.lock:
            values = readings(rows, self.layout, self.moisture)
            if not self.has_detergent:
                values.pop("detergent", None)
                values.pop("detergentHours", None)
            self.pending.update(values)

    @property
    def has_detergent(self):
        return self.layout not in (*D9, "l10", "basic") and self.catalog[self.api.model].get("detergent", True)

    def read(self, fields):
        layout = self.layout
        if fields is FIELDS:
            fields = D9_STATUS if layout in D9 else STATUS
            if layout == "basic":
                fields = {k: v for k, v in fields.items() if k in BASIC}
        params = [
            {"did": ref, "siid": s, "piid": p}
            for (s, p), (_, ref) in fields.items()
            if not ((layout != "gen5" and s == 28 and self.moisture != (s, p)) or (not self.has_detergent and s == 20))
        ]
        return readings(self.api.send("get_properties", params), layout, self.moisture)

    def read_optional(self):
        fields = PERIODIC
        if self.layout == "basic":
            fields = BASIC_EXTRA.copy()
            if self.moisture:
                fields[self.moisture] = READS[self.moisture]
        elif self.layout in D9:
            fields = {**D9_COUNTERS, **PREFERENCES}
        keys = {name for name, _ in fields.values()}
        if "water" in keys:
            keys.add("wetness")
        return {k: v for k, v in self.read(fields).items() if k in keys}

    def poll(self, force=False):
        active = self.values.get("status") in (4, 5, 6, 7, 12, 14, 16, 17) or self.values.get("dock")
        interval = (10 if active else 30) if self.api.subscribed else (6 if active else 15)
        if (
            force
            or self.dirty
            or self.last is None
            or monotonic() - self.last >= interval
        ):
            self.last = None
            with self.lock:
                self.pending.clear()
            fresh = self.read(FIELDS)
            if "status" not in fresh or "battery" not in fresh:
                raise Failure(OFFLINE)
            probe = self.layout == "basic" or "fan" in fresh or any(
                name.removesuffix("Hours") in fresh for name, _ in HOURS.values()
            )
            if force or (monotonic() >= self.next_optional and (probe or self.optional)):
                self.next_optional = monotonic() + 300
                try:
                    self.optional = self.read_optional()
                except Failure as err:
                    if str(err) == EXPIRED:
                        raise
                    self.optional = {}
                except (OSError, TypeError, ValueError, KeyError, AttributeError):
                    self.optional = {}
            fresh.update(self.optional)
            self.values = fresh
            self.dirty = False
            self.last = monotonic()
        with self.lock:
            self.values.update(self.pending)
            self.optional.update({k: v for k, v in self.pending.items() if k in self.optional})
            self.pending.clear()
        return {
            **self.values,
            "reported": list(self.values),
            "model": self.api.model,
            "unit": self.unit,
            "provider": "trouver" if self.trouver else "movahome" if self.mova else "dreamehome",
            "mqtt": self.api.subscribed,
            "rooms": self.rooms,
            "floor": self.floor,
            "cloud": False,
            "hasCloud": self.map_format in dreame_map.MAP_IV,
        }

    def map(self):
        data, rooms, floor = dreame_map.read(self.api, self.map_format)
        if self.layout == "basic":
            rooms = []  # Render geometry without exporting selectable room IDs.
        result = dreame_map.render(data, rooms)
        self.rooms, self.floor = rooms, floor
        stamp = secrets.randbits(32)
        result["scene"].update(stamp=stamp, floor=floor)
        self.frame = (stamp, monotonic(), self.grid(data))
        return {**result, "floor": floor}

    @staticmethod
    def grid(data):
        return data.origin_x, data.origin_y, data.width, data.height, data.resolution

    def position(self):
        # Skip PNG generation and geometry rebuild on intermediate live frames.
        if not self.frame:
            raise Failure(dreame_map.NO_MAP)
        data, _, floor = dreame_map.current(self.api, dreame_map.MAP_IV[self.map_format])
        if floor != self.floor or self.grid(data) != self.frame[2]:
            self.frame = None
            raise Failure(dreame_map.CHANGED)
        point = data.vacuum
        if not point:
            raise Failure(dreame_map.NO_MAP)
        x, y = CoordinateSystem.for_map(data, 1).to_image(point)
        if not (0 <= x < data.width and 0 <= y < data.height):
            raise Failure(dreame_map.NO_MAP)
        return {"stamp": self.frame[0], "bot": [x, y, point.angle]}

    def zone(self, stamp, area):
        if self.layout not in ("gen5", *D9) or not self.frame or type(stamp) is not int:
            raise Failure(dreame_map.CHANGED)
        token, loaded, grid = self.frame
        if stamp != token or monotonic() - loaded > 150:
            raise Failure(dreame_map.CHANGED)
        if not isinstance(area, list) or len(area) != 4 or any(type(n) is not int for n in area):
            raise Failure(UNSUPPORTED)
        x, y, right, top = area
        left, bottom, w, h, mm = grid
        if not (left <= x <= right - 500 and right <= left + (w - 1) * mm
                and bottom <= y <= top - 500 and top <= bottom + (h - 1) * mm):
            raise Failure(dreame_map.CHANGED)
        # Re-read the live floor. Never turn a failed zone request into a whole-home start.
        data, rooms, floor = dreame_map.current(self.api, dreame_map.MAP_IV[self.layout])
        if floor != self.floor or self.grid(data) != grid or rooms != self.rooms:
            raise Failure(dreame_map.CHANGED)
        a, b = (x - left) // mm, (right - left) // mm
        if not any(0 < pixel < 64 for row in range((y - bottom) // mm, (top - bottom) // mm + 1)
                   for pixel in data.pixels[row*w+a:row*w+b+1]):
            raise Failure(dreame_map.CHANGED)
        now = self.read(FIELDS)
        if (now.get("status") not in (1, 2, 9) or now.get("faults") or now.get("dock")
                or "fan" not in now or "water" not in now):
            raise Failure(REJECTED)
        self.frame = None  # consume the selection before issuing the non-idempotent action
        request = {"areas": [[*area, 1, now["fan"] - 1, now["water"]]]}
        return [{"piid": 1, "value": 19}, {"piid": 10, "value": json.dumps(request, separators=(",", ":"))}]

    def _motion(self, speed, turn):
        value = json.dumps({"spdv": speed, "spdw": turn, "audio": "false",
                            "random": secrets.randbelow(65535)}, separators=(",", ":"))
        reply = self.api.send("set_properties", [
            {"did": self.api.did, "siid": 4, "piid": 15, "value": value}
        ])
        if (not isinstance(reply, list) or len(reply) != 1 or reply[0].get("code") != 0
                or reply[0].get("siid", 4) != 4 or reply[0].get("piid", 15) != 15):
            raise Failure(REJECTED)

    def _neutral(self):
        # A neutral write is itself a remote-control command. Do not send an
        # extra one on exit after the final step already stopped successfully.
        if self.neutral_pending:
            self._motion(0, 0)
            self.neutral_pending = False

    def _control_state(self, fields, error):
        # Ask only for the guard fields. Never move on cached telemetry or
        # infer idle from activity when the robot omitted its actual state.
        rows = self.api.send("get_properties", [
            {"did": FIELDS[k][1], "siid": k[0], "piid": k[1]} for k in fields
        ])
        if not isinstance(rows, list):
            raise Failure(error)
        observed = {}
        for row in rows:
            if not isinstance(row, dict) or row.get("code", 0) != 0:
                continue
            key = row.get("siid"), row.get("piid")
            if key not in fields:
                continue
            if not all(type(v) is int for v in key) or key in observed or type(row.get("value")) is not int:
                raise Failure(error)
            observed[key] = row["value"]
        if observed.get((2, 2)) != 0 or observed.get((4, 25)) != 0:
            raise Failure(error)
        return observed

    def _check_home(self):
        # The robot plans its route. Only ask it to dock once, with a fresh
        # consistent state, never as a way to leave manual driving.
        self.last = None
        started = monotonic()
        if self.neutral_pending or started < self.home_lock_until:
            raise Failure("dock.wait")
        observed = self._control_state(((2, 1), (2, 2), (4, 1), (4, 25)), "dock.wait")
        if (monotonic() - started > 3 or observed.get((2, 1)) not in (1, 2, 3, 7, 12)
                or observed.get((4, 1)) not in (0, 1, 2, 4, 5, 17, 18, 19, 20)):
            raise Failure("dock.wait")
        self.home_lock_until = monotonic() + 15

    def remote(self, op):
        if not self.catalog[self.api.model].get("drive"):
            raise Failure(UNSUPPORTED)
        if op == "exit":
            self.armed_until = 0
            self.last = None
            self._neutral()
            return {"ok": True}
        if self.neutral_pending:
            raise Failure("remote.unconfirmed")
        deadline = self.armed_until
        self.armed_until = 0
        if op != "enter" and monotonic() >= deadline:
            raise Failure(UNSUPPORTED)
        issued = monotonic()
        current = self._control_state(((2, 1), (2, 2), (4, 25), (4, 1), (4, 7)), REJECTED)
        if monotonic() - issued > 2:
            raise Failure(OFFLINE)
        if (STATES.get(current.get((2, 1))) not in (1, 8)
                or paused_task(current.get((4, 7)), current.get((4, 1)))):
            raise Failure(REJECTED)
        if op != "enter":
            if monotonic() >= deadline:
                raise Failure(UNSUPPORTED)
            speed, turn = {"forward": (100, 0), "left": (0, 30), "right": (0, -30)}[op]
            # A hold can request another step only after this step and its stop have completed.
            self.last = None
            self.neutral_pending = True
            try:
                self._motion(speed, turn)
                sleep(0.25)
            finally:
                self._neutral()
        self.armed_until = monotonic() + 30
        return {"ok": True}

    def setting(self, op, value):
        minimum = 0 if op in ("childLock", "volume") else 1
        limit = {"wetness": 32, "water": 3, "volume": 100, "childLock": 1}.get(op, 4)
        if type(value) is not int or op not in self.values or not minimum <= value <= limit:
            raise Failure(UNSUPPORTED)
        if self.layout == "basic":
            if op not in ("fan", "volume", "childLock") and not (self.moisture and op in ("wetness", "water")):
                raise Failure(UNSUPPORTED)
        elif op == "wetness" and self.layout != "gen5":
            raise Failure(UNSUPPORTED)
        if self.layout in D9 and op == "mode":
            raise Failure(UNSUPPORTED)
        packed = self.layout in ("l10", "l10s")
        if packed and op == "mode" and value == 4:
            raise Failure(UNSUPPORTED)
        siid, piid = WRITES[op]
        boolean_lock = False
        if self.layout == "basic" or (siid, piid) in PREFERENCES:
            if op in ("water", "wetness"):
                siid, piid = self.moisture
            # A cached value or an MQTT update alone must never authorise a
            # write. Re-read just this property on the selected robot.
            key = (siid, piid)
            rows = self.api.send("get_properties", [{"siid": siid, "piid": piid, "did": READS[key][1]}])
            if not isinstance(rows, list) or len(rows) != 1 or op not in readings(rows, self.layout, self.moisture):
                raise Failure(UNSUPPORTED)
            boolean_lock = op == "childLock" and type(rows[0]["value"]) is bool
        if op == "mode" or (packed and op == "water"):
            # Other bytes store washing frequency and mop moisture. Read before modifying.
            rows = self.api.send("get_properties", [{"siid": 4, "piid": 23, "did": "27"}])
            if not isinstance(rows, list) or len(rows) != 1 or op not in readings(rows, self.layout):
                raise Failure(UNSUPPORTED)
            siid, piid = WRITES["mode"]
            raw = rows[0]["value"]
            if op == "water":
                raw = (raw & 0xFFFF) | (value << 16)
            else:
                raw = (raw & ~3) | (2, 1, 0, 3)[value - 1]
        elif op == "water" and self.layout in D9:
            siid, piid = D9_WATER
            raw = value
        elif op == "water":
            raw = (5, 16, 27)[value - 1]
        elif op in ("wetness", "childLock", "volume"):
            raw = bool(value) if boolean_lock else value
        else:
            raw = value - 1
        self.last = None
        reply = self.api.send(
            "set_properties", [{"did": self.api.did, "siid": siid, "piid": piid, "value": raw}]
        )
        if (
            not isinstance(reply, list)
            or len(reply) != 1
            or reply[0].get("code") != 0
            or reply[0].get("siid", siid) != siid
            or reply[0].get("piid", piid) != piid
        ):
            raise Failure(REJECTED)
        # A preset may contain several consecutive settings. Keep the acknowledged
        # level for room commands and force the next poll to verify the result.
        self.values[op] = value
        if (siid, piid) in MOISTURE.values():
            self.values.update(wetness=raw, water=1 if raw < 6 else 3 if raw > 26 else 2)
        if self.layout == "basic" or (siid, piid) in PREFERENCES:
            self.next_optional = 0
        self.last = monotonic()
        self.dirty = True
        return {"ok": True}

    def segments(self, ids):
        if (
            not isinstance(ids, list)
            or not ids
            or len(ids) > 61
            or any(type(i) is not int or not 1 <= i <= 61 for i in ids)
            or len(set(ids)) != len(ids)
            or not set(ids).issubset({r["id"] for r in self.rooms})
        ):
            raise Failure(dreame_map.CHANGED)
        _, rooms, floor = dreame_map.read(self.api, self.layout)
        if floor != self.floor or rooms != self.rooms:
            raise Failure(dreame_map.CHANGED)
        if "fan" not in self.values or "water" not in self.values:
            raise Failure(UNSUPPORTED)
        request = {"selects": [[i, 1, self.values["fan"] - 1, self.values["water"], 1] for i in ids]}
        return [{"piid": 1, "value": 18}, {"piid": 10, "value": json.dumps(request, separators=(",", ":"))}]

    def station(self, op):
        if self.layout in D9:
            raise Failure(UNSUPPORTED)
        status, dock = self.values.get("status"), self.values.get("dock")
        required = {"pauseWash": 1, "resumeWash": 4, "stopDry": 2}
        if op in required:
            if dock != required[op]:
                raise Failure(REJECTED)
        elif status not in (2, 9) or dock not in (None, 0) or self.values.get("dustState") == 1:
            raise Failure(REJECTED)
        if op == "dust":
            return 15, 1, []
        return 4, 4, [{"piid": 10, "value": DOCK[op]}]

    def request(self, req):
        op = req.get("op")
        if not self.unit:
            index = req.get("index")
            if op != "select" or type(index) is not int or not 0 <= index < len(self.robots):
                raise Failure(UNSUPPORTED)
            did, model = self.robots[index]
            if model not in self.catalog:
                raise Failure(UNSUPPORTED)
            self.api.select(did, model)
            self.unit = unit_id(self.api.region, did, self.mova, self.trouver)
            self.robots.clear()
            self.api.subscribe(self.changed)
            return self.poll()
        if req.get("unit") != self.unit:
            raise Failure(UNSUPPORTED)
        if self.layout == "basic":
            if req.get("rooms") or op not in (*ACTIONS, "poll", "refresh", "map", "pose", *WRITES):
                raise Failure(UNSUPPORTED)
            if op in ("map", "pose") and self.map_format not in dreame_map.MAP_IV:
                raise Failure(UNSUPPORTED)
        if op in ("enter", "forward", "left", "right", "exit"):
            return self.remote(op)
        if op in ("poll", "refresh"):
            return self.poll(op == "refresh")
        if op == "pose":
            return self.position()
        if monotonic() < self.armed_until:
            raise Failure(UNSUPPORTED)
        if self.neutral_pending and op != "stop":
            raise Failure("remote.unconfirmed")
        if op == "map":
            return self.map()
        if self.last is None:
            raise Failure(UNSUPPORTED)
        ids = req.get("rooms", [])
        if ids and op != "start":
            raise Failure(UNSUPPORTED)
        if op in WRITES:
            return self.setting(op, req.get("value"))
        if not isinstance(ids, list):
            raise Failure(UNSUPPORTED)
        if op == "zone":
            siid, aiid, payload = 4, 1, self.zone(req.get("stamp"), req.get("area"))
        elif op == "start" and ids:
            siid, aiid, payload = 4, 1, self.segments(ids)
        elif op in DOCK or op == "dust":
            siid, aiid, payload = self.station(op)
        elif op in ACTIONS:
            if op == "home" and self.catalog[self.api.model].get("drive"):
                self._check_home()
            siid, aiid = ACTIONS[op]
            payload = []
        else:
            raise Failure(UNSUPPORTED)
        self.last = None  # force a read even when the acknowledgement is lost
        result = self.api.send("action", {"did": self.api.did, "siid": siid, "aiid": aiid, "in": payload})
        if not isinstance(result, dict) or result.get("code") != 0:
            raise Failure(REJECTED)
        return {"ok": True}


def serve(req, http, stream, output):
    mova = req.get("op") == "mova"
    trouver = req.get("op") == "trouver"

    def error(message):
        output(error=message.replace("Dreamehome", "TROUVER" if trouver else "MOVAhome") if mova or trouver else message)

    api = None
    try:
        saved = req.pop("resume", None)
        if saved is not None:
            api = Cloud.resume(http, saved, mova=mova, **({"trouver": True} if trouver else {}))
            # A refresh token may be single-use. Persist its replacement before
            # device discovery, even when the robot is currently offline.
            api.renewed = lambda: output(_renew=api.session_record())
            api.login()
        else:
            account = req.pop("account", "").strip()
            api = Cloud(http, req.get("region"), account, mova=mova, **({"trouver": True} if trouver else {}))
            api.login(account, req.pop("password", ""))
            del account
        robot = Robot(api)
        choices = robot.discover()
        if saved is not None:
            index = next(
                (
                    i
                    for i, (did, model) in enumerate(robot.robots)
                    if unit_id(api.region, did, mova, trouver) == req["unit"] and model == saved["model"]
                ),
                None,
            )
            output(**robot.request({"op": "select", "index": index}))
        else:
            output(**choices)
        for line in stream:
            try:
                cmd = json.loads(line)
                result = robot.request(cmd)
                if cmd.get("op") == "select" and cmd.get("save") is True:
                    result["_renew"] = api.session_record()
                    api.renewed = lambda: output(_renew=api.session_record())
                output(**result)
            except Failure as err:
                error(str(err))
            except Exception:  # noqa: BLE001 - never expose raw provider errors to the WebView
                error(OFFLINE)
    except Failure as err:
        error(str(err))
    except Exception:  # noqa: BLE001 - never expose raw provider errors to the WebView
        error(OFFLINE)
    finally:
        if api:
            api.close()
