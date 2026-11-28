# Frontend API guide

For the frontend team and their AI agents. Read sections 1–3 before building anything. Every
example response was captured from the running backend. Sections 4–5 were captured before
Person A's code was merged, so the post ids look like `post_stub_1` and every
`hard_to_reach` is 0.5; the shapes are unchanged. Section 8 was captured on `main` with both
halves merged.

The dashboard built on this API is in `ember-relief-hub/` and is served at
`http://127.0.0.1:8000/board/`.

---

## 1. What the product is

People affected by a wildfire post what they need and what they can offer on social media.
Our tool collects those posts, works out what each one says, and **matches needs to offers
automatically**, so help goes to whoever needs it most, not whoever posted first.

- **Community-based, no coordinator.** Helpers and evacuees act directly. The system decides
  who should help whom; people accept, decline or confirm.
- **Our two differentiators. Make them visible on every screen:**
  1. **Remote areas.** Communities that are far from host towns or close to the fire get
     higher priority (`hard_to_reach`), and quiet communities near the fire are flagged.
  2. **Smarter priority matching.** Matches are chosen for the best outcome across everyone
     (health needs, urgency, remoteness), not first come, first served. The
     "Coordinated vs first-come" panel proves it.
- **Three screens:** Overview (public board), I can help, I need help (section 7).
- Everything is synthetic demo data. The real research dataset is never shown row by row.

## 2. Rules the UI must follow

1. Show a visible **"Synthetic data"** label on every screen with needs, offers, posts or
   matches. Every object also has `"synthetic": true`.
2. Location is **community level only** (e.g. "Creighton"). Never ask for or show addresses,
   names or phone numbers.
3. Medical needs (status `escalated`) say **"Needs medical services, not a volunteer"**, and
   point to local emergency or health services. Never show an accept button on them.
4. Offline communities (from the telecom outage report) say **"People here cannot post or
   receive messages. Reach them through local emergency services or radio. Do not travel into
   the fire zone."**
5. Unverified items (`unverified: true`) show an **"Unverified"** tag, the original
   `post_text` when there is one, and "Check details before acting."
6. Status is never shown by colour alone. Pair colour with text or an icon.
7. Don't show raw scores. Show the priority breakdown as plain chips (section 4, Need card).

## 3. Running the backend

```bash
git checkout main && git pull
python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
git lfs install && git lfs pull --include="data/*.csv,data/*.json"
uvicorn backend.app:app --reload                # API at http://127.0.0.1:8000, board at /board/
```

- Interactive docs with every endpoint and schema: **http://127.0.0.1:8000/docs**
- CORS is open (`*`). No auth.
- **Data lives in memory.** A server restart (including `--reload` after a backend change)
  wipes it. Call `POST /reset?seed=N` to start a demo.
- Health check: `GET /health` returns `{"ok": true}`.

### Conventions
| Thing | Rule |
|---|---|
| Base URL | `http://127.0.0.1:8000` (make it a config value) |
| Event | Every endpoint takes `?event_id=`, default `sk_2025_north` (Northern Saskatchewan 2025). Just omit it. |
| IDs | Opaque strings: needs `n_…` or `post_…_n1`, offers `o_…`, matches `m_…`. |
| Timestamps | ISO 8601 UTC, ending in `Z` or `+00:00`; `new Date(value)` handles both. |
| 404 | `{"detail": "match not found (it may have been re-planned; refetch)"}`: show it and refetch. |
| 422 | `{"detail": [{"loc": ["body", "aid_type"], "msg": "...", ...}]}`: map `loc[1]` to the form field. |
| Real-time | No websockets. Refetch after each action and poll while Live is on (section 6). |

---

## 4. Data types

