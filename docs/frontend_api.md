# Frontend API guide

For the frontend team and their AI agents. Read sections 1–3 before building anything. Every
example response below was captured from the running backend (Person B's code with Person A's
stubs), unless it is marked **planned**.

---

## 1. What the product is (so the screens are right)

The challenge: aggregate messy health requests and offers that people post **on social
channels**, parse them, match needs to offers, and give coordinators one place to act.

- **The main screen is a coordinator dashboard**: a live feed of incoming posts, the action
  queue, a map, and the "optimal vs first-come" comparison. Build this first.
- Users posting through our own form is a **secondary** channel (for someone posting on behalf
  of a person who is offline). It is a small modal or side panel, never the home screen.
- Everything is synthetic demo data. The real research dataset is never shown row by row.

## 2. Rules the UI must follow

1. Show a visible **"Synthetic demo data"** label on every screen that shows needs, offers,
   posts or matches. Every object also has `"synthetic": true`.
2. Location is **community level only** (e.g. "Creighton"). Never ask for or show addresses,
   names or phone numbers.
3. Escalated needs say **"Handled by formal health services"**. Never offer to match them to
   a volunteer, and don't show a claim button on them.
4. Quiet communities say: **"No reports, may need checking. Contact a coordinator, do not
   travel into the fire zone."** Never "no need here".
5. Status is never shown by colour alone. Always pair colour with a text label or icon
   (accessibility).
6. Don't show `parse_confidence` as a percentage to the public. Coordinators can see "Needs
   a parse check" instead.

## 3. Running the backend

```bash
git fetch origin && git checkout backend-b      # or main, once backend-b is merged
python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
git lfs install && git lfs pull --include="data/*.csv,data/*.json"
uvicorn backend.app:app --reload                # http://127.0.0.1:8000
```

- Interactive docs with every endpoint and schema: **http://127.0.0.1:8000/docs**
- CORS is open (`*`), so a dev server on any port can call it.
- No auth.
- **Data lives in memory.** A server restart (including `--reload` after a backend code
  change) wipes everything. Call `POST /reset?seed=N` to start a demo.
- Health check: `GET /health` returns `{"ok": true}`.

### Conventions
| Thing | Rule |
|---|---|
| Base URL | `http://127.0.0.1:8000` (make it a config value) |
| Event | Every endpoint takes `?event_id=`, default `sk_2025_north` (Northern Saskatchewan 2025). Just omit it. |
| IDs | Strings. Needs `n_…` or `post_…_n1`, offers `o_…`, matches `m_…`, reviews `rev_…`. Treat as opaque. |
| Timestamps | ISO 8601 UTC. Some end in `Z`, some in `+00:00`; `new Date(value)` handles both. |
| 404 | `{"detail": "match not found"}`: show the message. |
| 422 | `{"detail": [{"loc": ["body", "aid_type"], "msg": "...", ...}]}`: bad input. Map `loc[1]` to the form field and show `msg`. |
| Real-time | No websockets. Refetch after each action and poll while "Live" is on (section 6). |

---

## 4. Data types

### Need
```json
{
  "id": "n_24f1e58dd1",
  "event_id": "sk_2025_north",
  "community": "Creighton",
  "aid_type": "transportation",
  "urgency": "immediate",
  "household_id": "n_24f1e58dd1",
  "household_size": 1,
  "needs_accessible": false,
  "health_flags": ["mobility"],
  "submitted_by_proxy": true,
  "source_post_id": null,
  "parse_confidence": 1.0,
  "status": "matched",
  "created_at": "2026-11-28T15:28:45.111945Z",
  "synthetic": true
}
```
- One Need is **one aid type**. A post asking for a ride and a room becomes two Needs with the
  same `household_id`. Group them in the UI when showing a post.
- `household_size`: people who must stay together. Show "Household of 4".
- `submitted_by_proxy`: someone posted for a person who is offline. Show a small "Posted on
  behalf of someone" tag.
