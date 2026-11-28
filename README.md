# Wildfire Evacuation Relief Board (`ember-relief-hub`)

Built at the **Climate + Health Hackathon** (University of Alberta, November 28, 2026).

In the first 24 to 72 hours of a wildfire evacuation, people post what they need and what they can offer across dozens of social feeds. Requests for insulin, a wheelchair-accessible ride, or a room for a family of five get buried, offers are missed, and help goes to whoever posted first rather than whoever needs it most. Furthermore, in remote and northern wildfire zones, power and cellular blackouts cut residents off from social media and internet entirely.

This project collects requests and offers in one place—from both online social feeds and an **off-grid BLE/LoRa blackout relay network**—turns each into a structured `Need` or `Offer`, and matches them automatically, with health needs and remote communities prioritized first. There is no coordinator in the middle: helpers accept or decline the matches suggested to them, and the people who asked confirm.

---

## How It Works

1. **Collect.** Posts arrive from social channels (synthetic posts in the style of Reddit, YouTube comments, SMS, phone notes, and intake forms for the demo) as well as **off-grid blackout channels** (BLE Store-Forward, Neighborhood Solar Drop-Boxes, and Firefighter ESP32 Wearables relayed via Helicopter/LoRa to Command Gateways).
2. **Parse.** Each post or compact off-grid packet becomes one or more needs or offers: aid type, urgency, community, household size, and health flags, with a confidence score. Posts that are hard to read are still matched, but tagged `"Unverified"` with the original text shown.
3. **Route.** Clinical needs such as oxygen or dialysis go straight to formal health services and are never matched to a volunteer.
4. **Match.** Needs and offers are paired for the best result across everyone, not first come, first served. Health needs, urgency, and how remote a community is all raise priority. Households are never split, and offers inside the fire zone are excluded.
5. **Act.** Helpers see the needs suggested to them and accept or decline. The person who asked confirms, which also stops spam. A public board shows the ranked needs, what help is missing, quiet communities (places near the fire with no posts), passive FD presence estimates, and how many more people coordinated matching serves compared with first come, first served.

The full flow, with diagrams and the scoring explained: `docs/backend_flow.md`.

---

## Off-Grid Blackout Extension Architecture (Zero-Cell / Zero-Internet)

To serve evacuees in blackout zones where cellular towers and fiber lines are down, the platform extends `backend/ingest/` with a three-layer off-grid relay pipeline:

### 1. Dead Zone Collection (Local Layer)
* **Smartphone BLE Store-Forward (No Cell/Internet):** Uses epidemic store-and-forward over standard BLE + GATT (not Bluetooth SIG Mesh). Phones advertise a 128-bit Service UUID + 2–4 byte queue hash, perform a quick Packet ID / Bloom-filter handshake, and burst-transfer compact `<250-byte` CBOR/binary packets over negotiated 247–512 byte MTUs. Duty-cycled scanning (`SCAN_MODE_LOW_POWER`) and encrypted local SQLite storage allow 48-hour packet retention without draining phone batteries.
* **Neighborhood Solar Drop-Boxes (Zero-Install Access):** Weatherproof ESP32 + SX1262 LoRa nodes powered by a 6W solar panel and 10,000 mAh battery (~$80–$120 USD/unit). Placed at community hubs (mailboxes, trailheads, lobbies), they broadcast a Wi-Fi captive portal (activated via duty cycle or a physical "Check-In" wake button) so residents without the app can submit needs, headcount, and location. They also advertise a BLE `UPLINK` flag to drain nearby phones' BLE queues and deduplicate `Packet_ID`s before LoRa TX.
* **Firefighter ESP32 Wearables (Active + Passive Sweep):** Shoulder-mounted ESP32 + SX1262 LoRa + GPS units (~$25–$60 USD/unit) worn by responders. They collect queued BLE packets and passively scan BLE/Wi-Fi probe requests within a **10–200 m** bubble in short 30–60 s deduplication windows, attaching GPS + RSSI to generate **approximate headcount and presence heatmaps** for the Fire Department (FD) in remote areas.

### 2. Aerial Long-Range Bridge (`LoRa 1–15 km`)
* **Helicopter Relay:** A portable, battery-powered LoRa + BLE node carried inside rescue/firefighting helicopters. Because LoRa reaches **1–15 km horizontally** with line-of-sight, helicopters flying safe perimeter orbits at ~150 m–1 km (500–3,000 ft) altitude—clear of thick smoke plumes and active flames—can sweep up packets from ground Drop-Boxes and Wearables and relay them to the Command Gateway.

### 3. Fire-Hardened Command Gateways & Cloud Sync
* **Physical & Cyber Protection:** Placed at the town's edge on a cleared, non-combustible **Fire-Hardened Pad** (gravel airport apron, paved fire-hall roof, or lakeshore clearing with 10–30 m defensible space), housed in a steel NEMA 4X enclosure on a steel mast with metal conduit and shaded/buried battery storage. All LoRa packets are **AES-256 encrypted and HMAC-signed**; if the uplink drops, the gateway caches packets locally on encrypted disk until connectivity returns.
* **Cloud Data Center Sync:** Command Gateways bridge LoRa traffic over **Starlink** (Standard/Roam ~CA$600 hardware, CA$75–$110/mo), surviving fiber, or outside cellular via TLS/HTTPS directly into `backend/routes_*.py` for automated matching and FD triage dashboards.

---

## Northern Saskatchewan (`sk_2025_north`) Gateway Placement & Cost Reference

