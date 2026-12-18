"""Publish repository-owner attestations. Never import or check out the proposed tree."""
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.request import Request, urlopen

from review_correction import MARK, SHA, corrected, history

POLICY = json.loads(Path(__file__).resolve().parents[1].joinpath("review-models.json").read_text())
APPROVAL = "<!-- review-bound v1 -->"


def evaluate(pr, comments, owner, base, git):
    """Return a success description, an empty string for invalid evidence or None while waiting."""
    try:
        head = pr["head"]["sha"]
        models = POLICY["models"]
        rows = history(comments, owner, APPROVAL)
        fixes = history(comments, owner, MARK)
        lines = [line.strip() for line in (pr["body"] or "").splitlines()
                 if line.strip().lower().startswith("built-by:")]
        if len(lines) > 1:
            return ""
        if lines:
            author = re.fullmatch(r"Built-by:\s*(\S+)", lines[0])[1]
        elif pr["user"]["login"] == owner:
            return ""
        elif fixes or rows:
            # A contributor need not know our internal tooling. The owner attests authorship.
            author = (fixes or rows)[-1]["author_model"]
        else:
            return None
        family = models[author]
        if family not in ("claude", "astra", "human") or (
                family == "human" and pr["user"]["login"] == owner):
            return ""
        required = ["claude" if family == "astra" else "astra", "neon"]
        if fixes:
            if rows:
                return ""
            if fixes[-1].get("kind") == "round":
                return None
            return corrected(comments, owner, head, base, author, POLICY, required, git) or ""

        latest = {}
        for row in rows:
            reviewer = row["reviewer_model"]
            group = models[reviewer]
            if (group not in required or reviewer in POLICY["author_only"]
                    or row["effort"] != POLICY["review_effort"][group]
                    or row["author_model"] != author
                    or not SHA.fullmatch(row["head_sha"]) or not SHA.fullmatch(row["base_sha"])
                    or type(row["round"]) is not int or not 1 <= row["round"] <= 5
                    or row["verdict"] not in ("APPROVE", "CHANGES")
                    or not isinstance(row["reviewer_link"], str) or not row["reviewer_link"].strip()
                    or any(type(row[k]) is not int or row[k] < 0 for k in ("fixed", "declined"))):
                return ""
            latest[group] = row
        current = [r for r in latest.values() if r["head_sha"] == head and r["base_sha"] == base]
        if any(r["verdict"] != "APPROVE" for r in current):
            return ""
        if len(current) < len(required):
            return None
        if (len({r["round"] for r in current}) != 1
                or len({r["reviewer_link"].strip() for r in current}) != len(required)):
            return ""
        return "Approved by " + " and ".join(required) + " on " + head[:10]
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, RecursionError):
        return ""


def read_comments(api, number):
    rows = []
    page = 1
    while True:
        batch = api(f"issues/{number}/comments?per_page=100&page={page}")
        rows.extend(batch)
        if len(batch) < 100:
            return rows
        page += 1


def publish(api, number, owner, git):
    pr = api(f"pulls/{number}")
    if pr["state"] != "open" or pr["base"]["ref"] != "main":
        return
    head = pr["head"]["sha"]
    tip = pr["base"]["sha"]
    if not SHA.fullmatch(head) or not SHA.fullmatch(tip):
        raise ValueError("Invalid commit identifier")

    def status(state, description):
        api(f"statuses/{head}", {"context": "review-bound", "state": state,
                                 "description": description[:140]})

    status("pending", "Checking independent reviews")
    try:
        base = git("merge-base", tip, head).strip()
        if not SHA.fullmatch(base) or base == head:
            raise ValueError("Missing review range")
        result = evaluate(pr, read_comments(api, number), owner, base, git)
        live = api(f"pulls/{number}")
        if (live["state"] != "open" or live["head"]["sha"] != head
                or live["base"]["sha"] != tip or live["base"]["ref"] != "main"
                or live["body"] != pr["body"]):
            status("pending", "Pull request changed during verification")
        elif result is None:
            status("pending", "Waiting for independent reviews on " + head[:10])
        elif result:
            status("success", result)
        else:
            status("failure", "Check Built-by and owner review evidence for this revision")
    except Exception:
        status("error", "Could not verify review evidence")
        raise


def main():
    repo = os.environ["GITHUB_REPOSITORY"]
    owner = repo.split("/")[0]
    owner_id = int(os.environ["GITHUB_REPOSITORY_OWNER_ID"])
    token = os.environ.pop("GH_TOKEN")
    number = int(os.environ["PR_NUMBER"])

    def api(path, data=None):
        req = Request(f"https://api.github.com/repos/{repo}/{path}",
                      data=json.dumps(data).encode() if data else None,
                      headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        with urlopen(req, timeout=20) as response:
            value = json.load(response)
        if path.startswith("issues/"):
            # Keep page lengths intact while ignoring other accounts, even after a rename.
            for comment in value:
                if (comment.get("user") or {}).get("id") != owner_id:
                    comment["user"] = {}
        return value

    fetched = False

    def git(*args):
        nonlocal fetched
        if not fetched:
            # Public repository. Fetch objects only, with no token, never a working tree.
            subprocess.run(["git", "fetch", "--no-tags", "origin", "refs/heads/main",
                            f"refs/pull/{number}/head"], check=True)
            fetched = True
        return subprocess.check_output(["git", *args], encoding="utf8", errors="surrogateescape")

    publish(api, number, owner, git)


if __name__ == "__main__":
    main()
