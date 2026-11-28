"""Synthetic multi-channel feed. OWNER: Person A. Person B calls next_post(); the signature is frozen."""

from backend.models import DEMO_EVENT, Post

_counter = 0


def next_post(event_id: str = DEMO_EVENT) -> Post:
    """Return the next synthetic post for the live demo."""
    global _counter
    _counter += 1
    # TODO(A): replace with the generated, seeded feed described in plan_backend.md.
    return Post(
        id=f"post_stub_{_counter}",
        event_id=event_id,
        channel="sms",
        text="need insulin refill, evacuated from Creighton, family of 3, no car",
        truth=[],
    )
