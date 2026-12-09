# Production Gauntlet check: prompt for a browser agent

**Result (2026-12-09 ~02:00Z): proven.** The quest `tsk_b81f42cd1929a1bd04140c5e5a744061` was self-reviewed (PASSED, three advisory findings), voted, approved and published through MCP, then claimed. The coding agent opened both pull requests with the owner's GitHub account instead of a browser agent:
- [PR #1](https://github.com/thepianistdirector/tanduna-gauntlet-prod-check/pull/1) changes only `src/parser.js`: the "Tanduna Gauntlet" check **passed** (quest link, claim, fence, size 5 of 300 lines, CI).
- [PR #2](https://github.com/thepianistdirector/tanduna-gauntlet-prod-check/pull/2) changes `docs/notes.md`: **bounced** on Fence only; closed without merging.

Tanduna records both verdicts (`tanduna.tasks.get_gauntlet`). PR #1 is left open for the maintainer to merge. The prompt below stays as the browser route for a repeat check.

To repeat the check, use a new quest. Step 1 is done (the App is installed on the test repository). The test project `gauntlet-prod-check` was deleted from tanduna.com on 2026-12-09 at the owner's request, so the browser agent starts at step 2 to create it again, does step 4 with a new title and stops, then have your coding agent finish and publish the quest through MCP:
1. `tanduna.tasks.set_requirements` with the repository (`connectionId` from `tanduna.projects.get`), base branch and full base commit, models, deliverable and testing; then save and submit a plan for it on a new poll (`tanduna.task_plans.save_draft`, `submit_draft`).
2. `tanduna.task_publications.review_brief`; the agent reviews the plan; `tanduna.task_publications.submit_review`.
3. If PASSED: `tanduna.proposals.open_vote`, `vote` with `yes`, `decide` with `approved: true` and `approvedOptionKey: "yes"`.

Then copy everything below the line into a browser agent that runs in the owner's signed-in Chrome, and tell it to start at step 5 (it only claims the published task).

---

You are driving my Chrome, where I am already signed in to GitHub (account thepianistdirector) and to tanduna.com. Goal: prove that the production "Tanduna Gauntlet" check runs on real pull requests. Do not change any other GitHub setting, do not touch other repositories, and do not enter or reveal any secret. Stop and tell me if a page asks for a password, a 2FA code or a payment. If any step does not match what you see, stop and report the step number, the page URL and the exact text on screen.

1. Give the GitHub App access to the test repository only.
   - Open https://github.com/apps/tanduna-repositories and choose Install, or Configure if it is already installed on thepianistdirector.
   - If the installation already has access to "All repositories", change nothing.
   - If it uses "Only select repositories", add thepianistdirector/tanduna-gauntlet-prod-check to the list and keep every repository already there. Save.
   - If it is not installed yet, choose "Only select repositories", pick only thepianistdirector/tanduna-gauntlet-prod-check, and install.

2. Create the project on Tanduna with the repository connected.
   - Open https://tanduna.com/app/projects/new.
   - In the repository step first: keep "Who can see it" on Public, authorize GitHub if asked, then choose thepianistdirector/tanduna-gauntlet-prod-check and wait until it is verified. The details below stay disabled until this is done.
   - Name: Gauntlet prod check. Address: gauntlet-prod-check. Tagline: Test project for the Tanduna Gauntlet GitHub check.
   - Create the project and write down its URL.

3. Check that Tanduna knows my GitHub account.
   - The repository step in step 2 shows "GitHub account <login>". It must be thepianistdirector. If it shows another account or none, stop and report: the Claim check compares that account with the pull request author.

4. Create the quest.
   - Open the project, go to Tasks, then New task.
   - Under the form, the page must say "Pull requests to thepianistdirector/tanduna-gauntlet-prod-check that name this task are checked by the Gauntlet." If it says no repository is connected, stop and report.
   - Title: Handle empty input in the parser
   - Goal: parse('') returns an empty list instead of throwing.
   - Work instructions: Return [] when the input is an empty string.
   - Acceptance criteria: parse('') returns []
   - Allowed paths: src/parser.js
   - Leave the other fields empty and press "Create task". Write down the task id (the last part of the URL).
   - From the task's header, open "Preview page". In the "Size rule" form choose S and press "Save rule".

   - Stop here. Reply with the task URL and wait until I tell you to continue: my coding agent completes the task's plan through Tanduna's MCP before it can pass review.

5. Publish the quest. A new task is a draft and cannot be claimed until it is published.
   - First open the task page. If it already shows Published (my coding agent may have published it through MCP), only press "Claim task" and go to step 6. Otherwise publish it here:
   - Go back to the task's workspace page (not the preview) and follow "Create a poll". Title: Publish the parser quest? Keep the default "Yes or no" kind and create it.
   - Back on the task page, follow "Prepare task plan: Publish the parser quest?". Under "Exact poll option implemented by this plan" choose Yes. The task should already be in the plan; if not, pick it under "Draft task to add" and press "Add task to plan".
   - Press "Save draft plan", tick the confirmation, then press "Submit saved plan for review".
   - Stay on the submitted plan page: the review status and its buttons are shown there. The review may start by itself ("Queued for remote review"): then wait a few minutes and press "Reload saved status". If a "Request Tanduna review" button is offered instead, press it. If the review is unavailable or fails, stop here and report the exact text and any saved reason.
   - When the review passes, open the poll, press "Open voting", choose Yes and press "Cast ballot", then under "Record the decision" choose Yes and press "Approve".
   - Reload the task: it must show as Published. Then press "Claim task".

6. Open a pull request that should pass.
   - On GitHub, open src/parser.js in thepianistdirector/tanduna-gauntlet-prod-check, click the pencil, and add one line at the top: // Handles empty input.
   - Commit to a new branch named quest/<task id> and open a pull request to main.
   - In the pull request description add one line: Quest: <full task URL>
   - Wait up to 3 minutes, then open the pull request's Checks tab. Report the status and text of the check named "Tanduna Gauntlet" (Quest link, Claim, Fence, Size, CI) with a screenshot.

7. Open a second pull request that should bounce.
   - Edit docs/notes.md instead (outside the allowed path), commit to a new branch named fence-test, and open a pull request whose description has the same Quest: <full task URL> line.
   - Report the "Tanduna Gauntlet" result and which check failed, with a screenshot. Then close this pull request without merging.

At the end, reply with the project URL, the task URL, both pull request URLs, each Gauntlet result (pass, or which check failed) and the screenshots. If you stopped early, give the step number and the exact text on screen.
