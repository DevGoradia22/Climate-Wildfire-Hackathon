"""Text -> structured Needs/Offers. OWNER: Person A. Person B calls parse(); the signature is frozen.

Offline keyword parser using longest-first community matching, span-consuming
18-value AidType extraction, urgency/health-flag cues, and confidence scoring.
"""

import re
from typing import Dict, List, Optional, Sequence, Set, Tuple, Union

from backend import geo
from backend.models import AidType, HealthFlag, Need, Offer, Post, Urgency

# Ordered longest-first at lookup time so specific multi-word phrases consume text
# before shorter substrings can double-match another aid type.
_AID_KEYWORDS: List[Tuple[str, AidType]] = [
    # accessible_transport
    ("wheelchair-accessible transport", "accessible_transport"),
    ("wheelchair accessible transport", "accessible_transport"),
    ("wheelchair-accessible ramp van", "accessible_transport"),
    ("accessible transport vehicle", "accessible_transport"),
    ("accessible transport", "accessible_transport"),
    ("accessible van ride", "accessible_transport"),
    ("accessible van", "accessible_transport"),
    ("accessible ride", "accessible_transport"),
    # chronic_care_medication
    ("cold-storage insulin transport", "chronic_care_medication"),
    ("blood pressure meds", "chronic_care_medication"),
    ("insulin and daily meds", "chronic_care_medication"),
    ("prescription medication refill", "chronic_care_medication"),
    ("pharmacy run coordination", "chronic_care_medication"),
    ("prescription refills", "chronic_care_medication"),
    ("heart medication", "chronic_care_medication"),
    ("insulin refill", "chronic_care_medication"),
    ("chronic care", "chronic_care_medication"),
    ("prescription", "chronic_care_medication"),
    ("medication", "chronic_care_medication"),
    ("insulin", "chronic_care_medication"),
    ("inhaler", "chronic_care_medication"),
    ("meds", "chronic_care_medication"),
    # medical_health
    ("first aid and a nurse check-up", "medical_health"),
    ("urgent medical clinic attention", "medical_health"),
    ("basic medical triage", "medical_health"),
    ("first-aid clinic support", "medical_health"),
    ("smoke inhalation", "medical_health"),
    ("off-duty rn", "medical_health"),
    ("medical clinic", "medical_health"),
    ("first aid", "medical_health"),
    ("nurse", "medical_health"),
    ("triage", "medical_health"),
    ("medical", "medical_health"),
    ("hospital", "medical_health"),
    ("clinic", "medical_health"),
    # mobility_disability_support
    ("accessible bathing and mobility support", "mobility_disability_support"),
    ("walker and accessible home entry", "mobility_disability_support"),
    ("mobility aid loan and assistance", "mobility_disability_support"),
    ("walker and mobility assistance", "mobility_disability_support"),
    ("mobility support", "mobility_disability_support"),
    ("mobility assistance", "mobility_disability_support"),
    ("mobility aid", "mobility_disability_support"),
    ("mobility equipment", "mobility_disability_support"),
    ("disability", "mobility_disability_support"),
    # in_kind_donation (match before supplies_goods / animal_care)
    ("donated baby gear and sleeping bags", "in_kind_donation"),
    ("donated bedding and winter jackets", "in_kind_donation"),
    ("donated baby formula and clothes", "in_kind_donation"),
    ("donated clothes and pet food", "in_kind_donation"),
    ("sleeping bags", "in_kind_donation"),
    ("winter jackets", "in_kind_donation"),
    ("in-kind", "in_kind_donation"),
    ("donated", "in_kind_donation"),
    # financial_donation (match before food_water)
    ("financial assistance for gas and food", "financial_donation"),
    ("e-transfer help for fuel and groceries", "financial_donation"),
    ("gift cards for food and motel", "financial_donation"),
    ("emergency hotel funds", "financial_donation"),
    ("financial assistance", "financial_donation"),
    ("e-transfer", "financial_donation"),
    ("gift cards", "financial_donation"),
    ("money", "financial_donation"),
    ("cash", "financial_donation"),
    # accommodation
    ("emergency shelter or spare room", "accommodation"),
    ("spare bedroom and sofa", "accommodation"),
    ("temporary housing", "accommodation"),
    ("room for evacuees", "accommodation"),
    ("basement suite", "accommodation"),
    ("a place to stay", "accommodation"),
    ("place to stay", "accommodation"),
    ("accommodation", "accommodation"),
    ("spare room", "accommodation"),
    ("spare bedroom", "accommodation"),
    ("shelter", "accommodation"),
    ("housing", "accommodation"),
    ("lodging", "accommodation"),
    # transportation
    ("transport to a reception centre", "transportation"),
    ("car rides from pickup points", "transportation"),
    ("seats in my suv for rides", "transportation"),
    ("a lift out of town", "transportation"),
    ("a ride out", "transportation"),
    ("transportation", "transportation"),
    ("carpool", "transportation"),
    ("rides", "transportation"),
    ("ride", "transportation"),
    ("suv", "transportation"),
    # food_water
    ("hot meals and cases of bottled water", "food_water"),
    ("home-cooked food and drinking water", "food_water"),
    ("drinking water and food", "food_water"),
    ("meals and bottled water", "food_water"),
    ("groceries and water", "food_water"),
    ("bottled water", "food_water"),
    ("groceries", "food_water"),
    ("meals", "food_water"),
    ("food", "food_water"),
    ("water", "food_water"),
    # supplies_goods
    ("toiletries, blankets and clothing", "supplies_goods"),
    ("blankets, toiletries and hygiene kits", "supplies_goods"),
    ("basic supplies and diapers", "supplies_goods"),
    ("clothing, cots and towels", "supplies_goods"),
    ("hygiene kits", "supplies_goods"),
    ("toiletries", "supplies_goods"),
    ("blankets", "supplies_goods"),
    ("diapers", "supplies_goods"),
    ("clothing", "supplies_goods"),
    ("supplies", "supplies_goods"),
    ("towels", "supplies_goods"),
    # volunteer_labour
    ("volunteering to move boxes and set up cots", "volunteer_labour"),
    ("help clearing yard brush and moving boxes", "volunteer_labour"),
    ("volunteers to help load belongings", "volunteer_labour"),
    ("hands-on volunteer labour", "volunteer_labour"),
    ("volunteer labour", "volunteer_labour"),
    ("volunteering", "volunteer_labour"),
    ("volunteers", "volunteer_labour"),
    # animal_care
    ("fenced yard for dogs and pet boarding", "animal_care"),
    ("temporary care and feed for pets", "animal_care"),
    ("pet boarding for two dogs", "animal_care"),
    ("temporary pet fostering", "animal_care"),
    ("pet boarding", "animal_care"),
    ("pet fostering", "animal_care"),
    ("animal", "animal_care"),
    ("dogs", "animal_care"),
    ("cats", "animal_care"),
    ("pets", "animal_care"),
    # childcare
    ("daytime childcare while sorting paperwork", "childcare"),
    ("certified babysitting and childcare", "childcare"),
    ("childcare for two young kids", "childcare"),
    ("daytime childcare help", "childcare"),
    ("babysitting", "childcare"),
    ("childcare", "childcare"),
    ("daycare", "childcare"),
    # employment
    ("temporary warehouse shifts for evacuees", "employment"),
    ("temporary shift work while displaced", "employment"),
    ("short-term remote work options", "employment"),
    ("short-term casual work", "employment"),
    ("warehouse shifts", "employment"),
    ("remote work", "employment"),
    ("shift work", "employment"),
    ("employment", "employment"),
    # information_navigation
    ("official road closure updates and registration info", "information_navigation"),
    ("help filling out red cross and municipal forms", "information_navigation"),
    ("verified evacuation registration guidance", "information_navigation"),
    ("help navigating evacuation registration", "information_navigation"),
    ("registration info", "information_navigation"),
    ("road closure", "information_navigation"),
    ("information", "information_navigation"),
    # emotional_social_support
    ("someone to check in and peer support", "emotional_social_support"),
    ("peer check-ins and listening support", "emotional_social_support"),
    ("grief and stress support check-in", "emotional_social_support"),
    ("community wellness circle", "emotional_social_support"),
    ("emotional", "emotional_social_support"),
    ("peer support", "emotional_social_support"),
    ("mental health", "emotional_social_support"),
    ("grief", "emotional_social_support"),
    # equipment_tools
    ("a backup power generator and phone chargers", "equipment_tools"),
    ("portable power station and chargers", "equipment_tools"),
    ("hepa air purifiers and flashlights", "equipment_tools"),
    ("air purifier and charging bank", "equipment_tools"),
    ("power station", "equipment_tools"),
    ("air purifier", "equipment_tools"),
    ("generator", "equipment_tools"),
    ("flashlights", "equipment_tools"),
    ("equipment", "equipment_tools"),
    # other
    ("wi-fi, charging and laundry access", "other"),
    ("general evacuation assistance", "other"),
    ("charging and wi-fi access", "other"),
    ("general neighbour support", "other"),
    ("wi-fi", "other"),
    ("wifi", "other"),
]

