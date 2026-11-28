"""B2: decide what happens to a parsed item before matching. OWNER: Person B."""

from typing import Optional, Union

from backend.models import ESCALATE_FLAGS, Need, Offer, ReviewItem

LOW_CONFIDENCE = 0.6


def is_unverified(item: Union[Need, Offer]) -> bool:
    """The parser wasn't sure it read the post right. The item is still matched, but people
    see an 'Unverified' tag, and the match only counts once the person who asked confirms."""
    return item.parse_confidence < LOW_CONFIDENCE


def route(item: Union[Need, Offer]) -> Optional[ReviewItem]:
    """Set the item's status and return a note to show with it, if any.

    Clinical needs go to formal health services and are never matched to a neighbour.
    Low-confidence parses stay in matching with an 'unverified' note: there is no
    coordinator to hold them for.
    """
    if isinstance(item, Need):
        clinical = sorted(ESCALATE_FLAGS.intersection(item.health_flags))
        if clinical:
            item.status = "escalated"
            return ReviewItem(
                id=f"rev_{item.id}", need_id=item.id, reason="clinical_escalation",
                note=f"Needs medical services, not a volunteer ({', '.join(clinical)}).",
            )
    if is_unverified(item):
        kind = "need_id" if isinstance(item, Need) else "offer_id"
        return ReviewItem(
            id=f"rev_{item.id}", reason="low_confidence", **{kind: item.id},
            note="Unverified: the post was hard to read automatically. Check details before acting.",
        )
    return None
