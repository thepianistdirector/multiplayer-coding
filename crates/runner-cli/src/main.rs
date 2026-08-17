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
        /// Edge gateway origin, e.g. http://127.0.0.1:8787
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
        let mut stream = TcpStream::connect((parsed.host.as_str(), parsed.port)).await?;
        stream.write_all(request.as_bytes()).await?;
        stream.write_all(&payload).await?;
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await?;
        parse_response(&buf)
    }

    struct UrlParts {
        host: String,
        host_header: String,
        port: u16,
        path: String,
    }

    impl UrlParts {
        fn parse(url: &str) -> Result<Self, Box<dyn std::error::Error>> {
            let rest = url
                .strip_prefix("http://")
                .ok_or("only http:// gateway URLs are supported by this CLI")?;
            let (hostport, path) = rest.split_once('/').unwrap_or((rest, "/"));
            let (host, port) = if let Some((h, p)) = hostport.split_once(':') {
                (h.to_string(), p.parse()?)
            } else {
                (hostport.to_string(), 80)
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
        let (_, body) = text
            .split_once("\r\n\r\n")
            .or_else(|| text.split_once("\n\n"))
            .ok_or("invalid HTTP response")?;
        if body.trim().is_empty() {
            return Ok(Value::Null);
        }
        Ok(serde_json::from_str(body.trim())?)
    }
}