_SORTED_AID_KEYWORDS: List[Tuple[str, AidType]] = sorted(
    _AID_KEYWORDS, key=lambda pair: len(pair[0]), reverse=True
)

_OFFER_PHRASES: Tuple[str, ...] = (
    "intake offer",
    "[phone offer]",
    "can offer",
    "offering help",
    "offering",
    "can provide",
    "have a spare",
    "available with capacity",
    "and can offer",
    "we have",
)

_NEED_PHRASES: Tuple[str, ...] = (
    "intake need",
    "[phone intake]",
    "pls help",
    "please help",
    "looking for",
    "seeking",
    "able to help with",
    "evacuated from",
    "urgently need",
    "need",
    "needs",
    "left behind",
)

_IMMEDIATE_CUES: Tuple[str, ...] = (
    "immediate",
    "immediately",
    "asap",
    "tonight",
    "tonite",
    "right now",
    "urgently",
    "urgent",
    "today",
    "emergency",
)

_RECOVERY_CUES: Tuple[str, ...] = (
    "ongoing_recovery",
    "ongoing recovery",
    "longer-term recovery",
    "ongoing recovery support",
    "for recovery",
    "while rebuilding",
    "next month",
    "coming weeks",
)

_SHORT_TERM_CUES: Tuple[str, ...] = (
    "short_term",
    "short-term",
    "next few days",
    "this week",
    "this wk",
)

