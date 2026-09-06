# Scheduled QA repeat — launch route review

APPROVED for the bounded argument change in `/home/codex/tanduna-work/qa/run-round.py`.

Read-only inspection confirms the Codex argv explicitly retains `--model gpt-6-astra`, `-c model_reasoning_effort="medium"`, and adds the correctly formed TOML setting `-c forced_login_method="chatgpt"`. Each setting is a separate argv value; no shell quoting is involved. No functional launch defect found in this addition.

The child environment is constructed from the existing HOME/PATH/LANG/USER/LOGNAME/XDG_RUNTIME_DIR/DBUS_SESSION_BUS_ADDRESS allowlist plus the fixed Node/browser paths. API-key/provider credential environment variables are not forwarded by that construction. Existing HOME allows the already authenticated installation to use its existing login; this review did not read or copy any credential/cache or private environment values. The explicit ChatGPT setting matches the owner-authorized existing account route; actual scheduled execution remains evidence to collect, not inferred from argv.

The source still records Astra/medium, uses max_workers=2 and the existing 900-second per-process timeout. No model/effort/concurrency/timeout/schedule edit was performed by the reviewer. Root reports Python compilation passed. This review did not execute/import the runner, start a QA/model/provider invocation or change the timer.