### Need
```json
{
  "id": "n_ca910b54e8",
  "event_id": "sk_2025_north",
  "community": "Creighton",
  "aid_type": "transportation",
  "urgency": "immediate",
  "household_id": "n_ca910b54e8",
  "household_size": 1,
  "needs_accessible": false,
  "health_flags": ["mobility", "no_vehicle"],
  "submitted_by_proxy": true,
  "source_post_id": null,
  "parse_confidence": 1.0,
  "status": "matched",
  "created_at": "2026-11-28T17:26:38.336231Z",
  "synthetic": true
}
```
- One Need = **one aid type**. A post asking for a ride and a room becomes two Needs with the
  same `household_id`.
- `household_size`: people who must stay together ("Household of 4"). Never split.
- `submitted_by_proxy`: posted on behalf of someone offline. Show a small tag.

### Offer
```json
{
  "id": "o_8b1620aa39",
  "event_id": "sk_2025_north",
  "community": "Creighton",
  "aid_types": ["transportation", "accessible_transport"],
  "capacity": 1,
  "accessible": true,
  "source_post_id": null,
  "parse_confidence": 1.0,
  "status": "exhausted",
  "created_at": "2026-11-28T17:26:38.331431Z",
  "synthetic": true
}
```
- `capacity`: seats, beds or units; a household uses `household_size` units.
- `accessible`: wheelchair-accessible vehicle or space.

### Match
```json
{
  "id": "m_f125cb78db",
  "need_id": "n_ca910b54e8",
  "offer_id": "o_8b1620aa39",
  "units": 1,
  "score": 10.2,
  "reason": "Transportation need in Creighton (immediate, mobility, no vehicle, 1 person) matched to an offer in Creighton (same); 0 of 1 left.",
  "mode": "optimal",
  "status": "claimed",
  "requester_confirmed": true,
  "created_at": "2026-11-28T17:26:38.336533Z"
}
```
- `reason`: a ready-to-show sentence explaining the match.
- `status`: `proposed` = suggested by the system; `claimed` = **the helper accepted**.
- `requester_confirmed`: the person who asked confirmed they still need it.
- **Proposed matches can move.** Each new post re-plans every proposed match, so a more
  urgent need can take an offer. Always refetch; never keep a local list. Accepted
  (`claimed`) matches never move.
- `score`: internal. Don't show it.
- `GET /matches` adds `aid_type`, `need_community`, `offer_community` for the map.

### Need card (from `/priority`, `/needs/{id}`, `/suggestions`)
The main object the screens show: a Need plus everything needed to display it.
```json
{
  "need": { "id": "n_unv0009", "community": "Pelican Narrows", "aid_type": "chronic_care_medication",
            "urgency": "immediate", "household_size": 2, "health_flags": ["medication", "no_vehicle"],
            "parse_confidence": 0.45, "status": "open", "...": "..." },
  "priority": {
    "urgency": 3.0,
    "health": 2.0,
    "hard_to_reach": 0.5,
    "no_vehicle": 0.2,
    "medication": 0.2,
    "priority": 11.4
  },
  "unverified": true,
  "state": "Waiting for a helper",
  "notes": [
    "Unverified: the post was hard to read automatically. Check details before acting.",
    "No helper yet: nobody has offered medication refill."
  ],
  "post_text": "auntie in PN needs her pills 2 of us no ride",
  "match": null
}
```
- **`priority`**: why this need ranks where it does. Formula:
  `urgency × health × (1 + hard_to_reach + no_vehicle + medication)`. Show it as chips:
  "Immediate", "Health ×2", "Hard to reach +0.5", "No vehicle", "Medication".
  **`hard_to_reach` is our remote-area signal**: 0 to 1, from distance to the nearest host
  town and closeness to the fire. Make it prominent; above 0.6 label it "Remote / hard to
  reach". On the demo feed it ranges from about 0.48 to 0.81.
- **`state`**: one ready-to-show line. Possible values:
  "Needs medical services, not a volunteer", "Waiting for a helper",
  "Helper suggested, waiting for them to accept",
  "Helper accepted, waiting for the person to confirm", "Helper accepted and confirmed".
- **`notes`**: plain sentences to show under the card (medical, unverified, no offer yet).
- **`post_text`**: the original synthetic post, or null for form submissions.
- **`match`**: the current match plus `offer_community`, or null. `/suggestions` cards also
  have `reason`.

