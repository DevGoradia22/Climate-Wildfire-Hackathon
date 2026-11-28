"""Text -> structured Needs/Offers. OWNER: Person A. Person B calls parse(); the signature is frozen."""

from typing import List, Union

from backend.models import Need, Offer, Post


def parse(post: Post) -> List[Union[Need, Offer]]:
    """Turn one raw post into zero or more Needs/Offers (one Need per aid type)."""
    # TODO(A): keyword parser first, then the optional model-based parser.
    return [
        Need(
            id=f"{post.id}_n1",
            event_id=post.event_id,
            community="Creighton",
            aid_type="chronic_care_medication",
            urgency="immediate",
            household_id=post.id,
            household_size=3,
            health_flags=["medication", "no_vehicle"],
            source_post_id=post.id,
            parse_confidence=0.9,
        )
    ]
