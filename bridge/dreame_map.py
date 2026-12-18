"""Authenticated Dreamehome map reads. Frame layout based on Tasshack/dreame-vacuum
(map.py, const.py DEVICE_INFO, MIT). Only rendered geometry leaves the worker.
"""

import base64
import hashlib
import json
import re
import struct
import zlib
from dataclasses import replace
from urllib.parse import urlsplit

import certifi
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from dreame_api import EXPIRED, Failure, S
from xiaomi_vacuum_sdk.map.dreame_map_decoder import DreameMapDecoder
from xiaomi_vacuum_sdk.map.map_point import MapPoint

NO_MAP = "Нет актуальной карты Dreamehome. Сохраните карту в Dreamehome и обновите её."
CHANGED = "Карта или комнаты изменились. Обновите карту и выберите комнаты заново."
LIMIT = 8 * 1024 * 1024
HEADER = struct.Struct("<hhBhhhhhhhhhhh")
# DEVICE_INFO entries 0, 4 and 5. Original D9 Max and L10s Ultra frames use plain zlib.
IV = b"NRwnBj5FsNPgBNbT"
MAP_IV = {"d9": b'3F0ji4ufBMaH1ThM', "d9plain": None, "gen5": IV, "l10": b"FmnfaI2pbem0k75t", "l10s": None}
# Map frame formats from the same DEVICE_INFO table. A matching decoder
# alone does not establish support for room cleaning or station commands.
MAP_IV.update({
    "plain": None,
    "v4": MAP_IV["l10"],
    "v5": IV,
    "v1": b'4sCv3Q2BtbWVBIB2',
    "v9": b'nf3Zi2Mq8jD5AAOm',
    "v10": b'ojxGnogHfVuefVfx',
})



def fetch_object(api, name):
    if not isinstance(name, str) or not 0 < len(name) <= 2048:
        raise Failure(NO_MAP)
    obj, _, key = name.partition(",")
    url = api.call(
        "/".join(S[k] for k in (18, 34, 48)),
        {"did": api.did, S[30]: api.model, S[35]: obj, S[16]: api.region},
    )
    if isinstance(url, dict):
        url = url.get("url")
    parsed = urlsplit(url)
    hosts = (
        ".trouver-tech.com" if getattr(api, "trouver", False) is True else ".mova-tech.com" if getattr(api, "mova", False) is True else ".dreame.tech",
        ".amazonaws.com",
        ".amazonaws.com.cn",
        ".aliyuncs.com",
        ".cloudfront.net",
        ".myqcloud.com",
        *(() if getattr(api, "mova", False) is True or getattr(api, "trouver", False) is True else (".dreamehome.com",)),
    )
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not parsed.hostname.endswith(hosts)
        or parsed.username is not None
        or parsed.port not in (443, None)
    ):
        raise Failure(NO_MAP)
    # No account headers on signed storage links. Do not follow redirects.
    with api.http.get(
        url, timeout=(5, 10), verify=certifi.where(), allow_redirects=False, stream=True
    ) as response:
        if response.status_code != 200:
            raise Failure(NO_MAP)
        blob = response.raw.read(LIMIT + 1, decode_content=True)
        if not blob or len(blob) > LIMIT:
            raise Failure(NO_MAP)
    text = blob.decode("utf-8").strip()
    return text + ("," + key if key and "," not in text else "")


def unpack(text, iv=IV):
    if not isinstance(text, str) or len(text) > LIMIT:
        raise Failure(NO_MAP)
    encoded, _, key = text.strip().partition(",")
    compressed = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
    if key and iv:
        aes = algorithms.AES(hashlib.sha256(key.encode()).hexdigest()[:32].encode())
        decoder = Cipher(aes, modes.CBC(iv)).decryptor()
        compressed = decoder.update(compressed) + decoder.finalize()
    inflater = zlib.decompressobj()
    raw = inflater.decompress(compressed, LIMIT + 1)
    if not inflater.eof or not HEADER.size <= len(raw) <= LIMIT:
        raise Failure(NO_MAP)
    head = HEADER.unpack_from(raw)
    width, height = head[10:12]
    end = HEADER.size + width * height
    if (
        head[2] != ord("I")
        or not 0 < head[9] <= 1000
        or min(width, height) <= 0
        or max(width, height) > 1024
        or width * height > 600000
        or len(raw) < end
    ):
        raise Failure(NO_MAP)
    meta = json.loads(raw[end:].rstrip(b"\0") or b"{}")
    if not isinstance(meta, dict):
        raise Failure(NO_MAP)
    return head, raw[HEADER.size : end], meta


def normalize(pixel, kind):
    if kind == "v3":
        segment = pixel & 31
        if not segment:
            return 0
        if pixel & 96:
            return 128
        return 62 if segment == 31 else segment
    if kind == "frame":
        segment = pixel >> 2
        if segment == 63 or pixel == 2:
            return 128
        if pixel and segment in (0, 61, 62):
            return 62
        return segment
    if kind == "unsegmented":
        return (0, 62, 128, 62)[pixel & 3]
    return pixel


