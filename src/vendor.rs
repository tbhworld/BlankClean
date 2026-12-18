// Cloud sessions stay in a private helper. Only sanctioned actions and the selected unit
// cross this boundary. The WebView never receives the account's refresh token or broker.
use super::{
    EXPIRED, Login, Result, Robot, SERVICE, State, account, keychain, lock, open_pipe, parse,
};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::sync::mpsc;
use std::time::Duration;

const OFFLINE: &str = "Нет ответа от Dreamehome. Проверьте подключение.";
const UNSUPPORTED: &str = "Это устройство Dreamehome пока не поддерживается.";

#[tauri::command]
pub fn dreame_begin(
    state: tauri::State<State>,
    account: String,
    password: String,
    region: String,
) -> Result<()> {
    begin(&state, DH, account, password, region)
}

#[tauri::command]
pub fn mova_begin(
    state: tauri::State<State>,
    account: String,
    password: String,
    region: String,
) -> Result<()> {
    begin(&state, MV, account, password, region)
}

fn begin(
    state: &State,
    service: &'static str,
    account: String,
    password: String,
    region: String,
) -> Result<()> {
    let mut pending = lock(&state.auth)?;
    *pending = None;
    let req =
        json!({"op":operation(service),"account":account,"password":password,"region":region});
    let (child, input) = open_pipe(state, &req)?;
    *pending = Some(session(child, input, service)?);
    Ok(())
}

#[tauri::command]
pub fn trouver_begin(
    state: tauri::State<State>,
    account: String,
    password: String,
    region: String,
) -> Result<()> {
    begin(&state, TR, account, password, region)
}

const TR: &str = "trouver";
const EC: &str = "ecovacs";
const EU: &str = "eufy";
const TY: &str = "tuya";
const PARTNER_UNSUPPORTED: &str = "Команда недоступна для этого робота.";
fn partner(p: &str) -> bool {
    matches!(p, EC | EU | TY)
}

#[tauri::command]
pub fn partner_begin(
    state: tauri::State<State>,
    service: String,
    account: String,
    password: String,
    region: String,
) -> Result<()> {
    let service = match service.as_str() {
        EC => EC,
        EU => EU,
        TY if password.is_empty() => TY,
        _ => return Err(EXPIRED.into()),
    };
    if account.is_empty() || account.len() > 320 || password.len() > 1024 || region.len() > 8 {
        return Err(EXPIRED.into());
    }
    begin(&state, service, account, password, region)
}

#[tauri::command]
pub fn partner_verify(state: tauri::State<State>, service: String, code: String) -> Result<()> {
    let mut pending = lock(&state.auth)?;
    let login = pending.as_mut().ok_or(EXPIRED)?;
    if login.provider != service
        || !matches!(login.provider, EC | TY)
        || !login.found.as_ref().is_some_and(|v| v["challenge"] == true)
        || if service == EC {
            !(4..=10).contains(&code.len()) || !code.bytes().all(|n| n.is_ascii_digit())
        } else {
            !code.is_empty()
        }
    {
        return Err(EXPIRED.into());
    }
    login.found = None;
    writeln!(
        login.input.as_mut().ok_or(EXPIRED)?,
        "{}",
        json!({"op":"verify","code":code})
    )
    .map_err(|_| EXPIRED.into())
}

const RR: &str = "roborock";
const MV: &str = "movahome";
const DH: &str = "dreamehome";
const RR_OFFLINE: &str = "Нет ответа от Roborock. Проверьте подключение.";
const RR_UNSUPPORTED: &str = "Эта функция Roborock недоступна для выбранного робота.";

fn provider(unit: &str) -> &'static str {
    if unit.starts_with("tr") {
        TR
    } else if unit.starts_with("ec") {
        EC
    } else if unit.starts_with("eu") {
        EU
    } else if unit.starts_with("ty") {
        TY
    } else if unit.starts_with("rr") {
        RR
    } else if unit.starts_with("mv") {
        MV
    } else {
        DH
    }
}

fn operation(service: &str) -> &'static str {
    match service {
        RR => RR,
        TR => TR,
        EC => EC,
        EU => EU,
        TY => TY,
        MV => "mova",
        _ => "dreame",
    }
}

fn offline_message(service: &str) -> &'static str {
    match service {
        RR => RR_OFFLINE,
        TR => "Нет ответа от TROUVER.",
        EC => "Нет ответа от ECOVACS HOME.",
        EU => "Нет ответа от Eufy Clean.",
        TY => "Нет ответа от Smart Life / Tuya.",
        MV => "Нет ответа от MOVAhome. Проверьте подключение.",
        _ => OFFLINE,
    }
}

