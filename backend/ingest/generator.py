"""Deterministic synthetic multi-channel post generator. OWNER: Person A.

Builds structured truth dicts (Need/Offer fields) first using random.Random(42),
then renders realistic channel-specific text across all 5 channels.
Every Post is strictly synthetic (synthetic=True).
"""

from datetime import datetime, timedelta, timezone
import random
from typing import Dict, List, Tuple

from backend import geo
from backend.models import AidType, Channel, DEMO_EVENT, HealthFlag, Post, Urgency

_CHANNELS: Tuple[Channel, ...] = (
    "reddit",
    "youtube_comment",
    "sms",
    "phone_transcript",
    "intake_form",
)

# Phrases paired with each AidType for natural, unambiguous template rendering.
_NEED_PHRASES: Dict[AidType, Tuple[str, ...]] = {
    "accommodation": ("a place to stay", "emergency shelter or spare room", "temporary housing"),
    "transportation": ("a ride out", "transport to a reception centre", "a lift out of town"),
    "accessible_transport": ("wheelchair-accessible transport", "an accessible van ride"),
    "food_water": ("drinking water and food", "meals and bottled water", "groceries and water"),
    "supplies_goods": ("toiletries, blankets and clothing", "basic supplies and diapers"),
    "financial_donation": ("help with emergency hotel funds", "financial assistance for gas and food"),
    "in_kind_donation": ("donated bedding and winter jackets", "donated baby formula and clothes"),
    "volunteer_labour": ("volunteers to help load belongings", "help clearing yard brush and moving boxes"),
    "animal_care": ("pet boarding for two dogs", "temporary care and feed for pets"),
    "childcare": ("daytime childcare while sorting paperwork", "childcare for two young kids"),
    "employment": ("temporary shift work while displaced", "short-term remote work options"),
    "information_navigation": ("official road closure updates and registration info", "help navigating evacuation registration"),
    "emotional_social_support": ("someone to check in and peer support", "grief and stress support check-in"),
    "medical_health": ("first aid and a nurse check-up for smoke inhalation", "urgent medical clinic attention"),
    "chronic_care_medication": ("insulin refill and heart medication", "blood pressure meds left behind"),
    "mobility_disability_support": ("a walker and mobility assistance", "accessible bathing and mobility support"),
    "equipment_tools": ("a backup power generator and phone chargers", "air purifier and charging bank"),
    "other": ("charging and Wi-Fi access", "general evacuation assistance"),
}

_OFFER_PHRASES: Dict[AidType, Tuple[str, ...]] = {
    "accommodation": ("spare bedroom and sofa", "basement suite", "room for evacuees"),
    "transportation": ("seats in my SUV for rides", "car rides from pickup points"),
    "accessible_transport": ("wheelchair-accessible ramp van", "accessible transport vehicle"),
    "food_water": ("hot meals and cases of bottled water", "home-cooked food and drinking water"),
    "supplies_goods": ("blankets, toiletries and hygiene kits", "clothing, cots and towels"),
    "financial_donation": ("e-transfer help for fuel and groceries", "gift cards for food and motel"),
    "in_kind_donation": ("donated baby gear and sleeping bags", "donated clothes and pet food"),
    "volunteer_labour": ("volunteering to move boxes and set up cots", "hands-on volunteer labour"),
    "animal_care": ("fenced yard for dogs and pet boarding", "temporary pet fostering"),
    "childcare": ("certified babysitting and childcare", "daytime childcare help"),
    "employment": ("temporary warehouse shifts for evacuees", "short-term casual work"),
    "information_navigation": ("help filling out Red Cross and municipal forms", "verified evacuation registration guidance"),
    "emotional_social_support": ("peer check-ins and listening support", "community wellness circle"),
    "medical_health": ("off-duty RN offering basic medical triage", "first-aid clinic support"),
    "chronic_care_medication": ("pharmacy run coordination for prescription refills", "cold-storage insulin transport"),
    "mobility_disability_support": ("spare walker and accessible home entry", "mobility aid loan and assistance"),
    "equipment_tools": ("portable power station and chargers", "HEPA air purifiers and flashlights"),
    "other": ("Wi-Fi, charging and laundry access", "general neighbour support"),
}