def decode(text, iv=IV):
    head, grid, meta = unpack(text, iv)
    live = head
    trace = meta.get("tr")
    if meta.get("rism") and not meta.get("fsm"):
        # A live frame often carries the segmented floor in a nested saved map.
        head, grid, saved = unpack(meta["rism"], iv)
        meta = {**saved, **{k: meta[k] for k in ("seg_inf", "vw") if meta.get(k)}}
    kind = (
        "v3"
        if any(k in meta for k in ("saveMapId", "cover", "curtain", "diff"))
        else "frame"
        if meta.get("fsm")
        else "unsegmented"
        if meta.get("ris") in (0, 1, 2)
        else "saved"
    )
    grid = grid.translate(bytes(normalize(i, kind) for i in range(256)))
    # Reuse the same decoder, geometry projection and palette as Xiaomi's Dreame frames.
    header = list(head)
    header[3:6] = live[3:6]
    if live[6:8] != (32767, 32767):
        header[6:9] = live[6:9]
    trailer = json.dumps({k: meta.get(k) for k in ("seg_inf", "vw")}).encode()
    blob = base64.b64encode(zlib.compress(HEADER.pack(*header) + grid + trailer))
    data = DreameMapDecoder().decode(blob)
    path = []
    x = y = 0
    if isinstance(trace, str):
        for op, a, b in re.findall(r"([MWSLl])(-?\d{1,6}),(-?\d{1,6})", trace[:500000])[:24000]:
            x, y = (x + int(a), y + int(b)) if op == "L" else (int(a), int(b))
            if abs(x) <= 100000 and abs(y) <= 100000:
                path.append(MapPoint(x, y, travel=op == "M"))
    ids = sorted(v - 2 for v in set(data.pixels) if 3 <= v <= 63)
    names = {s.id: "".join(c for c in s.name if c.isprintable())[:64] for s in data.segments}
    rooms = [{"id": i, "name": names.get(i) or ""} for i in ids]
    if not any(data.pixels):
        raise Failure(NO_MAP)
    return replace(data, path=tuple(path)), rooms, head[0]


def current(api, iv=IV):
    reply = api.send(
        "action",
        {
            "did": api.did,
            "siid": 6,
            "aiid": 1,
            "in": [{"piid": 2, "value": '{"req_type":1,"frame_type":"I","force_type":1}'}],
        },
    )
    if not isinstance(reply, dict) or reply.get("code") != 0:
        raise Failure(NO_MAP)
    fields = {p["piid"]: p["value"] for p in reply.get("out", []) if p.get("value")}
    name = fields.get(3)
    if not name and fields.get(1):
        return decode(fields[1], iv)
    if not name and fields.get(13):
        fmt, _, value = fields[13].partition(",")
        if fmt == "0":
            return decode(value, iv)
        name = value
    if not name:
        # Some firmware acknowledges the frame request before publishing its
        # object name. Query only the chosen robot's authenticated map property.
        refs = api.call("/".join(S[k] for k in (18, 20, 36)), {"did": api.did, "keys": "6.3"})
        if not isinstance(refs, list) or not refs:
            raise Failure(NO_MAP)
        name = refs[0].get("value")
        if isinstance(name, list):
            name = name[0] if name else None
    return decode(fetch_object(api, name), iv)


def saved_floor(api, iv=IV):
    rows = api.send("get_properties", [{"did": "83", "siid": 6, "piid": 8}])
    value = next(r["value"] for r in rows if r.get("siid") == 6 and r.get("piid") == 8 and not r.get("code"))
    info = json.loads(value) if isinstance(value, str) else value
    if "mapstr" not in info:
        info = json.loads(fetch_object(api, info.get("object_name") or info.get("obj_name")))
    floors = info["mapstr"]
    # Do not silently select the first floor of a multi-floor home.
    floor = next((v for v in floors if "curr_id" in info and str(v["id"]) == str(info["curr_id"])), None)
    if floor is None and len(floors) == 1 and info.get("curr_id") is None:
        floor = floors[0]
    if not floor:
        raise Failure(NO_MAP)
    return decode(floor.get("map") or fetch_object(api, floor["rismobj"]), iv)


def read(api, layout="gen5"):
    candidate = None
    for request in (current, saved_floor):
        try:
            candidate = request(api, MAP_IV[layout])
            if candidate[1]:
                return candidate
        except Failure as err:
            if str(err) == EXPIRED:
                raise
        except (ValueError, KeyError, TypeError, IndexError, AttributeError, StopIteration, zlib.error):
            continue
    if candidate:
        return candidate
    raise Failure(NO_MAP)


def render(data, rooms):
    from cloud import geometry, image, render_data

    result = render_data(data)
    scene = geometry(result, "xiaomi.vacuum.c102gl")
    # The PNG has a border on all sides. Geometry stays in unpadded map cells.
    scene["pngPadding"] = result.coordinates.offset / result.coordinates.scale
    return {"png": image(result.png), "scene": scene, "rooms": rooms}