fn unsupported(service: &str) -> &'static str {
    match service {
        RR => RR_UNSUPPORTED,
        TR => "Это устройство TROUVER пока не поддерживается.",
        EC | EU | TY => PARTNER_UNSUPPORTED,
        MV => "Это устройство MOVAhome пока не поддерживается.",
        _ => UNSUPPORTED,
    }
}

#[tauri::command]
pub fn roborock_begin(state: tauri::State<State>, account: String) -> Result<()> {
    let mut pending = lock(&state.auth)?;
    *pending = None;
    if account.len() > 254 || !account.contains('@') {
        return Err("Проверьте почту аккаунта Roborock.".into());
    }
    let (child, input) = open_pipe(&state, &json!({"op":RR,"account":account}))?;
    *pending = Some(session(child, input, RR)?);
    Ok(())
}

#[tauri::command]
pub fn roborock_verify(state: tauri::State<State>, code: String) -> Result<()> {
    let mut pending = lock(&state.auth)?;
    verify(pending.as_mut().ok_or(EXPIRED)?, &code)
}

fn verify(login: &mut Login, code: &str) -> Result<()> {
    if login.provider != RR
        || !login.found.as_ref().is_some_and(|v| v["codeSent"] == true)
        || !(4..=10).contains(&code.len())
        || !code.bytes().all(|n| n.is_ascii_digit())
    {
        return Err(EXPIRED.into());
    }
    login.found = None;
    writeln!(
        login.input.as_mut().ok_or(EXPIRED)?,
        "{}",
        json!({"op":"verify","code":code})
    )
    .map_err(|_| RR_OFFLINE.into())
}

fn session(
    child: super::privacy::Worker,
    input: std::process::ChildStdin,
    provider: &'static str,
) -> Result<Login> {
    let offline = offline_message(provider);
    let output = lock(&child)?.stdout.take().ok_or(offline)?;
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(output).lines() {
            if tx
                .send(line.map_err(|_| offline.to_owned()).and_then(|s| parse(&s)))
                .is_err()
            {
                break;
            }
        }
    });
    Ok(Login {
        provider,
        child,
        input: Some(input),
        rx,
        found: None,
        persist: false,
        maps: false,
    })
}

pub fn choices(login: &mut Login, reply: Value) -> Result<Value> {
    if partner(login.provider) {
        if reply["provider"] != login.provider {
            return Err(EXPIRED.into());
        }
        if (login.provider == TY && reply["qr"].as_str().is_some_and(|s| s.len() <= 150000))
            || (login.provider == EC && reply["codeSent"] == true)
        {
            login.found = Some(json!({"challenge":true}));
            return Ok(
                json!({"provider":login.provider,"qr":reply["qr"],"codeSent":reply["codeSent"]}),
            );
        }
    }
    if login.provider == RR {
        if reply["provider"] != RR {
            return Err(EXPIRED.into());
        }
        if reply["codeSent"] == true {
            let challenge = json!({"provider":RR,"codeSent":true});
            login.found = Some(challenge.clone());
            return Ok(challenge);
        }
    }
    let devices: Vec<_> = reply["devices"]
        .as_array()
        .ok_or(OFFLINE)?
        .iter()
        .map(|d| {
            let mut item =
                json!({"name": d["name"],"model":d["model"],"supported":d["supported"] == true});
            if login.provider == RR && d["protocol"] == "B01" {
                item["protocol"] = json!("B01");
            }
            item
        })
        .collect();
    let result = json!({"devices":devices,"provider":login.provider});
    login.found = Some(result.clone());
    Ok(result)
}

fn exchange(login: &mut Login, req: Value) -> Result<Value> {
    let input = login.input.as_mut().ok_or(EXPIRED)?;
    writeln!(input, "{req}").map_err(|_| offline_message(login.provider))?;
    receive(login)
}

pub fn valid_unit(unit: &str) -> bool {
    (["dh", "mv", "rr", "tr", "ec", "eu", "ty"]
        .iter()
        .any(|prefix| unit.starts_with(prefix)))
        && unit.len() == 18
        && unit[2..].bytes().all(|b| b.is_ascii_hexdigit())
}

