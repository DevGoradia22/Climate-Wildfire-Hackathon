// Sample map layers for the simulated Jasper-area evacuation. All values are approximate or made up.
// Real sources to swap in: StatsCan census dissemination areas (population), CWFIS / Alberta Wildfire
// perimeters and hotspots (fires), ISED / CRTC coverage data or carrier maps (cell coverage).
Object.assign(window.MOCK, {
  // Communities used for population density and "possibly offline" detection. pop = approximate, sample only.
  communities: [
    { name: 'Edmonton', lat: 53.546, lng: -113.494, pop: 1000000, spread: 12 },
    { name: 'Hinton', lat: 53.400, lng: -117.585, pop: 10000, spread: 3 },
    { name: 'Edson', lat: 53.581, lng: -116.439, pop: 8400, spread: 3 },
    { name: 'Jasper', lat: 52.876, lng: -118.081, pop: 4700, spread: 2.5, evacuated: true },
    { name: 'Grande Cache', lat: 53.888, lng: -119.131, pop: 3000, spread: 2.5 },
    { name: 'Valemount', lat: 52.831, lng: -119.264, pop: 1000, spread: 2.5 },
    { name: 'Brule', lat: 53.300, lng: -117.860, pop: 150, spread: 2.5 },
    { name: 'Cadomin', lat: 52.990, lng: -117.330, pop: 60, spread: 2.5 },
    { name: 'Robb', lat: 53.220, lng: -116.970, pop: 150, spread: 2.5 },
    { name: 'Entrance', lat: 53.370, lng: -117.700, pop: 100, spread: 2.5 },
    { name: 'Marlboro', lat: 53.530, lng: -116.770, pop: 100, spread: 2.5 },
    { name: 'Peers', lat: 53.660, lng: -116.000, pop: 150, spread: 2.5 }
  ],
  // Fire perimeters as [lat, lng] rings (real data: GeoJSON polygons from CWFIS / Alberta Wildfire)
  fires: [
    { name: 'Jasper fire complex', status: 'Out of control', ring: [[52.90,-118.20],[52.89,-118.10],[52.86,-118.05],[52.80,-118.02],[52.74,-118.05],[52.70,-118.12],[52.69,-118.22],[52.72,-118.31],[52.77,-118.36],[52.83,-118.35],[52.88,-118.29]] },
    { name: 'Cadomin Road fire', status: 'Out of control', ring: [[52.96,-117.44],[52.95,-117.38],[52.92,-117.35],[52.89,-117.37],[52.88,-117.43],[52.90,-117.48],[52.94,-117.48]] },
    { name: 'Smoky River fire', status: 'Being held', ring: [[53.98,-119.05],[53.99,-118.99],[53.96,-118.96],[53.94,-119.00],[53.95,-119.05]] }
  ],
  hotspots: [[52.91,-118.15],[52.87,-118.03],[52.76,-118.38],[52.70,-118.28],[52.84,-118.00],[52.97,-117.40],[52.93,-117.33],[52.87,-117.45],[53.99,-118.94]],
  // Cell towers (made up). r = coverage radius in km.
  towers: [
    { name: 'Jasper', lat: 52.880, lng: -118.080, r: 15, status: 'down' },
    { name: 'Hinton', lat: 53.400, lng: -117.580, r: 18 },
    { name: 'Brule', lat: 53.300, lng: -117.860, r: 12 },
    { name: 'Obed', lat: 53.560, lng: -117.200, r: 20 },
    { name: 'Edson', lat: 53.580, lng: -116.440, r: 25 },
    { name: 'Wildwood', lat: 53.600, lng: -115.250, r: 20 },
    { name: 'Entwistle', lat: 53.600, lng: -114.980, r: 20 },
    { name: 'Stony Plain', lat: 53.530, lng: -114.000, r: 25 },
    { name: 'Edmonton', lat: 53.546, lng: -113.494, r: 30 },
    { name: 'Hwy 40', lat: 53.650, lng: -118.350, r: 20 },
    { name: 'Grande Cache', lat: 53.888, lng: -119.131, r: 20 },
    { name: 'Valemount', lat: 52.831, lng: -119.264, r: 15 }
  ],
  // How many times helpers have already opened each post (real app: shared counter on the backend)
  views: { p1: 41, p21: 6, p14: 30, p7: 22, p3: 15, p12: 9, p4: 3, p15: 2, p17: 1, p9: 0, p19: 0 },
  // Situation updates posted by people on the ground. type: road | smoke | fire | signal | shelter | power | other
  updates: [
    { id: 'u1', type: 'road', lat: 52.905, lng: -118.03, minutesAgo: 95, by: 'RCMP Jasper (relayed)', text: 'Hwy 16 closed east of the Jasper park gate both directions', confirms: 12 },
    { id: 'u2', type: 'smoke', lat: 53.41, lng: -117.56, minutesAgo: 30, by: '@hinton_local', text: 'Heavy smoke in Hinton, visibility under 1 km on the highway', confirms: 7 },
    { id: 'u3', type: 'signal', lat: 53.305, lng: -117.85, minutesAgo: 140, by: 'Text line ···3390 (from Hinton)', text: 'Drove out from Brule: cell tower is down, no signal at all since 6am. Neighbours still there.', confirms: 2 },
    { id: 'u4', type: 'shelter', lat: 53.395, lng: -117.60, minutesAgo: 20, by: 'Hinton reception centre', text: 'Out of cots tonight. Still registering, send families to Edson.', confirms: 4 },
    { id: 'u5', type: 'fire', lat: 52.965, lng: -117.36, minutesAgo: 50, by: '@coalbranch_ranger', text: 'Fire spotted on the ridge just south of Cadomin, moving north', confirms: 3 }
  ],
  liveUpdates: [
    { id: 'u6', type: 'shelter', lat: 53.585, lng: -116.43, by: 'Edson Legion', text: 'Open now with 40 cots and hot meals, pets OK in the side hall', confirms: 0 },
    { id: 'u7', type: 'power', lat: 53.88, lng: -119.12, by: '@gc_local', text: 'Power out on the north side of Grande Cache', confirms: 0 },
    { id: 'u8', type: 'road', lat: 53.65, lng: -118.35, by: '@trucker_dave', text: 'Hwy 40 open again between Hinton and Grande Cache, single lane by the bridge', confirms: 0 }
  ]
});
