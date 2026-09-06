use std::path::PathBuf;

use clap::{Parser, Subcommand};
use runner_core::RunnerEngine;
use runner_protocol::{DeviceMetadata, RUNNER_VERSION};

#[derive(Parser)]
#[command(
    name = "multiplayer-runner",
    version,
    about = "Headless MULTIPLAYER local runner. Provider credentials stay on this device."
)]
struct Cli {
    /// Runner home directory (identity, hashed lease state, run metadata).
    #[arg(long, env = "MULTIPLAYER_RUNNER_HOME")]
    home: Option<PathBuf>,
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Generate a local keypair and complete pairing with a one-time code.
    Pair {
        #[arg(long)]
        code: String,
        /// Local gateway origin using a loopback IP, e.g. http://127.0.0.1:8787
        #[arg(long)]
        gateway: Option<String>,
        /// Complete pairing locally without contacting a gateway.
        #[arg(long)]
        offline: bool,
    },
    /// Print runner status as JSON.
    Status,
    /// Stop accepting new leases and pause the current run.
    Pause,
    /// Cancel the current run and pause the runner.
    Kill,
    /// Execute a deterministic simulated run (branch + checks + draft PR).
    Run {
        #[arg(long)]
        simulate: bool,
    },
}

#[tokio::main]
async fn main() {
    if let Err(err) = run().await {
        eprintln!("error: {err}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    let cli = Cli::parse();
    let home = cli.home.unwrap_or_else(default_home);
    let mut engine = RunnerEngine::load_or_init(home)?;

    match cli.command {
        Commands::Pair {
            code,
            gateway,
            offline,
        } => {
            let code = code.replace('-', "").to_ascii_uppercase();
            if offline || gateway.is_none() {
                let runner_id = engine.pair_offline()?;
                println!(
                    "{}",
                    serde_json::json!({
                        "status": "ONLINE",
                        "runner_id": runner_id,
                        "mode": "offline",
                        "note": "local identity created; credentials never leave this device"
                    })
                );
                return Ok(());
            }
            let identity = engine.start_pairing()?;
            let body = serde_json::json!({
                "code": code,
                "publicKeyHex": identity.public_key_hex(),
                "device": DeviceMetadata {
                    os: std::env::consts::OS.to_string(),
                    arch: std::env::consts::ARCH.to_string(),
                    runner_version: RUNNER_VERSION.to_string(),
                }
            });
            let gateway = gateway.expect("gateway checked");
            let response = http::post_json(
                &format!("{}/v1/pair/complete", gateway.trim_end_matches('/')),
                &body,
            )
            .await?;
            println!("{}", serde_json::to_string_pretty(&response)?);
            engine.complete_pairing(identity)?;
        }
        Commands::Status => {
            println!("{}", serde_json::to_string_pretty(&engine.view())?);
        }
        Commands::Pause => {
            engine.pause();
            println!("{}", serde_json::to_string_pretty(&engine.view())?);
        }
        Commands::Kill => {
            engine.kill()?;
            println!("{}", serde_json::to_string_pretty(&engine.view())?);
        }
        Commands::Run { simulate } => {
            if !simulate {
                return Err("only --simulate is implemented in this CLI build".into());
            }
            let completion = engine.run_simulated().await?;
            println!("{}", serde_json::to_string_pretty(&completion)?);
        }
    }
    Ok(())
}

fn default_home() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".multiplayer-runner")
}

mod http {
    use std::net::{IpAddr, SocketAddr};

    use serde_json::Value;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    pub async fn post_json(url: &str, body: &Value) -> Result<Value, Box<dyn std::error::Error>> {
        let parsed = UrlParts::parse(url)?;
        let payload = serde_json::to_vec(body)?;
        let request = format!(
            "POST {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            parsed.path,
            parsed.host_header,
            payload.len()
        );
        let mut stream = TcpStream::connect(SocketAddr::new(parsed.host, parsed.port)).await?;
        stream.write_all(request.as_bytes()).await?;
        stream.write_all(&payload).await?;
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await?;
        parse_response(&buf)
    }

    struct UrlParts {
        host: IpAddr,
        host_header: String,
        port: u16,
        path: String,
    }

