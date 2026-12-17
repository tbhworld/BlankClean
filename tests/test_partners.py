"""Offline account, capability, routing, and session tests with synthetic devices."""

import base64
import io
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bridge"))

from partners import Entry, Failure, Partner, run
from partner_eufy import Eufy, proto
from partner_ecovacs import Ecovacs, BatteryEvent, StateEvent, State
from partner_tuya import Tuya, TOKEN_FIELDS, endpoint
from deebot_client.hardware.rvo6ev import get_device_info
from tuya_sharing.device import CustomerDevice, DeviceFunction, DeviceStatusRange


class Synthetic(Partner):
    entries = [Entry("private-id", "T2351", "Robot", object())]

    async def discover(self, req, auth, verify):
        if not auth:
            assert await verify(codeSent=True) == "1234"
        return self.entries

    def record(self):
        return {"token": "private-token"}

    async def status(self, fresh):
        return dict(status=2, battery=67, faults=0, secret="unexpected")


class Partners(unittest.IsolatedAsyncioTestCase):
    async def test_private_pipe(self):
        adapter = Synthetic()
        adapter.select, adapter.command = AsyncMock(), AsyncMock()
        outputs = []
        unit = adapter.entries[0].unit("ecovacs")
        msgs = [
            dict(op="verify", code="1234"),
            dict(op="select", index=0, save=True),
            dict(op="stop", unit="wrong"),
            dict(op="map", unit=unit),
            dict(op="pause", unit=unit),
            dict(op="poll", unit=unit),
        ]
        req = dict(op="ecovacs", account="test", password="hidden")
        await run(
            req,
            io.StringIO("".join(json.dumps(m) + "\n" for m in msgs)),
            lambda **d: outputs.append(d),
            adapter,
        )
        self.assertEqual(req, {"op": "ecovacs"})
        self.assertTrue(outputs[0]["codeSent"])
        record = outputs[2].pop("_renew")
        self.assertEqual(outputs[2]["faults"], [])
        self.assertEqual(
            outputs[3:6], [{"error": "partner.expired"}, {"error": "partner.unsupported"}, {"ok": True}]
        )
        adapter.command.assert_awaited_once_with("pause")
        self.assertNotIn("private", json.dumps(outputs))
        self.assertNotIn("unexpected", json.dumps(outputs))
        outputs.clear()
        req.update(unit=unit, resume=dict(record, model="T2351"))
        await run(req, io.StringIO(), lambda **d: outputs.append(d), adapter)
        self.assertEqual(outputs[0]["unit"], unit)
        with self.assertRaises(Failure):
            await run(dict(op="tuya", resume=record), io.StringIO(), print, adapter)

    async def test_eufy(self):
        device = dict(
            device_sn="TEST1234",
            device_model="T2351",
            is_online=True,
            dps={"153": proto.to_b64(proto.f_varint(2, 5)), "163": 50},
        )
        bot = Eufy()
        self.addAsyncCleanup(bot.close)
        with patch("partner_eufy.EufyCloud") as api, patch("partner_eufy.EufyMqtt") as mqtt:
            instance = api.return_value
            instance.get_mqtt_devices = AsyncMock(return_value=[device, dict(device, dps={})])
            instance.get_device = AsyncMock(return_value=device)
            instance.get_mqtt_credentials = AsyncMock(return_value={"endpoint_addr": "test.amazonaws.com"})
            rows = await bot.discover({}, {"id": "abc", "user": "u", "token": "tt"}, None)
            self.assertEqual([r.supported for r in rows], [True, False])
            broker = mqtt.return_value
            broker.connect = AsyncMock(side_effect=lambda: mqtt.call_args.args[-1](True))
            broker.disconnect, broker.send = AsyncMock(), AsyncMock()
            await bot.select(rows[0].device)
            self.assertEqual(await bot.status(True), {"status": 4, "battery": 50})
            await bot.command("pause")
            broker.send.assert_awaited_once_with({"152": proto.mode_ctrl(proto.PAUSE_TASK)})
            with self.assertRaises(Failure):
                await bot.command("spot")
            device["dps"]["153"] = proto.to_b64(proto.f_varint(2, 1))
            await bot.command("spot")
            broker.send.assert_awaited_with({"152": proto.mode_ctrl(proto.START_SPOT_CLEAN)})
            device["is_online"] = False
            with self.assertRaises(Failure):
                await bot.status(True)

    async def test_ecovacs(self):
        bot = Ecovacs()
        self.addAsyncCleanup(bot.close)
        device = SimpleNamespace(api={"did": "abc", "class": "rvo6ev"}, static=get_device_info())
        await bot.select(device)

        async def send(cmd):
            bot.events.notify(StateEvent(State.DOCKED))
            bot.events.notify(BatteryEvent(65))
            return SimpleNamespace(device_reached=True)

        bot.send = AsyncMock(side_effect=send)
        self.assertEqual(await bot.status(True), {"status": 2, "battery": 65})
        for action in ("start", "pause", "resume", "stop", "home"):
            await bot.command(action)
        from deebot_client.events import VolumeEvent

        async def with_volume(cmd):
            bot.events.notify(VolumeEvent(42, 100))
            return await send(cmd)

        bot.send.side_effect = with_volume
        self.assertEqual((await bot.status(True))["volume"], 42)
        await bot.setting("volume", 45)
        self.assertEqual((await bot.status(True))["volume"], 42)
        bot.send.side_effect = send
        self.assertNotIn("volume", await bot.status(True))
        with self.assertRaises(Failure):
            await bot.setting("volume", 45)
        bot.send.side_effect = TimeoutError()
        self.assertEqual(await bot.status(True), {})

    async def test_tuya(self):
        with self.assertRaises(Failure):
            endpoint("https://apigw.tuyaeu.com.example.org")
        bot = Tuya()
        self.addAsyncCleanup(bot.close)
        with patch("partner_tuya.LoginControl") as control, patch("partner_tuya.Manager") as manager:
            data = dict.fromkeys(TOKEN_FIELDS, "t")
            data.update(terminal_id="terminal", endpoint="https://apigw.tuyaeu.com")
            control.return_value.qr_code.return_value = dict(success=True, result=dict(qrcode="example"))
            control.return_value.login_result.return_value = (True, data)
            api = manager.return_value
            api.home_repository.query_homes.return_value = [SimpleNamespace(id="h")]
            vacuum = dict(id="robot", category="sd", product_id="model", online=True)
            api.customer_api.get.return_value = dict(result=[vacuum, dict(id="other", category="kg")])
            verify = AsyncMock()
            rows = await bot.discover({"account": "Test123"}, None, verify)
            self.assertTrue(base64.b64decode(verify.call_args.kwargs["qr"]).startswith(b"\x89PNG"))
            self.assertEqual([r.uid for r in rows], ["robot"])
            functions = {
                k: DeviceFunction(code=k, type="Boolean", values="{}")
                for k in ("power_go", "pause", "switch_charge")
            }
            ranges = {
                "status": DeviceStatusRange(
                    code="status", type="Enum", values='{"range":["cleaning","charging","standby"]}'
                )
            }
            status = dict(status="cleaning", electricity=79, pause=False)
            device = CustomerDevice(**vacuum, function=functions, status_range=ranges, status=status)
            api.device_repository.query_devices_by_ids.return_value = [device]
            await bot.select(rows[0].device)
            api.customer_api.get.return_value = dict(
                result=[dict(vacuum, status=[dict(code=k, value=v) for k, v in status.items()])]
            )
            self.assertEqual(await bot.status(True), {"status": 4, "battery": 79})
            device.function["suction"] = DeviceFunction(code="suction", type="Enum", values='{"range":["quiet","normal","max"]}')
            api.customer_api.get.return_value["result"][0]["status"].append(dict(code="suction", value="quiet"))
            self.assertEqual((await bot.status(True))["fan"], 1)
            self.assertEqual(bot.writes["fan"], [1, 2, 4])
            with self.assertRaises(Failure):
                await bot.setting("fan", 3)
            api.customer_api.post.return_value = dict(success=True, result=True)
            await bot.setting("fan", 4)
            self.assertEqual(api.customer_api.post.call_args.args[2], {"commands": [{"code": "suction", "value": "max"}]})
            self.assertIn("start", bot.commands)
            api.customer_api.post.return_value = dict(success=True, result=True)
            await bot.command("start")
            self.assertEqual(
                api.customer_api.post.call_args.args[2], {"commands": [{"code": "power_go", "value": True}]}
            )
            bot.update_token(dict(data, access_token="new"))
            self.assertEqual(bot.record()["token"]["access_token"], "new")
            self.assertTrue(bot.renewed)