- `source_post_id`: the feed post it came from (null for form submissions).

### Offer
```json
{
  "id": "o_4d6d93c51b",
  "event_id": "sk_2025_north",
  "community": "Creighton",
  "aid_types": ["transportation", "accessible_transport"],
  "capacity": 1,
  "accessible": true,
  "source_post_id": null,
  "parse_confidence": 1.0,
  "status": "exhausted",
  "created_at": "2026-11-28T15:28:45.084289Z",
  "synthetic": true
}
```
- `capacity`: seats, beds or units. A household uses `household_size` units.
- `accessible`: wheelchair-accessible vehicle or space. Show an accessibility icon.

### Match (from `GET /matches`, with extra fields for the map)
```json
{
  "id": "m_f1840c635b",
  "need_id": "n_24f1e58dd1",
  "offer_id": "o_4d6d93c51b",
  "units": 1,
  "score": 9.0,
  "reason": "Transportation need in Creighton (immediate, mobility, 1 person) matched to an offer in Creighton (same); 0 of 1 left.",
  "mode": "optimal",
  "status": "proposed",
  "created_at": "2026-11-28T15:28:45.113628+00:00",
  "aid_type": "transportation",
  "need_community": "Creighton",
  "offer_community": "Creighton"
}
```
- `reason` is a ready-to-show sentence. Show it as the match explanation.
- `status`: `proposed` (suggested, not confirmed) or `claimed` (a helper confirmed).
- **Proposed matches can be replaced.** Each new post re-plans every unclaimed match, so a
  later, more urgent need can take an offer. The old match id disappears and a new one
  appears. Always refetch `GET /matches`; never keep a local list and append to it. Claimed
  matches never change.
- `score` is internal. Don't show it, or show it only in a coordinator "details" view.

### ReviewItem
```json
{
  "id": "rev_weak_post_stub_1_n1",
  "need_id": "post_stub_1_n1",
  "offer_id": null,
  "reason": "weak_fit",
  "note": "No feasible offer yet: nobody has offered medication refill.",
  "created_at": "2026-11-28T15:27:35.448805Z"
}
```
`reason` is one of:
| reason | Meaning | UI |
|---|---|---|
| `clinical_escalation` | Oxygen, dialysis, stretcher or other clinical need, or a coordinator escalated it | Red "Formal services" badge |
| `low_confidence` | The parser wasn't sure it read the post right | "Needs a parse check" + Approve button |
| `weak_fit` | No allowed offer, or only poor ones | Show `note`; action "Find or recruit an offer" |

### Post (from `/tick`)
```json
{
  "id": "post_stub_1",
  "event_id": "sk_2025_north",
  "channel": "sms",
  "text": "need insulin refill, evacuated from Creighton, family of 3, no car",
  "created_at": "2026-11-28T15:27:35.448694+00:00",
  "synthetic": true
}
```
`channel` is one of `reddit`, `youtube_comment`, `sms`, `phone_transcript`, `intake_form`.
Show a small channel icon or label. The text is synthetic, so it can be shown as-is (unlike
the real dataset).

### Enums and display labels

**Aid types** (`aid_type`, `aid_types`). Mark the four health types with a health icon.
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

**Health flags**: `medication` "Needs medication", `mobility` "Mobility needs",
`no_vehicle` "No vehicle", `oxygen` "Oxygen", `dialysis` "Dialysis", `stretcher`
"Stretcher transport", `other_clinical` "Other clinical". The last four always mean
escalated.

**Need status**
| status | Label | Meaning |
|---|---|---|
| `open` | Waiting | No offer yet |
| `in_review` | Needs a parse check | Low parser confidence; coordinator must approve |
| `matched` | Match proposed | Has a proposed match, not confirmed |
| `claimed` | Confirmed | A helper confirmed |
| `escalated` | Formal services | Handed to formal health services; never matched |

**Offer status**: `open` "Available", `exhausted` "Fully used", `withdrawn` "Withdrawn"
(not used yet).

---

## 5. Endpoints (Person B, working now)

