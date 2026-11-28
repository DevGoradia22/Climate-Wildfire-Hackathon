# Ember Relief Hub (front end)

One dashboard for wildfire evacuation help requests. Posts from X, Facebook, Reddit, Instagram and an SMS text line are parsed into **requests** and **offers**. They appear on a zoomable map and in an **action queue**, ranked by health priority and by how much attention each request has already had from helpers.

Built for the climate-health hackathon · Enterprise Square, Edmonton · 28 Nov 2026.

## Run it

There is no build step. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

Leaflet is bundled in `vendor/`, so the app works with no internet. The street map uses Esri basemap tiles (no API key needed), which load even when you double-click `index.html`. A *Terrain* option is in the layer menu too. If the tiles can't load at all, the map switches to a built-in offline basemap.

> **Why not OpenStreetMap's own tiles by default?** OSM's free tile servers block pages with no web address. Opening the file straight from disk (`file://`) shows "Access blocked" tiles. If you want the OSM layer, run a local server as shown above, or deploy the site (e.g. GitHub Pages), and pick *OpenStreetMap* in the layer menu.

## What's on the board

| Feature | Where | How it works |
|---|---|---|
| Zoomable map | Left | Leaflet. Layers (toggle top-right): population density, wildfires and hotspots, help requests, offers, possibly-offline areas, cell coverage, situation updates, your help radius |
| Action queue | Right, first tab | Each card shows only priority, title, location and tags. **Details** opens the post, why it's ranked there, and the **Open post ↗**, **I'll help** and **Resolved** buttons |
| Attention ranking | Queue order | Every click on *Open post* is counted. A request opened by many helpers moves down; one nobody has opened moves up |
| Follow the map | Above the queue | On by default. Requests (or offers) inside the current map view go to the top; the rest drop below an "Outside the map view" divider. Updates on every pan or zoom |
| Helper filters | Top right | Pick the help you can give (chips) and a location (town, GPS, or click on the map) plus a distance slider. The queue and the map both follow the filters |
| Possibly offline areas | Top of the queue + violet circles on map | Flags places where people live, signal is weak or down, fire is near, and **no requests have come in**. Own tab. Safe actions only: check in remotely (call / SMS), flag to coordinator, mark reached. No reports does not mean no need |
| Live updates | Right, second tab | Anyone posts what they see near them (road, smoke, fire, no signal, shelter, power). Pick the spot on the map. Others mark it *Still true* or *No longer true* |

## The scoring, in plain words

**Priority (0–99)**: critical urgency +50 (high +30, normal +10). Prescription/medical need +15. Child, senior, chronic condition or mobility needs +6 each. French speaker +4. Time waiting adds up to +15.

**Queue rank** (default "Smart rank" sort):

```
expected = max(5, priority / 3)          // high-priority posts are expected to get more clicks
rank     = priority / (1 + opens / expected) + (opens == 0 ? 10 : 0)
```

So a priority-90 request opened 40 times ranks below a priority-50 request nobody has opened. Cards say why: "Moved up: no helper has opened this yet" or "Moved down: 41 helpers already opened it".

**Possibly offline score** (computed for each community, only when it has 0 requests in the last 6 h):

```
+2  no working cell tower covers it
+1  a tower is down, or someone posted a "No signal" update nearby
+4 × fire exposure   (1 at the fire edge → 0 at 40 km away)
flag if score ≥ 2 · high ≥ 4 · medium ≥ 2.5
```

A "No signal" update from the Live updates tab marks nearby towers as down, so the flags update straight away. For example, post one near Robb and Robb goes from low to medium risk.

## Files

| File | What it does |
|---|---|
| `index.html` | Layout: header, map, helper filters, queue / updates / offline tabs |
| `info.html` | Contacts & resources page: emergency numbers (checked 28 Nov 2026), official links, project brief, research findings, limitations and privacy |
| `styles.css` | Styling (light + dark mode, phone layout) |
| `app.js` | Map layers, ranking, filters, offline detection, updates, live stream |
| `parser.js` | Keyword parser standing in for the backend NLP/LLM |
| `data/mock-feed.js` | Sample social posts (made up) |
| `data/map-layers.js` | Sample population, fires, hotspots, cell towers, click counts, updates |
| `vendor/` | Leaflet 1.9.4 (BSD-2 licence) |

## Data contract (for the backend team)

**Posts** `GET /api/posts`
```json
{ "id": "p1", "source": "X", "handle": "@someone", "url": "https://x.com/…/status/…",
  "text": "Need an insulin refill today", "town": "Hinton", "lat": 53.40, "lng": -117.58, "minutesAgo": 12 }
```
If the backend also returns `kind`, `category`, `urgency`, `flags`, `lang` and `capacity`, those override `parser.js`.

**Click counts** need to be shared so every helper sees the same ranking:
- `POST /api/requests/:id/open` when a helper clicks *Open post* (front end: the `a[data-open]` click handler in `app.js`)
- `GET /api/views` → `{ "p1": 41, "p14": 30 }` (replaces `MOCK.views`)

**Updates** `GET/POST /api/updates` → `{ id, type, lat, lng, text, by, minutesAgo, confirms }`

**Map layers**: swap `data/map-layers.js` for real sources:
- Population: Statistics Canada census dissemination areas
- Fires: CWFIS / Alberta Wildfire perimeters and hotspots (GeoJSON)
- Cell coverage: ISED / CRTC mobile coverage data

For live data, replace the `setInterval` at the bottom of `app.js` with polling or a WebSocket that calls `ingest(post)` / `addUpdate(u)` and then `renderAll()`.

## 3-minute demo script

1. **Headline:** "4 critical health requests waiting · 4 areas may be cut off."
2. **Map:** zoom in on Hinton. Population shading, the fire near Jasper, request pins sized by priority. Turn on *Cell coverage* in the layer menu.
3. **Possibly offline:** Cadomin is high risk: ~60 people, no coverage, fire 5 km away, zero requests. *"The quietest places can be the most at risk."* Press **Flag to coordinator** (we never send untrained volunteers into fire areas).
4. **Attention ranking:** the viral insulin post (41 opens) sits below a grandfather's blood-pressure refill nobody has opened. Click *Open post* on the top card a few times and watch it move down.
5. **Helper view:** set *Near: Edson, 40 km* and select only *Prescription refill*. The queue and map narrow to what this helper can actually do.
6. **Live update:** in *Live updates*, post "No signal" and click near Robb. Robb's risk rises. *Ground reports feed the dead-zone model.*

## Next ideas

- Offline-first PWA + SMS gateway so evacuees in weak-signal areas can still send requests
- Real fire perimeters and coverage data layers
- Reply to the original post or SMS when a helper claims a request
- More languages (Cree, Dene, Tagalog, Punjabi) in parsing and in the interface