_PROXY_CUES: Tuple[str, ...] = (
    "proxy: yes",
    "on behalf of",
    "calling on behalf",
    "posting for my",
    "no phone",
    "isn't online",
    "not online",
    "without internet",
)

_HEALTH_FLAG_CUES: List[Tuple[HealthFlag, Tuple[str, ...]]] = [
    ("medication", ("insulin", "meds", "medication", "prescription", "blood pressure")),
    ("mobility", ("wheelchair", "walker", "cannot walk", "mobility", "bed-bound")),
    ("no_vehicle", ("no car", "no vehicle", "without a car", "no_vehicle")),
    ("oxygen", ("oxygen",)),
    ("dialysis", ("dialysis",)),
    ("stretcher", ("stretcher",)),
    ("other_clinical", ("post-surgery", "wound care", "high-risk clinical", "other_clinical")),
]


def _candidate_communities(event_id: str) -> List[str]:
    infos = geo.event_communities(event_id)
    if not infos:
        infos = list(geo._COMMUNITIES.values())
    names = list({c.name for c in infos})
    names.sort(key=len, reverse=True)
    return names


def _extract_community(text_lower: str, event_id: str) -> Optional[str]:
    for name in _candidate_communities(event_id):
        pattern = r"(?<!\w)" + re.escape(name.lower()) + r"(?!\w)"
        if re.search(pattern, text_lower):
            return name
    return None


def _extract_aid_types(text_lower: str) -> List[AidType]:
    """Extract matched AidTypes using longest-first span consumption."""
    working = text_lower
    found: List[Tuple[int, AidType]] = []
    seen: Set[AidType] = set()

    for phrase, aid in _SORTED_AID_KEYWORDS:
        pattern = r"(?<!\w)" + re.escape(phrase) + r"(?!\w)"
        m = re.search(pattern, working)
        if m:
            if aid not in seen:
                seen.add(aid)
                found.append((m.start(), aid))
            # Blank matched span so shorter substrings cannot double-trigger.
            working = working[: m.start()] + (" " * (m.end() - m.start())) + working[m.end() :]

    found.sort(key=lambda item: item[0])
    return [aid for _, aid in found]


def _detect_kind(text_lower: str) -> Tuple[str, bool]:
    """Return (kind, ambiguous_both) where kind is 'need' or 'offer'."""
    if "intake offer" in text_lower or "[phone offer]" in text_lower:
        has_need = False
        return "offer", has_need
    if "intake need" in text_lower or "[phone intake]" in text_lower:
        return "need", False

    offer_hits = sum(
        1 for p in _OFFER_PHRASES if re.search(r"(?<!\w)" + re.escape(p) + r"(?!\w)", text_lower)
    )
    need_hits = sum(
        1 for p in _NEED_PHRASES if re.search(r"(?<!\w)" + re.escape(p) + r"(?!\w)", text_lower)
    )
    ambiguous = offer_hits > 0 and need_hits > 0
    kind = "offer" if offer_hits > need_hits else "need"
    return kind, ambiguous