### `POST /reset?seed=N`
Wipes all data, loads `N` synthetic posts from the feed, runs matching. Use for the "Reset
demo" button. Also clear the client-side feed history (section 6).
```json
{"needs": 3, "offers": 0, "matches": 0, "reviews": 3}
```
`seed` must be ≥ 0 (422 otherwise).

### `POST /tick`
The next synthetic social post arrives, is parsed, routed and matched. This drives the
"live" effect.
```json
{
  "post":  { "id": "post_stub_1", "channel": "sms", "text": "need insulin refill, evacuated from Creighton, family of 3, no car", "...": "..." },
  "items": [ { "id": "post_stub_1_n1", "aid_type": "chronic_care_medication", "status": "open", "parse_confidence": 0.9, "...": "..." } ],
  "reviews": [ { "reason": "weak_fit", "note": "No feasible offer yet: nobody has offered medication refill.", "...": "..." } ],
  "new_matches": []
}
```
- `items`: the Needs/Offers parsed from the post (0 or more). An item has `aid_types` (list)
  if it is an Offer, `aid_type` (single) if it is a Need.
- `reviews`: review items for those items (escalation, parse check, weak fit).
- `new_matches`: matches created this tick (Match without the map fields). Earlier proposed
  matches may also have been replaced, so refetch `/matches`.
- **There is no endpoint that lists past posts.** Keep the tick responses in client state to
  show the feed.