### Note (in `tick` responses)
```json
{"id": "rev_weak_post_stub_1_n1", "need_id": "post_stub_1_n1", "offer_id": null,
 "reason": "weak_fit", "note": "No helper yet: nobody has offered medication refill.",
 "created_at": "2026-11-28T17:26:38.341153Z"}
```
`reason`: `clinical_escalation` (medical), `low_confidence` (unverified), `weak_fit` (no
offer or only distant ones). Elsewhere you only get the `note` strings.

### Post (from `/tick`)
```json
{"id": "post_stub_1", "event_id": "sk_2025_north", "channel": "sms",
 "text": "need insulin refill, evacuated from Creighton, family of 3, no car",
 "created_at": "2026-11-28T17:26:38.340803+00:00", "synthetic": true}
```
`channel`: `reddit`, `youtube_comment`, `sms`, `phone_transcript`, `intake_form`. Synthetic,
so the text can be shown.

### Enums and display labels

**Aid types.** Mark the four health types with a health icon.
| value | label | health |
|---|---|---|
| accommodation | Accommodation | |
| transportation | Transportation | |
| accessible_transport | Accessible transport | yes |
| food_water | Food and water | |
| supplies_goods | Supplies | |
| financial_donation | Financial donation | |
| in_kind_donation | Donated goods | |
| volunteer_labour | Volunteer help | |
| animal_care | Animal care | |
| childcare | Childcare | |
| employment | Employment | |
| information_navigation | Information | |
| emotional_social_support | Emotional support | |
| medical_health | Medical | yes |
| chronic_care_medication | Medication refill | yes |
| mobility_disability_support | Mobility support | yes |
| equipment_tools | Equipment | |
| other | Other | |

**Urgency**: `immediate` "Immediate", `short_term` "Next few days", `ongoing_recovery`
"Recovery".

**Health flags**: `medication` "Needs medication", `mobility` "Mobility needs", `no_vehicle`
"No vehicle", `oxygen` "Oxygen", `dialysis` "Dialysis", `stretcher` "Stretcher transport",
`other_clinical` "Other clinical". The last four always mean medical services.

**Need status**: `open` "Waiting", `matched` "Helper suggested", `claimed` "Helper accepted",
`escalated` "Medical services", `hidden` (removed as spam; never shown). `in_review` is no
longer used.

**Offer status**: `open` "Available", `exhausted` "Fully used", `withdrawn` "Removed" (spam).

---

## 5. Endpoints (Person B)

### Posting

#### `POST /tick`
The next synthetic social post arrives, is parsed, routed and matched. Drives the live feed.
```json
{
  "post":  {"id": "post_stub_1", "channel": "sms", "text": "need insulin refill, evacuated from Creighton, family of 3, no car", "...": "..."},
  "items": [{"id": "post_stub_1_n1", "aid_type": "chronic_care_medication", "status": "open", "parse_confidence": 0.9, "...": "..."}],
  "notes": [{"reason": "weak_fit", "note": "No helper yet: nobody has offered medication refill.", "...": "..."}],
  "new_matches": []
}
```
- `items`: the Needs (have `aid_type`) and Offers (have `aid_types`) parsed from the post.
- There is no endpoint listing past posts. Keep tick responses in client state for the feed.

#### `POST /needs`: "I need help" form
Body (`community`, `aid_type`, `urgency` required):
```json
{"community": "Creighton", "aid_type": "transportation", "urgency": "immediate",
 "household_size": 1, "needs_accessible": false, "health_flags": ["mobility", "no_vehicle"],
 "submitted_by_proxy": true}
```
Response: `{ "item": Need, "notes": [string], "new_matches": [Match] }`. **Save `item.id`
in local storage.** It's how this person sees their status later (`GET /needs/{id}`).
Captured: this wheelchair user's post re-planned two matches. They got the accessible van,
and the car user who posted earlier moved to a car from Prince Albert:
```json
{
  "item": {"id": "n_ca910b54e8", "status": "matched", "...": "..."},
  "notes": [],
  "new_matches": [
    {"id": "m_49af569f09", "reason": "Transportation need in Creighton (short term, 1 person) matched to an offer in Prince Albert (far); 1 of 2 left.", "status": "proposed", "...": "..."},
    {"id": "m_f125cb78db", "reason": "Transportation need in Creighton (immediate, mobility, no vehicle, 1 person) matched to an offer in Creighton (same); 0 of 1 left.", "status": "proposed", "...": "..."}
  ]
}
```

