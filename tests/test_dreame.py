"""Offline transcript tests. Neither DNS nor a real robot is required."""

import base64
import hashlib
import io
import json
import ssl
import struct
import unittest
import zlib
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, patch

import dreame
import dreame_map
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from dreame_api import EXPIRED, LOGIN, OFFLINE, Cloud, Failure, S

MODEL = "dreame.vacuum.r502ka"
DID = "dev42"
INFO = {"did": DID, "model": MODEL, "masterUid": "owner", "bindDomain": "node.eu.iot.dreame.tech:8883"}
AUTH = {
    "uid": "user",
    S[13]: "access",
    S[14]: "renew",
    S[15]: 3600,
    "region": "eu",
    "country": "FR",
    "lang": "fr",
}
ROWS = [{"siid": s, "piid": p, "value": v, "code": 0} for (s, p), v in zip(dreame.FIELDS, [12, 0, 62, 3, 5])]


READY = [dict(ROWS[0], value=2), ROWS[1], {"siid": 4, "piid": 1, "value": 0}, {"siid": 4, "piid": 25, "value": 0}]


def ok(data):
    return {"code": 0, "data": data}


def response(data):
    return SimpleNamespace(status_code=200, json=lambda: data)


class Protocol(unittest.TestCase):
    def setUp(self):
        self.http = Mock()
        self.api = Cloud(self.http, "eu", "test@example.invalid")
        self.robot = dreame.Robot(self.api)
        self.client = Mock()
        mock = patch("dreame_api.mqtt.Client", return_value=self.client)
        mock.start()
        self.addCleanup(mock.stop)

    def transcript(self, *extra):
        records = [dict(INFO, customName="Hall"), dict(INFO, model="dreame.vacuum.r5039x")]
        self.http.post.side_effect = [
            response(data)
            for data in (AUTH, ok({"page": {"records": records}}), ok(INFO), ok({"result": ROWS}), *extra)
        ]
        self.api.login("test@example.invalid", "synthetic-password")
        choices = self.robot.discover()
        self.assertNotIn(DID, json.dumps(choices))
        self.assertEqual([True, False], [d["supported"] for d in choices["devices"]])
        return self.robot.request({"op": "select", "index": 0})

    def test_login_mqtt_action_fallback(self):
        d = self.transcript(ok({"result": {"code": 0}}), ok({"result": ROWS}))
        self.assertEqual([d[k] for k in ("status", "battery", "time", "area")], [16, 62, 180, 500])
        self.assertNotIn(DID, json.dumps(d))
        self.assertNotIn("access", json.dumps(d))
        context = self.client.tls_set_context.call_args.args[0]
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        for args in self.http.post.call_args_list:
            self.assertTrue(args.args[0].startswith("https://eu.iot.dreame.tech:"))
            self.assertTrue(args.kwargs["verify"])
            self.assertFalse(args.kwargs["allow_redirects"])
        self.assertNotIn("synthetic-password", str(self.http.post.call_args_list))
        code = SimpleNamespace(is_failure=False)
        self.client.on_connect(self.client, None, None, code, None)
        self.client.on_subscribe(self.client, None, 1, [code], None)
        topic = self.client.subscribe.call_args.args[0][0][0]

        def message(topic, did):
            event = {"method": "properties_changed", "did": did, "params": [dict(ROWS[0], value=3)]}
            self.client.on_message(
                None,
                None,
                SimpleNamespace(topic=topic, retain=False, payload=json.dumps({"data": event}).encode()),
            )

        poll = {"op": "poll", "unit": d["unit"]}
        message(topic + "other", DID)
        message(topic, "other")
        self.assertEqual(self.robot.request(poll)["status"], 16)
        message(topic, DID)
        fresh = self.robot.request(poll)
        self.assertTrue(fresh["mqtt"])
        self.assertEqual(fresh["status"], 5)
        self.assertEqual(self.http.post.call_count, 4)
        self.client.on_disconnect()
        self.robot.request(dict(poll, op="resume"))
        rpc = json.loads(self.http.post.call_args.kwargs["data"])["data"]
        self.assertEqual(rpc["method"], "action")
        self.assertEqual(rpc["params"], {"did": DID, "siid": 2, "aiid": 1, "in": []})
        self.assertFalse(self.robot.request(poll)["mqtt"])
        self.assertEqual(self.http.post.call_count, 6)

    def test_reject_stale_unknown_or_failed_commands_without_replay(self):
        d = self.transcript(ok({"result": {"code": -1}}))
        for op, unit in (
            ("home", "wrong"),
            ("locate", d["unit"]),
            ("select", d["unit"]),
            ("home", d["unit"]),
            ("start", d["unit"]),
        ):
            with self.assertRaises(Failure):
                self.robot.request({"op": op, "unit": unit})
        self.assertEqual(self.http.post.call_count, 5)

    def test_profiles_and_invalid_session(self):
        self.assertEqual(len(dreame.MODELS), 560)
        self.assertNotIn("dreame.vacuum.r5039x", dreame.MODELS)
        self.robot.robots = [(DID, "dreame.vacuum.r5039x")]
        for index in (0, -1, True, 4):
            with self.assertRaises(Failure):
                self.robot.request({"op": "select", "index": index})
        results = []
        req = {"account": "fake", "password": "no", "region": "../invalid"}
        dreame.serve(req, self.http, io.StringIO(), lambda **r: results.append(r))
        self.http.post.assert_not_called()
        self.http.post.side_effect = ValueError("private account data")
        dreame.serve(
            dict(req, account="fake", region="eu"), self.http, io.StringIO(), lambda **r: results.append(r)
        )
        self.assertEqual(results, [{"error": LOGIN}, {"error": OFFLINE}])

    def test_refresh_and_foreign_host(self):
        self.http.post.side_effect = [
            response(AUTH),
            response(AUTH),
            response(ok(dict(INFO, bindDomain="outside.invalid:1234"))),
        ]
        self.api.login("fake", "pass")
        self.api.expires = 0
        with self.assertRaises(Failure):
            self.api.select(DID, MODEL)
        self.assertEqual(self.http.post.call_args_list[1].kwargs["data"], S[77] + "renew")
        self.client.connect_async.assert_not_called()

    def test_access_token_rejected_renew_before_poll_without_replaying(self):
        d = self.transcript()
        self.http.post.side_effect = [
            SimpleNamespace(status_code=401),
            response({**AUTH, S[14]: "replacement"}),
            response(ok({"result": ROWS})),
        ]
        with self.assertRaises(Failure):
            self.robot.request({"unit": d["unit"], "op": "start"})
        self.assertEqual(self.http.post.call_count, 5)
        self.robot.request({"unit": d["unit"], "op": "poll"})
        self.assertEqual(self.http.post.call_count, 7)
        self.assertEqual(self.api.session_record()["refresh"], "replacement")
        self.assertEqual(
            json.loads(self.http.post.call_args.kwargs["data"])["data"]["method"], "get_properties"
        )

    def test_pipe_from_sign_in_to_all_commands_and_disconnect(self):
        unit = "dh" + hashlib.sha256(f"eu:{DID}".encode()).hexdigest()[:16]
        records = [dict(INFO, customName="Hall")]
        sequence = [AUTH, ok({"page": {"records": records}}), ok(INFO), ok({"result": ROWS})]
        commands = [{"op": "select", "index": 0}]
        expected = {"start": (2, 1), "pause": (2, 2), "resume": (2, 1), "stop": (4, 2), "home": (3, 1)}
        for action in expected:
            if action == "home":
                sequence.append(ok({"result": READY}))
            commands.extend([{"op": action, "unit": unit}, {"op": "poll", "unit": unit}])
            sequence.extend([ok({"result": {"code": 0}}), ok({"result": ROWS})])
        self.http.post.side_effect = [response(data) for data in sequence]
        results = []
        req = {"op": "dreame", "account": "fake", "password": "no", "region": "eu"}
        stream = io.StringIO("".join(json.dumps(cmd) + "\n" for cmd in commands))
        dreame.serve(req, self.http, stream, lambda **r: results.append(r))
        self.assertEqual(len(results), len(commands) + 1)
        self.assertTrue(all("error" not in r for r in results))
        self.assertNotIn("password", req)
        self.assertEqual(results[1]["unit"], unit)
        self.assertEqual(results[2::2], [{"ok": True}] * 5)
        packets = [json.loads(c.kwargs["data"])["data"] for c in self.http.post.call_args_list[4:]]
        sent = [p["params"] for p in packets if p["method"] == "action"]
        self.assertEqual([(p["siid"], p["aiid"]) for p in sent], list(expected.values()))
        self.client.disconnect.assert_called_once()
        self.http.close.assert_called_once()

    def test_remember_rotate_rediscover_and_reject_wrong_unit(self):
        def simulate(req, sequence, commands=()):
            self.http.post.side_effect = [response(data) for data in sequence]
            results = []
            dreame.serve(
                req,
                self.http,
                io.StringIO("".join(json.dumps(c) + "\n" for c in commands)),
                lambda **r: results.append(r),
            )
            return results

        other = dict(INFO, did="another")
        tail = [ok(INFO), ok({"result": ROWS})]
        results = simulate(
            {"account": "example", "password": "synthetic", "region": "eu"},
            [AUTH, ok({"page": {"records": [other, INFO]}}), *tail],
            [{"op": "select", "index": 1, "save": True}],
        )
        self.assertNotIn("_renew", results[0])
        unit = results[1]["unit"]
        saved = results[1]["_renew"]
        self.assertEqual(set(saved), {"region", "tag", "refresh"})
        self.assertNotIn("example", str(saved))
        rotated = {**AUTH, S[14]: "new-token"}
        req = {"unit": unit, "resume": dict(saved, model=MODEL)}
        after = simulate(req.copy(), [rotated, ok({"page": {"records": [INFO, other]}}), *tail])
        self.assertEqual(after[0]["_renew"]["refresh"], "new-token")
        self.assertEqual(after[1]["unit"], unit)
        self.assertNotIn("_renew", after[1])
        self.assertEqual(self.http.post.call_args_list[-4].kwargs["data"], S[77] + "renew")
        after = simulate(req.copy(), [rotated, ok({"page": {"records": [other]}})])
        self.assertEqual(after[-1], {"error": dreame.UNSUPPORTED})
        self.assertEqual(simulate(req.copy(), [{}])[-1], {"error": EXPIRED})

    def test_invalid_or_missing_readings(self):
        self.assertEqual(dreame.readings([dict(ROWS[0], code=4), dict(ROWS[2], value=123), None]), {})
        self.assertEqual(dreame.readings([dict(ROWS[1], value=15)]), {"faults": [15]})
        self.api.model = MODEL
        self.api.send = Mock(return_value=[ROWS[0]])
        with self.assertRaises(Failure):
            self.robot.poll()