    impl UrlParts {
        fn parse(url: &str) -> Result<Self, Box<dyn std::error::Error>> {
            if url.chars().any(|c| c.is_control() || c.is_whitespace())
                || url.contains(['@', '\\', '?', '#'])
            {
                return Err("invalid gateway URL".into());
            }
            let rest = url
                .strip_prefix("http://")
                .ok_or("this CLI supports only local loopback http:// gateways")?;
            let (hostport, path) = rest.split_once('/').unwrap_or((rest, ""));
            let (host_text, port_text) = if let Some(ipv6) = hostport.strip_prefix('[') {
                let (host, suffix) = ipv6.split_once(']').ok_or("invalid IPv6 gateway")?;
                if !host.contains(':') {
                    return Err("brackets require an IPv6 gateway".into());
                }
                let port = if suffix.is_empty() {
                    None
                } else {
                    Some(suffix.strip_prefix(':').ok_or("invalid gateway port")?)
                };
                (host, port)
            } else {
                match hostport.split_once(':') {
                    Some((host, port)) => (host, Some(port)),
                    None => (hostport, None),
                }
            };
            let host: IpAddr = host_text
                .parse()
                .map_err(|_| "gateway must use a loopback IP literal")?;
            if !host.is_loopback() {
                return Err("plaintext pairing requires a loopback IP gateway".into());
            }
            let port = match port_text {
                Some(value) if !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) => {
                    let port: u16 = value.parse()?;
                    if port == 0 {
                        return Err("invalid gateway port".into());
                    }
                    port
                }
                Some(_) => return Err("invalid gateway port".into()),
                None => 80,
            };
            Ok(Self {
                host_header: hostport.to_string(),
                host,
                port,
                path: format!("/{path}"),
            })
        }
    }

    fn parse_response(raw: &[u8]) -> Result<Value, Box<dyn std::error::Error>> {
        let text = String::from_utf8_lossy(raw);
        let (headers, body) = text
            .split_once("\r\n\r\n")
            .or_else(|| text.split_once("\n\n"))
            .ok_or("invalid HTTP response")?;
        let mut status_line = headers
            .lines()
            .next()
            .ok_or("invalid HTTP response")?
            .split_whitespace();
        let version = status_line.next().ok_or("invalid HTTP response")?;
        if version != "HTTP/1.1" && version != "HTTP/1.0" {
            return Err("invalid HTTP response version".into());
        }
        let status_text = status_line.next().ok_or("invalid HTTP status")?;
        if status_text.len() != 3 || !status_text.bytes().all(|b| b.is_ascii_digit()) {
            return Err("invalid HTTP status".into());
        }
        let status: u16 = status_text.parse()?;
        if !(200..300).contains(&status) {
            return Err(format!("gateway rejected pairing (HTTP {status})").into());
        }
        if body.trim().is_empty() {
            return Ok(Value::Null);
        }
        Ok(serde_json::from_str(body.trim())?)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn accepts_only_loopback_ip_gateway_destinations() {
            for url in [
                "http://127.0.0.1:8787/v1/pair/complete",
                "http://127.0.0.2/",
                "http://[::1]:8787/v1/pair/complete",
            ] {
                let parsed = UrlParts::parse(url).unwrap();
                assert!(parsed.host.is_loopback());
            }
            assert_eq!(UrlParts::parse("http://127.0.0.1").unwrap().path, "/");
            for url in [
                "http://example.com/",
                "http://localhost/",
                "http://127.0.0.1.example.com/",
                "http://192.168.1.1/",
                "http://0.0.0.0/",
                "http://[::]/",
                "http://[::ffff:127.0.0.1]/",
                "https://127.0.0.1/",
                "http://127.1/",
                "http://2130706433/",
                "http://0177.0.0.1/",
                "http://user@127.0.0.1/",
                "http://127.0.0.1@evil.test/",
                "http://[127.0.0.1]/",
                "http://127.0.0.1:0/",
                "http://127.0.0.1:/",
                "http://127.0.0.1:+80/",
                "http://127.0.0.1:65536/",
                "http://127.0.0.1:80:90/",
                "http://[::1]evil/",
                "http://127.0.0.1/\r\nInjected: yes",
                "http://127.0.0.1/a b",
                "http://127.0.0.1/?host=evil",
                "http://127.0.0.1/#fragment",
                "http://127.0.0.1/\\evil",
            ] {
                assert!(UrlParts::parse(url).is_err(), "accepted {url:?}");
            }
        }

        #[test]
        fn rejects_error_and_redirect_status_before_accepting_body() {
            for status in [101, 301, 302, 400, 401, 403, 500] {
                let raw = format!("HTTP/1.1 {status} Status\r\nContent-Type: application/json\r\n\r\n{{\"runnerId\":\"untrusted\"}}");
                assert!(parse_response(raw.as_bytes()).is_err());
            }
            assert_eq!(
                parse_response(b"HTTP/1.1 200 OK\r\n\r\n{\"runnerId\":\"r1\"}").unwrap()
                    ["runnerId"],
                "r1"
            );
            assert!(parse_response(b"NOTHTTP 200 OK\r\n\r\n{}").is_err());
            assert!(parse_response(b"HTTP/1.1 +200 OK\r\n\r\n{}").is_err());
        }

        #[tokio::test]
        async fn rejects_remote_plaintext_without_connecting() {
            let error = post_json(
                "http://192.0.2.1:8787/v1/pair/complete",
                &serde_json::json!({"code": "TESTCODE"}),
            )
            .await
            .unwrap_err();
            assert!(error.to_string().contains("loopback"));
        }
    }
}
