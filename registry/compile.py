"""Generate matching UI and native command allowlists from released MIoT schemas."""
import json
import re
import sys
from pathlib import Path

names = dict(ov71gl="S40 Pro", b108gl="S20+", d109gl="X20 Max", c102gl="X20+", e101gb="S40C")
names.update(b106eu="S12", b106bk="T12", b112="E10", b112gl="E12", b112bk="E10C",
             c108="E5", d106gl="S20", c101eu="X20", d102gl="X20 Pro", ov81gl="S40", ov51gl="H40",
             ov42gl="H50 Pro", ov43gb="H50", ov21gl="Robot Vacuum 5 Pro", ov31gl="Robot Vacuum 5",
             qv41gl="H50 Pro Roller", qv42gl="H50 Roller", pv32gl="Robot Vacuum 6", pv11gl="Robot Vacuum 6 Max",
             pv21gl="Robot Vacuum 6 Pro",pv51gl="S60+",pv81gl="S60")
statuses = {
    1:"idle sleep",2:"charging",3:"breakcharging",4:"sweeping cleaning",
    5:"pause paused",6:"gocharging returning",7:"gowash gowashing",8:"remote remoteclean",
    9:"charged chargingcompleted",10:"mapping buildingmap building",11:"updating upgrading",
    12:"multitaskstationworking",13:"multitaskrecharge",14:"stationworking washing drying dustcollecting",
    15:"error",16:"sweepingandmopping sweepmop",17:"mopping",18:"mappingpause",19:"gochargebreak",
    20:"washbreak washingmoppause",21:"gochargebuildingmap",22:"stationassistingcleaning",
    23:"stationassistingcleaned",24:"gochargeinstationassistingcleaning"}
values = dict(status=statuses,charging={1:"charging",2:"notcharging",3:"notchargeable",4:"chargingcompleted chargingcompetely",5:"gocharging"}, fan={1:"silent quiet",2:"basic standard normal",3:"strong powerful",4:"fullspeed turbo"},
    mode={1:"sweep sweeping",2:"mop mopping",3:"sweepmop sweepandmop sweepingandmopping",4:"sweepbeforemopping sweepthenmop"},
    water={0:"off",1:"level1 low",2:"level2 medium",3:"level3 high"},
    times={1:"onetime once",2:"twotime twotimes twice",3:"threetime threetimes"},
    route={1:"quick",2:"daily",3:"careful"},avoid={0:"lesscollisions",1:"highcoverage"},
    carpet={0:"selfadaption",1:"avoid",2:"ignore",3:"span"})
brands=dict(xiaomi="Xiaomi",mijia="Mijia",roborock="Roborock",ijai="IJAI",viomi="Viomi",roidmi="Roidmi",dreame="Dreame",
            narwa="Narwal",eco="ECOVACS",yeedi="Yeedi",xtl="XTL",zhimi="Smartmi",deerma="Deerma",
            jdyw="JDYW",lambot="Lambot",ilife="ILIFE",zigma="Zigma",**{"360sdj":"360"})

# Marketing names for known miIO model codes from python-roborock.
roborock_names = dict(a11='T7',a14='T7S',a19='S4 Max',a23='T7S Plus',a26='G10S Pro',
    a27='S7 MaxV',a29='G10',a34='Q5',a38='Q7 Max',a40='Q7',a46='G10S',a51='S8',
    a62='S7 Pro Ultra',a65='S7 MaxV Ultra',a70='S8 Pro Ultra',a72='Q5 Pro',
    a73='Q8 Max',a75='Q Revo / P10')