def frame(pixels, meta=None, key="", floor=34, kind=73, iv=dreame_map.IV):
    header = dreame_map.HEADER.pack(floor, 1, kind, 200, 150, 0, 100, 100, 0, 50, 20, 18, 0, 0)
    body = zlib.compress(header + pixels + json.dumps(meta or {}).encode())
    if key:
        aes = algorithms.AES(hashlib.sha256(key.encode()).hexdigest()[:32].encode())
        cipher = Cipher(aes, modes.CBC(iv)).encryptor()
        body = cipher.update(body + bytes(-len(body) % 16)) + cipher.finalize()
    return base64.urlsafe_b64encode(body).decode() + ("," + key if key else "")


def current(text, piid=1):
    return {"code": 0, "out": [{"piid": piid, "value": text}]}


class ExtendedControls(unittest.TestCase):
    def setUp(self):
        self.api = Mock(did=DID, model="dreame.vacuum.r2253b", region="eu", subscribed=True)
        self.robot = dreame.Robot(self.api)
        self.robot.unit = "selected"

    def request(self, op, **extra):
        return self.robot.request({"unit": "selected", "op": op, **extra})

    @staticmethod
    def row(key, value):
        return dict(siid=key[0], piid=key[1], value=value, code=0)

    def test_existing_catalog_and_view_only_map_formats(self):
        formats = {}
        for catalog, provider, count in (
            (dreame.MODELS, "dreamehome", 181),
            (dreame.MOVA_MODELS, "movahome", 17),
            (dreame.TROUVER_MODELS, "trouver", 4),
        ):
            basic = {k: v for k, v in catalog.items() if v["layout"] == "basic"}
            self.assertEqual(len(basic), count)
            for model, info in basic.items():
                api = Mock(did=DID, model=model, mova=provider == "movahome", trouver=provider == "trouver")
                robot = dreame.Robot(api)
                robot.unit = "selected"
                api.send.side_effect = [ROWS, [self.row((4, 4), 0), self.row((11, 1), 81)]]
                result = robot.poll()
                self.assertEqual((result["provider"], result["fan"], result["filter"]), (provider, 1, 81))
                self.assertTrue(result["hasCloud"])
                self.assertFalse(result["cloud"])
                for call in api.send.call_args_list:
                    self.assertEqual(call.args[0], "get_properties")
                    self.assertLessEqual(len(call.args[1]), 15)
                self.assertIn(robot.map_format, dreame_map.MAP_IV)
                formats[robot.map_format] = model, api, robot
        self.assertEqual(set(formats), {"plain", "v1", "v4", "v5", "v9", "v10"})
        for fmt, (model, api, robot) in formats.items():
            with self.subTest(model=model):
                iv = dreame_map.MAP_IV[fmt]
                live = current(frame(bytes([7] * 360), key="test" if iv else "", iv=iv))
                api.send.side_effect = [live, live]
                preview = robot.request({"unit": robot.unit, "op": "map"})
                self.assertTrue(preview["png"])
                self.assertEqual(preview["rooms"], [])
                pose = robot.request({"unit": robot.unit, "op": "pose"})
                self.assertEqual(preview["scene"]["stamp"], pose["stamp"])
                for op in ("start", "zone", "wash", "dust", "enter", "forward", "mode"):
                    with self.assertRaises(Failure):
                        robot.request({"op": op, "unit": robot.unit, "rooms": [7] if op == "start" else []})
                self.assertEqual(api.send.call_count, 4)

    def test_missing_optional_data_does_not_break_status_or_leave_stale_controls(self):
        readings = [self.row((4, 4), 1), self.row((9, 2), 87), self.row((9, 1), 215),
                    self.row((10, 2), 65), self.row((11, 1), 101), self.row((4, 27), 2),
                    self.row((7, 1), True), self.row((28, 1), 16)]
        self.api.send.side_effect = [ROWS, readings, ROWS, Failure(OFFLINE)]
        data = self.robot.poll()
        self.assertEqual((data["fan"], data["brush"], data["brushHours"], data["side"]), (2, 87, 215, 65))
        for name in ("filter", "childLock", "volume", "water", "wetness"):
            self.assertNotIn(name, data)
        self.robot.changed([self.row((4, 4), 3)])
        self.assertEqual(self.robot.poll()["fan"], 4)
        self.assertEqual(self.api.send.call_count, 2)
        data = self.request("refresh")
        self.assertEqual(data["battery"], 62)
        self.assertNotIn("fan", data)
        with self.assertRaises(Failure):
            self.request("fan", value=2)
        self.assertEqual(self.api.send.call_count, 4)

    def test_settings_require_confirmed_property_and_use_native_range(self):
        for key, op, old, target, raw in [
            ((4, 4), "fan", 1, 4, 3), ((7, 1), "volume", 80, 0, 0),
            ((4, 27), "childLock", 0, 1, 1),
        ]:
            row = self.row(key, old)
            self.api.send.side_effect = [ROWS, [row], [dict(row, code=-1)], [row], [{"code": 0}]]
            self.request("refresh")
            for value in (True, -1, 101, target):
                with self.assertRaises(Failure):
                    self.request(op, value=value)
            self.request(op, value=target)
            self.assertEqual(self.api.send.call_args.args,
                             ("set_properties", [dict(siid=key[0], piid=key[1], did=DID, value=raw)]))

    def test_precise_moisture_matches_model_and_property(self):
        for kind, key in dreame.MOISTURE.items():
            self.api.model = next(k for k, p in dreame.MODELS.items() if p.get("moisture") == kind)
            row = self.row(key, 17)
            other = self.row((4, 105) if kind == "pad" else (28, 1), 9)
            self.api.send.side_effect = [ROWS, [row, other], [other], [row], [{"code": 0}]]
            data = self.request("refresh")
            self.assertEqual((data["wetness"], data["water"]), (17, 2))
            for value in (0, 33, 23):
                with self.assertRaises(Failure):
                    self.request("wetness", value=value)
            self.request("wetness", value=23)
            self.assertEqual(self.api.send.call_args.args[1][0], dict(siid=key[0], piid=key[1], did=DID, value=23))

    def test_existing_layouts_allow_only_reported_settings_and_preserve_switch_type(self):
        switch = self.row((4, 27), False)
        for model in (MODEL, "dreame.vacuum.r2257o", "dreame.vacuum.p2259"):
            self.api.model = model
            self.api.send.side_effect = [ROWS, [switch], [switch], [{"code": 0}]]
            data = self.request("refresh")
            self.assertEqual(data["childLock"], 0)
            with self.assertRaises(Failure):
                self.request("volume", value=40)
            self.request("childLock", value=1)
            self.assertIs(self.api.send.call_args.args[1][0]["value"], True)

    def test_expired_optional_read_requires_login(self):
        self.api.send.side_effect = [ROWS, Failure(EXPIRED)]
        with self.assertRaises(Failure) as err:
            self.robot.poll()
        self.assertEqual(str(err.exception), EXPIRED)