#### `POST /offers`: "I can help" form
Body (`community`, `aid_types` required, at least 1 type):
```json
{"community": "Creighton", "aid_types": ["transportation", "accessible_transport"], "capacity": 1, "accessible": true}
```
Response: `{ "item": Offer, "notes": [], "new_matches": [Match] }`. **Save `item.id`.** It's
how the helper sees their suggestions (`GET /suggestions?offer_id=`).

#### `POST /reset?seed=N`
Wipes everything, loads `N` synthetic posts, runs matching. Clear the client feed too.
```json
{"needs": 0, "offers": 0, "matches": 0}
```

### Community actions

#### `GET /priority`: the public ranked board
List of Need cards, already sorted: medical needs first, then everyone waiting or with a
suggested helper by priority, then accepted ones. Spam is left out.
Captured order: `escalated 9.0 "Needs medical services…"`, `open 11.4 (unverified)`,
`open 11.4`, `matched 10.2`, `matched 3.0`, `open 3.0`.

#### `GET /needs/{need_id}`: "I need help" status
One Need card (example in section 4). 404 if unknown.

#### `GET /suggestions?offer_id=`: "I can help" view
```json
{
  "offer": {"id": "o_8b1620aa39", "community": "Creighton", "capacity": 1, "status": "exhausted", "...": "..."},
  "remaining_capacity": 0,
  "suggestions": [
    {"need": {"id": "n_ca910b54e8", "...": "..."},
     "priority": {"urgency": 3.0, "health": 2.0, "hard_to_reach": 0.5, "no_vehicle": 0.2, "medication": 0.0, "priority": 10.2},
     "unverified": false,
     "state": "Helper suggested, waiting for them to accept",
     "notes": [], "post_text": null,
     "match": {"id": "m_f125cb78db", "status": "proposed", "...": "..."},
     "reason": "Transportation need in Creighton (immediate, mobility, no vehicle, 1 person) matched to an offer in Creighton (same); 0 of 1 left."}
  ]
}
```
Empty `suggestions` means nobody needs this right now. Say "No one needs this right now.
We'll suggest someone as soon as they do."

#### `POST /matches/{match_id}/accept`
The helper says yes. Returns the Match with `"status": "claimed"`. It will never be
re-planned. 404 if the match moved (refetch suggestions).

#### `POST /matches/{match_id}/decline`
The helper says no. That pair is never suggested again and the need is re-matched.
```json
{"need": {"id": "n_667f8b46f4", "status": "open", "...": "..."}, "new_matches": []}
```

#### `POST /matches/{match_id}/confirm`
The person who asked confirms they still need it. Returns the Match with
`"requester_confirmed": true`. If the need was unverified, this also verifies it (the
"Unverified" note disappears).

#### `POST /needs/{need_id}/escalate`
Anyone can flag "this needs medical services". It only ever moves toward safety: any match
is released and the freed offer goes to someone else. Returns the Need with
`"status": "escalated"`. Ask "Is this a medical need (oxygen, dialysis, stretcher)?" first.

#### `POST /needs/{need_id}/help`
"I'll help" straight from the board, without posting an offer. Body `{"helper": "Priya"}`
(1–40 characters, shown in the help log). Any suggested match is released so its offer goes to
someone else. Returns the Need card with `"state": "Priya is helping"`. 409 if someone is
already helping, or the need is medical, hidden or resolved.

