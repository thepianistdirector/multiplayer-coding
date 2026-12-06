use std::io::Write;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Command, Output};
use std::sync::mpsc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

struct TestHome(PathBuf);
impl TestHome {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!(
            "tanduna-cli-pairing-test-{}-{}",
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        )))
    }
    fn command(&self) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_multiplayer-runner"));
        command.arg("--home").arg(&self.0);
        command
    }
}
impl Drop for TestHome {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn json_success(output: Output) -> serde_json::Value {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn gateway_pairing_is_rejected_before_network_or_state_creation() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let gateway = format!("http://{}", listener.local_addr().unwrap());
    let (stop, done) = mpsc::channel();
    // Reply if a regression connects, so this test fails instead of hanging on HTTP I/O.
    let server = std::thread::spawn(move || {
        let mut contacted = false;
        loop {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    contacted = true;
                    stream
                        .set_write_timeout(Some(Duration::from_secs(1)))
                        .unwrap();
                    let _ = stream.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    );
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    if !matches!(done.try_recv(), Err(mpsc::TryRecvError::Empty)) {
                        return contacted;
                    }
                    std::thread::sleep(Duration::from_millis(5));
                }
                Err(error) => panic!("{error}"),
            }
        }
    });
    for offline in [false, true] {
        let home = TestHome::new();
        let mut command = home.command();
        command.args(["pair", "--code", "TESTCODE", "--gateway", &gateway]);
        if offline {
            command.arg("--offline");
        }
        let result = command.output().unwrap();
        assert!(!result.status.success());
        assert!(result.stdout.is_empty());
        assert!(
            String::from_utf8_lossy(&result.stderr).contains("gateway pairing is not supported")
        );
        assert!(!home.0.exists(), "unsupported pairing created runner state");
    }
    stop.send(()).unwrap();
    assert!(
        !server.join().unwrap(),
        "unsupported pairing contacted the gateway"
    );
}

#[test]
fn missing_offline_flag_does_not_silently_pair() {
    let home = TestHome::new();
    let result = home
        .command()
        .args(["pair", "--code", "TESTCODE"])
        .output()
        .unwrap();
    assert!(!result.status.success());
    assert!(result.stdout.is_empty());
    assert!(String::from_utf8_lossy(&result.stderr).contains("requires --offline"));
    assert!(!home.0.exists());
}

#[test]
fn unsupported_pairing_preserves_existing_identity_and_pause() {
    let home = TestHome::new();
    json_success(home.command().args(["pair", "--offline"]).output().unwrap());
    json_success(home.command().arg("pause").output().unwrap());
    let paths = ["state.json", "identity.json", "runner.ed25519"];
    let before: Vec<_> = paths
        .iter()
        .map(|path| std::fs::read(home.0.join(path)).unwrap())
        .collect();
    for args in [
        vec!["pair", "--code", "TESTCODE"],
        vec![
            "pair",
            "--code",
            "TESTCODE",
            "--gateway",
            "http://127.0.0.1:1",
        ],
    ] {
        assert!(!home.command().args(args).output().unwrap().status.success());
        for (index, path) in paths.iter().enumerate() {
            assert!(
                std::fs::read(home.0.join(path)).unwrap() == before[index],
                "unsupported pairing changed {path}"
            );
        }
    }
    let state = json_success(home.command().arg("status").output().unwrap());
    assert_eq!(state["paired"], true);
    assert_eq!(state["paused"], true);
}

#[test]
fn offline_simulation_remains_available() {
    let home = TestHome::new();
    let pairing = json_success(
        home.command()
            .args(["pair", "--offline", "--code", "LOCAL"])
            .output()
            .unwrap(),
    );
    assert_eq!(pairing["mode"], "offline");
    let completion = json_success(home.command().args(["run", "--simulate"]).output().unwrap());
    assert_eq!(completion["draftPr"]["draft"], true);
    assert_eq!(completion["merged"], false);
    assert_eq!(completion["deployed"], false);
}

#[test]
fn pause_and_kill_can_resume_after_process_restart() {
    let home = TestHome::new();
    let pairing = json_success(home.command().args(["pair", "--offline"]).output().unwrap());
    for action in ["pause", "kill"] {
        json_success(home.command().args(["run", "--simulate"]).output().unwrap());
        let paused = json_success(home.command().arg(action).output().unwrap());
        assert_eq!(paused["paused"], true);
        // Every command is a new process: pause must persist, and only resume clears it.
        let restarted = json_success(home.command().arg("status").output().unwrap());
        assert_eq!(restarted["paused"], true);
        let blocked = home.command().args(["run", "--simulate"]).output().unwrap();
        assert!(!blocked.status.success());
        assert!(String::from_utf8_lossy(&blocked.stderr).contains("runner is paused"));
        let resumed = json_success(home.command().arg("resume").output().unwrap());
        assert_eq!(resumed["paused"], false);
        assert_eq!(resumed["runnerId"], pairing["runner_id"]);
        let restarted = json_success(home.command().arg("status").output().unwrap());
        assert_eq!(restarted["paused"], false);
        let completion = json_success(home.command().args(["run", "--simulate"]).output().unwrap());
        assert_eq!(completion["draftPr"]["draft"], true);
        assert_eq!(completion["merged"], false);
        assert_eq!(completion["deployed"], false);
    }
}
