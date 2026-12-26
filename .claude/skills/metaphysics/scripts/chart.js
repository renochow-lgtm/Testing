#!/usr/bin/env node
/*
 * Compute Bazi and Qi Men Dun Jia charts from a birth date and time.
 *
 *   node chart.js --date 1988-08-08 --time 08:08 --city Singapore --gender male
 *   node chart.js --date 1975-06-22 --time 08:05 --lon 103.82 --tz 7.5 --gender female --format json
 *   node chart.js --date 1988-08-08 --time 08:08 --city Singapore --gender male --html report.html
 *
 * Options
 *   --date YYYY-MM-DD     birth date (required)
 *   --time HH:MM          birth clock time, 24h (required)
 *   --gender male|female  sets luck-cycle direction (required)
 *   --city NAME           birthplace from the built-in list (see --cities)
 *   --lon DEG --tz TZ     use instead of --city: longitude (east +) and IANA zone or UTC offset in hours
 *   --name TEXT           label for the report
 *   --true-solar          plot on true solar time. Default is clock time, which matches Joey Yap charts
 *   --forecast YYYY       year to forecast: its Bazi pillar and its Qi Men chart (default: the current year)
 *   --year YYYY           "current year" for luck and annual analysis (default: this year)
 *   --format md|json      output to stdout (default md)
 *   --html FILE           also write a self-contained visual report (charts drawn as SVG)
 *   --cities              list built-in birthplaces
 */
'use strict';
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', 'app');
const M = require(path.join(APP, 'core.js'));
const R = require(path.join(APP, 'render.js'));
const I = require(path.join(APP, 'interpret.js'));

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2);
  if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[k] = argv[++i]; else args[k] = true;
}
const fail = (m) => { console.error('Error: ' + m + '\nRun with --help for usage.'); process.exit(1); };

if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\n?/, '').replace(/^ \* ?/gm, '')); process.exit(0); }
if (args.cities) { console.log(M.cities.map((c) => `${c.name}, ${c.country}  (${c.tz}, lon ${c.lon})`).join('\n')); process.exit(0); }
if (!args.date || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(args.date)) fail('--date YYYY-MM-DD is required.');
if (!args.time || !/^\d{1,2}:\d{2}$/.test(args.time)) fail('--time HH:MM is required.');

const [year, month, day] = args.date.split('-').map(Number);
const [hour, minute] = args.time.split(':').map(Number);
const nowYear = args.year ? +args.year : new Date().getFullYear();
const input = { year, month, day, hour, minute, gender: args.gender, name: args.name, trueSolar: !!args['true-solar'], nowYear, forecastYear: args.forecast ? +args.forecast : nowYear };
if (args.city) input.city = args.city;
if (args.lon != null) input.lon = +args.lon;
if (args.tz != null) input.tz = args.tz;

let result;
try { result = M.compute(input); } catch (e) { fail(e.message); }
const reading = I.read(result, nowYear);

if (args.html) {
  // Inline every file so the report opens anywhere as a single page.
  let html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  html = html.replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + fs.readFileSync(path.join(APP, 'style.css'), 'utf8') + '</style>');
  const utc = result.time.utcOffsetHours;
  const known = M.cities.find((c) => result.time.place.startsWith(c.name + ','));
  const preset = { name: args.name || '', date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, gender: args.gender, trueSolar: input.trueSolar, forecastYear: input.forecastYear, city: known ? known.name : null, lon: result.time.longitude, utc, nowYear };
  html = html.replace(/<script src="([\w.]+)"><\/script>/g, (m, f) => (f === 'app.js' ? '<script>window.META_PRESET=' + JSON.stringify(preset).replace(/</g, '\\u003c') + ';</script>\n' : '') + '<script>\n' + fs.readFileSync(path.join(APP, f), 'utf8') + '\n</script>');
  fs.writeFileSync(args.html, html);
  console.error('Wrote ' + path.resolve(args.html));
}

