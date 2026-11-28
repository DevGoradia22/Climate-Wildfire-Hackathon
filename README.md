# Wildfire Evacuation Relief Board

Built at the Climate + Health Hackathon (University of Alberta, November 28, 2026).

In the first 24 to 72 hours of a wildfire evacuation, people post what they need and what they
can offer across dozens of social feeds. Requests for insulin, a wheelchair-accessible ride or
a room for a family of five get buried, offers are missed, and help goes to whoever posted
first rather than whoever needs it most.

This project collects those posts in one place, turns each one into a structured need or
offer, and matches them automatically, with health needs and remote communities first. There
is no coordinator in the middle: helpers accept or decline the matches suggested to them, and
the people who asked confirm.

## How it works

1. **Collect.** Posts arrive from social channels. For the demo these are synthetic posts in
   the style of Reddit, YouTube comments, SMS, phone notes and intake forms.
2. **Parse.** Each post becomes one or more needs or offers: aid type, urgency, community,
   household size and health flags, with a confidence score. Posts that are hard to read are
   still matched, but tagged "Unverified" with the original text shown.
3. **Route.** Clinical needs such as oxygen or dialysis go straight to formal health services
   and are never matched to a volunteer.
4. **Match.** Needs and offers are paired for the best result across everyone, not first come,
   first served. Health needs, urgency and how remote a community is all raise priority.
   Households are never split, and offers inside the fire zone are excluded.
5. **Act.** Helpers see the needs suggested to them and accept or decline. The person who
   asked confirms, which also stops spam. A public board shows the ranked needs, what help is
   missing, quiet communities (places near the fire with no posts) and how many more people
   coordinated matching serves compared with first come, first served.

The full flow, with diagrams and the scoring explained: [docs/backend_flow.md](docs/backend_flow.md).

## Repository

| Path | What it is |
|---|---|
| `backend/models.py` | Shared data types (Need, Offer, Match, Post) |
| `backend/ingest/`, `backend/geo.py` | Synthetic feed, parser, community and fire geography |
| `backend/matching/` | Store, routing, hard rules, scoring, matcher |
| `backend/routes_*.py` | HTTP endpoints |
| `ember-relief-hub/` | The dashboard (map, priority queue, I can help, I need help, live feed) |
| `data/` | Hackathon dataset, context files and their documentation (Git LFS) |
| `docs/` | Flowcharts and the frontend API guide |

## Run it

Tested on Python 3.9. Requires [Git LFS](https://git-lfs.com).

```bash
git lfs install
git lfs pull --include="data/*.csv,data/*.json"
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.app:app --reload
```

Then open:
- **http://127.0.0.1:8000/board/**: the dashboard. It opens with 60 demo posts already loaded;
  turn on the live feed to see more arrive. More in [ember-relief-hub/README.md](ember-relief-hub/README.md).
- http://127.0.0.1:8000/docs: every API endpoint.

## Documentation

| Document | For |
|---|---|
| [docs/backend_flow.md](docs/backend_flow.md) | How a post becomes a match, with diagrams |
| [docs/frontend_api.md](docs/frontend_api.md) | Endpoints, example responses and screen layouts |
| [ember-relief-hub/README.md](ember-relief-hub/README.md) | The dashboard: what's on it and a demo script |
| [plan_backend.md](plan_backend.md) | Build plan and how the backend work was split |
| [Data dictionary](data/Wildfire%20Mutual%20Aid%20Dataset%20%E2%80%94%20Data%20Dictionary.pdf), [Data sources](data/Wildfire%20Mutual%20Aid%20Dataset%20%E2%80%94%20Data%20Sources.pdf) | The dataset's columns, sources and terms |

## Data and privacy

The hackathon dataset holds 208 de-identified public posts, comments, videos and articles about
mutual aid across eight wildfire events in Alberta, British Columbia and Saskatchewan
(2021–2026). It came from public posts by people who did not consent to research use, so:

- Matching runs only on synthetic posts. Real rows are used only as aggregate context, never
  scored or matched as individuals.
- Locations are kept at community level. No names, addresses or contact details.
- The dataset's `paraphrase` column is model-written and is never presented as anyone's words.

## Limitations

- Facebook and TikTok are not in the dataset, so it understates real activity.
- Health and accessibility posts are rare in the real data (5 rows with medication refills as
  the main aid type, 1 mentioning accessible transport), which is part of why the demo uses
  synthetic posts.
- Community coordinates are approximate; distances are used only as coarse bands.
- The 2026 Summerland fire has no burned-area perimeter yet.
- The demo keeps data in memory and resets when the server restarts.

## Citation

Wildfire Collective Hackathon mutual-aid dataset, release dated November 24, 2026. Demo event:
`sk_2025_north`.
