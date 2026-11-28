"""Guards the shared contract. Both people run this before every merge."""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend import geo
from backend.app import app
from backend.ingest.feed import next_post
from backend.ingest.parser import parse
from backend.matching.store import need_counts
from backend.models import DEMO_EVENT, Need, Offer, Post


def test_health():
    assert TestClient(app).get("/health").json() == {"ok": True}


def test_cross_owner_functions_return_contract_types():
    post = next_post(DEMO_EVENT)
    assert isinstance(post, Post) and post.synthetic
    items = parse(post)
    assert all(isinstance(i, (Need, Offer)) for i in items)
    assert isinstance(need_counts(DEMO_EVENT), dict)
    assert geo.community_tier("Creighton", "Creighton", DEMO_EVENT) == "same"
    assert geo.in_fire_zone("Creighton", DEMO_EVENT) in (True, False, None)
    assert 0.0 <= geo.access_barrier("Creighton", DEMO_EVENT) <= 1.0


def test_need_rejects_unknown_aid_type():
    with pytest.raises(ValidationError):
        Need(id="n", event_id=DEMO_EVENT, community="x", aid_type="pizza",
             urgency="immediate", household_id="h")


def test_items_cannot_be_marked_real():
    with pytest.raises(ValidationError):
        Offer(id="o", event_id=DEMO_EVENT, community="x", aid_types=["food_water"], synthetic=False)
