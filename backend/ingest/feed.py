"""Synthetic multi-channel feed. OWNER: Person A. Person B calls next_post(); the signature is frozen."""

from typing import Dict, List, Optional

from backend.ingest.generator import generate_posts
from backend.models import DEMO_EVENT, Post

_FEEDS: Dict[str, List[Post]] = {}
_CURSORS: Dict[str, int] = {}


def _ensure_feed(event_id: str) -> List[Post]:
    if event_id not in _FEEDS:
        _FEEDS[event_id] = generate_posts(event_id=event_id)
        _CURSORS[event_id] = 0
    return _FEEDS[event_id]


def next_post(event_id: str = DEMO_EVENT) -> Post:
    """Return the next synthetic post for the live demo, looping at the end."""
    posts = _ensure_feed(event_id)
    idx = _CURSORS[event_id]
    post = posts[idx % len(posts)]
    _CURSORS[event_id] = (idx + 1) % len(posts)
    return post


def peek_post(event_id: str = DEMO_EVENT) -> Post:
    """Return the next synthetic post without advancing the feed cursor."""
    posts = _ensure_feed(event_id)
    idx = _CURSORS[event_id]
    return posts[idx % len(posts)]


def all_posts(event_id: str = DEMO_EVENT) -> List[Post]:
    """Return all generated synthetic posts for an event (for evaluation/scripts)."""
    return list(_ensure_feed(event_id))


def reset_feed(event_id: Optional[str] = None) -> None:
    """Reset the feed cursor for one event or all events."""
    if event_id is None:
        for key in _CURSORS:
            _CURSORS[key] = 0
    elif event_id in _CURSORS:
        _CURSORS[event_id] = 0
