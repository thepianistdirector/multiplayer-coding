"""Offline correction gate examples. The real gate still requires the merge suite."""

import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from review_correction import MARK, corrected  # noqa: E402

BASE, HEAD = "b" * 40, "f" * 40
POLICY = {"models": {"astra": "a", "opus": "o", "neon": "n", "other": "o"},
          "author_only": ["other"], "five_round_paths": ["platform/"],
          "review_effort": {"o": "high", "n": "medium"}}
OWNER = "owner"


def revision(n):
    return str(n) * 40


def sample(limit=3):
    rows = []
    for n in range(1, limit+1):
        for model in ["opus", "neon"]:
            rows.append(dict(kind="round", author_model="astra", reviewer_model=model,
                             base_sha=BASE, head_sha=revision(n), reviewer_link=f"user://{model}/{n}",
                             round=n, effort="high" if model=="opus" else "medium",
                             verdict="CHANGES" if model=="opus" else "APPROVE",
                             findings=[f"{n}-1"] if model=="opus" else []))
    rows.append(dict(kind="builder_correction", author_model="astra", base_sha=BASE, head_sha=HEAD,
                     reviewed_parent=revision(limit), verdict="BUILDER_FIXED", round=limit,
                     risk="data" if limit==5 else "ordinary",
                     fixes={f"{limit}-1":dict(change="Reject an ambiguous selection",
                                              before_result="FAIL", after_result="PASS",
                                              before="test_missing failed on the parent",
                                              after="test_missing passed on the corrected head")},
                     checks="Build and focused test passed"))
    return rows


def comments(rows):
    return [{"id": n, "user": {"login": OWNER}, "created_at": f"2026-12-12T10:00:{n:02d}Z",
             "updated_at": f"2026-12-12T10:00:{n:02d}Z",
             "body": MARK+"\n```json\n"+json.dumps(row)+"\n```"} for n,row in enumerate(rows,1)]


class CorrectionTests(unittest.TestCase):
    def verify(self, rows, *, limit=3, paths=("src/app.py",), parents=None, diff=True):
        chain = [revision(n) for n in range(1,limit+1)]
        def git(*args):
            if args[0] == "merge-base":
                return BASE
            if args[0] == "rev-list":
                return "\n".join([HEAD+" "+(parents or chain[-1])] + [
                    sha+" "+(chain[i-1] if i else BASE) for i,sha in reversed(list(enumerate(chain)))])
            self.assertEqual(args[0],"diff")
            return "\0".join(paths) if diff else ""
        return corrected(rows, OWNER, HEAD, BASE, "astra", POLICY, ["o","n"], git)

    def test_only_after_the_final_review(self):
        for n in [3,5]:
            paths = ["platform/p.py"] if n == 5 else ["docs/guide.md"]
            evidence = comments(sample(n))
            self.assertTrue(self.verify(evidence,limit=n,paths=paths))
            self.assertFalse(self.verify(evidence[:-1],limit=n,paths=paths))
            self.assertFalse(self.verify(evidence[1:],limit=n,paths=paths))
            self.assertFalse(self.verify(evidence+evidence[-1:],limit=n,paths=paths))

    def test_wrong_binding_or_incomplete_evidence(self):
        rows = sample()
        for index,key,value in [
            (-1,"reviewed_parent",HEAD), (-1,"head_sha",BASE), (-1,"verdict","APPROVE"),
            (-1,"base_sha",HEAD), (-1,"checks","  "), (-1,"fixes",{}), (-1,"author_model","opus"),
            (-1,"risk","auth"), (-1,"risk",None), (-1,"round",True), (-1,"round",4),
            (-2,"head_sha",HEAD), (-2,"verdict","PENDING"), (-2,"effort","low"),
            (-2,"reviewer_model","astra"), (-2,"reviewer_model","other"),
            (-2,"reviewer_model","unlisted"), (-2,"base_sha",HEAD),
            (-3,"findings",["3-1","open"]), (-3,"findings",[]), (-3,"findings",[" "]),
            (0,"reviewer_link",rows[-2]["reviewer_link"]), (0,"reviewer_model","neon"),
            (0,"round",True), (0,"author_model","opus"), (1,"head_sha",revision(2))
        ]:
            changed = copy.deepcopy(rows)
            changed[index][key] = value
            with self.subTest(index=index,key=key,value=value):
                self.assertFalse(self.verify(comments(changed)))
        for field in ["before","after","change","before_result","after_result"]:
            changed = copy.deepcopy(rows)
            changed[-1]["fixes"]["3-1"][field] = ""
            self.assertFalse(self.verify(comments(changed)))

    def test_extension_requires_material_changes_from_the_previous_round(self):
        for n in (3, 4):
            rows = sample(5)
            rows[(n-1)*2].update(verdict="APPROVE",findings=[])
            self.assertFalse(self.verify(comments(rows),limit=5))
        for field in ("before_result", "after_result"):
            rows = sample()
            rows[-1]["fixes"]["3-1"][field] = "not run"
            self.assertFalse(self.verify(comments(rows)))

    def test_unchanged_or_untrusted(self):
        valid = comments(sample())
        self.assertFalse(self.verify(valid, paths=["platform/a.py"]))
        self.assertFalse(self.verify(valid, parents=revision(2)))
        self.assertFalse(self.verify(valid, parents=revision(3)+" "+BASE))
        self.assertFalse(self.verify(valid, diff=False))
        for n in [0,-1]:
            for field,value in [("user",{"login":"outsider"}),("updated_at","2026-12-12T11:00:00Z"),
                                ("body",MARK+"\ninvalid")]:
                changed = copy.deepcopy(valid)
                changed[n][field] = value
                self.assertFalse(self.verify(changed))
        valid[0]["created_at"] = valid[0]["updated_at"] = "2026-12-12T11:00:00Z"
        self.assertFalse(self.verify(valid))


if __name__ == "__main__":
    unittest.main()
