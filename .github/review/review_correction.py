"""Validate an owner-attested final correction without inventing reviewer approvals."""

import json
import re
from collections.abc import Callable, Iterable, Mapping
from datetime import datetime
from typing import Any

MARK = "<!-- review-fix v1 -->"
RISKS = {"auth", "data", "concurrency", "sandbox", "evaluators", "security", "permissions"}
SHA = re.compile("[0-9a-f]{40}")


def _text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _unique(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    if len(dict(pairs)) != len(pairs):
        raise ValueError("duplicate keys")
    return dict(pairs)


def history(comments: Iterable[Mapping[str, Any]], owner: str, marker: str) -> list[dict[str, Any]]:
    history = []
    seen = set()
    for comment in comments:
        if (comment.get("user") or {}).get("login") != owner:
            continue
        body = str(comment.get("body") or "").strip()
        if not body.startswith(marker.removesuffix(" v1 -->")):
            continue
        stamp = comment["created_at"]
        match = re.fullmatch(re.escape(marker) + r"\s*```json\s*(\{.*\})\s*```\s*", body, re.S)
        if not match or stamp != comment["updated_at"] or comment["id"] in seen:
            raise ValueError("edited or malformed correction evidence")
        seen.add(comment["id"])
        at = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        row = json.loads(match[1], object_pairs_hook=_unique)
        if not at.tzinfo or not isinstance(row, dict):
            raise ValueError("invalid record")
        history.append((at, comment["id"], row))
    return [row for _, _, row in sorted(history)]


def corrected(comments: Iterable[Mapping[str, Any]], owner: str, head: str, base: str,
              author: str, policy: Mapping[str, Any], required: list[str],
              git: Callable[..., str]) -> str | None:
    """Use trusted policy and git objects. Never execute any code from the proposed tree."""
    try:
        rows = history(comments, owner, MARK)
        if not rows or not required or not owner:
            return None
        models = policy["models"]
        final = rows.pop()
        cap = final["round"]
        parent = final["reviewed_parent"]
        if (type(cap) is not int or cap not in (3, 5) or len(rows) != cap * len(required)
                or final["kind"] != "builder_correction" or final["verdict"] != "BUILDER_FIXED"
                or final["head_sha"] != head or final["base_sha"] != base
                or final["author_model"] != author or not _text(final["checks"])
                or models[author] in required or len(set(required)) != len(required)
                or not all(SHA.fullmatch(v) for v in (head, base, parent))):
            return None
        if (cap == 3 and final["risk"] != "ordinary") or (cap == 5 and final["risk"] not in RISKS):
            return None
        # Require a single nonempty corrective commit, with a linear review history.
        lines = git("rev-list", "--first-parent", "--parents", head, "^" + base).splitlines()
        if not lines or lines[0].split() != [head, parent]:
            return None
        order = {line.split()[0]: i for i, line in enumerate(reversed(lines))}

        def paths_between(start: str, end: str) -> list[str]:
            return git("diff", "--no-renames", "--name-only", "-z", start, end).split("\0")

        paths = paths_between(base, head)
        if not paths[0] or not paths_between(parent, head)[0]:
            return None
        risk_paths = tuple(policy["five_round_paths"])
        if not risk_paths or not all(map(_text, risk_paths)):
            return None
        if cap == 3 and any(path.startswith(risk_paths) for path in paths + paths_between(base, parent)):
            return None
        links: set[str] = set()
        last: set[str] = set()
        verdicts = []
        previous = -1
        for n in range(1, cap + 1):
            group = rows[(n-1)*len(required):n*len(required)]
            revision = group[0]["head_sha"]
            if (revision not in order or order[revision] <= previous or revision in (head, base)
                    or (n == cap and revision != parent)):
                return None
            if git("merge-base", base, revision).strip() != base:
                return None
            previous = order[revision]
            families: set[str] = set()
            changes_requested = False
            for row in group:
                reviewer = row["reviewer_model"]
                family = models[reviewer]
                link = row["reviewer_link"].strip()
                findings = row["findings"]
                if (row["kind"] != "round" or row["author_model"] != author
                        or row["base_sha"] != base or row["head_sha"] != revision
                        or type(row["round"]) is not int or row["round"] != n
                        or reviewer in policy.get("author_only", ()) or family not in required
                        or family in families or not link or link in links
                        or row["effort"] != policy["review_effort"][family]
                        or row["verdict"] not in ("APPROVE", "CHANGES")
                        or not isinstance(findings, list) or not all(map(_text, findings))
                        or len(set(findings)) != len(findings)
                        or (row["verdict"] == "CHANGES") != bool(findings)):
                    return None
                links.add(link)
                families.add(family)
                changes_requested |= bool(findings)
                if n == cap:
                    if last.intersection(findings):
                        return None
                    last.update(findings)
                    verdicts.append(f"{family} {row['verdict']}")
            # Extending beyond the ordinary cap requires an open material issue.
            if 3 <= n < cap and not changes_requested:
                return None
        fixes = final["fixes"]
        if not (last and isinstance(fixes, dict) and set(fixes) == last
                and all(item["before_result"] == "FAIL" and item["after_result"] == "PASS"
                        for item in fixes.values())
                and all(_text(item[key]) for item in fixes.values()
                        for key in ("change", "before", "after"))):
            return None
        return f"builder-corrected: r{cap} on {parent[:8]}: " + ", ".join(verdicts)
    except (KeyError, TypeError, ValueError, IndexError, AttributeError, RecursionError):
        return None