# In the a2505 MIoT labels, None and Idle both mean idle. Fast means mapping.
deerma_values = dict(values,
    status={**statuses,1:"none idle sleeping",3:"breakcharging pointcharg",5:"paused gobasepaused",
            6:"gocharging godust gocut goremovmop goattachmop",9:"charged bpcharged",
            14:"washing drying dusting cuting selfcleaning removingmop attachingmop gowatering nodusting nowashingmop nodrying nocutting nowatering"},
    job={12:"carpet",11:"aihosting",1:"global",2:"zone",3:"area",4:"edge",6:"point",7:"costum",8:"appointment",10:"fast"},
    carpet={0:"adaptive",1:"evade",2:"ignore",3:"only"})

def kind(p):
    return p['type'].split(':')[3]

def translate(p, choices):
    labels={word:number for number,words in choices.items() for word in words.split()}
    result={}
    for v in p.get('value-list',[]):
        desc=re.sub('[^a-z0-9]','',v['description'].lower())
        if desc in labels and isinstance(v['value'],int):
            result[v['value']]=labels[desc]
    return result

def profile(model, spec):
    brand,_,code=model.split('.')
    deerma = model == 'deerma.vacuum.a2505' and spec['type'] == 'urn:miot-spec-v2:device:vacuum:0000A006:deerma-a2505:1'
    choices = deerma_values if deerma else values
    modern = brand=='xiaomi' and code in ('ov71gl','d109gl','e101gb','d102gl','ov81gl','ov51gl','ov31gl','ov21gl')
    read,actions,enum,writes,boolean={},{},{},{},[]
    result=dict(name=brands[brand]+' '+(names.get(code,code.upper()) if brand=='xiaomi' else code.upper()),
                read=read,actions=actions,enums=enum,writes=writes,bools=boolean,kind='miot')
    if brand=='roborock' and code in roborock_names:
        result['name']='Roborock '+roborock_names[code]
    if model=='dreame.vacuum.p2259':result['name']='Dreame D9 Max'
    props={}
    acts={}
    count=0
    for s in sorted(spec['services'],key=lambda t:t['iid']):
        service=kind(s)
        if service=='brush-cleaner':
            count+=1
            if count==2:service='side'
        for p in s.get('properties',[]):
            if 'read' in p.get('access',[]):
                props.setdefault(service+'.'+kind(p),(s['iid'],p))
        for a in s.get('actions',[]):
            acts[service+'.'+kind(a)]=(s['iid'],a['iid'],a.get('in',[]))
    def field(key, options, writable=False):
        for option in options.split():
            if option not in props:continue
            si,p=props[option]
            if key.endswith('Hours') and p.get('unit') not in ('hours','hour'):continue
            if key=='time' and p.get('unit') not in ('seconds','minutes'):continue
            if key=='area' and not (modern or deerma or code in ['b108gl','c102gl'] or option.startswith('vacuum-extend.')):continue
            if key=='volume' and p.get('value-range')!=[0,100,1]:continue
            allowed=[]
            if key in choices:
                mapping=translate(p,choices[key])
                if len(mapping)<2:continue
                enum[key]=mapping
                if len(mapping)==len(set(mapping.values())):allowed=sorted(mapping.values())
            elif key=='volume':allowed=[0,100]
            elif p['format']=='bool':
                boolean.append(key)
                allowed=[0,1]
            if writable and 'write' in p.get('access',[]) and allowed:writes[key]=allowed
            if key=='time' and p.get('unit')=='minutes':result['minutes']=True
            if key=='area' and option.startswith('vacuum-extend.'):result['meters']=True
            read[key]=[si,p['iid']]
            break
    field('status','vacuum.status')
    field('battery','battery.battery-level')
    if model!='xiaomi.vacuum.ov71gl':
        field('charging','battery.charging-state')
        field('voltage','battery.voltage')
        field('locked','physical-controls-locked.current-physical-control-lock')
        field('pads','vacuum.mop-status')
        field('sleep','vacuum.sleep-status')
        field('positioning','vacuum.location-status')
    if not deerma:
        # Only direct boolean setters. The X90 has a dedicated lock action.
        for key,path in [('lock','physical-controls-locked.physical-controls-locked'),
                         ('detect','vacuum.carpet-discriminate'),('showCarpet','vacuum.carpet-display')]:
            if path in props and props[path][1]['format']=='bool':
                field(key,path,True)
            elif key=='lock':
                field(key,path)
    for key in ['time','area']:field(key,'vacuum.cleaning-'+key+' vacuum-extend.cleaning-'+key)
    field('mode','vacuum.sweep-mop-type vacuum.mode',True)
    field('fan','vacuum.suction-level vacuum.mode',True)
    field('water','vacuum.mop-water-output-level vacuum-extend.mop-mode',True)
    field('times','vacuum.clean-times',True)
    field('volume','alarm.volume audio.volume',True)
    field('faults','vacuum.fault-ids vacuum.fault')
    for key,service in [('brush','brush-cleaner'),('side','side'),('filter','filter'),('mop','mop')]:
        prefix=service+'.'+('brush' if key in ('brush','side') else key)+'-'
        field(key,prefix+'life-level')
        field(key+'Hours',prefix+'left-time')
    for key,prop in dict(route='sweep-route',avoid='obstacle-avoidance-strategy',carpet='carpet-cleaning-method',
                         boost='carpet-boost',deep='carpet-deep-cleaning',first='sweep-carpet-first',
                         padSwing='mop-outer-swing',brushSwing='brush-outswing').items():
        if deerma and key=='first':continue  # Carpet cleaning order has three settings.
        field(key,'vacuum.'+prop+' vacuum-extend.'+prop,True)
    def action(key, choices):
        for name in choices.split():
            if name in acts and not acts[name][2]:
                actions[key]=list(acts[name][:2])
                return
    action('start','vacuum.start-sweep')
    action('stop','vacuum.stop-sweeping')
    action('home','vacuum.stop-and-gocharge battery.start-charge vacuum.start-charge')
    action('pause','vacuum.pause-sweeping vacuum.pause')
    action('resume','vacuum.continue-sweep vacuum-extend.continue-sweep')
    action('locate','identify.identify vacuum-extend.find-vacuum audio.position')
    if deerma:
        result['name']='DEERMA X90 Ultra'
        result['layout']='deerma'
        field('job','vacuum.sweep-type')
        result['meters']=True
        for key,name in dict(autoCut='cut-hair-config',cutDuration='frequency-cut-hair-config',
                resumeAfter='sweep-break-switch',carpetOrder='sweep-carpet-first',autoDry='auto-mop-dry',
                dryMinutes='drying-time',washMinutes='frequency-mop-wash',dustFrequency='dust-arrest-frequency',
                detergentAuto='detergent-self-delivery',washTemp='wash-mop-water-temperature',
                plumbed='auto-water-change-installed',waterCheck='water-check-status',
                totalSeconds='statistical-cleaning-duration',totalRuns='statistical-cleaning-times',
                totalArea='statistical-clean-area').items():
            path='vacuum.'+name
            field(key,path,True)
            if path in props:
                p=props[path][1]
                if 'write' in p['access'] and p.get('value-list'):
                    writes[key]=sorted(v['value'] for v in p['value-list'])
        for key,name in dict(cleanTank='clean-water-cistern',drainTank='drain-cistern',dustBag='dust-bag',
                washTray='mop-clean-tank',stationError='station-error',baseWater='base-station-water').items():
            field(key,'robot-extra.'+name)
        # The robot-extra properties are read-only. Each toggle has a dedicated action.
        for key,(name,setter) in dict(volume=('volume','volume'),lock=('child-lock','child-lock'),
                dnd=('disturb-switch','disturb-switch'),multiFloor=('multifloor-switch','multifloor'),
                saveMap=('map-saved-switch','saved-switch'),autoMop=('auto-mop-disassembly','auto-mop'),
                removeMop=('remove-mop-carpet','remove-mop'),brushSwing=('edge-brush-sideout','edge-brush-out'),
                stain=('stain-clean-switch','stain-clean'),aiAvoid=('ai-avoid-switch','ai-avoid-switch'),
                pets=('pet-env-switch','pet-env-switch'),aiDetect=('ai-env-detect','ai-env-detect'),
                autoLight=('auto-light-switch','auto-light'),rewash=('heavy-rewash','heavy-rewash')).items():
            field(key,'robot-extra.'+name)
            a=acts.get('robot-extra.set-'+setter)
            if a and key in read and read[key][0]==a[0] and a[2]==[read[key][1]] and (key=='volume' or key in boolean):
                actions[key]=list(a[:2])
                writes[key]=[0,100 if key=='volume' else 1]
        for key,name in dict(cut='start-cut-hair',stopCut='stop-cut-hair',
                selfClean='start-self-cleaning-of-the-station',stopSelfClean='stop-self-cleaning-of-the-station',
                checkWater='start-water-self-check',stopWater='cancel-water-self-check',
                stopWork='stop-working',enter='enter-remote',exit='exit-remote').items():
            action(key,'vacuum.'+name)
        for key,name,idx in [('dust','dust-arrest',18),('wash','mop-wash',19),('dry','dry',20)]:
            if acts.get('vacuum.start-'+name)==(2,idx,[10]):
                actions[key]=[2,idx]
                actions['stop'+key.title()]=[2,idx]
        action('fastMap','robot-extra.fast-building')
        action('cleanMap','robot-extra.clean-building')
        field('checkStep','vacuum.water-check-list')
        field('expandedMap','robot-extra.expanded-map')
        field('cleanTargets','vacuum.current-cleaning-config')
        field('deviceMessage','robot-extra.message')
        if acts.get('voice-management.download-voice')==(6,1,[1,5,6]):
            actions['downloadVoice']=[6,1]
        if (acts.get('bit-test.bit-test')==(7,1,[1]) and
                acts.get('bit-test.enter-bit-mode')==(7,2,[]) and
                acts.get('bit-test.quit-bit-mode')==(7,3,[])):
            actions.update(bitTest=[7,1],enterBitMode=[7,2],quitBitMode=[7,3])
        if acts.get('robot-extra.report-log')==(4,26,[]):
            actions['reportLog']=[4,26]
        if acts.get('robot-extra.get-map-list')==(4,2,[]):
            actions['getMapList']=[4,2]
        # Actions 2.26 and 2.33 share a name, so check both the action ID and its inputs.
        vacuum_actions={a['iid']:a.get('in',[]) for s in spec['services'] if s['iid']==2 for a in s.get('actions',[])}
        if vacuum_actions.get(26)==[39]:
            actions['drive']=[2,26]
        for key,name,si,ai,pi in [
                ('schedule','modify-order-clean',2,24,10),('quietHours','set-disturb-time',4,24,1),
                ('resetPart','reset-consumable',4,25,5),('mapName','set-map-name',4,10,17),
                ('roomName','set-room-info',4,11,17),('timeZone','sync-time-zone',4,22,4),
                ('setWalls','set-virtual-walls',4,12,17),('setRestricted','set-virtual-sweep',4,13,17),
                ('setDry','set-virtual-mop',4,15,17),('setThresholds','set-virtual-sill',4,16,17),
                ('setCarpets','set-virtual-carpet',4,17,17),
                ('splitRoom','split-room',2,14,10),('mergeRooms','merge-rooms',2,15,10),
                ('getMapData','get-map-data',4,3,9),('replaceMap','replace-map',4,6,17),
                ('deleteMap','del-map',4,8,9),('clearMapsExcept','clear-maps-except',4,29,9),
                ('acceptExpansion','expanded-map',4,5,9),('rejectExpansion','no-expand-map',4,9,9),
                ('switchFloor','switch-map',4,7,9),('saveFloor','saved-map',4,4,9)]:
            if acts.get(('vacuum.' if si==2 else 'robot-extra.')+name)==(si,ai,[pi]):
                actions[key]=[si,ai]
        if vacuum_actions.get(33)==[10]:
            actions['roomOrder']=[2,33]
            actions['roomSettings']=[2,33]
        if acts.get('vacuum.start-custom-sweep')==(2,4,[5,28]):
            for key in ['spot','resume','edgeClean','carpetClean','aiClean','customClean']:
                actions[key]=[2,4]
        if acts.get('robot-extra.get-current-map')==(4,1,[]):
            action('currentMap','robot-extra.get-current-map')
            result['map']='deerma'
            result['mapIntervalMs']=5000
            if acts.get('vacuum.start-custom-sweep')==(2,4,[5,28]):
                actions['rooms']=[2,4]
                actions['zone']=[2,4]
    if 'vacuum-extend.stop-clean' in acts and (brand=='dreame' or code=='c102gl'):
        action('stop','vacuum-extend.stop-clean')
        action('pause','vacuum.stop-sweeping')
        action('resume','vacuum.start-sweep')
    if modern:
        field('job','vacuum.sweep-type')
        field('rooms','vacuum.room-information')
        for key,name,idx,params in [('rooms','start-vacuum-room-sweep',16,[15]),('zone','start-zone-sweep',37,[12]),
                ('skip','skip-cleaning',52,[15]),('spot','spot-cleaning',59,[]),('enter','enter-remote',28,[]),
                ('exit','exit-remote',29,[]),('drive','remote-control',26,[39])]:
            if acts.get('vacuum.'+name)==(2,idx,params):actions[key]=[2,idx]
    if modern or code=='b108gl':
        field('object','vacuum-map.map-obj-name')
        if 'object' in read:result['map']='grid'
    if code=='c102gl':
        read['object']=[6,8]
        result['map']='dreame'
    if brand=='xiaomi' and code in ('c102gl','d109gl','d102gl','ov31gl','ov21gl'):
        for key,name in dict(dust='start-dust-arrest',wash='start-mop-wash',dry='start-dry',
                             stopWash='stop-mop-wash',stopDry='stop-dry').items():action(key,'vacuum.'+name)
    if not {'status','battery'}<=read.keys() or not {'start','stop','home'}<=actions.keys():return
    if not {1,4}<=set(enum['status'].values()):return
    assert len(set(map(tuple,read.values())))==len(read)
    return result