def _extract_urgency(text_lower: str) -> Urgency:
    for cue in _IMMEDIATE_CUES:
        if re.search(r"(?<!\w)" + re.escape(cue) + r"(?!\w)", text_lower):
            return "immediate"
    for cue in _RECOVERY_CUES:
        if re.search(r"(?<!\w)" + re.escape(cue) + r"(?!\w)", text_lower):
            return "ongoing_recovery"
    for cue in _SHORT_TERM_CUES:
        if re.search(r"(?<!\w)" + re.escape(cue) + r"(?!\w)", text_lower):
            return "short_term"
    return "short_term"


def _extract_size(text_lower: str) -> int:
    patterns = (
        r"household\s*:\s*(\d+)",
        r"capacity\s*:\s*(\d+)",
        r"(?:household|fam(?:ily)?|group|room|space|capacity|up to)\s+(?:of|for)\s+(\d+)",
        r"up\s+to\s+(\d+)\s+(?:people|ppl|evacuees|beds|seats)",
        r"(\d+)\s+(?:people|ppl|beds|seats)",
    )
    for pat in patterns:
        m = re.search(pat, text_lower)
        if m:
            val = int(m.group(1))
            if val >= 1:
                return val
    return 1


def _extract_health_flags(text_lower: str) -> List[HealthFlag]:
    flags: List[HealthFlag] = []
    for flag, cues in _HEALTH_FLAG_CUES:
        if any(re.search(r"(?<!\w)" + re.escape(c) + r"(?!\w)", text_lower) for c in cues):
            flags.append(flag)
    return flags


def _extract_accessible(text_lower: str, aid_types: Sequence[AidType], flags: Sequence[HealthFlag]) -> bool:
    if "accessible: no" in text_lower:
        return False
    if "accessible: yes" in text_lower or "wheelchair" in text_lower or "accessible" in text_lower:
        return True
    if "mobility" in flags:
        return True
    return any(a in ("accessible_transport", "mobility_disability_support") for a in aid_types)


def _extract_proxy(text_lower: str) -> bool:
    return any(cue in text_lower for cue in _PROXY_CUES)


def parse(post: Post) -> List[Union[Need, Offer]]:
    """Turn one raw post into zero or more Needs/Offers (one Need per aid type)."""
    text_lower = post.text.lower()

    community = _extract_community(text_lower, post.event_id)
    aid_types = _extract_aid_types(text_lower)
    kind, ambiguous_both = _detect_kind(text_lower)

    confidence = 1.0
    if community is None:
        confidence -= 0.45
    if not aid_types:
        confidence -= 0.45
    if ambiguous_both:
        confidence -= 0.45
    confidence = max(0.0, round(confidence, 2))

    resolved_community = community if community is not None else "unknown"
    resolved_aids: List[AidType] = aid_types if aid_types else ["other"]

    if kind == "offer":
        capacity = _extract_size(text_lower)
        flags = _extract_health_flags(text_lower)
        accessible = _extract_accessible(text_lower, resolved_aids, flags)
        return [
            Offer(
                id=f"{post.id}_o1",
                event_id=post.event_id,
                community=resolved_community,
                aid_types=resolved_aids,
                capacity=capacity,
                accessible=accessible,
                source_post_id=post.id,
                parse_confidence=confidence,
                created_at=post.created_at,
            )
        ]

    urgency = _extract_urgency(text_lower)
    household_size = _extract_size(text_lower)
    health_flags = _extract_health_flags(text_lower)
    needs_accessible = _extract_accessible(text_lower, resolved_aids, health_flags)
    submitted_by_proxy = _extract_proxy(text_lower)

    return [
        Need(
            id=f"{post.id}_n{idx}",
            event_id=post.event_id,
            community=resolved_community,
            aid_type=aid,
            urgency=urgency,
            household_id=post.id,
            household_size=household_size,
            needs_accessible=needs_accessible,
            health_flags=health_flags,
            submitted_by_proxy=submitted_by_proxy,
            source_post_id=post.id,
            parse_confidence=confidence,
            created_at=post.created_at,
        )
        for idx, aid in enumerate(resolved_aids, start=1)
    ]