Because high-risk northern communities sit **82–344 km** from southern hubs (Prince Albert, Nipawin, Flin Flon), single-hop 15 km LoRa cannot reach those hubs directly. Grouping the 15 target communities within ~15 km clusters yields **9 Starlink-backed Command Gateways**:

| Gateway # | Gateway Location | Communities Covered (~15 km LoRa) | Risk Tier | Deployment Type |
| :--- | :--- | :--- | :--- | :--- |
| **1** | Buffalo Narrows | Buffalo Narrows | High (0.81) | Standalone hub (344.3 km from Prince Albert) |
| **2** | La Ronge | La Ronge, Air Ronge, Lac La Ronge Indian Band, Sucker River | High (0.76–0.77) | Multi-community cluster (Hwy 102) |
| **3** | Flin Flon / Creighton | Creighton, Denare Beach | Mid (0.52) | Multi-community border cluster (~18 km) |
| **4** | Stanley Mission | Stanley Mission | High (0.61) | Standalone river/road hub |
| **5** | Brabant Lake | Brabant Lake | High (0.73) | Standalone Hwy 102 north hub |
| **6** | Weyakwin / Timber Bay | Weyakwin, Timber Bay, Whelan Bay | High / Mid | Hwy 2 / Montreal Lake corridor cluster |
| **7** | East Trout Lake | East Trout Lake | High (0.67) | Standalone Narrow Hills hub |
| **8** | Pelican Narrows | Pelican Narrows | Mid (0.48) | Standalone Hwy 135 hub |
| **9** | Cumberland House | Cumberland House | High (0.62) | Standalone river delta hub |

* **Estimated Hardware & Uplink Costs:**
  * **Per-town local LoRa kit** (e.g., 10 Wearables + 5 Solar Drop-Boxes): **~$650–$1,200 USD**, $0 monthly fees.
  * **9 Starlink Command Gateways:** **~CA$5,400** one-time hardware + **~CA$675–$990/month** active during fire season (no Priority TB data blocks needed for `<250-byte` packets).

---

## Agent Implementation Notes (Extending the Backend)

When extending this codebase for the off-grid blackout pipeline:
* **`backend/models.py`**: Add an optional `source_channel` (`ble_mesh`, `solar_dropbox`, `wearable_sweep`, `helicopter_relay`) and `packet_id` (for idempotent deduplication) to `Post` / `Need` / `Offer`, plus a lightweight `PresencePing` model (`grid_cell`, `estimated_devices`, `rssi_avg`, `timestamp`, `gateway_id`) for FD heatmaps.
* **`backend/ingest/`**: Add a compact CBOR/binary decoder endpoint that validates HMAC signatures, deduplicates by `packet_id`, and converts incoming `<250-byte` LoRa payloads into `Need` / `Offer` objects.
* **`ember-relief-hub/`**: Surface passive `PresencePing` clusters on the dashboard map alongside ranked needs and "quiet communities" to give FD dispatchers unified triage visibility.

---

## Repository

| Path | What It Is |
| :--- | :--- |
| `backend/models.py` | Shared data types (`Need`, `Offer`, `Match`, `Post`) |
| `backend/ingest/`, `backend/geo.py` | Synthetic feed, parser, community and fire geography |
| `backend/matching/` | Store, routing, hard rules, scoring, matcher |
| `backend/routes_*.py` | HTTP endpoints |
| `ember-relief-hub/` | The dashboard (map, priority queue, I can help, I need help, live feed) |
| `data/` | Hackathon dataset, context files and their documentation (Git LFS) |
| `docs/` | Flowcharts and the frontend API guide |

---

## Run It

Tested on Python 3.9. Requires Git LFS.

```bash
git lfs install
git lfs pull --include="data/*.csv,data/*.json"
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.app:app --reload
```

Then open:
* **`http://127.0.0.1:8000/board/`**: the dashboard. It opens with 60 demo posts already loaded; turn on the live feed to see more arrive. More in `ember-relief-hub/README.md`.
* **`http://127.0.0.1:8000/docs`**: every API endpoint.

---

## Documentation

| Document | Purpose |
| :--- | :--- |
| `docs/backend_flow.md` | How a post becomes a match, with diagrams |
| `docs/frontend_api.md` | Endpoints, example responses and screen layouts |
| `ember-relief-hub/README.md` | The dashboard: what's on it and a demo script |
| `plan_backend.md` | Build plan and how the backend work was split |
| Data dictionary, Data sources | The dataset's columns, sources and terms |

---

## Data and Privacy

The hackathon dataset holds 208 de-identified public posts, comments, videos, and articles about mutual aid across eight wildfire events in Alberta, British Columbia, and Saskatchewan (2021–2026). It came from public posts by people who did not consent to research use, so:
* **Matching runs only on synthetic posts.** Real rows are used only as aggregate context, never scored or matched as individuals.
* **Locations are kept at community level.** No names, addresses, or contact details.
* **The dataset's paraphrase column** is model-written and is never presented as anyone's words.

---

## Limitations

* Facebook and TikTok are not in the dataset, so it understates real activity.
* Health and accessibility posts are rare in the real data (5 rows with medication refills as the main aid type, 1 mentioning accessible transport), which is part of why the demo uses synthetic posts.
* Community coordinates are approximate; distances are used only as coarse bands.
* The 2026 Summerland fire has no burned-area perimeter yet.
* The demo keeps data in memory and resets when the server restarts.

---

## Citation

Wildfire Collective Hackathon mutual-aid dataset, release dated November 24, 2026. Demo event: `sk_2025_north`.
