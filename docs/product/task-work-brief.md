# Quest work brief

The task brief endpoint exports saved project and task instructions as deterministic Markdown. It is a read-only download of the current saved revision. Downloading it does not reserve or claim work, start an agent, verify a model or effort, record token use, run validation, prove completion, or create source-control evidence.

The brief includes the saved project and task identifiers, project slug and name, task title and status, revision number, objective, instructions, acceptance criteria, repository identifier, base commit, allowed and excluded work paths, required validation commands, and expected artifact when those fields exist. It preserves saved Markdown, line breaks, and list order inside bounded Markdown code blocks so an authored unclosed fence cannot consume later brief sections.

The brief opens with the quest's limits, right after its notice: the allowed and excluded work paths, the size budget, then the proof commands. The project and quest details follow.

The saved repository identifier is an internal reference, not a repository location. The current schema has no repository URL or checkout location, so the brief labels the location as not configured and tells the recipient to obtain it from the project maintainer before starting work.

The current task schema has no wave, dependency, required-model, or required-effort fields. The export therefore labels wave as `Unassigned` and the other fields as `Not configured`. It does not infer them from plans, model names, repository URLs, task hashes, or runtime state.

The export omits `secretScope`, network and execution-permission policy, revision hashes and IDs, pledges, leases, runners, credentials, and protocol metadata. GitHub remains authoritative for branches, commits, pull requests, checks, reviews, and releases.