### `POST /needs` (secondary intake form)
Body (only `community`, `aid_type`, `urgency` are required):
```json
{
  "community": "Creighton",
  "aid_type": "transportation",
  "urgency": "immediate",
  "household_size": 1,
  "needs_accessible": false,
  "health_flags": ["mobility"],
  "submitted_by_proxy": true
}
```
Response: `{ "item": Need, "review": ReviewItem | null, "new_matches": [Match] }`.
Captured example (after a car user had already taken the van, this wheelchair user's need
re-planned both):
```json
{
  "item": { "id": "n_24f1e58dd1", "status": "matched", "...": "..." },
  "review": null,
  "new_matches": [
    { "id": "m_29d1a763a8", "reason": "Transportation need in Creighton (short term, 1 person) matched to an offer in Prince Albert (far); 1 of 2 left.", "status": "proposed", "...": "..." },
    { "id": "m_f1840c635b", "reason": "Transportation need in Creighton (immediate, mobility, 1 person) matched to an offer in Creighton (same); 0 of 1 left.", "status": "proposed", "...": "..." }
  ]
}
```
Show the user the outcome: matched (show `reason`), escalated ("Sent to formal health
services"), or waiting (show `review.note`).

### `POST /offers` (secondary intake form)
Body (`community`, `aid_types` required; `aid_types` needs at least 1 entry):
```json
{"community": "Flin Flon", "aid_types": ["accommodation", "food_water"], "capacity": 6, "accessible": false}
```
Response: `{ "item": Offer, "review": null, "new_matches": [Match] }`.

### `GET /needs?status=` and `GET /offers?status=`
Lists. `status` is optional (an unknown value returns `[]`).

### `GET /matches`
List of Match with `aid_type`, `need_community`, `offer_community` (section 4). Use for the
map lines and the matches list.

### `GET /queue`: the coordinator's to-do list
Already sorted. **Render it in the order given:** clinical escalations, then offers waiting
for a parse check, then needs by priority. Claimed needs are left out.
```json
[
  {"kind": "need",  "item": {"id": "n_9aa008d0ba", "aid_type": "medical_health", "status": "escalated", "...": "..."},
   "priority": 9.0, "action": "Call formal health services",
   "note": "Route to formal health services (oxygen).", "match": null},
  {"kind": "offer", "item": {"id": "o_lowconf01", "aid_types": ["supplies_goods"], "parse_confidence": 0.45, "...": "..."},
   "priority": null, "action": "Check the parse against the original post, then approve",
   "note": "Parser confidence 0.45; check the original post.", "match": null},
  {"kind": "need",  "item": {"id": "post_stub_1_n1", "aid_type": "chronic_care_medication", "status": "open", "...": "..."},
   "priority": 11.4, "action": "Find or recruit an offer",
   "note": "No feasible offer yet: nobody has offered medication refill.", "match": null},
  {"kind": "need",  "item": {"id": "n_24f1e58dd1", "status": "matched", "...": "..."},
   "priority": 9.0, "action": "Confirm and claim the proposed match",
   "note": null, "match": {"id": "m_f1840c635b", "reason": "Transportation need in Creighton (immediate, mobility, 1 person) matched to an offer in Creighton (same); 0 of 1 left.", "...": "..."}}
]
```
Buttons per row:
| Row | Buttons |
|---|---|
| `kind: "need"`, status `escalated` | none (badge "Formal services") |
| `kind: "need"`, status `in_review` | **Approve** → `POST /reviews/{item.id}/approve`; **Escalate** |
| `kind: "need"`, status `open` | **Escalate** |
| `kind: "need"`, status `matched` | **Claim** → `POST /matches/{match.id}/claim`; **Escalate** |
| `kind: "offer"` | **Approve** → `POST /reviews/{item.id}/approve` |

`priority` is for sorting and can be shown as a small "priority" bar. Don't show it as a raw
number to the public.

### `POST /matches/{match_id}/claim`
Marks a proposed match as confirmed. Returns the Match with `"status": "claimed"`. 404 if the
id is gone (it may have been re-planned: refetch and retry).

### `POST /needs/{need_id}/escalate`
Sends the need to formal services and frees any offer it held (which is then re-matched to
someone else). Returns the Need with `"status": "escalated"`. 404 if unknown. Ask "Send to
formal health services?" before calling. It can't be undone.

### `POST /reviews/{item_id}/approve`
A coordinator confirms a low-confidence parse is right. Works for a Need (`in_review`) or an
Offer. Returns `{ "item": Need|Offer, "new_matches": [Match] }`:
```json
{
  "item": {"id": "n_lowconf01", "community": "Pelican Narrows", "aid_type": "food_water", "parse_confidence": 1.0, "status": "matched", "...": "..."},
  "new_matches": [{"id": "m_7b91d7db5a", "reason": "Food and water need in Pelican Narrows (immediate, household of 2) matched to an offer in Flin Flon (far); 0 of 6 left.", "...": "..."}]
}
```
404 `{"detail": "no parse waiting for review with this id"}` if there's nothing to approve.

### `GET /gaps`: unmet needs
```json
{
  "gaps": [
    {"community": "La Ronge", "aid_type": "childcare", "needs": 1, "people": 3},
    {"community": "Creighton", "aid_type": "chronic_care_medication", "needs": 1, "people": 3},
    {"community": "Pelican Narrows", "aid_type": "food_water", "needs": 1, "people": 2}
  ],
  "escalated_to_formal_services": 1
}
```
Sorted by `people`. Good as a heatmap (community × aid type) or a ranked list. Show the
escalated count separately as "Sent to formal services".

### `GET /equity`: who is being served
```json
{
  "groups": {
    "barrier_mid": {"served": 3, "total": 6, "share": 0.5},
    "non_health":  {"served": 2, "total": 4, "share": 0.5},
    "health":      {"served": 1, "total": 2, "share": 0.5}
  },
  "escalated_to_formal_services": 1
}
```
- Groups only appear if they have needs. Possible keys: `barrier_low`, `barrier_mid`,
  `barrier_high`, `health`, `non_health`. Render missing ones as "no needs yet", not 0%.
- Barrier = how hard it is for that community to reach help (distance to the fire, distance
  to a host town). Labels: "Easier to reach", "Moderate", "Hard to reach".
- Until Person A's code is merged every community scores 0.5, so only `barrier_mid` appears.

### `GET /match/compare`: the main demo result
Replays both strategies from the same starting point. Nothing is stored.
```json
{
  "optimal": {"needs_served": 3, "needs_open": 5, "health_served": 1, "health_open": 2,
              "high_barrier_served": 0, "high_barrier_open": 0, "total_score": 12.0},
  "greedy":  {"needs_served": 2, "needs_open": 5, "health_served": 0, "health_open": 2,
              "high_barrier_served": 0, "high_barrier_open": 0, "total_score": 4.8}
}
```
- `optimal` = our coordinated matching. `greedy` = **first come, first served**, which is how
  scattered social feeds work today. Label it that way, not "greedy".
- Show side by side: "Needs served 3 vs 2", "Health needs served 1 of 2 vs 0 of 2",
  "Hard-to-reach needs served". `total_score` is internal; skip it or show it in details.
- It is the heaviest call (about 0.5 s at 80 needs). Call it on demand or every 15 s, not on
  every tick.

### `POST /match/run?mode=optimal|greedy`
Runs matching by hand. The dashboard doesn't need it, since every post already triggers
matching. Don't add a button for it unless needed for debugging.

---

## 6. Live behaviour (how to make it feel real-time)

- **Live toggle**: when on, call `POST /tick` every 4–6 seconds. Append each response to a
  client-side feed list (newest on top) and then refetch.
- **After any POST** (tick, claim, escalate, approve, form submit): refetch `/queue`,
  `/matches`, `/gaps`, `/equity` and the summary counts. Refetch `/match/compare` at most every
  15 s or when its panel is opened.
- **Matches move.** Animate a match line in when it appears and fade it out when it
  disappears, rather than diffing by id across ticks.
- Don't fire many requests in parallel on purpose. The backend serialises them (one shared
  lock), so a burst just queues.

