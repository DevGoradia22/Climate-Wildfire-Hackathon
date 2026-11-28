# Backend flow

How a post becomes a match, who builds which part, and what the numbers mean.
Person A = ingest + geography, Person B = matching + community actions (see `plan_backend.md`).
There is no coordinator: the system matches automatically and people accept, decline or confirm.

## 1. The whole backend

```mermaid
flowchart TD
    subgraph SRC["Inputs"]
        FEEDSRC["Synthetic posts<br/>Reddit, YouTube, SMS,<br/>phone notes, intake forms"]
        FORMS["Web forms<br/>POST /needs, POST /offers"]
        DATA[("data/<br/>communities, distances,<br/>fire perimeters, real CSV")]
    end

    subgraph A["Person A: ingest + geography"]
        PARSE["parse(post)<br/>text to Needs / Offers<br/>+ parse_confidence"]
        GEO["geo.py<br/>community_info, community_tier,<br/>in_fire_zone, access_barrier"]
        QUIET["Quiet communities<br/>near the fire, few or no needs"]
        MAP["Map data<br/>simplified perimeter + communities"]
        INS["Real-data insights<br/>aggregates only"]
    end

    subgraph B["Person B: matching + community actions"]
        STORE[("In-memory store<br/>needs, offers, matches, notes, posts")]
        ROUTE{"route(item)"}
        ESC["Escalated<br/>to formal health services"]
        UNV["Unverified tag<br/>still matched; confirmed later"]
        RULES["Hard rules<br/>which pairs are allowed"]
        SCORE["Score each allowed pair<br/>priority x fit"]
        MATCHER{"Matcher"}
        OPT["Optimal<br/>best total for everyone"]
        GREEDY["Greedy<br/>first come, first served"]
        MATCHES["Suggested matches<br/>+ one-sentence reason"]
        HELPER{"Helper"}
        ASKER["Person who asked<br/>confirms"]
        WEAK["Weak-fit note<br/>no offer, or only poor ones"]
        VIEWS["Public overview<br/>/priority, /gaps, /equity, /match/compare"]
    end

    FEEDSRC --> PARSE
    PARSE --> ROUTE
    FORMS --> ROUTE
    DATA --> GEO
    DATA --> MAP
    DATA --> INS

    ROUTE -- "oxygen, dialysis,<br/>stretcher, other clinical" --> ESC
    ROUTE -- "confidence below 0.6" --> UNV
    ROUTE -- "otherwise: open" --> STORE
    UNV --> STORE
    ESC --> STORE

    STORE --> RULES
    GEO -. "fire zone" .-> RULES
    RULES --> SCORE
    GEO -. "tier, barrier" .-> SCORE
    SCORE --> MATCHER
    MATCHER --> OPT
    MATCHER -. "baseline for comparison" .-> GREEDY
    OPT --> MATCHES
    OPT --> WEAK
    MATCHES -- "GET /suggestions" --> HELPER
    HELPER -- "accept" --> ASKER
    HELPER -. "decline: re-match" .-> MATCHER
    ASKER -- "confirm" --> STORE
    MATCHES --> VIEWS
    WEAK --> VIEWS
    ESC --> VIEWS

    STORE -. "need_counts" .-> QUIET
    GEO --> QUIET
    QUIET --> MAP
```

Solid arrows are the main flow. Dotted arrows are calls across the A/B boundary (the frozen
functions in `plan_backend.md` section 4).

## 2. Life of one need

```mermaid
stateDiagram-v2
    [*] --> escalated: clinical flag (oxygen, dialysis, stretcher)
    [*] --> open: everything else (unclear posts too, tagged unverified)
    open --> matched: matcher suggests a helper
    matched --> open: re-plan gives the offer to a more urgent need
    matched --> open: helper declines
    matched --> claimed: helper accepts
    claimed --> claimed: person who asked confirms
    open --> escalated: anyone flags it as medical
    matched --> escalated: flagged as medical, offer is freed
    claimed --> escalated: flagged as medical, offer is freed
    open --> hidden: 3 spam reports
    matched --> hidden: 3 spam reports, offer is freed
    escalated --> [*]: handled by formal services
    claimed --> [*]
```

An offer is simpler: `open` until its capacity is used up (`exhausted`). It goes back to
`open` when capacity is freed (decline, escalation, spam removal). Three spam reports make it
`withdrawn`. A low-confidence offer is matched like any other, tagged unverified.

## 3. What happens on one live tick (`POST /tick`)

```mermaid
sequenceDiagram
    participant UI as Frontend
    participant B as routes_match (B)
    participant A as feed + parser (A)
    participant S as store (B)
    participant M as matcher (B)
    UI->>B: POST /tick
    B->>A: next_post()
    A-->>B: Post (raw text)
    B->>A: parse(post)
    A-->>B: Needs / Offers with confidence
    B->>S: ingest each item (route, then store)
    B->>M: run optimal matching
    M->>S: save matches, update statuses, refresh weak-fit notes
    B-->>UI: post text, parsed items, notes, new matches
```

## 4. The parts a chart can't show

### Parse confidence
- The parser (Person A) gives every Need/Offer a `parse_confidence` from 0 to 1: how sure
  it is that it read the post correctly. It starts at 1.0 and loses points when something is
  missing or contradictory: no community found, no aid type found, both "need" and "can
  offer" words in one post.