fn store(token: &Value, unit: &str, model: &Value) -> bool {
    let Ok(slot) = account(Some(unit)) else {
        return false;
    };
    if !valid_unit(unit) || !model.is_string() {
        return false;
    }
    let record = if partner(provider(unit)) {
        if token["provider"] != provider(unit)
            || !token["auth"].is_object()
            || token["auth"].get("password").is_some()
        {
            return false;
        }
        json!({"provider":provider(unit),"auth":token["auth"],"model":model})
    } else if provider(unit) == RR {
        if !token["account"].is_string()
            || !token["session"]["rriot"].is_object()
            || !token["session"]["token"].is_string()
        {
            return false;
        }
        json!({"account":token["account"],"session":token["session"],"model":model})
    } else {
        if !token["refresh"].is_string()
            || token["provider"].as_str().unwrap_or(DH) != provider(unit)
        {
            return false;
        }
        json!({"provider":provider(unit),"region":token["region"],"tag":token["tag"],"refresh":token["refresh"],"model":model})
    };
    serde_json::to_vec(&record)
        .is_ok_and(|bytes| keychain::set_generic_password(SERVICE, &slot, &bytes).is_ok())
}

fn receive(login: &mut Login) -> Result<Value> {
    // Renewal events have their own private envelope. Never forward a token to the UI.
    let mut failed = false;
    let offline = offline_message(login.provider);
    loop {
        let mut reply = match login.rx.recv_timeout(Duration::from_secs(60)) {
            Ok(reply) => reply?,
            Err(_) => {
                login.input.take();
                let _ = lock(&login.child)?.kill();
                return Err(offline.into());
            }
        };
        let token = reply.as_object_mut().ok_or(OFFLINE)?.remove("_renew");
        if let Some(token) = token {
            if login.persist {
                let target = login
                    .found
                    .as_ref()
                    .filter(|v| v["unit"].is_string())
                    .unwrap_or(&reply);
                let unit = target["unit"].as_str().ok_or(OFFLINE)?;
                if provider(unit) != login.provider || !store(&token, unit, &target["model"]) {
                    failed = true;
                    login.persist = false;
                }
            }
            if reply.as_object().is_some_and(|obj| obj.is_empty()) {
                continue;
            }
        }
        if failed {
            reply["saveFailed"] = json!(true);
        }
        return Ok(reply);
    }
}

pub fn restore(state: &State, current: &mut Option<Robot>, unit: &str) -> Result<Value> {
    lock(&state.gate)?.allow()?;
    let bytes =
        keychain::get_generic_password(SERVICE, &account(Some(unit))?).map_err(|_| EXPIRED)?;
    let saved: Value = serde_json::from_slice(&bytes).map_err(|_| EXPIRED)?;
    let model = saved["model"].clone();
    let service = provider(unit);
    if service != RR && saved["provider"].as_str().unwrap_or(DH) != service {
        return Err(EXPIRED.into());
    }
    let op = operation(service);
    let (child, input) = open_pipe(state, &json!({"op":op,"resume":saved,"unit":unit}))?;
    let mut login = session(child, input, provider(unit))?;
    login.found = Some(json!({"unit":unit,"model":model}));
    login.persist = true;
    let data = receive(&mut login)?;
    if data["unit"] != unit {
        return Err(EXPIRED.into());
    }
    activate(state, current, login, model, data)
}

pub fn select(
    state: &State,
    current: &mut Option<Robot>,
    index: usize,
    save: bool,
    method: &str,
) -> Result<Value> {
    lock(&state.gate)?.allow()?;
    let mut login = lock(&state.auth)?.take().ok_or(EXPIRED)?;
    if operation(login.provider) != method {
        return Err(EXPIRED.into());
    }
    let item = &login.found.as_ref().ok_or(EXPIRED)?["devices"][index];
    if login.input.is_none() || item["supported"] != true {
        return Err(unsupported(login.provider).into());
    }
    let model = item["model"].clone();
    login.persist = save;
    let data = exchange(
        &mut login,
        json!({"op":"select", "index":index,"save":save}),
    )?;
    activate(state, current, login, model, data)
}

