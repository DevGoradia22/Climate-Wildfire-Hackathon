# Climate-Wildfire-Hackathon## Project Summary: Wildfire Evacuation Mutual Aid Dashboard

**Event:** Climate + Health Hackathon: Mutual Aid for Wildfire Evacuation (Nov 28, 2026, Enterprise Square)

### Problem
During sudden wildfire evacuations, the first 24-72 hours are critical and formal services take time to mobilise. Evacuees, tourists and responders post urgent needs (shelter, chronic-care refills, medical aid, accessible transport) across many uncoordinated feeds. Offers are missed, resources are duplicated and relief is delayed.

### Key insight
Evacuees don't lack help, they lack a way to find it. Evacuation is "a human-support challenge under extreme time pressure," not just a logistics problem. Our tool is a **coordination layer**: it matches needs to nearby offers, puts the most vulnerable first, shows trustworthy information, and reaches people who are not online.

Insights from the Climate Change + Health Action Talk (Nov 27, 2026):
- The most urgent needs are simple: water, food, bathrooms, Wi-Fi and charging, a safe place to gather, reliable information.
- Equity matters: people without vehicles, seniors, people with disabilities or health needs, and Indigenous and remote communities are most affected.
- Mutual aid complements formal emergency services; it does not replace them.
- Support must continue after public attention fades (longer-term trauma and recovery).
- Technology can help and exclude, so non-digital pathways are needed.

### Dataset
Wildfire Collective Hackathon mutual-aid dataset (release dated Nov 24, 2026): 208 rows, 29 columns, one row per public Reddit post/comment, YouTube video, news article or web page across 8 wildfire events (2021-2026). It is de-identified and contains no source text or links. Each row is classified by a model (direction, aid type, urgency, actor, beneficiary, etc.).

Observations from the CSV (the data dictionary PDF's counts appear out of date, so use the CSV):
- Jasper 2024 dominates (125 of 208 rows). Platforms: Reddit 147, YouTube 30, news 26, web 5.
- Direction: reports_on_aid 89, request 43, offer 39, coordination 32, both 5.
- Urgency: short_term 94, immediate 68, ongoing_recovery 38 (36 of those are Jasper), not_applicable 8.
- `information_navigation` is the most common aid type (86 rows).
- Health and accessibility content is very thin (chronic_care_medication 5 primary, medical_health 3, accessible_transport 1, mobility_disability_support 0), which is itself a finding: these needs are buried or invisible on social media.
- `destination_region` is unspecified on 137 rows and `origin_region` on 82, so location detail is coarse (community level).

The labels classify rows but do not rank them. Prioritisation is our layer.

### Proposed features
1. **Personalised "Help near me" list.** The helper chooses their community and what they can offer (car, spare room, supplies, time). The list is ranked by:
   `priority = urgency x need severity x proximity x fit`
   - Urgency: immediate > short_term > ongoing_recovery
   - Need severity: health-critical needs first (chronic-care medication, medical, accessible transport, mobility)
   - Proximity: community-level tiers (same community, within ~100 km, elsewhere)
   - Fit: whether the helper can meet the need
   - Each item shows a "why am I seeing this?" note, and a "claim" button reduces duplicate responses.
2. **"I need help" view** showing matching offers.
3. **Verified information panel** separating official sources from individual posts.
4. **Timeline** of activity by week (use `date_week`), including the recovery tail.
5. **Silent-zone map layer.** Highlight the affected area and flag places with no requests as "no reports, may need checking" (no requests does not mean no need). Safe actions: check in remotely, flag the area to a coordinator or emergency contact; do not encourage untrained people to enter active fire zones.
6. **Reaching people who are offline:**
   - Proxy submissions ("I'm submitting for someone else") by neighbours, relatives or shelter volunteers
   - Print/read-aloud view of current offers for reception centres
   - Next step: phone/SMS intake

### Limitations
- Small sample (208 rows); results are indicative, not statistical.
- Only relevance was validated (32 hand-labelled records). Urgency, aid type, actor type and beneficiary are unvalidated model output; spot-check before relying on them.
- Facebook and TikTok are not in the data, so findings understate real-world activity.
- Summerland 2026 has no fire perimeter, so spatial joins return nothing for it.
- Burned-area perimeters are historical (NBAC); a live version would use a current perimeter feed.
- Community coordinates are approximate; use distance bands, not exact kilometres.
- Dashboard data is sample data from the research dataset; a real version would ingest live posts and collect location at posting time.

### Privacy and data-use obligations
- No re-identification of anyone; do not trace rows to source accounts or posts.
- The `paraphrase` column is a model-written summary, not a quotation. Label it "AI summary" if displayed.
- Do not use the data to evaluate, score or make decisions about individual people.
- Report any row that still contains a name, address or contact details and stop using it.
- In the tool: use coarse location by default (community, not address), make location opt-in, and show helpers an approximate area only.
- Share findings only in aggregated or de-identified form. Cite as: Wildfire Collective Hackathon mutual-aid dataset, release dated Nov 24, 2026, naming the event_id values used.
