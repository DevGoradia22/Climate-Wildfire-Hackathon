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
configure. The server loads 60 demo posts when it starts, so the board opens ready to use.

Opening `index.html` some other way (a different port, or straight from disk) also works: the
page then calls the API at `http://127.0.0.1:8000`. To point it elsewhere, add
`?api=http://host:port` to the address.

## What's on the board

| Part | What it shows | Backend |
|---|---|---|
| Header | Health needs waiting, communities offline, **Help log**, **Simulate new post**, live feed on/off, **Reset demo** | `/needs`, `/tick`, `/reset` |
| Status row | Waiting for help, people waiting, being helped, sent to medical services, communities offline, residents offline, requests resolved. Click one to filter the queue. | `/needs`, `/events/{id}/outages`, `/log` |
| Map | Burned areas as red circles sized by area, communities, needs (circles, sized by priority), offers (squares; offers inside the fire are left off), offline rings sized by residents | `/events/{id}/map`, `/needs`, `/offers` |
| Requests | Ranked requests with **I'll help**, **Resolved** and **View original post** on each card; "why it's ranked here", filters by type of help and distance, your name for the help log, follow-the-map, "This is medical", spam reports | `/priority`, `/needs/{id}/help`, `/needs/{id}/resolve`, `/posts/{id}` |
| Medical | Requests that need health services (oxygen, dialysis, stretcher transport), kept apart from what volunteers can do. They stay on the map with a ✚ marker. | `/priority` (status `escalated`) |
| Help log | A drawer (from the header or the status row) listing resolved requests: what, where, who helped, how, when | `/log` |
| I can help | Post an offer, then accept or decline each person the matcher suggests | `/offers`, `/suggestions`, `/matches/{id}/accept`, `/decline` |
| I need help | Describe the need in your own words, check what was read, post it, confirm when a helper accepts | `/ingest`, `/needs`, `/needs/{id}`, `/matches/{id}/confirm` |
| Live feed | Posts as they arrive and what was read from each | `/tick` |
| Offline | Communities with no phone or internet service from the telecom outage report, with rough residents from earlier counts, ordered by people at stake. Outages and population are sample data. | `/events/{id}/outages`, `/events/{id}/population` |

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

1. Open the board (60 demo posts are already loaded) and turn on the **Live feed**. The feed has 80 posts, so 20 more arrive live.
2. **Live feed** tab: posts from SMS, Reddit, phone calls and intake forms are read into needs and offers.
3. **Priority queue**: a dialysis or oxygen need sits on top as "Needs medical services". Open a remote community's card: "Hard to reach +0.77" is part of why it ranks high.
4. **I'll help / Resolved**: type your name, press **I'll help** on a request, then **Resolved**. Open the **Help log** from the header to see it recorded.
5. **I need help**: type "need insulin asap, family of 4, evacuated from Pelican Narrows, no car", press **Fill in from my description**, then post it.
6. **I can help**: offer a medication refill from Prince Albert. The request from step 5 is suggested. Accept it, then confirm it in **I need help**.
7. **Offline**: communities the telecom outage report lists as having no phone or internet, biggest first. "Stanley Mission: ~1,650 residents, offline since Jun 1" is where responders would go first. Outages and population numbers are sample data.
