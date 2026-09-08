use runner_protocol::{
    mock_platform_signing_key, new_uuid_v4, sha256_hex, CommandCategory, CommandPolicy,
    ExecutionManifest, LeaseDelivery, NetworkMode, NetworkPolicy, NetworkPolicyMode, PledgePayload,
    PledgePermissions, RunnerKind, RunnerStatus, Signed, PROTOCOL_VERSION,
};

use crate::{sample_manifest, CoreError, Identity, RunnerEngine};

fn temp_home() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("mp-runner-{}", runner_protocol::random_hex(8)));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

async fn paired_engine() -> (RunnerEngine, std::path::PathBuf) {
    let home = temp_home();
    let mut engine = RunnerEngine::init(home.clone(), RunnerKind::Personal).unwrap();
    engine.pair_offline().unwrap();
    (engine, home)
}

fn delivery_for(
    engine: &RunnerEngine,
    mutate: impl FnOnce(&mut ExecutionManifest),
) -> LeaseDelivery {
    let runner_id = engine.identity().unwrap().stored.runner_id.clone();
    let mut manifest = sample_manifest(&runner_id);
    mutate(&mut manifest);
    let signed = Signed::sign(manifest, &mock_platform_signing_key()).unwrap();
    runner_protocol::issue_lease(
        runner_id,
        signed.payload.accepted_pledge_id.clone(),
        new_uuid_v4(),
        signed,
        300,
    )
    .unwrap()
    .2
}

