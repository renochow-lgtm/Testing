#!/usr/bin/env node
/* Regression checks against charts verified by hand. Run: node scripts/selftest.js */
'use strict';
const path = require('path');
const M = require(path.join(__dirname, '..', 'app', 'core.js'));
let failed = 0;
const eq = (name, got, want) => { if (got !== want) { failed++; console.log(`FAIL ${name}: got ${got}, want ${want}`); } else console.log(`ok   ${name}`); };
const row = (q, ps) => ps.map((p) => { const c = q.palaces[p]; return c.spirit.cn + c.star.cn + c.door.cn + c.heaven.join('') + '/' + c.earth.join(''); }).join(' ');

// 1. Singapore 1984-03-15 14:30 -> true solar 13:15. Yang dun 4 (Jing Zhe, lower yuan), hour 己未.
let r = M.compute({ year: 1984, month: 3, day: 15, hour: 14, minute: 30, gender: 'male', city: 'Singapore', trueSolar: true, nowYear: 2026 });
eq('pillars', r.bazi.pillars.map((p) => p.gz).join(' '), '甲子 丁卯 戊申 己未');
eq('true solar shift', r.time.shiftMinutes, -74);
eq('luck cycles', r.bazi.luck.cycles.slice(0, 3).map((c) => c.gz).join(' '), '戊辰 己巳 庚午');
eq('hour ju', r.qimen.hour.label, '阳遁4局');
eq('hour top row', row(r.qimen.hour, [4, 9, 2]), '九地天冲伤门乙/戊 九天天辅杜门戊/癸 值符天英景门癸/丙己');
eq('hour bottom row', row(r.qimen.hour, [8, 1, 6]), '白虎天蓬休门丁/壬 六合天心开门庚/丁 太阴天柱惊门辛/庚');
eq('year chart', r.qimen.year.label, '阴遁7局');

// 2. Beijing clock time 2024-08-20 10:00. Yin dun 5 (Li Qiu, middle yuan), hour 癸巳, doors in Fu Yin.
r = M.compute({ year: 2024, month: 8, day: 20, hour: 10, minute: 0, gender: 'female', city: 'Beijing', trueSolar: false, nowYear: 2026 });
eq('pillars 2', r.bazi.pillars.map((p) => p.gz).join(' '), '甲辰 壬申 丙辰 癸巳');
eq('hour ju 2', r.qimen.hour.label, '阴遁5局');
eq('hour top row 2', row(r.qimen.hour, [4, 9, 2]), '螣蛇天任杜门丁/己 值符天冲景门庚/癸 九天天辅死门己/辛戊');
eq('door fu yin', r.qimen.hour.global.map((g) => g.cn).join(), '门伏吟');

// 3. Singapore 1975 used UTC+7:30.
r = M.compute({ year: 1975, month: 6, day: 22, hour: 8, minute: 5, gender: 'male', city: 'Singapore', trueSolar: true, nowYear: 2026 });
eq('1975 offset', r.time.utcOffsetHours, 7.5);
eq('1975 hour chart', r.qimen.hour.label + ' ' + r.qimen.hour.lead, '阴遁3局 戊辰');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
