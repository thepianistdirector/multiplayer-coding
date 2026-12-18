"""Offline examples for the trusted status publisher."""
import copy
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from review_bound import evaluate, publish, read_comments

BASE, HEAD = "a" * 40, "b" * 40
OWNER = "thepianistdirector"
FABLE, OPUS = "claude-fable-5-2", "claude-opus-5-5"
ASTRA, NEON = "gpt-6.3-astra", "gemini-4-neon"


def pull(author=FABLE):
    return {"body": f"Description\nBuilt-by: {author}\r\n", "state": "open", "user": {"login": OWNER},
            "head": {"sha": HEAD}, "base": {"sha": BASE, "ref": "main"}}


def vote(model, n=1, author=FABLE, **changes):
    row = dict(head_sha=HEAD, base_sha=BASE, author_model=author, reviewer_model=model,
               effort="high" if model == OPUS else "medium", round=1, verdict="APPROVE",
               fixed=0, declined=0, reviewer_link=f"t3-thread://v2/env/{model}-{n}")
    row.update(changes)
    stamp = "2026-12-17T10:00:00Z"
    return {"id": n, "user": {"login": OWNER}, "created_at": stamp, "updated_at": stamp,
            "body": "<!-- review-bound v1 -->\n```json\n" + json.dumps(row) + "\n```"}


class BindingTests(unittest.TestCase):
    def result(self, comments, pr=None):
        return evaluate(pr or pull(), comments, OWNER, BASE, lambda *_: "")

    def test_pairs(self):
        for author, first in [(FABLE, ASTRA), (OPUS, ASTRA), (ASTRA, OPUS)]:
            with self.subTest(author=author):
                pair = [vote(first, author=author), vote(NEON, 2, author)]
                self.assertTrue(self.result(pair, pull(author)))
                self.assertFalse(self.result(pair[:1], pull(author)))
                self.assertFalse(self.result(pair[1:], pull(author)))

    def test_invalid_or_edited_record_cannot_reuse_earlier_approval(self):
        pair = [vote(ASTRA), vote(NEON, 2)]
        for field, value in [("verdict", "CHANGES"), ("effort", "low"), ("round", True),
                             ("head_sha", BASE), ("base_sha", HEAD), ("reviewer_link", " "),
                             ("reviewer_model", OPUS), ("reviewer_model", FABLE),
                             ("author_model", OPUS), ("reviewer_model", "unknown"),
                             ("reviewer_link", f"t3-thread://v2/env/{ASTRA}-1")]:
            with self.subTest(field=field, value=value):
                self.assertFalse(self.result(pair + [vote(NEON, 3, **{field: value})]))
        bad = vote(NEON, 3)
        bad["updated_at"] = "2026-12-17T11:00:00Z"
        self.assertFalse(self.result(pair + [bad]))
        bad["body"] = "<!-- review-bound v1 -->\ninvalid"
        self.assertFalse(self.result(pair + [bad]))
        bad["user"]["login"] = "someone-else"
        self.assertTrue(self.result(pair + [bad]))

    def test_rebinding_and_author(self):
        pair = [vote(ASTRA), vote(NEON, 2)]
        for body in ["", "Built-by: unknown", "Built-by: " + NEON,
                     pull()["body"] + "Built-by: " + OPUS]:
            self.assertFalse(self.result(pair, dict(pull(), body=body)))
        pair[1]["user"]["login"] = "outside"
        self.assertFalse(self.result(pair))
        self.assertFalse(self.result([vote(ASTRA), vote(NEON, 2, round=2)]))
        self.assertTrue(self.result([vote(NEON, 1, head_sha="c"*40),
                                     vote(ASTRA, 2, round=2), vote(NEON, 3, round=2)]))

    def test_paging(self):
        pages = [[{}] * 100, [vote(NEON)]]
        self.assertEqual(len(read_comments(lambda path: pages.pop(0), 314)), 101)
        self.assertFalse(pages)

    def test_status_is_bound_to_live_head_and_fails_closed(self):
        pr = pull()
        pair = [vote(ASTRA), vote(NEON, 2)]
        posts = []

        def api(path, data=None):
            if data:
                self.assertEqual(path, f"statuses/{HEAD}")
                self.assertEqual(data["context"], "review-bound")
                posts.append(data["state"])
            elif path == "pulls/314":
                return copy.deepcopy(pr)
            elif path.startswith("issues/314/comments?"):
                return pair
            else:
                self.fail(path)

        publish(api, 314, OWNER, lambda *_: BASE)
        self.assertEqual(posts, ["pending", "success"])
        pair.pop()
        publish(api, 314, OWNER, lambda *_: BASE)
        self.assertEqual(posts[-1], "pending")
        pair.append(vote(NEON, 2))
        def moved(*args):
            pr["head"]["sha"] = "c" * 40
            return BASE
        publish(api, 314, OWNER, moved)
        self.assertNotEqual(posts[-1], "success")

    def test_community_pr_needs_two_owner_attested_reviews(self):
        external = dict(pull(), body="Add a link", user={"login": "contributor"})
        reviews = [vote(ASTRA, author="human"), vote(NEON, 2, "human")]
        self.assertTrue(self.result(reviews, external))
        self.assertFalse(self.result(reviews, pull("human")))
        self.assertFalse(self.result(reviews, dict(external, body="Built-by: " + ASTRA)))

    def test_corrective_commit_against_real_git_history(self):
        from test_review_correction import comments, sample
        with tempfile.TemporaryDirectory() as directory:
            def git(*args):
                return subprocess.check_output(
                    ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org", *args],
                    cwd=directory, text=True)

            git("init", "-q")
            commits = []
            for n in range(5):
                Path(directory, "note").write_text(str(n))
                git("add", "note")
                git("commit", "-qm", f"Change {n}")
                commits.append(git("rev-parse", "HEAD").strip())
            pr = pull(ASTRA)
            pr["head"]["sha"] = commits[-1]
            pr["base"]["sha"] = commits[0]
            rows = sample(3)
            for row in rows:
                row.update(author_model=ASTRA, base_sha=commits[0])
                if row["kind"] == "round":
                    row.update(head_sha=commits[row["round"]],
                               reviewer_model=OPUS if row["reviewer_model"] == "opus" else NEON)
                else:
                    row.update(head_sha=commits[-1], reviewed_parent=commits[-2])
            actual = evaluate(pr, comments(rows), "owner", commits[0], git)
            self.assertIn("builder-corrected", actual)
            rows[-1]["reviewed_parent"] = commits[2]
            self.assertFalse(evaluate(pr, comments(rows), "owner", commits[0], git))

    def test_failed_read_invalidates_previous_status(self):
        states = []

        def api(path, data=None):
            if data:
                states.append(data["state"])
            elif path.startswith("pulls/"):
                return pull()
            else:
                raise TimeoutError

        with self.assertRaises(TimeoutError):
            publish(api, 314, OWNER, lambda *_: BASE)
        self.assertEqual(states, ["pending", "error"])
