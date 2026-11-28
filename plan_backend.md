# Backend plan (2 people)

> **Update (Nov 28, afternoon):** the team chose a community-based design with **no
> coordinator**. Person B's `/queue`, `/reviews/{id}/approve` and `/matches/{id}/claim` were
> replaced by `/priority`, `/suggestions`, accept / decline / confirm and spam reports, and
> low-confidence posts are matched with an "Unverified" tag instead of being held. The current
> API is in `docs/frontend_api.md`; this plan is kept as the original split of work. Person A:
> quiet-community text should say "Contact local emergency services", not "a coordinator".

Read this whole file before writing code. If you are an AI agent: you are working for
**either Person A or Person B**. Ask the human which one if it is not stated. Work only on
that person's tasks and files.

**Before your first edit**, run `git branch --show-current`. If it says `main`, create your
branch first (`git checkout -b backend-a` or `git checkout -b backend-b`). Never commit to
`main`. All work reaches `main` through a pull request (see section 8).

## 1. What we are building

Messy wildfire-evacuation posts from many channels come in → they are parsed into
structured **Needs** and **Offers** → a matcher pairs them, health needs first, with the
whole system optimised at once → coordinators see an action queue, gaps, quiet
communities and an equity view.

Two halves, one owner each:

- **Person A, Ingest + Geography:** synthetic posts, parser, community and fire data,
  quiet communities, map data, real-data insights.
- **Person B, Matching + Coordination:** store, hard rules, scoring, optimal versus greedy
  matching, review and escalation, action queue, gaps, equity, live tick.

Demo event: `sk_2025_north` (Northern Saskatchewan 2025: Creighton, Denare Beach,
Buffalo Narrows, La Ronge, Pelican Narrows and 10 more evacuated communities, plus 10
hosts). Code should work for any `event_id`, but tune and test on this one.

## 2. Rules nobody breaks

1. **Matching uses synthetic data only.** Every Post/Need/Offer/Match has `synthetic: True`
   (the model enforces it). Real rows from `data/wildfire_mutual_aid_wcan_2021_2026.csv`
   are used **only in aggregate** (counts, timelines). Never turn a real row into a Need or
   Offer, never score a real row. This is a condition of data access.
2. Never show the CSV `paraphrase` column as someone's words. If it is shown at all, label
   it "AI summary".
3. Use `distance_band`, never `km_to_burn`. Community coordinates can be several km off.
4. `bc_2026_summerland` has no fire perimeter. Return "unknown" (`None`) for it, never zero
   or empty-as-safe.
5. Do not invent facts. "Single road out" and "connectivity" are not in the data. Don't
   use them unless you add a cited source.
6. **Do not edit files you don't own** (table below). If you need a contract change, stop
   and ask both humans.
7. **Don't write test files** (no new files under `tests/`); there isn't time. Instead,
   verify every task yourself before marking it done: run the function on real inputs
   from the data, call each endpoint with `curl` or `/docs` against a running server, try
   the edge cases listed in your task, and check the output by eye. Use throwaway
   commands or a scratch script outside the repo. Report what you ran and what came back.
   The existing `tests/test_contract.py` must still pass (`pytest`, under 2 seconds).

## 3. Setup

```bash
git lfs install
git lfs pull --include="data/*.csv,data/*.json"      # everyone (small files)
git lfs pull --include="data/perimeters_sk_2025_north.geojson"   # Person A only (153 MB)
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest                                   # 4 passed at kickoff
uvicorn backend.app:app --reload         # http://127.0.0.1:8000/docs
```

Code must run on Python 3.9 (use `Optional[...]` / `List[...]` from `typing`, not `X | None`).

## 4. File ownership

| Path | Owner | Notes |
|---|---|---|
| `backend/models.py` | shared, **frozen** | Change only with both people's agreement |
| `backend/app.py` | shared, **frozen** | Only includes the two routers |
| `tests/test_contract.py` | shared, **frozen** | |
| `requirements.txt` | A | B asks A to add packages |
| `backend/geo.py` | A | Signatures frozen; B calls them |
| `backend/ingest/` (feed.py, parser.py, plus any new files) | A | `next_post` and `parse` signatures frozen |
| `backend/insights.py` (new) | A | Real-data aggregates |
| `backend/routes_ingest.py` | A | |
| `backend/static/` (new) | A | Simplified geojson. Keep it **out of `data/`** (data/ is LFS) |
| `scripts/` (new) | A | |
| `backend/matching/` (store.py, plus new files) | B | `need_counts` signature frozen |
| `backend/routes_match.py` | B | |

