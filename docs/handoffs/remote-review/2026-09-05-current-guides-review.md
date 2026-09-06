# Independent source review — current guide corrections

APPROVE `/tmp/tanduna-current-guides.patch`, one GuideContent.tsx delta against6d62b58. Patch checks cleanly against an isolated copy of that committed file. No blocking findings.

The revised text matches current source and owner decisions:
- Saved recommendations show recorded source/method without misclassifying imported reviewed analysis as author-only input or implying provider execution.
- Edit task exists and edits exactly title, goal, instructions and ordered criteria; stale drafts remain available for comparison. Creation's Ready state and no-agent side effect are described accurately.
- Work-instruction text provides a usable temporary place for the public repository URL/base commit while the separate structured fields can remain absent. The guide no longer directs people to unavailable repository configuration controls; it correctly distinguishes creation's paths/commands from the editor preserving them.
- A public repository and established open-source license remain prerequisites, with capacity pledging/execution explicitly still unavailable after they are supplied.
- Contributors can share an actual GitHub PR in a project channel and keep review on GitHub. The guide no longer presents the unconnected repository sync/linked-review or contribution-credit workflow as operational.

No source/primary edits, tests, provider calls, security/Auth/RLS work or deployment actions. Root final build/rendering and the separate followed-Home refresh issue are outside this textual source approval.
