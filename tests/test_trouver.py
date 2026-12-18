"""Offline TROUVER account, command, map and isolation tests."""
import io
import json
import unittest
from unittest.mock import Mock, patch

import dreame
import dreame_map
from dreame_api import Cloud, Failure, S
from test_dreame import AUTH, DID, ROWS, current, frame, ok, response

MODEL = "trouver.vacuum.r2475r"
INFO = {"did": DID, "model": MODEL, "masterUid": "owner", "bindDomain": "node.eu.iot.trouver-tech.com:8883"}


class Trouver(unittest.TestCase):
    def setUp(self):
        self.http = Mock()
        self.api = Cloud(self.http, "eu", "fake", trouver=True)
        self.unit = dreame.unit_id("eu", DID, trouver=True)
        client = patch("dreame_api.mqtt.Client")
        self.mqtt = client.start().return_value
        self.addCleanup(client.stop)

    def serve(self, req, commands=()):
        replies = []
        stream = io.StringIO("".join(json.dumps(cmd) + "\n" for cmd in commands))
        dreame.serve(dict(req, op="trouver"), self.http, stream, lambda **r: replies.append(r))
        return replies

    def test_select_control_and_restore(self):
        devices = [INFO, dict(INFO, model="mova.vacuum.r2475b"), dict(INFO, model="dreame.vacuum.r502ka")]
        start = [AUTH, ok({"page": {"records": devices}}), ok(INFO), ok({"result": ROWS})]
        self.http.post.side_effect = [response(data) for data in start + [ok({"result": {"code": 0}})] + start]
        choices, state, ack = self.serve(
            {"region": "eu", "account": "fake", "password": "pass-test"},
            [{"op": "select", "index": 0, "save": True}, {"op": "home", "unit": self.unit}],
        )
        self.assertEqual([x["supported"] for x in choices["devices"]], [True, False, False])
        self.assertEqual((state["unit"], state["provider"], state["battery"]), (self.unit, "trouver", 62))
        self.assertEqual(ack, {"ok": True})
        record = state.pop("_renew")
        self.assertEqual(set(record), {"region", "provider", "refresh", "tag"})
        self.assertFalse(any(s in json.dumps([choices, state]) for s in ("pass-test", "renew", DID)))
        renewal, restored = self.serve({"resume": dict(record, model=MODEL), "unit": self.unit})
        self.assertEqual(renewal["_renew"]["provider"], "trouver")
        self.assertEqual(restored, state)
        for request in self.http.post.call_args_list:
            self.assertTrue(request.args[0].startswith("https://eu.iot.trouver-tech.com:"))
            self.assertTrue(request.kwargs["verify"])
            self.assertFalse(request.kwargs["allow_redirects"])
            self.assertNotIn(S[61], request.kwargs["headers"])
            self.assertEqual(request.kwargs["headers"][S[58]], S[59]+S[67])
        self.assertEqual(self.mqtt.connect_async.call_args.args[0], "node.eu.iot.trouver-tech.com")
        self.assertTrue(self.mqtt.tls_set_context.call_args.args[0].check_hostname)
        self.assertEqual(sum("action" in (c.kwargs["data"] or "") for c in self.http.post.call_args_list), 1)

    def test_isolation(self):
        self.assertNotEqual(dreame.unit_id("eu", DID), self.unit)
        dreame_cloud = Cloud(Mock(), "ru", "fake")
        self.assertNotIn(S[61], dreame_cloud.headers("json"))
        self.assertTrue(dreame_cloud.base.startswith("https://ru.iot.dreame.tech:"))
        for region in ("cn", "by", "eu.invalid"):
            result = self.serve({"account": "fake", "password": "unused", "region": region})
            self.assertIn("TROUVER", result[0]["error"])
        self.assertNotEqual(dreame.unit_id("eu", DID, mova=True), self.unit)
        self.http.post.assert_not_called()
        for provider in ("movahome", "dreamehome"):
            with self.assertRaises(Failure):
                Cloud.resume(self.http, {"provider": provider, "region": "eu"}, trouver=True)

    def test_basic_and_unknown(self):
        self.assertEqual(len(dreame.TROUVER_MODELS), 27)
        self.assertFalse(dreame.TROUVER_MODELS.keys() & dreame.DREAME_CATALOG.keys())
        self.api.model = 'dreame.vacuum.r2427r'
        self.api.did = DID
        self.api.send = Mock(return_value=ROWS)
        robot = dreame.Robot(self.api)
        robot.unit = self.unit
        data = robot.poll()
        self.assertTrue(data['hasCloud'])
        self.assertFalse(data['cloud'])
        self.assertNotIn('fan', data)
        self.assertNotIn('mode',data)
        for op in ('pose','zone','wash','dust','water','mode','enter','fan','start'):
            with self.assertRaises(Failure):
                robot.request({'unit': self.unit,'op': op,'value':1,'rooms':[1] if op=='start' else []})
        self.assertEqual([c.args[0] for c in self.api.send.call_args_list], ['get_properties'] * 2)
        self.api.send.return_value = current(frame(bytes([7] * 360), key="test"))
        preview = robot.request({'unit': self.unit, 'op': 'map'})
        self.assertTrue(preview['png'])
        self.assertEqual(preview['rooms'], [])

    def test_map_and_room_guard(self):
        self.api.model, self.api.did = MODEL, DID
        robot = dreame.Robot(self.api)
        robot.unit, robot.last = self.unit, 0
        robot.values = {"fan": 3, "water": 2, "mode": 3, "status": 9, "dock": 0}
        saved = frame(bytes([2] * 180 + [7] * 180), key="map-key")
        live = frame(bytes([1] * 360), {"ris": 2, "rism": saved})
        self.api.send = Mock(side_effect=[current(live), current(live), {"code": 0}])
        self.assertEqual(len(robot.request({"unit": self.unit, "op": "map"})["rooms"]), 2)
        with self.assertRaises(Failure):
            robot.request({"unit": self.unit, "op": "start", "rooms": [3]})
        robot.request({"unit": self.unit, "op": "start", "rooms": [2]})
        self.assertEqual(self.api.send.call_args.args[1]["aiid"], 1)


if __name__ == "__main__":
    unittest.main()