fn activate(
    state: &State,
    current: &mut Option<Robot>,
    mut login: Login,
    model: Value,
    mut data: Value,
) -> Result<Value> {
    if data["model"] != model
        || data["provider"] != login.provider
        || !data["unit"]
            .as_str()
            .is_some_and(|unit| valid_unit(unit) && provider(unit) == login.provider)
    {
        return Err(offline_message(login.provider).into());
    }
    let mut others = lock(&state.others)?;
    let mut cloud = lock(&state.cloud)?;
    let mut map = lock(&state.map)?;
    let mut active = lock(&state.vendor)?;
    lock(&state.gate)?.allow()?;
    if let Some(old) = current.take() {
        others.insert(old.unit(), (old, cloud.take()));
    }
    *map = None;
    if login.persist {
        data["slot"] = data["unit"].clone();
    }
    login.found = Some(json!({"unit":data["unit"],"model":model,"protocol":data["protocol"]}));
    *active = Some(login);
    Ok(data)
}

pub fn map_access(state: &State, unit: &str, enabled: bool) -> Result<()> {
    let mut active = lock(&state.vendor)?;
    let login = active
        .as_mut()
        .filter(|l| l.found.as_ref().is_some_and(|v| v["unit"] == unit))
        .ok_or(EXPIRED)?;
    if enabled {
        if partner(login.provider) {
            return Err(PARTNER_UNSUPPORTED.into());
        }
        if login.found.as_ref().is_some_and(|v| v["protocol"] == "B01") {
            return Err(RR_UNSUPPORTED.into());
        }
        lock(&state.gate)?.allow()?;
    }
    login.maps = enabled;
    Ok(())
}

pub fn roborock_tool(state: &State, unit: &str, op: &str, args: Value) -> Result<Value> {
    let mut active = lock(&state.vendor)?;
    let login = active
        .as_mut()
        .filter(|l| l.provider == RR && l.found.as_ref().is_some_and(|v| v["unit"] == unit))
        .ok_or(EXPIRED)?;
    let size = args.as_object().ok_or(RR_UNSUPPORTED)?.len();
    let byte = |v: &Value| v.as_u64().is_some_and(|n| n <= 255);
    let maps = login.maps && login.found.as_ref().is_some_and(|v| v["protocol"] != "B01");
    let valid = match op {
        "rrHistory" | "rrDock" => size == 0,
        "rrSetDock" => {
            size == 2
                && byte(&args["value"])
                && matches!(
                    args["key"].as_str(),
                    Some("power" | "wash" | "empty" | "dry" | "interval" | "auto")
                )
        }
        "rrFloors" => maps && size == 0,
        "rrFloor" => maps && size == 2 && byte(&args["from"]) && byte(&args["id"]),
        "rrTarget" => {
            let count = match args["kind"].as_str() {
                Some("goto") => 2,
                Some("clean") => 4,
                _ => return Err(RR_UNSUPPORTED.into()),
            };
            maps && size == 4
                && byte(&args["floor"])
                && args["revision"]
                    .as_str()
                    .is_some_and(|s| s.len() == 24 && s.bytes().all(|b| b.is_ascii_hexdigit()))
                && args["coords"].as_array().is_some_and(|p| {
                    p.len() == count && p.iter().all(|v| v.as_u64().is_some_and(|n| n < 2048))
                })
        }
        "rrBarrier" => {
            maps && match args.get("wallIndex") {
                None => size == 4,
                Some(index) => {
                    size == 5 && args["kind"] == "wall" && index.as_u64().is_some_and(|i| i < 10)
                }
            } && byte(&args["floor"])
                && matches!(args["kind"].as_str(), Some("wall" | "zone"))
                && args["revision"]
                    .as_str()
                    .is_some_and(|v| v.len() == 24 && v.bytes().all(|b| b.is_ascii_hexdigit()))
                && args["coords"].as_array().is_some_and(|coords| {
                    coords.len() == 4 && coords.iter().all(|v| v.as_u64().is_some_and(|n| n < 2048))
                })
        }
        _ => false,
    };
    if !valid {
        return Err(RR_UNSUPPORTED.into());
    }
    lock(&state.gate)?.allow()?;
    let result = exchange(login, json!({"op":op,"unit":unit,"args":args}))?;
    match op {
        "rrHistory" if result["runs"].is_array() => {
            Ok(json!({"runs":result["runs"],"skipped":result["skipped"]}))
        }
        "rrDock" if result["settings"].is_array() => Ok(json!({"settings":result["settings"]})),
        "rrFloors" if result["floors"].is_array() => {
            Ok(json!({"floors":result["floors"],"current":result["current"]}))
        }
        "rrTarget" | "rrBarrier" | "rrFloor" | "rrSetDock" if result["ok"] == true => {
            Ok(Value::Null)
        }
        _ => Err(RR_OFFLINE.into()),
    }
}