_FLAG_TEXT: Dict[HealthFlag, Tuple[str, ...]] = {
    "medication": ("left insulin and daily meds behind", "needs prescription medication refill"),
    "mobility": ("uses a wheelchair and cannot walk far", "relies on a walker"),
    "no_vehicle": ("has no car or vehicle", "no car to leave"),
    "oxygen": ("needs continuous home oxygen tank", "on portable oxygen concentrator"),
    "dialysis": ("misses scheduled kidney dialysis tomorrow", "needs urgent dialysis clinic access"),
    "stretcher": ("requires stretcher transport", "bed-bound and needs a stretcher"),
    "other_clinical": ("post-surgery wound care needed", "high-risk clinical condition"),
}

_URGENCY_CUES: Dict[Urgency, Dict[Channel, Tuple[str, ...]]] = {
    "immediate": {
        "sms": ("asap", "tonite", "right now"),
        "reddit": ("immediately", "tonight", "urgently"),
        "youtube_comment": ("right now", "today", "ASAP"),
        "phone_transcript": ("requires immediate assistance today", "needs urgent help right now"),
        "intake_form": ("immediate",),
    },
    "short_term": {
        "sms": ("next few days", "this wk"),
        "reddit": ("for the next few days", "this week"),
        "youtube_comment": ("over the next few days", "this week"),
        "phone_transcript": ("needs support over the next few days", "requesting short-term help this week"),
        "intake_form": ("short_term",),
    },
    "ongoing_recovery": {
        "sms": ("for recovery", "next month"),
        "reddit": ("for ongoing recovery over the coming weeks", "while rebuilding"),
        "youtube_comment": ("for longer-term recovery", "over the next month"),
        "phone_transcript": ("seeking ongoing recovery support", "needs longer-term recovery help"),
        "intake_form": ("ongoing_recovery",),
    },
}


def _pick_evac_communities(event_id: str) -> Tuple[List[str], List[str]]:
    """Return (active_hubs, quiet_tail) evacuated community names for an event."""
    infos = geo.event_communities(event_id)
    evac = [c.name for c in infos if c.role == "evacuated"]
    hosts = [c.name for c in infos if c.role == "host"]
    if not evac:
        evac = ["Creighton", "Denare Beach", "La Ronge"]
    if not hosts:
        hosts = ["Prince Albert", "Saskatoon", "Flin Flon"]
    return evac, hosts


def _render_need_text(
    rng: random.Random,
    channel: Channel,
    community: str,
    aid_types: List[AidType],
    urgency: Urgency,
    household_size: int,
    needs_accessible: bool,
    health_flags: List[HealthFlag],
    submitted_by_proxy: bool,
) -> str:
    phrases = [rng.choice(_NEED_PHRASES[a]) for a in aid_types]
    need_str = " and ".join(phrases)
    urg_cue = rng.choice(_URGENCY_CUES[urgency][channel])
    flag_bits = [rng.choice(_FLAG_TEXT[fl]) for fl in health_flags]
    if needs_accessible and "mobility" not in health_flags:
        flag_bits.append("needs wheelchair accessible option")
    flag_str = "; ".join(flag_bits)

    if channel == "intake_form":
        proxy_val = "yes (family/volunteer proxy)" if submitted_by_proxy else "no"
        acc_val = "yes" if needs_accessible else "no"
        flags_val = ", ".join(health_flags) if health_flags else "none"
        return (
            f"INTAKE NEED | Community: {community} | Need: {need_str} | "
            f"Urgency: {urg_cue} | Household: {household_size} | "
            f"Accessible: {acc_val} | Health: {flags_val} | Proxy: {proxy_val}"
        )

    if channel == "sms":
        who = "posting for my grandma (no phone)" if submitted_by_proxy else f"fam of {household_size}"
        extra = f", {flag_str}" if flag_str else ""
        prefix = rng.choice(["pls help", "need", "evacuated"])
        return f"{prefix} {need_str} in {community}, {who}{extra} — {urg_cue}"

    if channel == "phone_transcript":
        caller = (
            "Neighbour calling on behalf of an offline senior"
            if submitted_by_proxy
            else f"Caller from household of {household_size}"
        )
        extra = f" Notes: {flag_str}." if flag_str else ""
        return (
            f"[Phone intake] {caller} evacuated from {community}. "
            f"Looking for {need_str}; {urg_cue}.{extra}"
        )

    if channel == "youtube_comment":
        proxy = "Posting for my elderly uncle who isn't online: " if submitted_by_proxy else ""
        extra = f" ({flag_str})" if flag_str else ""
        return (
            f"{proxy}Anyone near {community} able to help with {need_str} {urg_cue}? "
            f"We are a group of {household_size}{extra}."
        )

    # reddit
    proxy = "Posting on behalf of a neighbour without internet — " if submitted_by_proxy else ""
    extra = f" Important: {flag_str}." if flag_str else ""
    verb = "urgently need" if urgency == "immediate" else "need"
    return (
        f"{proxy}Evacuated from {community} (household of {household_size}). "
        f"We {verb} {need_str} {urg_cue}.{extra}"
    )