#[tokio::test]
async fn pairing_reaches_online() {
    let (engine, home) = paired_engine().await;
    assert_eq!(engine.status(), RunnerStatus::Online);
    assert!(engine.view().paired);
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn simulated_run_creates_draft_pr_not_merge() {
    let (mut engine, home) = paired_engine().await;
    let completion = engine.run_simulated().await.unwrap();
    assert!(completion.is_safe_default_result());
    assert!(completion.draft_pr.draft);
    assert!(!completion.merged);
    assert!(!completion.deployed);
    assert_eq!(engine.status(), RunnerStatus::Online);
    assert!(engine.events.iter().any(|e| e.r#type == "draft_pr_created"));
    assert!(engine.events.iter().all(|e| e.r#type != "merged"));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn lease_is_single_use() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    engine.claim_lease(&delivery).unwrap();
    let replay = engine.claim_lease(&delivery).unwrap_err();
    assert!(matches!(replay, CoreError::LeaseReplay));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn lease_delivery_debug_redacts_the_raw_token() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    let raw_token = delivery.token.clone();
    let debug = format!("{delivery:?}");
    assert!(debug.contains("[redacted]"));
    assert!(!debug.contains(&raw_token));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn revoked_runner_cannot_claim() {
    let (mut engine, home) = paired_engine().await;
    engine.revoke().unwrap();
    let delivery = delivery_for(&engine, |_| {});
    let err = engine.claim_lease(&delivery).unwrap_err();
    assert!(matches!(err, CoreError::Revoked));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn manifest_mismatch_is_refused() {
    let (engine, home) = paired_engine().await;
    let delivery = delivery_for(&engine, |_| {});
    let mut other = delivery.signed_manifest.payload.clone();
    other.task_revision_hash = sha256_hex(b"tampered");
    let err = engine
        .refuse_if_manifest_mismatch(&delivery.lease, &other)
        .unwrap_err();
    assert!(matches!(err, CoreError::ManifestMismatch));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn deploy_policy_is_denied() {
    let (mut engine, home) = paired_engine().await;
    let delivery = delivery_for(&engine, |m| m.deploy_allowed = true);
    let err = engine.claim_lease(&delivery).unwrap_err();
    assert!(matches!(err, CoreError::PolicyDenied(_)));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn unrestricted_network_denied_by_default() {
    let (mut engine, home) = paired_engine().await;
    let delivery = delivery_for(&engine, |m| {
        m.network_policy = NetworkPolicy {
            mode: NetworkPolicyMode::UnrestrictedWithManualConfirmation,
            allowlisted_domains: Vec::new(),
        };
    });
    let err = engine.claim_lease(&delivery).unwrap_err();
    assert!(matches!(err, CoreError::PolicyDenied(_)));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn destructive_commands_denied() {
    let (mut engine, home) = paired_engine().await;
    let delivery = delivery_for(&engine, |m| {
        m.command_policy = CommandPolicy {
            allowed_categories: vec![CommandCategory::Destructive],
        };
    });
    let err = engine.claim_lease(&delivery).unwrap_err();
    assert!(matches!(err, CoreError::PolicyDenied(_)));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn pause_blocks_claim() {
    let (mut engine, home) = paired_engine().await;
    engine.pause();
    let delivery = delivery_for(&engine, |_| {});
    assert!(matches!(
        engine.claim_lease(&delivery).unwrap_err(),
        CoreError::Paused
    ));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn timeout_blocks_run() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    engine.claim_lease(&delivery).unwrap();
    if let Some(run) = &mut engine.current_run {
        run.started_at_unix = 1;
        run.max_wall_clock_seconds = 1;
    }
    let err = engine
        .execute(&delivery, &codex_adapter::CodexAdapter::simulated(), true)
        .await
        .unwrap_err();
    assert!(matches!(err, CoreError::TimedOut));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn provider_limit_maps_to_blocked_state() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    engine.claim_lease(&delivery).unwrap();
    let err = engine
        .fail_provider_limit_for_test("usage limit reached")
        .unwrap_err();
    assert!(matches!(err, CoreError::ProviderLimit));
    assert_eq!(
        engine.current_run.as_ref().unwrap().status,
        runner_protocol::RunStatus::BlockedProviderLimit
    );
    assert_eq!(engine.status(), RunnerStatus::Degraded);
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn kill_cancels_busy_run() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    engine.claim_lease(&delivery).unwrap();
    engine.kill().unwrap();
    assert_eq!(
        engine.current_run.as_ref().unwrap().status,
        runner_protocol::RunStatus::Cancelled
    );
    assert!(engine.view().paused);
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn pledge_signature_verifies() {
    let (engine, home) = paired_engine().await;
    let runner_id = engine.identity().unwrap().stored.runner_id.clone();
    let payload = PledgePayload {
        protocol_version: PROTOCOL_VERSION,
        pledge_id: new_uuid_v4(),
        runner_id,
        contributor_id: new_uuid_v4(),
        task_revision_id: new_uuid_v4(),
        task_revision_hash: sha256_hex(b"rev"),
        capability: runner_protocol::CapabilitySelection {
            adapter: "codex".into(),
            model_label: "codex-local".into(),
        },
        max_wall_clock_seconds: 3600,
        max_attempts: 1,
        checkpoint_interval_seconds: 1800,
        auto_start: false,
        permissions: PledgePermissions {
            workspace_write: true,
            network_mode: NetworkMode::None,
            deploy_allowed: false,
            production_secrets_allowed: false,
            auto_merge: false,
            required_approvals: Vec::new(),
        },
        expires_at: runner_protocol::now_rfc3339(),
        nonce: new_uuid_v4(),
    };
    let signed = engine.sign_pledge(payload).unwrap();
    signed.verify().unwrap();
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn raw_lease_token_is_not_persisted() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    engine.claim_lease(&delivery).unwrap();
    engine.save().unwrap();
    let state = std::fs::read_to_string(home.join("state.json")).unwrap();
    assert!(!state.contains(&delivery.token));
    assert!(state.contains(&delivery.lease.token_hash));
    let _ = std::fs::remove_dir_all(home);
}

#[test]
fn identity_round_trip() {
    let home = temp_home();
    let identity = Identity::generate_local(RunnerKind::Personal, "owner");
    identity.save(&home).unwrap();
    let loaded = Identity::load(&home).unwrap();
    assert_eq!(loaded.public_key_hex(), identity.public_key_hex());
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn update_required_refuses_work() {
    let (mut engine, home) = paired_engine().await;
    engine.require_update().unwrap();
    let delivery = delivery_for(&engine, |_| {});
    assert!(matches!(
        engine.claim_lease(&delivery).unwrap_err(),
        CoreError::UpdateRequired
    ));
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn external_and_modified_deliveries_are_rejected_without_writes() {
    let (mut engine, home) = paired_engine().await;
    let forged = delivery_for(&engine, |_| {});
    assert!(matches!(
        engine.claim_lease(&forged),
        Err(CoreError::InvalidSignature)
    ));
    assert!(engine.events.is_empty());
    let delivery = engine.issue_local_simulated_lease().unwrap();
    for changed in ["/tmp/outside", "../outside", "run/child", ""] {
        let mut invalid = delivery.clone();
        invalid.lease.run_id = changed.into();
        assert!(engine.claim_lease(&invalid).is_err());
        assert!(engine.current_run.is_none());
    }
    let mut changed = delivery.clone();
    changed.lease.lease_id = new_uuid_v4();
    assert!(matches!(
        engine.claim_lease(&changed),
        Err(CoreError::InvalidSignature)
    ));
    engine.claim_lease(&delivery).unwrap();
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn execution_is_bound_to_claim_and_cannot_restart_completed_work() {
    let (mut engine, home) = paired_engine().await;
    let delivery = engine.issue_local_simulated_lease().unwrap();
    engine.claim_lease(&delivery).unwrap();
    let adapter = codex_adapter::CodexAdapter::simulated();
    let mut changed = delivery.clone();
    changed.signed_manifest.payload.max_wall_clock_seconds += 1;
    assert!(matches!(
        engine.execute(&changed, &adapter, true).await,
        Err(CoreError::ManifestMismatch)
    ));
    assert!(matches!(
        engine.execute(&delivery, &adapter, false).await,
        Err(CoreError::PolicyDenied(_))
    ));
    engine.execute(&delivery, &adapter, true).await.unwrap();
    let event_count = engine.events.len();
    assert!(engine.execute(&delivery, &adapter, true).await.is_err());
    assert_eq!(engine.events.len(), event_count);
    let _ = std::fs::remove_dir_all(home);
}

#[tokio::test]
async fn revocation_and_pause_stop_execution_after_claim() {
    for revoked in [true, false] {
        let (mut engine, home) = paired_engine().await;
        let delivery = engine.issue_local_simulated_lease().unwrap();
        engine.claim_lease(&delivery).unwrap();
        if revoked {
            engine.revoke().unwrap();
        } else {
            engine.pause();
        }
        let before = engine.events.len();
        assert!(engine
            .execute(&delivery, &codex_adapter::CodexAdapter::simulated(), true)
            .await
            .is_err());
        assert_eq!(engine.events.len(), before);
        let _ = std::fs::remove_dir_all(home);
    }
}