if (args.format === 'json') {
  const strip = (q) => { const o = Object.assign({}, q); delete o.locate; return o; };
  const out = {
    input: result.input, time: result.time, warnings: result.warnings,
    bazi: Object.assign({}, result.bazi, { _gz: undefined, _lunarA: undefined }),
    forecast: Object.assign({}, result.forecast, { qimen: strip(result.forecast.qimen) }),
    qimen: { hour: strip(result.qimen.hour), day: strip(result.qimen.day), year: strip(result.qimen.year) },
    signals: I.signals(result, nowYear), reading
  };
  console.log(JSON.stringify(out, null, 1));
} else {
  const b = result.bazi, t = result.time, L = [];
  L.push(`# ${result.input.name || 'Birth chart'} (${result.input.gender}, ${t.place})`);
  L.push(`Clock ${t.clock} (UTC${t.utcOffsetHours >= 0 ? '+' : ''}${t.utcOffsetHours}) | True solar ${t.trueSolar} (${t.shiftMinutes >= 0 ? '+' : ''}${t.shiftMinutes} min) | Charts use ${t.trueSolarUsed ? 'true solar time' : 'clock time'}`);
  result.warnings.forEach((w) => L.push('WARNING: ' + w));
  L.push('', '## Bazi', '| | Hour | Day | Month | Year |', '|---|---|---|---|---|');
  const P = [3, 2, 1, 0].map((i) => b.pillars[i]);
  L.push('| Ten God | ' + P.map((p) => `${p.tenGod.cn} ${p.tenGod.en}`).join(' | ') + ' |');
  L.push('| Stem | ' + P.map((p) => `${p.stem.cn} ${p.stem.py} (${p.stem.polarity} ${p.stem.element})`).join(' | ') + ' |');
  L.push('| Branch | ' + P.map((p) => `${p.branch.cn} ${p.branch.py} ${p.branch.animal}`).join(' | ') + ' |');
  L.push('| Hidden | ' + P.map((p) => p.hidden.map((h) => h.stem + h.tenGod.cn).join(' ')).join(' | ') + ' |');
  L.push('| Stage | ' + P.map((p) => `${p.stage.cn} ${p.stage.en}`).join(' | ') + ' |');
  L.push('| Na Yin | ' + P.map((p) => p.nayin).join(' | ') + ' |');
  L.push('', `Day Master ${b.dayMaster.cn} ${b.dayMaster.polarity} ${b.dayMaster.element}: ${b.strength.level} (support ${b.strength.supportScore}/100). Favourable: ${b.strength.favourable.join(', ')}. Unfavourable: ${b.strength.unfavourable.join(', ')}.`);
  L.push('Element score: ' + Object.entries(b.elementScore).map(([k, v]) => `${k} ${v}`).join(', '));
  L.push('Ten-god weight: ' + Object.entries(b.tenGodWeight).sort((a, c) => c[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  L.push('Relations: ' + (b.interactions.map((x) => `${x.chars} ${x.cn}${x.between ? ' (' + x.between.join('+') + ')' : ''}`).join('; ') || 'none'));
  L.push('Stars: ' + (b.stars.map((s) => `${s.cn} ${s.en} (${s.pillar})`).join('; ') || 'none') + ` | Day void: ${b.dayVoid.join('')}`);
  L.push('', `### Luck cycles (${b.luck.direction}, start ${b.luck.startAge}, ${b.luck.startDate})`);
  b.luck.cycles.forEach((c) => L.push(`- ${c.startYear}-${c.endYear} age ${c.startAge}-${c.endAge}: ${c.gz} ${c.stemTenGod.cn}/${c.branchTenGod.cn}${nowYear >= c.startYear && nowYear <= c.endYear ? '  <- current' : ''}${c.natalRelations.length ? '  [' + c.natalRelations.map((r) => r.cn + ' ' + r.pillar).join(', ') + ']' : ''}`));
  L.push('', '### Annual pillars');
  b.annual.forEach((a) => L.push(`- ${a.year} age ${a.age}: ${a.gz} ${a.stemTenGod.cn}/${a.branchTenGod.cn}${a.natalRelations.length ? '  [' + a.natalRelations.map((r) => r.cn + ' ' + r.pillar).join(', ') + ']' : ''}${a.stars.length ? '  stars: ' + a.stars.join(', ') : ''}`));
  for (const k of ['hour', 'day', 'year', 'forecast']) {
    const q = k === 'forecast' ? result.forecast.qimen : result.qimen[k];
    L.push('', k === 'forecast' ? `## Qi Men chart of ${result.forecast.year} ${result.forecast.gz} ${result.forecast.name}` : `## Qi Men ${k} chart${k === 'hour' ? ' (destiny chart)' : ''}`, 'Basis: ' + JSON.stringify(q.basis), '```', R.qimenText(q), '```');
    if (q.global.length) L.push('Patterns: ' + q.global.map((g) => `${g.cn} (${g.en})`).join('; '));
    L.push('Palace conditions:');
    [4, 9, 2, 3, 7, 8, 1, 6].forEach((p) => { const c = q.palaces[p]; L.push(`- ${c.name.cn}${p} ${c.name.dir} [${c.rating}, ${c.score}]: ${c.notes.map((n) => n.cn).join(', ') || 'none'}`); });
    L.push('Reference points:');
    q.destiny.forEach((m) => L.push(`- ${m.role}: ${m.what} -> ${m.palaceName}, ${m.spirit} ${m.star} ${m.door}, heaven ${m.heaven} earth ${m.earth}${m.void ? ', VOID' : ''}${m.horse ? ', HORSE' : ''} [${m.rating}]`));
  }
  L.push('', '## Baseline reading (rule-based; refine with references/interpretation.md)');
  reading.forEach((s) => { L.push('', '### ' + s.title); s.points.forEach((p) => L.push(`- ${p.text} _(basis: ${p.basis})_`)); });
  console.log(L.join('\n'));
}