def _render_offer_text(
    rng: random.Random,
    channel: Channel,
    community: str,
    aid_types: List[AidType],
    capacity: int,
    accessible: bool,
) -> str:
    phrases = [rng.choice(_OFFER_PHRASES[a]) for a in aid_types]
    offer_str = " and ".join(phrases)
    acc_note = "wheelchair accessible" if accessible else ""

    if channel == "intake_form":
        return (
            f"INTAKE OFFER | Community: {community} | Offer: {offer_str} | "
            f"Capacity: {capacity} | Accessible: {'yes' if accessible else 'no'}"
        )

    if channel == "sms":
        acc = ", wheelchair accessible" if accessible else ""
        return f"can offer {offer_str} in {community}, room for {capacity}{acc}"

    if channel == "phone_transcript":
        acc = " Setup is wheelchair accessible." if accessible else ""
        return (
            f"[Phone offer] Volunteer in {community} can provide {offer_str} "
            f"for up to {capacity} people.{acc}"
        )

    if channel == "youtube_comment":
        acc = " (wheelchair accessible!)" if accessible else ""
        return f"We're in {community} and can offer {offer_str} — space for {capacity}{acc}."

    # reddit
    acc = f" It is {acc_note}." if acc_note else ""
    return (
        f"Offering help from {community}: we have {offer_str} available "
        f"with capacity for {capacity}.{acc}"
    )