pub fn zone(state: &State, unit: &str, stamp: u32, area: [i32; 4]) -> Result<()> {
    let mut active = lock(&state.vendor)?;
    let login = active
        .as_mut()
        .filter(|l| {
            l.maps
                && !partner(l.provider)
                && l.provider != RR
                && l.found.as_ref().is_some_and(|v| v["unit"] == unit)
        })
        .ok_or(EXPIRED)?;
    if area[2].saturating_sub(area[0]) < 500 || area[3].saturating_sub(area[1]) < 500 {
        return Err(unsupported(login.provider).into());
    }
    lock(&state.gate)?.allow()?;
    let result = exchange(
        login,
        json!({"op":"zone","unit":unit,"stamp":stamp,"area":area}),
    )?;
    if result["ok"] != true {
        return Err(offline_message(login.provider).into());
    }
    Ok(())
}

pub fn device(state: &State, unit: &str, op: &str, value: u8, rooms: &[u32]) -> Result<Value> {
    let mut active = lock(&state.vendor)?;
    let login = active.as_mut().ok_or(EXPIRED)?;
    if login.found.as_ref().and_then(|v| v["unit"].as_str()) != Some(unit) {
        return Err(EXPIRED.into());
    }
    if op == "disconnect" {
        *active = None;
        return Ok(Value::Null);
    }
    let extra = match (login.provider, op) {
        (RR, "led" | "gentle") | (RR | TY | EC | DH | MV | TR, "childLock") | (EC, "boost") => {
            value <= 1
        }
        (RR | EC | TY | DH | MV | TR, "volume") => value <= 100,
        (TY, "fan") => (1..=4).contains(&value),
        (TY, "water") => (1..=3).contains(&value),
        (EU, "spot") => value == 0,
        _ => false,
    } && rooms.is_empty();
    if partner(login.provider)
        && !extra
        && (!matches!(
            op,
            "poll" | "refresh" | "start" | "resume" | "pause" | "home" | "stop"
        ) || value != 0
            || !rooms.is_empty())
    {
        return Err(PARTNER_UNSUPPORTED.into());
    }
    let rr = login.provider == RR;
    let max_room = if rr { 31 } else { 61 };
    let valid = extra
        || match op {
            "wetness" if !rr && !partner(login.provider) => {
                rooms.is_empty() && (1..=32).contains(&value)
            }
            "enter" | "forward" | "left" | "right" | "exit" if !rr => {
                value == 0 && rooms.is_empty()
            }
            "pose" if !rr => login.maps && value == 0 && rooms.is_empty(),
            "locate" | "stopWash" if rr => value == 0 && rooms.is_empty(),
            "mode" | "pauseWash" | "resumeWash" if rr => false,
            "poll" | "refresh" | "resume" | "pause" | "home" | "stop" | "dust" | "wash" | "dry"
            | "pauseWash" | "resumeWash" | "stopDry" => value == 0 && rooms.is_empty(),
            "map" => login.maps && rooms.is_empty() && value == 0,
            "start" => {
                value == 0
                    && (rooms.is_empty()
                        || (login.maps
                            && rooms.len() <= max_room as usize
                            && rooms.iter().all(|id| (1..=max_room).contains(id))))
            }
            "water" => rooms.is_empty() && (1..=3).contains(&value),
            "mode" | "fan" => rooms.is_empty() && (1..=4).contains(&value),
            _ => false,
        };
    if !valid {
        return Err(unsupported(login.provider).into());
    }
    lock(&state.gate)?.allow()?;
    let mut result = exchange(
        login,
        json!({"op":op,"unit":unit,"value":value,"rooms":rooms}),
    )?;
    match op {
        "pose"
            if result["stamp"].as_u64().is_some()
                && result["bot"]
                    .as_array()
                    .is_some_and(|p| p.len() == 3 && p.iter().all(Value::is_number)) =>
        {
            Ok(json!({"stamp":result["stamp"],"bot":result["bot"]}))
        }
        "map" if result["png"].is_string() && result["rooms"].is_array() => Ok(result),
        "poll" | "refresh" if result["unit"] == unit && result["provider"] == login.provider => {
            result["cloud"] = json!(login.maps);
            if !login.maps {
                result["rooms"] = json!([]);
            }
            Ok(result)
        }
        "poll" | "refresh" => Err(offline_message(login.provider).into()),
        _ if result["ok"] == true => Ok(Value::Null),
        _ => Err(offline_message(login.provider).into()),
    }
}

