/* ============================================================
   HHpro - MINI & MULTI SPLITS product extension
   ------------------------------------------------------------
   One product for the 1:1 mini splits (MINI SPLITS tab) and the
   multi splits (MULTI SPLITS tab, ~28,000 systems stored compactly
   and rebuilt by data.js expandCompactSelections). Multi-row
   (multi-indoor-unit) rendering is handled generically by base.js
   via computeCellLayout.

   afterLoad moves saved items off pre-Nov-2026 multi split ids
   (the old ...AVJU9 outdoor models) onto their new systems, using
   the JSON's selectionAliases (see convert_to_json.py).

   System type switch (browse page, stacked left of the photo cards):
   - prepareData adds a SYSTEM TYPE filter to every system,
     "1:1 Mini Splits" (one indoor unit) or "Multi Splits" (2-5).
     It has no dropdown (data.js galleryOnlyFilters); the two
     buttons are its control.
   - The page opens on the two buttons alone (browseGate): no
     filter bar, photo cards or schedule until one is picked.
   - Multi Splits: dropdown filters only. 1:1 Mini Splits: the
     photo cards (TYPE (INDOOR UNIT #1), 1:1 indoor unit types,
     one Wall Mounted card for every wall series) plus the dropdowns.
   - prepareData also adds INDOOR UNIT STYLE ("Wall Mounted" for
     every wall series, else the type) and WALL MOUNTED SERIES (the
     wallSeriesGuide row name: Oterra covers Oterra HP and AC). Both
     are gallery-only. The Wall Mounted card sets INDOOR UNIT STYLE.
   - While Wall Mounted is selected, the wall mounted series guide
     (data.js wallSeriesGuide) shows under the cards: sizes,
     efficiency and line sets from the data, operating ranges and
     other differences from the manuals. It is the series picker
     (WALL MOUNTED SERIES, a list of names): a checkbox per series
     for one or more, or a click on a name for that series alone.
     The schedule stays hidden (browseGate) until one is picked.

   Mini splits DO customize which filters are visible:
   - By default, all "(INDOOR UNIT #n)" filters are hidden.
   - Once the user picks a value for NUMBER OF INDOOR UNITS,
     the SIZE and TYPE filters for indoor units 1..N are added
     back to the filter bar automatically.
   - Changing the value of NUMBER OF INDOOR UNITS (or clearing it
     to "All") updates the visible filters again - any extra
     filter values the user had set that no longer apply get
     cleared automatically by base.js.
   ============================================================ */