def _build_sk_spec(rng: random.Random) -> List[dict]:
    """Build 80 structured post specs (44 needs, 36 offers) for sk_2025_north."""
    specs: List[dict] = []

    # Curated first 12 posts so any small seed() or /tick demo hits key scenarios immediately.
    curated: List[dict] = [
        {
            "kind": "need", "channel": "sms", "community": "Creighton",
            "aid_types": ["chronic_care_medication"], "urgency": "immediate",
            "household_size": 3, "needs_accessible": False,
            "health_flags": ["medication", "no_vehicle"], "submitted_by_proxy": False,
        },
        {
            "kind": "offer", "channel": "reddit", "community": "Flin Flon",
            "aid_types": ["accommodation", "food_water"], "capacity": 4, "accessible": False,
        },
        {
            "kind": "need", "channel": "phone_transcript", "community": "Lac La Ronge Indian Band",
            "aid_types": ["medical_health"], "urgency": "immediate",
            "household_size": 1, "needs_accessible": True,
            "health_flags": ["oxygen", "mobility"], "submitted_by_proxy": True,
        },
        {
            "kind": "offer", "channel": "intake_form", "community": "Prince Albert",
            "aid_types": ["accessible_transport", "transportation"], "capacity": 4, "accessible": True,
        },
        {
            "kind": "need", "channel": "reddit", "community": "Denare Beach",
            "aid_types": ["accommodation", "food_water"], "urgency": "immediate",
            "household_size": 5, "needs_accessible": False,
            "health_flags": [], "submitted_by_proxy": False,
        },
        {
            "kind": "offer", "channel": "sms", "community": "Creighton",
            "aid_types": ["food_water", "supplies_goods"], "capacity": 3, "accessible": False,
        },
        {
            "kind": "need", "channel": "youtube_comment", "community": "Pelican Narrows",
            "aid_types": ["accessible_transport"], "urgency": "immediate",
            "household_size": 2, "needs_accessible": True,
            "health_flags": ["mobility", "no_vehicle"], "submitted_by_proxy": True,
        },
        {
            "kind": "offer", "channel": "reddit", "community": "Saskatoon",
            "aid_types": ["accommodation", "chronic_care_medication"], "capacity": 6, "accessible": True,
        },
        {
            "kind": "need", "channel": "intake_form", "community": "La Ronge",
            "aid_types": ["chronic_care_medication"], "urgency": "immediate",
            "household_size": 1, "needs_accessible": False,
            "health_flags": ["dialysis"], "submitted_by_proxy": False,
        },
        {
            "kind": "offer", "channel": "phone_transcript", "community": "Nipawin",
            "aid_types": ["transportation", "supplies_goods"], "capacity": 5, "accessible": False,
        },
        {
            "kind": "need", "channel": "reddit", "community": "Buffalo Narrows",
            "aid_types": ["transportation", "accommodation"], "urgency": "short_term",
            "household_size": 4, "needs_accessible": False,
            "health_flags": ["no_vehicle"], "submitted_by_proxy": False,
        },
        {
            "kind": "offer", "channel": "youtube_comment", "community": "Denare Beach",
            "aid_types": ["accommodation"], "capacity": 2, "accessible": False,
        },
    ]
    specs.extend(curated)

    # Active hubs get most needs; smaller remote communities stay quiet (0-1 needs).
    hub_evac = [
        "Creighton", "Denare Beach", "La Ronge", "Air Ronge",
        "Lac La Ronge Indian Band", "Pelican Narrows", "Cumberland House", "Buffalo Narrows",
    ]
    single_report_evac = ["East Trout Lake", "Stanley Mission"]  # at most 1 need each
    # Note: Whelan Bay, Weyakwin, Timber Bay, Sucker River, Brabant Lake stay at 0 needs (quiet zone demo).

    host_communities = [
        "Prince Albert", "Saskatoon", "Regina", "Melfort", "Nipawin",
        "Tisdale", "North Battleford", "Flin Flon", "Moose Jaw", "Swift Current",
    ]

    non_health_aids: List[AidType] = [
        "accommodation", "transportation", "food_water", "supplies_goods",
        "animal_care", "childcare", "information_navigation",
        "emotional_social_support", "equipment_tools", "financial_donation",
    ]
    health_aids: List[AidType] = [
        "chronic_care_medication", "medical_health",
        "accessible_transport", "mobility_disability_support",
    ]

    # Remaining 38 need posts (total 44 needs) + 30 offer posts (total 36 offers) = 80 total.
    # Curated has 6 needs, 6 offers -> add 38 needs, 30 offers.
    remaining_kinds = ["need"] * 38 + ["offer"] * 30
    rng.shuffle(remaining_kinds)

    used_single: List[str] = list(single_report_evac)
    need_idx = 0
    offer_idx = 0

    for kind in remaining_kinds:
        ch = rng.choice(_CHANNELS)
        if kind == "need":
            need_idx += 1
            if used_single and need_idx in (5, 21):
                comm = used_single.pop(0)
            else:
                comm = rng.choice(hub_evac)

            is_health = need_idx <= 14  # ~32% overall health skew + curated
            is_escalate = need_idx in (3, 12)  # extra oxygen / stretcher cases
            is_proxy = need_idx in (4, 9, 17, 28)

            flags: List[HealthFlag] = []
            needs_acc = False
            aids: List[AidType]

            if is_escalate:
                aids = ["medical_health"]
                flags = ["oxygen"] if need_idx == 3 else ["stretcher", "mobility"]
                needs_acc = "mobility" in flags
                urg: Urgency = "immediate"
            elif is_health:
                primary = rng.choice(health_aids)
                aids = [primary]
                if primary == "chronic_care_medication":
                    flags.append("medication")
                elif primary in ("accessible_transport", "mobility_disability_support"):
                    flags.append("mobility")
                    needs_acc = True
                if rng.random() < 0.35:
                    flags.append("no_vehicle")
                urg = rng.choice(["immediate", "immediate", "short_term"])
            else:
                primary = rng.choice(non_health_aids)
                aids = [primary]
                if rng.random() < 0.18:
                    secondary = rng.choice([a for a in non_health_aids if a != primary])
                    aids.append(secondary)
                if rng.random() < 0.2:
                    flags.append("no_vehicle")
                urg = rng.choice(["immediate", "short_term", "short_term", "ongoing_recovery"])

            hh_size = rng.choice([1, 1, 2, 2, 3, 4, 5, 6])
            specs.append({
                "kind": "need",
                "channel": ch,
                "community": comm,
                "aid_types": aids,
                "urgency": urg,
                "household_size": hh_size,
                "needs_accessible": needs_acc,
                "health_flags": flags,
                "submitted_by_proxy": is_proxy,
            })
        else:
            offer_idx += 1
            # 1 extra fire-zone offer (La Ronge) to test B's exclusion rule; rest from hosts.
            comm = "La Ronge" if offer_idx == 15 else rng.choice(host_communities)
            pool = non_health_aids + health_aids
            a1 = rng.choice(pool)
            aids = [a1]
            if rng.random() < 0.45:
                a2 = rng.choice([a for a in pool if a != a1])
                aids.append(a2)
            acc = "accessible_transport" in aids or "mobility_disability_support" in aids or rng.random() < 0.2
            cap = rng.choice([1, 2, 3, 4, 5, 6])
            specs.append({
                "kind": "offer",
                "channel": ch,
                "community": comm,
                "aid_types": aids,
                "capacity": cap,
                "accessible": acc,
            })

    return specs


