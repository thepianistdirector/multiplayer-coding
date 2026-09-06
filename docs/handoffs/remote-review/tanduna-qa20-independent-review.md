# QA20 public task dependencies — independent review

**APPROVED. No findings.**

Reviewed the exact two-path /tmp/tanduna-qa20-public-dependencies.patch against committed47f9e51 source only. Primary and subject were not edited.

The public task route already supplies the scoped saved publication summary. Roadmap position is derived from the task's index in its immutable publication snapshot; prerequisites come from that snapshot's saved dependency IDs. The patch renders those existing values through the existing Fact/CodeList helpers, with normal React text escaping and saved ordering. It introduces no mutation, lookup, snapshot/hash change, inferred dependency completion or link to an unavailable task.

Missing roadmap position remains omitted; empty/missing prerequisites retain Not configured. Wave remains explicitly Unassigned. This aligns displayed facts only and does not claim durable waves are implemented.

The focused regression checks roadmap position2, saved prerequisite task-1 and the unchanged Unassigned wave. Root reports the five focused tests are running; this narrow source review did not repeat them or claim their outcome. No provider/production operation or broad suite performed.
