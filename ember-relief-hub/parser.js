// ReliefParser: turns a raw social post into structured fields.
// This keyword parser is a stand-in so the front end works on its own.
// When your backend (LLM / NLP) is ready, have it return the same shape and skip parsePost().
(function (root) {
  const CATS = {
    meds:      { label: 'Prescription refill', health: true,  re: /\b(insulin|insuline|prescriptions?|refills?|meds|medications?|médicaments|inhalers?|puffer|pills|pharmacy|pharmacist|epipen)\b/gi },
    medical:   { label: 'Medical aid',         health: true,  re: /\b(oxygen|dialysis|wounds?|burns|nurse|cpap|first aid|doctor|paramedic|blood sugar|sleep apnea)\b/gi },
    shelter:   { label: 'Shelter',             health: false, re: /\b(place to stay|room|beds?|bedrooms?|basement|suite|shelter|couch|rv|host|logement|abri|sleeps)\b/gi },
    transport: { label: 'Accessible transport',health: false, re: /\b(ride|drive|van|minivan|seats|transport|lift|airport|pickup)\b/gi },
    food:      { label: 'Food',                health: false, re: /\b(meals?|food|groceries|formula|kitchen|hungry)\b/gi },
    supplies:  { label: 'Supplies',            health: false, re: /\b(diapers|blankets|chargers?|toiletries|clothes|supplies)\b/gi },
    pets:      { label: 'Pets',                health: false, re: /\b(dogs?|cats?|horses?|husky|crates?|kennel|pets?|chien)\b/gi }
  };
  const CRITICAL = /\b(urgent|asap|emergency|tonight|today|out of|ran out|runs? out|running out|last dose)\b/gi;
  const OFFER = /\b(offering|we have|have (a|an|room|\d+)|can host|can drive|can do|can check|can help|i can|we can|spare|volunteering|free|available|serving|open late|happy to)\b/gi;
  const NEED = /\b(need|needs|looking for|anyone in \w+( \w+)? have|can anyone|help me|out of|ran out|running out|je cherche|besoin)\b/gi;
  const FLAGS = {
    children: /\b(kids?|children|baby|infant|toddler|son|daughter)\b/i,
    elderly:  /\b(elderly|seniors?|grandma|grandpa|grandparents?|[7-9]\d)\b/i,
    chronic:  /\b(diabetic|diabetes|type 1|copd|oxygen|dialysis|heart|coeur|blood pressure|sleep apnea|cpap|asthma)\b/i,
    access:   /\b(wheelchair|accessible|ramp|elevator|walker|ground level|mobility|can't do stairs|cannot do stairs)\b/i,
    noAccess: /\bnot (wheelchair )?accessible\b/i,
    petFriendly: /\b(pets? ok|pet friendly|pets welcome)\b/i
  };
  const FRENCH = /\b(je|suis|avec|besoin|cherche|logement|pour|mon|nous|personnes|laissé)\b/gi;
  const CAPACITY = /(?:family of|sleeps|for|host(?: a family of)?)\s*(\d+)|(\d+)\s*(?:people|ppl|persons?|personnes|adults|seats|beds|horses)/i;
  const TOWNS = ['Jasper', 'Hinton', 'Edson', 'Grande Cache', 'Edmonton', 'Valemount'];

  const count = (text, re) => (text.match(re) || []).length;

  function parsePost(raw) {
    const text = String(raw || '');
    const cleaned = text.replace(FLAGS.petFriendly, ' ');
    let category = 'supplies', best = 0;
    for (const [key, c] of Object.entries(CATS)) {
      const n = count(cleaned, c.re);
      if (n > best) { best = n; category = key; }
    }
    const kind = count(text, OFFER) > count(text, NEED) ? 'offer' : 'need';
    const flags = {};
    for (const [k, re] of Object.entries(FLAGS)) flags[k] = re.test(text);
    if (flags.noAccess) flags.access = false;
    let urgency = 'normal';
    if (kind === 'need') {
      if (count(text, CRITICAL)) urgency = 'critical';
      else if (CATS[category].health || flags.children || flags.elderly || flags.access || flags.chronic) urgency = 'high';
    }
    const cap = text.match(CAPACITY);
    const town = TOWNS.find(t => new RegExp('\\b(in|at|à|near) ' + t, 'i').test(text)) || TOWNS.find(t => text.includes(t)) || null;
    return {
      kind, category, urgency, flags,
      lang: count(text, FRENCH) >= 2 ? 'fr' : 'en',
      capacity: cap ? Number(cap[1] || cap[2]) : null,
      town,
      confidence: Math.min(0.95, 0.45 + best * 0.15)
    };
  }

  root.ReliefParser = { parsePost, CATS, CRITICAL };
})(typeof window !== 'undefined' ? window : globalThis);