### Cross-owner functions (frozen signatures)

| Function | Owner | Caller | Stub returns until done |
|---|---|---|---|
| `geo.community_info(name, event_id) -> Optional[CommunityInfo]` | A | B | `None` |
| `geo.community_tier(a, b, event_id) -> "same"/"near"/"far"` | A | B | same if equal, else far |
| `geo.in_fire_zone(name, event_id) -> Optional[bool]` | A | B | `False` |
| `geo.access_barrier(name, event_id) -> float in [0,1]` | A | B | `0.5` |
| `ingest.feed.next_post(event_id) -> Post` | A | B | one fixed insulin post |
| `ingest.parser.parse(post) -> List[Need or Offer]` | A | B | one fixed Need |
| `matching.store.need_counts(event_id) -> Dict[str, int]` | B | A | `{}` |

Community names everywhere are the `community` column of `data/communities.csv`
(e.g. `"Creighton"`, `"Prince Albert"`).

## 5. Person A: Ingest + Geography

### A1. Geography (`backend/geo.py`). Do this FIRST, B depends on it
- Load `data/communities.csv` (113 rows) and `data/community_fire_distance.csv` (106 rows)
  once at import. Key by `(event_id, community)`.
- `community_info`: merge the two files into a `CommunityInfo`. Unknown → `None`.
  If the community has no distance row, use band `"unknown"`.
- `community_tier`: `same` if names equal, `near` if haversine distance < 100 km between
  the two gazetteer points, else `far`. (100 km is coarse enough to absorb the few-km
  coordinate error.)
- `in_fire_zone`: `True` if band is `inside_or_adjacent`, `False` for other bands,
  `None` if band unknown or event is `bc_2026_summerland`.
- `access_barrier` = `0.5 * exposure + 0.5 * remoteness`, where
  exposure: inside_or_adjacent 1.0, 0-25km 0.75, 25-100km 0.4, 100-200km 0.2, unknown 0.5;
  remoteness: km to the nearest `host` community of the same event, divided by 400,
  capped at 1. Hosts themselves score remoteness 0.
- Verify by hand: Creighton is evacuated in sk_2025_north; Summerland `in_fire_zone` is
  `None`; barrier is in [0,1] for every community; tier(a,b) == tier(b,a); Prince Albert
  (host) has remoteness 0.
- **Push A1 by about 10:30** so B gets real values.

### A2. Synthetic feed (`backend/ingest/feed.py` + a generator module)
- Generate about 80 posts for `sk_2025_north`, seeded (`random.Random(42)`) so the demo
  is repeatable. Mix of channels: reddit, youtube_comment, sms, phone_transcript,
  intake_form, each in its own writing style (typos and slang in sms, third person in
  phone_transcript, structured in intake_form).
- About 55% needs, 45% offers. Needs skew to health: about 30% include a health aid type or
  a `health_flags` entry. Include a few `oxygen`/`dialysis` cases (should escalate), a few
  `submitted_by_proxy` posts ("posting for my grandmother who has no phone"), and some
  families with `household_size` 3–6.