profiles={}
for path in sorted(Path(sys.argv[1]).glob('*.json')):
    p=profile(path.stem,json.loads(path.read_text()))
    if p:profiles[path.stem]=p
for code,name in dict(v1='Mi Robot Vacuum',s4='S4',s5='S5',s5e='S5 Max',s6='S6',a08='S6 Pure',m1s='1S',t6='T6',a15='S7',a10='S6 MaxV').items():
    model=('rockrobo' if code=='v1' else 'roborock')+'.vacuum.'+code
    profiles[model]=dict(name=('Xiaomi ' if code=='v1' else 'Roborock ')+name,kind='miio',
        read={},writes={},bools=[],actions=dict(start='app_start',pause='app_pause',stop='app_stop',
        home='app_charge',resume='app_start',locate='find_me'),
        enums=dict(status={1:0,2:1,3:1,4:8,5:4,6:6,7:8,8:2,9:15,10:5,11:4,12:15,13:0,14:11,15:6,16:4,17:4,18:4,22:12,23:14,26:7,100:9,101:0}))
Path('src/models.json').write_text(json.dumps(profiles,ensure_ascii=False,separators=(',',':'),sort_keys=True))
print('Profiles',len(profiles),'MIoT',sum(p['kind']=='miot' for p in profiles.values()),'brands',
      {b:sum(m.startswith(b+'.') for m in profiles) for b in brands})
for code in ('ov71gl','c102gl','b108gl','d109gl','e101gb'):
    p=profiles['xiaomi.vacuum.'+code]
    print(p['name'],p['writes'],p['actions'],p['read'])
