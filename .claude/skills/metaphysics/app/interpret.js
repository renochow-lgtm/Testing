/*
 * Rule-based reading. Turns the computed charts into plain-language points for each life area.
 * Every point carries its basis, so a reader (or Claude) can trace it back to the chart.
 */
;(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.MetaInterpret = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var list = function (a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; };

  var DAY_MASTER = {
    甲: 'Jia Wood, the tall tree: upright, principled, growth-minded, leads from the front and dislikes bending.',
    乙: 'Yi Wood, the vine: adaptable, persuasive, good at finding a path around obstacles and at working through people.',
    丙: 'Bing Fire, the sun: generous, visible, energising to others, at their best with a stage and a cause.',
    丁: 'Ding Fire, the candle: perceptive, warm, detail-aware, influences quietly and lights the way for others.',
    戊: 'Wu Earth, the mountain: steady, dependable, protective, slow to move but hard to shake once committed.',
    己: 'Ji Earth, the field: nurturing, resourceful, practical, grows other people and turns inputs into results.',
    庚: 'Geng Metal, the blade: decisive, loyal, tough-minded, thrives on challenge and clear rules of engagement.',
    辛: 'Xin Metal, the jewel: refined, exacting, image-conscious, wins on quality, taste and precision.',
    壬: 'Ren Water, the ocean: big-picture, restless, resourceful, moves fast and connects distant things.',
    癸: 'Gui Water, the rain: intuitive, patient, quietly strategic, gathers information and nourishes over time.'
  };
  var ELEMENT_USE = {
    wood: { fields: 'education, publishing, wellness, agriculture and food ingredients, fashion, furniture, sustainability', dir: 'East', colours: 'greens' },
    fire: { fields: 'marketing, media, entertainment, tech and electronics, energy, F&B and hospitality, beauty', dir: 'South', colours: 'reds, purples' },
    earth: { fields: 'property, construction, mining, insurance, warehousing, consulting, agriculture and staple food', dir: 'Centre, North-East, South-West', colours: 'yellows, browns' },
    metal: { fields: 'finance, banking, law, engineering, hardware, automotive, precision manufacturing, governance', dir: 'West', colours: 'whites, metallics' },
    water: { fields: 'trading, logistics, shipping, travel, beverages, communications, e-commerce, anything in flow', dir: 'North', colours: 'blacks, blues' }
  };
  var GROUPS = {
    companion: { gods: ['比肩', '劫财'], label: 'Companion (比劫)', trait: 'self-reliant and competitive, with strong networks and a need for autonomy' },
    output: { gods: ['食神', '伤官'], label: 'Output (食伤)', trait: 'expressive, inventive and good at producing ideas, products and content' },
    wealth: { gods: ['偏财', '正财'], label: 'Wealth (财)', trait: 'commercially minded, results-driven and alert to opportunity' },
    power: { gods: ['七杀', '正官'], label: 'Power (官杀)', trait: 'disciplined, status-aware and comfortable carrying responsibility and pressure' },
    resource: { gods: ['偏印', '正印'], label: 'Resource (印)', trait: 'thoughtful, learning-oriented and supported by mentors, credentials and reputation' }
  };
  var GOD_THEME = {
    比肩: 'self-direction, peers and partnerships; good for building alliances, with more competition for the same rewards',
    劫财: 'rivals and shared money; push for networks and sales, guard against lending, guarantees and impulsive spending',
    食神: 'steady creative output, enjoyment and reputation built on craft; a good window to launch products and content',
    伤官: 'bold expression and breaking the mould; strong for innovation and visibility, with friction against bosses and rules',
    偏财: 'deal flow, side income and investment opportunity; more volatility, more social activity',
    正财: 'earned income, steady accumulation and commitment; rewards discipline and consistent work',
    七杀: 'pressure, competition and sudden demands; a proving ground that pays off for those who act decisively',
    正官: 'recognition, promotion and structure; rewards those who work within the system and protect their reputation',
    偏印: 'unconventional learning, strategy and solitude; good for research and specialisation, weaker for quick wins',
    正印: 'support, mentors, qualifications and property; a time to consolidate, study and be backed by others'
  };
  var STAR_NOTE = {
    天蓬: 'bold, risk-taking, ambitious; big gains and big losses', 天芮: 'learning, problems and health matters; slow, corrective work',
    天冲: 'fast action, drive and competition', 天辅: 'culture, education, mentors and good counsel', 天禽: 'central, steady, connects all sides',
    天心: 'leadership, planning, medicine and sound judgement', 天柱: 'speech, criticism and disruption; guard words and contracts',
    天任: 'patience, diligence, property and trust earned slowly', 天英: 'visibility, brand and passion; bright but quick to burn'
  };
  var DOOR_NOTE = {
    开门: 'openings, career and public roles', 休门: 'rest, relationships and support from people', 生门: 'profit, growth and property',
    伤门: 'competition, hustle and injury; good for chasing, poor for peace', 杜门: 'hidden, technical and blocked; good for privacy and specialist work',
    景门: 'publicity, documents and strategy; bright but short-lived', 死门: 'endings and immovable matters; good for land and closure, poor for launches',
    惊门: 'alarm, disputes and legal noise; good for advocacy, poor for calm'
  };
  var SPIRIT_NOTE = {
    值符: 'authority and backing from the top', 螣蛇: 'entanglement, worry and changing stories', 太阴: 'hidden help, planning and discretion',
    六合: 'agreements, partnership and matchmaking', 白虎: 'force, pressure and sharp conflict', 玄武: 'secrecy, leakage and deception',
    九地: 'stability, patience and long holding', 九天: 'expansion, ambition and going far'
  };

  function weights(b) {
    var g = {}, total = 0;
    Object.keys(GROUPS).forEach(function (k) {
      g[k] = GROUPS[k].gods.reduce(function (s, n) { return s + (b.tenGodWeight[n] || 0); }, 0);
      total += g[k];
    });
    g.total = total || 1;
    return g;
  }
  function describePalace(m) {
    if (!m) return '';
    var bits = [m.palaceName + ' holds ' + m.spirit + ', ' + m.star + ' and ' + m.door];
    bits.push('(' + [SPIRIT_NOTE[m.spirit], STAR_NOTE[m.star], DOOR_NOTE[m.door]].join('; ') + ')');
    if (m.void) bits.push('The palace is void, so results come late or arrive hollow until the void is filled by timing.');
    if (m.horse) bits.push('The Horse star is here, pointing to movement, travel and fast change.');
    if (m.notes.length) bits.push('Conditions: ' + m.notes.join(', ') + '.');
    return bits.join(' ');
  }
  var role = function (q, r) { return q.destiny.filter(function (m) { return m.role.indexOf(r) === 0; })[0]; };
  var tend = function (m) { return m.rating === 'favourable' ? 'a supportive placement' : m.rating === 'unfavourable' ? 'a demanding placement that needs careful handling' : 'a mixed placement'; };

  function read(result, nowYear) {
    var b = result.bazi, q = result.qimen.hour;
    var male = result.input.gender === 'male';
    var w = weights(b), st = b.strength, dm = b.dayMaster;
    var strong = st.supportScore >= 50;
    var gw = function (n) { return b.tenGodWeight[n] || 0; };
    var ranked = Object.keys(GROUPS).sort(function (a, c) { return w[c] - w[a]; });
    var missing = Object.keys(b.elementCount).filter(function (e) { return b.elementCount[e] === 0; });
    var stemGods = [0, 1, 3].map(function (i) { return b.pillars[i].tenGod.cn; });
    var dayBranchRel = b.interactions.filter(function (x) { return x.between && x.between.indexOf('day') >= 0 && x.type.indexOf('branch') === 0; });
    var cur = b.luck.cycles.filter(function (c) { return nowYear >= c.startYear && nowYear <= c.endYear; })[0];
    var S = [];
    var sec = function (id, title, points) { S.push({ id: id, title: title, points: points.filter(Boolean) }); };
    var pt = function (text, basis) { return { text: text, basis: basis }; };

    // ---- Overview ----
    sec('overview', 'Core profile', [
      pt('Day Master: ' + DAY_MASTER[dm.cn], dm.cn + ' day stem, born in ' + b.pillars[1].branch.cn + ' month (' + b.pillars[1].stage.cn + ' stage)'),
      pt('The Day Master reads as ' + st.level + ' (support score ' + st.supportScore + ' of 100). ' +
        (strong ? 'There is enough personal capacity to take on output, wealth and responsibility directly, so the chart benefits from being stretched.' :
          'Capacity is spread thin against the demands in the chart, so backing, learning, partners and pacing matter more than raw effort.'),
        'weighted five-element score; month branch ' + (st.monthSupport ? 'supports' : 'does not support') + ' the Day Master'),
      pt('Favourable elements: ' + list(st.favourable.map(cap)) + '. Lean towards ' + st.favourable.map(function (e) { return ELEMENT_USE[e].fields.split(', ').slice(0, 3).join(', ') + ' (' + cap(e) + ')'; }).join('; ') +
        '. Supportive directions: ' + st.favourable.map(function (e) { return ELEMENT_USE[e].dir; }).join('; ') + '.', 'strength reading; less helpful elements are ' + list(st.unfavourable)),
      pt('Dominant energy is ' + GROUPS[ranked[0]].label + ' at ' + Math.round(w[ranked[0]] / w.total * 100) + '% of the chart, followed by ' + GROUPS[ranked[1]].label +
        '. This makes for someone who is ' + GROUPS[ranked[0]].trait + '.', 'ten-god weights across stems and hidden stems'),
      missing.length ? pt('No ' + list(missing) + ' in the eight characters. The missing element becomes a recurring theme: it is sought through people, places and timing rather than supplied naturally.', 'element count') : null,
      b.stars.length ? pt('Symbolic stars: ' + b.stars.map(function (s) { return s.en + ' ' + s.cn + ' in the ' + s.pillar + ' pillar'; }).join('; ') + '.', 'stars from day stem and branch') : null
    ]);

    // ---- Love ----
    var spouseGods = male ? ['正财', '偏财'] : ['正官', '七杀'];
    var spouseW = gw(spouseGods[0]) + gw(spouseGods[1]);
    var spouseEl = male ? st.roles.wealth : st.roles.power;
    var sp = b.spousePalace;
    var loveYears = b.annual.filter(function (a) {
      return a.year >= nowYear && (spouseGods.indexOf(a.stemTenGod.cn) >= 0 || a.stars.indexOf('Peach Blossom') >= 0 ||
        a.natalRelations.some(function (r) { return r.pillar === 'day' && (r.type === 'combine' || r.type === 'stem-combine'); }));
    });
    var loveRisk = b.annual.filter(function (a) { return a.year >= nowYear && a.natalRelations.some(function (r) { return r.pillar === 'day' && r.type === 'clash'; }); });
    var partnerStem = male ? '乙' : '庚';
    var partnerM = role(q, male ? 'wife' : 'husband'), harmonyM = role(q, 'relationships'), selfM = role(q, 'self');
    sec('love', 'Love and relationships', [
      pt('The spouse star is ' + cap(spouseEl) + ' (' + spouseGods.join(' / ') + '). ' +
        (spouseW === 0 ? 'It does not appear in the natal chart. Relationships tend to arrive through timing (luck cycles and years that bring ' + cap(spouseEl) + ') and often start later or follow a less conventional route.' :
          spouseW >= 30 ? 'It is prominent, so relationships are a major life theme and attraction comes easily. The work is in choosing well and staying focused.' :
            'It is present at a moderate level, a workable base for a committed relationship.'),
        'spouse star weight ' + Math.round(spouseW) + ' of 100'),
      stemGods.indexOf(spouseGods[0]) >= 0 && stemGods.indexOf(spouseGods[1]) >= 0 ?
        pt('Both forms of the spouse star show on the heavenly stems. Feelings can be pulled in two directions, so clarity and boundaries protect a long-term relationship.', spouseGods.join(' and ') + ' both visible on stems') : null,
      pt('The spouse palace (day branch) is ' + sp.branch.cn + ' ' + sp.branch.animal + ', whose main energy is ' + sp.mainTenGod.cn + ' ' + sp.mainTenGod.en + '. The partner tends to carry that quality into the home: ' + GOD_THEME[sp.mainTenGod.cn].split(';')[0] + '.', 'day branch main hidden stem'),
      dayBranchRel.length ? pt('The spouse palace is touched by ' + dayBranchRel.map(function (x) { return x.cn + ' with the ' + x.between.filter(function (p) { return p !== 'day'; })[0] + ' pillar'; }).join(', ') + '. ' +
        (dayBranchRel.some(function (x) { return x.type === 'branch-clash'; }) ? 'A clash here points to movement in home and partnership: relocations, time apart, or a relationship that needs deliberate maintenance. ' : '') +
        (dayBranchRel.some(function (x) { return x.type === 'branch-combine' || x.type === 'branch-half-trine'; }) ? 'A combination here shows strong attachment and a partner woven into family or work life. ' : '') +
        (dayBranchRel.some(function (x) { return x.type === 'branch-punish' || x.type === 'branch-harm' || x.type === 'branch-self-punish'; }) ? 'Punishment or harm asks for patience with unspoken resentment; say things early.' : ''), 'branch relations on the day pillar') : null,
      male && w.companion >= 30 ? pt('Companion stars are heavy. For a man this brings competition around partners and money. Keep finances and friendships clearly separated from the relationship.', 'companion weight ' + Math.round(w.companion)) : null,
      !male && gw('伤官') >= 15 ? pt('Hurting Officer is strong. High standards and a sharp tongue can press on the husband star, so pick a partner who is secure and respects your independence.', '伤官 weight ' + Math.round(gw('伤官'))) : null,
      loveYears.length ? pt('Relationship windows ahead: ' + loveYears.map(function (a) { return a.year + ' (' + a.gz + ')'; }).join(', ') + '. These years bring the spouse star, Peach Blossom, or a combination with the day pillar.', 'annual pillars against the day pillar') : null,
      loveRisk.length ? pt('Years that clash the spouse palace: ' + loveRisk.map(function (a) { return a.year + ' (' + a.gz + ')'; }).join(', ') + '. Expect change at home. Committed couples do well to plan a shared move or project so the change has somewhere useful to go.', 'annual branch clashing the day branch') : null,
      harmonyM ? pt('Qi Men: Six Harmony 六合, the relationship marker, sits in ' + describePalace(harmonyM) + ' It is ' + tend(harmonyM) + ' for partnership.', 'hour chart, 六合 palace') : null,
      partnerM && selfM ? pt('Qi Men: the partner marker ' + partnerStem + ' sits in ' + partnerM.palaceName + ' with ' + partnerM.door + ', while you sit in ' + selfM.palaceName + ' with ' + selfM.door + '. ' +
        (partnerM.palace === selfM.palace ? 'Both share one palace, a sign of closeness and shared direction.' : 'Compare the two palaces: the stronger one sets the pace in the relationship.'), 'hour chart, day stem and ' + partnerStem + ' on the heaven plate') : null
    ]);

    // ---- Career ----
    var careerM = role(q, 'career'), backM = role(q, 'backing');
    var careerStyle = {
      power: 'structured organisations, management lines and roles with formal authority. Titles, mandates and reputation matter and should be actively managed.',
      output: 'building and expressing: product, brand, content, strategy, founding roles. You need room to create and will chafe under rigid hierarchy.',
      wealth: 'commercial roles close to revenue: sales, business development, P&L ownership, trading and deal-making.',
      resource: 'expertise-led roles: advisory, research, teaching, planning, specialist functions and work backed by credentials.',
      companion: 'partnership and network-driven work: agency, brokerage, team sports of business, co-founding. Independence beats tight supervision.'
    };
    sec('career', 'Career', [
      pt('The chart leans towards ' + careerStyle[ranked[0]], GROUPS[ranked[0]].label + ' dominant'),
      w.power === 0 ? pt('No Officer or Seven Killings star appears. Authority has to be self-built: careers progress through skills, results and ventures more than through ladders.', 'no 官杀 in chart') :
        gw('七杀') > gw('正官') ? pt('Seven Killings outweighs Direct Officer. You do your best work under pressure, in turnarounds, competitive markets and roles with clear stakes. Channel it with a skill or mentor (Output or Resource) so pressure becomes authority.', '七杀 ' + Math.round(gw('七杀')) + ' vs 正官 ' + Math.round(gw('正官'))) :
          pt('Direct Officer leads the power stars. Steady advancement, good standing with superiors and rule-based environments suit you.', '正官 ' + Math.round(gw('正官')) + ' vs 七杀 ' + Math.round(gw('七杀'))),
      gw('伤官') >= 12 && gw('正官') >= 8 ? pt('Hurting Officer meets Direct Officer. Expect recurring tension with bosses or policies. It eases when you hold a specialist or entrepreneurial mandate instead of a purely compliant one.', '伤官见官') : null,
      pt('Industries aligned with your favourable elements: ' + st.favourable.map(function (e) { return cap(e) + ': ' + ELEMENT_USE[e].fields; }).join('. ') + '.', 'favourable elements'),
      cur ? pt('Current ten-year cycle ' + cur.gz + ' (age ' + cur.startAge + ' to ' + cur.endAge + ', ' + cur.startYear + ' to ' + cur.endYear + ') carries ' + cur.stemTenGod.cn + ' on the stem and ' + cur.branchTenGod.cn + ' on the branch. Theme: ' + GOD_THEME[cur.stemTenGod.cn] + '. The second half shifts towards ' + GOD_THEME[cur.branchTenGod.cn].split(';')[0] + '.' +
        (st.favourable.indexOf(cur.stem.element) >= 0 || st.favourable.indexOf(cur.branch.element) >= 0 ? ' The cycle brings a favourable element, so effort converts into results more readily.' : ' The cycle does not bring a favourable element, so progress depends on discipline and choosing battles.'), 'luck cycle against Day Master') : null,
      careerM ? pt('Qi Men: the Open Door 开门, the career marker, sits in ' + describePalace(careerM) + ' Overall ' + tend(careerM) + ' for career. Opportunities tend to come from the ' + careerM.palaceName.match(/\((.*)\)/)[1] + ' direction or through people and matters of that palace.', 'hour chart, 开门 palace') : null,
      backM ? pt('Qi Men: backing from authority (Zhi Fu) lands in ' + backM.palaceName + ' with ' + backM.door + ', ' + tend(backM) + '.', 'hour chart, 值符 palace') : null
    ]);

    // ---- Wealth ----
    var wealthW = w.wealth, direct = gw('正财'), indirect = gw('偏财');
    var wealthM = role(q, 'wealth'), capitalM = role(q, 'capital');
    sec('wealth', 'Wealth', [
      pt('Wealth element is ' + cap(st.roles.wealth) + '. ' + (wealthW === 0 ? 'No wealth star shows in the natal chart. Money follows skill and output, and arrives in the cycles and years that bring ' + cap(st.roles.wealth) + '. Build earning power first; do not chase money directly.' :
        strong && wealthW >= 15 ? 'A capable Day Master with visible wealth stars: you can both earn and hold. Growth comes from taking on more scope.' :
          !strong && wealthW >= 25 ? 'Wealth is heavy against a weaker Day Master. Opportunities are plentiful but tiring to carry. Use partners, teams, systems and learning to hold what you earn; over-reaching alone costs health or money.' :
            strong ? 'Wealth stars are light against a strong Day Master. Hunger for achievement is high; create wealth through output, products and ventures and it will be retained.' :
              'Wealth stars are modest. Steady accumulation and supported growth work better than big swings.'),
        'wealth weight ' + Math.round(wealthW) + ', Day Master ' + st.level),
      wealthW > 0 ? pt(direct >= indirect ? 'Direct Wealth leads: income is strongest from salary, recurring revenue and businesses you operate day to day.' : 'Indirect Wealth leads: income is strongest from deals, commissions, investments, side ventures and opportunities spotted early.', '正财 ' + Math.round(direct) + ' vs 偏财 ' + Math.round(indirect)) : null,
      w.output >= 15 && wealthW >= 10 ? pt('Output feeds Wealth (食伤生财). Ideas, products, content and expertise convert into money. The more you publish and ship, the more you earn.', 'output ' + Math.round(w.output) + ' and wealth ' + Math.round(wealthW)) : null,
      gw('劫财') >= 15 ? pt('Rob Wealth is prominent. Money leaks through friends, partners, guarantees and competitive spending. Avoid standing surety, document every joint venture and automate savings.', '劫财 weight ' + Math.round(gw('劫财'))) : null,
      w.power >= 25 && wealthW >= 10 ? pt('Wealth feeds Power (财生官杀): money converts into status and responsibility, and brings obligations with it. Budget for taxes, compliance and commitments.', 'wealth and power both weighted') : null,
      wealthM ? pt('Qi Men: the Life Door 生门, the profit marker, sits in ' + describePalace(wealthM) + ' This is ' + tend(wealthM) + ' for earning.', 'hour chart, 生门 palace') : null,
      capitalM ? pt('Qi Men: capital (Wu 戊) sits in ' + capitalM.palaceName + ' with ' + capitalM.door + ' and ' + capitalM.spirit + ', ' + tend(capitalM) + (capitalM.void ? '. Void capital warns against committing funds you cannot leave idle.' : '.'), 'hour chart, 戊 on the heaven plate') : null
    ]);

    // ---- Investing ----
    var appetite = (indirect >= 12 ? 1 : 0) + (gw('七杀') >= 12 ? 1 : 0) + (gw('伤官') >= 12 ? 1 : 0) + (gw('劫财') >= 12 ? 1 : 0) - (direct >= 15 ? 1 : 0) - (gw('正印') >= 15 ? 1 : 0);
    var goodYears = b.annual.filter(function (a) { return a.year >= nowYear && (st.favourable.indexOf(a.stem.element) >= 0 && st.favourable.indexOf(a.branch.element) >= 0); });
    var wealthYears = b.annual.filter(function (a) { return a.year >= nowYear && (['正财', '偏财'].indexOf(a.stemTenGod.cn) >= 0 || ['正财', '偏财'].indexOf(a.branchTenGod.cn) >= 0); });
    var cautionYears = b.annual.filter(function (a) {
      return a.year >= nowYear && (a.stemTenGod.cn === '劫财' || a.natalRelations.some(function (r) { return r.type === 'clash' && (r.pillar === 'day' || r.pillar === 'month'); }));
    });
    var lossM = role(q, 'hidden');
    sec('investing', 'Investing', [
      pt('Temperament: ' + (appetite >= 2 ? 'a high natural appetite for risk. You spot opportunities early and act fast. Protect yourself with position limits, stop-losses and a fixed core you never trade.' :
        appetite <= -1 ? 'a conservative accumulator. Compounding, dividends, property and index-style holdings fit you better than timing the market.' :
          'a balanced appetite. A core of steady holdings with a small, clearly capped allocation for higher-risk ideas suits you.'),
        'weights of 偏财, 七杀, 伤官, 劫财 against 正财 and 正印'),
      pt(strong ? 'A stronger Day Master can carry direct investment decisions and concentrated bets, provided due diligence is done.' : 'A weaker Day Master does better with diversified, professionally managed or rules-based investing, and should avoid leverage that forces decisions under stress.', 'Day Master ' + st.level),
      w.resource >= 25 ? pt('Resource stars are strong. Long-hold assets such as property, land and quality franchises match your patience. The risk is over-analysis and missing entry points.', 'resource weight ' + Math.round(w.resource)) : null,
      gw('劫财') >= 12 ? pt('Avoid pooled investments with friends and informal lending. Rob Wealth turns shared money into disputes.', '劫财 present') : null,
      pt('Sectors aligned with your wealth and favourable elements: ' + cap(st.roles.wealth) + ' (' + ELEMENT_USE[st.roles.wealth].fields + ')' +
        (st.favourable.indexOf(st.roles.wealth) < 0 ? '. Wealth is not among your favourable elements, so enter these through ' + list(st.favourable.map(cap)) + ' sectors or with support in place' : '') + '.', 'wealth element and favourable elements'),
      wealthYears.length ? pt('Years that bring wealth stars: ' + wealthYears.map(function (a) { return a.year + ' (' + a.gz + ', ' + a.stemTenGod.cn + '/' + a.branchTenGod.cn + ')'; }).join(', ') + '. ' + (strong ? 'These are windows to deploy capital.' : 'Opportunity rises in these years, and so does strain; scale positions to what you can hold calmly.'), 'annual pillars') : null,
      goodYears.length ? pt('Years where both stem and branch are favourable elements: ' + goodYears.map(function (a) { return a.year + ' (' + a.gz + ')'; }).join(', ') + '.', 'annual pillars against favourable elements') : null,
      cautionYears.length ? pt('Caution years: ' + cautionYears.map(function (a) { return a.year + ' (' + a.gz + ')'; }).join(', ') + '. Rob Wealth years or clashes to the day or month pillar raise the odds of forced changes and leakage. Hold more cash and avoid new leverage.', 'annual pillars') : null,
      lossM ? pt('Qi Men: Black Tortoise 玄武, the marker of hidden loss, sits in ' + lossM.palaceName + ' with ' + lossM.door + ' and ' + lossM.star + '. Be most careful with offers arriving from the ' + lossM.palaceName.match(/\((.*)\)/)[1] + ' direction or through the matters of that palace, and verify before funding.', 'hour chart, 玄武 palace') : null,
      pt('This is a reading of tendencies for reflection. It is not financial advice; base investment decisions on your own research and a licensed adviser.', 'note')
    ]);

    // ---- Timing ----
    sec('timing', 'Timing: the years ahead', b.annual.filter(function (a) { return a.year >= nowYear; }).map(function (a) {
      var fav = (st.favourable.indexOf(a.stem.element) >= 0 ? 1 : 0) + (st.favourable.indexOf(a.branch.element) >= 0 ? 1 : 0);
      var rel = a.natalRelations.filter(function (r) { return r.type === 'clash' || r.type === 'combine' || r.type === 'same'; }).map(function (r) { return r.cn + ' ' + r.pillar + ' pillar'; });
      return pt(a.year + ' ' + a.gz + ' (age ' + a.age + '): ' + a.stemTenGod.cn + ' over ' + a.branchTenGod.cn + '. ' + cap(GOD_THEME[a.stemTenGod.cn]) + '. ' +
        ['Elements run against the chart, so keep plans conservative.', 'One of the two elements helps; results are selective.', 'Both elements help; a year to push.'][fav] +
        (rel.length ? ' Activates: ' + rel.join(', ') + '.' : '') + (a.stars.length ? ' Stars: ' + a.stars.join(', ') + '.' : ''), 'annual pillar in luck cycle ' + (a.luckCycle || 'pre-luck'));
    }));

    // ---- Qi Men destiny chart ----
    var selfP = role(q, 'self');
    sec('qimen', 'Qi Men destiny chart', [
      pt('Birth chart is ' + q.label + ' (' + q.basis.termEn + ', ' + q.basis.yuan + ' yuan). Lead star (Zhi Fu) is ' + q.zhiFu.star.cn + ': ' + STAR_NOTE[q.zhiFu.star.cn] + '. Lead door (Zhi Shi) is ' + q.zhiShi.door.cn + ': ' + DOOR_NOTE[q.zhiShi.door.cn] + '. Together they describe the life mandate and the way it is carried out.', 'hour chart header'),
      selfP ? pt('You sit in ' + describePalace(selfP) + ' Overall ' + tend(selfP) + '.', 'day stem on the heaven plate') : null
    ].concat(q.global.map(function (g) { return pt(g.cn + ': ' + g.en + '.', 'whole-chart pattern'); })).concat([
      pt('Void palaces: ' + q.void.palaces.map(function (p) { return q.palaces[p].name.cn + ' ' + p; }).join(', ') + ' (branches ' + q.void.branches.join('') + '). Matters governed by these palaces feel empty or delayed. Horse star in ' + q.palaces[q.horse.palace].name.cn + ' ' + q.horse.palace + ': the direction of movement and travel luck.', 'void and horse')
    ]));

    return S;
  }

  /** Compact signals for a human or AI reader who wants to write their own interpretation. */
  function signals(result, nowYear) {
    var b = result.bazi, w = weights(b);
    return {
      dayMaster: b.dayMaster.cn + ' ' + b.dayMaster.polarity + ' ' + b.dayMaster.element,
      strength: b.strength.level + ' (' + b.strength.supportScore + ')',
      favourable: b.strength.favourable, unfavourable: b.strength.unfavourable,
      groupShare: Object.keys(GROUPS).reduce(function (o, k) { o[k] = Math.round(w[k] / w.total * 100) + '%'; return o; }, {}),
      tenGodWeight: b.tenGodWeight,
      currentLuckCycle: (b.luck.cycles.filter(function (c) { return nowYear >= c.startYear && nowYear <= c.endYear; })[0] || {}).gz || 'pre-luck'
    };
  }

  return { read: read, signals: signals, GOD_THEME: GOD_THEME, STAR_NOTE: STAR_NOTE, DOOR_NOTE: DOOR_NOTE, SPIRIT_NOTE: SPIRIT_NOTE, ELEMENT_USE: ELEMENT_USE };
});
