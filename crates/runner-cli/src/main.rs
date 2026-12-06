use std::path::PathBuf;

use clap::{Parser, Subcommand};
use runner_core::RunnerEngine;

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
    /// Create a local simulation identity with --offline; gateway pairing is unsupported.
    Pair {
        /// Legacy fixture label; no pairing code is sent or redeemed.
        #[arg(long)]
        code: Option<String>,
        /// Unsupported in this build; supplying a gateway always fails without connecting.
        #[arg(long)]
        gateway: Option<String>,
        /// Explicitly create a local simulation identity without contacting a gateway.
        #[arg(long)]
        offline: bool,
    },
    /// Print runner status as JSON.
    Status,
    /// Stop accepting new leases and pause the current run.
    Pause,
    /// Re-enable new local work after pause or kill; does not restart a cancelled run.
    Resume,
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
    // Reject unsupported enrollment before loading or creating any runner state.
    if let Commands::Pair {
        gateway, offline, ..
    } = &cli.command
    {
        if gateway.is_some() {
            return Err(
                "gateway pairing is not supported in this build; no request was sent".into(),
            );
        }
        if !offline {
            return Err(
                "pairing requires --offline for local simulation; gateway pairing is not supported"
                    .into(),
            );
        }
    }
    let home = cli.home.unwrap_or_else(default_home);
    let mut engine = RunnerEngine::load_or_init(home)?;

    match cli.command {
        Commands::Pair { .. } => {
            let runner_id = engine.pair_offline()?;
            println!(
                "{}",
                serde_json::json!({
                    "status": "ONLINE",
                    "runner_id": runner_id,
                    "mode": "offline",
                    "note": "local simulation identity only; no gateway enrollment"
                })
            );
        }
        Commands::Status => {
            println!("{}", serde_json::to_string_pretty(&engine.view())?);
        }
        Commands::Pause => {
            engine.pause();
            println!("{}", serde_json::to_string_pretty(&engine.view())?);
        }
        Commands::Resume => {
            engine.resume()?;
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
