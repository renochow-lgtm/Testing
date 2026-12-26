/* Today mode: Qi Men charts for the current two-hour block and day, mapped against a person's birth chart.
   Mapping used: (1) the Life Stem (birth day stem, or the stem a Jia day hides under) located on the heaven plate of the moment chart = where the person stands now;
   (2) the birth palace (where the Life Stem sat in the birth hour chart) read in the moment chart = what is visiting home ground;
   (3) the birth door, star and spirit located in the moment chart. Tasks are judged by their door or marker palace and how that palace relates to the person's palace. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./interpret.js'));
  else root.MetaToday = factory(root.MetaInterpret);
})(typeof self !== 'undefined' ? self : this, function (I) {
  'use strict';
  var PAL_EL = { 1: 'water', 2: 'earth', 3: 'wood', 4: 'wood', 6: 'metal', 7: 'metal', 8: 'earth', 9: 'fire' };
  var EL = ['wood', 'fire', 'earth', 'metal', 'water'];
  var DIR = { N: 'North', NE: 'North-East', E: 'East', SE: 'South-East', S: 'South', SW: 'South-West', W: 'West', NW: 'North-West' };
  var TASKS = [
    { id: 'career', cat: 'Career', task: 'Pitch, launch, interview, meet a boss', by: 'door', cn: '开门', label: 'Open Door' },
    { id: 'wealth', cat: 'Wealth', task: 'Sell, close a deal, ask for payment', by: 'door', cn: '生门', label: 'Life Door' },
    { id: 'investing', cat: 'Investing', task: 'Review or commit capital', by: 'stem', cn: '戊', label: 'Capital marker' },
    { id: 'love', cat: 'Love', task: 'Date, reconcile, important personal talk', by: 'spirit', cn: '六合', label: 'Six Harmony' },
    { id: 'people', cat: 'People', task: 'Negotiate, ask a favour, build rapport', by: 'door', cn: '休门', label: 'Rest Door' },
    { id: 'publicity', cat: 'Publicity and learning', task: 'Present, publish, study, sit an exam', by: 'door', cn: '景门', label: 'Scenery Door' },
    { id: 'compete', cat: 'Competing', task: 'Compete, chase a debt, bargain hard', by: 'door', cn: '伤门', label: 'Harm Door' }
  ];
  var BLOCKS = [{ label: '00:00–01:00', h: 0, mi: 30 }];
  for (var i = 1; i <= 21; i += 2) BLOCKS.push({ label: (i < 10 ? '0' : '') + i + ':00–' + (i + 2 < 10 ? '0' : '') + (i + 2) + ':00', h: i + 1, mi: 0 });
  BLOCKS.push({ label: '23:00–24:00', h: 23, mi: 30 });
  function blockIndex(h) { return h >= 23 ? 12 : h < 1 ? 0 : Math.floor((h + 1) / 2); }

  function lifeStem(natal) { var m = /Day stem (.)/.exec(natal.qimen.hour.destiny[0].what); return m ? m[1] : null; }
  function isVoid(c) { return c.markers.some(function (m) { return m.cn === '空'; }); }
  function describe(c) { return c.door.en + ' Door, ' + c.star.en + ' star and ' + c.spirit.en; }
  function where(c) { return DIR[c.name.dir]; }
  // How a palace treats the person's palace: +1 helps, 0 neutral, -1 works against.
  function link(you, other) {
    if (you === other) return { v: 1, text: 'it sits in your own palace' };
    var d = ((EL.indexOf(PAL_EL[you]) - EL.indexOf(PAL_EL[other])) % 5 + 5) % 5;
    return [{ v: 1, text: 'its sector matches yours' }, { v: 1, text: 'its sector feeds yours' }, { v: -1, text: 'its sector works against yours' }, { v: 0, text: 'you can win it with effort' }, { v: 0, text: 'it draws energy from you' }][d];
  }

  /** Read one moment chart q for the person whose birth result is natal. */
  function view(q, natal) {
    var ls = lifeStem(natal), natalQ = natal.qimen.hour, homeP = natal.qimen.hour.destiny[0].palace, home0 = natalQ.palaces[homeP];
    var youP = q.locate.heavenStem(ls) || homeP, you = q.palaces[youP], home = q.palaces[homeP];
    var tasks = TASKS.map(function (t) {
      var p = t.by === 'door' ? q.locate.door(t.cn) : t.by === 'spirit' ? q.locate.spirit(t.cn) : q.locate.heavenStem(t.cn);
      if (!p || !q.palaces[p] || p === 5) return { id: t.id, cat: t.cat, task: t.task, label: t.label, verdict: 'avoid', dir: null, why: 'Not placed in a usable sector in this chart.' };
      var c = q.palaces[p], l = link(youP, p), v = isVoid(c);
      var score = (c.rating === 'favourable' ? 2 : c.rating === 'mixed' ? 1 : 0) + l.v - (v ? 1 : 0);
      var verdict = score >= 3 ? 'go' : score >= 1 ? 'ok' : 'avoid';
      return { id: t.id, cat: t.cat, task: t.task, label: t.label, palace: p, dir: where(c), short: c.name.dir, verdict: verdict,
        why: t.label + ' is in the ' + where(c) + ', ' + (c.rating === 'unfavourable' ? 'an ' : 'a ') + c.rating + ' sector' + (v ? ' that is void (results arrive late or hollow)' : '') + '; ' + l.text + '.' };
    });
    var notes = [];
    notes.push('You stand in the ' + where(you) + ' (' + you.name.cn + ' palace) with ' + describe(you) + '. ' + I.DOOR_NOTE[you.door.cn].charAt(0).toUpperCase() + I.DOOR_NOTE[you.door.cn].slice(1) + '. This position is ' + you.rating + (isVoid(you) ? ' and void: you are present but not fully heard, so confirm things in writing' : '') + '.');
    notes.push(you.rating === 'favourable' ? 'You hold the stronger hand in this period: lead, ask and decide.' : you.rating === 'unfavourable' ? 'You are under pressure in this period: prepare, listen and let others show their hand first.' : 'A balanced position: proceed with what is planned, and do not force what is not.');
    if (youP === homeP) notes.push('You are standing in your own birth palace (' + where(home0) + '). You are on home ground: your natural style works, so act as yourself.');
    else notes.push('Your birth palace is the ' + where(home0) + '. It now holds ' + describe(home) + ' and reads ' + home.rating + ': ' + (home.rating === 'favourable' ? 'your base is supported, so the foundations of what you do today are sound.' : home.rating === 'unfavourable' ? 'your base is under strain, so protect routines, health and existing commitments before adding new ones.' : 'your base is steady.'));
    var g = [['door', home0.door, q.locate.door(home0.door.cn), ' Door'], ['spirit', home0.spirit, q.locate.spirit(home0.spirit.cn), '']].map(function (x) {
      if (!x[2] || x[2] === 5) return null;
      var c = q.palaces[x[2]];
      return { kind: x[0], name: x[1].en + x[3], cn: x[1].cn, palace: x[2], dir: where(c), rating: c.rating, withYou: x[2] === youP, back: x[2] === homeP };
    }).filter(Boolean);
    g.forEach(function (x) {
      notes.push('Your birth ' + x.kind + ', ' + x.name + ', is in the ' + x.dir + ' (' + x.rating + ')' + (x.withYou ? ' and travels with you: your natural way of working is switched on.' : x.back ? ', back in its birth position: a familiar, comfortable period for you.' : x.rating === 'favourable' ? '. Facing or moving to that sector brings out your usual strengths.' : x.rating === 'unfavourable' ? '. Your usual approach is blunted, so adapt your style instead of repeating it.' : '.'));
    });
    var go = tasks.filter(function (t) { return t.verdict === 'go'; }), avoid = tasks.filter(function (t) { return t.verdict === 'avoid'; });
    notes.push(go.length ? 'Best use of this period: ' + go.map(function (t) { return t.cat.toLowerCase() + ' (' + t.dir + ')'; }).join(', ') + '.' : 'No task is strongly supported in this period: keep to routine work and save big moves for a better block.');
    if (avoid.length && avoid.length < tasks.length) notes.push('Hold back on: ' + avoid.map(function (t) { return t.cat.toLowerCase(); }).join(', ') + '.');
    return { lifeStem: ls, you: { palace: youP, dir: where(you), rating: you.rating, void: isVoid(you), door: you.door.en }, home: { palace: homeP, dir: where(home0), rating: home.rating }, guardians: g, tasks: tasks, notes: notes };
  }

  /** Charts for one local date: 13 two-hour blocks plus the day chart. tz is the UTC offset in hours of the place the person is in. */
  function day(M, natal, y, m, d, tz) {
    var at = function (h, mi) { return M.compute({ year: y, month: m, day: d, hour: h, minute: mi, gender: 'male', tz: tz, lon: 0, nowYear: y }); };
    var blocks = BLOCKS.map(function (b) {
      var r = at(b.h, b.mi);
      return { label: b.label, q: r.qimen.hour, hourGz: r.bazi.pillars[3] ? r.bazi.pillars.filter(function (p) { return p.pillar === 'hour'; })[0].gz : '', dayGz: r.bazi.pillars.filter(function (p) { return p.pillar === 'day'; })[0].gz, view: view(r.qimen.hour, natal) };
    });
    var noon = at(12, 0);
    return { blocks: blocks, day: { q: noon.qimen.day, dayGz: noon.bazi.pillars.filter(function (p) { return p.pillar === 'day'; })[0].gz, view: view(noon.qimen.day, natal) } };
  }

  /** Prompt for a plain-language daily brief. Sends chart results only: no name or birth date. */
  function briefPrompt(D, dateText, nowIdx) {
    var slim = function (v) { return { you: v.you.rating + (v.you.void ? ', void' : '') + ', standing in the ' + v.you.dir + ' with the ' + v.you.door + ' Door', tasks: v.tasks.reduce(function (o, t) { o[t.cat] = t.verdict + (t.dir && t.verdict !== 'avoid' ? ' (' + t.dir + ')' : ''); return o; }, {}) }; };
    var data = {
      date: dateText, currentBlock: nowIdx >= 0 ? D.blocks[nowIdx].label : 'not today: plan the whole day',
      verdictKey: 'go = supported for this person; ok = workable with care; avoid = hold back. The bracket is the compass direction to face, sit in or travel towards.',
      dayAsAWhole: { summary: slim(D.day.view), notes: D.day.view.notes },
      blocks: D.blocks.map(function (b) { return { time: b.label, summary: slim(b.view) }; })
    };
    return 'You are a practical Qi Men Dun Jia adviser writing a short daily brief for a busy executive who has never studied the subject. The data below was computed by software for this person (each two-hour block mapped against their birth chart) and is correct: do not recalculate it. ' +
      'Work out the pattern of the day: when this person is strongest, which windows suit which kind of task, and when to hold back. If "currentBlock" is a time, start from what to do now and only recommend windows from that block onward. Prefer daytime and evening windows (07:00 to 23:00) unless nothing else is good. ' +
      'STYLE: plain everyday English, short sentences, speak to "you". No Chinese characters, pinyin or technical terms (no palaces, doors, stems, stars, deities, void); say "face North" or "sit in the North side of the room", and say what kind of activity suits. Be specific about times. ' +
      'RULES: tendencies, never certainties; this is a timing aid, not a guarantee. No predictions of illness, death or disaster. For investing, speak only of reviewing or timing decisions; never name securities or say buy or sell. No markdown.\n\n' +
      'Reply with only a JSON object: {"headline": one sentence summing up the day, "brief": 60 to 100 words, "windows": array of 2 to 4 objects {"time": the block, "use": what to do then and which direction to use, in one sentence}, "avoid": array of 1 to 3 short sentences on what to hold back and when, "tip": one practical sentence}.\n\nDATA:\n' + JSON.stringify(data);
  }

  return { briefPrompt: briefPrompt, TASKS: TASKS, BLOCKS: BLOCKS, blockIndex: blockIndex, lifeStem: lifeStem, view: view, day: day };
});