#### `POST /needs/{need_id}/resolve`
The help happened. Body `{"helper": "Priya"}` (who pressed it). The need leaves `/priority`
and is added to the help log. Returns the log entry:
```json
{"event_id": "sk_2025_north", "need_id": "post_sk_2025_north_034_n1", "aid_type": "chronic_care_medication",
 "community": "Buffalo Narrows", "household_size": 4, "helper": "Priya",
 "how": "helped directly from the board", "resolved_by": "Priya",
 "resolved_at": "2026-11-28T19:59:12.000000+00:00", "source_post_id": "post_sk_2025_north_034"}
```
`helper` is whoever said "I'll help" or accepted the match; if a match was accepted without a
name it reads "Helper from Saskatoon". `how` is "accepted a suggested match" or "helped
directly from the board". 409 for medical, hidden or already resolved needs.
`POST /matches/{id}/accept` also takes an optional `{"helper": "..."}` body.

#### `GET /log`
Completed requests, newest first (the entries above). The board shows them in the Help log drawer.

#### `GET /posts/{post_id}`
The original post (`id, event_id, channel, text, created_at, synthetic`). Every Need card has
`need.source_post_id`; the board links it as "View original post" to `post.html?id=...`.
404 once the demo is reset.

#### `GET /events/{event_id}/outages`
Communities with no phone or internet service, from the telecom outage report. **Sample data**
(`backend/outage_sample.json`). The board uses this, not `/quiet-communities`, for its Offline
areas tab and map rings.
```json
{"event_id": "sk_2025_north", "source": "SAMPLE DATA for the demo. ...",
 "communities": [{"community": "Stanley Mission", "service": "No cell or internet service",
   "since": "2025-06-01T17:45:00Z", "distance_band": "0-25km", "access_barrier": 0.607, "needs_received": 1}]}
```

#### `POST /needs/{need_id}/report` and `POST /offers/{offer_id}/report`
Spam report. After 3 reports the item is hidden (need → `hidden`, offer → `withdrawn`) and
whatever it held is re-matched.
```json
{"reports": 1, "hidden": false}
```

### Overview

#### `GET /match/compare`: coordinated vs first-come (the main result)
Replays both strategies from the same starting point (accepted matches stay out). Nothing
is stored.
```json
{
  "optimal": {"needs_served": 3, "needs_open": 5, "health_served": 1, "health_open": 2,
              "high_barrier_served": 0, "high_barrier_open": 0, "total_score": 12.0},
  "greedy":  {"needs_served": 2, "needs_open": 5, "health_served": 0, "health_open": 2,
              "high_barrier_served": 0, "high_barrier_open": 0, "total_score": 4.8}
}
```
(captured earlier in the session, same code path)
- Label `optimal` **"Coordinated"** and `greedy` **"First come, first served"**.
- Show: needs served, health needs served `x of y`, **remote / hard-to-reach needs served**
  (`high_barrier_*`). Skip `total_score`.
- When accepted matches cover everything, both sides read 0. Show "Nothing left to compare".
- Heaviest call (about 0.5 s at 80 needs). Refresh at most every 15 s.

#### `GET /gaps`: needs still waiting
```json
{"gaps": [{"community": "La Ronge", "aid_type": "childcare", "needs": 1, "people": 3},
          {"community": "Creighton", "aid_type": "chronic_care_medication", "needs": 1, "people": 3},
          {"community": "Pelican Narrows", "aid_type": "chronic_care_medication", "needs": 1, "people": 2}],
 "escalated_to_formal_services": 2}
```

#### `GET /equity`: who is being served
```json
{"groups": {"barrier_mid": {"served": 1, "total": 4, "share": 0.25},
            "health": {"served": 1, "total": 3, "share": 0.333},
            "non_health": {"served": 0, "total": 1, "share": 0.0}},
 "escalated_to_formal_services": 2}
```
Possible keys: `barrier_low`, `barrier_mid`, `barrier_high`, `health`, `non_health`; missing
means no needs in that group ("no needs yet", not 0%). Labels: "Easier to reach",
"Moderate", "Remote / hard to reach".

