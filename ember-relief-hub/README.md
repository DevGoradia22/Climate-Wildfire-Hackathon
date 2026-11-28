# Ember Relief Hub (dashboard)

The community board for the wildfire relief backend. Posts from social channels are read
into needs and offers, matched automatically, and shown on a map with a ranked queue. Helpers
accept or decline the matches suggested to them; people who asked confirm.

Everything on screen comes from the backend. The posts, needs and offers are synthetic demo
data; the fire perimeter and community locations are real (Northern Saskatchewan, 2025).

## Run it

From the repo root, with the backend's requirements installed (see the main README):

```bash
uvicorn backend.app:app --reload
```

Open **http://127.0.0.1:8000/board/**. The backend serves this folder, so there is nothing to
configure. On an empty board, press **Load 60 demo posts**.

Opening `index.html` some other way (a different port, or straight from disk) also works: the
page then calls the API at `http://127.0.0.1:8000`. To point it elsewhere, add
`?api=http://host:port` to the address.

## What's on the board

| Part | What it shows | Backend |
|---|---|---|
| Header | Health needs waiting, communities that may be cut off, **Simulate new post**, live feed on/off, board status menu (counts, filtered views, reset demo) | `/needs`, `/tick`, `/reset` |
| Map | Fire perimeter, communities, needs (circles, sized by priority), offers (squares; × = inside the fire, never matched), match lines (dashed = suggested, solid = accepted), possibly-offline rings | `/events/{id}/map`, `/needs`, `/offers`, `/matches` |
| Coordinated vs first come | Needs, health needs and remote needs served by our matching compared with first come, first served | `/match/compare` |
| Priority queue | Ranked needs with "why it's ranked here", filters by type of help and distance, follow-the-map, "This is medical", spam reports | `/priority` |
| I can help | Post an offer, then accept or decline each person the matcher suggests | `/offers`, `/suggestions`, `/matches/{id}/accept`, `/decline` |
| I need help | Describe the need in your own words, check what was read, post it, confirm when a helper accepts | `/ingest`, `/needs`, `/needs/{id}`, `/matches/{id}/confirm` |
| Live feed | Posts as they arrive and what was read from each | `/tick` |
| Possibly offline | Evacuated communities near the fire with no requests or only one | `/events/{id}/quiet-communities` |

Your own offers and requests are remembered in the browser (localStorage), so you can come
back to them. The **Demo** boxes in the two personal tabs let you look at the board as any
existing helper or request.

The full API, with example responses, is in [`docs/frontend_api.md`](../docs/frontend_api.md).

## Rules the board follows

- Every screen with posts, needs or offers carries the **Synthetic data** label.
- Locations are community level only. Markers are spread around the community point.
- Medical needs say "Needs medical services, not a volunteer" and never get an accept button.
- Quiet communities say to contact local emergency services, never to travel into the fire.
- Status is never shown by colour alone.

## Files

| File | What it does |
|---|---|
| `index.html` | Layout: header, map, compare panel, five tabs |
| `info.html` | Contacts and resources: emergency numbers, official links, project brief, research findings, limits and privacy |
| `styles.css` | Styling (phone layout included) |
| `app.js` | API calls, map layers, queue, forms, live feed |
| `vendor/` | Leaflet 1.9.4 (BSD-2 licence) |

## 3-minute demo

1. Open the board and press **Load 60 demo posts**, then turn on the **Live feed**. The feed has 80 posts, so 20 more arrive live.
2. **Live feed** tab: posts from SMS, Reddit, phone calls and intake forms are read into needs and offers.
3. **Priority queue**: a dialysis or oxygen need sits on top as "Needs medical services". Open a remote community's card: "Hard to reach +0.77" is part of why it ranks high.
4. **Coordinated vs first come**: the same needs and offers, matched two ways. The gap grows as help gets scarce: on the full 80-post feed, coordinated matching serves 34 of 44 needs and 19 of 24 remote ones, against 31 and 15 for first come, first served. With few posts both serve everyone they can, so let the live feed run before showing this.
5. **I need help**: type "need insulin asap, family of 4, evacuated from Pelican Narrows, no car", press **Fill in from my description**, then post it.
6. **I can help**: offer a medication refill from Prince Albert. The request from step 5 is suggested. Accept it, then confirm it in **I need help**.
7. **Possibly offline**: communities near the fire with no posts. No posts does not mean no need.