### Summary cards (computed on the client)
The cards must not overlap. Waiting + Matched + Formal services = all needs.
| Card | How |
|---|---|
| Waiting | needs with status `open` or `in_review` (from `GET /needs`) |
| Matched | needs with status `matched` or `claimed` |
| Formal services | `GET /gaps` → `escalated_to_formal_services` |
| People still waiting | sum of `people` in `GET /gaps` (households count every person) |
| Quiet communities | length of Person A's `GET /events/{id}/quiet-communities` (show "–" until merged) |

---

## 7. Screens

### 7.1 Coordinator dashboard (home, build first)
```
+------------------------------------------------------------------------------------------+
| Evacuation relief board · Northern Saskatchewan 2025  [Synthetic data]                   |
|                                       ● Live · 23 posts   [Simulate new post] [Reset]   |
+------------------------------------------------------------------------------------------+
| Waiting 5 | Matched 3 | Formal services 1 | People still waiting 8 | Quiet communities 2 |
+---------------------------+----------------------------------+---------------------------+
| LIVE FEED                 | [Matches: on] [Quiet: on]        | ACTION QUEUE              |
| sms · 2 min ago           |                                  | [Oxygen]       La Ronge   |
| "need insulin refill,     |   map: fire perimeter, community |  Formal services          |
|  evacuated from Creighton,|   markers, need/offer markers,   | [Needs check]  Flin Flon  |
|  family of 3, no car"     |   match lines, quiet rings,      |  Offer: supplies, 3 units |
|  -> [Medication refill]   |   x on offers inside the fire    |  [Approve]                |
|     [Immediate] [hh 3]    |                                  | [Medication]   Creighton  |
|     [No vehicle]          |   legend (section 8)             |  No offer yet, hh 3       |
|     No offer yet          |                                  |  [Escalate]               |
| reddit · 3 min ago …      |                                  | [Accessible ride] Creighton|
|                           |                                  |  1 driver, same community |
|                           |                                  |  [Confirm match]          |
+---------------------------+----------------------------------+---------------------------+
| OPTIMAL vs FIRST-COME                     | UNMET NEEDS BY TYPE                          |
| Needs served        3   vs  2             | Medication refill   ███████ 3                |
| Health needs served 1/2 vs  0/2           | Childcare           ███████ 3                |
| Hard to reach       –   vs  –             | Food and water      ████    2                |
+-------------------------------------------+----------------------------------------------+
```
- **Header**: the title, a "Synthetic data" pill, a Live indicator showing the number of posts
  received this session (count of tick responses), a **Simulate new post** button (one
  `POST /tick`), the Live toggle (auto-tick) and **Reset**. Don't show an evacuation clock
  ("hour 18 of 72"). Nothing in the backend tracks evacuation time.
