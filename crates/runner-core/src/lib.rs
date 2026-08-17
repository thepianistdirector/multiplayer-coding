//! MULTIPLAYER local runner core.
//!
//! Pairing, lease claim, policy enforcement, and execution orchestration.
//! Provider credentials never leave the device.

mod engine;
mod error;
mod identity;
mod persist;
mod policy;
mod state;

pub use engine::{sample_manifest, RunnerEngine, StatusView};
pub use error::{CoreError, Result};
pub use identity::Identity;
pub use policy::RunnerPolicy;
pub use state::StatusMachine;

pub use runner_protocol::{RunnerKind, RunnerStatus, PROTOCOL_VERSION, RUNNER_VERSION};

#[cfg(test)]
mod tests;