#### `GET /needs`, `GET /offers` (`?status=` optional), `GET /matches`
Plain lists for the map and counts. `POST /match/run` exists for debugging only.

---

## 6. Live behaviour

- **Live toggle**: when on, `POST /tick` every 4–6 s; prepend each response to the feed.
- **After any POST**: refetch `/priority`, `/needs`, `/offers`, `/events/{id}/outages`, `/log`
  and the open "I can help" / "I need help" view.
- **Matches move until accepted**, so refetch rather than keeping a local list.
- The backend handles one request at a time (shared lock); bursts just queue.

### Summary cards (client-side)
| Card | How |
|---|---|
| Waiting for help | needs with status `open` |
| Helper found | needs with status `matched` or `claimed` |
| Medical services | `GET /gaps` → `escalated_to_formal_services` |
| People still waiting | sum of `people` in `GET /gaps` |
| Quiet communities | length of `GET /events/{id}/quiet-communities` (Person A) |

---

## 7. Screens

### 7.1 Overview (home, public)
```
+------------------------------------------------------------------------------------------+
| Wildfire relief board · Northern Saskatchewan 2025  [Synthetic data]                     |
|                 ● Live · 23 posts  [Simulate new post]  [I need help]  [I can help]     |
+------------------------------------------------------------------------------------------+
| Waiting 5 | Helper found 3 | Medical services 1 | People still waiting 8 | Quiet 2       |
+---------------------------+----------------------------------+---------------------------+
| LIVE FEED                 | [Matches: on] [Quiet: on]        | PRIORITY BOARD            |
| sms · 2 min ago           |                                  | [Medical] Oxygen          |
| "need insulin refill,     |   map: fire perimeter, community |   La Ronge                |
|  evacuated from Creighton,|   markers, needs (circles),      |   Needs medical services  |
|  family of 3, no car"     |   offers (squares), match lines, |  [Unverified] Medication  |
|  -> [Medication refill]   |   quiet rings, x = offer inside  |   Pelican Narrows · hh 2  |
|     [Immediate] [hh 3]    |   the fire                       |   Remote +0.5 · Health x2 |
|     [No vehicle]          |                                  |   Waiting for a helper    |
|     Waiting for a helper  |   legend (section 8)             |  Transportation           |
| reddit · 3 min ago …      |                                  |   Creighton · Mobility    |
|                           |                                  |   Helper suggested        |
+---------------------------+----------------------------------+---------------------------+
| COORDINATED vs FIRST COME                 | WAITING BY TYPE                              |
| Needs served           3   vs  2          | Medication refill   ███████ 2                |
| Health needs served    1/2 vs  0/2        | Childcare           ███████ 1                |
| Remote needs served    –   vs  –          | Medical services: 2                          |
+-------------------------------------------+----------------------------------------------+
```
- **Header**: title, "Synthetic data" pill, live indicator with the number of posts this
  session, **Simulate new post** (one tick), Live toggle, and buttons into the two
  personal screens. No evacuation clock: nothing tracks that.
- **Live feed**: channel and time, post text, parsed chips, then `state`. This shows the
  "aggregates and parses social posts" part of the challenge. Keep it on the home screen.
- **Priority board**: `GET /priority` as compact cards: aid-type tag, community, `state`,
  priority chips with **remote / hard-to-reach** highlighted, "Unverified" tag. Read-only
  here; acting happens in the personal screens. A small "Report" link per card.
- **Coordinated vs first come** (`GET /match/compare`) was removed from the board by the
  team; the endpoint still works for the pitch numbers.
- **Waiting by type**: `GET /gaps` summed by `aid_type`, horizontal bars; health types in
  the warm colour.

### 7.2 I can help (helper)
1. **Offer form** (if no saved offer id): community, what you can offer (multi-select),
   how many (capacity), wheelchair accessible. `POST /offers`, save `item.id`.
