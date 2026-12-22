/* ============================================================
   HHpro - Product view (shared base)
   ------------------------------------------------------------
   Renders any product page: header, title, filter bar, and
   schedule table. All four product types share this base; any
   per-product customization lives in HHpro.ProductExtensions[key].

   Call via:
       HHpro.App.showView('product', { productKey: 'gas_packs' });

   Supported per-product extension hooks (in ProductExtensions[key]):
     getVisibleFilters(allFilters, currentFilters, data)
         Returns the subset of filter columns that should be shown
         right now. Called after every filter change, so filters
         can be added/removed dynamically (used by mini_splits to
         reveal per-indoor-unit filters once the user picks a value
         for NUMBER OF INDOOR UNITS, and by the LC RTUs to hide gas
         heat / HGRH when they don't apply to the units in view).
     formatScheduleCellValue(colLetter, value)
         Per-column override for how a schedule data cell is
         rendered. Return a string to use that string verbatim, or
         undefined to fall through to the default String(value)
         formatting. Applied identically on the browse schedule,
         the project view schedule, and the XLSX/PDF export so the
         displayed value is consistent everywhere.
     decorateScheduleCell(td, colLetter, ctx)
         Browse page only: called after a value cell is painted (and
         again on every repaint) to add something beside the value,
         e.g. the LC RTU airflow "?" in the ESP cell. ctx = { data,
         selection, overrides }, overrides = the design values laid
         over the row ({} when none). The project view and the
         exports never call it.
     rowActionButtons(getSel, data)
         Extra buttons for a row's Actions cell, after Docs (e.g.
         the LC RTU "Configure"). getSel() returns the selection the
         row is showing now (kW / heat size dropdowns swap it).
         Returns an array of elements, or null for none.
     browseGate(filterValues, data)
         Browse page only: return { title, hint } to hold the page on a
         prompt instead of a schedule - the filter bar, chips, status
         line and schedule all hide until the hook returns null (mini
         splits wait for 1:1 Mini Splits or Multi Splits to be picked).
         Skipped while a model filter (quick lookup) or a Design
         Search row to focus is in play.
     allOptionLabel(filterName, filterValues)
         Browse page only: text for a dropdown's "All" option when a
         pick made elsewhere already limits it (mini split wall series
         checked in the guide), so it doesn't read as unset. The
         dropdown is then marked as set. null = plain "All".
     generatedDocs(selection, data)
         Documents built in the browser for a row, read at click
         time: [{ name, filename, generate }] (see docs.js), or null.
         Submittal opens them beside the PDFs; Docs lists them (the
         LC RTU performance sheet for a row on design values).

   Filter behavior:
     - Cascading dropdowns: each dropdown's options reflect what's
       achievable given the OTHER filters' current values.
     - Auto-select: after every change, if any remaining filter has
       only a single remaining option, that option is auto-picked.
       Auto-picks cascade and reset on any user change.

   Schedule cell merging:
     - Multi-row selections (mini-splits with 2+ indoor units) use
       vertical rowspan where only row 0 has a value for a column.
     - Horizontal colspans come from the JSON's scheduleCellSpans
       map (e.g. Mini Splits row where J:L "Voltage/MCA/MOP" is
       merged for "Indoor Powered From Outdoor Unit").

   Auto-fit:
     - After rendering, if the table's natural width exceeds the
       viewport, a uniform CSS `zoom` is applied so the whole table
       fits the width of the screen. Clamped at 0.6.

   Action buttons (per row):
     - Select:    HHpro.Cart.addItem (first click may show the
                  project-or-cart prompt modal)
     - Submittal: HHpro.Docs.openSubmittal - opens every submittal
                  PDF for the selection (one tab per unique PDF)
     - Docs:      HHpro.Docs.openDocsModal - popup with every
                  available document for the selection
   ============================================================ */