#[test]
#[cfg(unix)]
fn selected_robot_only_and_no_unrequested_actions() {
    use std::process::{Command, Stdio};
    let state = State::default();
    let mut child = Command::new("sh")
        .args(["-c", r#"
          echo '{"devices":[{"name":"Test","model":"dreame.vacuum.r502ka","supported":true,"did":"private"}]}'
          while IFS= read -r line; do
            case "$line" in
              *'"op":"select"'*|*'"op":"poll"'*) echo '{"provider":"dreamehome","model":"dreame.vacuum.r502ka","unit":"dh0123456789abcdef","status":2,"_renew":{"refresh":"private"}}' ;;
              *'"op":"home"'*|*'"op":"volume"'*|*'"op":"childLock"'*) echo '{"ok":true}' ;;
              *) exit 1 ;;
            esac
          done
        "#])
        .stdin(Stdio::piped()).stderr(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let input = child.stdin.take().unwrap();
    let worker = lock(&state.gate)
        .unwrap()
        .register(child, "dreame")
        .unwrap();
    let mut login = session(worker.clone(), input, DH).unwrap();
    let reply = login
        .rx
        .recv_timeout(Duration::from_secs(3))
        .unwrap()
        .unwrap();
    assert!(
        !choices(&mut login, reply)
            .unwrap()
            .to_string()
            .contains("private")
    );
    *lock(&state.auth).unwrap() = Some(login);
    let mut current = None;
    let selected = select(&state, &mut current, 0, false, "dreame").unwrap();
    assert!(selected.get("_renew").is_none());
    assert_eq!(selected["unit"], "dh0123456789abcdef");
    assert_eq!(
        device(&state, "other", "home", 0, &[]).unwrap_err(),
        EXPIRED
    );
    assert_eq!(
        device(&state, "dh0123456789abcdef", "start", 0, &[3]).unwrap_err(),
        UNSUPPORTED
    );
    assert_eq!(
        device(&state, "dh0123456789abcdef", "drive", 0, &[]).unwrap_err(),
        UNSUPPORTED
    );
    assert_eq!(
        device(&state, "dh0123456789abcdef", "poll", 0, &[]).unwrap()["status"],
        2
    );
    assert!(device(&state, "dh0123456789abcdef", "home", 0, &[]).is_ok());
    for (op, high) in [("volume", 100), ("childLock", 1)] {
        assert!(device(&state, "dh0123456789abcdef", op, high, &[]).is_ok());
        assert!(device(&state, "dh0123456789abcdef", op, high + 1, &[]).is_err());
        assert!(device(&state, "dh0123456789abcdef", op, 0, &[1]).is_err());
    }
    lock(&state.gate).unwrap().blocked = true;
    assert_eq!(
        device(&state, "dh0123456789abcdef", "home", 0, &[]).unwrap_err(),
        super::privacy::BLOCKED
    );
    assert!(device(&state, "dh0123456789abcdef", "disconnect", 0, &[]).is_ok());
    assert!(lock(&worker).unwrap().try_wait().unwrap().is_some());
    assert_eq!(
        device(&state, "dh0123456789abcdef", "poll", 0, &[]).unwrap_err(),
        EXPIRED
    );
}

