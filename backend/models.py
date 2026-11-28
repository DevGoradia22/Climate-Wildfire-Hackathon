"""Shared contract between Person A (ingest + geography) and Person B (matching).

FROZEN after the kickoff. Change a field here only after both people agree,
because both halves of the backend depend on these shapes.

Every Post, Need, Offer and Match is synthetic. Real dataset rows never become
Needs or Offers: the data terms forbid scoring or deciding about individuals.
"""

from datetime import datetime, timezone
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

# The 18-value vocabulary from the mutual-aid dataset.
AidType = Literal[
    "accommodation",
    "transportation",
    "accessible_transport",
    "food_water",
    "supplies_goods",
    "financial_donation",
    "in_kind_donation",
    "volunteer_labour",
    "animal_care",
    "childcare",
    "employment",
    "information_navigation",
    "emotional_social_support",
    "medical_health",
    "chronic_care_medication",
    "mobility_disability_support",
    "equipment_tools",
    "other",
]

# Health-first: these aid types are weighted above everything else.
HEALTH_AID_TYPES = {
    "medical_health",
    "chronic_care_medication",
    "accessible_transport",
    "mobility_disability_support",
}

Urgency = Literal["immediate", "short_term", "ongoing_recovery"]

HealthFlag = Literal[
    "medication",  # needs a refill or left medication behind
    "mobility",  # wheelchair, walker, cannot walk far
    "no_vehicle",
    "oxygen",
    "dialysis",
    "stretcher",
    "other_clinical",
]

# Needs with any of these flags go to formal services, never to a neighbour.
ESCALATE_FLAGS = {"oxygen", "dialysis", "stretcher", "other_clinical"}

Channel = Literal["reddit", "youtube_comment", "sms", "phone_transcript", "intake_form"]

DistanceBand = Literal["inside_or_adjacent", "0-25km", "25-100km", "100-200km", "unknown"]

Tier = Literal["same", "near", "far"]

DEMO_EVENT = "sk_2025_north"


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Need(BaseModel):
    """One need for one aid type. A post asking for two things becomes two Needs
    sharing a household_id."""

    id: str
    event_id: str
    community: str  # name as written in data/communities.csv
    aid_type: AidType
    urgency: Urgency
    household_id: str
    household_size: int = Field(1, ge=1)  # people who must stay together
    needs_accessible: bool = False
    health_flags: List[HealthFlag] = []
    submitted_by_proxy: bool = False  # someone posting for a person who is offline
    source_post_id: Optional[str] = None
    parse_confidence: float = Field(1.0, ge=0.0, le=1.0)
    # claimed = a helper said "I'll help" or accepted a match; resolved = the help happened;
    # hidden = removed after repeated community spam reports.
    status: Literal["open", "matched", "claimed", "escalated", "in_review", "hidden", "resolved"] = "open"
    created_at: datetime = Field(default_factory=_now)
    synthetic: Literal[True] = True


class Offer(BaseModel):
    id: str
    event_id: str
    community: str
    aid_types: List[AidType]
    capacity: int = Field(1, ge=1)  # beds, seats, or units; a household uses household_size
    accessible: bool = False  # wheelchair-accessible vehicle or space
    source_post_id: Optional[str] = None
    parse_confidence: float = Field(1.0, ge=0.0, le=1.0)
    status: Literal["open", "exhausted", "withdrawn"] = "open"
    created_at: datetime = Field(default_factory=_now)
    synthetic: Literal[True] = True


class Post(BaseModel):
    """A raw, messy synthetic post as it would arrive from a channel."""

    id: str
    event_id: str
    channel: Channel
    text: str
    created_at: datetime = Field(default_factory=_now)
    # Answer key from the generator, used only to score the parser. Never shown in the UI.
    truth: List[dict] = []
    synthetic: Literal[True] = True


class Match(BaseModel):
    id: str
    need_id: str
    offer_id: str
    units: int  # capacity used, equals the need's household_size
    score: float
    reason: str  # one sentence a coordinator can read
    mode: Literal["optimal", "greedy"]
    status: Literal["proposed", "claimed"] = "proposed"  # claimed = the helper accepted
    requester_confirmed: bool = False  # the person who asked said they still need it
    created_at: datetime = Field(default_factory=_now)


class ReviewItem(BaseModel):
    id: str
    need_id: Optional[str] = None
    offer_id: Optional[str] = None
    reason: Literal["low_confidence", "weak_fit", "clinical_escalation"]
    note: str
    created_at: datetime = Field(default_factory=_now)


class CommunityInfo(BaseModel):
    name: str
    event_id: str
    province: str
    role: Literal["evacuated", "host"]
    lat: float
    lon: float
    distance_band: DistanceBand
    point_type: str
