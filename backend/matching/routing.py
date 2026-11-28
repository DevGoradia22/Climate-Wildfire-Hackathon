"""B2: decide what happens to a parsed item before matching. OWNER: Person B."""

from typing import Optional, Union

from backend.models import ESCALATE_FLAGS, Need, Offer, ReviewItem

LOW_CONFIDENCE = 0.6


def route(item: Union[Need, Offer]) -> Optional[ReviewItem]:
    """Set the item's status and return a ReviewItem if a human must look at it.

    Clinical needs go to formal services and are never matched to a neighbour.
    Low-confidence parses go to the review queue. Offer has no review status, so a
    low-confidence offer stays "open" and the hard rules keep it out of matching.
    """
    if isinstance(item, Need):
        clinical = sorted(ESCALATE_FLAGS.intersection(item.health_flags))
        if clinical:
            item.status = "escalated"
            return ReviewItem(
                id=f"rev_{item.id}", need_id=item.id, reason="clinical_escalation",
                note=f"Route to formal health services ({', '.join(clinical)}).",
            )
        if item.parse_confidence < LOW_CONFIDENCE:
            item.status = "in_review"
            return ReviewItem(
                id=f"rev_{item.id}", need_id=item.id, reason="low_confidence",
                note=f"Parser confidence {item.parse_confidence:.2f}; check the original post.",
            )
        return None

    if item.parse_confidence < LOW_CONFIDENCE:
        return ReviewItem(
            id=f"rev_{item.id}", offer_id=item.id, reason="low_confidence",
            note=f"Parser confidence {item.parse_confidence:.2f}; check the original post.",
        )
    return None