class UltraProfiles(unittest.TestCase):
    def setUp(self):
        self.api = Mock(did=DID, model=MODEL, region="eu", subscribed=True)
        self.robot = dreame.Robot(self.api)
        self.robot.unit = "selected"
        self.robot.last = 0
        self.robot.values = {"fan": 3, "water": 2, "mode": 3, "status": 9, "dock": 0}
        self.saved = frame(bytes([2] * 180 + [7] * 180), {"seg_inf": {"2": {"name": "U3R1ZGlv"}}}, "map-key")
        self.live = frame(bytes([1] * 360), {"ris": 2, "tr": "M100,100L50,25", "rism": self.saved})

    def request(self, op, **extra):
        return self.robot.request({"unit": "selected", "op": op, **extra})

    def test_fine_wetness_requires_a_live_gen5_read(self):
        with self.assertRaises(dreame.Failure):
            self.request("wetness", value=21)
        self.robot.values.update(dreame.readings([{"siid": 28, "piid": 1, "value": 21}]))
        for value in (0, 33, True):
            with self.assertRaises(dreame.Failure):
                self.request("wetness", value=value)
        self.api.send.return_value = [{"code": 0}]
        self.request("wetness", value=30)
        self.assertEqual(self.robot.values["water"], 3)
        self.assertEqual(self.api.send.call_args.args[1][0]["value"], 30)

    def test_zone_stamp_bounds_fresh_floor_and_exact_payload(self):
        rows = [dict(ROWS[0], value=2), {"siid": 4, "piid": 4, "value": 2},
                {"siid": 28, "piid": 1, "value": 16}]
        self.api.send.side_effect = [current(self.live), current(self.live), rows, {"code": 0}]
        stamp = self.request("map")["scene"]["stamp"]
        area = [0, 0, 600, 500]
        for token, box in [(stamp + 1, area), (stamp, [1, 0, 400, 500]), (stamp, [-1, 0, 600, 600]),
                           (stamp, [0, 0, 600, 851]), (stamp, [False, 0, 600, 500])]:
            with self.assertRaises(Failure):
                self.request("zone", stamp=token, area=box)
        self.assertEqual(self.api.send.call_count, 1)
        self.request("zone", stamp=stamp, area=area)
        action = self.api.send.call_args.args[1]
        self.assertEqual((action["siid"], action["aiid"]), (4, 1))
        self.assertEqual(action["in"][0], {"piid": 1, "value": 19})
        self.assertEqual(json.loads(action["in"][1]["value"]), {"areas": [[*area, 1, 2, 2]]})
        self.assertIsNone(self.robot.frame)
        self.assertEqual(self.api.send.call_count, 4)

    def test_zone_rejects_other_floor_and_stale_selection(self):
        other = current(frame(bytes([7] * 360), floor=8))
        self.api.send.side_effect = [current(self.live), other]
        stamp = self.request("map")["scene"]["stamp"]
        with patch("dreame.monotonic", return_value=self.robot.frame[1] + 151):
            with self.assertRaises(Failure):
                self.request("zone", stamp=stamp, area=[0,0,500,500])
        self.assertEqual(self.api.send.call_count, 1)
        with self.assertRaisesRegex(Failure, "изменились"):
            self.request("zone", stamp=stamp, area=[0,0,500,500])
        self.assertEqual(self.api.send.call_count, 2)

    def test_live_position_projected_to_selected_floor_only(self):
        self.api.send.side_effect = [current(self.live), current(self.live),
                                     current(frame(bytes([7]*360), floor=11))]
        s = self.request("map")["scene"]
        self.assertEqual(self.request("pose"), {"stamp": s["stamp"], "bot": s["bot"]})
        with self.assertRaisesRegex(Failure, "изменились"):
            self.request("pose")
        self.assertIsNone(self.robot.frame)

    def test_paused_room_and_completed_task(self):
        for task in (6, 7, 8, 13, 14):
            rows = [dict(ROWS[0], value=2), {"siid": 4, "piid": 7, "value": task}]
            self.assertEqual(dreame.readings(rows)["status"], 5)
            self.assertEqual(dreame.readings([dict(ROWS[0], value=4), *rows[1:]])["status"], 15)
        stopped = [{"siid": 4, "piid": 7, "value": 0}, {"siid": 4, "piid": 1, "value": 17}]
        self.assertEqual(dreame.readings([dict(ROWS[0], value=3), *stopped])["status"], 1)

    def test_remote_requires_idle_and_arming_and_stops_per_step(self):
        idle = READY
        with self.assertRaises(Failure):
            self.request("left")
        self.api.send.return_value = [dict(ROWS[0], value=6)]
        with self.assertRaises(Failure):
            self.request("enter")
        reply = [{"siid": 4, "piid": 15, "code": 0}]
        self.api.send.side_effect = [idle, idle, reply, reply]
        self.request("enter")
        with patch("dreame.sleep"):
            self.request("forward")
        self.request("exit")
        for call in self.api.send.call_args_list:
            if call.args[0] == "get_properties":
                self.assertEqual([(p["siid"], p["piid"]) for p in call.args[1]],
                                 [(2, 1), (2, 2), (4, 25), (4, 1), (4, 7)])
        values = [json.loads(c.args[1][0]["value"]) for c in self.api.send.call_args_list
                  if c.args[0] == "set_properties"]
        self.assertEqual([(v["spdv"],v["spdw"]) for v in values], [(100,0),(0,0)])
        with self.assertRaises(Failure):
            self.request("right")

    def test_dock_rejects_remote_fault_station_and_incomplete_state(self):
        for index, value in [(0, 23), (0, 5), (0, 105), (1, 24), (2, 13), (2, 15), (3, 2), (3, None)]:
            self.robot.last = 0
            rows = list(READY)
            rows[index] = dict(rows[index], value=value)
            self.api.send.return_value = rows
            with self.assertRaisesRegex(Failure, "dock.wait"):
                self.request("home")
        self.assertTrue(all(c.args[0] == "get_properties" for c in self.api.send.call_args_list))

    def test_dock_does_not_repeat_when_ack_is_missing(self):
        self.api.send.side_effect = [READY, Failure(OFFLINE)]
        with self.assertRaises(Failure):
            self.request("home")
        self.robot.last = 0
        with self.assertRaisesRegex(Failure, "dock.wait"):
            self.request("home")
        self.assertEqual(self.api.send.call_count, 2)
        self.api.send.assert_called_with("action", {"did": DID, "siid": 3, "aiid": 1, "in": []})

    def test_drive_exit_does_not_reenter_remote_and_failed_neutral_blocks_home(self):
        self.api.send.side_effect = [READY, READY, [{"code": 0}], Failure(OFFLINE), [{"code": 0}]]
        self.request("enter")
        with patch("dreame.sleep"), self.assertRaises(Failure):
            self.request("forward")
        with self.assertRaisesRegex(Failure, "remote.unconfirmed"):
            self.request("home")
        self.request("exit")
        self.request("exit")
        self.assertEqual(self.api.send.call_count, 5)
        self.assertFalse(self.robot.neutral_pending)

    def test_remote_incomplete_or_busy_never_writes(self):
        idle = {"siid": 4, "piid": 7, "value": 0}
        for rows in [READY[:1], READY[:-1], [*READY[:-1], dict(READY[-1], value=1)],
                     [*READY[1:], idle], [dict(ROWS[0], value=1), *READY[1:], idle],
                     [*READY, dict(idle, value=6)], [*READY, READY[0]]]:
            self.api.send.return_value = rows
            with self.assertRaises(Failure):
                self.request("enter")
        self.assertTrue(all(c.args[0] == "get_properties" for c in self.api.send.call_args_list))

    def test_drive_never_reuses_previous_preflight(self):
        reply = [{"siid": 4, "piid": 15, "code": 0}]
        remote = [dict(READY[0], value=23), *READY[1:]]
        self.api.send.side_effect = [READY, remote, reply, reply, remote, reply, reply, Failure(OFFLINE)]
        self.request("enter")
        with patch("dreame.sleep") as delay:
            self.request("forward")
            self.request("left")
            with self.assertRaises(Failure):
                self.request("right")
            self.assertEqual([call.args for call in delay.call_args_list], [(0.25,), (0.25,)])
        self.assertFalse(self.robot.armed_until)
        with self.assertRaises(Failure):
            self.request("right")
        values = [json.loads(c.args[1][0]["value"]) for c in self.api.send.call_args_list
                  if c.args[0] == "set_properties"]
        self.assertEqual([(v["spdv"], v["spdw"]) for v in values], [(100, 0), (0, 0), (0, 30), (0, 0)])

    def test_live_position_while_driving_does_not_send_motion(self):
        self.api.send.side_effect = [current(self.live), READY, current(self.live)]
        s = self.request("map")["scene"]
        self.request("enter")
        self.assertEqual(self.request("pose"), {"stamp": s["stamp"], "bot": s["bot"]})
        self.request("exit")
        self.assertEqual(self.api.send.call_count, 3)
        self.assertFalse(any(c.args[0] == "set_properties" for c in self.api.send.call_args_list))

    def test_remote_slow_preflight_never_moves(self):
        self.api.send.return_value = READY
        self.request("enter")
        with patch("dreame.monotonic", side_effect=[1, 1, 4]):
            with self.assertRaises(Failure):
                self.request("forward")
        self.assertFalse(self.robot.armed_until)
        self.assertEqual(self.api.send.call_count, 2)
        self.assertTrue(all(c.args[0] == "get_properties" for c in self.api.send.call_args_list))

    def test_remote_lost_ack_sends_only_neutral(self):
        idle = READY
        self.api.send.side_effect = [idle, idle, Failure(OFFLINE), [{"code": 0}]]
        self.request("enter")
        with self.assertRaises(Failure):
            self.request("right")
        self.assertFalse(self.robot.armed_until)
        self.assertEqual(self.api.send.call_count, 4)
        self.assertEqual(json.loads(self.api.send.call_args.args[1][0]["value"])["spdw"], 0)

    def test_d9_max_uses_tank_and_no_station(self):
        for k in ("p2259", "r2312", "r2312a", "r2422", "r2422a", "r2422b"):
            self.api.model = "dreame.vacuum." + k
            self.api.send.side_effect = [
                [*ROWS, {"siid": 4, "piid": 5, "value": 2}, {"siid": 4, "piid": 23, "value": 0}],
                [],
                [{"code": 0}], current(frame(bytes([7]*360), key="test" if k != "p2259" else "",
                                              iv=dreame_map.MAP_IV[self.robot.layout])),
            ]
            state = self.request("refresh")
            for call in self.api.send.call_args_list[-2:]:
                params = call.args[1]
                self.assertLessEqual(len(params), 15)
                self.assertFalse({15, 18, 20, 28} & {p["siid"] for p in params})
            self.assertNotIn("mode", state)
            self.assertEqual(state["water"], 2)
            for op in ("dry", "wash", "dust", "mode", "enter"):
                with self.assertRaises(Failure):
                    self.request(op, value=1)
            self.request("water", value=3)
            self.assertEqual(self.api.send.call_args.args[1][0], {"did": DID, "siid": 4, "piid": 5, "value": 3})
            self.assertEqual(self.request("map")["rooms"][0]["id"], 7)
        self.assertLessEqual(len(dreame.STATUS), 15)
        self.assertLessEqual(len(dreame.PERIODIC), 15)

    def test_map_to_segment_command(self):
        self.api.send.side_effect = [current(self.live), current(self.live), {"code": 0}]
        result = self.request("map")
        self.assertEqual(result["rooms"], [{"id": 2, "name": "Studio"}, {"id": 7, "name": ""}])
        self.assertEqual(result["floor"], 34)
        self.assertEqual(len(result["scene"]["path"]), 2)
        self.assertEqual({b[4] for b in result["scene"]["blocks"]}, {2, 7})
        width, height = struct.unpack(">II", base64.b64decode(result["png"])[16:24])
        scene = result["scene"]
        margin = 2 * scene["pngPadding"]
        self.assertGreater(margin, 0)
        self.assertAlmostEqual(width / (scene["width"] + margin), height / (scene["height"] + margin))
        self.assertTrue(result["png"].startswith("iVBOR"))
        self.assertNotIn("map-key", json.dumps(result))
        for ids in ([0], [1], [True], [7, 7], ["2"], [2, 17]):
            with self.assertRaises(Failure):
                self.request("start", rooms=ids)
        self.request("start", rooms=[7, 2])
        action = self.api.send.call_args.args[1]
        self.assertEqual((action["siid"], action["aiid"]), (4, 1))
        self.assertEqual(action["in"][0], {"piid": 1, "value": 18})
        self.assertEqual(
            json.loads(action["in"][1]["value"]), {"selects": [[7, 1, 2, 2, 1], [2, 1, 2, 2, 1]]}
        )
        self.assertEqual(self.api.send.call_count, 3)

    def test_changed_floor_stops_room_command(self):
        self.api.send.side_effect = [current(self.live), current(frame(bytes([7] * 360), floor=8))]
        self.request("map")
        with self.assertRaisesRegex(Failure, "изменились"):
            self.request("start", rooms=[7])
        self.assertEqual(self.api.send.call_count, 2)

    def test_saved_map_fallback_and_invalid_frames(self):
        floors = [{"id": 2, "map": frame(bytes([3] * 360))}, {"id": 3, "map": self.saved}]
        self.api.send.side_effect = [
            None,
            [{"siid": 6, "piid": 8, "value": json.dumps({"mapstr": floors, "curr_id": 3})}],
        ]
        self.assertEqual(len(self.request("map")["rooms"]), 2)
        self.api.send.side_effect = [None, [{"siid": 6, "piid": 8, "value": {"mapstr": floors}}]]
        with self.assertRaises(Failure):
            self.request("map")
        for text in (frame(b""), frame(bytes(360)), frame(bytes([7] * 360), kind=80)):
            with self.assertRaises(Failure):
                dreame_map.decode(text)
        for img, meta in [(bytes([7 << 2] * 360), {"fsm": 1}), (bytes([135] * 360), {"saveMapId": 1})]:
            self.assertEqual(dreame_map.decode(frame(img, meta))[1], [{"id": 7, "name": ""}])

    def test_signed_map_download(self):
        self.api.send.return_value = current("file,map-key", 3)
        self.api.call.return_value = "https://maps.dreame.tech/test"
        self.api.http.get.return_value = MagicMock()
        response = self.api.http.get.return_value.__enter__.return_value
        response.status_code = 200
        response.raw.read.return_value = self.saved.split(",")[0].encode()
        self.assertEqual(self.request("map")["rooms"][0]["id"], 2)
        self.assertFalse(self.api.http.get.call_args.kwargs["allow_redirects"])
        for url in (
            "http://maps.dreame.tech/test",
            "https://127.0.0.1/map",
            "https://dreame.tech.example.org/",
        ):
            self.api.call.return_value = url
            with self.assertRaises(Failure):
                dreame_map.fetch_object(self.api, "file")
        self.assertEqual(self.api.http.get.call_count, 1)

    def test_map_reference_published_separately(self):
        self.api.send.return_value = {"code": 0, "out": []}
        self.api.call.return_value = [{"value": ["name,key"]}]
        with patch("dreame_map.fetch_object", return_value=self.saved) as download:
            result = self.request("map")
        self.assertEqual(result["floor"], 34)
        download.assert_called_once_with(self.api, "name,key")

    def test_l10_discovery_and_settings(self):
        self.api.model = "dreame.vacuum.r2257o"
        self.api.devices.return_value = [dict(INFO, model=self.api.model)]
        robot = dreame.Robot(self.api)
        self.assertEqual(robot.discover()["devices"], [
            {"name": "Dreame L10 Ultra", "model": self.api.model, "supported": True}
        ])
        packed = {"siid": 4, "piid": 23, "value": 0x020A02}
        self.api.send.side_effect = [
            [*ROWS, packed],
            [packed], [{"code": 0}],
            [dict(packed, value=0x030A02)], [{"code": 0}],
            [dict(packed, value=0x000A02)],
        ]
        status = robot.request({"op": "select", "index": 0})
        self.assertEqual((status["mode"], status["water"]), (1, 2))
        self.assertFalse({20, 28} & {p["siid"] for p in self.api.send.call_args.args[1]})
        for op, value, raw in (("water", 3, 0x030A02), ("mode", 2, 0x030A01)):
            robot.setting(op, value)
            self.assertEqual(self.api.send.call_args.args, (
                "set_properties", [{"did": DID, "siid": 4, "piid": 23, "value": raw}]
            ))
        with self.assertRaises(Failure):
            robot.setting("mode", 4)
        robot.changed([packed, {"siid": 28, "piid": 1, "value": 27}])
        self.assertEqual(robot.pending, {"mode": 1, "water": 2})
        with self.assertRaises(Failure):
            robot.setting("water", 1)
        self.assertEqual(self.api.send.call_count, 6)

    def test_l10_map_layouts_and_room_selection(self):
        self.api.model = "dreame.vacuum.r2257o"
        iv = b"FmnfaI2pbem0k75t"
        saved = frame(bytes([7] * 360), key="map-key", iv=iv)
        live = frame(bytes([1] * 360), {"ris": 2, "rism": saved}, key="live", iv=iv)
        self.api.send.side_effect = [
            current(live), None,
            [{"siid": 6, "piid": 8, "value": {"mapstr": [{"id": 1, "map": saved}]}}],
            {"code": 0},
        ]
        self.assertEqual(self.request("map")["rooms"][0]["id"], 7)
        self.request("start", rooms=[7])
        self.assertEqual(json.loads(self.api.send.call_args.args[1]["in"][1]["value"])["selects"], [[7, 1, 2, 2, 1]])
        self.api.model = "dreame.vacuum.r2228o"
        self.api.send.side_effect = [current(frame(bytes([3] * 360)) + ",unused")]
        self.assertEqual(self.request("map")["rooms"][0]["id"], 3)

    def test_settings_and_consumables(self):
        extended = [
            {"siid": s, "piid": p, "value": v}
            for (s, p), v in zip(dreame.FIELDS, [6, 0, 66, 2, 9, 0, 0x020302, 16, 0, 0, 85, 54, 33, 23, 56])
        ]
        self.api.send.side_effect = [
            extended,
            [{"siid": 9, "piid": 1, "value": 140}],
            [{"siid": 4, "piid": 23, "value": 0x030800}],
            [{"code": 0}],
            [{"code": 0}],
            [{"code": 0}],
        ]
        result = self.request("refresh")
        self.assertNotIn("packed", result)
        self.assertEqual(
            [result[k] for k in ("fan", "mode", "water", "brush", "brushHours", "mop", "detergent")],
            [1, 1, 2, 85, 140, 23, 56],
        )
        for op, value, raw in (("mode", 4, 0x030803), ("fan", 3, 2), ("water", 3, 27)):
            self.request(op, value=value)
            method, batch = self.api.send.call_args.args
            self.assertEqual(method, "set_properties")
            siid, piid = dreame.WRITES[op]
            self.assertEqual(batch, [{"siid": siid, "piid": piid, "value": raw, "did": DID}])
        for op, v in (("fan", 0), ("mode", 5), ("water", 4), ("mode", True)):
            with self.assertRaises(Failure):
                self.request(op, value=v)
        self.assertEqual(self.api.send.call_count, 6)

    def test_dock_commands_and_guards(self):
        self.api.send.return_value = {"code": 0}
        for op, dock, expected in (
            ("wash", 0, "2,1"),
            ("pauseWash", 1, "1,0"),
            ("resumeWash", 4, "1,1"),
            ("dry", 0, "3,1"),
            ("stopDry", 2, "3,0"),
            ("dust", 0, None),
        ):
            self.robot.last = 0
            self.robot.values["dock"] = dock
            self.request(op)
            payload = self.api.send.call_args.args[1]
            self.assertEqual((payload["siid"], payload["aiid"]), (4, 4) if expected else (15, 1))
            self.assertEqual(payload["in"], [{"piid": 10, "value": expected}] if expected else [])
        self.robot.last = 0
        self.robot.values["status"] = 4
        for op in ["dust", *dreame.DOCK]:
            with self.assertRaises(Failure):
                self.request(op)
        self.assertEqual(self.api.send.call_count, 6)


if __name__ == "__main__":
    unittest.main()