2. **Your suggestions**: `GET /suggestions?offer_id=`. Each card shows the need, its
   `reason` sentence, priority chips, `post_text` if unverified, and buttons:
   - **Accept** → `POST /matches/{match.id}/accept`
   - **Not me** → `POST /matches/{match.id}/decline`
   - **This is medical** → `POST /needs/{need.id}/escalate` (confirm first)
   - **Report** → `POST /needs/{need.id}/report`
3. Show `remaining_capacity` ("2 seats left"). After accepting, show "Waiting for them to
   confirm" until the card's `match.requester_confirmed` is true.

### 7.3 I need help (evacuee, or someone posting for them)
1. **Need form** (if no saved need id): community (dropdown), what you need (aid type), how
   urgent, household size, needs wheelchair-accessible transport, health flags, "I'm posting
   for someone else". `POST /needs`, save `item.id`. Show the outcome: helper suggested
   (show `reason`), medical services (show the note and where to get help), or waiting.
2. **Your status**: `GET /needs/{id}`. Show `state`, the helper's community
   (`match.offer_community`), `notes`.
3. When `match.status` is `claimed` and not yet confirmed: a big **"Yes, I still need
   this"** button → `POST /matches/{match.id}/confirm`.
4. Small "This is medical" link → escalate.

Community dropdown: from `GET /events/{id}/map` → `communities[].name` (section 8). For
Northern Saskatchewan that gives:
- Evacuated: Creighton, Denare Beach, La Ronge, Air Ronge, Lac La Ronge Indian Band,
  Pelican Narrows, East Trout Lake, Whelan Bay, Cumberland House, Buffalo Narrows, Weyakwin,
  Timber Bay, Sucker River, Stanley Mission, Brabant Lake
- Host: Prince Albert, Saskatoon, Regina, Melfort, Nipawin, Tisdale, North Battleford,
  Flin Flon, Moose Jaw, Swift Current