#[test]
#[cfg(target_os = "macos")]
#[ignore = "Uses a temporary synthetic keychain entry and a mock worker"]
fn remember_rotate_and_forget_keychain() {
    use std::process::{Command, Stdio};
    let unit = format!("dh{:016x}", rand::random::<u64>());
    let slot = account(Some(&unit)).unwrap();
    let model = json!("dreame.vacuum.r502ka");
    let state = State::default();
    struct Cleanup(String);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = keychain::delete_generic_password(SERVICE, &self.0);
        }
    }
    let test_key =
        |refresh: &str| json!({"tag":"test","region":"eu","refresh":refresh,"password":"excluded"});
    assert!(keychain::get_generic_password(SERVICE, &slot).is_err());
    let _cleanup = Cleanup(slot.clone());
    assert!(store(&test_key("one"), &unit, &model));
    let read = || {
        serde_json::from_slice::<Value>(&keychain::get_generic_password(SERVICE, &slot).unwrap())
            .unwrap()
    };
    let first = read();
    assert_eq!(first["refresh"], "one");
    assert_eq!(first["model"], model);
    assert!(first.get("password").is_none());
    let mut child = Command::new("sh")
        .args([
            "-c",
            r#"
      while IFS= read -r line;do
        echo '{"_renew":{"tag":"test","region":"eu","refresh":"two"}}'
        echo '{"unit":"'$1'","provider":"dreamehome","status":2}'
      done
    "#,
            "mock",
            &unit,
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let input = child.stdin.take().unwrap();
    let worker = lock(&state.gate)
        .unwrap()
        .register(child, "dreame")
        .unwrap();
    let mut login = session(worker, input, DH).unwrap();
    login.found = Some(json!({"unit":unit,"model":model}));
    login.persist = true;
    *lock(&state.vendor).unwrap() = Some(login);
    let response = device(&state, &unit, "poll", 0, &[]).unwrap();
    assert!(response.get("_renew").is_none());
    assert_eq!(read()["refresh"], "two");
    super::forget_slot(&state, Some(&unit)).unwrap();
    device(&state, &unit, "poll", 0, &[]).unwrap();
    assert!(keychain::get_generic_password(SERVICE, &slot).is_err());
}

#[test]
#[cfg(unix)]
fn roborock_challenge_device_and_permissions() {
    use std::process::{Command, Stdio};
    let state = State::default();
    let unit = "rr0123456789abcdef";
    assert!(valid_unit(unit));
    assert_ne!(
        account(Some(unit)).unwrap(),
        account(Some("dh0123456789abcdef")).unwrap()
    );
    assert!(!valid_unit("rr-test"));
    let mut child = Command::new("sh").args(["-c", r#"
        echo '{"provider":"roborock","codeSent":true,"email":"private"}'
        while IFS= read -r line; do
          case "$line" in
            *'"code":"012345"'*) echo '{"provider":"roborock","devices":[{"model":"roborock.vacuum.a15","name":"S7","supported":true,"localKey":"private"}]}' ;;
            *'"op":"select"'*|*'"op":"poll"'*) echo '{"unit":"rr0123456789abcdef","provider":"roborock","model":"roborock.vacuum.a15","status":2,"rooms":[{"id":16}],"_renew":{"session":{"token":"private"}}}' ;;
            *'"op":"rrHistory"'*) echo '{"runs":[],"secret":"private"}' ;;
            *'"op":"rrFloors"'*) echo '{"current":0,"floors":[{"id":0}]}' ;;
            *'"op":"map"'*) echo '{"png":"abc","rooms":[{"id":16}]}' ;;
            *'"op":"locate"'*|*'"op":"start"'*) echo '{"ok":true}' ;;
            *) exit 1 ;;
          esac
        done
    "#]).stdin(Stdio::piped()).stderr(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let input = child.stdin.take().unwrap();
    let worker = lock(&state.gate).unwrap().register(child, RR).unwrap();
    let mut login = session(worker, input, RR).unwrap();
    let next = |login: &mut Login| {
        let reply = login
            .rx
            .recv_timeout(Duration::from_secs(3))
            .unwrap()
            .unwrap();
        let data = choices(login, reply).unwrap();
        assert!(!data.to_string().contains("private"));
        data
    };
    assert!(verify(&mut login, "012345").is_err());
    assert_eq!(next(&mut login)["codeSent"], true);
    assert!(verify(&mut login, "xyz").is_err());
    verify(&mut login, "012345").unwrap();
    assert!(verify(&mut login, "012345").is_err());
    assert_eq!(next(&mut login)["devices"][0]["supported"], true);
    *lock(&state.auth).unwrap() = Some(login);
    let response = select(&state, &mut None, 0, false, RR).unwrap();
    assert_eq!(response["provider"], RR);
    assert!(!response.to_string().contains("private"));
    assert_eq!(
        roborock_tool(&state, unit, "rrHistory", json!({})).unwrap(),
        json!({"runs":[],"skipped":null})
    );
    assert!(roborock_tool(&state, unit, "rrFloors", json!({})).is_err());
    assert!(roborock_tool(&state, "rr0000000000000000", "rrHistory", json!({})).is_err());
    assert!(
        roborock_tool(
            &state,
            unit,
            "rrSetDock",
            json!({"key":"command","value":2})
        )
        .is_err()
    );
    assert!(roborock_tool(&state, unit, "rrBarrier", json!({})).is_err());
    assert!(device(&state, unit, "locate", 0, &[]).is_ok());
    assert!(device(&state, unit, "map", 0, &[]).is_err());
    assert!(device(&state, unit, "start", 0, &[16]).is_err());
    assert!(device(&state, unit, "mode", 1, &[]).is_err());
    assert_eq!(
        device(&state, unit, "poll", 0, &[]).unwrap()["rooms"],
        json!([])
    );
    map_access(&state, unit, true).unwrap();
    assert!(roborock_tool(&state, unit, "rrFloors", json!({})).is_ok());
    assert!(device(&state, unit, "map", 0, &[]).is_ok());
    assert!(device(&state, unit, "start", 0, &[16]).is_ok());
    assert!(device(&state, unit, "start", 0, &[32]).is_err());
    assert!(device(&state, "rr0000000000000000", "start", 0, &[]).is_err());
    lock(&state.gate).unwrap().blocked = true;
    assert!(device(&state, unit, "locate", 0, &[]).is_err());
    device(&state, unit, "disconnect", 0, &[]).unwrap();
}

