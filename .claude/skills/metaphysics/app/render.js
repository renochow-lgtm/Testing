/* Chart drawing shared by the web page and the command-line report. Returns HTML/SVG strings. */
;(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.MetaRender = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STEM_EL = { 甲: 'wood', 乙: 'wood', 丙: 'fire', 丁: 'fire', 戊: 'earth', 己: 'earth', 庚: 'metal', 辛: 'metal', 壬: 'water', 癸: 'water' };
  var EL_CN = { wood: '木', fire: '火', earth: '土', metal: '金', water: '水' };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var GRID = [[4, 9, 2], [3, 5, 7], [8, 1, 6]];

  function stemSpans(stems, x, y, anchor, size) {
    // Draw one or two stems side by side, coloured by element.
    var out = '', step = size * 1.05;
    var start = anchor === 'end' ? x - step * (stems.length - 1) : x;
    stems.forEach(function (s, i) {
      out += '<text x="' + (start + i * step) + '" y="' + y + '" text-anchor="' + anchor + '" class="qm-stem el-' + STEM_EL[s] + '" font-size="' + size + '">' + s + '</text>';
    });
    return out;
  }

  /** Qi Men chart as an SVG string. opts.highlight: {palaceNumber: label}. */
  function qimenSvg(q, opts) {
    opts = opts || {};
    var hl = opts.highlight || {};
    var S = 190, W = S * 3, pad = 12;
    var out = '<svg class="qm-chart" viewBox="0 0 ' + W + ' ' + W + '" role="img" aria-label="Qi Men Dun Jia ' + q.kind + ' chart, ' + q.label + '">';
    GRID.forEach(function (row, r) {
      row.forEach(function (p, c) {
        var x = c * S, y = r * S, cell = q.palaces[p];
        var cls = 'qm-cell' + (p === 5 ? ' qm-centre' : ' qm-' + cell.rating) + (hl[p] ? ' qm-self' : '');
        out += '<g class="' + cls + '" data-palace="' + p + '" tabindex="' + (p === 5 ? -1 : 0) + '">';
        out += '<rect x="' + (x + 1.5) + '" y="' + (y + 1.5) + '" width="' + (S - 3) + '" height="' + (S - 3) + '" rx="6"/>';
        if (p === 5) {
          out += '<text x="' + (x + S / 2) + '" y="' + (y + 62) + '" text-anchor="middle" class="qm-ju">' + q.label + '</text>';
          out += '<text x="' + (x + S / 2) + '" y="' + (y + 88) + '" text-anchor="middle" class="qm-small">' + cap(q.dun) + ' Dun, Ju ' + q.ju + '</text>';
          out += '<text x="' + (x + S / 2) + '" y="' + (y + 112) + '" text-anchor="middle" class="qm-small">' + cap(q.kind) + ' pillar ' + q.lead + ' · 旬首 ' + q.xunHead + '</text>';
          out += '<text x="' + (x + S / 2) + '" y="' + (y + 134) + '" text-anchor="middle" class="qm-small">值符 ' + q.zhiFu.star.cn + ' · 值使 ' + q.zhiShi.door.cn + '</text>';
          out += stemSpans(cell.earth, x + S - pad - 4, y + S - pad - 4, 'end', 22);
          out += '<text x="' + (x + pad) + '" y="' + (y + S - pad - 4) + '" class="qm-palace">中 5</text>';
        } else {
          out += '<text x="' + (x + pad) + '" y="' + (y + 30) + '" class="qm-spirit">' + cell.spirit.cn + '</text>';
          out += '<text x="' + (x + pad) + '" y="' + (y + 45) + '" class="qm-en">' + esc(cell.spirit.en) + '</text>';
          out += '<text x="' + (x + pad) + '" y="' + (y + 78) + '" class="qm-star nat-' + cell.star.nature + '">' + cell.star.cn + (cell.star2 ? '<tspan class="qm-star2"> 禽</tspan>' : '') + '</text>';
          out += '<text x="' + (x + pad) + '" y="' + (y + 93) + '" class="qm-en">' + esc(cell.star.py) + '</text>';
          out += '<text x="' + (x + pad) + '" y="' + (y + 126) + '" class="qm-door nat-' + cell.door.nature + '">' + cell.door.cn + '</text>';
          out += '<text x="' + (x + pad) + '" y="' + (y + 141) + '" class="qm-en">' + esc(cell.door.en) + ' Door</text>';
          out += stemSpans(cell.heaven, x + S - pad - 2, y + 44, 'end', 32);
          out += '<text x="' + (x + S - pad - 2) + '" y="' + (y + 60) + '" text-anchor="end" class="qm-en">heaven</text>';
          out += stemSpans(cell.earth, x + S - pad - 2, y + S - pad - 16, 'end', 28);
          out += '<text x="' + (x + S - pad - 2) + '" y="' + (y + S - pad - 2) + '" text-anchor="end" class="qm-en">earth</text>';
          out += '<text x="' + (x + pad) + '" y="' + (y + S - pad - 2) + '" class="qm-palace">' + cell.name.cn + ' ' + p + ' · ' + cell.name.dir + '</text>';
          var mx = x + S / 2 + 8;
          cell.markers.forEach(function (m) {
            out += '<g class="qm-marker qm-marker-' + (m.cn === '空' ? 'void' : 'horse') + '"><circle cx="' + mx + '" cy="' + (y + 24) + '" r="11"/><text x="' + mx + '" y="' + (y + 29) + '" text-anchor="middle">' + m.cn + '</text></g>';
            mx -= 26;
          });
          if (hl[p]) out += '<text x="' + (x + S / 2) + '" y="' + (y + S - pad - 22) + '" text-anchor="middle" class="qm-selflabel">' + esc(hl[p]) + '</text>';
        }
        out += '</g>';
      });
    });
    out += '</svg>';
    return out;
  }

  function qimenNotes(q) {
    var rows = '';
    [4, 9, 2, 3, 7, 8, 1, 6].forEach(function (p) {
      var c = q.palaces[p];
      var notes = c.notes.map(function (n) {
        return '<span class="chip tone' + (n.tone > 0 ? 'p' : n.tone < 0 ? 'n' : '0') + '">' + esc(n.cn) + (n.en !== 'formation' ? ' <small>' + esc(n.en) + '</small>' : '') + '</span>';
      }).join(' ');
      rows += '<tr><th scope="row">' + c.name.cn + ' ' + p + ' <small>' + c.name.dir + '</small></th><td>' + c.spirit.cn + ' · ' + c.star.cn + ' · ' + c.door.cn +
        '</td><td>' + c.heaven.join('') + ' / ' + c.earth.join('') + '</td><td><span class="pill ' + c.rating + '">' + c.rating + '</span></td><td>' + (notes || '<span class="muted">none</span>') + '</td></tr>';
    });
    return '<div class="scroll"><table class="grid"><thead><tr><th>Palace</th><th>Spirit · Star · Door</th><th>Heaven / Earth</th><th>Tendency</th><th>Formations and conditions</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function destinyTable(markers) {
    var rows = markers.map(function (m) {
      return '<tr><th scope="row">' + esc(cap(m.role)) + '</th><td>' + esc(m.what) + '</td><td>' + esc(m.palaceName) + '</td><td>' + m.spirit + ' · ' + m.star + ' · ' + m.door +
        (m.void ? ' · <span class="chip tonen">空 Void</span>' : '') + (m.horse ? ' · <span class="chip tone0">马 Horse</span>' : '') + '</td><td><span class="pill ' + m.rating + '">' + m.rating + '</span></td></tr>';
    }).join('');
    return '<div class="scroll"><table class="grid"><thead><tr><th>Life area</th><th>Reference point</th><th>Palace</th><th>What sits there</th><th>Tendency</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function baziTable(b) {
    var order = [3, 2, 1, 0]; // hour, day, month, year reading right to left, shown left to right
    var head = '', gods = '', stems = '', branches = '', hidden = '', stage = '', nayin = '';
    order.forEach(function (i) {
      var p = b.pillars[i];
      head += '<th scope="col"' + (i === 2 ? ' class="dm"' : '') + '>' + cap(p.pillar) + '</th>';
      gods += '<td' + (i === 2 ? ' class="dm"' : '') + '>' + p.tenGod.cn + '<small>' + esc(p.tenGod.en) + '</small></td>';
      stems += '<td class="glyph el-' + p.stem.element + (i === 2 ? ' dm' : '') + '">' + p.stem.cn + '<small>' + p.stem.py + ' · ' + cap(p.stem.polarity) + ' ' + cap(p.stem.element) + '</small></td>';
      branches += '<td class="glyph el-' + p.branch.element + (i === 2 ? ' dm' : '') + '">' + p.branch.cn + '<small>' + p.branch.py + ' · ' + p.branch.animal + '</small></td>';
      hidden += '<td' + (i === 2 ? ' class="dm"' : '') + '>' + p.hidden.map(function (h) { return '<span class="hid el-' + h.element + '">' + h.stem + '</span> <span class="hidgod">' + h.tenGod.cn + '</span>'; }).join('<br>') + '</td>';
      stage += '<td' + (i === 2 ? ' class="dm"' : '') + '>' + p.stage.cn + '<small>' + p.stage.en + '</small></td>';
      nayin += '<td' + (i === 2 ? ' class="dm"' : '') + '>' + p.nayin + '</td>';
    });
    return '<div class="scroll"><table class="pillars"><thead><tr><th></th>' + head + '</tr></thead><tbody>' +
      '<tr><th scope="row">Ten God</th>' + gods + '</tr><tr><th scope="row">Stem</th>' + stems + '</tr><tr><th scope="row">Branch</th>' + branches + '</tr>' +
      '<tr><th scope="row">Hidden stems</th>' + hidden + '</tr><tr><th scope="row">Life stage</th>' + stage + '</tr><tr><th scope="row">Na Yin</th>' + nayin + '</tr></tbody></table></div>';
  }

  function elementBars(b) {
    var max = Math.max.apply(null, Object.keys(b.elementScore).map(function (k) { return b.elementScore[k]; })) || 1;
    var fav = b.strength.favourable;
    return '<div class="bars">' + ['wood', 'fire', 'earth', 'metal', 'water'].map(function (e) {
      var v = b.elementScore[e];
      var role = Object.keys(b.strength.roles).filter(function (k) { return b.strength.roles[k] === e; })[0];
      return '<div class="bar"><span class="bar-name el-' + e + '">' + EL_CN[e] + ' ' + cap(e) + '</span><span class="bar-track"><span class="bar-fill bg-' + e + '" style="width:' + (v / max * 100).toFixed(1) + '%"></span></span>' +
        '<span class="bar-val">' + v + '</span><span class="bar-role">' + role + (fav.indexOf(e) >= 0 ? ' <span class="chip tonep">favourable</span>' : '') + '</span></div>';
    }).join('') + '</div>';
  }

  function luckStrip(b, nowYear) {
    return '<div class="scroll"><div class="luck">' + b.luck.cycles.map(function (c) {
      var cur = nowYear >= c.startYear && nowYear <= c.endYear;
      return '<div class="luck-cell' + (cur ? ' current' : '') + '"><span class="luck-age">Age ' + c.startAge + '–' + c.endAge + '</span>' +
        '<span class="luck-gz"><span class="el-' + c.stem.element + '">' + c.stem.cn + '</span><span class="el-' + c.branch.element + '">' + c.branch.cn + '</span></span>' +
        '<span class="luck-god">' + c.stemTenGod.cn + ' / ' + c.branchTenGod.cn + '</span><span class="luck-yr">' + c.startYear + '–' + c.endYear + '</span>' + (cur ? '<span class="chip tone0">now</span>' : '') + '</div>';
    }).join('') + '</div></div>';
  }

  function annualTable(b, nowYear) {
    var rows = b.annual.map(function (a) {
      var rel = a.natalRelations.map(function (r) { return r.cn + ' ' + r.pillar; }).join(', ');
      return '<tr' + (a.year === nowYear ? ' class="current"' : '') + '><th scope="row">' + a.year + '</th><td>' + a.age + '</td><td class="gz"><span class="el-' + a.stem.element + '">' + a.stem.cn + '</span><span class="el-' + a.branch.element + '">' + a.branch.cn + '</span> <small>' + a.branch.animal + '</small></td>' +
        '<td>' + a.stemTenGod.cn + ' / ' + a.branchTenGod.cn + '<small>' + esc(a.stemTenGod.en) + ' / ' + esc(a.branchTenGod.en) + '</small></td><td>' + (rel || '<span class="muted">none</span>') + '</td><td>' + (a.stars.join(', ') || '<span class="muted">none</span>') + '</td></tr>';
    }).join('');
    return '<div class="scroll"><table class="grid"><thead><tr><th>Year</th><th>Age</th><th>Pillar</th><th>Ten Gods (stem / branch)</th><th>Meets natal chart</th><th>Stars</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /** Plain-text grid of a Qi Men chart, for chat and terminal output. */
  function qimenText(q) {
    var lines = [q.label + '  ' + q.kind + ' pillar ' + q.lead + '  旬首 ' + q.xunHead + '  值符 ' + q.zhiFu.star.cn + '  值使 ' + q.zhiShi.door.cn + '  空亡 ' + q.void.branches.join('') + '  马 ' + q.horse.branch];
    var cellRows = function (p) {
      var c = q.palaces[p];
      if (p === 5) return ['中5', '', '', '地 ' + c.earth.join('')];
      var marks = c.markers.map(function (m) { return m.cn; }).join('');
      return [c.name.cn + p + ' ' + c.name.dir + (marks ? ' ' + marks : ''), c.spirit.cn + ' ' + c.star.cn + (c.star2 ? '禽' : ''), c.door.cn, '天 ' + c.heaven.join('') + ' 地 ' + c.earth.join('')];
    };
    var width = function (s) { var w = 0; for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 255 ? 2 : 1; return w; };
    var fit = function (s, n) { return s + new Array(Math.max(0, n - width(s)) + 1).join(' '); };
    var sep = '+' + new Array(4).join(new Array(19).join('-') + '+');
    GRID.forEach(function (row) {
      lines.push(sep);
      var cells = row.map(cellRows);
      for (var k = 0; k < 4; k++) lines.push('| ' + cells.map(function (c) { return fit(c[k], 16); }).join(' | ') + ' |');
    });
    lines.push(sep);
    return lines.join('\n');
  }

  return { qimenSvg: qimenSvg, qimenNotes: qimenNotes, destinyTable: destinyTable, baziTable: baziTable, elementBars: elementBars, luckStrip: luckStrip, annualTable: annualTable, qimenText: qimenText, esc: esc, cap: cap };
});