- **Below 0.6** the item is still matched (there is no coordinator to hold it for), but it
  gets an **Unverified** tag and the original post text is shown, so the helper can check.
- When the person who asked confirms the match (`POST /matches/{id}/confirm`), the need is
  treated as verified: confidence becomes 1.0 and the tag goes away.
- An LLM second pass on unclear posts is optional, if Person A builds it.
- Clinical needs are escalated **before** confidence is looked at, so a badly parsed oxygen
  request still goes to formal services.
- Forms typed by a person get confidence 1.0 (nothing to guess).
- This is not the `confidence` column in the real dataset. That column is the research
  model's self-rating and is never used for matching.

### Hard rules (yes/no, before any scoring)
A need and an offer can only be paired if all of these hold:
same event, need is not clinical, both are open, offer confidence ≥ 0.6, the offer covers
the need's aid type, enough capacity left for the **whole household** (families are never
split across offers), offer is not inside the fire zone, and an accessible vehicle when the
need requires one. `rules.violation()` returns the first rule a pair breaks, which is also
the text you see in "No feasible offer yet: …".

### Priority and score
```
priority = urgency x health x (1 + access_barrier + no_vehicle bonus + medication bonus)
score    = priority x fit
```
| Part | Values |
|---|---|
| urgency | immediate 3, short_term 2, ongoing_recovery 1 |
| health | x2 if the aid type is medical, medication, accessible transport or mobility, or the need has a health flag ("no vehicle" alone doesn't count) |
| access_barrier | 0 to 1 per community, from Person A (below) |
| bonuses | +0.2 for no vehicle, +0.2 for medication |
| fit | same community 1.0, near (under 100 km) 0.7, far 0.4 |

Worked example: insulin refill in Creighton, immediate, family of 3, no car, barrier 0.5:
`3 x 2 x (1 + 0.5 + 0.2 + 0.2) = 11.4`. Matched to an offer in Creighton the score is
11.4; to a far-away offer it is 4.56. All weights are in `WEIGHTS` in
`backend/matching/scoring.py`.

### Access barrier (Person A)
How hard it is for people in a community to reach help, 0 to 1:
`0.5 x exposure + 0.5 x remoteness`. Exposure comes from the distance band to the fire
(inside 1.0 … 100–200 km 0.2). Remoteness is the distance to the nearest host community,
capped at 400 km. Host communities score 0 remoteness. "Single road out" and
"connectivity" are not in the data, so they're not in the score.

### Optimal vs greedy
- **Greedy** is how uncoordinated feeds work today: whoever posts first takes the nearest
  offer.
- **Optimal** picks all pairs at once to get the highest total score, solved as a small
  integer program (`scipy.optimize.milp`). It will hold a wheelchair-accessible van for the
  wheelchair user who posted second.
- Every new post re-plans all **suggested** matches (helper hasn't accepted yet), not just
  the new one, so a suggestion can still move to a more urgent need. Once a helper
  **accepts**, the match never moves. A pair that survives a re-plan keeps its match id.
- A helper who **declines** is never suggested that need again; the need is re-matched.
- `/match/compare` replays both from the same starting point (unaccepted matches set aside,
  then restored) and reports needs served, health needs served and high-barrier needs
  served. This side-by-side is the main demo result.

### Weak fit
After each optimal run, every still-open need is checked. If no offer is allowed it gets
"No feasible offer yet: <reason>". If its best possible offer scores under 25% of the best
pair in the system, it gets "Only distant or weak offers so far". Both show on the need's
card, so the community can see what help is missing.

### Quiet communities (Person A)
Evacuated communities inside or within 25 km of the fire that have 0 or 1 needs. No posts
doesn't mean no need; often it means no connectivity. The suggested action is to contact
local emergency services, never to travel into the fire zone.

Each quiet community also gets a rough resident count (`backend/population.py`): earlier
counts with their trend carried forward to the fire year, ±15%. The counts are **sample data, not
real census figures**, until real 2011/2016/2021 census numbers are dropped into
`backend/population_sample.json`. The board uses them to order quiet communities by people at stake.

### Remote areas
Remoteness is one of our two differentiators. It enters matching through `hard_to_reach`
(Person A's access barrier: distance to the nearest host town plus closeness to the fire),
which raises a need's priority by up to +1 inside the formula. Every need card shows it,
`/equity` reports how many remote needs are served, and quiet communities flag remote places
that aren't posting at all.

### Spam
Matches only count once the helper accepts **and** the person who asked confirms. Anyone can
report a post; after 3 reports a need is hidden (an offer is withdrawn) and whatever it held
is re-matched. Hidden needs don't count toward quiet communities.

### Other things to know
- **Synthetic only.** Every Post/Need/Offer/Match has `synthetic: true`, and the model
  refuses anything else. Real dataset rows are used only for aggregate counts.
- **In memory.** The store lives in the server process. A restart (including `--reload`
  after a code change) wipes it. Use `POST /reset?seed=N` before a demo.
- **One lock.** FastAPI handles requests in parallel threads. Every B endpoint holds
  `store.lock` so two requests can't hand out the same capacity.
- **Stubs until merged.** Until A's code is merged, geo returns placeholders: every pair
  "far", barrier 0.5, nothing in the fire zone, the same insulin post on every tick.
