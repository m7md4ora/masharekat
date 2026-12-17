/*!
 * مشاركات — نظام صغير لعدّ مشاركات كل دور وملء الشيت الشهري.
 * كل الحساب في المتصفح: مفيش سيرفر، مفيش قاعدة بيانات، مفيش تخزين.
 */
(function (global) {
  'use strict';

  /* ---------------- قوايم الأدوار (مدمجة) ---------------- */
  var ROLE_DATA = { masoul: [], mashrou: [], ashbal: [] }; // بتتحمّل من جهاز المستخدم، مفيش داتا مدمجة

  var ROLE_LABELS = { masoul: 'مسؤول', mashrou: 'مشروع مسؤول', ashbal: 'أشبال', other: 'تحت المتابعة' };
  var ROLE_ORDER = ['masoul', 'mashrou', 'ashbal', 'other'];

  /* ---------------- تطبيع ---------------- */
  var AR_MONTHS = {
    'يناير': 1, 'فبراير': 2, 'مارس': 3, 'ابريل': 4, 'أبريل': 4, 'مايو': 5, 'يونيو': 6, 'يونيه': 6,
    'يوليو': 7, 'يوليه': 7, 'اغسطس': 8, 'أغسطس': 8, 'سبتمبر': 9, 'اكتوبر': 10, 'أكتوبر': 10,
    'نوفمبر': 11, 'ديسمبر': 12
  };

  function normalizeName(value) {
    if (value === null || value === undefined) return '';
    var s = String(value);
    if (s.normalize) s = s.normalize('NFKC');
    s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, '');
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
    s = s.replace(/[^\w\u0600-\u06FF]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s;
  }

  function normalizePhone(value) {
    if (value === null || value === undefined || value === '') return '';
    var s;
    if (typeof value === 'number') {
      if (!isFinite(value)) return '';
      s = String(Math.round(value));
      if (/[eE]/.test(s)) return '';
    } else {
      s = String(value).trim();
      if (/^[\d.]+[eE][+-]?\d+$/.test(s)) return '';
    }
    var d = s.replace(/[^\d]/g, '');
    if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
    if (d.length > 10) d = d.slice(-10);
    return d.length === 10 ? d : '';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) {
    if (!(y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function parseDateValue(value) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) {
      if (isNaN(value.getTime())) return null;
      return ymd(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }
    if (typeof value === 'number') {
      var ms = Math.round((value - 25569) * 86400000);
      var dt = new Date(ms);
      if (isNaN(dt.getTime())) return null;
      return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
    var s = String(value).trim();
    var m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    if (m) return ymd(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-\/.\\](\d{1,2})[-\/.\\](\d{2,4})/);
    if (m) { var y = +m[3]; if (y < 100) y += 2000; return ymd(y, +m[2], +m[1]); }
    m = s.match(/^(\d{1,2})\s+([^\d\s]+)\s+(\d{4})/);
    if (m && AR_MONTHS[m[2]]) return ymd(+m[3], AR_MONTHS[m[2]], +m[1]);
    m = s.match(/^([^\d\s]+)\s+(\d{1,2})[,\s]+(\d{4})/);
    if (m && AR_MONTHS[m[1]]) return ymd(+m[3], AR_MONTHS[m[1]], +m[2]);
    return null;
  }

  function isOnline(text) {
    return /جوجل\s*ميت|اونلاين|أونلاين|on\s*line|online|زووم|zoom|meet|ميت\b/i.test(text || '');
  }

  // قوايم الأدوار: نص من جهاز المستخدم، سطر لكل شخص (اسم ثم رقم)
  function parseRoleList(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var parts = line.split(/\t|,|;|\s{2,}/).map(function (s) { return s.trim(); }).filter(function (s) { return s !== ''; });
      if (parts.length < 2) {
        var m = line.match(/^(.*?)\s+(\+?[\d\s\-]{6,})$/);
        if (!m) { out.push([line, '']); return; }
        parts = [m[1].trim(), m[2].trim()];
      }
      out.push([parts[0], parts.slice(1).join('')]);
    });
    return out;
  }

  /* ---------------- فهرسة الأدوار ---------------- */
  function buildIndex(roleData) {
    var byPhone = {}, byName = {}, entries = [];
    ['masoul', 'mashrou', 'ashbal'].forEach(function (role) {
      (roleData[role] || []).forEach(function (pair) {
        var name = pair[0], phone = normalizePhone(pair[1]);
        var key = normalizeName(name);
        if (phone && !byPhone[phone]) byPhone[phone] = role;
        if (key && !byName[key]) byName[key] = role;
        if (key) entries.push({ key: key, tokens: key.split(' '), role: role });
      });
    });
    return { byPhone: byPhone, byName: byName, entries: entries };
  }

  // مطابقة بالاسم لما الرقم مش موجود: الاسم الأقصر لازم يكون بداية الاسم الأطول،
  // وبشرط ٣ كلمات على الأقل عشان نتجنب اللبس، ولازم تكون الإجابة واحدة بس.
  function tokenPrefixHit(a, b) {
    var at = a.split(' '), bt = b.split(' ');
    var shorter = at.length <= bt.length ? at : bt;
    var longer = at.length <= bt.length ? bt : at;
    if (shorter.length < 3 || longer.length <= shorter.length) return false;
    for (var j = 0; j < shorter.length; j++) {
      if (shorter[j] !== longer[j]) return false;
    }
    return true;
  }

  function matchByNamePrefix(key, index) {
    var found = null;
    for (var i = 0; i < index.entries.length; i++) {
      var e = index.entries[i];
      if (!tokenPrefixHit(key, e.key)) continue;
      if (found && found !== e.role) return null;
      found = e.role;
    }
    return found;
  }

  function roleFor(phone, nameKey, index) {
    if (phone && index.byPhone[phone]) return index.byPhone[phone];
    if (nameKey && index.byName[nameKey]) return index.byName[nameKey];
    if (nameKey) {
      var pref = matchByNamePrefix(nameKey, index);
      if (pref) return pref;
    }
    return 'other';
  }

  /* ---------------- قراءة الشيت اليومي ---------------- */
  function pickSheet(wb) {
    var best = null, bestCount = -1;
    wb.SheetNames.forEach(function (name) {
      var ws = wb.Sheets[name];
      if (!ws || !ws['!ref']) return;
      var range;
      try { range = XLSX.utils.decode_range(ws['!ref']); } catch (e) { return; }
      var rows = range.e.r - range.s.r + 1;
      var cols = range.e.c - range.s.c + 1;
      var score = rows * cols;
      if (score > bestCount) { bestCount = score; best = name; }
    });
    return best || wb.SheetNames[0];
  }

  function readDailyRows(data) {
    var wb = XLSX.read(data, { type: 'array', cellDates: true, cellText: false });
    var name = pickSheet(wb);
    var ws = wb.Sheets[name];
    var rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
    return rows;
  }

  function findHeaderRow(rows) {
    for (var i = 0; i < Math.min(rows.length, 15); i++) {
      var cells = rows[i] || [];
      var line = cells.map(function (c) { return c === null || c === undefined ? '' : String(c); }).join(' | ');
      if (/اسم|إسم/.test(line) && /تليفون|موبايل|هاتف|رقم/.test(line)) return i;
    }
    return 0;
  }

  function mapColumns(headerRow) {
    var cols = { date: 0, name: 1, phone: 2, type: 3, notes: 5 };
    if (!headerRow) return cols;
    var found = {};
    headerRow.forEach(function (cell, i) {
      var t = cell === null || cell === undefined ? '' : String(cell).trim();
      if (!t) return;
      if (found.date === undefined && /تاريخ/.test(t)) found.date = i;
      if (found.name === undefined && /اسم|إسم/.test(t)) found.name = i;
      if (found.phone === undefined && /تليفون|موبايل|هاتف/.test(t)) found.phone = i;
      if (found.type === undefined && /نوع/.test(t)) found.type = i;
      if (found.notes === undefined && /ملاحظ/.test(t)) found.notes = i;
      if (found.leader === undefined && /ليدر|ليدير|قائد/.test(t)) found.leader = i;
    });
    Object.keys(found).forEach(function (k) { cols[k] = found[k]; });
    return cols;
  }

  function analyzeDaily(rows, index) {
    var headerIdx = findHeaderRow(rows);
    var cols = mapColumns(rows[headerIdx] || []);
    var counts = { masoul: 0, mashrou: 0, ashbal: 0, other: 0 };
    var seen = {}, dupRemoved = 0, separators = 0, incomplete = 0, noDate = 0;
    var participations = [];
    var months = {};

    for (var r = headerIdx + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var dateRaw = row[cols.date];
      var nameRaw = row[cols.name];
      var phoneRaw = row[cols.phone];
      var typeRaw = row[cols.type];
      var notesRaw = cols.notes !== undefined ? row[cols.notes] : null;
      var leaderRaw = cols.leader !== undefined ? row[cols.leader] : null;

      var hasName = nameRaw !== null && nameRaw !== undefined && String(nameRaw).trim() !== '';
      var hasPhone = phoneRaw !== null && phoneRaw !== undefined && String(phoneRaw).trim() !== '';
      var hasDate = dateRaw !== null && dateRaw !== undefined && String(dateRaw).trim() !== '';

      if (!hasName && !hasPhone) {
        if (hasDate) separators++; // صف فاصل: تاريخ بس
        continue;
      }
      var date = parseDateValue(dateRaw);
      if (!date) { noDate++; continue; }

      var phone = normalizePhone(phoneRaw);
      var nameKey = normalizeName(nameRaw);
      var key = date + '|' + (phone || nameKey || ('row' + r));
      if (seen[key]) { dupRemoved++; continue; }
      seen[key] = true;

      var role = roleFor(phone, nameKey, index);
      counts[role]++;
      months[date.slice(0, 7)] = (months[date.slice(0, 7)] || 0) + 1;
      participations.push({
        date: date,
        day: +date.slice(8, 10),
        phone: phone,
        nameKey: nameKey,
        name: hasName ? String(nameRaw).trim() : '',
        role: role,
        online: isOnline(String(typeRaw || '') + ' ' + String(notesRaw || '') + ' ' + String(leaderRaw || ''))
      });
    }

    var total = counts.masoul + counts.mashrou + counts.ashbal + counts.other;
    var monthKey = null, monthBest = 0;
    Object.keys(months).forEach(function (k) { if (months[k] > monthBest) { monthBest = months[k]; monthKey = k; } });

    return {
      counts: counts,
      total: total,
      dupRemoved: dupRemoved,
      separators: separators,
      noDate: noDate,
      participations: participations,
      month: monthKey
    };
  }

  // جدول المتطوعين: الأيام اللي شارك فيها وعدد مشاركاته
  function buildPeopleTable(participations, roleFilter) {
    var map = {}, list = [];
    (participations || []).forEach(function (p) {
      var key = p.phone || p.nameKey;
      if (!key) return;
      var person = map[key];
      if (!person) {
        person = map[key] = { key: key, name: p.name || '', role: p.role || 'other', dates: {}, days: [], total: 0 };
        list.push(person);
      }
      if (!person.name && p.name) person.name = p.name;
      if (!person.dates[p.date]) {
        person.dates[p.date] = true;
        person.days.push(p.day);
        person.total++;
      }
    });
    list.forEach(function (p) {
      p.days.sort(function (a, b) { return a - b; });
      if (!p.name) p.name = 'بدون اسم';
    });
    var out = (roleFilter && roleFilter !== 'all')
      ? list.filter(function (p) { return p.role === roleFilter; })
      : list;
    out.sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name, 'ar'); });
    return out;
  }

  /* ---------------- الشيت الشهري ---------------- */
  var MONTH_NUMBERS = {
    'اغسطس': 8, 'أغسطس': 8, 'سبتمبر': 9, 'اكتوبر': 10, 'أكتوبر': 10,
    'نوفمبر': 11, 'ديسمبر': 12, 'يناير': 1, 'فبراير': 2, 'مارس': 3,
    'ابريل': 4, 'أبريل': 4, 'مايو': 5, 'يونيو': 6, 'يونيه': 6, 'يوليو': 7, 'يوليه': 7
  };

  function decodeXml(s) {
    return String(s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(parseInt(d, 10)); })
      .replace(/&amp;/g, '&');
  }

  function parseSharedStrings(xml) {
    var out = [];
    if (!xml) return out;
    var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g, m;
    while ((m = siRe.exec(xml))) {
      var text = '', tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g, t;
      while ((t = tRe.exec(m[1]))) text += decodeXml(t[1]);
      out.push(text);
    }
    return out;
  }

  function colToNum(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n;
  }
  function numToCol(n) {
    var s = '';
    while (n > 0) { var rem = (n - 1) % 26; s = String.fromCharCode(65 + rem) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function monthNumberOf(text) {
    var t = String(text === null || text === undefined ? '' : text).trim();
    if (!t) return null;
    t = t.replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/\s+/g, ' ');
    return MONTH_NUMBERS[t] || null;
  }

  // يمشي على صفوف الشيت من غير ما يبني شجرة XML (الملفات الكبيرة)
  function eachRow(xml, cb) {
    var pos = 0, len = xml.length;
    while (pos < len) {
      var start = xml.indexOf('<row', pos);
      if (start === -1) break;
      var tagEnd = xml.indexOf('>', start);
      if (tagEnd === -1) break;
      var attrs = xml.slice(start + 4, tagEnd);
      var selfClose = xml.charAt(tagEnd - 1) === '/';
      var inner = '', end;
      if (selfClose) {
        end = tagEnd + 1;
      } else {
        end = xml.indexOf('</row>', tagEnd);
        if (end === -1) break;
        inner = xml.slice(tagEnd + 1, end);
        end += 6;
      }
      var num = parseInt((attrs.match(/\br="(\d+)"/) || [])[1] || '0', 10);
      if (cb(num, attrs, inner, start, end) === false) break;
      pos = end;
    }
  }

  function cellText(attrs, body, sst) {
    var t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || 'n';
    var v = body ? body.match(/<v>([\s\S]*?)<\/v>/) : null;
    if (v) {
      var val = decodeXml(v[1]);
      if (t === 's') { var i = parseInt(val, 10); return sst[i] === undefined ? '' : sst[i]; }
      return val;
    }
    if (t === 'inlineStr') {
      var im = body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
      return im ? decodeXml(im[1]) : '';
    }
    return '';
  }

  // خلايا صف واحد: { العمود: { text, s } }
  function rowCells(inner, sst) {
    var out = {}, m;
    var cellRe = /<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g;
    while ((m = cellRe.exec(inner))) {
      var attrs = m[1] || '';
      var ref = attrs.match(/\br="([A-Z]+)\d+"/);
      if (!ref) continue;
      out[ref[1]] = {
        text: cellText(attrs, m[3] || '', sst),
        s: (attrs.match(/\bs="(\d+)"/) || [])[1] || null
      };
    }
    return out;
  }

  // يقرأ أول صفوف الشيت ويطلع بلوكات الشهور وأعمدة الأسماء والتليفون
  function detectMonthlyLayout(xml, sst) {
    var rows = {};
    eachRow(xml, function (num, attrs, inner) {
      if (num <= 6) rows[num] = inner;
      if (num > 6) return false;
    });

    var r1 = rowCells(rows[1] || '', sst);
    var r2 = rowCells(rows[2] || '', sst);

    var nameCol = null, phoneCol = null;
    Object.keys(r1).forEach(function (col) {
      var t = String(r1[col].text || '').trim();
      if (!nameCol && /اسم|إسم/.test(t)) nameCol = col;
      if (!phoneCol && /تليفون|موبايل|هاتف/.test(t)) phoneCol = col;
    });
    nameCol = nameCol || 'B';
    phoneCol = phoneCol || 'C';

    var titles = [];
    Object.keys(r1).forEach(function (col) {
      var m = monthNumberOf(r1[col].text);
      if (m) titles.push({ col: col, idx: colToNum(col), month: m, title: String(r1[col].text).trim() });
    });
    titles.sort(function (a, b) { return a.idx - b.idx; });

    var blocks = [];
    titles.forEach(function (t, i) {
      var limit = i + 1 < titles.length ? titles[i + 1].idx - 1 : Infinity;
      var dayCols = {}, lastIdx = t.idx;
      Object.keys(r2).forEach(function (col) {
        var idx = colToNum(col);
        if (idx < t.idx || idx > limit) return;
        var v = String(r2[col].text || '').trim();
        if (!/^\d{1,2}$/.test(v)) return;
        var d = parseInt(v, 10);
        if (d < 1 || d > 31 || dayCols[d]) return;
        dayCols[d] = col;
        if (idx > lastIdx) lastIdx = idx;
      });
      if (Object.keys(dayCols).length >= 20) {
        blocks.push({ month: t.month, title: t.title, dayCols: dayCols, endIdx: lastIdx });
      }
    });

    // شيت من غير عناوين شهور: نعتبره بلوك واحد لو فيه أعمدة أيام
    if (!blocks.length) {
      var dayCols = {};
      Object.keys(r2).forEach(function (col) {
        var v = String(r2[col].text || '').trim();
        if (!/^\d{1,2}$/.test(v)) return;
        var d = parseInt(v, 10);
        if (d >= 1 && d <= 31 && !dayCols[d]) dayCols[d] = col;
      });
      if (Object.keys(dayCols).length >= 5) blocks.push({ month: null, title: '', dayCols: dayCols, endIdx: 0 });
    }
    if (!blocks.length) return null;

    var firstDataRow = null;
    [3, 4, 5, 6, 2].forEach(function (num) {
      if (firstDataRow || !rows[num]) return;
      var cells = rowCells(rows[num], sst);
      if (cells[nameCol] && String(cells[nameCol].text || '').trim()) firstDataRow = num;
    });
    firstDataRow = firstDataRow || 2;

    var styleByCol = {};
    [4, 3, 2, 1].forEach(function (num) {
      if (!rows[num]) return;
      var cells = rowCells(rows[num], sst);
      Object.keys(cells).forEach(function (col) {
        if (!styleByCol[col] && cells[col].s) styleByCol[col] = cells[col].s;
      });
    });

    return { blocks: blocks, nameCol: nameCol, phoneCol: phoneCol, firstDataRow: firstDataRow, styleByCol: styleByCol };
  }

  function buildCell(col, rowNum, value, style) {
    return '<c r="' + col + rowNum + '"' + (style ? ' s="' + style + '"' : '') + '><v>' + value + '</v></c>';
  }

  // بيحط القيم في خلايا الصف ويسيب باقي الخلايا والمعادلات زي ما هي
  function setCellsInRow(inner, rowNum, fills, styleMap) {
    var cellRe = /<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g, m;
    var cells = [];
    while ((m = cellRe.exec(inner))) {
      var attrs = m[1] || '';
      var ref = attrs.match(/\br="([A-Z]+)\d+"/) || [];
      cells.push({
        start: m.index, end: m.index + m[0].length, xml: m[0], attrs: attrs,
        col: ref[1] || '', idx: ref[1] ? colToNum(ref[1]) : 0
      });
    }

    var fillItems = Object.keys(fills).map(function (col) {
      return { col: col, idx: colToNum(col), value: fills[col] };
    }).sort(function (a, b) { return a.idx - b.idx; });

    var out = '', pos = 0, f = 0, lastStyle = null;

    cells.forEach(function (cell) {
      out += inner.slice(pos, cell.start);
      pos = cell.end;
      while (f < fillItems.length && fillItems[f].idx < cell.idx) {
        var fi = fillItems[f++];
        out += buildCell(fi.col, rowNum, fi.value, (styleMap && styleMap[fi.col]) || lastStyle);
      }
      if (f < fillItems.length && fillItems[f].idx === cell.idx) {
        var fv = fillItems[f++];
        var sAttr = (cell.attrs.match(/\bs="(\d+)"/) || [])[1] || (styleMap && styleMap[cell.col]) || lastStyle;
        if (sAttr) lastStyle = sAttr;
        out += buildCell(cell.col, rowNum, fv.value, sAttr);
      } else {
        var cs = (cell.attrs.match(/\bs="(\d+)"/) || [])[1];
        if (cs) lastStyle = cs;
        out += cell.xml;
      }
    });
    out += inner.slice(pos);
    while (f < fillItems.length) {
      var rest = fillItems[f++];
      out += buildCell(rest.col, rowNum, rest.value, (styleMap && styleMap[rest.col]) || lastStyle);
    }
    return out;
  }

  function fillMonthly(arrayBuffer, participations, monthNumber) {
    var files = fflate.unzipSync(new Uint8Array(arrayBuffer));
    var dec = new TextDecoder('utf-8'), enc = new TextEncoder();
    function getText(path) { return files[path] ? dec.decode(files[path]) : null; }

    var workbookXml = getText('xl/workbook.xml');
    var relsXml = getText('xl/_rels/workbook.xml.rels');
    if (!workbookXml || !relsXml) throw new Error('الملف مش ملف Excel صالح.');

    var rels = {}, rm, relRe = /<Relationship\b[^>]*>/g;
    while ((rm = relRe.exec(relsXml))) {
      var id = (rm[0].match(/Id="([^"]+)"/) || [])[1];
      var target = (rm[0].match(/Target="([^"]+)"/) || [])[1];
      if (!id || !target) continue;
      rels[id] = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    }

    var sheets = [], sm, sheetRe = /<sheet\b[^>]*>/g;
    while ((sm = sheetRe.exec(workbookXml))) {
      var sname = (sm[0].match(/name="([^"]*)"/) || [])[1];
      var rid = (sm[0].match(/r:id="([^"]+)"/) || [])[1];
      if (rid && rels[rid]) sheets.push({ name: decodeXml(sname || ''), path: rels[rid] });
    }

    var sst = parseSharedStrings(getText('xl/sharedStrings.xml'));

    var target = null;
    for (var i = 0; i < sheets.length && !target; i++) {
      var xml = getText(sheets[i].path);
      if (!xml) continue;
      var layout = detectMonthlyLayout(xml, sst);
      if (layout) target = { sheet: sheets[i], xml: xml, layout: layout };
    }
    if (!target) {
      throw new Error('مش لاقي في الشيت أعمدة أيام (1..31) مع عمود أسماء. ابعتلي شكل الشيت الشهري وأنا أظبطه.');
    }

    var layout = target.layout;
    var block = null;
    if (monthNumber) {
      for (var b = 0; b < layout.blocks.length; b++) {
        if (layout.blocks[b].month === monthNumber) { block = layout.blocks[b]; break; }
      }
    }
    if (!block) block = layout.blocks[layout.blocks.length - 1];

    // فهرسة المشاركات
    var byPhone = {}, byName = {}, nameKeys = [];
    participations.forEach(function (p) {
      if (p.phone) (byPhone[p.phone] = byPhone[p.phone] || []).push(p);
      if (p.nameKey) {
        if (!byName[p.nameKey]) nameKeys.push(p.nameKey);
        (byName[p.nameKey] = byName[p.nameKey] || []).push(p);
      }
    });

    function participationsFor(phone, nameKey) {
      if (phone && byPhone[phone]) return byPhone[phone];
      if (nameKey && byName[nameKey]) return byName[nameKey];
      if (!nameKey) return null;
      var hit = null;
      for (var k = 0; k < nameKeys.length; k++) {
        if (!tokenPrefixHit(nameKey, nameKeys[k])) continue;
        if (hit && hit !== nameKeys[k]) return null;
        hit = nameKeys[k];
      }
      return hit ? byName[hit] : null;
    }

    var nameRe = new RegExp('<c r="' + layout.nameCol + '\\d+"([^>]*?)(?:/>|>([\\s\\S]*?)<\\/c>)');
    var phoneRe = new RegExp('<c r="' + layout.phoneCol + '\\d+"([^>]*?)(?:/>|>([\\s\\S]*?)<\\/c>)');

    var chunks = [], last = 0, rowsMatched = 0, cellsFilled = 0, rowsSeen = 0, alreadyFilled = {};
    var preview = [];
    var matchedPeople = {};

    eachRow(target.xml, function (num, attrs, inner, start, end) {
      if (num < layout.firstDataRow) return;
      var nm = inner.match(nameRe);
      var nameText = nm ? String(cellText(nm[1] || '', nm[2] || '', sst)).trim() : '';
      if (!nameText) return;
      if (/اجمالي|إجمالي|total/i.test(nameText)) return;
      rowsSeen++;

      var pm = inner.match(phoneRe);
      var phone = pm ? normalizePhone(cellText(pm[1] || '', pm[2] || '', sst)) : '';
      var nameKey = normalizeName(nameText);

      var list = participationsFor(phone, nameKey);
      if (!list || !list.length) return;

      // الخلايا اللي فيها قيمة أصلًا في الشيت مبنلمسهاش
      var existing = {};
      var dayColSet = {};
      Object.keys(block.dayCols).forEach(function (d) { dayColSet[block.dayCols[d]] = true; });
      var cre = /<c r="([A-Z]+)\d+"([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g, cm;
      while ((cm = cre.exec(inner))) {
        if (!dayColSet[cm[1]]) continue;
        if (/<v>/.test(cm[4] || '')) existing[cm[1]] = true;
      }

      matchedPeople[phone || nameKey] = true;

      var days = {};
      list.forEach(function (p) {
        var col = block.dayCols[p.day];
        if (!col) return;
        if (existing[col]) { alreadyFilled[col] = true; return; }
        days[p.day] = 1;
      });
      if (!Object.keys(days).length) return;

      var fills = {};
      Object.keys(days).forEach(function (day) {
        fills[block.dayCols[day]] = days[day];
        cellsFilled++;
      });

      rowsMatched++;
      if (preview.length < 12) {
        preview.push({
          name: nameText,
          days: Object.keys(days).map(Number).sort(function (a, b) { return a - b; })
        });
      }

      var newInner = setCellsInRow(inner, num, fills, layout.styleByCol);
      chunks.push(target.xml.slice(last, start));
      chunks.push('<row' + attrs + '>' + newInner + '</row>');
      last = end;
    });
    chunks.push(target.xml.slice(last));

    // المشاركات اللي صاحبها مش موجود في الشيت الشهري
    var unmatched = {}, unmatchedCount = 0;
    participations.forEach(function (p) {
      var key = p.phone || p.nameKey;
      if (!key || matchedPeople[key]) return;
      if (unmatched[key]) return;
      unmatched[key] = true;
      unmatchedCount++;
    });

    files[target.sheet.path] = enc.encode(chunks.join(''));
    var out = fflate.zipSync(files, { level: 6 });

    return {
      bytes: out,
      sheetName: target.sheet.name,
      months: layout.blocks.map(function (b) { return { month: b.month, title: b.title }; }),
      month: block.month,
      rowsSeen: rowsSeen,
      rowsMatched: rowsMatched,
      cellsFilled: cellsFilled,
      unmatchedPeople: unmatchedCount,
      alreadyFilled: Object.keys(alreadyFilled).length,
      preview: preview
    };
  }

  var api = {
    ROLE_DATA: ROLE_DATA,
    parseRoleList: parseRoleList,
    ROLE_LABELS: ROLE_LABELS,
    ROLE_ORDER: ROLE_ORDER,
    normalizeName: normalizeName,
    normalizePhone: normalizePhone,
    parseDateValue: parseDateValue,
    buildIndex: buildIndex,
    readDailyRows: readDailyRows,
    analyzeDaily: analyzeDaily,
    buildPeopleTable: buildPeopleTable,
    fillMonthly: fillMonthly,
    detectMonthlyLayout: detectMonthlyLayout
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Masharekat = api;
})(typeof window !== 'undefined' ? window : globalThis);

  /* ---------------- الواجهة ---------------- */
  if (typeof document !== 'undefined' && window.Masharekat) (function () {
    var M = window.Masharekat;
    var state = {
      participations: null, month: null,
      monthlyBytes: null, monthlyName: '', monthlyBuffer: null, monthlyFileName: '',
      roles: { masoul: [], mashrou: [], ashbal: [] },
      dailyRows: null, dailyFileName: ''
    };

    function currentIndex() { return M.buildIndex(state.roles); }

    function rolesLoadedCount() {
      return (state.roles.masoul.length || 0) + (state.roles.mashrou.length || 0) + (state.roles.ashbal.length || 0);
    }

    function rolesReady() {
      return !!(state.roles.masoul.length && state.roles.mashrou.length && state.roles.ashbal.length);
    }

    var MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

    function el(id) { return document.getElementById(id); }

    function readFile(file) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve(fr.result); };
        fr.onerror = function () { reject(fr.error || new Error('مش قادر أقرا الملف.')); };
        fr.readAsArrayBuffer(file);
      });
    }

    function monthLabel(key) {
      if (!key) return '';
      var parts = key.split('-');
      var m = parseInt(parts[1], 10);
      return (MONTH_NAMES[m - 1] || '') + ' ' + parts[0];
    }

    function renderDaily(result, fileName) {
      el('dailyFileName').textContent = fileName;
      el('dailyPick').classList.add('loaded');
      el('totalNum').textContent = String(result.total);

      var tiles = el('roleTiles');
      tiles.innerHTML = '';
      M.ROLE_ORDER.forEach(function (role) {
        var tile = document.createElement('div');
        tile.className = 'tile' + (role === 'other' ? '' : ' accent');
        var label = document.createElement('span');
        label.className = 'tile-label';
        label.textContent = M.ROLE_LABELS[role];
        var num = document.createElement('span');
        num.className = 'tile-num';
        num.textContent = String(result.counts[role] || 0);
        tile.appendChild(label);
        tile.appendChild(num);
        tiles.appendChild(tile);
      });

      var notes = [];
      if (result.dupRemoved) notes.push('اتشال ' + result.dupRemoved + ' صف مكرر (نفس الشخص في نفس اليوم).');
      if (result.separators) notes.push('اتخطى ' + result.separators + ' صف فاصل.');
      if (result.noDate) notes.push('اتخطى ' + result.noDate + ' صف من غير تاريخ.');
      if (!rolesLoadedCount()) notes.push('مفيش قوايم أدوار محمّلة، فكله اتحسب تحت المتابعة.');
      if (result.month) notes.push('الشهر: ' + monthLabel(result.month) + '.');
      var ready = rolesReady();
      el('dailyLocked').hidden = ready;
      el('dailyNumbers').hidden = !ready;
      if (!ready) {
        var list = el('lockedList');
        list.innerHTML = '';
        [['مسؤول', state.roles.masoul], ['مشروع مسؤول', state.roles.mashrou], ['أشبال', state.roles.ashbal]].forEach(function (pair) {
          var li = document.createElement('li');
          var name = document.createElement('span');
          name.textContent = pair[0];
          var stateEl = document.createElement('span');
          var loaded = pair[1].length > 0;
          stateEl.className = loaded ? 'ok' : 'no';
          stateEl.textContent = loaded ? 'محمّلة' : 'ناقصة';
          li.appendChild(name);
          li.appendChild(stateEl);
          list.appendChild(li);
        });
        notes.unshift('الأرقام دي مش نهائية لحد ما التلات قوايم تتحمّل.');
      }

      el('dailyNote').textContent = notes.join(' ');
      el('dailyResult').hidden = false;
      if (el('panelPeople') && !el('panelPeople').hidden) renderPeople();

      // أي شيت شهري اتعمل قبل كده بقى قديم
      state.monthlyBytes = null;
      state.monthlyBuffer = null;
      el('monthlyResult').hidden = true;
      el('monthlyWarn').hidden = true;
      el('monthlyFileName').textContent = 'لسه مفيش ملف';
      el('monthlyPick').classList.remove('loaded');
      el('monthlyFile').value = '';
    }

    el('dailyFile').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      el('dailyFileName').textContent = 'بقرا الملف…';
      readFile(file).then(function (buffer) {
        try {
          var rows = M.readDailyRows(buffer);
          var result = M.analyzeDaily(rows, currentIndex());
          state.dailyRows = rows;
          state.dailyFileName = file.name;
          state.participations = result.participations;
          state.month = result.month;
          renderDaily(result, file.name);
        } catch (e) {
          el('dailyFileName').textContent = 'مش قادر أقرا الملف ده';
          alert('مش قادر أقرا الشيت. اتأكد إنه ملف إكسل (xlsx).');
        }
      }).catch(function () {
        el('dailyFileName').textContent = 'مش قادر أقرا الملف ده';
      });
    });

    function monthLabelOf(n) { return MONTH_NAMES[n - 1] || ''; }

    function renderMonthly(out, buffer, fileName) {
      var select = el('monthSelect');
      var months = out.months || [];
      if (months.length > 1 || (months[0] && months[0].title)) {
        select.innerHTML = '';
        months.forEach(function (m) {
          var opt = document.createElement('option');
          opt.value = m.month || '';
          opt.textContent = m.title || monthLabelOf(m.month) || 'الشهر';
          if (m.month === out.month) opt.selected = true;
          select.appendChild(opt);
        });
        el('monthRow').hidden = months.length < 2;
      } else {
        el('monthRow').hidden = true;
      }

      var dataMonth = state.month ? parseInt(state.month.slice(5, 7), 10) : null;
      var warn = el('monthlyWarn');
      if (out.month && dataMonth && out.month !== dataMonth) {
        warn.textContent = 'خد بالك: الداتا اللي رفعتها لشهر ' + monthLabelOf(dataMonth) + '، وانت بتملا ' + monthLabelOf(out.month) + '.';
        warn.hidden = false;
      } else {
        warn.hidden = true;
      }

      el('monthlySummary').innerHTML =
        'هيتملا <b>' + out.rowsMatched + '</b> متطوع في <b>' + out.cellsFilled + '</b> خلية.' +
        (out.alreadyFilled ? '<br>' + out.alreadyFilled + ' خلية كانت معمولة قبل كده ومسيبناهاش زي ما هي.' : '') +
        (out.unmatchedPeople ? '<br>' + out.unmatchedPeople + ' متطوع من الشيت اليومي مش موجودين في الشيت الشهري.' : '');

      var preview = el('monthlyPreview');
      preview.innerHTML = '';
      out.preview.forEach(function (row) {
        var div = document.createElement('div');
        div.className = 'preview-row';
        var name = document.createElement('span');
        name.className = 'preview-name';
        name.textContent = row.name;
        var days = document.createElement('span');
        days.className = 'preview-days';
        var shown = row.days.slice(0, 8).join('، ');
        days.textContent = row.days.length > 8 ? shown + ' …' : shown;
        div.appendChild(name);
        div.appendChild(days);
        preview.appendChild(div);
      });
      el('monthlyResult').hidden = false;
    }

    function runMonthly(monthNumber) {
      if (!state.monthlyBuffer || !state.participations) return;
      var warn = el('monthlyWarn');
      try {
        var out = M.fillMonthly(state.monthlyBuffer, state.participations, monthNumber);
        state.monthlyBytes = out.bytes;
        state.monthlyName = state.monthlyFileName.replace(/\.(xlsx|xlsm)$/i, '') + ' - متملا.xlsx';
        renderMonthly(out, state.monthlyBuffer, state.monthlyFileName);
      } catch (e) {
        warn.textContent = e && e.message ? e.message : 'مش قادر أقرا الشيت الشهري.';
        warn.hidden = false;
        el('monthlyResult').hidden = true;
      }
    }

    el('monthlyFile').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      var warn = el('monthlyWarn');
      if (!state.participations) {
        warn.textContent = 'ارفع الشيت اليومي الأول، عشان الشيت الشهري يتملا منه.';
        warn.hidden = false;
        ev.target.value = '';
        return;
      }
      warn.hidden = true;
      el('monthlyFileName').textContent = 'بقرا الملف…';
      readFile(file).then(function (buffer) {
        state.monthlyBuffer = buffer;
        state.monthlyFileName = file.name;
        el('monthlyFileName').textContent = file.name;
        el('monthlyPick').classList.add('loaded');
        var dataMonth = state.month ? parseInt(state.month.slice(5, 7), 10) : null;
        runMonthly(dataMonth);
      }).catch(function () {
        el('monthlyFileName').textContent = 'مش قادر أقرا الملف ده';
      });
    });

    el('monthSelect').addEventListener('change', function (ev) {
      var v = parseInt(ev.target.value, 10);
      runMonthly(isNaN(v) ? null : v);
    });

    el('monthlyDownload').addEventListener('click', function () {
      if (!state.monthlyBytes) return;
      var blob = new Blob([state.monthlyBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = state.monthlyName || 'الشيت الشهري - متملا.xlsx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    });
    /* ---- قوايم الأدوار (من جهاز المستخدم) ---- */
    function readTextFile(file) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.onerror = function () { reject(fr.error); };
        fr.readAsText(file);
      });
    }

    function recompute() {
      if (!state.dailyRows) return;
      var res = M.analyzeDaily(state.dailyRows, currentIndex());
      state.participations = res.participations;
      state.month = res.month;
      renderDaily(res, state.dailyFileName);
    }

    [['Masoul', 'masoul'], ['Mashrou', 'mashrou'], ['Ashbal', 'ashbal']].forEach(function (pair) {
      var input = el('roles' + pair[0]);
      input.addEventListener('change', function (ev) {
        var file = ev.target.files && ev.target.files[0];
        if (!file) return;
        readTextFile(file).then(function (text) {
          var list = M.parseRoleList(text);
          state.roles[pair[1]] = list;
          el('roles' + pair[0] + 'Name').textContent = list.length ? list.length + ' اسم' : 'ملف فاضي';
          input.parentNode.classList.toggle('loaded', list.length > 0);
          el('rolesWarn').hidden = true;
          recompute();
        });
      });
    });

    /* ---- التابات وجدول المشاركات ---- */
    function escapeHtml(s) {
      return String(s === null || s === undefined ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderPeople() {
      var people = M.buildPeopleTable(state.participations || [], el('roleFilter').value);
      var empty = el('peopleEmpty'), card = el('peopleCard');
      if (!state.participations || !state.participations.length) {
        empty.hidden = false;
        empty.textContent = 'ارفع الشيت اليومي الأول من تاب «الأرقام».';
        card.hidden = true;
        return;
      }
      if (!rolesReady()) {
        empty.hidden = false;
        empty.textContent = 'الجدول مقفول لحد ما التلات قوايم تتحمّل من تاب «الأرقام».';
        card.hidden = true;
        return;
      }
      empty.hidden = true;
      card.hidden = false;
      var total = people.reduce(function (s, p) { return s + p.total; }, 0);
      el('peopleSummary').innerHTML = '<b>' + people.length + '</b> متطوع — <b>' + total + '</b> مشاركة.';
      el('peopleTable').innerHTML = people.map(function (p) {
        var days = p.days.map(function (d) { return 'يوم ' + d; }).join('، ');
        return '<div class="prow"><div class="pmain">' +
          '<div class="pname">' + escapeHtml(p.name) + ' <span class="prole">' + M.ROLE_LABELS[p.role] + '</span></div>' +
          '<div class="pdays">' + days + '</div></div>' +
          '<div class="ptotal">' + p.total + '</div></div>';
      }).join('');
    }

    function showTab(which) {
      var numbers = which === 'numbers';
      el('tabNumbers').classList.toggle('is-active', numbers);
      el('tabPeople').classList.toggle('is-active', !numbers);
      el('panelNumbers').hidden = !numbers;
      el('panelPeople').hidden = numbers;
      if (!numbers) renderPeople();
      window.scrollTo(0, 0);
    }

    el('tabNumbers').addEventListener('click', function () { showTab('numbers'); });
    el('tabPeople').addEventListener('click', function () { showTab('people'); });
    el('roleFilter').addEventListener('change', renderPeople);

    el('peopleDownload').addEventListener('click', function () {
      if (!rolesReady()) return;
      var people = M.buildPeopleTable(state.participations || [], el('roleFilter').value);
      if (!people.length) return;
      var rows = [['الاسم', 'الدور', 'الأيام', 'عدد المشاركات']];
      people.forEach(function (p) {
        rows.push([
          p.name,
          M.ROLE_LABELS[p.role],
          p.days.map(function (d) { return 'يوم ' + d; }).join('، '),
          p.total
        ]);
      });
      var ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = [{ wch: 32 }, { wch: 14 }, { wch: 42 }, { wch: 13 }];
      var wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'المشاركات');
      wb.Workbook = { Views: [{ RTL: true }] };
      XLSX.writeFile(wb, 'مشاركات المتطوعين.xlsx');
    });

  })();