(function () {
    'use strict';
    window.HHpro = window.HHpro || {};
    HHpro.ProductExtensions = HHpro.ProductExtensions || {};

    // Detects filter names like "SIZE (INDOOR UNIT #1)" or "TYPE (INDOOR UNIT #3)"
    var PER_UNIT_FILTER_RE = /INDOOR UNIT #\d/;

    var TYPE_1_FILTER = 'TYPE (INDOOR UNIT #1)';
    var UNIT_COUNT_FILTER = 'NUMBER OF INDOOR UNITS';

    // The site-made system type filter and its two values (also listed in
    // data.js galleryOnlyFilters).
    var SYSTEM_FILTER = 'SYSTEM TYPE';
    var SINGLE = '1:1 Mini Splits';
    var MULTI = 'Multi Splits';
    // Site-made wall mounted filters (data.js galleryOnlyFilters).
    var STYLE_FILTER = 'INDOOR UNIT STYLE';
    var SERIES_FILTER = 'WALL MOUNTED SERIES';
    var WALL = 'Wall Mounted';

    var SYSTEM_BUTTONS = [
        { value: SINGLE, sub: 'One indoor unit' },
        { value: MULTI,  sub: '2 to 5 indoor units' }
    ];

    HHpro.ProductExtensions.mini_splits = {
        // Once per load: tag every system with its SYSTEM TYPE. The filter
        // goes last so the cart label still leads with SIZE (OUTDOOR UNIT).
        prepareData: function (data) {
            var cols = data.filterColumns || (data.filterColumns = []);
            [SYSTEM_FILTER, STYLE_FILTER, SERIES_FILTER].forEach(function (name) {
                if (!cols.some(function (fc) { return fc.name === name; })) {
                    cols.push({ name: name, col: null });
                }
            });
            var seriesOf = wallSeriesByType(HHpro.Data.getProduct('mini_splits'));
            (data.selections || []).forEach(function (sel) {
                var row0 = sel.rows && sel.rows[0];
                if (!row0) return;
                var fd = row0.filterData || (row0.filterData = {});
                fd[SYSTEM_FILTER] = sel.rows.length > 1 ? MULTI : SINGLE;
                // Style / series: 1:1 systems only (the gallery is 1:1 only).
                if (sel.rows.length > 1) return;
                var type = fd[TYPE_1_FILTER];
                if (type === null || type === undefined || type === '' || type === '-') return;
                var series = seriesOf[String(type)];
                fd[STYLE_FILTER] = series ? WALL : String(type);
                if (series) fd[SERIES_FILTER] = series.name;
            });
        },

        // Every time the JSON is handed out: an open cart / project item on
        // a retired selection id moves to the system it was aliased to, and
        // its cart label is rebuilt (it named the old outdoor model).
        afterLoad: function (data) {
            var aliases = data && data.selectionAliases;
            if (!aliases || !HHpro.Cart || !HHpro.Cart.migrateItems) return;
            var product = HHpro.Data.getProduct('mini_splits');
            HHpro.Cart.migrateItems(function (it) {
                if (!it || it.productKey !== 'mini_splits') return false;
                var to = aliases[it.selectionId];
                if (!to) return false;
                it.selectionId = to;
                var sel = findSelection(data, to);
                if (sel && HHpro.Cart.computeLabel) {
                    it.label = HHpro.Cart.computeLabel(product, sel, data);
                }
                return true;
            });
        },

        /**
         * Return the subset of filter columns that should be shown right now
         * based on the current filter values.
         *
         * @param {Array} allFilters     - every filter column defined in the JSON
         * @param {Object} currentFilters - { filterName: value or null } of
         *                                  the filters that already have values
         * @returns {Array} ordered list of filter columns to render
         */
        getVisibleFilters: function (allFilters, currentFilters) {
            // Step 1: always show the filters that aren't per-indoor-unit
            var base = allFilters.filter(function (fc) {
                return !PER_UNIT_FILTER_RE.test(fc.name);
            });

            // Step 2: if NUMBER OF INDOOR UNITS has a value, reveal the
            // matching indoor-unit filters (sizes first, then types)
            var n = currentFilters[UNIT_COUNT_FILTER];
            var count = parseInt(n, 10);
            if (!isNaN(count) && count > 0) {
                for (var i = 1; i <= count; i++) {
                    var size = findFilter(allFilters, 'SIZE (INDOOR UNIT #' + i + ')');
                    if (size) base.push(size);
                }
                for (var j = 1; j <= count; j++) {
                    var type = findFilter(allFilters, 'TYPE (INDOOR UNIT #' + j + ')');
                    if (type) base.push(type);
                }
            }

            // Step 3: any per-unit filter that already HOLDS a value stays
            // visible even when NUMBER OF INDOOR UNITS is "All" - the type
            // gallery sets TYPE (INDOOR UNIT #1) directly, and hiding a
            // filter would clear its value (base.js prunes hidden filters).
            allFilters.forEach(function (fc) {
                if (!PER_UNIT_FILTER_RE.test(fc.name)) return;
                if (base.indexOf(fc) !== -1) return;
                var v = currentFilters[fc.name];
                if (v !== null && v !== undefined) base.push(fc);
            });

            return base;
        },

        // Nothing to browse until a system type is picked: the page opens
        // on the two buttons alone (base.js hides the filter bar, status
        // line and schedule while this returns a prompt). Same for Wall
        // Mounted until a series is picked in the guide.
        browseGate: function (filterValues) {
            var v = filterValues[SYSTEM_FILTER];
            if (v !== null && v !== undefined && v !== '') {
                // Wall Mounted: a series has to be picked in the guide.
                var product = HHpro.Data.getProduct('mini_splits');
                var get = { getFilterValue: function (name) { return filterValues[name]; } };
                if (!isWallSelected(product, get) || currentWallSeries(product, get).length) return null;
                return {
                    title: 'Select a wall mounted series above to see selections.',
                    hint: 'Check one or more series, or click a series name to show only that one.'
                };
            }
            return {
                title: 'Pick 1:1 Mini Splits or Multi Splits above to see selections.',
                hint: '1:1 Mini Splits have one indoor unit per outdoor unit. ' +
                      'Multi Splits run 2 to 5 indoor units off one outdoor unit.'
            };
        },

        // TYPE (INDOOR UNIT #1) names the series picked in the guide rather
        // than "All", so it doesn't look like a type is still to be picked.
        // Picking a type in it narrows to that type; this option goes back
        // to every picked series.
        allOptionLabel: function (name, filterValues) {
            if (name !== TYPE_1_FILTER) return null;
            var names = [].concat(filterValues[SERIES_FILTER] || []);
            if (!names.length) return null;
            return 'Selected: ' + (names.length > 3 ? names.length + ' series' : names.join(', '));
        },

        /**
         * Above the filter bar: the system type switch (1:1 Mini Splits /
         * Multi Splits) beside the indoor unit type photo cards (same look
         * and mechanics as the diffuser model gallery, compact size), and
         * under them the wall mounted series guide.
         * - The cards show only while 1:1 Mini Splits is selected.
         * - Clicking a card sets TYPE (INDOOR UNIT #1) to that type;
         *   clicking the active card clears it.
         * - The guide (data.js wallSeriesGuide) shows while a wall mounted
         *   type is selected.
         */
        buildIntroSection: function (product, data, api) {
            var stack = document.createElement('div');
            stack.className = 'ms-intro-stack';

            var wrap = document.createElement('div');
            wrap.className = 'ms-intro';
            stack.appendChild(wrap);

            wrap.appendChild(buildSystemSwitch(data, api));

            var cards = (product && product.typeGallery) || [];
            if (!cards.length) return stack;

            var gallery = document.createElement('div');
            gallery.className = 'model-gallery model-gallery-compact';

            cards.forEach(function (cardDef) {
                var wallCard = !!cardDef.wallSeries;
                var type = wallCard ? null : String(cardDef.type);
                var caption = String(cardDef.label || type);

                var card = document.createElement('button');
                card.type = 'button';
                card.className = 'model-card';
                card.title = wallCard
                    ? 'Compare the 1:1 wall mounted series and pick one or more'
                    : 'Show only 1:1 mini splits with a ' + caption + ' indoor unit';

                var imgBox = document.createElement('div');
                imgBox.className = 'model-card-image';
                var img = new Image();
                img.alt = caption;
                img.src = cardDef.picture;
                imgBox.appendChild(img);
                card.appendChild(imgBox);

                var label = document.createElement('div');
                label.className = 'model-card-label';
                label.textContent = caption;
                card.appendChild(label);

                function isActive() {
                    if (wallCard) return isWallSelected(product, api);
                    return String(api.getFilterValue(TYPE_1_FILTER) || '') === type;
                }
                function syncActive() {
                    card.classList.toggle('is-active', isActive());
                }
                syncActive();
                api.onFilterChange(syncActive);

                card.addEventListener('click', function () {
                    var values = {};
                    if (isActive()) {
                        // Clicking the selected card clears it.
                        values[TYPE_1_FILTER] = null;
                        values[STYLE_FILTER] = null;
                        values[SERIES_FILTER] = null;
                        api.setFilters(values);
                        return;
                    }
                    values[TYPE_1_FILTER] = type;
                    values[STYLE_FILTER] = wallCard ? WALL : null;
                    values[SERIES_FILTER] = null;
                    values[SYSTEM_FILTER] = SINGLE;
                    setFiltersKeepingMatches(data, api, values);
                });

                gallery.appendChild(card);
            });

            // The photo cards show only while 1:1 Mini Splits is selected.
            // Without them the two buttons sit side by side (one short
            // row) instead of stacked beside the cards.
            function syncGallery() {
                gallery.hidden = systemValue(api) !== SINGLE;
                wrap.classList.toggle('is-compact', gallery.hidden);
            }
            syncGallery();
            api.onFilterChange(syncGallery);

            wrap.appendChild(gallery);

            var guide = buildWallSeriesGuide(product, data, api);
            if (guide) stack.appendChild(guide);
            return stack;
        }
    };

    // The wall mounted series picked in the guide (a list of names, []
    // for none): also picks 1:1 Mini Splits and Wall Mounted, and drops
    // any other filter the person set that one of the series has no match
    // for (a 3 ton size when adding a series that stops at 2 tons), so
    // every checked series shows in the schedule. With none, it drops
    // filters only one series matches: that series would be picked again
    // automatically and its box could never be cleared.
    function pickWallSeries(data, api, names) {
        var values = {};
        values[SERIES_FILTER] = names.length ? names : null;
        values[STYLE_FILTER] = WALL;
        values[TYPE_1_FILTER] = null;
        values[SYSTEM_FILTER] = SINGLE;
        setFiltersKeepingMatches(data, api, values, function (matches) {
            var found = {};
            matches.forEach(function (sel) { found[sel.rows[0].filterData[SERIES_FILTER]] = true; });
            return Object.keys(found).length >= (names.length || 2);
        });
    }

    // { TYPE (INDOOR UNIT #1) value: wallSeriesGuide row }.
    function wallSeriesByType(product) {
        var out = {};
        ((product && product.wallSeriesGuide) || []).forEach(function (s) {
            (s.types || []).forEach(function (t) { out[t] = s; });
        });
        return out;
    }

    // The wall mounted series rows in effect, in guide order: the WALL
    // MOUNTED SERIES filter (one name or a list), else the row of the TYPE
    // (INDOOR UNIT #1) value (picked in the dropdown or by the need
    // search). [] when none is.
    function currentWallSeries(product, api) {
        var names = [].concat(api.getFilterValue(SERIES_FILTER) || []);
        var rows = ((product && product.wallSeriesGuide) || []).filter(function (s) {
            return names.indexOf(s.name) !== -1;
        });
        if (rows.length) return rows;
        var byType = wallSeriesByType(product)[String(api.getFilterValue(TYPE_1_FILTER) || '')];
        return byType ? [byType] : [];
    }

    // Wall Mounted selected (1:1 only): the style, a series or a wall type.
    function isWallSelected(product, api) {
        if (systemValue(api) !== SINGLE) return false;
        return String(api.getFilterValue(STYLE_FILTER) || '') === WALL ||
               currentWallSeries(product, api).length > 0;
    }

    // api.setFilters(values), keeping each other filter the person set
    // (not auto-picked) only while systems still match it together with
    // values and the filters kept before it. `enough(matches)` can ask for
    // more than one match.
    function setFiltersKeepingMatches(data, api, values, enough) {
        var kept = {};
        Object.keys(values).forEach(function (k) {
            if (values[k] !== null && values[k] !== undefined) kept[k] = values[k];
        });
        (data.filterColumns || []).forEach(function (fc) {
            if (fc.name in values) return;
            var v = api.getFilterValue(fc.name);
            if (v === null || v === undefined || api.isAutoFilter(fc.name)) return;
            var test = {};
            Object.keys(kept).forEach(function (k) { test[k] = kept[k]; });
            test[fc.name] = v;
            var matches = HHpro.Schedule.applyFilters(data.selections || [], test);
            if (enough ? enough(matches) : matches.length) {
                kept[fc.name] = v;
            } else {
                values[fc.name] = null;
            }
        });
        api.setFilters(values);
    }

    // ---------------------------------------------------------------
    // Wall mounted series guide
    // ---------------------------------------------------------------

    var TON_FRACTIONS = { 0.25: '\u00BC', 0.5: '\u00BD', 0.75: '\u00BE' };

    // 0.75 -> "3/4" glyph, 1.5 -> "1 1/2" glyph, 2 -> "2".
    function formatTons(t) {
        var whole = Math.floor(t);
        var frac = TON_FRACTIONS[Math.round((t - whole) * 100) / 100] || '';
        if (!frac) return String(t);
        return (whole ? String(whole) : '') + frac;
    }

    function tonRange(list) {
        if (!list.length) return '';
        var lo = list[0], hi = list[list.length - 1];
        return lo === hi ? formatTons(lo) : formatTons(lo) + '-' + formatTons(hi);
    }

    function numRange(list, digits) {
        if (!list.length) return '-';
        var lo = Math.min.apply(null, list), hi = Math.max.apply(null, list);
        return lo === hi ? lo.toFixed(digits) : lo.toFixed(digits) + '-' + hi.toFixed(digits);
    }

    // Per series row: the sizes, SEER2 / EER2 / HSPF2 ranges and line set
    // limits of its 1:1 systems in the schedule data.
    function seriesFacts(data, types) {
        var want = {};
        types.forEach(function (t) { want[t] = true; });
        var tons = {}, seer = [], eer = [], hspf = [], lines = {};
        (data.selections || []).forEach(function (sel) {
            if (!sel.rows || sel.rows.length !== 1) return;
            var row = sel.rows[0];
            var fd = row.filterData || {};
            if (!want[String(fd[TYPE_1_FILTER])]) return;
            var t = parseFloat(fd['SIZE (OUTDOOR UNIT)']);
            if (!isNaN(t)) tons[t] = true;
            // SEER2/EER2/HSPF2 column: "21.0 / 12.5 / 10.2" ("-" when
            // cooling only).
            var ratings = [seer, eer, hspf];
            String((row.scheduleData || {}).T || '').split('/').forEach(function (part, i) {
                var n = parseFloat(part);
                if (!isNaN(n) && ratings[i]) ratings[i].push(n);
            });
            var rd = row.refrigerantData || {};
            var v = rd['MAX VERTICAL SEPARATION (ODU TO IDU) (FT)'];
            var tot = rd['MAX TOTAL LINE SET (FT)'];
            if (v !== undefined && tot !== undefined && !isNaN(t)) {
                var key = v + '|' + tot;
                (lines[key] = lines[key] || { v: v, tot: tot, tons: [] }).tons.push(t);
            }
        });
        var tonList = Object.keys(tons).map(Number).sort(function (a, b) { return a - b; });
        var groups = Object.keys(lines).map(function (k) {
            var g = lines[k];
            g.tons = g.tons.filter(function (x, i, a) { return a.indexOf(x) === i; })
                           .sort(function (a, b) { return a - b; });
            return g;
        }).sort(function (a, b) { return a.tons[0] - b.tons[0]; });
        return {
            sizes: tonRange(tonList),
            seer: numRange(seer, 1),
            eer: numRange(eer, 1),
            hspf: numRange(hspf, 1),
            lines: groups.map(function (g) {
                var txt = g.v + "' / " + g.tot + "'";
                return groups.length > 1 ? txt + ' (' + tonRange(g.tons) + ' T)' : txt;
            })
        };
    }

    // One line per entry; with `muteRest`, lines after the first are the
    // smaller, muted qualifiers ("To -4F with wind baffle").
    function cellLines(td, lines, muteRest) {
        (lines || []).forEach(function (line, i) {
            var div = document.createElement('div');
            if (muteRest && i > 0) div.className = 'ms-wg-sub';
            fillLine(div, line);
            td.appendChild(div);
        });
    }

    // A guide line: a string, or { text, highlight: true } for a
    // limitation that should stand out.
    function fillLine(el, line) {
        if (!line || !line.highlight) {
            el.textContent = line && line.text !== undefined ? line.text : line;
            return;
        }
        var mark = document.createElement('mark');
        mark.className = 'ms-wg-flag';
        mark.textContent = line.text;
        el.appendChild(mark);
    }

    var GUIDE_COLLAPSED_KEY = 'hhpro.msWallGuideCollapsed';

    function isGuideCollapsed() {
        try { return sessionStorage.getItem(GUIDE_COLLAPSED_KEY) === '1'; } catch (e) { return false; }
    }

    function setGuideCollapsed(on) {
        try { sessionStorage.setItem(GUIDE_COLLAPSED_KEY, on ? '1' : '0'); } catch (e) { /* private mode */ }
    }

    // The guide panel. Built once; shown while Wall Mounted (and 1:1 Mini
    // Splits) is selected, with the picked series' rows checked and marked.
    // Until one is picked the heading asks for it. Each row's checkbox
    // adds / removes that series; its name shows that series alone.
    function buildWallSeriesGuide(product, data, api) {
        var series = (product && product.wallSeriesGuide) || [];
        if (!series.length) return null;

        var panel = document.createElement('section');
        panel.className = 'ms-wall-guide';
        panel.setAttribute('aria-label', 'Wall mounted series comparison');

        var head = document.createElement('div');
        head.className = 'ms-wg-head';
        var h = document.createElement('h2');
        h.className = 'ms-wg-title';
        head.appendChild(h);
        var sub = document.createElement('p');
        sub.className = 'ms-wg-intro';
        head.appendChild(sub);
        // With series picked: which ones ("Showing Oterra, Aurora").
        var picked = document.createElement('p');
        picked.className = 'ms-wg-picked';
        picked.hidden = true;
        head.appendChild(picked);
        // Fold the table to get to the schedule under it, or open it again.
        // Only there once a series is picked: before that there is no
        // schedule to show.
        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'ms-wg-toggle';
        toggle.addEventListener('click', function () {
            setGuideCollapsed(!isGuideCollapsed());
            syncCollapsed();
        });
        head.appendChild(toggle);
        panel.appendChild(head);

        var body = document.createElement('div');
        body.className = 'ms-wg-body';
        panel.appendChild(body);

        var scroller = document.createElement('div');
        scroller.className = 'ms-wg-scroll';
        var table = document.createElement('table');
        table.className = 'ms-wg-table';

        var thead = document.createElement('thead');
        var hr = document.createElement('tr');
        ['Select', 'Series', 'Sizes (tons)', 'SEER2 / EER2 / HSPF2', 'Max line set (vertical / total)',
         'Cooling operating range (outdoor)', 'Heating operating range (outdoor)',
         'Indoor unit width', 'Other differences'].forEach(function (text) {
            var th = document.createElement('th');
            th.scope = 'col';
            th.textContent = text;
            hr.appendChild(th);
        });
        thead.appendChild(hr);
        table.appendChild(thead);

        var tbody = document.createElement('tbody');
        var rows = [];
        var keepOpen = false;   // true while a checkbox changes the filters
        series.forEach(function (s) {
            var facts = seriesFacts(data, s.types || []);
            var tr = document.createElement('tr');

            var checkTd = document.createElement('td');
            checkTd.className = 'ms-wg-check';
            // The label fills the cell, so a near miss still ticks the box.
            var checkLabel = document.createElement('label');
            var check = document.createElement('input');
            check.type = 'checkbox';
            check.setAttribute('aria-label', 'Show ' + s.name + ' selections');
            check.addEventListener('change', function () {
                var names = currentWallSeries(product, api)
                    .filter(function (row) { return row !== s; })
                    .map(function (row) { return row.name; });
                if (check.checked) names.push(s.name);
                names = series.map(function (row) { return row.name; })
                    .filter(function (n) { return names.indexOf(n) !== -1; });
                // The table stays open, so more series can be checked.
                keepOpen = true;
                pickWallSeries(data, api, names);
                keepOpen = false;
            });
            checkLabel.appendChild(check);
            checkTd.appendChild(checkLabel);
            tr.appendChild(checkTd);

            var nameTd = document.createElement('th');
            nameTd.scope = 'row';
            nameTd.className = 'ms-wg-series';
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ms-wg-pick';
            btn.textContent = s.name;
            btn.title = 'Show only ' + s.name + ' wall mounted selections';
            btn.addEventListener('click', function () {
                // Straight to this series' schedule.
                setGuideCollapsed(true);
                pickWallSeries(data, api, [s.name]);
            });
            nameTd.appendChild(btn);
            var best = document.createElement('div');
            best.className = 'ms-wg-best';
            best.textContent = s.bestFor || '';
            nameTd.appendChild(best);
            tr.appendChild(nameTd);

            var td;
            td = document.createElement('td');
            td.className = 'ms-wg-num';
            td.textContent = facts.sizes || '-';
            tr.appendChild(td);

            td = document.createElement('td');
            td.className = 'ms-wg-num';
            cellLines(td, [facts.seer + ' / ' + facts.eer + ' / ' + facts.hspf]);
            tr.appendChild(td);

            td = document.createElement('td');
            td.className = 'ms-wg-num';
            cellLines(td, facts.lines.length ? facts.lines : ['-']);
            tr.appendChild(td);

            td = document.createElement('td');
            cellLines(td, s.cooling, true);
            tr.appendChild(td);

            td = document.createElement('td');
            cellLines(td, s.heating, true);
            tr.appendChild(td);

            td = document.createElement('td');
            td.textContent = s.width || '-';
            tr.appendChild(td);

            td = document.createElement('td');
            var ul = document.createElement('ul');
            ul.className = 'ms-wg-notes';
            (s.notes || []).forEach(function (n) {
                var li = document.createElement('li');
                fillLine(li, n);
                ul.appendChild(li);
            });
            td.appendChild(ul);
            tr.appendChild(td);

            tbody.appendChild(tr);
            rows.push({ tr: tr, check: check, series: s });
        });
        table.appendChild(tbody);
        scroller.appendChild(table);
        body.appendChild(scroller);

        var foot = document.createElement('p');
        foot.className = 'ms-wg-foot';
        foot.textContent = 'Line set limits are from the outdoor unit data. Operating ranges are ' +
            'outdoor air: cooling in \u00B0F dry bulb, heating in \u00B0F wet bulb. ' +
            'See each series\' engineering manual (Docs) for full details.';
        body.appendChild(foot);

        function syncCollapsed() {
            var collapsed = isGuideCollapsed();
            body.hidden = collapsed;
            sub.hidden = collapsed;
            panel.classList.toggle('is-collapsed', collapsed);
            toggle.textContent = collapsed ? 'Change series / compare' : 'View schedule';
            toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        }

        // Open while no series is picked. Checking boxes leaves it open
        // ("View schedule" folds it); a series picked any other way (its
        // name, the search by need, the only one matching the filters)
        // folds it so the schedule moves up.
        var hadSeries = false;
        function sync() {
            var show = isWallSelected(product, api);
            var current = show ? currentWallSeries(product, api) : [];
            var picking = !current.length;

            // The type picked in the dropdown can narrow the checked series
            // to one. If that series is then removed (its chip), the type
            // goes too, rather than leaving an empty schedule.
            var typeSeries = wallSeriesByType(product)[String(api.getFilterValue(TYPE_1_FILTER) || '')];
            if (typeSeries && !picking && current.indexOf(typeSeries) === -1) {
                var drop = {};
                drop[TYPE_1_FILTER] = null;
                api.setFilters(drop);   // runs sync again
                return;
            }
            panel.hidden = !show;
            if (picking) setGuideCollapsed(false);
            else if (!hadSeries && !keepOpen) setGuideCollapsed(true);
            hadSeries = !picking;

            panel.classList.toggle('is-picking', picking);
            h.textContent = picking
                ? 'Select one or more wall mounted series to continue'
                : 'Wall mounted series - key differences';
            sub.textContent = picking
                ? 'Check the box next to each series you want, or click a series name to go straight to it.'
                : 'Check more series to add them, or click a series name to show only that one.';
            picked.hidden = picking;
            var pickedNames = current.map(function (s) { return s.name; }).join(', ');
            picked.textContent = picking ? ''
                : (typeSeries && current.length > 1)
                    ? 'Showing ' + typeSeries.name + ' only (selected: ' + pickedNames + ')'
                    : 'Showing ' + pickedNames;
            toggle.hidden = picking;
            rows.forEach(function (r) {
                var active = current.indexOf(r.series) !== -1;
                r.tr.classList.toggle('is-active', active);
                r.check.checked = active;
            });
            syncCollapsed();
        }
        sync();
        api.onFilterChange(sync);
        return panel;
    }

    function systemValue(api) {
        var v = api.getFilterValue(SYSTEM_FILTER);
        return (v === null || v === undefined) ? null : String(v);
    }

    // The two system type buttons. Choosing one keeps the outdoor unit
    // filters the user picked (when the new type has a match for them) and
    // clears the indoor unit ones (NUMBER OF INDOOR UNITS, the per-unit
    // SIZE / TYPE filters), since those differ between 1:1 and multi.
    // Clicking the selected button clears the system type and the indoor
    // unit filters, so it can't be re-picked automatically.
    function buildSystemSwitch(data, api) {
        var group = document.createElement('div');
        group.className = 'ms-system-switch';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'System type');

        SYSTEM_BUTTONS.forEach(function (def) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ms-system-btn';

            var title = document.createElement('span');
            title.className = 'ms-system-title';
            title.textContent = def.value;
            btn.appendChild(title);

            var sub = document.createElement('span');
            sub.className = 'ms-system-sub';
            sub.textContent = def.sub;
            btn.appendChild(sub);

            function sync() {
                var active = systemValue(api) === def.value;
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
            sync();
            api.onFilterChange(sync);

            btn.addEventListener('click', function () {
                var current = systemValue(api);
                var values = indoorUnitResets(data);
                if (current === def.value) {
                    values[SYSTEM_FILTER] = null;
                    api.setFilters(values);
                    return;
                }
                values[SYSTEM_FILTER] = def.value;
                // Outdoor unit filters the user set: keep each one only if
                // systems of the new type still match it.
                setFiltersKeepingMatches(data, api, values);
            });

            group.appendChild(btn);
        });
        return group;
    }

    // { filterName: null } for NUMBER OF INDOOR UNITS and every per-unit
    // filter.
    function indoorUnitResets(data) {
        var out = {};
        (data.filterColumns || []).forEach(function (fc) {
            if (fc.name === UNIT_COUNT_FILTER || PER_UNIT_FILTER_RE.test(fc.name) ||
                fc.name === STYLE_FILTER || fc.name === SERIES_FILTER) {
                out[fc.name] = null;
            }
        });
        return out;
    }

    function findSelection(data, id) {
        var sels = (data && data.selections) || [];
        for (var i = 0; i < sels.length; i++) {
            if (sels[i].id === id) return sels[i];
        }
        return null;
    }

    function findFilter(filters, name) {
        for (var i = 0; i < filters.length; i++) {
            if (filters[i].name === name) return filters[i];
        }
        return null;
    }
})();
