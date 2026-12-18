"""Loopback robot stub using the SDK's independent wire codec."""
import json
import socket
import time
import sys
import struct
from xiaomi_vacuum_sdk.miot.message_codec import MessageCodec, HELLO_PACKET

codec=MessageCodec(bytes(range(16)))
model=sys.argv[1] if len(sys.argv)>1 else "xiaomi.vacuum.ov71gl"
did=bytes([0,2,7,4 if model=="roborock.vacuum.s5" else 3])
sock=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
sock.settimeout(10)
sock.bind(("127.0.0.1",54321))
print("ready",flush=True)
props={(2,2):1,(3,1):87,(2,6):1047,(2,7):300,(2,4):1,(2,9):3,(2,8):1,(2,10):0,(2,66):'{"fault":[100027,210020]}',
       (2,16):'{"room_attrs":[["id","room_name"],[10,"Кухня"],[11,"Зал"]]}',(10,1):'{"obj_name":"demo.map"}',
       (5,1):False,(2,22):True,(2,77):True}
expected=[(2,37),(2,59),(2,52),(2,16),(2,7),(2,8),(2,2),(2,3),(6,1),(2,28),(2,26),(2,26),(2,26),(2,26),(2,29)]
keys=[3,4,1,2]
if model=="xiaomi.vacuum.c102gl":
    props={(2,1):6,(2,2):0,(3,1):70,(4,2):8,(4,3):23,(2,3):0,(4,5):1}
    expected=[(2,8),(2,2),(4,2)]
if model=="deerma.vacuum.a2505":
    props = {(2,2):9, (3,1):87, (2,3):0, (2,5):1, (2,6):23, (2,7):480,
             (2,17):2, (2,25):"", (2,34):"0_0", (2,36):False, (2,38):False,
             (2,40):"1_Main,2_Upper", (4,10):False, (4,13):0,
             (4,5):'[{"type":"filter","used":17}]', (4,4):180,
             (4,1):'{"startHour":23,"startMin":15,"endHour":7,"endMin":0,"notDry":1}'}
    expected = [(7,2),(7,1),(7,3),(7,2),(7,1),(7,3),(4,20),(2,19),(2,19),(2,34),(2,35),(2,2),(2,4),(2,4),(2,24),(4,17),(4,7)]
    x90_inputs = [
        [], [dict(piid=1,value=24)], [],
        [], [dict(piid=1,value=18)], [],
        [dict(piid=10,value=True)],
        [dict(piid=10,value="true")],
        [dict(piid=10,value="false")],
        [], [], [],
        [dict(piid=5,value=3),dict(piid=28,value="4,3")],
        [dict(piid=5,value=2),dict(piid=28,value="102,161,122,161,122,181,102,181")],
        "timer",
        "carpets",
        [dict(piid=9,value=2)],
    ]
if model=="roborock.vacuum.s5":expected=["get_status","find_me","app_charge"]
if model.startswith("unknown"):expected=["info"]
while expected:
    buf,peer=sock.recvfrom(65535)
    stamp=int(time.time())
    if buf==HELLO_PACKET:
        sock.sendto(struct.pack(">HHI4sI",0x2131,32,0,did,stamp)+bytes(16),peer)
        continue
    pkt=codec.parse(buf)
    assert pkt.device_id==did
    m=pkt.payload
    p=m["params"]
    if m["method"]=="miIO.info":
        if model.startswith("unknown"):expected.pop()
        res={"model":model,"fw_ver":"TEST","hw_ver":"sim-2","ap":{"rssi":-51,"ssid":"PRIVATE"}}
    elif model=="roborock.vacuum.s5":
        assert m["method"]==expected.pop(0)
        if m["method"]=="find_me":assert p==[""]
        res=[dict(state=8,clean_time=480,clean_area=23000000,battery=88,error_code=0)] if m["method"]=="get_status" else ["ok"]
    elif m["method"]=="get_properties":
        res=[dict(siid=q["siid"],piid=q["piid"],did="1234",code=0,value=props.get((q["siid"],q["piid"]),50)) for q in reversed(p)]
        if model in ("xiaomi.vacuum.c102gl", "deerma.vacuum.a2505"):
            for row in res:
                if (row["siid"],row["piid"]) not in props:row["code"]=-1
        if p[0]["did"].startswith("diag-"):
            assert 0<len(p)<=8
            for row in res:
                if (row["siid"],row["piid"])==(3,3): row["code"]=-704042011
    elif m["method"]=="set_properties":
        if model=="xiaomi.vacuum.c102gl":assert p[0]["piid"]==3 and p[0]["value"]==3
        elif (p[0]["siid"],p[0]["piid"]) in ((5,1),(2,22),(2,77)):
            assert p[0]["value"] is (p[0]["siid"]==5)
        elif p[0]["piid"]==91:assert p[0]["value"] is True
        else: assert p[0]["piid"]==9 and p[0]["value"]==4
        res=[{"code":0}]
    elif m["method"]=="action":
        assert (p["siid"],p["aiid"])==expected.pop(0)
        if model=="deerma.vacuum.a2505":
            inputs = x90_inputs.pop(0)
            if inputs=="carpets":
                assert p["in"][0]["piid"] == 17
                assert json.loads(p["in"][0]["value"]) == dict(
                    mapId=1, virtualList="145,172,180,172,180,202,145,202,2_0_0_0")
            elif inputs=="timer":
                assert p["in"][0]["piid"] == 10
                timer = json.loads(p["in"][0]["value"])
                assert timer["action"]=="add" and timer["type"]==2
                assert timer["mapId"]==1 and timer["cleanValues"]==[3]
                assert timer["fanMode"]==1 and timer["hour"]==8 and timer["min"]==45
            else:
                assert p["in"]==inputs
            if p["aiid"]==19:
                props[2,2] = 16 if inputs[0]["value"]=="true" else 9
            if p["aiid"]==34: props[2,2] = 22
            if p["aiid"]==35: props[2,2] = 9
        if p["aiid"]==37:
            assert p["in"][0]["piid"]==12
            assert json.loads(p["in"][0]["value"])==[dict(blocks_attr=0,blocks_region=[-100,900,-100,200,600,200,600,900])]
        if p["aiid"]==59:assert p["in"]==[]
        if p["aiid"]==52:assert p["in"]==[dict(piid=15,value="11")]
        if p["aiid"]==16: assert p["in"]==[dict(piid=15,value="11,10")]
        if p["aiid"]==26:
            key=keys.pop(0)
            assert p["in"]==[dict(piid=39,value=key)]
            if key%2: press=time.monotonic()
            else: assert 0.18 < time.monotonic()-press < 0.6
            if key==1: continue # lost ack, still expect release and exit
        res={"code":0}
    else: raise AssertionError(m["method"])
    sock.sendto(codec.build_request(did,stamp,{"id":m["id"],"result":res}),peer)
