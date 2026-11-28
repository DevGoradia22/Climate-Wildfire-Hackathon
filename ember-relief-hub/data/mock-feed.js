// Sample data: a simulated Jasper-area evacuation. Handles, posts and people are made up.
// Swap this file for the hackathon's provided datasets (or an API call, see README).
window.MOCK = {
  towns: {
    Jasper:        { lat: 52.876, lng: -118.081 },
    Hinton:        { lat: 53.400, lng: -117.585 },
    Edson:         { lat: 53.581, lng: -116.439 },
    'Grande Cache':{ lat: 53.888, lng: -119.131 },
    Edmonton:      { lat: 53.546, lng: -113.494 },
    Valemount:     { lat: 52.831, lng: -119.264 }
  },
  centres: [
    { name: 'Hinton reception centre', town: 'Hinton' },
    { name: 'Edson reception centre', town: 'Edson' },
    { name: 'Grande Cache reception centre', town: 'Grande Cache' },
    { name: 'Edmonton reception centre', town: 'Edmonton' }
  ],
  // Posts already on the board when the page loads (minutesAgo = age of the post)
  initial: [
    { id: 'p1', source: 'X', handle: '@mtnmama_lee', town: 'Hinton', minutesAgo: 12, text: 'URGENT evacuated from Jasper with my 2 kids, son is type 1 diabetic and we left his insulin in the fridge. Now in Hinton. Need an insulin refill today #JasperFire' },
    { id: 'p2', source: 'Facebook', handle: 'Darlene K. · Hinton Community Board', town: 'Hinton', minutesAgo: 25, text: 'We have a spare basement suite in Hinton, sleeps 4, ground level entrance, wheelchair accessible. Pets ok. Message me.' },
    { id: 'p3', source: 'Reddit', handle: 'u/hiker_from_ON', town: 'Hinton', minutesAgo: 40, text: 'Tourist here, got evacuated from Jasper townsite and our rental car is stuck. Need a ride from Hinton to the Edmonton airport, 2 people.' },
    { id: 'p4', source: 'Text line', handle: 'SMS ···4417', town: 'Edson', minutesAgo: 8, text: 'my mom is 84 uses oxygen, her tank runs out tonight. we are at the Edson reception centre. need oxygen asap' },
    { id: 'p5', source: 'Facebook', handle: 'Priya S. · Edson Moms', town: 'Edson', minutesAgo: 30, text: 'Can drive anyone from Edson to Edmonton tomorrow morning, minivan, 5 seats' },
    { id: 'p6', source: 'Instagram', handle: '@rockyridge_rx', town: 'Hinton', minutesAgo: 55, text: 'Pharmacist here in Hinton, volunteering at the reception centre till 9pm. Can do emergency prescription refills, bring your bottle or prescription info.' },
    { id: 'p7', source: 'X', handle: '@carlos_jsp', town: 'Hinton', minutesAgo: 18, text: 'Family of 5 from Jasper, sleeping in our car in a Hinton parking lot. Need a place to stay tonight, kids are 3 and 7' },
    { id: 'p8', source: 'Facebook', handle: 'Maureen T. · Grande Cache Swap & Help', town: 'Grande Cache', minutesAgo: 70, text: 'We can host 2 people in Grande Cache, spare room with a bed, not accessible (stairs). Can also do meals.' },
    { id: 'p9', source: 'Text line', handle: 'SMS ···0932', town: 'Hinton', minutesAgo: 5, text: "Je suis à Hinton avec mon père, il a besoin de ses médicaments pour le coeur, on a tout laissé à Jasper" },
    { id: 'p10', source: 'Reddit', handle: 'u/edm_volunteer', town: 'Edmonton', minutesAgo: 90, text: 'Have 20 blankets, phone chargers and toiletries to drop off anywhere in Edmonton or Edson' },
    { id: 'p11', source: 'X', handle: '@yeg_dialysis_rn', town: 'Edmonton', minutesAgo: 35, text: "Dialysis nurse in Edmonton. If you're evacuated and miss a dialysis session, DM me, I can help coordinate a chair at a unit." },
    { id: 'p12', source: 'Facebook', handle: 'Tom W. · Jasper Evacuees 2026', town: 'Hinton', minutesAgo: 22, text: "Dad uses a power wheelchair, we need an accessible van from Hinton to the Edson reception centre, regular cars won't work" },
    { id: 'p13', source: 'Instagram', handle: '@hintonhorsefarm', town: 'Hinton', minutesAgo: 60, text: 'Have room for 6 horses and any dogs at our farm near Hinton, free, bring your crates' },
    { id: 'p14', source: 'X', handle: '@mikeyjsp', town: 'Hinton', minutesAgo: 15, text: 'Anyone in Hinton have a dog crate and food for a husky? had to grab him and go' },
    { id: 'p15', source: 'Text line', handle: 'SMS ···7781', town: 'Edson', minutesAgo: 45, text: "out of my inhaler, COPD, staying at a friend's in Edson" },
    { id: 'p16', source: 'Facebook', handle: 'Aisha R. · Edmonton Mutual Aid', town: 'Edmonton', minutesAgo: 50, text: 'Our church kitchen in Edmonton is serving hot meals 5-8pm for evacuees, halal and vegetarian options' },
    { id: 'p17', source: 'Reddit', handle: 'u/gc_local', town: 'Grande Cache', minutesAgo: 65, text: 'Need baby formula and diapers in Grande Cache, store shelves are empty' },
    { id: 'p18', source: 'X', handle: '@valley_rv', town: 'Edson', minutesAgo: 28, text: 'Offering our 28ft RV in Edson for a family, sleeps 6, has a ramp' },
    { id: 'p19', source: 'Text line', handle: 'SMS ···2265', town: 'Grande Cache', minutesAgo: 10, text: "grandpa 79 needs his blood pressure pills, ran out yesterday, we're in Grande Cache" },
    { id: 'p20', source: 'Facebook', handle: 'Ken B. · Hinton Community Board', town: 'Hinton', minutesAgo: 80, text: 'Can drive people from Hinton anywhere along Hwy 16 today, pickup truck, 2 seats' },
    { id: 'p21', source: 'X', handle: '@jasper_updates', town: 'Hinton', minutesAgo: 9, text: 'RT: URGENT evacuated from Jasper with 2 kids, son is type 1 diabetic, need insulin in Hinton' },
    { id: 'p22', source: 'Facebook', handle: 'Cindy L. · Edson Moms', town: 'Edson', minutesAgo: 38, text: 'Registered nurse in Edson, can check wounds, burns and blood sugar at the reception centre this evening' }
  ],
  // Posts that "arrive" one by one to simulate the live stream
  live: [
    { id: 'l1', source: 'Text line', handle: 'SMS ···5120', town: 'Edson', text: "need a wheelchair accessible room in Edson for me and my wife, I use a walker and can't do stairs" },
    { id: 'l2', source: 'X', handle: '@cpap_dan', town: 'Hinton', text: 'Left my CPAP machine in Jasper, now in Hinton, can anyone help? sleep apnea' },
    { id: 'l3', source: 'Facebook', handle: 'Jordan P. · Edmonton Mutual Aid', town: 'Edmonton', text: 'We can host a family of 4 in Edmonton, two bedrooms, elevator building' },
    { id: 'l4', source: 'Reddit', handle: 'u/yeg_evac_22', town: 'Edmonton', text: 'Evacuee in Edmonton, need groceries for 3 people, kids are hungry' },
    { id: 'l5', source: 'Text line', handle: 'SMS ···8803', town: 'Edmonton', text: 'Je cherche un logement à Edmonton pour 2 personnes, on a un petit chien' },
    { id: 'l6', source: 'Instagram', handle: '@edson_pharmacy', town: 'Edson', text: 'Edson pharmacy open late tonight for evacuee prescription refills, no ID needed if you lost it' },
    { id: 'l7', source: 'X', handle: '@gc_ranger_k', town: 'Grande Cache', text: 'anyone in Grande Cache with insulin pens? mine were in the car we left, running out' },
    { id: 'l8', source: 'Facebook', handle: 'Rae M. · Grande Cache Swap & Help', town: 'Grande Cache', text: 'Can drive from Grande Cache to Hinton, SUV, 3 seats, can fit a folding wheelchair' }
  ]
};