- **Live feed**: each card shows channel and time, the post text, then the parsed items as
  chips (aid type, urgency, household size, health flags) and the outcome: matched (show
  `reason`), formal services, waiting (show `note`), or needs a parse check. This panel
  shows the "aggregates and parses posts" part of the challenge, so don't drop it.
- **Map**: section 8. Two toggles above it: Matches on/off, Quiet communities on/off.
- **Action queue**: `GET /queue` rendered as compact rows: aid-type tag (health types in a
  warm colour), community on the right, one line of text, one primary button (section 5
  table). Wording for the primary button: Claim = "Confirm match".
- **Optimal vs first-come**: `GET /match/compare` as a small two-column table. This is the
  main result of the demo; keep it on the home screen, not in a hidden tab.
- **Unmet needs by type**: `GET /gaps` summed by `aid_type` (add up `needs`), sorted
  descending, horizontal bars with counts. Health types in the warm colour, others neutral.
  Show "Formal services: N" under it from `escalated_to_formal_services`.

### 7.2 Match detail (drawer or modal from a queue row or map line)
Need card ↔ Offer card, the `reason` sentence, status, and Claim / Escalate buttons. Get the
need and offer from `GET /needs` and `GET /offers` by id.

### 7.3 Equity panel
Bars for `share` per group from `GET /equity`, labelled "Easier to reach / Moderate / Hard to
reach" and "Health / Other". Note under it: "Escalated needs are handled by formal services
and not counted here."

### 7.4 Submit on behalf of someone (secondary)
A modal opened from a small button ("+ Add a need or offer"). Two tabs: Need / Offer.
- Need fields: community (dropdown), aid type (dropdown, section 4 labels), urgency (3
  options), household size (number ≥ 1), "needs wheelchair-accessible transport"
  (checkbox → `needs_accessible`), health flags (checkboxes), "I'm posting for someone else"
  (checkbox → `submitted_by_proxy`).
- Offer fields: community, aid types (multi-select, at least 1), capacity (≥ 1), accessible
  (checkbox).
- On submit, show the outcome from the response, then refetch.
- Community dropdown: from Person A's map endpoint once merged. Until then, hard-code the
  Northern Saskatchewan list (from `data/communities.csv`):
  - Evacuated: Creighton, Denare Beach, La Ronge, Air Ronge, Lac La Ronge Indian Band,
    Pelican Narrows, East Trout Lake, Whelan Bay, Cumberland House, Buffalo Narrows,
    Weyakwin, Timber Bay, Sucker River, Stanley Mission, Brabant Lake
  - Host: Prince Albert, Saskatoon, Regina, Melfort, Nipawin, Tisdale, North Battleford,
    Flin Flon, Moose Jaw, Swift Current

### 7.5 Context (Person A's insights, lower priority)
Aggregate charts from the real dataset (section 8): activity by week, aid types,
rows per evacuated community. Always show the caveat: "Facebook and TikTok are not in the
dataset; low counts may reflect where people posted, not lower need." Cite: "Wildfire
Collective Hackathon mutual-aid dataset, release Nov 24, 2026".

---

## 8. Person A endpoints (planned, not built yet: mock them)

These come from `plan_backend.md` section 5. **The shapes are the plan's, not captured
output.** Build against a local mock JSON file and confirm the exact fields with Person A when
they merge.

