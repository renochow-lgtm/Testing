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
    var bits = [m.palaceName + ', which holds ' + m.spirit + ', ' + m.star + ' and ' + m.door + ' (' + [SPIRIT_NOTE[m.spirit], STAR_NOTE[m.star], DOOR_NOTE[m.door]].join('; ') + ').'];
    if (m.void) bits.push('The palace is void, so results come late or arrive hollow until the void is filled by timing.');
    if (m.horse) bits.push('The Horse star is here, pointing to movement, travel and fast change.');
    if (m.notes.length) bits.push('Conditions: ' + m.notes.join(', ') + '.');
    return bits.join(' ');
  }
  var role = function (q, r) { return q.destiny.filter(function (m) { return m.role.indexOf(r) === 0; })[0]; };
  var tend = function (m) { return m.rating === 'favourable' ? 'a supportive placement' : m.rating === 'unfavourable' ? 'a demanding placement that needs careful handling' : 'a mixed placement'; };

  var PAL_EL = { 1: 'water', 2: 'earth', 3: 'wood', 4: 'wood', 6: 'metal', 7: 'metal', 8: 'earth', 9: 'fire' };
  var EL = ['wood', 'fire', 'earth', 'metal', 'water'];
  var CATS = ['overall', 'love', 'career', 'wealth', 'investing'];
  var CAT_TITLE = { overall: 'Overall', love: 'Love and relationships', career: 'Career', wealth: 'Wealth', investing: 'Investing' };
  var PILLAR_AREA = { year: 'the wider environment and elders', month: 'career and parents', day: 'self, home and spouse', hour: 'plans, children and team' };
  var GOD_CAREER = {
    比肩: 'Peers and partners shape the year. Build alliances and protect your own lane.', 劫财: 'Rivals are active. Compete on results and keep scope and credit clearly documented.',
    食神: 'A build-and-ship year. Launch products, content and systems; reputation grows from craft.', 伤官: 'A year to challenge the status quo. Strong for innovation and visibility, with friction against bosses and rules.',
    偏财: 'Commercial opportunities and side projects multiply. Good for business development and new markets.', 正财: 'Steady, earned progress. Delivery and reliability are rewarded.',
    七杀: 'A proving-ground year: pressure, competition and sudden demands. Decisive action converts it into authority.', 正官: 'Recognition, promotion and structure. Work within the system and protect your reputation.',
    偏印: 'A strategy and specialisation year. Good for research and repositioning, slower for visible wins.', 正印: 'Backing, mentors and credentials. Consolidate, learn and let sponsors open doors.'
  };
  var GOD_WEALTH = {
    比肩: 'Income is shared or contested. Split terms clearly.', 劫财: 'Leakage risk through friends, partners and impulse. No guarantees or informal loans.',
    食神: 'Output feeds wealth: what you make this year turns into steady income.', 伤官: 'Bold ideas can pay well, with bigger swings. Take profits; do not let confidence set position size.',
    偏财: 'Deal flow and investment opportunity rise, with more variance.', 正财: 'Earned income and savings grow steadily.',
    七杀: 'Money comes with pressure and obligations. Budget for costs you did not plan.', 正官: 'Money follows rank and compliance. Clean books matter.',
    偏印: 'Wealth is quieter. Invest in skills and positioning.', 正印: 'Assets, property and long-hold positions are favoured over trading income.'
  };

  function relation(a, b) {
    var d = ((EL.indexOf(PAL_EL[b]) - EL.indexOf(PAL_EL[a])) % 5 + 5) % 5;
    return ['The two palaces share one element, so the two sides are aligned.', 'Your palace produces it: you give more than you receive here, and effort flows outward.',
      'Your palace controls it: it can be won, with effort.', 'Its palace controls yours: it sets the pace and puts you under pressure.', 'Its palace produces yours: support flows towards you.'][d];
  }
  var blank = function () { return { overall: [], love: [], career: [], wealth: [], investing: [] }; };
  var pt = function (text, basis) { return { text: text, basis: basis }; };
  var push = function (arr, p) { if (p) arr.push(p); };

  // ---- Bazi natal chart ----
  function natal(result, nowYear) {
    var b = result.bazi, male = result.input.gender === 'male';
    var w = weights(b), st = b.strength, dm = b.dayMaster, strong = st.supportScore >= 50;
    var gw = function (n) { return b.tenGodWeight[n] || 0; };
    var ranked = Object.keys(GROUPS).sort(function (a, c) { return w[c] - w[a]; });
    var missing = Object.keys(b.elementCount).filter(function (e) { return b.elementCount[e] === 0; });
    var stemGods = [0, 1, 3].map(function (i) { return b.pillars[i].tenGod.cn; });
    var dayRel = b.interactions.filter(function (x) { return x.between && x.between.indexOf('day') >= 0 && x.type.indexOf('branch') === 0; });
    var cur = b.luck.cycles.filter(function (c) { return nowYear >= c.startYear && nowYear <= c.endYear; })[0];
    var ahead = b.annual.filter(function (a) { return a.year >= nowYear; });
    var yl = function (arr, f) { return arr.map(f || function (a) { return a.year + ' (' + a.gz + ')'; }).join(', '); };
    var M = blank();

    push(M.overall, pt('Day Master: ' + DAY_MASTER[dm.cn], dm.cn + ' day stem, born in ' + b.pillars[1].branch.cn + ' month'));
    push(M.overall, pt('The Day Master reads as ' + st.level + ' (support ' + st.supportScore + ' of 100). ' + (strong ? 'There is enough personal capacity to take on output, wealth and responsibility directly, so the chart benefits from being stretched.' : 'Capacity is spread thin against the demands in the chart, so backing, learning, partners and pacing matter more than raw effort.'), 'weighted five-element score'));
    push(M.overall, pt('Favourable elements: ' + list(st.favourable.map(cap)) + '. Supportive directions: ' + st.favourable.map(function (e) { return ELEMENT_USE[e].dir; }).join('; ') + '. Less helpful: ' + list(st.unfavourable.map(cap)) + '.', 'strength reading'));
    push(M.overall, pt('Dominant structure is ' + GROUPS[ranked[0]].label + ' at ' + Math.round(w[ranked[0]] / w.total * 100) + '% of the chart, then ' + GROUPS[ranked[1]].label + '. This describes someone ' + GROUPS[ranked[0]].trait + '.', 'ten-god weights'));
    if (missing.length) push(M.overall, pt('No ' + list(missing) + ' in the eight characters. The missing element becomes a recurring theme, sought through people, places and timing.', 'element count'));
    if (cur) push(M.overall, pt('Current ten-year cycle ' + cur.gz + ' (' + cur.startYear + ' to ' + cur.endYear + '): ' + cur.stemTenGod.cn + ' on the stem, ' + cur.branchTenGod.cn + ' on the branch. First half: ' + GOD_THEME[cur.stemTenGod.cn] + '. Second half: ' + GOD_THEME[cur.branchTenGod.cn] + '.', 'luck cycle'));

    var spouseGods = male ? ['正财', '偏财'] : ['正官', '七杀'];
    var spouseW = gw(spouseGods[0]) + gw(spouseGods[1]);
    var spouseEl = male ? st.roles.wealth : st.roles.power, sp = b.spousePalace;
    push(M.love, pt('The spouse star is ' + cap(spouseEl) + ' (' + spouseGods.join(' / ') + '). ' + (spouseW === 0 ? 'It does not appear in the natal chart. Relationships arrive through timing and often start later or follow a less conventional route.' : spouseW >= 30 ? 'It is prominent, so relationships are a major life theme and attraction comes easily. The work is in choosing well.' : stemGods.indexOf(spouseGods[0]) < 0 && stemGods.indexOf(spouseGods[1]) < 0 ? 'It sits only in the hidden stems: relationships are private, and tend to mature later.' : 'It is present at a moderate level, a workable base for commitment.'), 'spouse star weight ' + Math.round(spouseW)));
    push(M.love, pt('The spouse palace is ' + sp.branch.cn + ' ' + sp.branch.animal + ', led by ' + sp.mainTenGod.cn + ' ' + sp.mainTenGod.en + '. The partner tends to bring that quality home: ' + GOD_THEME[sp.mainTenGod.cn].split(';')[0] + '.', 'day branch'));
    if (dayRel.length) push(M.love, pt('The spouse palace meets ' + dayRel.map(function (x) { return x.cn + ' with the ' + x.between.filter(function (p) { return p !== 'day'; })[0] + ' pillar'; }).join(', ') + '. ' +
      (dayRel.some(function (x) { return x.type === 'branch-clash'; }) ? 'A clash brings movement at home: relocation, time apart, or a relationship needing deliberate upkeep. ' : '') +
      (dayRel.some(function (x) { return /combine|trine/.test(x.type); }) ? 'A combination ties the partner into family or work life. ' : '') +
      (dayRel.some(function (x) { return /punish|harm/.test(x.type); }) ? 'Punishment or harm asks for patience with unspoken resentment; say things early.' : ''), 'day branch relations'));
    if (male && w.companion >= 30) push(M.love, pt('Companion stars are heavy. For a man this brings competition around partners and money; keep finances and friendships separate from the relationship.', 'companion weight'));
    if (!male && gw('伤官') >= 15) push(M.love, pt('Hurting Officer is strong. High standards press on the husband star, so choose a partner who is secure and respects your independence.', '伤官 weight'));
    var loveYears = ahead.filter(function (a) { return spouseGods.indexOf(a.stemTenGod.cn) >= 0 || a.stars.indexOf('Peach Blossom') >= 0 || a.natalRelations.some(function (r) { return r.pillar === 'day' && (r.type === 'combine' || r.type === 'stem-combine'); }); });
    var loveRisk = ahead.filter(function (a) { return a.natalRelations.some(function (r) { return r.pillar === 'day' && (r.type === 'clash' || r.type === 'same'); }); });
    if (loveYears.length) push(M.love, pt('Relationship windows ahead: ' + yl(loveYears) + '.', 'years bringing the spouse star, Peach Blossom or a combination with the day pillar'));
    if (loveRisk.length) push(M.love, pt('Years that press on the spouse palace: ' + yl(loveRisk) + '. Expect change at home; give it a shared project or move to go into.', 'annual branch clashing or repeating the day branch'));

    var style = {
      power: 'structured organisations, management lines and roles with formal authority.', output: 'building and expressing: product, brand, strategy, founding roles. You need room to create.',
      wealth: 'commercial roles close to revenue: sales, business development, P&L ownership, deal-making.', resource: 'expertise-led and strategy roles, backed by credentials, mentors and institutions.',
      companion: 'partnership and network-driven work where independence beats tight supervision.'
    };
    push(M.career, pt('The chart leans towards ' + style[ranked[0]], GROUPS[ranked[0]].label + ' dominant'));
    push(M.career, w.power === 0 ? pt('No Officer or Seven Killings star appears. Authority is self-built through skills, results and ventures more than through ladders.', 'no 官杀') :
      gw('七杀') > gw('正官') ? pt('Seven Killings outweighs Direct Officer. You do your best work under pressure, in turnarounds and competitive markets. A skill or mentor (Output or Resource) turns the pressure into authority.', '七杀 vs 正官') :
        pt('Direct Officer leads the power stars. Steady advancement, good standing with superiors and rule-based environments suit you.', '正官 vs 七杀'));
    if (gw('七杀') >= 8 && w.resource >= 25) push(M.career, pt('Seven Killings feeds Resource (杀印相生): pressure converts into authority. This is a senior management and turnaround signature.', '七杀 with strong 印'));
    if (gw('伤官') >= 12 && gw('正官') >= 8) push(M.career, pt('Hurting Officer meets Direct Officer: recurring tension with bosses or policy. It eases with a specialist or entrepreneurial mandate.', '伤官见官'));
    push(M.career, pt('Industries aligned with your favourable elements. ' + st.favourable.map(function (e) { return cap(e) + ': ' + ELEMENT_USE[e].fields; }).join('. ') + '.', 'favourable elements'));

    var wealthW = w.wealth, direct = gw('正财'), indirect = gw('偏财');
    push(M.wealth, pt('Wealth element is ' + cap(st.roles.wealth) + '. ' + (wealthW === 0 ? 'No wealth star shows. Money follows skill and output; build earning power first.' :
      strong && wealthW >= 15 ? 'A capable Day Master with visible wealth: you can both earn and hold. Growth comes from taking on more scope.' :
        !strong && wealthW >= 25 ? 'Wealth is heavy against a weaker Day Master: opportunity is plentiful but tiring. Use partners, teams and systems to hold what you earn.' :
          strong ? 'Wealth stars are light against a capable Day Master. Drive is high; create wealth through output and ventures and it will be kept.' : 'Wealth stars are modest. Steady accumulation works better than big swings.'), 'wealth weight ' + Math.round(wealthW) + ', Day Master ' + st.level));
    if (wealthW > 0) push(M.wealth, pt(direct >= indirect ? 'Direct Wealth leads: income is strongest from salary, recurring revenue and businesses you run day to day.' : 'Indirect Wealth leads: income is strongest from deals, commissions, investments and side ventures.', '正财 ' + Math.round(direct) + ' vs 偏财 ' + Math.round(indirect)));
    if (w.output >= 15 && wealthW >= 10) push(M.wealth, pt('Output feeds Wealth (食伤生财): ideas, products and expertise convert into money. The more you ship, the more you earn.', 'output and wealth weights'));
    if (gw('劫财') >= 15) push(M.wealth, pt('Rob Wealth is prominent: money leaks through friends, partners and guarantees. Never stand surety; document every joint venture.', '劫财 weight'));

    var appetite = (indirect >= 12 ? 1 : 0) + (gw('七杀') >= 12 ? 1 : 0) + (gw('伤官') >= 12 ? 1 : 0) + (gw('劫财') >= 12 ? 1 : 0) - (direct >= 15 ? 1 : 0) - (gw('正印') >= 15 ? 1 : 0);
    push(M.investing, pt('Temperament: ' + (appetite >= 2 ? 'a high natural appetite for risk. Protect yourself with position limits, stop-losses and a fixed core you never trade.' : appetite <= -1 ? 'a conservative accumulator. Compounding, dividends, property and index-style holdings fit you better than timing the market.' : 'a balanced appetite. A steady core with a small, capped allocation for higher-risk ideas suits you.'), 'weights of 偏财, 七杀, 伤官, 劫财 against 正财 and 正印'));
    push(M.investing, pt(strong ? 'A capable Day Master can carry direct investment decisions and concentrated positions, provided the diligence is done.' : 'A weaker Day Master does better with diversified or rules-based investing, and should avoid leverage that forces decisions under stress.', 'Day Master ' + st.level));
    if (w.resource >= 25) push(M.investing, pt('Resource stars are strong: long-hold assets such as property and quality franchises match your patience. The risk is over-analysis and missed entry points.', 'resource weight'));
    push(M.investing, pt('Sectors by element. Wealth element ' + cap(st.roles.wealth) + ': ' + ELEMENT_USE[st.roles.wealth].fields + '. Favourable ' + st.favourable.filter(function (e) { return e !== st.roles.wealth; }).map(function (e) { return cap(e) + ': ' + ELEMENT_USE[e].fields; }).join('. ') + '.', 'wealth and favourable elements'));
    var good = ahead.filter(function (a) { return a.favourableCount === 2; });
    var caution = ahead.filter(function (a) { return a.stemTenGod.cn === '劫财' || a.natalRelations.some(function (r) { return r.type === 'clash' && (r.pillar === 'day' || r.pillar === 'month'); }); });
    if (good.length) push(M.investing, pt('Years where both stem and branch are favourable: ' + yl(good) + '. These are the windows to deploy.', 'annual pillars'));
    if (caution.length) push(M.investing, pt('Caution years: ' + yl(caution) + '. Hold more cash and avoid new leverage.', 'Rob Wealth years or clashes to the day or month pillar'));
    return M;
  }

  // ---- One Qi Men chart ----
  function qm(q, male, name) {
    var M = blank();
    var self = role(q, 'self'), harmony = role(q, 'relationships'), partner = role(q, male ? 'wife' : 'husband');
    var career = role(q, 'career'), back = role(q, 'backing'), boss = role(q, 'superiors'), peers = role(q, 'peers');
    var profit = role(q, 'wealth'), capital = role(q, 'capital'), loss = role(q, 'hidden');
    var dir = function (m) { return m.palaceName.match(/\((.*)\)/)[1]; };
    push(M.overall, pt(cap(name) + ' is ' + q.label + '. Lead star ' + q.zhiFu.star.cn + ': ' + STAR_NOTE[q.zhiFu.star.cn] + '. Lead door ' + q.zhiShi.door.cn + ': ' + DOOR_NOTE[q.zhiShi.door.cn] + '.', name + ' header'));
    if (self) push(M.overall, pt('You sit in ' + describePalace(self) + ' Overall ' + tend(self) + '.', name + ', day stem on the heaven plate'));
    q.global.forEach(function (g) { push(M.overall, pt(g.cn + ': ' + g.en + '.', name + ', whole-chart pattern')); });
    push(M.overall, pt('Void palaces: ' + q.void.palaces.map(function (p) { return q.palaces[p].name.cn + ' ' + p; }).join(', ') + '. Matters there feel empty or delayed. Horse star in ' + q.palaces[q.horse.palace].name.cn + ' ' + q.horse.palace + ': the direction of movement.', name + ', void and horse'));
    if (harmony) push(M.love, pt('Six Harmony 六合, the relationship marker, sits in ' + describePalace(harmony) + ' It is ' + tend(harmony) + ' for partnership.', name + ', 六合'));
    if (partner && self) push(M.love, pt('The partner marker ' + (male ? '乙' : '庚') + ' sits in ' + partner.palaceName + ' with ' + partner.door + ', ' + partner.star + ' and ' + partner.spirit + ' (' + tend(partner) + '). ' + (partner.palace === self.palace ? 'You share one palace: closeness and a common direction.' : relation(self.palace, partner.palace)), name + ', partner and self palaces'));
    if (career) push(M.career, pt('The Open Door 开门, the career marker, sits in ' + describePalace(career) + ' Overall ' + tend(career) + '. Openings tend to come from the ' + dir(career) + '.' + (self && career.palace !== self.palace ? ' ' + relation(self.palace, career.palace) : ''), name + ', 开门'));
    if (back) push(M.career, pt('Backing from authority (Chief 值符) lands in ' + back.palaceName + ' with ' + back.door + ': ' + tend(back) + '.' + (back.notes.length ? ' Conditions: ' + back.notes.join(', ') + '.' : ''), name + ', 值符'));
    if (boss && peers) push(M.career, pt('Superiors sit in ' + boss.palaceName + ' (' + boss.rating + '), peers in ' + peers.palaceName + ' (' + peers.rating + ').', name + ', year and month stems'));
    if (profit) push(M.wealth, pt('The Life Door 生门, the profit marker, sits in ' + describePalace(profit) + ' This is ' + tend(profit) + ' for earning.' + (self && profit.palace !== self.palace ? ' ' + relation(self.palace, profit.palace) : ''), name + ', 生门'));
    if (capital) push(M.wealth, pt('Capital (Wu 戊) sits in ' + capital.palaceName + ' with ' + capital.door + ' and ' + capital.spirit + ': ' + tend(capital) + (capital.void ? '. Void capital warns against committing funds you cannot leave idle.' : '.'), name + ', 戊'));
    if (profit) push(M.investing, pt(profit.void ? 'The profit palace is void: returns arrive late or smaller than promised. Favour patience over new commitments.' : profit.rating === 'favourable' ? 'The profit palace is supportive: conditions favour deploying capital with normal diligence.' : profit.rating === 'unfavourable' ? 'The profit palace is under strain: defend capital and avoid forcing returns.' : 'The profit palace is mixed: be selective and size positions modestly.', name + ', 生门 condition'));
    if (loss) push(M.investing, pt('Black Tortoise 玄武, the marker of hidden loss, sits in ' + loss.palaceName + ' with ' + loss.door + ' and ' + loss.star + '. Verify hardest the offers that arrive from the ' + dir(loss) + ' or through the matters of that palace.', name + ', 玄武'));
    return M;
  }

  // ---- One calendar year against the natal chart ----
  function annual(result, f) {
    var b = result.bazi, a = f.pillar, st = b.strength, male = result.input.gender === 'male', strong = st.supportScore >= 50;
    var M = blank();
    var basis = f.year + ' ' + a.gz + ' against the natal chart';
    var rels = a.natalRelations;
    var hit = function (types, pillar) { return rels.some(function (r) { return types.indexOf(r.type) >= 0 && (!pillar || r.pillar === pillar); }); };
    push(M.overall, pt(f.year + ' is ' + a.gz + ', the ' + a.name + ' year (age ' + a.age + '). It brings ' + a.stemTenGod.cn + ' ' + a.stemTenGod.en + ' on the stem and ' + a.branchTenGod.cn + ' ' + a.branchTenGod.en + ' on the branch. Stem theme: ' + GOD_THEME[a.stemTenGod.cn] + '.', basis));
    push(M.overall, pt(['Neither element of the year is favourable to your chart. Keep plans conservative and protect energy.', 'One of the year\'s two elements is favourable. Results are selective: push where the helpful element applies.', 'Both elements of the year are favourable. This is a year to push.'][a.favourableCount], 'year elements against favourable elements'));
    var groups = {};
    rels.forEach(function (r) { (groups[r.pillar] = groups[r.pillar] || []).push(r.cn); });
    Object.keys(groups).forEach(function (p) { push(M.overall, pt('The year meets your ' + p + ' pillar (' + groups[p].join(', ') + '), which governs ' + PILLAR_AREA[p] + '. ' + (hit(['clash'], p) ? 'A clash forces change there.' : hit(['same'], p) ? 'A repeat (伏吟) brings the same issue back for a decision.' : hit(['combine', 'stem-combine', 'half-trine'], p) ? 'A combination pulls that area closer and ties up attention.' : 'Expect friction that needs patience.'), basis)); });
    if (a.luckCycle) push(M.overall, pt('The year sits inside the ' + a.luckCycle + ' ten-year cycle, which sets the background.', 'luck cycle'));
    if (a.stars.length) push(M.overall, pt('Stars active this year: ' + a.stars.join(', ') + '.', 'annual branch'));

    var spouseGods = male ? ['正财', '偏财'] : ['正官', '七杀'];
    var starIn = spouseGods.indexOf(a.stemTenGod.cn) >= 0 || spouseGods.indexOf(a.branchTenGod.cn) >= 0;
    push(M.love, pt(starIn ? 'The spouse star arrives this year. Singles meet serious prospects; couples face a commitment decision.' : 'The spouse star is not carried by this year, so relationships follow the tone you set.', basis));
    if (a.stars.indexOf('Peach Blossom') >= 0) push(M.love, pt('Peach Blossom is active: attraction and social visibility rise. Good for meeting people; committed couples keep boundaries clear.', 'annual branch'));
    if (hit(['clash'], 'day')) push(M.love, pt('The year clashes your spouse palace: change at home, travel or time apart. Plan a shared move or project.', basis));
    else if (hit(['same'], 'day')) push(M.love, pt('The year repeats your spouse palace (伏吟): an old issue at home returns and wants resolving.', basis));
    else if (hit(['combine', 'stem-combine'], 'day')) push(M.love, pt('The year combines with your day pillar: closeness and commitment are favoured.', basis));

    push(M.career, pt(GOD_CAREER[a.stemTenGod.cn] + ' In the second half the branch takes over: ' + GOD_CAREER[a.branchTenGod.cn], 'annual ten gods'));
    if (hit(['clash'], 'month')) push(M.career, pt('The year clashes your month pillar, the career palace: expect a change of role, reporting line or workplace. Steer it; do not wait for it.', basis));
    else if (hit(['combine', 'stem-combine', 'half-trine'], 'month')) push(M.career, pt('The year combines with your month pillar: alliances and sponsors form around your work.', basis));
    if (a.stars.indexOf('Nobleman') >= 0) push(M.career, pt('A Nobleman star is active: help arrives from senior people. Ask for it.', 'annual branch'));
    if (a.stars.indexOf('Travelling Horse') >= 0) push(M.career, pt('The Travelling Horse is active: travel, relocation or a new market.', 'annual branch'));

    push(M.wealth, pt(GOD_WEALTH[a.stemTenGod.cn] + ' Later in the year: ' + GOD_WEALTH[a.branchTenGod.cn], 'annual ten gods'));
    var wealthIn = ['正财', '偏财'].indexOf(a.stemTenGod.cn) >= 0 || ['正财', '偏财'].indexOf(a.branchTenGod.cn) >= 0;
    if (wealthIn) push(M.wealth, pt(strong ? 'A wealth star lands on a chart that can carry it: a year to grow income.' : 'A wealth star lands on a chart with limited capacity: opportunity rises and so does strain. Scale commitments to what you can hold calmly.', 'wealth star against Day Master strength'));
    if (a.stars.indexOf('Void') >= 0) push(M.wealth, pt('The year branch is void for your day pillar: some gains look bigger on paper than they turn out. Bank what is real.', 'day void'));

    var danger = a.stemTenGod.cn === '劫财' || hit(['clash'], 'day') || hit(['clash'], 'month');
    push(M.investing, pt(a.favourableCount === 2 && !danger ? 'Stance: deploy. Elements support you and no major pillar is under attack.' : danger && a.favourableCount === 0 ? 'Stance: defend. Hold cash, cut leverage and delay new commitments.' : danger ? 'Stance: selective. The year carries a clash or Rob Wealth, so no new leverage, and stage entries.' : 'Stance: selective. Add to quality on your own schedule.', 'favourable elements and clashes'));
    push(M.investing, pt('Sectors matching the year\'s helpful energy: ' + [a.stem.element, a.branch.element].filter(function (e, i, arr) { return st.favourable.indexOf(e) >= 0 && arr.indexOf(e) === i; }).map(function (e) { return cap(e) + ' (' + ELEMENT_USE[e].fields + ')'; }).join('; ') || 'none stand out; stay with your core holdings', 'year elements'));
    return M;
  }

  // ---- Star ratings ----
  var RATING_WORD = { 1: 'Difficult', 2: 'Demanding', 3: 'Steady', 4: 'Strong', 5: 'Excellent' };
  function qmScore(q, roles) {
    var ms = roles.map(function (r) { return role(q, r); }).filter(Boolean);
    if (!ms.length) return 0;
    return ms.reduce(function (t, m) { return t + (m.rating === 'favourable' ? 1 : m.rating === 'unfavourable' ? -1 : 0) - (m.void ? 0.5 : 0); }, 0) / ms.length;
  }
  /** 1 to 5 stars for each area of one scope, from the same chart features the reading uses. */
  function ratings(result, scope, nowYear) {
    var b = result.bazi, st = b.strength, male = result.input.gender === 'male', strong = st.supportScore >= 50;
    var q = scope === 'forecast' ? result.forecast.qimen : result.qimen[scope];
    var w = weights(b), gw = function (n) { return b.tenGodWeight[n] || 0; };
    var Q = { overall: qmScore(q, ['self']), love: qmScore(q, ['relationships', male ? 'wife' : 'husband']), career: qmScore(q, ['career', 'backing']), wealth: qmScore(q, ['wealth', 'capital']), investing: qmScore(q, ['wealth']) };
    var S = {}, spouseGods = male ? ['正财', '偏财'] : ['正官', '七杀'];
    var stemGods = [0, 1, 3].map(function (i) { return b.pillars[i].tenGod.cn; });
    var officerClash = function (g) { return g === '伤官' && stemGods.indexOf('正官') >= 0; };
    if (scope === 'day' || scope === 'year') {
      CATS.forEach(function (c) { S[c] = 3 + 1.5 * Q[c]; });
    } else if (scope === 'forecast') {
      var a = result.forecast.pillar, base = a.favourableCount - 1, rels = a.natalRelations;
      var hit = function (types, pillar) { return rels.some(function (r) { return types.indexOf(r.type) >= 0 && r.pillar === pillar; }); };
      var has = function (gods) { return gods.indexOf(a.stemTenGod.cn) >= 0 || gods.indexOf(a.branchTenGod.cn) >= 0; };
      var isVoid = a.stars.indexOf('Void') >= 0, danger = a.stemTenGod.cn === '劫财' || hit(['clash'], 'day') || hit(['clash'], 'month');
      S.overall = 3 + base - (hit(['clash'], 'day') ? 0.5 : 0) - (hit(['clash'], 'month') ? 0.5 : 0) + 0.5 * Q.overall;
      S.career = 3 + base + (a.stars.indexOf('Nobleman') >= 0 ? 0.5 : 0) - (hit(['clash'], 'month') ? 0.5 : 0) - (officerClash(a.stemTenGod.cn) ? 0.5 : 0) + 0.5 * Q.career;
      S.wealth = 3 + base + (has(['正财', '偏财']) ? (strong ? 0.5 : 0) : 0) - (a.stemTenGod.cn === '劫财' ? 1 : 0) - (isVoid ? 0.5 : 0) + 0.5 * Q.wealth;
      S.love = 3 + (has(spouseGods) ? 0.5 : 0) + (a.stars.indexOf('Peach Blossom') >= 0 ? 0.5 : 0) + (hit(['combine', 'stem-combine'], 'day') ? 0.5 : 0) - (hit(['clash'], 'day') ? 1 : 0) - (hit(['same'], 'day') ? 0.5 : 0) - (isVoid ? 0.5 : 0) + 0.5 * Q.love;
      S.investing = 3 + 0.5 * base - (danger ? 1 : 0) - (a.stemTenGod.cn === '伤官' ? 0.25 : 0) + 0.5 * Q.investing;
    } else {
      var cur = b.luck.cycles.filter(function (c) { return nowYear >= c.startYear && nowYear <= c.endYear; })[0];
      var cyc = cur ? (st.favourable.indexOf(cur.stem.element) >= 0 ? 0.5 : -0.5) + (st.favourable.indexOf(cur.branch.element) >= 0 ? 0.5 : -0.5) : 0;
      var dayRel = b.interactions.filter(function (x) { return x.between && x.between.indexOf('day') >= 0 && x.type.indexOf('branch') === 0; });
      var spouseW = gw(spouseGods[0]) + gw(spouseGods[1]), wealthW = w.wealth;
      var appetite = (gw('偏财') >= 12 ? 1 : 0) + (gw('七杀') >= 12 ? 1 : 0) + (gw('伤官') >= 12 ? 1 : 0) + (gw('劫财') >= 12 ? 1 : 0);
      // Lifetime ratings are deliberately strict: a point is earned only by a clear feature, and half-measures score nothing.
      var onStem = stemGods.indexOf(spouseGods[0]) >= 0 || stemGods.indexOf(spouseGods[1]) >= 0;
      var spouseVoid = b.pillars.some(function (p) { return b.dayVoid.indexOf(p.branch.cn) >= 0 && p.hidden.some(function (h) { return spouseGods.indexOf(h.tenGod.cn) >= 0; }); });
      S.love = 3 + (spouseW === 0 ? -0.5 : spouseW > 30 ? 0 : onStem ? 0.5 : 0) - (spouseVoid ? 0.5 : 0) +
        (dayRel.some(function (x) { return x.type === 'branch-clash'; }) ? -0.5 : 0) + (dayRel.some(function (x) { return x.type === 'branch-combine'; }) ? 0.5 : 0) -
        (dayRel.some(function (x) { return /punish|harm/.test(x.type); }) ? 0.5 : 0) + 0.5 * Q.love;
      S.career = 3 + (w.power > 0 && (w.resource >= 15 || w.output >= 15) ? 0.5 : 0) + (gw('七杀') >= 8 && w.resource >= 25 ? 0.5 : 0) - (w.power === 0 ? 0.5 : 0) - (gw('伤官') >= 12 && gw('正官') >= 8 ? 0.5 : 0) + 0.5 * Q.career;
      S.wealth = 3 + (wealthW === 0 ? -0.5 : strong ? (wealthW >= 15 ? 1 : wealthW >= 10 ? 0.5 : 0) : wealthW >= 25 ? -0.5 : 0) + (w.output >= 15 && wealthW >= 10 ? 0.5 : 0) - (gw('劫财') >= 15 ? 0.5 : 0) + 0.5 * Q.wealth;
      S.investing = 3 + (strong ? 0.25 : -0.25) + (w.resource >= 25 ? 0.25 : 0) - (wealthW < 10 ? 0.25 : 0) - (appetite >= 2 ? 0.5 : 0) - (gw('劫财') >= 12 ? 0.5 : 0) + 0.5 * Q.investing;
      var own = 3 + (st.supportScore >= 40 && st.supportScore <= 60 ? 0.5 : st.supportScore < 25 || st.supportScore > 75 ? -0.5 : 0) + 0.5 * cyc + 0.5 * Q.overall;
      S.overall = 0.5 * own + 0.5 * (S.love + S.career + S.wealth + S.investing) / 4; // overall cannot outrun the four areas
    }
    var out = {};
    CATS.forEach(function (c) { var n = Math.max(1, Math.min(5, Math.round(S[c] + 1e-9))); out[c] = { stars: n, word: RATING_WORD[n] }; });
    return out;
  }

  var SCOPES = {
    hour: { title: 'Hour chart', note: 'Your destiny chart. The lifelong pattern from Bazi, with the birth-hour Qi Men chart for direction and people.' },
    day: { title: 'Day chart', note: 'Your own conduct, marriage and close circle, from the Qi Men chart of your birth day.' },
    year: { title: 'Year chart', note: 'Family background and the environment you were born into, from the Qi Men chart of your birth year.' },
    forecast: { title: 'Forecast year', note: 'One calendar year: its Bazi pillar against your chart, and its Qi Men chart read from your position.' }
  };

  /** Reading for one scope: {overall, love, career, wealth, investing}, each a list of points. */
  function matrix(result, scope, nowYear) {
    var male = result.input.gender === 'male';
    var merge = function (a, b) { var o = blank(); CATS.forEach(function (c) { o[c] = a[c].concat(b[c]); }); return o; };
    if (scope === 'hour') return merge(natal(result, nowYear), qm(result.qimen.hour, male, 'hour chart'));
    if (scope === 'day') return qm(result.qimen.day, male, 'day chart');
    if (scope === 'year') return qm(result.qimen.year, male, 'year chart');
    var M = merge(annual(result, result.forecast), qm(result.forecast.qimen, male, result.forecast.year + ' Qi Men chart'));
    M.investing.push(pt('This is a reading of tendencies for reflection. It is not financial advice.', 'note'));
    return M;
  }

  function timing(result, nowYear) {
    var st = result.bazi.strength;
    return result.bazi.annual.filter(function (a) { return a.year >= nowYear; }).map(function (a) {
      var rel = a.natalRelations.filter(function (r) { return r.type === 'clash' || r.type === 'combine' || r.type === 'same'; }).map(function (r) { return r.cn + ' ' + r.pillar; });
      return pt(a.year + ' ' + a.gz + ' ' + a.name + ' (age ' + a.age + '): ' + a.stemTenGod.cn + ' over ' + a.branchTenGod.cn + '. ' + ['Keep plans conservative.', 'Selective results.', 'A year to push.'][a.favourableCount] + (rel.length ? ' Activates ' + rel.join(', ') + '.' : '') + (a.stars.length ? ' Stars: ' + a.stars.join(', ') + '.' : ''), 'annual pillar in cycle ' + (a.luckCycle || 'pre-luck'));
    });
  }

  /** Prompt for an AI-written reading of one scope. Holds chart data only: no name, no birth date. */
  function aiPrompt(result, scope, nowYear) {
    var b = result.bazi, f = result.forecast;
    var q = scope === 'forecast' ? f.qimen : result.qimen[scope];
    var M = matrix(result, scope, nowYear);
    var data = {
      scope: scope === 'forecast' ? 'Forecast for ' + f.year + ' ' + f.gz + ' ' + f.name : SCOPES[scope].title + ': ' + SCOPES[scope].note,
      person: { gender: result.input.gender, pillars: b.pillars.map(function (p) { return p.pillar + ' ' + p.gz + ' (' + p.tenGod.cn + ')'; }), signals: signals(result, nowYear), relations: b.interactions.map(function (x) { return x.chars + ' ' + x.cn; }), stars: b.stars.map(function (s) { return s.cn + ' ' + s.pillar; }) },
      qimen: { label: q.label, lead: q.lead, zhiFu: q.zhiFu.star.cn, zhiShi: q.zhiShi.door.cn, patterns: q.global.map(function (g) { return g.cn; }), voidPalaces: q.void.palaces, referencePoints: q.destiny.map(function (m) { return { area: m.role, palace: m.palaceName, spirit: m.spirit, star: m.star, door: m.door, heaven: m.heaven, earth: m.earth, void: m.void, horse: m.horse, conditions: m.notes, tendency: m.rating }; }) },
      annualPillar: scope === 'forecast' ? { year: f.year, pillar: f.gz, stem: f.pillar.stemTenGod.cn, branch: f.pillar.branchTenGod.cn, meetsNatal: f.pillar.natalRelations.map(function (r) { return r.cn + ' ' + r.pillar; }), stars: f.pillar.stars, favourableElementsInYear: f.pillar.favourableCount, luckCycle: f.pillar.luckCycle } : undefined,
      ratings: CATS.reduce(function (o, c) { o[c] = ratings(result, scope, nowYear)[c].stars + ' of 5'; return o; }, {}),
      baseline: CATS.reduce(function (o, c) { o[c] = M[c].map(function (p) { return p.text; }); return o; }, {})
    };
    return 'You are a Chinese metaphysics consultant (Bazi and Qi Men Dun Jia) explaining a chart to an intelligent friend who has never studied the subject. ' +
      'The chart below was computed by software and is correct: do not recalculate it. The "ratings" are star ratings already shown to the reader for each area: keep the tone of each area consistent with its rating. ' +
      'The "baseline" lists rule-based observations in technical language; weigh them against each other, resolve contradictions, decide which factor matters most, and then translate the result into everyday language. ' +
      (scope === 'forecast' ? 'Focus on what this specific year brings for this person. ' : scope === 'hour' ? 'This is the lifelong reading of the person. ' : 'Keep to what this chart covers, and relate it back to the person\'s nature where it sharpens the point. ') +
      'HOW TO WRITE: plain, everyday English, as you would speak it. Say what it means in real life first: how it feels, what tends to happen, what to do. Short sentences. Use everyday comparisons where they help (for example "like a tree in winter that needs sunlight"). ' +
      'Do not use Chinese characters, pinyin, or technical terms such as Day Master, Ten Gods, Hurting Officer, Seven Killings, Resource, stems, branches, palaces, doors, stars, deities or formation names in "headline", "reading" or "actions". Describe the effect instead: say "a pull towards speaking your mind and challenging the rules" and not "Hurting Officer". The five elements (Wood, Fire, Earth, Metal, Water) and animal years may be named. ' +
      'Put the technical basis only in "why": one short sentence that names the one or two chart features behind the reading, each with a few plain words of explanation in brackets. ' +
      'RULES: describe tendencies, never certainties. No predictions of death, illness or disaster. For investing, cover temperament, suitable styles, broad sectors and timing only; never name securities, give price targets or say buy or sell. Do not tell the person to leave or marry anyone. No markdown.\n\n' +
      'Reply with only a JSON object with exactly these keys: overall, love, career, wealth, investing. Each value is an object {"headline": one plain sentence with the conclusion, "reading": 90 to 140 words, "actions": array of exactly 3 short practical actions, "why": one sentence}.\n\nCHART DATA:\n' + JSON.stringify(data);
  }

  // ---- Coach view: direct, action-first advice ----
  var COACH = {
    companion: { mode: 'You back yourself', strength: 'You trust your own judgement, hold your ground and keep going when others quit.', blind: 'You can turn every room into a contest and find it hard to ask for help or share credit.', grow: 'Build alliances on purpose. Nobody scales alone, and you tend to try.', q: 'Who would move faster if you gave them the credit?' },
    output: { mode: 'You create and express', strength: 'Ideas, content and solutions come out of you easily. You improve whatever you touch.', blind: 'You start more than you finish, and your honesty can land as criticism.', grow: 'Put your ideas where people can see them. Work nobody sees earns nothing.', q: 'Which unfinished idea would matter most if you shipped it this quarter?' },
    wealth: { mode: 'You spot and close opportunities', strength: 'You see where the value is, act on it and judge things by results.', blind: 'You can chase too many deals at once and measure everything, people included, by return.', grow: 'Learn to ask for the money. Value you do not price is value you give away.', q: 'Which one opportunity deserves the attention you are spreading across five?' },
    power: { mode: 'You carry responsibility', strength: 'You are disciplined, dependable under pressure and trusted with authority.', blind: 'You can be hard on yourself, rigid about rules and slow to rest.', grow: 'Take a role with real accountability. You grow when something depends on you.', q: 'Which standard are you holding that nobody asked you to hold?' },
    resource: { mode: 'You learn first, then act', strength: 'You think deeply, absorb knowledge fast and people trust your judgement.', blind: 'You can keep preparing when it is time to move, and wait for certainty that never comes.', grow: 'Invest in learning and find a mentor. You have been running on instinct alone.', q: 'What do you already know enough about to act on this week?' }
  };
  var COACH_YEAR = {
    '比肩': ['a year to back yourself', 'Take the independent path you have been postponing.', 'Do not split money or credit on a handshake.'],
    '劫财': ['a year of rivals and shared spoils', 'Compete on your strengths and choose partners in writing.', 'Do not lend, guarantee or go halves on impulse.'],
    '食神': ['a year to enjoy the work and build steadily', 'Create one thing you are proud of and let it compound.', 'Do not coast. Comfort is this year\'s trap.'],
    '伤官': ['a year to be seen and to challenge the old way', 'Launch, publish, pitch. Put your ideas in front of people.', 'Do not pick fights with the people who sign off your work.'],
    '偏财': ['a year of deals and side opportunities', 'Say yes to the meeting. Opportunities come through people.', 'Do not bet more than you can lose because one deal went well.'],
    '正财': ['a year of steady, earned money', 'Turn effort into contracts, salary and recurring income.', 'Do not look for shortcuts. This year pays for consistency.'],
    '七杀': ['a year of pressure that makes you sharper', 'Take the hard assignment. It is the one that promotes you.', 'Do not carry it alone or let stress set your tone at home.'],
    '正官': ['a year of recognition through the proper channel', 'Go for the title, the mandate, the formal role.', 'Do not bend the rules. Reputation is the asset this year.'],
    '偏印': ['a year to rethink and specialise', 'Study something unusual that sets you apart.', 'Do not withdraw. Share your thinking before it is perfect.'],
    '正印': ['a year of support, learning and reputation', 'Ask mentors for help and collect the credential.', 'Do not wait to be invited. Support comes to those who ask.']
  };
  var COACH_STOP = { companion: 'Stop doing everything yourself. Delegate one thing this month that you believe only you can do.', output: 'Stop starting new things until the current one is finished and out of the door.', wealth: 'Stop chasing every opening. Pick the best one and say no to the rest.', power: 'Stop treating rest as a reward. Schedule it like a meeting.', resource: 'Stop researching past the point of decision. Set a deadline and move at 70% certainty.' };
  var MONTHS = [['Feb', '寅', 'wood'], ['Mar', '卯', 'wood'], ['Apr', '辰', 'earth'], ['May', '巳', 'fire'], ['Jun', '午', 'fire'], ['Jul', '未', 'earth'], ['Aug', '申', 'metal'], ['Sep', '酉', 'metal'], ['Oct', '戌', 'earth'], ['Nov', '亥', 'water'], ['Dec', '子', 'water'], ['Jan', '丑', 'earth']];
  var CLASH = { '子': '午', '午': '子', '丑': '未', '未': '丑', '寅': '申', '申': '寅', '卯': '酉', '酉': '卯', '辰': '戌', '戌': '辰', '巳': '亥', '亥': '巳' };
  var DIR = { N: 'North', NE: 'North-East', E: 'East', SE: 'South-East', S: 'South', SW: 'South-West', W: 'West', NW: 'North-West' };

  /** Coach view for one scope: theme, strengths, blind spots, start, stop, timing and questions. */
  function coach(result, scope, nowYear) {
    var b = result.bazi, st = b.strength, w = weights(b), f = result.forecast;
    var q = scope === 'forecast' ? f.qimen : result.qimen[scope];
    var keys = ['companion', 'output', 'wealth', 'power', 'resource'].sort(function (x, y) { return w[y] - w[x]; });
    var top = COACH[keys[0]], second = COACH[keys[1]], low = COACH[keys[4]];
    var fav = st.favourable[0], R = ratings(result, scope, nowYear);
    var best = CATS.slice(1).sort(function (x, y) { return R[y].stars - R[x].stars; })[0], worst = CATS.slice(1).sort(function (x, y) { return R[x].stars - R[y].stars; })[0];
    var out = { mode: top.mode, strengths: [top.strength, second.strength], blind: [top.blind, second.blind], start: [], stop: [], timing: [], questions: [top.q, low.q] };
    var sectors = Object.keys(q.palaces).map(function (k) { return q.palaces[k]; }).filter(function (p) { return p && p.palace !== 5 && p.door && p.door.nature === 'auspicious' && p.rating !== 'unfavourable'; }).map(function (p) { return DIR[p.name.dir] + ' (' + p.door.en + ' Door)'; });
    if (scope === 'forecast') {
      var a = f.pillar, y = COACH_YEAR[a.stemTenGod.cn];
      out.theme = f.year + ' is ' + y[0] + '. Your strongest area is ' + CAT_TITLE[best].toLowerCase() + ' (' + R[best].stars + '/5); the one that needs deliberate work is ' + CAT_TITLE[worst].toLowerCase() + ' (' + R[worst].stars + '/5).';
      out.start.push(y[1]); out.stop.push(y[2]);
      var natalBr = b.pillars.map(function (p) { return p.branch.cn; });
      var push = MONTHS.filter(function (m) { return st.favourable.indexOf(m[2]) >= 0 && natalBr.indexOf(CLASH[m[1]]) < 0; }).map(function (m) { return m[0]; });
      var guard = MONTHS.filter(function (m) { return natalBr.indexOf(CLASH[m[1]]) >= 0 || m[1] === CLASH[a.branch.cn]; }).map(function (m) { return m[0]; });
      if (push.length) out.timing.push('Months to push (launch, pitch, negotiate): ' + push.join(', ') + '.');
      if (guard.length) out.timing.push('Months to protect (review, rest, avoid big commitments): ' + guard.join(', ') + '.');
      if (a.stars.indexOf('Nobleman') >= 0) out.start.push('Ask for help. This year has helpful people in it, but only if you ask.');
      if (a.stars.indexOf('Void') >= 0) out.stop.push('Stop counting gains before they are confirmed. Get it in writing.');
    } else {
      out.theme = top.mode + '. That is how you win. Your growth edge is the opposite muscle: ' + low.grow.charAt(0).toLowerCase() + low.grow.slice(1);
      out.start.push(low.grow);
      out.stop.push(COACH_STOP[keys[0]]);
      if (scope === 'hour') {
        var cur = b.luck.cycles.filter(function (c) { return nowYear >= c.startYear && nowYear <= c.endYear; })[0];
        if (cur) out.timing.push('You are in the ' + cur.startYear + ' to ' + cur.endYear + ' ten-year cycle. ' + cap(COACH_YEAR[cur.stemTenGod.cn][0].replace('a year', 'a decade')) + ': ' + COACH_YEAR[cur.stemTenGod.cn][1]);
      }
    }
    out.start.push('Feed your ' + fav + ' element: spend more time on ' + ELEMENT_USE[fav].fields.split(', ').slice(0, 3).join(', ') + '-type activity, and favour the ' + ELEMENT_USE[fav].dir + ' sector.');
    out.stop.push(st.supportScore >= 50 ? 'Stop waiting for permission. Your chart has enough strength: it needs output, not more input.' : 'Stop taking on more than you can carry. Build support first, then stretch.');
    if (sectors.length) out.timing.push('For important talks and decisions in this chart, the supportive directions are ' + sectors.slice(0, 3).join(', ') + '.');
    out.questions.push(scope === 'forecast' ? 'On 31 December ' + f.year + ', what one result would make this year a win?' : 'What would you attempt if you trusted your strengths fully?');
    return out;
  }

  function coachPrompt(result, scope, nowYear) {
    var b = result.bazi, f = result.forecast, C = coach(result, scope, nowYear), M = matrix(result, scope, nowYear);
    var data = {
      scope: scope === 'forecast' ? 'Year ' + f.year + ' ' + f.name : SCOPES[scope].title,
      gender: result.input.gender, signals: signals(result, nowYear),
      annualPillar: scope === 'forecast' ? { stem: f.pillar.stemTenGod.en, branch: f.pillar.branchTenGod.en, meetsNatal: f.pillar.natalRelations.map(function (r) { return r.type + ' with ' + r.pillar + ' pillar'; }), stars: f.pillar.stars } : undefined,
      ratings: CATS.reduce(function (o, c) { o[c] = ratings(result, scope, nowYear)[c].stars + ' of 5'; return o; }, {}),
      ruleBasedCoachNotes: C,
      observations: CATS.reduce(function (o, c) { o[c] = M[c].map(function (p) { return p.text; }); return o; }, {})
    };
    return 'You are a Chinese metaphysics coach in the modern, practical tradition: energetic, direct and action-first. Your philosophy: the chart is a map of potential, not a sentence; destiny is roughly a third chart, a third environment and a third action, and action is the part the person controls. You do not flatter and you do not frighten. You name the strength, name the blind spot plainly, and turn both into something to do this week. ' +
      'The chart data below was computed by software and is correct. Write in your own words; do not quote or imitate any named teacher or book. ' +
      'STYLE: speak to "you". Short, punchy sentences. Plain everyday English with no Chinese characters, pinyin or technical terms (no Day Master, Ten Gods, Hurting Officer, palaces, doors and so on); the five elements and animal years may be named. Every point must be specific to this chart, not generic self-help. ' +
      'RULES: tendencies, never certainties. No predictions of death, illness or disaster. Never name securities or say buy or sell. Do not tell the person to leave or marry anyone. No markdown.\n\n' +
      'Reply with only a JSON object: {"theme": one bold sentence that sums up the coaching message, "pep": 60 to 90 words of straight talk, "strengths": array of 3 short sentences, "blindspots": array of 3 short sentences, "start": array of 3 actions to start, "stop": array of 3 things to stop, "timing": array of 1 to 3 sentences on when to push and when to hold back, "questions": array of 3 reflective coaching questions}.\n\nCHART DATA:\n' + JSON.stringify(data);
  }

  /** Flat section list, kept for the command-line report. */
  function read(result, nowYear) {
    var out = [];
    ['hour', 'day', 'year', 'forecast'].forEach(function (scope) {
      var M = matrix(result, scope, nowYear);
      var t = scope === 'forecast' ? result.forecast.year + ' ' + result.forecast.gz + ' ' + result.forecast.name : SCOPES[scope].title;
      var R = ratings(result, scope, nowYear);
      CATS.forEach(function (c) { out.push({ id: scope + '-' + c, scope: scope, title: t + ': ' + CAT_TITLE[c] + ' (' + R[c].stars + '/5 ' + R[c].word + ')', points: M[c] }); });
    });
    out.push({ id: 'timing', scope: 'hour', title: 'Timing: the years ahead', points: timing(result, nowYear) });
    return out;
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

  return { read: read, matrix: matrix, ratings: ratings, coach: coach, coachPrompt: coachPrompt, timing: timing, aiPrompt: aiPrompt, CATS: CATS, CAT_TITLE: CAT_TITLE, SCOPES: SCOPES, signals: signals, GOD_THEME: GOD_THEME, STAR_NOTE: STAR_NOTE, DOOR_NOTE: DOOR_NOTE, SPIRIT_NOTE: SPIRIT_NOTE, ELEMENT_USE: ELEMENT_USE };
});