### 7.4 Context (lower priority)
Aggregate charts from the real dataset (Person A's insights): activity by week, aid types,
posts per evacuated community. Caveat: "Facebook and TikTok are not in the dataset; low
counts may reflect where people posted, not lower need." Cite: "Wildfire Collective
Hackathon mutual-aid dataset, release Nov 24, 2026".

---

## 8. Person A endpoints

Captured on `main` after `POST /reset?seed=20`.

### `GET /events/{event_id}/map`
```json
{
  "event_id": "sk_2025_north",
  "perimeter": {"type": "FeatureCollection", "features": ["... 1 MultiPolygon, about 2 MB ..."]},
  "note": null,
  "communities": [
    {"name": "Creighton", "event_id": "sk_2025_north", "province": "SK", "role": "evacuated",
     "lat": 54.75375, "lon": -101.89871, "distance_band": "inside_or_adjacent", "point_type": "TOWN",
     "needs_received": 1, "quiet": true}
  ]
}
```
- **This call takes about 0.5 s** (it reads the perimeter file every time). Call it once at
  startup and use the quiet-communities endpoint for updates.
- The perimeter covers the whole 2025 Saskatchewan season, so fit the map to the
  communities, not to the perimeter. It has thousands of parts: draw it with a canvas
  renderer.
- `perimeter` is GeoJSON, or null with a `note` (e.g. Summerland has no perimeter).
- **Join B's data by community name**: needs/offers have `community`, matches have
  `need_community` / `offer_community`.

Map layers:
| Layer | Source | Style |
|---|---|---|
| Fire perimeter | `perimeter` | translucent warm fill, dashed outline |
| Communities | `communities` | label; evacuated vs host styled differently |
| Needs | `GET /needs` (not escalated, not hidden) | **circles**, warm colour |
| Offers | `GET /offers` (not withdrawn) | **squares**, cool colour |
| Excluded offers | offers whose community has `distance_band` `inside_or_adjacent` | square with **×**, "Offer excluded, inside fire" |
| Matches | `GET /matches` | line need → offer community; solid = accepted, dashed = suggested |
| Quiet communities | `quiet: true` or the quiet endpoint | dashed ring |
| Remote | `hard_to_reach` from `/priority` cards, or `access_barrier` from the quiet endpoint | optional heat or badge on remote communities |

- Shapes, not just colours, separate needs and offers (colour blindness).
- Only community-level locations: scatter markers slightly around the community point and
  say "Locations are community level".
- No roads or "single road out": not in our data.
- Use Leaflet or MapLibre with real coordinates.

### `GET /events/{event_id}/quiet-communities`
```json
[{"community": "Sucker River", "distance_band": "inside_or_adjacent", "needs_received": 0,
  "access_barrier": 0.773,
  "note": "No reports, may need checking. Contact a coordinator, do not travel into the fire zone."}]
```
Sorted by `access_barrier` (most remote first); 11 communities on the 20-post demo. The `note`
still mentions a coordinator, which we no longer have: show the rule 4 wording from section 2
instead.

### `GET /events/{event_id}/population` (Person B, sample data)
Rough residents per evacuated community, projected from earlier counts. **The counts are
made-up sample data, not real census figures**: always label them "sample estimate".
```json
{"event_id": "sk_2025_north", "year": 2025, "range": 0.15, "source": "SAMPLE DATA for the demo. ...",
 "communities": [
   {"community": "Stanley Mission", "counts": {"2011": 1500, "2016": 1550, "2021": 1600},
    "seasonal": false, "estimate": 1650, "low": 1400, "high": 1900, "note": null},
   {"community": "Lac La Ronge Indian Band", "counts": null, "seasonal": false,
    "estimate": null, "low": null, "high": null, "note": "Reserves incompletely counted in this sample, so no estimate."}]}
```
- `estimate` carries the 2016→2021 trend forward to the event year, rounded; `low`/`high` are ±15%.
- `estimate: null` means unknown: show "estimate unavailable", never 0.
- `seasonal: true` (lake and cabin areas) comes with a note that summer numbers may be much higher.
- The board joins it to the quiet communities by name: residents per quiet community, posts per
  1,000 residents, total residents in quiet communities, and the list ordered by people at stake.

### `GET /insights/summary?event_id=` and `GET /insights/coverage`
Real-data aggregates only, for the Context screen.
- `summary`: `{event_id, total_rows, by_direction, by_aid_type, by_urgency, by_date_week, citation}`.
  For `sk_2025_north`: 11 rows; by direction request 4, reports_on_aid 3, coordination 3, offer 1.
- `coverage`: `{caveat, events: [{event_id, csv_rows, evacuated_communities, rows_per_evacuated_community}]}`.
  For `sk_2025_north`: 11 rows, 15 evacuated communities, 0.73 rows per community.

### `POST /ingest` and `GET /feed/peek`
- `POST /ingest` body `{text, channel, event_id}` returns parsed Needs/Offers **without
  storing them**. "need insulin asap, family of 4, evacuated from Pelican Narrows, no car"
  comes back as a Need: Pelican Narrows, `chronic_care_medication`, immediate, household 4,
  flags medication + no_vehicle, confidence 1.0. The board's **I need help** tab uses it to
  fill in the form. The parser is keyword-based: on unusual wording it can misread the post,
  which is why the form shows the result for the person to check.
- `GET /feed/peek` returns `{post, parsed}` for the next feed post without consuming it.

---

## 9. Demo script

1. `POST /reset?seed=20`, turn on Live. Posts stream in, the priority board fills, matches
   appear on the map.
2. A medical post (oxygen) appears on top as "Needs medical services".
3. Point at a remote community's card: "Hard to reach +0.7", ranked above a closer one.
4. Open **I can help** with the accessible van: it was suggested to the wheelchair user,
   not the person who posted first. Accept it.
5. Open **I need help** as that person and confirm.
6. Show **Coordinated vs first come**: more people and more health needs served.
7. Show quiet communities: places near the fire with no posts.

## 10. Known limits right now

- The synthetic feed has 80 posts and then loops. A looped post is ignored (it is already on
  the board), so ticks after post 80 add nothing new; use `/reset` to start over.
- Data is lost on server restart.
