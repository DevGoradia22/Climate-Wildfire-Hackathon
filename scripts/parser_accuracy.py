"""Evaluate parser accuracy against synthetic Post.truth. OWNER: Person A.

Run from repo root: python -m scripts.parser_accuracy
"""

import sys
from pathlib import Path
from typing import List, Set

# Ensure repo root is on sys.path when invoked as `python scripts/parser_accuracy.py`.
_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from backend.ingest.feed import all_posts  # noqa: E402
from backend.ingest.parser import parse  # noqa: E402
from backend.models import DEMO_EVENT, Need, Offer  # noqa: E402


def main() -> None:
    posts = all_posts(DEMO_EVENT)
    total = len(posts)

    kind_correct = 0
    community_correct = 0
    aid_correct = 0
    urgency_total = 0
    urgency_correct = 0
    flag_tp = 0
    flag_total = 0
    low_conf = 0
    misses: List[str] = []

    for post in posts:
        parsed = parse(post)
        truth = post.truth
        if not truth or not parsed:
            continue

        if any(item.parse_confidence < 0.6 for item in parsed):
            low_conf += 1

        true_kind = truth[0]["kind"]
        pred_kind = "need" if isinstance(parsed[0], Need) else "offer"
        if pred_kind == true_kind:
            kind_correct += 1

        true_comm = truth[0]["community"]
        pred_comm = parsed[0].community
        if pred_comm == true_comm:
            community_correct += 1

        if true_kind == "need":
            true_aids: Set[str] = {t["aid_type"] for t in truth}
            pred_aids: Set[str] = {
                item.aid_type for item in parsed if isinstance(item, Need)
            }
            if pred_aids == true_aids:
                aid_correct += 1

            urgency_total += 1
            if isinstance(parsed[0], Need) and parsed[0].urgency == truth[0]["urgency"]:
                urgency_correct += 1

            true_flags: Set[str] = set(truth[0].get("health_flags", []))
            pred_flags: Set[str] = (
                set(parsed[0].health_flags) if isinstance(parsed[0], Need) else set()
            )
            flag_total += len(true_flags)
            flag_tp += len(true_flags & pred_flags)
        else:
            true_aids = set(truth[0]["aid_types"])
            pred_aids = (
                set(parsed[0].aid_types) if isinstance(parsed[0], Offer) else set()
            )
            if pred_aids == true_aids:
                aid_correct += 1

        if (
            pred_kind != true_kind
            or pred_comm != true_comm
            or pred_aids != true_aids
        ):
            misses.append(
                f"{post.id} ({post.channel}): kind={pred_kind}/{true_kind}, "
                f"comm={pred_comm}/{true_comm}, aids={sorted(pred_aids)}/{sorted(true_aids)}"
            )

    print(f"Evaluated {total} posts for {DEMO_EVENT}")
    print(f"  kind accuracy:       {kind_correct}/{total} ({100.0 * kind_correct / total:.1f}%)")
    print(f"  community accuracy:  {community_correct}/{total} ({100.0 * community_correct / total:.1f}%)")
    print(f"  aid_type accuracy:   {aid_correct}/{total} ({100.0 * aid_correct / total:.1f}%)")
    print(f"  urgency accuracy:    {urgency_correct}/{urgency_total} ({100.0 * urgency_correct / urgency_total:.1f}%)")
    flag_recall = (100.0 * flag_tp / flag_total) if flag_total else 100.0
    print(f"  health-flag recall:  {flag_tp}/{flag_total} ({flag_recall:.1f}%)")
    print(f"  low-confidence (<0.6): {low_conf}/{total}")
    if misses:
        print("Mismatches:")
        for line in misses[:10]:
            print(" ", line)


if __name__ == "__main__":
    main()