### `GET /events/{event_id}/map` (planned)
```json
{
  "perimeter": {"type": "FeatureCollection", "features": ["... simplified fire perimeter ..."]},
  "note": null,
  "communities": [
    {"name": "Creighton", "event_id": "sk_2025_north", "province": "SK", "role": "evacuated",
     "lat": 0.0, "lon": 0.0, "distance_band": "inside_or_adjacent", "point_type": "TOWN", "quiet": false}
  ]
}
```
- `perimeter` is GeoJSON (null for events without one, e.g. Summerland; then show `note`).
- `communities` are CommunityInfo plus `quiet`. Use `lat`/`lon` for markers. (The 0.0 values
  above are placeholders; real coordinates come from `data/communities.csv`.)
- **Join B's data to the map by community name**: Needs/Offers have `community`, Matches have
  `need_community` / `offer_community`. Draw a line from the need's community to the offer's.
- Marker style by `role`: evacuated vs host. Show `distance_band` in the tooltip (bands only,
  never exact km).
- Layers, top to bottom:

  | Layer | Source | Style |
  |---|---|---|
  | Fire perimeter | `perimeter` | translucent warm fill, dashed outline, label "Fire perimeter" |
  | Communities | `communities` | small label; evacuated and host styled differently |
  | Needs | `GET /needs` (not escalated) | **circle** markers, warm colour |
  | Offers | `GET /offers` | **square** markers, cool colour |
  | Excluded offers | offers whose community has `distance_band` `inside_or_adjacent` | square with an **×**, legend "Offer excluded, inside fire" (the backend never matches these) |
  | Matches | `GET /matches` | line from `need_community` to `offer_community`; solid = claimed, dashed = proposed |
  | Quiet communities | `GET /events/{id}/quiet-communities` | dashed ring around the community |

- Needs and offers differ by **shape**, not just colour (warm/cool alone fails for common
  colour blindness).
- We only know the community, not where in it. Scatter markers in a small circle around the
  community point and say "Locations are community level" under the legend.
- Draw only what the data has. No roads, highways or "single road out" lines: road data
  isn't in our dataset.
- Use a real map library (Leaflet or MapLibre) with the real coordinates once Person A's
  endpoint exists. Before that, a schematic with "Layout is illustrative" is fine.

### `GET /events/{event_id}/quiet-communities` (planned)
```json
[
  {"community": "Stanley Mission", "distance_band": "0-25km", "needs_received": 0,
   "access_barrier": 0.7,
   "text": "No reports, may need checking. Contact a coordinator, do not travel into the fire zone."}
]
```
Draw a dashed ring on the map and list them in a small "Quiet communities" panel. (Values
above are illustrative.)

### `GET /insights/summary?event_id=` and `GET /insights/coverage` (planned)
Aggregates from the real dataset only (counts by direction, aid type, urgency, week; rows per
evacuated community per event). Use for the Context screen. No row-level data.

### `POST /ingest` and `GET /feed/peek` (planned)
- `POST /ingest` body `{text, channel, event_id}` returns the parsed items. It does **not**
  store them. Use it for a "paste a post to see how it's parsed" demo box.
- `GET /feed/peek` returns the next post and its parse without consuming it.

---

## 9. Demo script (what the UI must support)

1. `POST /reset?seed=20`, then turn on Live.
2. Posts stream into the feed. Matches appear on the map and in the queue. A clinical post
   (oxygen, dialysis) jumps to the top as "Formal services".
3. Show a low-confidence item in the queue and approve it, so it gets matched.
4. Open the compare panel: optimal serves more needs and more health needs than first-come.
5. Show quiet communities: places near the fire with no posts.
6. Open the equity panel: hard-to-reach communities aren't left behind.

## 10. Known limits right now

- Until Person A merges: every new post is the same insulin SMS; every pair is "far"; every
  community has barrier 0.5 (so no `barrier_high` group and `high_barrier_*` are 0); nothing
  counts as inside the fire zone; the map, quiet-communities and insights endpoints don't
  exist (mock them).
- `/reset` can't restart Person A's feed from the first post; it continues where it was.
- Data is lost on server restart.