#[test]
#[cfg(target_os = "macos")]
#[ignore = "Uses a temporary synthetic keychain entry"]
fn roborock_scoped_session() {
    let unit = format!("rr{:016x}", rand::random::<u64>());
    let slot = account(Some(&unit)).unwrap();
    let model = json!("roborock.vacuum.a15");
    let token = json!({"account":"test@example.invalid","session":{"token":"private","rriot":{}},"code":"excluded"});
    assert!(keychain::get_generic_password(SERVICE, &slot).is_err());
    assert!(store(&token, &unit, &model));
    let bytes = keychain::get_generic_password(SERVICE, &slot).unwrap();
    super::forget_slot(&State::default(), Some(&unit)).unwrap();
    assert!(keychain::get_generic_password(SERVICE, &slot).is_err());
    let saved: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(saved["session"]["token"], "private");
    assert_eq!(saved["model"], model);
    assert!(saved.get("code").is_none());
}

#[test]
#[cfg(unix)]
fn mova_session_separates_slots_and_checks_live_map_access() {
    use std::process::{Command, Stdio};
    let unit = "mv0123456789abcdef";
    assert!(valid_unit(unit));
    assert_ne!(
        account(Some(unit)).unwrap(),
        account(Some("dh0123456789abcdef")).unwrap()
    );
    assert_eq!(operation(provider(unit)), "mova");
    assert!(!valid_unit("mv00"));
    let state = State::default();
    let mut child = Command::new("sh")
        .args(["-c", r#"
          echo '{"devices":[{"model":"mova.vacuum.r2475a","name":"Hall","supported":true,"did":"private"}]}'
          while IFS= read -r line; do
            case "$line" in
              *'"op":"select"'*) echo '{"provider":"movahome","unit":"mv0123456789abcdef","model":"mova.vacuum.r2475a","_renew":{"refresh":"private"}}' ;;
              *'"op":"pose"'*) echo '{"stamp":7,"bot":[1,2,3],"secret":"private"}' ;;
              *'"op":"zone"'*) echo '{"ok":true}' ;;
              *) exit 1 ;;
            esac
          done
        "#])
        .stdin(Stdio::piped()).stderr(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let input = child.stdin.take().unwrap();
    let worker = lock(&state.gate).unwrap().register(child, "mova").unwrap();
    let mut login = session(worker, input, MV).unwrap();
    let reply = login
        .rx
        .recv_timeout(Duration::from_secs(3))
        .unwrap()
        .unwrap();
    let menu = choices(&mut login, reply).unwrap();
    assert_eq!(menu["provider"], MV);
    assert!(!menu.to_string().contains("private"));
    *lock(&state.auth).unwrap() = Some(login);
    let response = select(&state, &mut None, 0, false, "mova").unwrap();
    assert_eq!(response["provider"], MV);
    assert!(!response.to_string().contains("private"));
    let area = [0, 0, 500, 500];
    assert!(zone(&state, unit, 7, area).is_err());
    assert!(device(&state, unit, "pose", 0, &[]).is_err());
    map_access(&state, unit, true).unwrap();
    assert!(zone(&state, "dh0123456789abcdef", 7, area).is_err());
    assert!(zone(&state, unit, 7, [0, 0, 499, 500]).is_err());
    assert_eq!(
        device(&state, unit, "pose", 0, &[]).unwrap(),
        json!({"stamp":7,"bot":[1,2,3]})
    );
    zone(&state, unit, 7, area).unwrap();
    lock(&state.gate).unwrap().blocked = true;
    assert!(zone(&state, unit, 7, area).is_err());
    assert!(device(&state, unit, "pose", 0, &[]).is_err());
    device(&state, unit, "disconnect", 0, &[]).unwrap();
}
