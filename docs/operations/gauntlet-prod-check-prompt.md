# Production Gauntlet check: prompt for a browser agent

Copy everything below the line into a browser agent that runs in the owner's signed-in Chrome.

---

You are driving my Chrome, where I am already signed in to GitHub (account thepianistdirector) and to tanduna.com. Goal: prove the production Tanduna Gauntlet runs on a real pull request. Do not change any other GitHub setting, do not touch other repositories, and do not enter or reveal any secret. Stop and tell me if a page asks for a password, a 2FA code or a payment.

1. Install the GitHub App on one test repository only.
   - Open https://github.com/apps/tanduna-repositories and choose Install (or Configure if it is already installed on thepianistdirector).
   - Pick "Only select repositories" and add thepianistdirector/tanduna-gauntlet-prod-check. Keep every other repository as it was. Save.
   - If it redirects back to tanduna.com, let it finish.

2. Create the project on Tanduna.
   - Open https://tanduna.com/app/projects/new.
   - Name: "Gauntlet prod check". Visibility: public. Connect the repository thepianistdirector/tanduna-gauntlet-prod-check when the form offers it (or from the project's settings/repository page right after creating it).
   - Write down the project URL.

3. Create one quest (task) in that project: open the project, go to Tasks, then New task (the URL ends in /tasks/new).
   - Title: "Handle empty input in the parser".
   - Goal: "parse('') returns an empty list instead of throwing."
   - Work instructions: "Return [] when the input is an empty string."
   - Acceptance criteria: "parse('') returns []".
   - Allowed paths: src/parser.js
   - Leave the other fields empty and press "Create task".
   - On the task page, if there is a "Size rule" form, choose the smallest size class and save.
   - Make the task ready/open if it is not, then claim it yourself (the Claim button).
   - Write down the quest id (the last part of the task URL).

4. Open a pull request that should pass.
   - On GitHub, open src/parser.js in tanduna-gauntlet-prod-check, click the pencil, and add one line at the top: `// Handles empty input.`
   - Commit to a new branch named `quest/<quest id>` and open a pull request to main.
   - In the PR description add one line: `Quest: <full quest URL>`.
   - Wait up to 3 minutes, then open the PR's Checks tab. Report the status and text of the check named "Tanduna Gauntlet" (Quest link, Claim, Fence, Size, CI), with a screenshot.

5. Open a second pull request that should bounce.
   - Edit docs/notes.md instead (outside the fence), commit to a new branch `fence-test`, open a PR whose description has the same `Quest: <full quest URL>` line.
   - Report the "Tanduna Gauntlet" result and which check failed, with a screenshot.
   - Close this second PR without merging.

6. Optional, only if it is one toggle: in the Cloudflare dashboard, open Web Analytics for tanduna.com and tell me whether automatic injection (the "beacon") is on. Do not change it; just report.

At the end, reply with: the project URL, the quest URL, both PR URLs, each Gauntlet result (pass or which check failed) and the screenshots. If any step failed, give the exact error text and the step number.
