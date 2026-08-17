use runner_protocol::RunnerStatus;

use crate::error::{CoreError, Result};

/// Runner-level availability state machine.
///
/// `PAIRING | ONLINE | BUSY | DEGRADED | OFFLINE | REVOKED | UPDATE_REQUIRED`
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StatusMachine {
    pub status: RunnerStatus,
}

impl StatusMachine {
    pub fn pairing() -> Self {
        Self {
            status: RunnerStatus::Pairing,
        }
    }

    pub fn transition(&mut self, next: RunnerStatus) -> Result<()> {
        if self.status == RunnerStatus::Revoked && next != RunnerStatus::Revoked {
            return Err(CoreError::Revoked);
        }
        let allowed = match (self.status, next) {
            (from, to) if from == to => true,
            (_, RunnerStatus::Revoked) => true,
            (RunnerStatus::Revoked, _) => false,
            (RunnerStatus::Pairing, RunnerStatus::Online | RunnerStatus::Offline) => true,
            (
                RunnerStatus::Online,
                RunnerStatus::Busy
                | RunnerStatus::Degraded
                | RunnerStatus::Offline
                | RunnerStatus::UpdateRequired
                | RunnerStatus::Pairing,
            ) => true,
            (
                RunnerStatus::Busy,
                RunnerStatus::Online
                | RunnerStatus::Degraded
                | RunnerStatus::Offline
                | RunnerStatus::UpdateRequired,
            ) => true,
            (
                RunnerStatus::Degraded,
                RunnerStatus::Online
                | RunnerStatus::Busy
                | RunnerStatus::Offline
                | RunnerStatus::UpdateRequired,
            ) => true,
            (
                RunnerStatus::Offline,
                RunnerStatus::Online
                | RunnerStatus::Pairing
                | RunnerStatus::Degraded
                | RunnerStatus::UpdateRequired,
            ) => true,
            (RunnerStatus::UpdateRequired, RunnerStatus::Online | RunnerStatus::Offline) => true,
            _ => false,
        };
        if !allowed {
            return Err(CoreError::InvalidState {
                from: self.status.as_str().into(),
                to: next.as_str().into(),
            });
        }
        self.status = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn revoked_is_terminal() {
        let mut machine = StatusMachine {
            status: RunnerStatus::Online,
        };
        machine.transition(RunnerStatus::Revoked).unwrap();
        assert!(machine.transition(RunnerStatus::Online).is_err());
    }

    #[test]
    fn pairing_to_online() {
        let mut machine = StatusMachine::pairing();
        machine.transition(RunnerStatus::Online).unwrap();
        assert_eq!(machine.status, RunnerStatus::Online);
    }
}