(function () {
    'use strict';

    window.HHpro = window.HHpro || {};
    HHpro.Views = HHpro.Views || {};
    HHpro.ProductExtensions = HHpro.ProductExtensions || {};

    // Header values (case-insensitive, runs of whitespace/line breaks
    // read as one space) that mark a column as a model number column.
    // Used by the quick-lookup index, by the schedule rendering, and by
    // the model filter pulled in from the lookup.
    var MODEL_HEADER_SET = {
        'MODEL': true,
        'MODEL NUMBER': true,
        'MODEL NUMBER (DAIKIN)': true,
        'MODEL (DAIKIN)': true,
        'MODEL (PRICE)': true,
        'MODEL (ISLANDAIRE)': true,
        'MODEL (SANTA-FE)': true,
        'MODEL/CATALOG NUMBER (MARKEL)': true,
        'MODEL#': true,
        'MODEL #': true,
        'GPS MODEL': true
    };

    // Reusable schedule pieces. Other views (design_search, etc.) build
    // result tables that should look and behave identically to the main
    // product page schedule, so they share the same builders. Function
    // declarations below are hoisted -- the references here resolve fine.
    HHpro.Schedule = {
        buildTable: function (data, selections, product) { return buildScheduleTable(data, selections, product); },
        applyFilters: function (selections, filterValues) { return applyFilters(selections, filterValues); },
        applyStickyHeaderOffsets: function (table) { return applyStickyHeaderOffsets(table); },
        // Filter dropdown order (Design Search uses it too).
        compareFilterValues: function (a, b) { return compareValues(a, b); },
        // Per-product filter visibility logic (mini splits hides per-zone
        // SIZE/TYPE filters until the user picks NUMBER OF INDOOR UNITS,
        // for example). Mirrors the behavior on the main product page.
        getVisibleFilters: function (productKey, data, currentFilters) {
            return getVisibleFilters(productKey, data, currentFilters);
        },
        pruneFilterValues: function (filterValues, visibleFilters) {
            return pruneFilterValues(filterValues, visibleFilters);
        },
        isGalleryOnlyFilter: function (productKey, filterName) {
            return isGalleryOnlyFilter(productKey, filterName);
        },
        // The values a filter can still take given every OTHER filter's
        // current value (what its dropdown offers).
        uniqueFilterValues: function (data, filterName, filterValues) {
            return getUniqueFilterValues(data, filterName, filterValues || {});
        },
        findModelColumns: function (data) { return findModelColumns(data); },
        applyModelFilter: function (selections, query, data) {
            return applyModelFilter(selections, query, data);
        },
        // kW-variant family helpers. A "family" is a set of selections
        // that differ only in the variant column (kW) + its dependent
        // columns (e.g. Temperature Rise, MCA, MOP). The browse page
        // and the project-view schedule both render one row per
        // family with a kW dropdown.
        getKwVariants: function (productKey) { return getKwVariantsConfig(productKey); },
        variantCfgFor: function (sel, kwVariants) { return variantCfgFor(sel, kwVariants); },
        groupKwFamilies: function (selections, kwVariants) {
            return groupKwFamilies(selections, kwVariants);
        },
        findKwFamilyForSelection: function (data, productKey, selectionId) {
            return findKwFamilyForSelection(data, productKey, selectionId);
        },
        // Data columns with no value in any row of `selections`. Used by
        // products flagged with hideEmptyColumns in data.js (diffusers)
        // to drop the columns that don't apply to the models in view -
        // on the browse page, the project schedule, and the exports.
        emptyDataColumns: function (data, selections, product) {
            return emptyDataColumns(data, selections, product);
        },
        // The selections to render under a maxBrowseRows cap (counted in
        // schedule rows, so a 5-zone multi split costs 5). Used by the
        // browse page and the Design Search results.
        capBrowseRows: function (selections, product, keepId) {
            return capBrowseRows(selections, product, keepId);
        },
        buildRowCapNotice: function (cap) { return buildRowCapNotice(cap); },
        // Columns owned by a unit TYPE that isn't among `selections`
        // (products with typeColumns in data.js - the LC RTUs hide the
        // heat pump columns on a gas-only schedule and vice versa). Same
        // three callers as emptyDataColumns.
        typeHiddenColumns: function (product, selections) {
            return typeHiddenColumns(product, selections);
        }
    };

    function typeHiddenColumns(product, selections) {
        var cfg = product && product.typeColumns;
        if (!cfg || !Array.isArray(selections) || !selections.length) return [];
        var present = {};
        selections.forEach(function (sel) {
            var fd = (sel && sel.rows && sel.rows[0] && sel.rows[0].filterData) || {};
            var t = fd[cfg.filter];
            if (t != null) present[String(t).trim().toUpperCase()] = true;
        });
        var out = [];
        Object.keys(cfg.columns).forEach(function (type) {
            if (present[type]) return;
            cfg.columns[type].forEach(function (l) {
                if (out.indexOf(l) < 0) out.push(l);
            });
        });
        return out;
    }

    /**
     * Return the schedule column letters that have NO value in any row
     * of the given selections. An empty selection list returns [] so a
     * fresh/unfiltered view never hides everything by accident.
     *
     * `product.emptyColumnValues` (data.js) lists values that count as no
     * data too - the mini splits' "-". A cell merged across columns
     * (scheduleCellSpans, e.g. "Indoor Powered From Outdoor Unit" over
     * Voltage / MCA / MOP) fills every column it covers, so those columns
     * never drop out from under it.
     */
    function emptyDataColumns(data, selections, product) {
        var allLetters = (data && data.scheduleHeader &&
                          data.scheduleHeader.columnLetters) || [];
        if (!Array.isArray(selections) || !selections.length) return [];
        var blankValues = {};
        ((product && product.emptyColumnValues) || []).forEach(function (v) {
            blankValues[String(v)] = true;
        });
        function filled(v) {
            if (v === null || v === undefined) return false;
            var s = String(v);
            return s !== '' && !blankValues[s.trim()];
        }
        var hasValue = {};
        selections.forEach(function (sel) {
            (sel.rows || []).forEach(function (row) {
                var sd = row.scheduleData || {};
                Object.keys(sd).forEach(function (k) {
                    if (filled(sd[k])) hasValue[k] = true;
                });
                var spans = row.scheduleCellSpans;
                if (!spans) return;
                Object.keys(spans).forEach(function (start) {
                    if (!filled(sd[start])) return;
                    var i = allLetters.indexOf(start);
                    var n = parseInt(spans[start], 10) || 1;
                    for (var k = 1; i >= 0 && k < n && allLetters[i + k]; k++) {
                        hasValue[allLetters[i + k]] = true;
                    }
                });
            });
        });
        return allLetters.filter(function (l) { return !hasValue[l]; });
    }

    /**
     * Apply a product's maxBrowseRows cap (data.js). The cap counts schedule
     * rows, so a multi-row selection costs one per row; a selection is
     * never cut in half (the first one always shows). `keepId` (a Design
     * Search hand-off) moves that selection to the top when the cap would
     * otherwise drop it. Returns { list, cap, total } - list === the input
     * when nothing was cut.
     */
    function capBrowseRows(selections, product, keepId) {
        var cap = product && product.maxBrowseRows;
        var total = selections.length;
        if (!cap) return { list: selections, cap: 0, total: total };
        var list = [];
        var rows = 0;
        for (var i = 0; i < selections.length; i++) {
            var n = (selections[i].rows && selections[i].rows.length) || 1;
            if (list.length && rows + n > cap) break;
            list.push(selections[i]);
            rows += n;
        }
        if (list.length === total) return { list: selections, cap: 0, total: total };
        if (keepId && !list.some(function (s) { return s.id === keepId; })) {
            var want = selections.filter(function (s) { return s.id === keepId; })[0];
            if (want) {
                list.unshift(want);
                list.pop();
            }
        }
        return { list: list, cap: cap, total: total };
    }

    function buildRowCapNotice(cap) {
        var notice = document.createElement('div');
        notice.className = 'schedule-row-cap-notice';
        notice.textContent = 'Showing the first ' + cap.list.length.toLocaleString() +
            ' of ' + cap.total.toLocaleString() +
            ' matching selections - use the filters to narrow the list.';
        return notice;
    }

    /**
     * Walk a product's scheduleHeader and return every column whose
     * header text identifies it as a model number column. Returns
     * [{ col, label }] de-duplicated by column letter.
     */
    function findModelColumns(data) {
        var rows = (data && data.scheduleHeader && data.scheduleHeader.rows) || [];
        var found = [];
        var seen = {};
        rows.forEach(function (hdrRow) {
            (hdrRow || []).forEach(function (cell) {
                var label = (cell && cell.value !== undefined && cell.value !== null)
                    ? String(cell.value).trim() : '';
                var up = label.replace(/\s+/g, ' ').toUpperCase();
                if (!MODEL_HEADER_SET[up]) return;
                if (seen[cell.col]) return;
                seen[cell.col] = true;
                found.push({ col: cell.col, label: label });
            });
        });
        return found;
    }

    /**
     * Filter `selections` down to those where at least one row has a
     * value in any model column that contains `query` (case-insensitive
     * substring match). Used when the quick-lookup picks a model and
     * navigates to the product page so the schedule shows just that
     * model's selections.
     */
    function applyModelFilter(selections, query, data) {
        var modelCols = findModelColumns(data);
        if (!modelCols.length || !query) return selections.slice();
        var q = String(query).toLowerCase();
        return selections.filter(function (sel) {
            return (sel.rows || []).some(function (row) {
                if (!row.scheduleData) return false;
                return modelCols.some(function (mc) {
                    var v = row.scheduleData[mc.col];
                    if (v === undefined || v === null) return false;
                    return String(v).toLowerCase().indexOf(q) !== -1;
                });
            });
        });
    }

    HHpro.Views.product = {
        render: function (root, params) {
            var productKey = params && params.productKey;
            var product = productKey ? HHpro.Data.getProduct(productKey) : null;
            if (!product) {
                renderError(root, null, 'Unknown product key: ' + productKey);
                return;
            }

            renderLoading(root, product);

            HHpro.Data.loadProduct(productKey)
                .then(function (data) {
                    // Make sure the capacity tables are loaded before a
                    // Multi Position Split schedule renders (no-op otherwise).
                    var ready = (HHpro.Capacity && HHpro.Capacity.ensureFor)
                        ? HHpro.Capacity.ensureFor(productKey) : Promise.resolve();
                    return ready.then(function () {
                        // Products with a fully custom page (GPS's
                        // gallery-first multi-schedule layout) take
                        // over rendering entirely via this hook.
                        var ext = HHpro.ProductExtensions &&
                                  HHpro.ProductExtensions[productKey];
                        if (ext && typeof ext.renderProductPage === 'function') {
                            ext.renderProductPage(root, product, data, params);
                            return;
                        }
                        renderPage(root, product, data, params);
                    });
                })
                .catch(function (err) {
                    var msg = (err && err.message) ? err.message : String(err);
                    renderError(root, product, msg);
                });
        },

        // The standard browse page (title, filters, schedule), for a
        // product extension whose renderProductPage shows a page of its
        // own first (Markel's heater-type photos). params.initialFilters
        // ({ name: value }) presets filters as if the user had picked them.
        renderStandardPage: function (root, product, data, params) {
            renderPage(root, product, data, params);
        }
    };

    // ---------------------------------------------------------------
    // Loading / error states
    // ---------------------------------------------------------------

    function renderLoading(root, product) {
        root.innerHTML = '';
        root.appendChild(HHpro.UI.buildHeader(product.displayName));

        var main = document.createElement('main');
        main.className = 'product-view';

        var msg = document.createElement('div');
        msg.className = 'product-message';
        // Shared spinner primitive (base.css) so "working" is visually
        // distinct from an empty/stalled page.
        var spinner = document.createElement('div');
        spinner.className = 'hh-spinner';
        msg.appendChild(spinner);
        var p = document.createElement('p');
        p.textContent = 'Loading ' + product.displayName + '…';
        msg.appendChild(p);

        main.appendChild(msg);
        root.appendChild(main);
    }

    function renderError(root, product, message) {
        root.innerHTML = '';
        root.appendChild(HHpro.UI.buildHeader(product ? product.displayName : 'Error'));

        var main = document.createElement('main');
        main.className = 'product-view';

        var msg = document.createElement('div');
        msg.className = 'product-message error';

        var p1 = document.createElement('p');
        p1.textContent = 'Could not load product data.';

        var p2 = document.createElement('p');
        p2.className = 'product-message-hint';
        p2.textContent = 'Make sure you are running the site through a local web server ' +
            '(such as VS Code\'s Live Server extension), not opening index.html directly.';

        var p3 = document.createElement('p');
        p3.className = 'product-message-details';
        p3.textContent = 'Details: ' + message;

        msg.appendChild(p1);
        msg.appendChild(p2);
        msg.appendChild(p3);
        main.appendChild(msg);
        root.appendChild(main);
    }

    // ---------------------------------------------------------------
    // Main page render
    // ---------------------------------------------------------------

    function renderPage(root, product, data, params) {
        root.innerHTML = '';
        root.appendChild(HHpro.UI.buildHeader(product.displayName));

        // Make sure the cart panel/toggle is initialized. Idempotent - if
        // already built (e.g. cart.js auto-initialized earlier this session),
        // this is a no-op.
        if (HHpro.Cart && typeof HHpro.Cart.init === 'function') {
            HHpro.Cart.init();
        }

        var main = document.createElement('main');
        main.className = 'product-view';

        // Title block (top)
        var header = document.createElement('div');
        header.className = 'product-header';
        var titleArea = document.createElement('div');
        var title = document.createElement('h1');
        title.className = 'product-title';
        title.textContent = product.displayName;
        titleArea.appendChild(title);
        if (data.scheduleTitle) {
            var meta = document.createElement('p');
            meta.className = 'product-meta';
            meta.textContent = displayLabel(data.scheduleTitle);
            titleArea.appendChild(meta);
        }
        header.appendChild(titleArea);

        // "Back to Products" button - more discoverable than the
        // HHpro logo in the top header, and lands the user directly
        // on the product-picker grid so they can pick a different
        // schedule without retracing their steps.
        var backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'product-back-btn';
        backBtn.appendChild(HHpro.UI.icon('arrow-left'));
        var backLabel = document.createElement('span');
        // Products that open on a type-picker page (data.js typePicker,
        // Markel) go back to it rather than to the product grid.
        var picker = product.typePicker;
        backLabel.textContent = (picker && picker.backLabel) || 'Back to Products';
        backBtn.appendChild(backLabel);
        backBtn.addEventListener('click', function () {
            if (picker) {
                HHpro.App.showView('product', { productKey: product.productKey });
            } else {
                HHpro.App.showView('main');
            }
        });
        header.appendChild(backBtn);
        main.appendChild(header);

        // Multi-schedule payloads (Markel): each sub-schedule in view gets
        // its own table + notes, stacked, and the page scrolls instead of
        // one table filling the window (products.css .multi-schedule-*).
        var isMultiSchedule = !!(HHpro.GPS && HHpro.GPS.isMulti && HHpro.GPS.isMulti(data));

        // --- Shared mutable state ---
        var filterValues = {};
        var autoSelectedNames = {};
        // Optional model-substring filter passed in from the quick-lookup
        // search ("show only selections containing this model"). Cleared
        // by the chip's clear button. Initialized from params, so a
        // direct navigation to /product without params shows everything.
        var modelFilter = (params && typeof params.modelQuery === 'string' && params.modelQuery.trim())
            ? params.modelQuery.trim()
            : null;

        // Optional per-product intro section (e.g. the diffuser model
        // gallery) rendered between the title block and the filter bar.
        // Populated after the filter callbacks below exist, since the
        // section may drive the filters (see introApi).
        var introContainer = document.createElement('div');
        introContainer.className = 'product-intro';
        main.appendChild(introContainer);

        var filterBarContainer = document.createElement('div');
        main.appendChild(filterBarContainer);

        // The filters the person has set, as removable chips under the
        // bar ("Number of Indoor Units: 3 x") - quicker to read than
        // scanning every dropdown. Empty (no layout space) when none.
        var filterChipsContainer = document.createElement('div');
        filterChipsContainer.className = 'filter-chips';
        main.appendChild(filterChipsContainer);

        // Container for the active model-filter chip. Empty when there
        // is no active model filter, so it takes no layout space.
        var modelChipContainer = document.createElement('div');
        modelChipContainer.className = 'model-filter-chip-row';
        main.appendChild(modelChipContainer);

        var statusLine = document.createElement('div');
        statusLine.className = 'filter-status';
        main.appendChild(statusLine);

        // Standing warning while any row on this schedule is showing
        // capacity-table values instead of the selection run by hand.
        if (HHpro.GasPackDesign &&
            product.productKey === HHpro.GasPackDesign.PRODUCT) {
            main.appendChild(HHpro.GasPackDesign.buildWarningBanner());
            // The 47 / 17 F rating columns hide while every heat pump row in
            // view shows design values (gpRatingHidden). A toggle repaints
            // only its own row, so one that changes that redraws the table.
            // The listener retires with the view, like the banner's.
            var onGpDesignChange = function () {
                if (!scheduleWrap.isConnected) {
                    document.removeEventListener('hhpro:gasPackDesign', onGpDesignChange);
                    return;
                }
                var shown = scheduleWrap.querySelector('.schedule-table');
                if (shown && shown.__gpRatingHidden !==
                    gpRatingHidden(data, shown.__renderList || [], product).join(',')) {
                    refreshSchedule();
                }
            };
            document.addEventListener('hhpro:gasPackDesign', onGpDesignChange);
        }

        var scheduleWrap = document.createElement('div');
        scheduleWrap.className = isMultiSchedule ? 'multi-schedule-stack' : 'schedule-wrap';
        main.appendChild(scheduleWrap);

        // Wrap header/filters/status/schedule in an inner column that
        // shrink-wraps to the schedule's width, so they all share that
        // width and center together on the page.
        var inner = document.createElement('div');
        inner.className = 'product-view-inner' + (isMultiSchedule ? ' multi-schedule-inner' : '');
        while (main.firstChild) inner.appendChild(main.firstChild);
        main.appendChild(inner);

        root.appendChild(main);

        // --- Initial state ---
        var initialVisible = getVisibleFilters(product.productKey, data, filterValues);
        initialVisible.forEach(function (fc) { filterValues[fc.name] = null; });
        // Presets from the caller (Markel's photo cards set Type; the top
        // bar's search by need sets several). They count as the user's own
        // picks: Clear all filters clears them. Any of the product's
        // filters can be preset - including ones only shown once another
        // is picked (mini split TYPE (INDOOR UNIT #1)); the visibility
        // pass in applyFilterChange drops any that don't apply.
        var presets = (params && params.initialFilters) || {};
        (data.filterColumns || []).forEach(function (fc) {
            var v = presets[fc.name];
            if (v !== null && v !== undefined && v !== '') filterValues[fc.name] = String(v);
        });

        // Per-product intro section (diffuser model gallery). The api
        // lets the section read + drive the filter state and re-sync
        // itself after every filter change.
        var introListeners = [];
        var introExt = HHpro.ProductExtensions &&
                       HHpro.ProductExtensions[product.productKey];
        if (introExt && typeof introExt.buildIntroSection === 'function') {
            var intro = introExt.buildIntroSection(product, data, {
                setFilter: function (name, value) { onUserFilterChange(name, value); },
                // Several filters at once ({ name: value or null }), as one
                // user change with a single redraw. A value can be a list
                // (matches any of them: mini split wall series). (The system
                // type switch also resets the indoor unit filters).
                setFilters: function (values) { onUserFiltersChange(values); },
                getFilterValue: function (name) { return filterValues[name]; },
                // True when a filter's value was picked automatically (it
                // was the only option left), not by the user.
                isAutoFilter: function (name) { return !!autoSelectedNames[name]; },
                onFilterChange: function (cb) {
                    if (typeof cb === 'function') introListeners.push(cb);
                }
            });
            if (intro) introContainer.appendChild(intro);
        }

        renderModelFilterChip();
        applyFilterChange();

        // Sticky header offsets AND auto-fit zoom both depend on rendered
        // element sizes, which change if the window is resized.
        window.addEventListener('resize', onResize);

        function onResize() {
            var tables = scheduleWrap.querySelectorAll('.schedule-table');
            for (var i = 0; i < tables.length; i++) applyStickyHeaderOffsets(tables[i]);
        }

        function applyFilterChange(preserve) {
            autoSelectSingleOptions();
            // A just-set user value can be wiped by the visibility prune when
            // its filter is only visible because of an AUTO-selected driver:
            // e.g. TYPE (INDOOR UNIT #1) only shows while NUMBER OF INDOOR
            // UNITS has a value. onUserFilterChange resets auto-selected
            // values, hiding the dependent filter for one pass - the prune
            // deletes the user's new value, then auto-select restores the
            // driver, so the choice silently vanished. If the filter is
            // visible again after auto-select, re-assert the user's value
            // and let auto-select re-evaluate around it. `preserve` is one
            // { name, value } or a list of them (setFilters).
            [].concat(preserve || []).forEach(function (keep) {
                if (keep.value === null || keep.value === undefined) return;
                if (filterValues[keep.name] !== null &&
                    filterValues[keep.name] !== undefined) return;
                var visibleNow = getVisibleFilters(product.productKey, data, filterValues);
                var stillThere = visibleNow.some(function (fc) {
                    return fc.name === keep.name;
                });
                if (stillThere) {
                    filterValues[keep.name] = keep.value;
                    autoSelectSingleOptions();
                }
            });
            renderFilterBar();
            renderFilterChips();
            refreshSchedule();
            // Let the intro section (model gallery) re-sync its active
            // card against the new filter state.
            introListeners.forEach(function (cb) { cb(); });
        }

        // One chip per filter the person picked (not the ones filled in
        // automatically because only one option was left). Filters driven
        // by picture cards show just the value ("Multi Splits").
        function renderFilterChips() {
            filterChipsContainer.innerHTML = '';
            var visible = getVisibleFilters(product.productKey, data, filterValues);
            visible.forEach(function (fc) {
                var v = filterValues[fc.name];
                if (v === null || v === undefined || autoSelectedNames[fc.name]) return;
                var galleryOnly = isGalleryOnlyFilter(product.productKey, fc.name);
                // A filter holding a list gets one chip per value.
                [].concat(v).forEach(function (one, i, all) {
                    var chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'filter-chip';
                    var text = (galleryOnly ? '' : displayLabel(fc.name) + ': ') + formatNumber(one);
                    chip.title = 'Remove this filter';
                    chip.setAttribute('aria-label', 'Remove filter ' + text);
                    var label = document.createElement('span');
                    label.textContent = text;
                    chip.appendChild(label);
                    chip.appendChild(HHpro.UI.icon('x'));
                    chip.addEventListener('click', function () {
                        var rest = all.filter(function (x) { return x !== one; });
                        onUserFilterChange(fc.name, rest.length ? rest : null);
                    });
                    filterChipsContainer.appendChild(chip);
                });
            });
        }

        function onUserFilterChange(filterName, newValue) {
            delete autoSelectedNames[filterName];
            filterValues[filterName] = newValue;

            // All other auto-selected values may no longer be valid; reset
            // them and let auto-select re-evaluate against the new choice.
            Object.keys(autoSelectedNames).forEach(function (name) {
                filterValues[name] = null;
            });
            autoSelectedNames = {};

            applyFilterChange({ name: filterName, value: newValue });
        }

        // onUserFilterChange for several filters at once, redrawn once.
        function onUserFiltersChange(values) {
            var keep = [];
            Object.keys(values || {}).forEach(function (name) {
                delete autoSelectedNames[name];
                filterValues[name] = values[name];
                keep.push({ name: name, value: values[name] });
            });
            Object.keys(autoSelectedNames).forEach(function (name) {
                filterValues[name] = null;
            });
            autoSelectedNames = {};
            applyFilterChange(keep);
        }

        function onClearAllFilters() {
            Object.keys(filterValues).forEach(function (k) { filterValues[k] = null; });
            autoSelectedNames = {};
            applyFilterChange();
        }

        function autoSelectSingleOptions() {
            var changed = true;
            var safety = 0;
            while (changed && safety < 20) {
                changed = false;
                safety++;

                var visible = getVisibleFilters(product.productKey, data, filterValues);
                pruneFilterValues(filterValues, visible);

                for (var i = 0; i < visible.length; i++) {
                    var fc = visible[i];
                    if (filterValues[fc.name] !== null && filterValues[fc.name] !== undefined) {
                        continue;
                    }
                    var options = getUniqueFilterValues(data, fc.name, filterValues, visible);
                    if (options.length === 1) {
                        filterValues[fc.name] = String(options[0]);
                        autoSelectedNames[fc.name] = true;
                        changed = true;
                    }
                }
            }
        }

        // "Design Search" button next to Clear all filters: opens Design
        // Search on this product. Skipped for products Design Search
        // doesn't offer (excludeFromDesignSearch, e.g. GPS). A function
        // declaration, because the first renderFilterBar() call runs
        // before this point in the enclosing function.
        function designSearchHandler() {
            if (product.excludeFromDesignSearch || !data.searchSchema || !HHpro.Views.design_search) {
                return null;
            }
            return function () {
                HHpro.App.showView('design_search', { productKey: product.productKey });
            };
        }

        function renderFilterBar() {
            var visible = getVisibleFilters(product.productKey, data, filterValues);
            pruneFilterValues(filterValues, visible);
            // Gallery-only filters (split system PHOTO FILTER) stay in
            // filterValues, so they still narrow the schedule and the
            // other dropdowns, but the picture cards are their control.
            var dropdowns = visible.filter(function (fc) {
                return !isGalleryOnlyFilter(product.productKey, fc.name);
            });
            var bar = buildFilterBar(data, dropdowns, filterValues, onUserFilterChange, onClearAllFilters,
                                     designSearchHandler(), function (name) {
                return introExt && typeof introExt.allOptionLabel === 'function'
                    ? introExt.allOptionLabel(name, filterValues) : null;
            });
            filterBarContainer.innerHTML = '';
            filterBarContainer.appendChild(bar);
        }

        function renderModelFilterChip() {
            modelChipContainer.innerHTML = '';
            if (!modelFilter) return;

            var chip = document.createElement('div');
            chip.className = 'model-filter-chip';

            var label = document.createElement('span');
            label.className = 'model-filter-chip-label';
            label.textContent = 'Model contains "' + modelFilter + '"';
            chip.appendChild(label);

            var clear = document.createElement('button');
            clear.type = 'button';
            clear.className = 'model-filter-chip-clear';
            clear.setAttribute('aria-label', 'Clear model filter');
            clear.appendChild(HHpro.UI.icon('x'));
            var clearText = document.createElement('span');
            clearText.textContent = 'Clear';
            clear.appendChild(clearText);
            clear.addEventListener('click', function () {
                modelFilter = null;
                renderModelFilterChip();
                refreshSchedule();
            });
            chip.appendChild(clear);

            modelChipContainer.appendChild(chip);
        }

        // The product's browseGate (mini splits: pick a system type
        // first), or null when the schedule should show.
        function currentGate() {
            if (!introExt || typeof introExt.browseGate !== 'function') return null;
            if (modelFilter || (params && params.focusSelectionId)) return null;
            return introExt.browseGate(filterValues, data) || null;
        }

        function refreshSchedule() {
            scheduleWrap.innerHTML = '';
            var gate = currentGate();
            filterBarContainer.hidden = !!gate;
            filterChipsContainer.hidden = !!gate;
            statusLine.hidden = !!gate;
            if (gate) {
                var prompt = document.createElement('div');
                prompt.className = 'hh-empty zero-results browse-gate';
                prompt.appendChild(HHpro.UI.icon('arrow-up'));
                var promptTitle = document.createElement('div');
                promptTitle.className = 'hh-empty-title';
                promptTitle.textContent = gate.title || '';
                prompt.appendChild(promptTitle);
                if (gate.hint) {
                    var promptHint = document.createElement('div');
                    promptHint.className = 'hh-empty-hint';
                    promptHint.textContent = gate.hint;
                    prompt.appendChild(promptHint);
                }
                scheduleWrap.appendChild(prompt);
                return;
            }
            var visible = applyFilters(data.selections || [], filterValues);
            if (modelFilter) {
                visible = isMultiSchedule
                    ? applyModelFilterMulti(visible)
                    : applyModelFilter(visible, modelFilter, data);
            }
            updateStatus(visible.length, (data.selections || []).length);
            if (visible.length === 0) {
                // Shared empty-state primitives (base.css): icon + title +
                // hint inside a dashed well, positioned by .zero-results.
                var zero = document.createElement('div');
                zero.className = 'hh-empty zero-results';
                zero.appendChild(HHpro.UI.icon('search'));
                var zeroTitle = document.createElement('div');
                zeroTitle.className = 'hh-empty-title';
                zeroTitle.textContent = 'No items match the current filters.';
                zero.appendChild(zeroTitle);
                var zeroHint = document.createElement('div');
                zeroHint.className = 'hh-empty-hint';
                zeroHint.textContent = 'Try removing one or more filters.';
                zero.appendChild(zeroHint);
                scheduleWrap.appendChild(zero);
                return;
            }
            if (isMultiSchedule) {
                renderSubSchedules(visible);
                return;
            }
            // Products with very large datasets (grilles: 22k+ rows, mini
            // and multi splits: 28k systems) cap how many schedule rows the
            // browse table renders at once; the status line still reports
            // the true match count and a notice tells the user to narrow
            // the filters to see the rest.
            var capped = capBrowseRows(visible, product, params && params.focusSelectionId);
            var renderList = capped.list;
            if (capped.cap) scheduleWrap.appendChild(buildRowCapNotice(capped));
            var table = buildScheduleTable(data, renderList, product);
            table.__renderList = renderList;
            scheduleWrap.appendChild(table);
            applyStickyHeaderOffsets(table);
            scheduleStickyRecomputes(table);
            focusRequestedSelection(table);
        }

        // The model columns live in each sub-schedule's own header, so a
        // multi-schedule payload matches the model per sub-schedule.
        function applyModelFilterMulti(list) {
            var keep = {};
            HHpro.GPS.getSubSchedules(data).forEach(function (sub) {
                var sd = HHpro.GPS.subData(data, sub.index);
                applyModelFilter(sd.selections, modelFilter, sd).forEach(function (sel) {
                    keep[sel.id] = true;
                });
            });
            return list.filter(function (sel) { return keep[sel.id]; });
        }

        // Multi-schedule payloads: one titled table per sub-schedule that
        // has rows in view, in sub-schedule order, each followed by its
        // fixed, pre-numbered notes (the rows' Notes column cites them).
        function renderSubSchedules(visible) {
            var inView = {};
            visible.forEach(function (sel) { inView[sel.id] = true; });
            HHpro.GPS.getSubSchedules(data).forEach(function (sub) {
                var sd = HHpro.GPS.subData(data, sub.index);
                var rows = sd.selections.filter(function (sel) { return inView[sel.id]; });
                if (!rows.length) return;

                var section = document.createElement('section');
                section.className = 'multi-schedule-section';

                var subTitle = document.createElement('h2');
                subTitle.className = 'multi-schedule-title';
                subTitle.textContent = sub.title || '';
                section.appendChild(subTitle);

                var wrap = document.createElement('div');
                wrap.className = 'schedule-wrap multi-schedule-wrap';
                var table = buildScheduleTable(sd, rows, product);
                table.__renderList = rows;
                wrap.appendChild(table);
                section.appendChild(wrap);

                if (sd.scheduleNotes.notes.length) {
                    var notesWrap = document.createElement('div');
                    notesWrap.className = 'gps-notes-wrap';
                    notesWrap.appendChild(HHpro.GPS.buildNotesBlock(sd.scheduleNotes.notes));
                    section.appendChild(notesWrap);
                }
                scheduleWrap.appendChild(section);
                applyStickyHeaderOffsets(table);
                scheduleStickyRecomputes(table);
            });
        }

        // Arriving from Design Search: bring the matched row into view and
        // mark it, so the schedule doesn't dump the user at row 1 of 162.
        function focusRequestedSelection(table) {
            var wantId = params && params.focusSelectionId;
            if (!wantId) return;
            // The rows actually rendered (a row cap may have trimmed the
            // matches). kW-variant products render one row per family, not
            // per selection, so count families to find the row; multi-row
            // selections (multi splits) take one row per indoor unit.
            var list = table.__renderList || [];
            var kwCfg = product && product.kwVariants;
            var idx = -1;
            if (kwCfg) {
                idx = groupKwFamilies(list, kwCfg).findIndex(function (fam) {
                    return fam.variants.some(function (v) { return v.sel.id === wantId; });
                });
            } else {
                for (var i = 0, n = 0; i < list.length; i++) {
                    if (list[i].id === wantId) { idx = n; break; }
                    n += (list[i].rows && list[i].rows.length) || 1;
                }
            }
            if (idx < 0) return;
            var rows = table.querySelectorAll('tbody tr');
            var tr = rows[idx];
            if (!tr) return;
            tr.classList.add('row-focused');
            requestAnimationFrame(function () {
                if (tr.isConnected) tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
            });
        }

        // Schedule belt-and-suspenders re-runs of the sticky offset pass:
        //   - rAF chain (covers async layout that takes >1 frame to settle)
        //   - document.fonts.ready (covers Inter swapping in after the
        //     fallback font, which shifts row heights by a pixel or two)
        //   - ResizeObserver on each thead row (covers any other dynamic
        //     change that affects header heights -- the most reliable
        //     catch-all for "row heights drifted out from under us")
        // Each callback is guarded by table.isConnected so a filter change
        // that replaced the table doesn't reapply offsets to a detached one.
        function scheduleStickyRecomputes(table) {
            requestAnimationFrame(function () {
                if (!table.isConnected) return;
                applyStickyHeaderOffsets(table);
                requestAnimationFrame(function () {
                    if (!table.isConnected) return;
                    applyStickyHeaderOffsets(table);
                });
            });

            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(function () {
                    if (!table.isConnected) return;
                    applyStickyHeaderOffsets(table);
                });
            }

            if (typeof ResizeObserver !== 'undefined') {
                var thead = table.tHead;
                if (thead && thead.rows.length) {
                    var rafPending = false;
                    var ro = new ResizeObserver(function () {
                        if (!table.isConnected) {
                            ro.disconnect();
                            return;
                        }
                        // Coalesce bursts of size events into one rAF so we
                        // don't trigger nested layout passes.
                        if (rafPending) return;
                        rafPending = true;
                        requestAnimationFrame(function () {
                            rafPending = false;
                            if (!table.isConnected) return;
                            applyStickyHeaderOffsets(table);
                        });
                    });
                    for (var r = 0; r < thead.rows.length; r++) {
                        ro.observe(thead.rows[r]);
                    }
                }
            }
        }

        function updateStatus(shown, total) {
            if (shown === total) {
                statusLine.textContent = 'Showing all ' + total + ' item' + (total === 1 ? '' : 's');
            } else {
                statusLine.textContent = 'Showing ' + shown + ' of ' + total + ' items';
            }
        }
    }

    // ---------------------------------------------------------------
    // Visible-filters resolution (per-product hook)
    // ---------------------------------------------------------------

    function getVisibleFilters(productKey, data, currentFilters) {
        var allFilters = (data.filterColumns || []).slice();

        // Drop the kW filter on products that merge kW variants into
        // a single row -- the dropdown in the kW cell takes over the
        // role of "pick a kW," and the per-row choice is independent
        // for each line in the schedule.
        var kw = getKwVariantsConfig(productKey);
        if (kw && kw.filterName) {
            allFilters = allFilters.filter(function (fc) {
                return fc.name !== kw.filterName;
            });
        }

        var ext = HHpro.ProductExtensions && HHpro.ProductExtensions[productKey];
        if (ext && typeof ext.getVisibleFilters === 'function') {
            var result = ext.getVisibleFilters(allFilters, currentFilters, data);
            return Array.isArray(result) ? result : allFilters;
        }
        return allFilters;
    }

    // Filters a product drives from a picture gallery only (data.js
    // galleryOnlyFilters): no dropdown on the browse page or in Design
    // Search.
    function isGalleryOnlyFilter(productKey, filterName) {
        var product = (productKey && HHpro.Data && HHpro.Data.getProduct)
            ? HHpro.Data.getProduct(productKey) : null;
        var names = (product && product.galleryOnlyFilters) || [];
        return names.indexOf(filterName) !== -1;
    }

    function pruneFilterValues(filterValues, visibleFilters) {
        var visibleNames = {};
        visibleFilters.forEach(function (fc) { visibleNames[fc.name] = true; });
        Object.keys(filterValues).forEach(function (k) {
            if (!visibleNames[k]) delete filterValues[k];
        });
        visibleFilters.forEach(function (fc) {
            if (!(fc.name in filterValues)) filterValues[fc.name] = null;
        });
    }

    // ---------------------------------------------------------------
    // Filter bar
    // ---------------------------------------------------------------

    function buildFilterBar(data, visibleFilters, filterValues, onChange, onClearAll, onDesignSearch, allLabelFor) {
        var bar = document.createElement('div');
        bar.className = 'filter-bar';

        visibleFilters.forEach(function (fc) {
            var options = getUniqueFilterValues(data, fc.name, filterValues, visibleFilters);
            var current = filterValues[fc.name];
            var hasValue = current !== null && current !== undefined;

            // Multi-model sheets leave many columns blank for most models
            // (e.g. CORE STYLE only applies to SMD diffusers). Once the
            // current selection has no values for a filter, its dropdown
            // would offer nothing but "All" - hide it instead of showing
            // a dead control. It reappears as soon as the selection
            // changes to rows that carry values for it.
            if (!options.length && !hasValue) return;

            var group = document.createElement('div');
            group.className = 'filter-group';

            var label = document.createElement('label');
            label.className = 'filter-label';
            label.textContent = displayLabel(fc.name);

            var select = document.createElement('select');
            select.className = 'filter-select';

            var allOpt = document.createElement('option');
            allOpt.value = '__all__';
            var allLabel = allLabelFor ? allLabelFor(fc.name) : null;
            allOpt.textContent = allLabel || 'All';
            select.appendChild(allOpt);

            options.forEach(function (v) {
                var opt = document.createElement('option');
                opt.value = String(v);
                // Shown with thousands separators ("12,000"); the value
                // stays the raw data value the filter matches on.
                opt.textContent = formatNumber(v);
                select.appendChild(opt);
            });

            if (hasValue) select.value = String(current);
            if (hasValue || allLabel) {
                // Mark constraining filters so the bar shows at a glance
                // which dropdowns are set vs. on "All" (styled in
                // products.css via .is-active).
                select.classList.add('is-active');
                group.classList.add('is-active');
            }

            select.addEventListener('change', function () {
                var newValue = (select.value === '__all__') ? null : select.value;
                onChange(fc.name, newValue);
            });

            group.appendChild(label);
            group.appendChild(select);
            bar.appendChild(group);
        });

        var clearGroup = document.createElement('div');
        clearGroup.className = 'filter-group';
        var spacerLabel = document.createElement('div');
        spacerLabel.className = 'filter-label';
        spacerLabel.innerHTML = '&nbsp;';

        var clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'filter-clear';
        clearBtn.textContent = 'Clear all filters';
        clearBtn.addEventListener('click', onClearAll);

        // Clear + Design Search share one group so they wrap together
        // and Design Search always sits right of Clear.
        var actions = document.createElement('div');
        actions.className = 'filter-actions';
        actions.appendChild(clearBtn);

        if (onDesignSearch) {
            var dsBtn = document.createElement('button');
            dsBtn.type = 'button';
            dsBtn.className = 'filter-clear filter-design-search';
            dsBtn.title = 'Open Design Search for this product';
            dsBtn.appendChild(HHpro.UI.icon('search'));
            var dsText = document.createElement('span');
            dsText.textContent = 'Design Search';
            dsBtn.appendChild(dsText);
            dsBtn.addEventListener('click', onDesignSearch);
            actions.appendChild(dsBtn);
        }

        clearGroup.appendChild(spacerLabel);
        clearGroup.appendChild(actions);
        bar.appendChild(clearGroup);

        return bar;
    }

    function getUniqueFilterValues(data, filterName, filterValues, visibleFilters) {
        var otherValues = {};
        Object.keys(filterValues).forEach(function (k) {
            if (k !== filterName) otherValues[k] = filterValues[k];
        });
        var pool = applyFilters(data.selections || [], otherValues);

        var values = [];
        var seen = {};
        pool.forEach(function (sel) {
            if (!sel.rows || !sel.rows[0] || !sel.rows[0].filterData) return;
            var v = sel.rows[0].filterData[filterName];
            if (v === undefined || v === null) return;
            var key = String(v);
            if (!seen[key]) {
                seen[key] = true;
                values.push(v);
            }
        });
        return values.sort(compareValues);
    }

    function compareValues(a, b) {
        var na = sortNumber(a);
        var nb = sortNumber(b);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        return String(a).localeCompare(String(b));
    }

    // The number a filter value sorts by. A proper fraction or mixed number
    // ("1/2", "3/4", "1 1/2" - diffuser slot widths) reads as its value;
    // anything else by its leading number ("12 x 12" -> 12, "208/1" -> 208).
    function sortNumber(v) {
        if (typeof v === 'number') return v;
        var m = /^\s*(?:(\d+)\s+)?(\d+)\/(\d+)\s*$/.exec(String(v));
        if (m && Number(m[2]) < Number(m[3])) {
            return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
        }
        var n = parseFloat(v);
        return isFinite(n) ? n : NaN;
    }

    function applyFilters(selections, filterValues) {
        var activeKeys = [];
        Object.keys(filterValues).forEach(function (k) {
            if (filterValues[k] !== null && filterValues[k] !== undefined) activeKeys.push(k);
        });
        if (activeKeys.length === 0) return selections.slice();

        return selections.filter(function (sel) {
            if (!sel.rows || !sel.rows[0] || !sel.rows[0].filterData) return false;
            var row0Filters = sel.rows[0].filterData;
            return activeKeys.every(function (key) {
                var target = filterValues[key];
                var v = row0Filters[key];
                if (v === undefined || v === null) return false;
                // A list matches any of its values (mini split wall series).
                if (Array.isArray(target)) {
                    return target.some(function (t) { return String(v) === String(t); });
                }
                return String(v) === String(target);
            });
        });
    }

    // ---------------------------------------------------------------
    // Schedule table
    // ---------------------------------------------------------------

    function buildScheduleTable(data, selections, product) {
        var table = document.createElement('table');
        table.className = 'schedule-table';
        // multiLineCells (data.js): keep the workbook's in-cell line
        // breaks (Santa-Fe CFM at several static pressures).
        if (product && product.multiLineCells) table.classList.add('schedule-multiline');
        // Per-product "always hidden" columns (declared in data.js via
        // hiddenSelectionColumns). The project-view schedule creator
        // still shows these; only the browse page hides them.
        var hiddenSet = {};
        var hidden = (product && product.hiddenSelectionColumns) || [];
        hidden.forEach(function (letter) { hiddenSet[letter] = true; });
        // Capacity-driven hides (multi-position splits): always drop the
        // outdoor heat-pump-total duplicate, and drop the whole heat-pump
        // block when the rows in view are all cooling-only.
        if (HHpro.Capacity && HHpro.Capacity.scheduleHiddenColumns) {
            HHpro.Capacity.scheduleHiddenColumns(
                product && product.productKey, data, selections
            ).forEach(function (letter) { hiddenSet[letter] = true; });
        }
        // Products with hideEmptyColumns (diffusers): drop any data
        // column that has no value in the rows currently in view, so
        // e.g. filtering to SPD hides the columns that only apply to
        // other models (APPLICATION, DUCT SIZE, CFM/SIDE, ...).
        if (product && product.hideEmptyColumns) {
            emptyDataColumns(data, selections, product).forEach(function (letter) {
                hiddenSet[letter] = true;
            });
        }
        // Products with typeColumns (LC RTUs): filtering to one unit TYPE
        // hides the other type's all-dash heating columns.
        typeHiddenColumns(product, selections).forEach(function (letter) {
            hiddenSet[letter] = true;
        });
        // LC RTUs: the 47 / 17 F rating columns go when every heat pump row
        // in view shows design values (those rows blank them anyway).
        var gpHidden = gpRatingHidden(data, selections, product);
        gpHidden.forEach(function (letter) { hiddenSet[letter] = true; });
        table.__gpRatingHidden = gpHidden.join(',');
        // The model number column stays pinned beside Actions when the
        // table scrolls sideways, so a row keeps its identity on a 30-column
        // schedule. applyStickyHeaderOffsets sets its left offset.
        var pinCol = pinnedColumn(data, product, hiddenSet);
        table.appendChild(buildScheduleHead(data, hiddenSet, pinCol));
        table.appendChild(buildScheduleBody(data, selections, product, hiddenSet, pinCol));
        return table;
    }

    // The schedule column pinned next to Actions: data.js pinColumn (a
    // letter, or false for none), else the first MODEL-headed column.
    function pinnedColumn(data, product, hiddenSet) {
        if (product && product.pinColumn === false) return null;
        var col = product && product.pinColumn;
        if (!col) {
            var first = findModelColumns(data)[0];
            col = first && first.col;
        }
        if (!col || (hiddenSet && hiddenSet[col])) return null;
        return col;
    }

    // Rating columns GasPackDesign hides for the rows in view: one unit per
    // row shown (per family on kW-variant products), a design one when its
    // design values are toggled on. [] for every other product.
    function gpRatingHidden(data, selections, product) {
        var D = HHpro.GasPackDesign;
        if (!D || !D.hiddenColumnsFor || !product || product.productKey !== D.PRODUCT) return [];
        function on(sel) {
            var e = D.get(sel.id);
            return !!(e && e.payload && e.on !== false);
        }
        var units = product.kwVariants
            ? groupKwFamilies(selections, product.kwVariants).map(function (fam) {
                return { selection: fam.variants[0].sel,
                         design: fam.variants.some(function (v) { return on(v.sel); }) };
            })
            : selections.map(function (sel) { return { selection: sel, design: on(sel) }; });
        return D.hiddenColumnsFor(data, units);
    }

    // What Select adds to the project item besides the selection: the
    // capacity conditions picked on the row (split system tables), the
    // air handler voltage / heater kit (split systems), and the LC RTU
    // design values the row is showing. getGpCtrl is read at click time -
    // a kW family row rebuilds its controller when the kit changes.
    function selectExtra(capCtrl, getGpCtrl, elecCtrl) {
        if (!capCtrl && !getGpCtrl && !elecCtrl) return null;
        return function () {
            var extra = {};
            if (capCtrl) extra.capacityInputs = capCtrl.getState();
            if (elecCtrl) extra.ahuElectrical = elecCtrl.getState();
            var gp = getGpCtrl ? getGpCtrl() : null;
            var gpExtra = (gp && gp.itemExtra) ? gp.itemExtra() : null;
            if (gpExtra) Object.keys(gpExtra).forEach(function (k) { extra[k] = gpExtra[k]; });
            return extra;
        };
    }

    function buildScheduleHead(data, hiddenSet, pinCol) {
        hiddenSet = hiddenSet || {};
        var thead = document.createElement('thead');
        var rows = (data.scheduleHeader && data.scheduleHeader.rows) || [];

        // Skip the first header row if it's a single merged title cell matching
        // scheduleTitle (we already show that title separately above the table).
        var startIdx = 0;
        if (rows.length > 1 && rows[0].length === 1 && rows[0][0].value === data.scheduleTitle) {
            startIdx = 1;
        }
        var displayRows = rows.slice(startIdx);

        var allLetters = (data.scheduleHeader && data.scheduleHeader.columnLetters) || [];

        displayRows.forEach(function (row, rowIndex) {
            var tr = document.createElement('tr');

            if (rowIndex === 0) {
                var actionsTh = document.createElement('th');
                actionsTh.className = 'actions-head';
                actionsTh.rowSpan = displayRows.length;
                actionsTh.textContent = 'Actions';
                tr.appendChild(actionsTh);
            }

            row.forEach(function (cell) {
                // Recompute colspan taking hidden columns into account.
                // A merged header cell that spans cols A..C where only
                // B is hidden should still render, with colspan 2.
                var startCol = allLetters.indexOf(cell.col);
                var origColspan = cell.colspan || 1;
                var visibleSpan = 0;
                if (startCol < 0) {
                    // Column not in the schedule letter set; fall back to
                    // the original colspan (preserves pre-existing behavior
                    // for any edge-case headers).
                    visibleSpan = origColspan;
                } else {
                    for (var i = 0; i < origColspan; i++) {
                        var letter = allLetters[startCol + i];
                        if (!hiddenSet[letter]) visibleSpan++;
                    }
                }
                if (visibleSpan === 0) return;   // entire merge is hidden

                var th = document.createElement('th');
                if (visibleSpan > 1) th.colSpan = visibleSpan;
                if (cell.rowspan && cell.rowspan > 1) th.rowSpan = cell.rowspan;
                if (pinCol && cell.col === pinCol && visibleSpan === 1) th.classList.add('pin-col');
                th.textContent = (cell.value !== null && cell.value !== undefined) ? String(cell.value) : '';
                tr.appendChild(th);
            });

            thead.appendChild(tr);
        });

        return thead;
    }

    function buildScheduleBody(data, selections, product, hiddenSet, pinCol) {
        hiddenSet = hiddenSet || {};
        var tbody = document.createElement('tbody');
        var allLetters = (data.scheduleHeader && data.scheduleHeader.columnLetters) || [];
        var colLetters = allLetters.filter(function (l) { return !hiddenSet[l]; });
        var colIndexMap = {}; // letter -> index in colLetters
        colLetters.forEach(function (l, i) { colIndexMap[l] = i; });

        // kW-merging products collapse same-system / different-kW
        // selections into one row with a kW dropdown.
        var kwVariants = product && product.kwVariants;
        if (kwVariants) {
            var families = groupKwFamilies(selections, kwVariants);
            families.forEach(function (fam) {
                tbody.appendChild(buildKwFamilyRow(fam, kwVariants, product, data, colLetters, pinCol));
            });
            return tbody;
        }

        selections.forEach(function (sel) {
            if (!sel.rows || !sel.rows.length) return;
            var layout = computeCellLayout(sel, colLetters, colIndexMap);

            // Gas Pack rows that a Design Search result was selected onto
            // carry a standard/design values toggle. Null everywhere else.
            var gpCtrl = (HHpro.GasPackDesign && HHpro.GasPackDesign.rowController)
                ? HHpro.GasPackDesign.rowController({
                    productKey: product && product.productKey,
                    data: data,
                    selection: sel
                }) : null;
            var gpCells = {};   // letter -> td, so the toggle can repaint

            // Capacity dropdowns (Mini Split / Sky Air systems with a
            // matching capacity table); null for every other product or
            // system. Only the first row of a selection is driven: the
            // multi-zone (MXM) systems that span several rows have no
            // tables today, and the 1:1 systems that do are single-row.
            var capCtrl = (HHpro.Capacity && HHpro.Capacity.rowController)
                ? HHpro.Capacity.rowController({
                    productKey: product && product.productKey,
                    data: data,
                    scheduleData: (sel.rows[0] && sel.rows[0].scheduleData) || {},
                    // Design Search stamps __capacitySeed on verified
                    // results so their dropdowns open at the evaluated
                    // design conditions instead of the schedule defaults.
                    initial: sel.__capacitySeed || null,
                    onChange: null
                }) : null;

            // Split system air handler voltage -> heater kit dropdowns
            // (AHU ELECTRICAL data); null for every other product. A
            // Design Search kW target stamps __elecSeed with the kit it
            // matched. The temperature rise follows the capacity airflow.
            var elecCtrl = (HHpro.AhuElectrical && HHpro.AhuElectrical.rowController)
                ? HHpro.AhuElectrical.rowController({
                    productKey: product && product.productKey,
                    data: data,
                    scheduleData: (sel.rows[0] && sel.rows[0].scheduleData) || {},
                    initial: sel.__elecSeed || null,
                    onChange: null
                }) : null;
            if (elecCtrl && capCtrl) {
                elecCtrl.setAirflow(capCtrl.getState().airflow);
                capCtrl.subscribe(function (s) { elecCtrl.setAirflow(s.airflow); });
            }
            // Submittal / Docs follow the picked heater kit (Sky Air).
            function getDocSel() { return elecCtrl ? elecCtrl.docSelection(sel) : sel; }

            sel.rows.forEach(function (row, rowIndex) {
                var tr = document.createElement('tr');
                if (gpCtrl) tr.classList.add('gp-design-row');
                // Boundary border only matters when a selection spans
                // multiple rows; on single-row selections it would stack a
                // 2px rule onto every row's 1px bottom border.
                if (rowIndex === 0 && sel.rows.length > 1) {
                    tr.className = 'selection-boundary';
                }

                // Actions cell on first row of each selection; multi-row
                // selections use rowSpan to cover all their rows.
                if (rowIndex === 0) {
                    var td = document.createElement('td');
                    td.className = 'actions-cell';
                    if (sel.rows.length > 1) td.rowSpan = sel.rows.length;
                    // The capacity conditions chosen here (and LC RTU design
                    // values) ride along into the cart on Select.
                    var actions = buildActionButtons(getDocSel, product, data,
                        selectExtra(capCtrl, gpCtrl ? function () { return gpCtrl; } : null, elecCtrl));
                    if (elecCtrl) elecCtrl.onChange(actions.refreshDocState);
                    if (gpCtrl) actions.appendChild(gpCtrl.button(repaintGpCells));
                    td.appendChild(actions);
                    tr.appendChild(td);
                }

                var gpOv = gpCtrl ? gpCtrl.overrides() : null;

                colLetters.forEach(function (colLetter) {
                    var cell = layout[rowIndex][colLetter];
                    if (cell === null) return; // covered by rowSpan/colSpan from earlier
                    var td = document.createElement('td');
                    if (colLetter === pinCol) td.classList.add('pin-col');
                    var value = cell.value;
                    if (elecCtrl && rowIndex === 0 && elecCtrl.handles(colLetter)) {
                        elecCtrl.fillCell(td, colLetter);
                        if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
                        if (cell.colSpan > 1) td.colSpan = cell.colSpan;
                        tr.appendChild(td);
                        return;
                    }
                    if (capCtrl && rowIndex === 0 && capCtrl.handles(colLetter)) {
                        capCtrl.fillCell(td, colLetter);
                        if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
                        if (cell.colSpan > 1) td.colSpan = cell.colSpan;
                        tr.appendChild(td);
                        return;
                    }
                    if (gpOv && Object.prototype.hasOwnProperty.call(gpOv, colLetter)) {
                        value = gpOv[colLetter];
                        td.classList.add('gp-design-cell');
                        gpCells[colLetter] = td;
                    } else if (gpCtrl && gpCtrl.handles(colLetter)) {
                        // Toggle is off: still track the cell so flipping it
                        // on repaints without rebuilding the whole table.
                        gpCells[colLetter] = td;
                    }
                    setCellText(td, formatCellValue(value, colLetter, product && product.productKey));
                    if (rowIndex === 0) decorateCell(product, td, colLetter, data, sel, gpOv || {});
                    if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
                    if (cell.colSpan > 1) td.colSpan = cell.colSpan;
                    tr.appendChild(td);
                });

                tbody.appendChild(tr);
            });

            if (capCtrl) capCtrl.finalize();
            if (elecCtrl) elecCtrl.finalize();

            // Repaint just the swapped cells when the toggle flips, so the
            // table (and the user's scroll position) stays put.
            function repaintGpCells() {
                if (!gpCtrl) return;
                var ov = gpCtrl.overrides();
                var sd = (sel.rows[0] && sel.rows[0].scheduleData) || {};
                Object.keys(gpCells).forEach(function (L) {
                    var td = gpCells[L];
                    var useDesign = Object.prototype.hasOwnProperty.call(ov, L);
                    setCellText(td, formatCellValue(useDesign ? ov[L] : sd[L], L,
                        product && product.productKey));
                    td.classList.toggle('gp-design-cell', useDesign);
                    decorateCell(product, td, L, data, sel, ov);
                });
            }
        });

        return tbody;
    }

    // Browse-page decoration of a painted value cell (decorateScheduleCell,
    // see the header). Never used by the project view or the exports.
    function decorateCell(product, td, colLetter, data, sel, overrides) {
        var key = product && product.productKey;
        var ext = key && HHpro.ProductExtensions && HHpro.ProductExtensions[key];
        if (!ext || typeof ext.decorateScheduleCell !== 'function') return;
        ext.decorateScheduleCell(td, colLetter, { data: data, selection: sel, overrides: overrides || {} });
    }

    /**
     * For a selection with N rows and M schedule columns, return a 2D map
     * layout[rowIndex][colLetter] describing what to render in each cell:
     *   - { value, rowSpan, colSpan }  render this cell
     *   - null                          covered by an earlier row/column's span
     *
     * Three span sources:
     *   1. Vertical spans for columns where only row 0 has a value and the
     *      selection has multiple rows (mini-split outdoor columns).
     *   2. Horizontal spans from sel.rows[i].scheduleCellSpans - a map of
     *      {colLetter: colspan} coming from the JSON (merged cells in the
     *      original Excel, such as the Voltage cell spanning J:L for
     *      "Indoor Powered From Outdoor Unit").
     *   3. Default: each cell spans 1x1.
     *
     * A row's scheduleCellSuffix ({colLetter: text}) is appended to that
     * cell's value - the "*" after a multi split's nominal indoor capacity.
     */
    function computeCellLayout(sel, colLetters, colIndexMap) {
        var numRows = sel.rows.length;
        var layout = [];
        for (var i = 0; i < numRows; i++) layout.push({});

        // Pass 1: vertical span detection (row 0 value, rest blank, N > 1)
        colLetters.forEach(function (colLetter) {
            var rowsWithValue = [];
            sel.rows.forEach(function (row, i) {
                var v = row.scheduleData ? row.scheduleData[colLetter] : undefined;
                if (v !== undefined) rowsWithValue.push(i);
            });

            if (rowsWithValue.length === 0) {
                for (var r = 0; r < numRows; r++) {
                    layout[r][colLetter] = { value: '', rowSpan: 1, colSpan: 1 };
                }
            } else if (rowsWithValue.length === 1 && rowsWithValue[0] === 0 && numRows > 1) {
                layout[0][colLetter] = {
                    value: suffixedCellValue(sel.rows[0], colLetter),
                    rowSpan: numRows,
                    colSpan: 1
                };
                for (var r2 = 1; r2 < numRows; r2++) {
                    layout[r2][colLetter] = null;
                }
            } else {
                sel.rows.forEach(function (row, i) {
                    var v = suffixedCellValue(row, colLetter);
                    layout[i][colLetter] = {
                        value: (v !== undefined ? v : ''),
                        rowSpan: 1,
                        colSpan: 1
                    };
                });
            }
        });

        // Pass 2: apply horizontal spans from scheduleCellSpans.
        sel.rows.forEach(function (row, rowIndex) {
            var spans = row.scheduleCellSpans;
            if (!spans) return;
            Object.keys(spans).forEach(function (startCol) {
                var colspan = parseInt(spans[startCol], 10);
                if (!colspan || colspan <= 1) return;
                var startIdx = colIndexMap[startCol];
                if (startIdx === undefined) return;

                var anchor = layout[rowIndex][startCol];
                if (anchor === null || anchor === undefined) return;

                anchor.colSpan = colspan;

                for (var k = 1; k < colspan; k++) {
                    var coveredIdx = startIdx + k;
                    if (coveredIdx >= colLetters.length) break;
                    var coveredLetter = colLetters[coveredIdx];
                    var rowsCovered = anchor.rowSpan || 1;
                    for (var rr = 0; rr < rowsCovered; rr++) {
                        if (layout[rowIndex + rr]) {
                            layout[rowIndex + rr][coveredLetter] = null;
                        }
                    }
                }
            });
        });

        return layout;
    }

    // A row's value for a column with its scheduleCellSuffix appended
    // (blank and "-" cells get none): "7,000*".
    function suffixedCellValue(row, colLetter) {
        var v = row.scheduleData ? row.scheduleData[colLetter] : undefined;
        var sfx = row.scheduleCellSuffix && row.scheduleCellSuffix[colLetter];
        if (!sfx || v === undefined || v === null || v === '' || v === '-') return v;
        return formatNumber(v) + sfx;
    }

    // Shown text for a schedule value: a product's own override first,
    // then thousands separators on numbers of 1,000+ (JS/format.js).
    function formatCellValue(val, colLetter, productKey) {
        var ext = productKey && HHpro.ProductExtensions && HHpro.ProductExtensions[productKey];
        if (ext && typeof ext.formatScheduleCellValue === 'function') {
            var override = ext.formatScheduleCellValue(colLetter, val);
            if (override !== undefined) return override;
        }
        if (val === null || val === undefined) return '';
        if (typeof val === 'number') return formatNumber(val);
        return String(val);
    }

    function formatNumber(v) {
        return (HHpro.Format && HHpro.Format.number) ? HHpro.Format.number(v) : String(v);
    }

    // An ALL-CAPS workbook label in normal capitalization ("SIZE (INDOOR
    // UNIT #1)" -> "Size (Indoor Unit #1)"); schedule headers keep caps.
    function displayLabel(text) {
        return (HHpro.Format && HHpro.Format.label) ? HHpro.Format.label(text) : String(text || '');
    }

    // Cell text + the muted look for a lone "-" (JS/format.js).
    function setCellText(td, text) {
        if (HHpro.Format && HHpro.Format.setCellText) HHpro.Format.setCellText(td, text);
        else td.textContent = text;
    }

    // ---------------------------------------------------------------
    // Sticky header offsets
    // ---------------------------------------------------------------

    function applyStickyHeaderOffsets(table) {
        var thead = table && table.tHead;
        if (!thead || thead.rows.length === 0) return;

        // Drop every cell out of sticky mode so the thead snaps back to its
        // natural in-flow layout. Then read each row's actual top relative
        // to the thead -- the browser's own layout is the only source of
        // truth when rowspan>1 cells wrap to multiple lines.
        for (var i = 0; i < thead.rows.length; i++) {
            var tr = thead.rows[i];
            for (var j = 0; j < tr.cells.length; j++) {
                tr.cells[j].style.top = '';
            }
        }
        void thead.offsetHeight; // force sync layout in the natural state

        var headTop = thead.getBoundingClientRect().top;
        for (var i2 = 0; i2 < thead.rows.length; i2++) {
            var row = thead.rows[i2];
            // floor: rounding down by sub-pixel makes the next sticky row
            // overlap the previous by a fraction of a pixel rather than
            // leaving a gap that scrolling content can show through.
            var topPx = Math.floor(row.getBoundingClientRect().top - headTop) + 'px';
            for (var k = 0; k < row.cells.length; k++) {
                row.cells[k].style.top = topPx;
            }
        }

        // The pinned model column (pinnedColumn) sticks just right of the
        // pinned Actions column, whatever width Actions ended up.
        var pins = table.querySelectorAll('.pin-col');
        if (pins.length) {
            var actionsHead = thead.querySelector('th.actions-head');
            var leftPx = (actionsHead ? Math.floor(actionsHead.getBoundingClientRect().width) : 0) + 'px';
            for (var p = 0; p < pins.length; p++) pins[p].style.left = leftPx;
        }
    }

    // ---------------------------------------------------------------
    // Per-row action buttons
    //
    // Takes a `getSel` function rather than a fixed selection so
    // kW-variant rows can swap which variant the buttons act on
    // when the user changes the dropdown.
    // ---------------------------------------------------------------

    function buildActionButtons(getSel, product, data, getExtra) {
        var row = document.createElement('div');
        row.className = 'actions-row';
        var ext = product && HHpro.ProductExtensions && HHpro.ProductExtensions[product.productKey];

        // Generated documents for the row as it is now (generatedDocs hook).
        function docOpts() {
            var gen = (ext && typeof ext.generatedDocs === 'function')
                ? ext.generatedDocs(getSel(), data) : null;
            return (gen && gen.length) ? { generated: gen } : undefined;
        }

        // ----- Select (add to cart / project) -----
        var selectBtn = document.createElement('button');
        selectBtn.type = 'button';
        selectBtn.className = 'action-btn action-btn-select';
        selectBtn.textContent = 'Select';
        selectBtn.addEventListener('click', function () {
            if (!HHpro.Cart || typeof HHpro.Cart.addItem !== 'function') return;
            var sel = getSel();
            // Compute a human-readable label for the cart now (so the cart
            // doesn't need access to product data later just to display items).
            var label = HHpro.Cart.computeLabel
                ? HHpro.Cart.computeLabel(product, sel, data)
                : sel.id;
            HHpro.Cart.addItem(product.productKey, sel.id, label,
                (typeof getExtra === 'function') ? getExtra() : undefined);
        });

        // ----- Submittal (open PDF in new tab) -----
        // Submittal and Docs are icon buttons (named by tooltip + aria
        // label) so the pinned Actions column stays narrow; Select keeps
        // its text as the row's main action.
        var SUB_TITLE = 'Submittal - open the PDF';
        var DOCS_TITLE = 'Documents - submittal, manuals, CAD, Revit';
        var subBtn = iconButton('file-text', SUB_TITLE);
        subBtn.addEventListener('click', function () {
            if (HHpro.Docs && typeof HHpro.Docs.openSubmittal === 'function') {
                HHpro.Docs.openSubmittal(product, getSel(), data, docOpts());
            }
        });

        // Strike through the button when the selection has no submittal
        // file, or when every submittal it names isn't on the site yet
        // (HHpro.Docs.checkUrls - checked when the row is drawn, so the
        // click usually knows already). Clicking still explains why.
        // Exposed on the row as refreshDocState so kW-variant rows can
        // re-check when the dropdown swaps the selection. The Docs button
        // strikes through when the site's file index shows none of its
        // documents (no per-file checks: a row can name a dozen).
        function refreshDocState() {
            var D = HHpro.Docs;
            var sel = getSel();
            var named = !(D && typeof D.hasSubmittal === 'function') || D.hasSubmittal(sel, data);
            var urls = (named && D && D.submittalUrls) ? D.submittalUrls(product, sel, data) : [];
            var states = urls.map(function (u) { return D.isAvailable(u); });
            var allMissing = urls.length > 0 && states.every(function (s) { return s === false; });
            var off = !named || allMissing;
            subBtn.classList.toggle('action-btn-no-file', off);
            subBtn.title = !off ? SUB_TITLE
                : named ? 'This item\'s submittal isn\'t available yet'
                        : 'No submittal available for this item';
            subBtn.setAttribute('aria-label', subBtn.title);
            if (states.some(function (s) { return s === undefined; })) {
                D.checkUrls(urls).then(function () {
                    if (subBtn.isConnected && getSel() === sel) refreshDocState();
                });
            } else if (D && D.ready && !refreshDocState.indexWaited) {
                // Drawn before the index arrived: look again once it has.
                refreshDocState.indexWaited = true;
                D.ready().then(function (index) {
                    if (index && subBtn.isConnected && getSel() === sel) refreshDocState();
                });
            }

            var docUrls = (D && D.docUrls) ? D.docUrls(product, sel, data) : [];
            var noDocs = docUrls.length > 0 && !docOpts() && docUrls.every(function (u) {
                return D.isAvailable(u) === false;
            });
            docsBtn.classList.toggle('action-btn-no-file', noDocs);
            docsBtn.title = noDocs ? 'This item\'s documents aren\'t available yet' : DOCS_TITLE;
            docsBtn.setAttribute('aria-label', docsBtn.title);
        }
        row.refreshDocState = refreshDocState;

        // ----- Docs (popup with all available documents) -----
        var docsBtn = iconButton('folder', DOCS_TITLE);
        docsBtn.addEventListener('click', function () {
            if (HHpro.Docs && typeof HHpro.Docs.openDocsModal === 'function') {
                HHpro.Docs.openDocsModal(product, getSel(), data, docOpts());
            }
        });

        refreshDocState();

        row.appendChild(selectBtn);
        row.appendChild(subBtn);
        row.appendChild(docsBtn);

        // ----- Product-specific extras (rowActionButtons hook) -----
        if (ext && typeof ext.rowActionButtons === 'function') {
            var extras = ext.rowActionButtons(getSel, data) || [];
            extras.forEach(function (b) { row.appendChild(b); });
            // Keeps every button on one line (products.css).
            if (extras.length) row.classList.add('actions-row-extra');
        }
        return row;
    }

    // A compact row action shown as an icon; the title is its tooltip and
    // its accessible name.
    function iconButton(iconName, title) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'action-btn action-btn-secondary action-btn-icon';
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.appendChild(HHpro.UI.icon(iconName));
        return btn;
    }

    // ---------------------------------------------------------------
    // kW-family row (used by buildScheduleBody for products that
    // merge kW variants -- see HHpro.Schedule.groupKwFamilies).
    // ---------------------------------------------------------------

    function buildKwFamilyRow(fam, kwVariants, product, data, colLetters, pinCol) {
        // No selection-boundary class here: kW family rows are always
        // single rows, so the 1px row border is the right separator.
        var tr = document.createElement('tr');

        var currentIdx = fam.defaultIdx;
        // A heat pump family whose kit was picked in Design Search opens on
        // that kit, so the design values it carries are what shows first.
        // If more than one variant carries a payload (stored before Select
        // cleared siblings), the most recent selection wins.
        if (fam.variants.length > 1 && HHpro.GasPackDesign && HHpro.GasPackDesign.get &&
            product && product.productKey === HHpro.GasPackDesign.PRODUCT) {
            var latest = -1;
            for (var vi = 0; vi < fam.variants.length; vi++) {
                var entry = HHpro.GasPackDesign.get(fam.variants[vi].sel.id);
                if (entry && (entry.at || 0) > latest) { latest = entry.at || 0; currentIdx = vi; }
            }
        }
        function getCurrentSel() { return fam.variants[currentIdx].sel; }

        // Capacity dropdowns (Multi Position Split systems with a matching
        // capacity table); null for every other product/system. The matchup
        // is the same across kW variants, so it's built once.
        var capCtrl = (HHpro.Capacity && HHpro.Capacity.rowController)
            ? HHpro.Capacity.rowController({
                productKey: product && product.productKey,
                data: data,
                scheduleData: (getCurrentSel().rows[0] && getCurrentSel().rows[0].scheduleData) || {},
                // Design Search stamps __capacitySeed on verified results
                // so their dropdowns open at the evaluated design
                // conditions instead of the schedule defaults.
                initial: getCurrentSel().__capacitySeed || null,
                onChange: null
            }) : null;

        // LC RTU rows a Design Search result was selected onto carry the
        // standard/design values toggle (same as the plain-row path in
        // buildScheduleBody). The payload belongs to ONE kW variant (a heat
        // pump result names its heat kit), so the controller follows the
        // dropdown: other kits show their standard values and no toggle.
        function makeGpCtrl() {
            return (HHpro.GasPackDesign && HHpro.GasPackDesign.rowController)
                ? HHpro.GasPackDesign.rowController({
                    productKey: product && product.productKey,
                    data: data,
                    selection: getCurrentSel()
                }) : null;
        }
        var gpCtrl = makeGpCtrl();
        var gpButton = null;
        tr.classList.toggle('gp-design-row', !!gpCtrl);

        // Actions cell -- buttons read the live variant via getSel; the
        // capacity conditions chosen here (and LC RTU design values, from
        // whichever kit's controller is live) ride along into the cart.
        var actionsTd = document.createElement('td');
        actionsTd.className = 'actions-cell';
        var isGp = !!(HHpro.GasPackDesign && product &&
                      product.productKey === HHpro.GasPackDesign.PRODUCT);
        var actionsRow = buildActionButtons(getCurrentSel, product, data,
            selectExtra(capCtrl, isGp ? function () { return gpCtrl; } : null));
        if (gpCtrl) {
            gpButton = gpCtrl.button(repaintCells);
            actionsRow.appendChild(gpButton);
        }
        actionsTd.appendChild(actionsRow);
        tr.appendChild(actionsTd);

        // Track the plain value tds so they can be repainted when the
        // dropdown changes (dependent columns) or the design toggle flips.
        var valueCells = {};
        // The family's own variant dimension (kW, or gas heat size on LC
        // RTU gas packs - see variantCfgFor).
        var cfg = fam.cfg || kwVariants;
        var variantCol = cfg.variantColumn;
        // singleAsText: a family with nothing to choose shows its kW as
        // plain text rather than a one-option dropdown.
        var kwDropdown = fam.variants.length > 1 || !cfg.singleAsText;

        colLetters.forEach(function (colLetter) {
            var td = document.createElement('td');
            if (colLetter === pinCol) td.classList.add('pin-col');

            if (capCtrl && capCtrl.handles(colLetter)) {
                capCtrl.fillCell(td, colLetter);
            } else if (colLetter === variantCol && kwDropdown) {
                td.classList.add('kw-variant-cell');
                td.appendChild(buildKwSelect(fam, currentIdx, function (newIdx) {
                    currentIdx = newIdx;
                    refreshDependents();
                    // Temperature rise is derived from kW AND the airflow
                    // dropdown, so the capacity controller owns that cell
                    // (it isn't a value cell) - hand it the new kW.
                    if (capCtrl) capCtrl.setAuxKw(fam.variants[newIdx].kw);
                }));
            } else {
                valueCells[colLetter] = td;
            }

            tr.appendChild(td);
        });
        repaintCells();

        if (capCtrl) capCtrl.finalize();

        // Every value cell from the live variant, with its design values
        // laid over when the toggle is on.
        function repaintCells() {
            var ov = gpCtrl ? gpCtrl.overrides() : {};
            var sd = (getCurrentSel().rows[0] && getCurrentSel().rows[0].scheduleData) || {};
            Object.keys(valueCells).forEach(function (L) {
                var td = valueCells[L];
                var useDesign = Object.prototype.hasOwnProperty.call(ov, L);
                setCellText(td, formatCellValue(useDesign ? ov[L] : sd[L], L,
                    product && product.productKey));
                td.classList.toggle('gp-design-cell', useDesign);
                decorateCell(product, td, L, data, getCurrentSel(), ov);
            });
        }

        function refreshDependents() {
            // The design payload belongs to one variant: rebuild the
            // controller (and its toggle button) for the variant now shown.
            var nextCtrl = makeGpCtrl();
            if (gpButton && gpButton.parentNode) gpButton.parentNode.removeChild(gpButton);
            gpButton = null;
            gpCtrl = nextCtrl;
            if (gpCtrl) {
                gpButton = gpCtrl.button(repaintCells);
                actionsRow.appendChild(gpButton);
            }
            tr.classList.toggle('gp-design-row', !!gpCtrl);
            repaintCells();
            // Variants can differ in submittal availability
            if (actionsRow.refreshDocState) actionsRow.refreshDocState();
        }

        return tr;
    }

    /**
     * Build the kW <select> + chevron icon for the variant cell.
     * Calls onChange(newIdx) whenever the user picks a different kW.
     */
    function buildKwSelect(fam, initialIdx, onChange) {
        var wrap = document.createElement('span');
        wrap.className = 'kw-variant-control';

        var select = document.createElement('select');
        select.className = 'kw-variant-select';
        select.setAttribute('aria-label',
            (fam.cfg && fam.cfg.ariaLabel) || 'Aux electric heat (kW)');

        fam.variants.forEach(function (v, idx) {
            var opt = document.createElement('option');
            opt.value = String(idx);
            opt.textContent = (v.label != null) ? v.label : formatKwLabel(v.kw);
            if (idx === initialIdx) opt.selected = true;
            select.appendChild(opt);
        });

        select.addEventListener('change', function () {
            var idx = parseInt(select.value, 10);
            if (isNaN(idx)) idx = 0;
            onChange(idx);
        });

        var chevron = document.createElement('span');
        chevron.className = 'kw-variant-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.textContent = '▾'; // ▾

        wrap.appendChild(select);
        wrap.appendChild(chevron);
        return wrap;
    }

    function formatKwLabel(kw) {
        if (kw === null || kw === undefined || kw === '') return '';
        return String(kw);
    }

    // ---------------------------------------------------------------
    // kW-variant family helpers
    // ---------------------------------------------------------------

    function getKwVariantsConfig(productKey) {
        if (!productKey || !HHpro.Data || !HHpro.Data.getProduct) return null;
        var product = HHpro.Data.getProduct(productKey);
        return (product && product.kwVariants) || null;
    }

    /**
     * The variant dimension a selection belongs to. Normally the product's
     * kwVariants config itself; an entry in kwVariants.alternates whose
     * filter matches the row replaces it (LC RTUs: gas packs vary by gas
     * heat size in the Input column, heat pumps by kW).
     */
    function variantCfgFor(sel, kwVariants) {
        var alts = (kwVariants && kwVariants.alternates) || [];
        var fd = (sel && sel.rows && sel.rows[0] && sel.rows[0].filterData) || {};
        for (var i = 0; i < alts.length; i++) {
            var v = fd[alts[i].filter];
            if (v != null && String(v).trim().toUpperCase() === String(alts[i].value).toUpperCase()) {
                return alts[i];
            }
        }
        return kwVariants;
    }

    // Dropdown label for one variant: the variant cell's value, plus the
    // row's labelFilter value when the config names one ("45 (Low)").
    function variantLabelFor(sel, cfg) {
        var kw = readVariantKw(sel, cfg.variantColumn);
        var text = formatKwLabel(kw);
        if (!cfg.labelFilter) return text;
        var fd = (sel.rows && sel.rows[0] && sel.rows[0].filterData) || {};
        var tag = fd[cfg.labelFilter];
        if (tag == null || tag === '' || tag === '-') return text;
        tag = String(tag).toLowerCase().replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
        return text + ' (' + tag + ')';
    }

    /**
     * Group a flat selection list into "kW families." Two selections
     * are in the same family iff they share a variant dimension (see
     * variantCfgFor) and agree on every scheduleData column EXCEPT that
     * dimension's variant column and its dependent columns.
     *
     * Returns an array of:
     *   { defaultSel, defaultIdx, cfg, variants: [{kw, label, sel}, ...] }
     * with variants sorted so the configured defaultValue (e.g. "-"
     * or 0) comes first, then the rest numerically ascending. `cfg` is
     * the family's variant dimension (variantColumn, dependentColumns ...).
     */
    function groupKwFamilies(selections, kwVariants) {
        if (!Array.isArray(selections) || !selections.length) return [];
        if (!kwVariants) {
            return selections.map(function (sel) {
                return {
                    defaultSel: sel,
                    defaultIdx: 0,
                    cfg: null,
                    variants: [{ kw: null, sel: sel }]
                };
            });
        }

        var cfgs = [kwVariants].concat(kwVariants.alternates || []);
        var ignoredByCfg = cfgs.map(function (cfg) {
            var ignored = {};
            ignored[cfg.variantColumn] = true;
            (cfg.dependentColumns || []).forEach(function (c) { ignored[c] = true; });
            return ignored;
        });

        var families = [];
        var byKey = {};

        selections.forEach(function (sel) {
            var cfg = variantCfgFor(sel, kwVariants);
            var variant = { kw: readVariantKw(sel, cfg.variantColumn),
                            label: variantLabelFor(sel, cfg), sel: sel };
            // Multi-row selections aren't expected for kW-merging
            // products, but if one shows up just treat it as its
            // own family rather than mis-merging.
            if (!sel.rows || sel.rows.length !== 1) {
                families.push({
                    defaultSel: sel,
                    defaultIdx: 0,
                    cfg: cfg,
                    variants: [variant]
                });
                return;
            }
            var ci = cfgs.indexOf(cfg);
            var key = ci + '#' + familyKey(sel.rows[0].scheduleData || {}, ignoredByCfg[ci]);
            var fam = byKey[key];
            if (!fam) {
                fam = { defaultSel: null, defaultIdx: 0, cfg: cfg, variants: [] };
                byKey[key] = fam;
                families.push(fam);
            }
            fam.variants.push(variant);
        });

        families.forEach(function (fam) {
            var defaultValue = fam.cfg.defaultValue;
            fam.variants.sort(function (a, b) { return compareKw(a.kw, b.kw, defaultValue); });
            fam.defaultIdx = 0;
            for (var i = 0; i < fam.variants.length; i++) {
                if (sameKw(fam.variants[i].kw, defaultValue)) {
                    fam.defaultIdx = i;
                    break;
                }
            }
            fam.defaultSel = fam.variants[fam.defaultIdx].sel;
        });

        return families;
    }

    function readVariantKw(sel, variantCol) {
        var sd = (sel.rows && sel.rows[0] && sel.rows[0].scheduleData) || {};
        return sd[variantCol];
    }

    function familyKey(scheduleData, ignored) {
        var keys = Object.keys(scheduleData).filter(function (k) { return !ignored[k]; });
        keys.sort();
        var parts = keys.map(function (k) {
            var v = scheduleData[k];
            return k + '=' + (v === null || v === undefined ? '' : String(v));
        });
        return parts.join('|');
    }

    function sameKw(a, b) {
        if (a === b) return true;
        // Numeric equality across "5" and 5
        var an = parseFloat(a);
        var bn = parseFloat(b);
        if (!isNaN(an) && !isNaN(bn)) return an === bn;
        return String(a) === String(b);
    }

    function compareKw(a, b, defaultValue) {
        if (defaultValue !== undefined) {
            if (sameKw(a, defaultValue)) return -1;
            if (sameKw(b, defaultValue)) return 1;
        }
        var an = parseFloat(a);
        var bn = parseFloat(b);
        var aNum = !isNaN(an);
        var bNum = !isNaN(bn);
        if (aNum && bNum) return an - bn;
        if (aNum) return -1;
        if (bNum) return 1;
        return String(a).localeCompare(String(b));
    }

    /**
     * Find the family that contains a given selection id, scoped to
     * the full product data (not a filtered subset). Used by the
     * project-view schedule to look up the dropdown options for a
     * cart item's chosen variant.
     */
    function findKwFamilyForSelection(data, productKey, selectionId) {
        var kw = getKwVariantsConfig(productKey);
        if (!kw || !data || !Array.isArray(data.selections)) return null;
        var families = groupKwFamilies(data.selections, kw);
        for (var i = 0; i < families.length; i++) {
            for (var j = 0; j < families[i].variants.length; j++) {
                if (families[i].variants[j].sel.id === selectionId) {
                    return { family: families[i], variantIdx: j };
                }
            }
        }
        return null;
    }
})();