- Offers come mostly from host communities (Prince Albert, Saskatoon, Flin Flon, etc.),
  plus a couple from inside the fire zone (B's hard rule must exclude these).
- Build each post from its structured truth first, then render text from templates.
  Store the truth in `Post.truth` as a list of dicts (the Need/Offer fields).
- `next_post(event_id)` returns posts in order and loops at the end.

### A3. Parser (`backend/ingest/parser.py`)
- **Keyword parser first** (must work offline): keyword lists per aid type (18-value
  vocab), urgency words ("now", "tonight", "asap" → immediate), community name lookup
  against communities.csv (case-insensitive, longest name first, so "Lac La Ronge Indian Band"
  is not read as "La Ronge"), numbers → household_size/capacity, health
  flag words (insulin/meds → medication, wheelchair/walker → mobility, "no car" →
  no_vehicle, oxygen, dialysis, stretcher). Need vs offer from phrases ("need", "looking
  for" vs "can offer", "have a spare room").
- One Need per aid type found. All Needs from one post share `household_id = post.id`.
- `parse_confidence`: start at 1.0, subtract for missing community, no aid type found,
  both need and offer words present. Below 0.6 means B sends it to review.
- **Accuracy script** `scripts/parser_accuracy.py`: run parse on all generated posts,
  compare to `truth`, print % correct for kind (need/offer), aid_type, community,
  urgency, and health-flag recall. This number goes in the pitch.
- Optional after 1:00 PM, only if A2–A5 are done: model-based parser behind a flag, falling
  back to the keyword parser on any error or timeout. Report its accuracy with the same
  script.

### A4. Quiet communities + map
- `scripts/simplify_perimeters.py`: load `data/perimeters_sk_2025_north.geojson`
  (153 MB, 221 polygons), union + `simplify` with shapely until the output is under 2 MB,
  write `backend/static/perimeter_sk_2025_north.min.geojson`. Commit the output.
- `GET /events/{event_id}/map` → `{perimeter: <geojson or null>, communities: [CommunityInfo + quiet: bool]}`.
  Perimeter null for events without a simplified file (say so in a `note` field).
- `GET /events/{event_id}/quiet-communities` → evacuated communities whose band is
  `inside_or_adjacent` or `0-25km` and whose `need_counts` value is 0 or 1. Each item
  has `community`, `distance_band`, `needs_received`, `access_barrier`, and the text
  "No reports, may need checking. Contact a coordinator, do not travel into the fire zone."

### A5. Real-data insights (`backend/insights.py`), aggregates only
- `GET /insights/summary?event_id=` → counts by `direction`, aid type (split `aid_types`
  on `|`), `urgency`, `date_week`. No row-level output.
- `GET /insights/coverage` → per event: rows in the CSV, number of evacuated communities
  (from communities.csv), rows per evacuated community. Checked facts: sk_2025_north has
  11 rows for 15 evacuated communities; ab_2024_jasper has 125 rows for 5. Include the caveat
  string: "Facebook and TikTok are not in the dataset; low counts may reflect where
  people posted, not lower need."

### A6. Routes (`backend/routes_ingest.py`)
- `POST /ingest` body `{text, channel, event_id}` → creates a Post, returns `parse(post)`.
  (B adds it to the store via the tick or their own endpoints; A does not touch the store.)
- `GET /feed/peek` → the next post and its parse, without consuming it (for the UI).
- The map, quiet-communities and insights routes above.

## 6. Person B: Matching + Coordination

### B1. Store (`backend/matching/store.py`)
- In-memory dicts: needs, offers, matches, review items. Functions: `add_need`,
  `add_offer`, `get_*`, `remaining_capacity(offer_id)`, `reset()`, and
  `need_counts(event_id)` (frozen signature, A calls it).
- `seed(event_id, n)`: pulls n posts through `next_post` + `parse` and adds the results.
  Use it for your hand checks and to start the demo with data.

### B2. Routing before matching
- Need with any flag in `ESCALATE_FLAGS` → status `escalated`, a `ReviewItem(reason="clinical_escalation")`,
  **never matched**. Note text: "Route to formal health services."
- `parse_confidence < 0.6` → status `in_review`, `ReviewItem(reason="low_confidence")`.

### B3. Hard rules (a pair is feasible only if all hold)
- `need.aid_type in offer.aid_types`
- remaining capacity ≥ `need.household_size` (households are never split across offers)
- `geo.in_fire_zone(offer.community, event) is not True`
- if `need.needs_accessible` or `"mobility" in need.health_flags` and aid type is
  transportation/accessible_transport → `offer.accessible`
- same `event_id`

### B4. Score (higher is better)
```
urgency_w   = {"immediate": 3, "short_term": 2, "ongoing_recovery": 1}
health_mult = 2.0 if aid_type in HEALTH_AID_TYPES or health_flags else 1.0
barrier     = geo.access_barrier(need.community, event)            # 0..1
need_flags  = 0.2 * ("no_vehicle" in flags) + 0.2 * ("medication" in flags)
priority    = urgency_w * health_mult * (1 + barrier + need_flags)
fit         = {"same": 1.0, "near": 0.7, "far": 0.4}[geo.community_tier(need.community, offer.community, event)]
score       = priority * fit
```
Keep the weights in one dict at the top of the file so they are easy to tune.

### B5. Matching
- **Optimal:** `scipy.optimize.milp`. Binary `x[i,j]` for each feasible pair. Maximise
  `Σ score·x`. Constraints: each need ≤ 1 offer; each offer `Σ household_size·x ≤ remaining capacity`.
  Only open needs and offers. Works because sizes are small (≤ about 200 pairs).
- **Greedy baseline:** needs in arrival order (`created_at`), each takes the
  highest-fit feasible offer with capacity left.
- Both produce `Match` objects with a one-sentence `reason` built from the facts, e.g.
  "Insulin need in Creighton (immediate, no vehicle) matched to a host in Flin Flon (near) with 4 seats."
- After optimal: any open need whose best feasible score is < 25% of the max score, or
  that has no feasible offer → `ReviewItem(reason="weak_fit")`.
- `GET /match/compare` runs both on a copy of the store and returns, for each mode: needs
  served, health needs served, high-barrier (≥ 0.6) needs served, total score. This
  side-by-side is the demo's main result.

### B6. Routes (`backend/routes_match.py`)
- `POST /needs`, `POST /offers` (validate with the models; `submitted_by_proxy` allowed)
- `POST /match/run?mode=optimal|greedy&event_id=` → list of new Matches
- `GET /match/compare?event_id=`
- `GET /queue?event_id=` → coordinator action queue: open + in_review + escalated needs,
  sorted by priority (B4), each with a suggested action ("claim match", "review parse",
  "call formal services")
- `GET /gaps?event_id=` → unmet needs grouped by community × aid type
- `GET /equity?event_id=` → share served by barrier bucket (low < 0.3, mid, high ≥ 0.6)
  and for health vs non-health needs
- `POST /matches/{id}/claim`, `POST /needs/{id}/escalate`
- `POST /tick?event_id=` → `next_post` → `parse` → route (B2) → store → re-run optimal
  matching → return `{post, items, new_matches}`. This is the live "new post arrives" effect.
- `POST /reset?event_id=&seed=` → clear and seed for a clean demo.

### B7. Verify by hand (no test files)
Build these small cases in a scratch script and check the results:
- Escalate flag → never matched.
- Household of 4 never matched to an offer with capacity 3.
- Offer in the fire zone never matched (temporarily replace `geo.in_fire_zone` in the script).
- Optimal serves ≥ as many health needs as greedy on a hand-built case where greedy
  wastes the only accessible vehicle on a non-health need.

Until A1 is merged, B's geo calls use the stubs (every pair is "far", barrier 0.5,
nothing in the fire zone). Replace `geo.*` in your scratch script to check those rules.

## 7. Timeline

| Time | Person A | Person B |
|---|---|---|
| by 10:30 | A1 geo pushed | B1 store, B2 routing, B3 rules |
| 12:00 merge | A2 feed + A3 keyword parser | B4 score, B5 optimal + greedy + reasons |
| 2:00 | A3 accuracy, A4 quiet + map, A5 insights, A6 routes | B5 compare, B6 routes, B7 checks |
| 2:30 merge | optional model parser | tune weights on the demo seed |
| 3:00 | frozen: integration with frontend, bug fixes only | same |

If time runs short, drop in this order: model parser → `/equity` → `/insights/*` →
greedy comparison. Never drop: escalation, quiet communities, the synthetic label.

## 8. Git: branch, then pull request. Agents follow this even if the human forgets

1. Work only on your branch: `backend-a` (Person A) or `backend-b` (Person B). Never
   commit to or push `main`.
2. Commit small and often. One-line Conventional Commit messages, lowercase, imperative:
   `feat(geo): load community bands and fire zone`, `feat(matching): add milp optimal matcher`,
   `fix(parser): match longest community name first`.
3. Before each push: `pytest` passes, `uvicorn backend.app:app` starts, and your hand
   checks for the tasks done so far gave the expected output.
4. Push and open a PR into `main`:
   ```bash
   git push -u origin backend-a
   gh pr create --base main --title "feat(ingest): geo helpers (A1)" --body "What changed, how it was checked"
   ```
   Open a PR when: A1 is done (about 10:30, B needs it), at 12:00, and at 2:30. If a PR from
   your branch is already open, just push; it updates itself.
5. The other person skims the PR and merges it (squash). Right after any merge, both
   update: `git checkout <your-branch> && git pull origin main`.
6. If a merge conflicts in a file you don't own, stop and ask the humans. Don't resolve it
   by editing their file.

## 9. Can A and B work independently?

Yes, from minute one. The stubs make every cross-call return a valid placeholder, so
neither person ever waits. What the stubs hide until the other half is merged:

| B needs from A | Until merged, B sees | Effect |
|---|---|---|
| `geo.*` (A1) | every pair "far", barrier 0.5, nothing in the fire zone | Scores look flat, fire-zone rule never triggers. **Why A1 ships first (10:30).** |
| `next_post` / `parse` (A2–A3) | the same insulin post every tick | `/tick` and `seed` work but are repetitive. Hand-build Needs/Offers meanwhile. |

| A needs from B | Until merged, A sees | Effect |
|---|---|---|
| `need_counts` (B1) | `{}` | Every exposed community shows as quiet. Fine for building the endpoint. |

The real end-to-end demo only works after the 12:00 merge. Check it right after that merge.
