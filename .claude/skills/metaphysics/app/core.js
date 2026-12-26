/*
 * Metaphysics engine: Bazi (Four Pillars) + Qi Men Dun Jia (Zhuan Pan, Chai Bu).
 * Runs in Node (require) and in the browser (global `Metaphysics`).
 * Calendar maths (solar terms, sexagenary day count, luck cycles) comes from lunar-javascript.
 */
;(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./lunar.js'), require('./cities.js'));
  } else {
    root.Metaphysics = factory(root, root.MetaCities);
  }
})(typeof self !== 'undefined' ? self : this, function (L, CITIES) {
  'use strict';
  var Solar = L.Solar;

  // ---------- Reference tables ----------
  var STEMS = '甲乙丙丁戊己庚辛壬癸'.split('');
  var BRANCHES = '子丑寅卯辰巳午未申酉戌亥'.split('');
  var STEM_PY = ['Jia', 'Yi', 'Bing', 'Ding', 'Wu', 'Ji', 'Geng', 'Xin', 'Ren', 'Gui'];
  var BRANCH_PY = ['Zi', 'Chou', 'Yin', 'Mao', 'Chen', 'Si', 'Wu', 'Wei', 'Shen', 'You', 'Xu', 'Hai'];
  var ANIMALS = ['Rat', 'Ox', 'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Goat', 'Monkey', 'Rooster', 'Dog', 'Pig'];
  var ELEMENTS = ['wood', 'fire', 'earth', 'metal', 'water'];
  var ELEMENT_CN = { wood: '木', fire: '火', earth: '土', metal: '金', water: '水' };
  var STEM_EL = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
  var BRANCH_EL = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
  var HIDDEN = {
    子: '癸', 丑: '己癸辛', 寅: '甲丙戊', 卯: '乙', 辰: '戊乙癸', 巳: '丙庚戊',
    午: '丁己', 未: '己丁乙', 申: '庚壬戊', 酉: '辛', 戌: '戊辛丁', 亥: '壬甲'
  };
  var TEN_GODS = [
    ['比肩', 'Friend'], ['劫财', 'Rob Wealth'], ['食神', 'Eating God'], ['伤官', 'Hurting Officer'],
    ['偏财', 'Indirect Wealth'], ['正财', 'Direct Wealth'], ['七杀', 'Seven Killings'], ['正官', 'Direct Officer'],
    ['偏印', 'Indirect Resource'], ['正印', 'Direct Resource']
  ];
  var STAGES = ['长生', '沐浴', '冠带', '临官', '帝旺', '衰', '病', '死', '墓', '绝', '胎', '养'];
  var STAGES_EN = ['Birth', 'Bath', 'Youth', 'Thriving', 'Peak', 'Decline', 'Sickness', 'Death', 'Tomb', 'Extinction', 'Conception', 'Nurture'];
  var STAGE_START = [11, 6, 2, 9, 2, 9, 5, 0, 8, 3]; // branch index of 长生 for each stem

  var mod = function (n, m) { return ((n % m) + m) % m; };
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var gzIndex = function (s, b) { return mod(6 * s - 5 * b, 60); };
  var gzFromIndex = function (n) { return STEMS[n % 10] + BRANCHES[n % 12]; };
  var parseGz = function (gz) {
    var s = STEMS.indexOf(gz[0]), b = BRANCHES.indexOf(gz[1]);
    return { gz: gz, s: s, b: b, index: gzIndex(s, b) };
  };
  var xunVoid = function (index) {
    var x = Math.floor(index / 10);
    return [BRANCHES[mod(10 - 2 * x, 12)], BRANCHES[mod(11 - 2 * x, 12)]];
  };
  function tenGod(dm, other) {
    var diff = mod(STEM_EL[other] - STEM_EL[dm], 5);
    var same = (dm % 2) === (other % 2);
    var i = diff * 2 + (same ? 0 : 1);
    return { cn: TEN_GODS[i][0], en: TEN_GODS[i][1], idx: i };
  }
  function stemInfo(s) {
    return { cn: STEMS[s], py: STEM_PY[s], element: ELEMENTS[STEM_EL[s]], polarity: s % 2 ? 'yin' : 'yang' };
  }
  function branchInfo(b) {
    return { cn: BRANCHES[b], py: BRANCH_PY[b], animal: ANIMALS[b], element: ELEMENTS[BRANCH_EL[b]], polarity: b % 2 ? 'yin' : 'yang' };
  }
  function lifeStage(s, b) {
    var i = s % 2 === 0 ? mod(b - STAGE_START[s], 12) : mod(STAGE_START[s] - b, 12);
    return { cn: STAGES[i], en: STAGES_EN[i] };
  }

  // ---------- Time handling ----------
  function tzOffsetMin(tz, utcMs) {
    if (typeof tz === 'number') return tz * 60;
    var f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
    var p = {};
    f.formatToParts(new Date(utcMs)).forEach(function (x) { p[x.type] = +x.value; });
    return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - utcMs) / 60000);
  }
  function parts(ms) {
    var d = new Date(ms);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
  }
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  function fmt(ms) {
    var p = parts(ms);
    return p.y + '-' + pad(p.m) + '-' + pad(p.d) + ' ' + pad(p.h) + ':' + pad(p.mi);
  }
  function lunarAt(ms) {
    var p = parts(ms);
    return Solar.fromYmdHms(p.y, p.m, p.d, p.h, p.mi, p.s).getLunar();
  }
  // Equation of time in minutes (accurate to about half a minute).
  function equationOfTime(utcMs) {
    var d = new Date(utcMs);
    var n = (utcMs - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1;
    var B = 2 * Math.PI * (n - 81) / 364;
    return 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  }
  function resolvePlace(input) {
    if (input.city) {
      var key = String(input.city).toLowerCase().trim();
      var hit = CITIES.filter(function (c) { return c.name.toLowerCase() === key; })[0] ||
        CITIES.filter(function (c) { return c.name.toLowerCase().indexOf(key) === 0; })[0] ||
        CITIES.filter(function (c) { return (c.name + ' ' + c.country).toLowerCase().indexOf(key) >= 0; })[0];
      if (hit) return { name: hit.name + ', ' + hit.country, tz: hit.tz, lon: hit.lon };
      if (input.tz == null || input.lon == null) throw new Error('Unknown city "' + input.city + '". Pass tz (IANA name or UTC offset in hours) and lon (east positive).');
    }
    if (input.tz == null || input.lon == null) throw new Error('Birthplace needed: pass city, or tz and lon.');
    var tz = isNaN(+input.tz) ? input.tz : +input.tz;
    return { name: input.city || ('lon ' + input.lon), tz: tz, lon: +input.lon };
  }
  function resolveTime(input) {
    var place = resolvePlace(input);
    var wall = Date.UTC(input.year, input.month - 1, input.day, input.hour, input.minute || 0, 0);
    var off = tzOffsetMin(place.tz, wall);
    var utc = wall - off * 60000;
    off = tzOffsetMin(place.tz, utc);
    utc = wall - off * 60000;
    var lonMin = place.lon * 4;
    var eot = equationOfTime(utc);
    var lmt = utc + lonMin * 60000;
    var tst = lmt + eot * 60000;
    var useTrue = input.trueSolar === true; // default is clock time, the Joey Yap convention
    return {
      place: place, utcOffsetHours: off / 60, clockMs: wall, utcMs: utc,
      beijingMs: utc + 8 * 3600000, trueSolarMs: tst, chartMs: useTrue ? tst : wall,
      trueSolarUsed: useTrue,
      shiftMin: Math.round((tst - wall) / 60000), eotMin: Math.round(eot * 10) / 10,
      lonCorrectionMin: Math.round((lonMin - off) * 10) / 10
    };
  }
  // Day and hour pillars from a local wall-clock instant. The day rolls over at 23:00 (Zi hour).
  function dayHour(ms) {
    var ln = lunarAt(ms);
    return { day: parseGz(ln.getDayInGanZhiExact()), hour: parseGz(ln.getTimeInGanZhi()) };
  }

  // ---------- Bazi ----------
  var CLASH = { 子: '午', 丑: '未', 寅: '申', 卯: '酉', 辰: '戌', 巳: '亥', 午: '子', 未: '丑', 申: '寅', 酉: '卯', 戌: '辰', 亥: '巳' };
  var COMBINE6 = { 子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯', 辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午' };
  var HARM = { 子: '未', 未: '子', 丑: '午', 午: '丑', 寅: '巳', 巳: '寅', 卯: '辰', 辰: '卯', 申: '亥', 亥: '申', 酉: '戌', 戌: '酉' };
  var TRINES = [['申子辰', 'water'], ['亥卯未', 'wood'], ['寅午戌', 'fire'], ['巳酉丑', 'metal']];
  var PUNISH = [['寅', '巳'], ['巳', '申'], ['寅', '申'], ['丑', '戌'], ['戌', '未'], ['丑', '未'], ['子', '卯']];
  var STEM_COMBINE = { 甲: '己', 己: '甲', 乙: '庚', 庚: '乙', 丙: '辛', 辛: '丙', 丁: '壬', 壬: '丁', 戊: '癸', 癸: '戊' };
  var STEM_CLASH = { 甲: '庚', 庚: '甲', 乙: '辛', 辛: '乙', 丙: '壬', 壬: '丙', 丁: '癸', 癸: '丁' };
  var NOBLE = { 甲: '丑未', 戊: '丑未', 庚: '丑未', 乙: '子申', 己: '子申', 丙: '亥酉', 丁: '亥酉', 壬: '卯巳', 癸: '卯巳', 辛: '寅午' };
  var WENCHANG = { 甲: '巳', 乙: '午', 丙: '申', 丁: '酉', 戊: '申', 己: '酉', 庚: '亥', 辛: '子', 壬: '寅', 癸: '卯' };
  var LU = { 甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳', 己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子' };
  var YANGREN = { 甲: '卯', 丙: '午', 戊: '午', 庚: '酉', 壬: '子' };
  var PILLAR_NAMES = ['year', 'month', 'day', 'hour'];
  function trineOf(branch) { return TRINES.filter(function (t) { return t[0].indexOf(branch) >= 0; })[0][0]; }
  function peachBlossom(branch) { return { 申子辰: '酉', 寅午戌: '卯', 巳酉丑: '午', 亥卯未: '子' }[trineOf(branch)]; }
  function horseOf(branch) { return { 申子辰: '寅', 寅午戌: '申', 巳酉丑: '亥', 亥卯未: '巳' }[trineOf(branch)]; }
  function canopyOf(branch) { return { 申子辰: '辰', 寅午戌: '戌', 巳酉丑: '丑', 亥卯未: '未' }[trineOf(branch)]; }

  function branchRelations(a, b) {
    var out = [];
    if (CLASH[a] === b) out.push(['clash', '冲']);
    if (COMBINE6[a] === b) out.push(['combine', '六合']);
    if (HARM[a] === b) out.push(['harm', '害']);
    if (a !== b && trineOf(a) === trineOf(b)) out.push(['half-trine', '半合']);
    if (PUNISH.some(function (p) { return (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a); })) out.push(['punish', '刑']);
    if (a === b && '辰午酉亥'.indexOf(a) >= 0) out.push(['self-punish', '自刑']);
    return out;
  }

  function buildBazi(t, gender, nowYear) {
    var A = lunarAt(t.beijingMs); // year and month pillars follow the exact solar-term instant
    var dh = dayHour(t.chartMs);
    var gzs = [parseGz(A.getYearInGanZhiExact()), parseGz(A.getMonthInGanZhiExact()), dh.day, dh.hour];
    var dm = gzs[2].s;
    var pillars = gzs.map(function (g, i) {
      var hidden = HIDDEN[BRANCHES[g.b]].split('').map(function (h) {
        var hs = STEMS.indexOf(h);
        return { stem: h, element: ELEMENTS[STEM_EL[hs]], tenGod: tenGod(dm, hs) };
      });
      return {
        pillar: PILLAR_NAMES[i], gz: g.gz, stem: stemInfo(g.s), branch: branchInfo(g.b),
        tenGod: i === 2 ? { cn: '日主', en: 'Day Master' } : tenGod(dm, g.s),
        hidden: hidden, nayin: L.LunarUtil.NAYIN[g.gz], stage: lifeStage(dm, g.b), void: xunVoid(g.index)
      };
    });

    // Weighted five-element score. Stems 10 each, branches year 10, month 30, day 15, hour 15,
    // each branch split across its hidden stems.
    var score = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0 };
    var count = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0 };
    var godWeight = {};
    var branchW = [10, 30, 15, 15];
    var split = { 1: [1], 2: [0.7, 0.3], 3: [0.6, 0.3, 0.1] };
    var support = 0;
    var dmEl = STEM_EL[dm], resEl = mod(dmEl - 1, 5);
    gzs.forEach(function (g, i) {
      count[ELEMENTS[STEM_EL[g.s]]]++;
      count[ELEMENTS[BRANCH_EL[g.b]]]++;
      var add = function (s, w, isDm) {
        var el = STEM_EL[s];
        score[ELEMENTS[el]] += w;
        if (isDm) return;
        if (el === dmEl || el === resEl) support += w;
        var tg = tenGod(dm, s).cn;
        godWeight[tg] = (godWeight[tg] || 0) + w;
      };
      add(g.s, 10, i === 2);
      var hs = HIDDEN[BRANCHES[g.b]].split('');
      hs.forEach(function (h, k) { add(STEMS.indexOf(h), branchW[i] * split[hs.length][k]); });
    });
    Object.keys(score).forEach(function (k) { score[k] = Math.round(score[k] * 10) / 10; });
    Object.keys(godWeight).forEach(function (k) { godWeight[k] = Math.round(godWeight[k] * 10) / 10; });
    support = Math.round(support * 10) / 10;
    var el = function (i) { return ELEMENTS[mod(i, 5)]; };
    var level = support >= 60 ? 'strong' : support >= 50 ? 'slightly strong' : support > 40 ? 'balanced' : support > 25 ? 'slightly weak' : 'weak';
    var strongSide = support >= 50;
    var strength = {
      supportScore: support, level: level,
      monthSupport: (function () { var m = STEM_EL[STEMS.indexOf(HIDDEN[BRANCHES[gzs[1].b]][0])]; return m === dmEl || m === resEl; })(),
      note: support <= 12 || support >= 88 ? 'Extreme reading: check for a follow (从格) or dominant (专旺) structure before applying the usual favourable elements.' : null,
      favourable: strongSide ? [el(dmEl + 1), el(dmEl + 2), el(dmEl + 3)] : [el(dmEl - 1), el(dmEl)],
      unfavourable: strongSide ? [el(dmEl - 1), el(dmEl)] : [el(dmEl + 1), el(dmEl + 2), el(dmEl + 3)],
      roles: { self: el(dmEl), output: el(dmEl + 1), wealth: el(dmEl + 2), power: el(dmEl + 3), resource: el(dmEl - 1) }
    };

    // Relations between natal pillars.
    var interactions = [];
    for (var i = 0; i < 4; i++) for (var j = i + 1; j < 4; j++) {
      var sa = STEMS[gzs[i].s], sb = STEMS[gzs[j].s], ba = BRANCHES[gzs[i].b], bb = BRANCHES[gzs[j].b];
      if (STEM_COMBINE[sa] === sb) interactions.push({ type: 'stem-combine', cn: '天干合', between: [PILLAR_NAMES[i], PILLAR_NAMES[j]], chars: sa + sb });
      if (STEM_CLASH[sa] === sb) interactions.push({ type: 'stem-clash', cn: '天干冲', between: [PILLAR_NAMES[i], PILLAR_NAMES[j]], chars: sa + sb });
      branchRelations(ba, bb).forEach(function (r) {
        interactions.push({ type: 'branch-' + r[0], cn: r[1], between: [PILLAR_NAMES[i], PILLAR_NAMES[j]], chars: ba + bb });
      });
    }
    var bset = gzs.map(function (g) { return BRANCHES[g.b]; });
    TRINES.forEach(function (tr) {
      if (tr[0].split('').every(function (c) { return bset.indexOf(c) >= 0; })) interactions.push({ type: 'full-trine', cn: '三合' + ELEMENT_CN[tr[1]] + '局', chars: tr[0], element: tr[1] });
    });

    // Symbolic stars.
    var dayStem = STEMS[dm], dayBranch = BRANCHES[gzs[2].b], yearBranch = BRANCHES[gzs[0].b];
    var stars = [];
    var mark = function (cn, en, targets, basis) {
      bset.forEach(function (b, i) { if (targets.indexOf(b) >= 0) stars.push({ cn: cn, en: en, pillar: PILLAR_NAMES[i], branch: b, basis: basis }); });
    };
    mark('天乙贵人', 'Nobleman', NOBLE[dayStem], 'day stem');
    mark('文昌', 'Intelligence', WENCHANG[dayStem], 'day stem');
    mark('禄神', 'Prosperity (Lu)', LU[dayStem], 'day stem');
    if (YANGREN[dayStem]) mark('羊刃', 'Goat Blade', YANGREN[dayStem], 'day stem');
    mark('桃花', 'Peach Blossom', peachBlossom(dayBranch), 'day branch');
    if (peachBlossom(yearBranch) !== peachBlossom(dayBranch)) mark('桃花', 'Peach Blossom', peachBlossom(yearBranch), 'year branch');
    mark('驿马', 'Travelling Horse', horseOf(dayBranch), 'day branch');
    if (horseOf(yearBranch) !== horseOf(dayBranch)) mark('驿马', 'Travelling Horse', horseOf(yearBranch), 'year branch');
    mark('华盖', 'Canopy', canopyOf(dayBranch), 'day branch');
    var dayVoid = xunVoid(gzs[2].index);
    bset.forEach(function (b, i) { if (i !== 2 && dayVoid.indexOf(b) >= 0) stars.push({ cn: '空亡', en: 'Void', pillar: PILLAR_NAMES[i], branch: b, basis: 'day pillar' }); });

    // Ten-year luck cycles.
    var yun = A.getEightChar().getYun(gender === 'male' ? 1 : 0, 2);
    var birthYear = parts(t.clockMs).y;
    var cycles = yun.getDaYun().filter(function (d) { return d.getGanZhi(); }).slice(0, 9).map(function (d) {
      var g = parseGz(d.getGanZhi());
      return {
        gz: g.gz, startAge: d.getStartAge(), endAge: d.getEndAge(), startYear: d.getStartYear(), endYear: d.getEndYear(),
        stem: stemInfo(g.s), branch: branchInfo(g.b), stemTenGod: tenGod(dm, g.s),
        branchTenGod: tenGod(dm, STEMS.indexOf(HIDDEN[BRANCHES[g.b]][0])),
        natalRelations: natalRelations(BRANCHES[g.b], STEMS[g.s])
      };
    });
    function natalRelations(branch, stem) {
      var out = [];
      gzs.forEach(function (g, i) {
        branchRelations(branch, BRANCHES[g.b]).forEach(function (r) { out.push({ type: r[0], cn: r[1], pillar: PILLAR_NAMES[i], chars: branch + BRANCHES[g.b] }); });
        if (branch === BRANCHES[g.b]) out.push({ type: 'same', cn: '伏吟', pillar: PILLAR_NAMES[i], chars: branch + branch });
        if (STEM_COMBINE[stem] === STEMS[g.s]) out.push({ type: 'stem-combine', cn: '天干合', pillar: PILLAR_NAMES[i], chars: stem + STEMS[g.s] });
        if (STEM_CLASH[stem] === STEMS[g.s]) out.push({ type: 'stem-clash', cn: '天干冲', pillar: PILLAR_NAMES[i], chars: stem + STEMS[g.s] });
      });
      return out;
    }
    var ss = yun.getStartSolar();
    function annualFor(y) {
      var g = parseGz(gzFromIndex(mod(y - 4, 60)));
      var cyc = cycles.filter(function (c) { return y >= c.startYear && y <= c.endYear; })[0];
      return {
        year: y, age: y - birthYear + 1, gz: g.gz, name: cap(ELEMENTS[STEM_EL[g.s]]) + ' ' + ANIMALS[g.b], stem: stemInfo(g.s), branch: branchInfo(g.b),
        stemTenGod: tenGod(dm, g.s), branchTenGod: tenGod(dm, STEMS.indexOf(HIDDEN[BRANCHES[g.b]][0])),
        luckCycle: cyc ? cyc.gz : null, natalRelations: natalRelations(BRANCHES[g.b], STEMS[g.s]),
        favourableCount: (strength.favourable.indexOf(ELEMENTS[STEM_EL[g.s]]) >= 0 ? 1 : 0) + (strength.favourable.indexOf(ELEMENTS[BRANCH_EL[g.b]]) >= 0 ? 1 : 0),
        stars: [
          peachBlossom(dayBranch) === BRANCHES[g.b] ? 'Peach Blossom' : null,
          horseOf(dayBranch) === BRANCHES[g.b] ? 'Travelling Horse' : null,
          NOBLE[dayStem].indexOf(BRANCHES[g.b]) >= 0 ? 'Nobleman' : null,
          dayVoid.indexOf(BRANCHES[g.b]) >= 0 ? 'Void' : null
        ].filter(Boolean)
      };
    }
    var annual = [];
    for (var y = nowYear - 1; y <= nowYear + 5; y++) annual.push(annualFor(y));
    return {
      pillars: pillars, dayMaster: Object.assign({ stage: pillars[1].stage }, stemInfo(dm)),
      elementScore: score, elementCount: count, tenGodWeight: godWeight, strength: strength,
      interactions: interactions, stars: stars, dayVoid: dayVoid,
      spousePalace: { branch: branchInfo(gzs[2].b), mainTenGod: pillars[2].hidden[0].tenGod },
      luck: {
        direction: yun.isForward() ? 'forward' : 'reverse',
        startAge: yun.getStartYear() + 'y ' + yun.getStartMonth() + 'm ' + yun.getStartDay() + 'd after birth',
        startDate: ss.toYmd(), cycles: cycles
      },
      annual: annual, annualFor: annualFor, _gz: gzs, _lunarA: A
    };
  }

  // ---------- Qi Men Dun Jia ----------
  var RING = [1, 8, 3, 4, 9, 2, 7, 6]; // clockwise around the Lo Shu square
  var YI_ORDER = '戊己庚辛壬癸丁丙乙';
  var PALACES = {
    1: { cn: '坎', py: 'Kan', dir: 'N', element: 'water' }, 2: { cn: '坤', py: 'Kun', dir: 'SW', element: 'earth' },
    3: { cn: '震', py: 'Zhen', dir: 'E', element: 'wood' }, 4: { cn: '巽', py: 'Xun', dir: 'SE', element: 'wood' },
    5: { cn: '中', py: 'Centre', dir: 'C', element: 'earth' }, 6: { cn: '乾', py: 'Qian', dir: 'NW', element: 'metal' },
    7: { cn: '兑', py: 'Dui', dir: 'W', element: 'metal' }, 8: { cn: '艮', py: 'Gen', dir: 'NE', element: 'earth' },
    9: { cn: '离', py: 'Li', dir: 'S', element: 'fire' }
  };
  var QM_STARS = {
    1: { cn: '天蓬', py: 'Tian Peng', en: 'Grass', element: 'water', nature: 'inauspicious' },
    2: { cn: '天芮', py: 'Tian Rui', en: 'Grain', element: 'earth', nature: 'inauspicious' },
    3: { cn: '天冲', py: 'Tian Chong', en: 'Impulse', element: 'wood', nature: 'auspicious' },
    4: { cn: '天辅', py: 'Tian Fu', en: 'Assistant', element: 'wood', nature: 'auspicious' },
    5: { cn: '天禽', py: 'Tian Qin', en: 'Connect', element: 'earth', nature: 'auspicious' },
    6: { cn: '天心', py: 'Tian Xin', en: 'Heart', element: 'metal', nature: 'auspicious' },
    7: { cn: '天柱', py: 'Tian Zhu', en: 'Pillar', element: 'metal', nature: 'inauspicious' },
    8: { cn: '天任', py: 'Tian Ren', en: 'Ambassador', element: 'earth', nature: 'auspicious' },
    9: { cn: '天英', py: 'Tian Ying', en: 'Hero', element: 'fire', nature: 'neutral' }
  };
  var QM_DOORS = {
    1: { cn: '休门', py: 'Xiu', en: 'Rest', element: 'water', nature: 'auspicious' },
    2: { cn: '死门', py: 'Si', en: 'Death', element: 'earth', nature: 'inauspicious' },
    3: { cn: '伤门', py: 'Shang', en: 'Harm', element: 'wood', nature: 'inauspicious' },
    4: { cn: '杜门', py: 'Du', en: 'Delusion', element: 'wood', nature: 'neutral' },
    6: { cn: '开门', py: 'Kai', en: 'Open', element: 'metal', nature: 'auspicious' },
    7: { cn: '惊门', py: 'Jing', en: 'Fear', element: 'metal', nature: 'inauspicious' },
    8: { cn: '生门', py: 'Sheng', en: 'Life', element: 'earth', nature: 'auspicious' },
    9: { cn: '景门', py: 'Jing', en: 'Scenery', element: 'fire', nature: 'neutral' }
  };
  var QM_SPIRITS = [
    { cn: '值符', py: 'Zhi Fu', en: 'Chief', nature: 'auspicious' }, { cn: '螣蛇', py: 'Teng She', en: 'Serpent', nature: 'inauspicious' },
    { cn: '太阴', py: 'Tai Yin', en: 'Moon', nature: 'auspicious' }, { cn: '六合', py: 'Liu He', en: 'Six Harmony', nature: 'auspicious' },
    { cn: '白虎', py: 'Bai Hu', en: 'White Tiger', nature: 'inauspicious' }, { cn: '玄武', py: 'Xuan Wu', en: 'Black Tortoise', nature: 'inauspicious' },
    { cn: '九地', py: 'Jiu Di', en: 'Nine Earth', nature: 'auspicious' }, { cn: '九天', py: 'Jiu Tian', en: 'Nine Heaven', nature: 'auspicious' }
  ];
  var BRANCH_PALACE = { 子: 1, 丑: 8, 寅: 8, 卯: 3, 辰: 4, 巳: 4, 午: 9, 未: 2, 申: 2, 酉: 7, 戌: 6, 亥: 6 };
  var JU_TABLE = {
    冬至: [1, 7, 4], 小寒: [2, 8, 5], 大寒: [3, 9, 6], 立春: [8, 5, 2], 雨水: [9, 6, 3], 惊蛰: [1, 7, 4],
    春分: [3, 9, 6], 清明: [4, 1, 7], 谷雨: [5, 2, 8], 立夏: [4, 1, 7], 小满: [5, 2, 8], 芒种: [6, 3, 9],
    夏至: [9, 3, 6], 小暑: [8, 2, 5], 大暑: [7, 1, 4], 立秋: [2, 5, 8], 处暑: [1, 4, 7], 白露: [9, 3, 6],
    秋分: [7, 1, 4], 寒露: [6, 9, 3], 霜降: [5, 8, 2], 立冬: [6, 9, 3], 小雪: [5, 8, 2], 大雪: [4, 7, 1]
  };
  var YANG_TERMS = '冬至小寒大寒立春雨水惊蛰春分清明谷雨立夏小满芒种';
  var TERM_EN = {
    冬至: 'Winter Solstice', 小寒: 'Minor Cold', 大寒: 'Major Cold', 立春: 'Start of Spring', 雨水: 'Rain Water', 惊蛰: 'Awakening of Insects',
    春分: 'Spring Equinox', 清明: 'Clear and Bright', 谷雨: 'Grain Rain', 立夏: 'Start of Summer', 小满: 'Grain Buds', 芒种: 'Grain in Ear',
    夏至: 'Summer Solstice', 小暑: 'Minor Heat', 大暑: 'Major Heat', 立秋: 'Start of Autumn', 处暑: 'End of Heat', 白露: 'White Dew',
    秋分: 'Autumn Equinox', 寒露: 'Cold Dew', 霜降: 'Frost Descent', 立冬: 'Start of Winter', 小雪: 'Minor Snow', 大雪: 'Major Snow'
  };
  var YUAN = ['upper', 'middle', 'lower'];
  var TOMB = { 乙: [6, 2], 丙: [6], 戊: [6], 丁: [8], 己: [8], 庚: [8], 辛: [4], 壬: [4], 癸: [2] };
  var STRIKE = { 戊: 3, 己: 2, 庚: 8, 辛: 9, 壬: 4, 癸: 4 };
  // Heaven stem over earth stem. [name, tendency]: + favourable, - unfavourable, 0 mixed.
  var FORMATIONS = {
    乙乙: ['日奇伏吟', 0], 乙丙: ['奇仪顺遂', 1], 乙丁: ['奇仪相佐', 1], 乙戊: ['利阴害阳', 0], 乙己: ['日奇入雾', -1], 乙庚: ['日奇被刑', -1], 乙辛: ['青龙逃走', -1], 乙壬: ['日奇入天罗', -1], 乙癸: ['华盖逢星', 0],
    丙乙: ['日月并行', 1], 丙丙: ['月奇悖师', -1], 丙丁: ['星奇朱雀', 1], 丙戊: ['飞鸟跌穴', 1], 丙己: ['火悖入刑', -1], 丙庚: ['荧入太白', -1], 丙辛: ['谋事能成', 1], 丙壬: ['火入天罗', -1], 丙癸: ['华盖悖师', -1],
    丁乙: ['人遁吉格', 1], 丁丙: ['星随月转', 1], 丁丁: ['奇入太阴', 1], 丁戊: ['青龙转光', 1], 丁己: ['火入勾陈', -1], 丁庚: ['文书阻隔', -1], 丁辛: ['朱雀入狱', -1], 丁壬: ['奇仪相合', 1], 丁癸: ['朱雀投江', -1],
    戊乙: ['青龙合灵', 1], 戊丙: ['青龙返首', 1], 戊丁: ['青龙耀明', 1], 戊戊: ['伏吟', 0], 戊己: ['贵人入狱', -1], 戊庚: ['值符飞宫', -1], 戊辛: ['青龙折足', -1], 戊壬: ['青龙入天牢', -1], 戊癸: ['青龙华盖', 0],
    己乙: ['墓神不明', -1], 己丙: ['火悖地户', -1], 己丁: ['朱雀入墓', 0], 己戊: ['犬遇青龙', 1], 己己: ['地户逢鬼', -1], 己庚: ['刑格返名', -1], 己辛: ['游魂入墓', -1], 己壬: ['地网高张', -1], 己癸: ['地刑玄武', -1],
    庚乙: ['太白逢星', -1], 庚丙: ['太白入荧', -1], 庚丁: ['亭亭之格', 0], 庚戊: ['太白伏宫', -1], 庚己: ['刑格', -1], 庚庚: ['太白同宫', -1], 庚辛: ['白虎干格', -1], 庚壬: ['上格', -1], 庚癸: ['大格', -1],
    辛乙: ['白虎猖狂', -1], 辛丙: ['干合悖师', 0], 辛丁: ['狱神得奇', 1], 辛戊: ['困龙被伤', -1], 辛己: ['入狱自刑', -1], 辛庚: ['白虎出力', -1], 辛辛: ['伏吟天庭', -1], 辛壬: ['凶蛇入狱', -1], 辛癸: ['天牢华盖', -1],
    壬乙: ['小蛇得势', 1], 壬丙: ['水蛇入火', -1], 壬丁: ['干合蛇刑', 0], 壬戊: ['小蛇化龙', 1], 壬己: ['反吟蛇刑', -1], 壬庚: ['太白擒蛇', -1], 壬辛: ['腾蛇相缠', -1], 壬壬: ['蛇入地罗', -1], 壬癸: ['幼女奸淫', -1],
    癸乙: ['华盖逢星', 0], 癸丙: ['华盖悖师', 0], 癸丁: ['螣蛇夭矫', -1], 癸戊: ['天乙会合', 1], 癸己: ['华盖地户', -1], 癸庚: ['太白入网', -1], 癸辛: ['网盖天牢', -1], 癸壬: ['复见螣蛇', -1], 癸癸: ['天网四张', -1]
  };
  var controls = function (a, b) { return mod(ELEMENTS.indexOf(b) - ELEMENTS.indexOf(a), 5) === 2; };
  var produces = function (a, b) { return mod(ELEMENTS.indexOf(b) - ELEMENTS.indexOf(a), 5) === 1; };

  /**
   * Plot a rotating-plate chart.
   * dun: 'yang' | 'yin'; ju: 1..9; lead: {s, b} the pillar that drives the plates
   * (hour pillar for the hour chart, day pillar for the day chart, year pillar for the year chart).
   */
  function plot(dun, ju, lead) {
    var yang = dun === 'yang';
    var earth = {};
    for (var i = 0; i < 9; i++) earth[mod(ju - 1 + (yang ? i : -i), 9) + 1] = YI_ORDER[i];
    var earthPalace = function (stem) { for (var p = 1; p <= 9; p++) if (earth[p] === stem) return p; };
    var index = gzIndex(lead.s, lead.b);
    var xun = Math.floor(index / 10);
    var xunYi = '戊己庚辛壬癸'[xun];
    var xunPalace = earthPalace(xunYi);
    var src = xunPalace === 5 ? 2 : xunPalace;
    var leadStem = lead.s === 0 ? xunYi : STEMS[lead.s];
    var stemPalace = earthPalace(leadStem);
    if (stemPalace === 5) stemPalace = 2;
    var ri = function (p) { return RING.indexOf(p); };

    var palaces = {};
    for (var p = 1; p <= 9; p++) palaces[p] = { palace: p, name: PALACES[p], earth: [earth[p]], heaven: [], markers: [], notes: [] };
    palaces[2].earth.push(earth[5]); // the centre stem lodges in Kun 2

    var starShift = ri(stemPalace) - ri(src);
    RING.forEach(function (from, i2) {
      var to = RING[mod(i2 + starShift, 8)];
      palaces[to].star = QM_STARS[from];
      palaces[to].heaven = [earth[from]];
      if (from === 2) { palaces[to].heaven.push(earth[5]); palaces[to].star2 = QM_STARS[5]; }
    });

    var steps = lead.s;
    var doorTarget = mod(xunPalace - 1 + (yang ? steps : -steps), 9) + 1;
    if (doorTarget === 5) doorTarget = 2;
    var doorShift = ri(doorTarget) - ri(src);
    RING.forEach(function (from, i2) { palaces[RING[mod(i2 + doorShift, 8)]].door = QM_DOORS[from]; });

    QM_SPIRITS.forEach(function (sp, k) { palaces[RING[mod(ri(stemPalace) + (yang ? k : -k), 8)]].spirit = sp; });

    var voidBranches = xunVoid(index);
    var voidPalaces = voidBranches.map(function (b) { return BRANCH_PALACE[b]; });
    var horseBranch = horseOf(BRANCHES[lead.b]);
    var horsePalace = BRANCH_PALACE[horseBranch];

    RING.forEach(function (p) {
      var c = palaces[p];
      if (voidPalaces.indexOf(p) >= 0) c.markers.push({ cn: '空', en: 'Void' });
      if (p === horsePalace) c.markers.push({ cn: '马', en: 'Horse' });
      if (controls(c.door.element, c.name.element)) c.notes.push({ cn: '门迫', en: 'Door oppresses palace', tone: -1 });
      else if (controls(c.name.element, c.door.element)) c.notes.push({ cn: '门受制', en: 'Palace restrains door', tone: -1 });
      else if (produces(c.name.element, c.door.element) || c.name.element === c.door.element) c.notes.push({ cn: '门得地', en: 'Door supported by palace', tone: 1 });
      c.heaven.forEach(function (h, hi) {
        if (TOMB[h] && TOMB[h].indexOf(p) >= 0) c.notes.push({ cn: h + '入墓', en: h + ' enters tomb', tone: -1 });
        if (STRIKE[h] === p) c.notes.push({ cn: h + '击刑', en: h + ' strikes punishment', tone: -1 });
        c.earth.forEach(function (e, ei) {
          if (hi > 0 && ei > 0) return; // lodged centre stems are read against the palace's own stems only
          var f = FORMATIONS[h + e];
          if (f) c.notes.push({ cn: h + '+' + e + ' ' + f[0], en: 'formation', tone: f[1], formation: true });
        });
      });
      var h0 = c.heaven, e0 = c.earth, d = c.door.cn, s = c.spirit.cn;
      var has = function (arr, x) { return arr.indexOf(x) >= 0; };
      if (has(h0, '丙') && has(e0, '丁') && d === '生门') c.notes.push({ cn: '天遁', en: 'Heaven Escape', tone: 1, special: true });
      if (has(h0, '乙') && has(e0, '己') && d === '开门') c.notes.push({ cn: '地遁', en: 'Earth Escape', tone: 1, special: true });
      if (has(h0, '丁') && d === '休门' && s === '太阴') c.notes.push({ cn: '人遁', en: 'Human Escape', tone: 1, special: true });
      if (has(h0, '丙') && d === '生门' && s === '九天') c.notes.push({ cn: '神遁', en: 'Spirit Escape', tone: 1, special: true });
      if ((has(h0, '丁') || has(h0, '乙')) && d === '杜门' && s === '九地') c.notes.push({ cn: '鬼遁', en: 'Ghost Escape', tone: 1, special: true });
      if (['乙', '丙', '丁'].some(function (x) { return has(h0, x); }) && ['开门', '休门', '生门'].indexOf(d) >= 0) c.notes.push({ cn: '奇门相会', en: 'Noble stem meets auspicious door', tone: 1, special: true });
      var tone = 0;
      tone += c.star.nature === 'auspicious' ? 1 : c.star.nature === 'inauspicious' ? -1 : 0;
      tone += c.door.nature === 'auspicious' ? 1.5 : c.door.nature === 'inauspicious' ? -1.5 : 0;
      tone += c.spirit.nature === 'auspicious' ? 1 : -1;
      c.notes.forEach(function (n) { tone += n.tone * (n.special ? 1.5 : 1); });
      if (voidPalaces.indexOf(p) >= 0) tone -= 1;
      c.score = Math.round(tone * 10) / 10;
      c.rating = tone >= 2.5 ? 'favourable' : tone <= -2.5 ? 'unfavourable' : 'mixed';
    });

    var global = [];
    if (mod(starShift, 8) === 0) global.push({ cn: '星伏吟', en: 'Stars in Fu Yin (unchanged): matters stall, patience pays, avoid forcing moves' });
    if (mod(starShift, 8) === 4) global.push({ cn: '星反吟', en: 'Stars in Fan Yin (reversed): fast reversals, volatility, results flip' });
    if (mod(doorShift, 8) === 0) global.push({ cn: '门伏吟', en: 'Doors in Fu Yin (unchanged): actions stall, hold position' });
    if (mod(doorShift, 8) === 4) global.push({ cn: '门反吟', en: 'Doors in Fan Yin (reversed): plans reverse, expect repeat attempts' });
    var zhishiPalace = doorTarget;
    if (palaces[zhishiPalace].earth.indexOf('丁') >= 0) global.push({ cn: '玉女守门', en: 'Jade Maiden guards the door: good for relationships, gatherings and persuasion' });

    var find = function (pred) { return RING.filter(function (p) { return pred(palaces[p]); }); };
    return {
      dun: dun, ju: ju, label: (yang ? '阳遁' : '阴遁') + ju + '局',
      lead: STEMS[lead.s] + BRANCHES[lead.b], xunHead: '甲' + BRANCHES[mod(-2 * xun, 12)] + xunYi,
      zhiFu: { star: QM_STARS[xunPalace], palace: stemPalace },
      zhiShi: { door: QM_DOORS[src], palace: zhishiPalace },
      void: { branches: voidBranches, palaces: voidPalaces }, horse: { branch: horseBranch, palace: horsePalace },
      global: global, palaces: palaces,
      locate: {
        heavenStem: function (s) { return find(function (c) { return c.heaven.indexOf(s) >= 0; })[0]; },
        earthStem: function (s) { return find(function (c) { return c.earth.indexOf(s) >= 0; })[0]; },
        door: function (cn) { return find(function (c) { return c.door.cn === cn; })[0]; },
        star: function (cn) { return find(function (c) { return c.star.cn === cn || (c.star2 && c.star2.cn === cn); })[0]; },
        spirit: function (cn) { return find(function (c) { return c.spirit.cn === cn; })[0]; }
      }
    };
  }

  function dayNumber(ms) { return Math.floor(ms / 86400000); }
  function solsticeAnchors(year) {
    // 甲子 days nearest each solstice, used as the start of each 180-day half of the day chart.
    var out = [];
    for (var y = year - 1; y <= year + 1; y++) {
      var table = L.Lunar.fromYmd(y, 6, 1).getJieQiTable();
      [['夏至', 'yin'], ['冬至', 'yang'], ['DONG_ZHI', 'yang']].forEach(function (k) {
        var s = table[k[0]];
        if (!s) return;
        var n = dayNumber(Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay()));
        var idx = parseGz(s.getLunar().getDayInGanZhi()).index;
        var prev = n - idx, next = prev + 60;
        out.push({ day: (n - prev) <= (next - n) ? prev : next, dun: k[1] });
      });
    }
    var seen = {};
    return out.filter(function (a) { var k = a.day + a.dun; if (seen[k]) return false; seen[k] = 1; return true; })
      .sort(function (a, b) { return a.day - b.day; });
  }

  function buildQimen(t, bazi) {
    var gz = bazi._gz;
    var A = bazi._lunarA;
    // Hour chart: solar term at the true instant, yuan from the day pillar (Chai Bu).
    var term = A.getPrevJieQi(false).getName();
    var yuanIdx = Math.floor((gz[2].index % 15) / 5);
    var hDun = YANG_TERMS.indexOf(term) >= 0 ? 'yang' : 'yin';
    var hour = plot(hDun, JU_TABLE[term][yuanIdx], gz[3]);
    hour.kind = 'hour';
    hour.basis = { term: term, termEn: TERM_EN[term], yuan: YUAN[yuanIdx], method: 'Chai Bu' };

    // Day chart: yang half from the 甲子 day nearest Winter Solstice, yin half from the one nearest
    // Summer Solstice. Each 60-day cycle is one yuan: yang 1/7/4, yin 9/3/6.
    var p = parts(t.chartMs);
    var dn = dayNumber(Date.UTC(p.y, p.m - 1, p.d)) + (p.h >= 23 ? 1 : 0);
    var anchors = solsticeAnchors(p.y).filter(function (a) { return a.day <= dn; });
    var anchor = anchors[anchors.length - 1];
    var k = Math.min(Math.floor((dn - anchor.day) / 60), 2);
    var day = plot(anchor.dun, (anchor.dun === 'yang' ? [1, 7, 4] : [9, 3, 6])[k], gz[2]);
    day.kind = 'day';
    day.basis = { yuan: YUAN[k], method: '60-day yuan from the Jia Zi day nearest the solstice' };

    // Year chart: always yin dun. 60-year yuan: upper ju 1, middle ju 4, lower ju 7 (upper yuan began 1864).
    var chineseYear = A.getYear(); // lunar year number; adjust to the Li Chun boundary using the exact year pillar
    var yIdx = gz[0].index;
    var py = parts(t.beijingMs).y;
    var solarYear = [py - 1, py, py + 1].filter(function (y) { return mod(y - 4, 60) === yIdx; })[0];
    if (solarYear == null) solarYear = chineseYear;
    var yy = mod(Math.floor((solarYear - 1864) / 60), 3);
    var year = plot('yin', [1, 4, 7][yy], gz[0]);
    year.kind = 'year';
    year.basis = { yuan: YUAN[yy], cycleStart: 1864 + Math.floor((solarYear - 1864) / 60) * 60, method: '60-year yuan, yin dun 1/4/7' };
    return { hour: hour, day: day, year: year };
  }

  // Qi Men chart of any calendar year: always yin dun, 60-year yuan with ju 1, 4, 7.
  function yearChart(solarYear) {
    var g = parseGz(gzFromIndex(mod(solarYear - 4, 60)));
    var yy = mod(Math.floor((solarYear - 1864) / 60), 3);
    var q = plot('yin', [1, 4, 7][yy], g);
    q.kind = 'year'; q.forYear = solarYear;
    q.basis = { yuan: YUAN[yy], cycleStart: 1864 + Math.floor((solarYear - 1864) / 60) * 60, method: '60-year yuan, yin dun 1/4/7' };
    return q;
  }

  // Key reference points for a destiny reading on the hour chart.
  function destinyMarkers(q, bazi) {
    var gz = bazi._gz;
    var stemOrHidden = function (g) { return g.s === 0 ? '戊己庚辛壬癸'[Math.floor(g.index / 10)] : STEMS[g.s]; };
    var at = function (palace, role, what) {
      if (!palace) return null;
      var c = q.palaces[palace];
      return {
        role: role, what: what, palace: palace, palaceName: c.name.cn + ' ' + c.name.py + ' (' + c.name.dir + ')',
        star: c.star.cn, door: c.door.cn, spirit: c.spirit.cn, heaven: c.heaven.join(''), earth: c.earth.join(''),
        void: c.markers.some(function (m) { return m.cn === '空'; }), horse: c.markers.some(function (m) { return m.cn === '马'; }),
        notes: c.notes.map(function (n) { return n.cn; }), score: c.score, rating: c.rating
      };
    };
    var ds = stemOrHidden(gz[2]), hs = stemOrHidden(gz[3]), ys = stemOrHidden(gz[0]), ms = stemOrHidden(gz[1]);
    return [
      at(q.locate.heavenStem(ds), 'self', 'Day stem ' + ds + ' on the heaven plate'),
      at(q.locate.heavenStem(hs), 'outcomes and children', 'Hour stem ' + hs + ' on the heaven plate'),
      at(q.locate.heavenStem(ys), 'superiors and parents', 'Year stem ' + ys + ' on the heaven plate'),
      at(q.locate.heavenStem(ms), 'peers and siblings', 'Month stem ' + ms + ' on the heaven plate'),
      at(q.locate.door('开门'), 'career', 'Open Door 开门'),
      at(q.locate.door('生门'), 'wealth and profit', 'Life Door 生门'),
      at(q.locate.heavenStem('戊'), 'capital', 'Wu 戊 on the heaven plate'),
      at(q.locate.spirit('六合'), 'relationships and partnerships', 'Six Harmony 六合'),
      at(q.locate.heavenStem('乙'), 'wife or female partner', 'Yi 乙 on the heaven plate'),
      at(q.locate.heavenStem('庚'), 'husband or male partner, also obstacles', 'Geng 庚 on the heaven plate'),
      at(q.locate.spirit('玄武'), 'hidden loss and deception', 'Black Tortoise 玄武'),
      at(q.zhiFu.palace, 'backing and authority', 'Zhi Fu ' + q.zhiFu.star.cn)
    ].filter(Boolean);
  }

  // ---------- Public API ----------
  function compute(input) {
    if (input.gender !== 'male' && input.gender !== 'female') throw new Error('gender must be "male" or "female" (it sets the direction of the luck cycles).');
    ['year', 'month', 'day', 'hour'].forEach(function (k) { if (input[k] == null || isNaN(+input[k])) throw new Error('Missing ' + k + '.'); });
    var t = resolveTime(input);
    var nowYear = input.nowYear || new Date().getFullYear();
    var bazi = buildBazi(t, input.gender, nowYear);
    var qimen = buildQimen(t, bazi);
    qimen.hour.destiny = destinyMarkers(qimen.hour, bazi);
    qimen.day.destiny = destinyMarkers(qimen.day, bazi);
    qimen.year.destiny = destinyMarkers(qimen.year, bazi);
    var fy = +(input.forecastYear || nowYear);
    var fq = yearChart(fy);
    fq.destiny = destinyMarkers(fq, bazi);
    var fp = bazi.annualFor(fy);
    if (!bazi.annual.some(function (a) { return a.year === fy; })) { bazi.annual.push(fp); bazi.annual.sort(function (a, b) { return a.year - b.year; }); }
    var forecast = { year: fy, gz: fp.gz, name: fp.name, pillar: fp, qimen: fq };
    var clock = dayHour(t.clockMs), solar = dayHour(t.trueSolarMs);
    var cp = parts(t.chartMs);
    var warnings = [];
    if (clock.hour.gz !== solar.hour.gz || clock.day.gz !== solar.day.gz) {
      warnings.push('Clock time and true solar time give different ' + (clock.day.gz !== solar.day.gz ? 'day and hour pillars' : 'hour pillars') + '. This chart uses ' + (t.trueSolarUsed ? 'true solar time' : 'clock time (matches Joey Yap charts)') +
        ': clock time gives ' + clock.day.gz + ' day ' + clock.hour.gz + ' hour, true solar time gives ' + solar.day.gz + ' day ' + solar.hour.gz + ' hour.');
    }
    var minsToBoundary = (function () { var m = mod(cp.h * 60 + cp.mi - 60, 120); return Math.min(m, 120 - m); })();
    if (minsToBoundary <= 10) warnings.push('Birth falls within ' + minsToBoundary + ' minutes of a two-hour boundary. Confirm the birth time; the hour pillar and hour chart are sensitive here.');
    if (cp.h >= 23) warnings.push('Late Zi hour (23:00 to 24:00): the day pillar is taken from the next day, the convention this engine follows.');
    if (bazi.strength.note) warnings.push(bazi.strength.note);
    return {
      input: { year: +input.year, month: +input.month, day: +input.day, hour: +input.hour, minute: +(input.minute || 0), gender: input.gender, name: input.name || null },
      time: {
        place: t.place.name, timezone: t.place.tz, utcOffsetHours: t.utcOffsetHours, longitude: t.place.lon,
        clock: fmt(t.clockMs), trueSolar: fmt(t.trueSolarMs), usedForCharts: fmt(t.chartMs), trueSolarUsed: t.trueSolarUsed,
        shiftMinutes: t.shiftMin, equationOfTimeMin: t.eotMin, longitudeCorrectionMin: t.lonCorrectionMin, utc: fmt(t.utcMs)
      },
      warnings: warnings, bazi: bazi, qimen: qimen, forecast: forecast
    };
  }

  return {
    compute: compute, plot: plot, yearName: function (y) { var n = mod(y - 4, 60); return { gz: gzFromIndex(n), name: cap(ELEMENTS[STEM_EL[n % 10]]) + ' ' + ANIMALS[n % 12] }; }, tenGod: tenGod, cities: CITIES,
    tables: { STEMS: STEMS, BRANCHES: BRANCHES, STEM_PY: STEM_PY, BRANCH_PY: BRANCH_PY, ELEMENTS: ELEMENTS, ELEMENT_CN: ELEMENT_CN, STEM_EL: STEM_EL, BRANCH_EL: BRANCH_EL, PALACES: PALACES, RING: RING, FORMATIONS: FORMATIONS, TERM_EN: TERM_EN }
  };
});
