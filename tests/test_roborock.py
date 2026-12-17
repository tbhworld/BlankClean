"""Offline transcript tests with real SDK data types, map decoder and simulated transports."""

import io
import json
import struct
import unittest
from dataclasses import replace
from types import SimpleNamespace as Obj
from unittest.mock import AsyncMock, MagicMock, patch

import rr_cloud as rr
from roborock.data import (
    HomeData,
    HomeDataDevice,
    HomeDataProduct,
    RoborockCategory,
    UserData,
)
from roborock.devices.traits.v1.map_content import MapContentTrait


def frame():
    # Two rooms and two walls, in an actual V1 image block.
    w, h = 20, 16
    pixels = bytes([0, 1] + [135] * 8 + [143] * 8 + [1, 0]) * h
    header = struct.pack("<2sHIHHII", b"rr", 20, 24 + w * h, 1, 1, 1, 4)
    image = struct.pack("<HHIIIII", 2, 24, len(pixels), 400, 400, h, w)
    return MapContentTrait().converter.parse_map_content(header + image + pixels)


class Transcript(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.product = HomeDataProduct(
            id="p", name="S7", model="roborock.vacuum.a15", category=RoborockCategory.VACUUM
        )
        self.robot = HomeDataDevice(
            duid="private-id", name="Studio", local_key="not-for-ui", product_id="p", pv="1.0"
        )
        self.unit = rr.unit_id(self.robot)
        other = replace(self.robot, duid="other-id", pv="B01")
        self.home = HomeData(
            1, "hidden", products=[self.product], devices=[other], received_devices=[self.robot]
        )
        self.client = MagicMock()
        self.client.request_code_v4 = AsyncMock()
        self.client.code_login_v4 = AsyncMock(
            return_value=UserData.from_dict(
                {
                    "token": "session-secret",
                    "rriot": {"u": "u", "s": "s", "h": "h", "k": "k", "r": {"r": "r"}},
                }
            )
        )
        self.client.get_home_data_v3 = AsyncMock(return_value=self.home)
        content = frame()
        content.refresh = AsyncMock()
        self.api = Obj(
            status=Obj(
                state=8,
                current_map=0,
                battery=82,
                clean_time=1200,
                clean_area=31000000,
                error_code=0,
                refresh=AsyncMock(),
                fan_power=102,
                water_box_mode=201,
                fan_speed_mapping={101: "quiet", 102: "balanced", 103: "turbo", 104: "max"},
                water_mode_mapping={201: "low", 202: "medium", 203: "high"},
            ),
            rooms=Obj(
                refresh=AsyncMock(),
                clean_segments=AsyncMock(),
                rooms=[
                    Obj(segment_id=16, raw_name="Hall"),
                    Obj(segment_id=17, raw_name=None),
                    Obj(segment_id=24, raw_name="stale"),
                ],
            ),
            command=Obj(send=AsyncMock()),
            map_content=content,
            consumables=Obj(refresh=AsyncMock(), main_brush_time_left=72000, main_brush_work_time=288000),
            clean_summary=Obj(
                refresh=AsyncMock(), clean_count=60, square_meter_clean_area=2050, clean_time=54000
            ),
            dust_collection=Obj(start_dust_collection=AsyncMock()),
        )
        self.dev = Obj(
            device_info=self.robot,
            product=self.product,
            is_local_connected=True,
            v1_properties=self.api,
            add_ready_callback=lambda cb: cb(self.dev),
        )
        self.manager = Obj(get_device=AsyncMock(return_value=self.dev), close=AsyncMock())
        self.user = {"account": "name@example.invalid"}
        self.transcript = [{"op": "verify", "code": "002354"}, {"op": "select", "index": 1, "save": True}]

    async def test_v1_emits_no_motion_until_fresh_checked_target(self):
        bot = rr.Robot(self.dev)
        self.api.sound_volume = Obj(volume=60, refresh=AsyncMock(), set_volume=AsyncMock())
        self.api.child_lock = Obj(lock_status=0, refresh=AsyncMock(), enable=AsyncMock())
        self.api.led_status = Obj(status=4, refresh=AsyncMock())
        state = await bot.read()
        self.assertEqual((state["volume"], state["childLock"]), (60, 0))
        self.assertNotIn("led", state["writes"])
        self.api.command.send.assert_not_awaited()
        for key, value in [("led", 1), ("volume", 101), ("childLock", True)]:
            with self.assertRaises(rr.Refused):
                await bot.request(dict(unit=self.unit, op=key, value=value))
        await bot.request(dict(unit=self.unit, op="volume", value=40))
        self.api.sound_volume.set_volume.assert_awaited_once_with(40)
        await bot.request(dict(unit=self.unit, op="childLock", value=1))
        self.api.child_lock.enable.assert_awaited_once()
        plan = await bot.fetch_map()
        args = dict(kind="goto", coords=[4, 6], revision=plan["revision"], floor=0)
        for changes in (dict(floor=1), dict(coords=[1, 2]), dict(coords=[3, -1]),
                        dict(revision="stale"), dict(kind="clean"), dict(coords=[True, 6])):
            with self.assertRaises(rr.Refused):
                await bot.target({**args, **changes})
        with patch.object(bot, "fetch_map", return_value={**plan, "scene": {
            **plan["scene"], "restricted": [[[3, 5], [5, 5], [5, 7], [3, 7]]]
        }}):
            with self.assertRaises(rr.Refused):
                await bot.target(args)
        self.api.status.state = 5
        with self.assertRaises(rr.Refused):
            await bot.target(args)
        self.api.status.state = 8
        self.api.command.send.assert_not_awaited()
        await bot.request(dict(unit=self.unit, op="rrTarget", args=args))
        self.api.command.send.assert_awaited_once_with(rr.Cmd.APP_GOTO_TARGET, [20200, 20450])
        await bot.target(dict(args, kind="clean", coords=[3, 2, 14, 14]))
        self.api.command.send.assert_awaited_with(rr.Cmd.APP_ZONED_CLEAN, [[20150, 20050, 20700, 20650, 1]])

    async def execute(self, req, steps):
        lines = io.StringIO("".join(json.dumps(s) + "\n" for s in steps))
        output = []
        with (
            patch.object(rr, "RoborockApiClient", return_value=self.client),
            patch.object(
                rr, "create_device_manager", new_callable=AsyncMock, return_value=self.manager
            ) as make,
        ):
            await rr.run(req, lines, lambda **r: output.append(r), None)
            subset = (await make.call_args.kwargs["cache"].get()).home_data
            self.assertEqual(list(subset.device_products), [self.robot.duid])
        self.manager.close.assert_awaited()
        return output

    async def test_q7_select_status_control_and_history(self):
        from roborock.data import B01Props
        from roborock.data.b01_q7.b01_q7_code_mappings import SCWindMapping

        self.product = replace(self.product, model="roborock.vacuum.sc05", name="Q7")
        self.robot = replace(self.robot, pv="B01", sn="private-serial")
        self.home = HomeData(1, "hidden", products=[self.product], devices=[self.robot])
        self.client.get_home_data_v3.return_value = self.home
        self.assertFalse(rr.supported(replace(self.robot, sn=None), self.product))
        status = B01Props.from_dict(
            {
                "status": 4,
                "quantity": 77,
                "wind": 2,
                "water": 3,
                "fault": 0,
                "main_brush": 360,
                "dust_auto_state": 1,
                "dust_frequency": 2,
            }
        )
        api = Obj(
            query_values=AsyncMock(return_value=status),
            pause_clean=AsyncMock(),
            set_fan_speed=AsyncMock(),
            send=AsyncMock(
                return_value={
                    "record_list": [
                        {
                            "detail": json.dumps(
                                {
                                    "record_start_time": 1700000000,
                                    "record_use_time": 120,
                                    "record_task_status": 20,
                                    "record_clean_area": 150,
                                    "record_map_url": "private-url",
                                    "record_faultcode": 0,
                                }
                            )
                        }
                    ]
                }
            ),
        )
        self.dev.b01_q7_properties = api
        self.dev.v1_properties = None
        self.dev.product, self.dev.device_info, self.dev.is_connected = self.product, self.robot, True
        req = lambda op, **a: {"unit": self.unit, "op": op, **a}
        results = await self.execute(
            self.user,
            [
                self.transcript[0],
                {"op": "select", "index": 0},
                req("pause"),
                req("fan", value=3),
                req("rrDock"),
                req("rrHistory"),
                req("start", rooms=[7]),
            ],
        )
        d = results[2]
        self.assertEqual(
            (d["protocol"], d["family"], d["status"], d["battery"], d["fan"], d["brush"]),
            ("B01", "Q7", 2, 77, 2, 98),
        )
        self.assertFalse(d["hasCloud"])
        api.pause_clean.assert_awaited_once()
        api.set_fan_speed.assert_awaited_once_with(SCWindMapping.STRONG)
        self.assertEqual(results[5]["settings"][0]["key"], "auto")
        self.assertEqual(results[6]["runs"], [{"id": 1700000000000, "area": 150, "time": 120}])
        self.assertEqual(results[-1]["error"], rr.UNSUPPORTED)
        self.assertNotIn("private", json.dumps(results))

    async def test_q10_push_and_controls(self):
        from roborock.data.b01_q10.b01_q10_code_mappings import (
            YXCleaningResult,
            YXDeviceState,
            YXFanLevel,
        )
        from roborock.devices.traits.b01.q10.clean_history import CleanHistoryTrait
        from roborock.devices.traits.b01.q10.status import StatusTrait

        self.assertEqual(
            rr.family(replace(self.robot, pv="B01"), replace(self.product, model="roborock.vacuum.ss07")),
            "Q10",
        )
        s = StatusTrait()
        h = CleanHistoryTrait(MagicMock())

        async def update():
            s.battery, s.status, s.fan_level = 56, YXDeviceState.PAUSED, YXFanLevel.BALANCED
            s.clean_area, s.clean_time = 8, 12
            s._notify_update()

        async def records():
            h.records = [
                Obj(start_time=1700000000, clean_time=5, clean_area=8, cleaning_result=v)
                for v in (YXCleaningResult.COMPLETED, YXCleaningResult.STOPPED)
            ]
            h._notify_update()

        h.refresh = records
        api = Obj(
            status=s,
            refresh=update,
            vacuum=Obj(resume_clean=AsyncMock()),
            clean_history=h,
            dust_collection=Obj(dust_switch=False),
        )
        self.dev.is_connected, self.dev.b01_q10_properties = True, api
        robot = rr.B01Robot(self.dev, self.unit, "Q10")
        d = await robot.read()
        self.assertEqual((d["status"], d["time"], d["area"]), (5, 720, 800))
        await robot.request({"unit": self.unit, "op": "resume"})
        api.vacuum.resume_clean.assert_awaited_once()
        self.assertEqual((await robot.history())["runs"], [{"id": 1700000000000, "time": 300, "area": 800}])
        with self.assertRaises(rr.Refused):
            await robot.request({"unit": self.unit, "op": "locate"})

    async def test_v1_history_and_dock(self):
        from roborock.data.v1.v1_code_mappings import (
            RoborockDockDustCollectionModeCode as Dust,
        )

        robot = rr.Robot(self.dev)
        summary = self.api.clean_summary
        summary.records = [1700000000, 1700100000, 1700200000, 1700200000]
        summary.last_clean_record = Obj(
            begin=1700200000, area=25340000, duration=1100, complete=1, error=0, clean_type=1
        )
        summary.get_clean_record = AsyncMock(
            side_effect=[Obj(complete=0), Obj(complete=1, error=0, clean_type=4)]
        )
        result = await robot.request({"unit": self.unit, "op": "rrHistory"})
        self.assertEqual(result, {"runs": [{"id": 1700200000000, "area": 2534, "time": 1100}], "skipped": 2})
        dock = Obj(mode=Dust.smart, refresh=AsyncMock(), dust_collection_mode_options=[Dust.smart, Dust.max])
        dock.set_dust_collection_mode = AsyncMock(side_effect=lambda mode: setattr(dock, "mode", mode))
        self.api.dust_collection_mode = dock
        self.api.dust_collection = None
        change = {"unit": self.unit, "op": "rrSetDock", "args": {"key": "power", "value": 4}}
        await robot.request(change)
        dock.set_dust_collection_mode.assert_awaited_once_with(Dust.max)
        with self.assertRaises(rr.Refused):
            await robot.request(dict(change, args={"key": "power", "value": 3}))
        self.api.status.state = 5
        with self.assertRaises(rr.Refused):
            await robot.request(change)
        dock.set_dust_collection_mode.assert_awaited_once()

    async def test_v1_floor_switch_revalidates_current_and_drops_rooms(self):
        maps = Obj(refresh=AsyncMock(), map_info=[Obj(map_flag=0, name="Home"), Obj(map_flag=2, name="Up")])
        maps.set_current_map = AsyncMock(side_effect=lambda n: setattr(self.api.status, "current_map", n))
        self.api.maps = maps
        robot = rr.Robot(self.dev)
        await robot.fetch_map()
        self.assertTrue(robot.rooms)
        for args in ({"from": 1, "id": 2}, {"from": 0, "id": 1}, {"from": 0, "id": False}):
            with self.assertRaises(rr.Refused):
                await robot.select_floor(args)
        self.api.status.state = 5
        with self.assertRaises(rr.Refused):
            await robot.select_floor({"from": 0, "id": 2})
        maps.set_current_map.assert_not_awaited()
        self.api.status.state = 8
        await robot.select_floor({"from": 0, "id": 2})
        maps.set_current_map.assert_awaited_once_with(2)
        self.assertFalse(robot.rooms)
        self.assertIsNone(robot.floor)

    async def test_v1_map_preserves_walls_and_rejects_stale_frames(self):
        from unittest.mock import patch

        from rr_map import restrictions

        def content(items):
            raw = frame().raw_api_response
            for kind, coords in items:
                raw += struct.pack("<HHII", kind, 12, len(coords) * 2, 1) + struct.pack(
                    "<" + "H" * len(coords), *coords
                )
            raw = raw[:4] + struct.pack("<I", len(raw) - 20) + raw[8:]
            obj = MapContentTrait().converter.parse_map_content(raw)
            obj.refresh = AsyncMock()
            return obj

        old = [20050, 20050, 20450, 20550]
        prior = (10, old)
        self.api.map_content = content([prior])
        robot = rr.Robot(self.dev)
        first = await robot.fetch_map()
        self.assertEqual(restrictions(first["scene"]), [[1, *old]])
        args = {"revision": first["revision"], "floor": 0, "kind": "zone", "coords": [2, 3, 11, 12]}
        for invalid in [
            dict(args, revision="old"),
            dict(args, coords=[-1, 2, 4, 8]),
            dict(args, kind="a"),
            dict(args, floor=2),
        ]:
            with self.assertRaises(rr.Refused):
                await robot.add_barrier(invalid)
        self.api.map_content = frame()
        self.api.map_content.refresh = AsyncMock()
        with self.assertRaises(rr.Refused):
            await robot.add_barrier(args)
        self.api.command.send.assert_not_awaited()
        self.api.map_content = content([prior])

        def save(command, params):
            self.assertEqual(command, rr.Cmd.SAVE_MAP)
            self.assertEqual(params[0], [1, *old])
            self.api.map_content = content([prior, (9, params[1][1:])])

        self.api.command.send.side_effect = save
        with patch.object(rr.asyncio, "sleep", AsyncMock()):
            self.assertTrue((await robot.add_barrier(args))["ok"])
        self.api.command.send.assert_awaited_once()
        new_area = self.api.command.send.call_args.kwargs["params"][1]
        self.assertEqual(new_area, [0, 20100, 20150, 20550, 20150, 20550, 20600, 20100, 20600])
        # Move the first wall, retaining the zone. Reject stale, invalid and resized replacements.
        updated = await robot.fetch_map()
        points = updated["scene"]["walls"][0]
        moved = [int(n) for x, y in points for n in (x + 2, y)]
        move = dict(args, revision=updated["revision"], wallIndex=0, kind="wall", coords=moved)
        self.api.command.send.reset_mock()
        for bad in [
            dict(move, wallIndex=1),
            dict(move, wallIndex=False),
            dict(move, kind="zone"),
            dict(move, revision=first["revision"]),
            dict(move, coords=[moved[0] + 1, *moved[1:]]),
        ]:
            with self.assertRaises(rr.Refused):
                await robot.add_barrier(bad)
        self.api.command.send.assert_not_awaited()

        def move_wall(command, params):
            self.assertEqual(command, rr.Cmd.SAVE_MAP)
            self.assertEqual(params, [new_area, [1, old[0] + 100, old[1], old[2] + 100, old[3]]])
            self.api.map_content = content([(9, new_area[1:]), (10, params[1][1:])])

        self.api.command.send.side_effect = move_wall
        with patch.object(rr.asyncio, "sleep", AsyncMock()):
            self.assertTrue((await robot.add_barrier(move))["ok"])
        self.api.command.send.assert_awaited_once()
        self.api.map_content = content([(12, new_area[1:])])
        self.assertIsNone((await robot.fetch_map())["revision"])

    async def test_login_restore_and_privacy(self):
        code, devices, status = await self.execute(self.user, self.transcript)
        self.assertTrue(code["codeSent"])
        self.assertEqual([d["supported"] for d in devices["devices"]], [False, True])
        self.client.code_login_v4.assert_awaited_once_with("002354")
        self.assertEqual(status["unit"], self.unit)
        self.assertEqual((status["area"], status["time"], status["status"]), (3100, 1200, 2))
        self.assertEqual((status["brush"], status["brushHours"]), (20, 20))
        self.assertEqual(status["lifetime"]["count"], 60)
        self.assertEqual(status["station"], ["dust"])
        saved = status.pop("_renew")
        self.assertNotIn("002354", json.dumps(saved))
        self.assertNotRegex(json.dumps([devices, status]), "secret|private-id|not-for-ui|name@|002354")
        self.api.map_content.refresh.assert_not_awaited()
        self.api.command.send.assert_not_awaited()
        resume = {"resume": {**saved, "model": self.product.model}, "unit": self.unit}
        self.home.devices.reverse()
        self.home.devices, self.home.received_devices = self.home.received_devices, self.home.devices
        (restored,) = await self.execute(resume, [])
        self.assertEqual(restored, status)
        self.client.request_code_v4.assert_awaited_once()
        with self.assertRaisesRegex(rr.Refused, rr.EXPIRED):
            await self.execute({**resume, "unit": "rr0000000000000000"}, [])
        self.assertEqual(self.manager.get_device.await_count, 2)

    async def test_no_persistence_and_unsupported(self):
        steps = [self.transcript[0], {"op": "select", "index": 1, "save": False}]
        *_, status = await self.execute(self.user, steps)
        self.assertNotIn("_renew", status)
        with self.assertRaisesRegex(rr.Refused, rr.UNSUPPORTED):
            await self.execute(self.user, [steps[0], {"op": "select", "index": 0}])
        self.assertEqual(self.manager.get_device.await_count, 1)
        self.assertEqual(rr.message(RuntimeError("private")), rr.OFFLINE)
        self.assertEqual(rr.message(rr.exceptions.RoborockInvalidCode("private")), rr.CODE)

    async def test_map_gate_and_controls(self):
        robot = rr.Robot(self.dev)

        async def send(op, **args):
            return await robot.request(dict(op=op, unit=self.unit, **args))

        for op, args in [
            ("start", {"rooms": [16]}),
            ("drive", {}),
            ("fan", {"value": 8}),
            ("home", {"rooms": [1]}),
            ("wash", {}),
        ]:
            with self.assertRaises(rr.Refused):
                await send(op, **args)
        with self.assertRaises(rr.Refused):
            await robot.request({"unit": "another", "op": "start"})
        self.api.command.send.assert_not_awaited()
        result = await send("map")
        self.assertEqual([r["id"] for r in result["rooms"]], [16, 17])
        self.assertTrue(result["png"].startswith("iVBOR"))
        self.assertIn([2, 0, 8, 16, 16], result["scene"]["blocks"])
        await send("start", rooms=[17])
        self.api.rooms.clean_segments.assert_awaited_once_with([17])
        for rooms in ([16, 16], [True], [24]):
            with self.assertRaises(rr.Refused):
                await send("start", rooms=rooms)
        self.api.status.current_map = 1
        with self.assertRaises(rr.Refused):
            await send("start", rooms=[16])
        self.api.rooms.clean_segments.assert_awaited_once()
        await send("dust")
        self.api.dust_collection.start_dust_collection.assert_awaited_once()
        await send("water", value=2)
        self.api.command.send.assert_awaited_with(rr.Cmd.SET_WATER_BOX_CUSTOM_MODE, [202])
        await send("fan", value=3)
        self.api.command.send.assert_awaited_with(rr.Cmd.SET_CUSTOM_MODE, [103])
        for op, cmd in rr.COMMANDS.items():
            await send(op)
            self.api.command.send.assert_awaited_with(cmd)
        self.api.map_content.raw_api_response = b""
        with self.assertRaises(rr.Refused):
            await send("map")
        self.assertFalse(robot.rooms)


if __name__ == "__main__":
    unittest.main()