def _build_generic_spec(rng: random.Random, event_id: str, count: int) -> List[dict]:
    """Generate a smaller seeded feed for any non-demo event_id."""
    evac, hosts = _pick_evac_communities(event_id)
    aids_pool: List[AidType] = [
        "accommodation", "transportation", "accessible_transport",
        "food_water", "supplies_goods", "chronic_care_medication", "medical_health",
    ]
    specs: List[dict] = []
    for i in range(count):
        ch = _CHANNELS[i % len(_CHANNELS)]
        if i % 2 == 0:
            aid = rng.choice(aids_pool)
            flags: List[HealthFlag] = ["medication"] if aid == "chronic_care_medication" else []
            specs.append({
                "kind": "need",
                "channel": ch,
                "community": rng.choice(evac),
                "aid_types": [aid],
                "urgency": rng.choice(["immediate", "short_term", "ongoing_recovery"]),
                "household_size": rng.choice([1, 2, 3, 4]),
                "needs_accessible": aid == "accessible_transport",
                "health_flags": flags,
                "submitted_by_proxy": i % 7 == 0,
            })
        else:
            aid = rng.choice(aids_pool)
            specs.append({
                "kind": "offer",
                "channel": ch,
                "community": rng.choice(hosts),
                "aid_types": [aid],
                "capacity": rng.choice([2, 3, 4]),
                "accessible": aid == "accessible_transport",
            })
    return specs


def generate_posts(event_id: str = DEMO_EVENT, count: int = 80, seed: int = 42) -> List[Post]:
    """Generate deterministic synthetic Posts with ground-truth Need/Offer dicts."""
    rng = random.Random(seed)
    specs = (
        _build_sk_spec(rng)
        if event_id == DEMO_EVENT
        else _build_generic_spec(rng, event_id, count)
    )

    base_time = datetime(2025, 6, 1, 12, 0, tzinfo=timezone.utc)
    posts: List[Post] = []
    for idx, spec in enumerate(specs, start=1):
        post_id = f"post_{event_id}_{idx:03d}"
        channel: Channel = spec["channel"]
        created_at = base_time + timedelta(minutes=idx * 15)

        if spec["kind"] == "need":
            text = _render_need_text(
                rng=rng,
                channel=channel,
                community=spec["community"],
                aid_types=spec["aid_types"],
                urgency=spec["urgency"],
                household_size=spec["household_size"],
                needs_accessible=spec["needs_accessible"],
                health_flags=spec["health_flags"],
                submitted_by_proxy=spec["submitted_by_proxy"],
            )
            truth = [
                {
                    "kind": "need",
                    "event_id": event_id,
                    "community": spec["community"],
                    "aid_type": aid,
                    "urgency": spec["urgency"],
                    "household_size": spec["household_size"],
                    "needs_accessible": spec["needs_accessible"],
                    "health_flags": list(spec["health_flags"]),
                    "submitted_by_proxy": spec["submitted_by_proxy"],
                }
                for aid in spec["aid_types"]
            ]
        else:
            text = _render_offer_text(
                rng=rng,
                channel=channel,
                community=spec["community"],
                aid_types=spec["aid_types"],
                capacity=spec["capacity"],
                accessible=spec["accessible"],
            )
            truth = [
                {
                    "kind": "offer",
                    "event_id": event_id,
                    "community": spec["community"],
                    "aid_types": list(spec["aid_types"]),
                    "capacity": spec["capacity"],
                    "accessible": spec["accessible"],
                }
            ]

        posts.append(
            Post(
                id=post_id,
                event_id=event_id,
                channel=channel,
                text=text,
                created_at=created_at,
                truth=truth,
            )
        )
    return posts
