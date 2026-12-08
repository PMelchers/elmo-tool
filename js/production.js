/* Elmo tool - production for guides: everything that can be built (common/units/equipment, base game + mod), which
 * military industrial organizations fit it (common/equipment_groups), and a rough output per day. */
(function (FB) {
	'use strict';
	const P = FB.production = { items: new Map(), groups: {}, loc: {}, ready: false, loading: false, sig: '', status: '' };
	const isBlock = (e) => e && Array.isArray(e.v);
	const key = (e) => String(e.k).toLowerCase();
	const find = (en, k) => (en || []).find((e) => key(e) === k);
	const sval = (e) => (e && typeof e.v === 'string' ? e.v.replace(/^"|"$/g, '') : '');
	const bare = (e) => (!e ? [] : isBlock(e) ? e.v.map((x) => (x.v === undefined || x.v === null ? x.k : x.k === undefined || x.k === null ? x.v : x.k)).filter(Boolean).map((s) => String(s).replace(/^"|"$/g, '')) : [sval(e)].filter(Boolean));
	const pretty = (id) => { const s = String(id || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
	const text = (loc, k) => { let v = loc[k]; if (v === undefined) return ''; const ref = /^\$([A-Za-z0-9_]+)\$$/.exec(v); if (ref) v = loc[ref[1]] || ''; return String(v).replace(/§./g, '').replace(/\$[^$]*\$/g, '').replace(/\[[^\]]*\]/g, '').trim(); };

	/* common/defines: military factory 3.5, dockyard 2.0 production a day; efficiency starts capped at 50% */
	P.SPEED = { mil: 3.5, nav: 2.0 };
	P.CATEGORIES = [['land', 'Infantry & support'], ['armor', 'Tanks'], ['air', 'Aircraft'], ['naval', 'Ships & convoys']];

	/* ---------- reading ---------- */
	P.parseEquipment = function (src, from, into) {
		FB.importer.parse(src).forEach((top) => {
			if (key(top) !== 'equipments' || !isBlock(top)) return;
			top.v.forEach((e) => {
				if (!isBlock(e)) return;
				const res = find(e.v, 'resources');
				into[e.k] = {
					id: e.k, src: from,
					archetype: sval(find(e.v, 'archetype')), isArchetype: sval(find(e.v, 'is_archetype')) === 'yes',
					buildable: sval(find(e.v, 'is_buildable')) !== 'no',
					types: bare(find(e.v, 'type')), category: sval(find(e.v, 'interface_category')), picture: sval(find(e.v, 'picture')),
					cost: Number(sval(find(e.v, 'build_cost_ic'))) || 0, year: Number(sval(find(e.v, 'year'))) || 0,
					resources: res && isBlock(res) ? Object.fromEntries(res.v.filter((r) => Number(r.v)).map((r) => [r.k, Number(r.v)])) : null
				};
			});
		});
		return into;
	};
	P.parseGroups = function (src, into) {
		FB.importer.parse(src).forEach((e) => { if (isBlock(e) && find(e.v, 'equipment_type')) into[e.k] = bare(find(e.v, 'equipment_type')); });
		return into;
	};

	function categoryOf(it) {
		const t = it.types.join(' '), c = it.category;
		if (/ship|submarine|carrier|convoy|floating_harbor/.test(c + ' ' + t + ' ' + it.id)) return 'naval';
		if (/_air$/.test(c)) return 'air';
		if (/_armor$/.test(c)) return 'armor';
		if (/_land$/.test(c)) return 'land';
		if (/fighter|bomber|\bcas\b|scout_plane|air_transport|missile|airframe/.test(t + ' ' + it.id)) return 'air';
		return /armor|tank/.test(t + ' ' + it.id) ? 'armor' : 'land';
	}

	/** Base game + mod, { path: text } each. Variants get what they do not set themselves from their archetype. */
	P.build = function (game, gameLoc, mod, modLoc, replaced) {
		const loc = Object.assign({}, gameLoc || {}, modLoc || {});
		const files = Object.assign({}, FB.withoutReplaced(game || {}, replaced));
		Object.keys(mod || {}).forEach((p) => { delete files[p]; });
		const raw = {}, groups = {};
		const read = (set, from) => Object.keys(set).sort().forEach((p) => {
			if (/^common\/units\/equipment\//i.test(p)) P.parseEquipment(set[p], from, raw);
			else if (/^common\/equipment_groups\//i.test(p)) P.parseGroups(set[p], groups);
		});
		read(files, 'game');
		read(mod || {}, 'mod');
		const items = new Map();
		Object.values(raw).forEach((r) => {
			if (r.isArchetype || !r.buildable) return;
			const a = raw[r.archetype] || null;
			const it = {
				id: r.id, src: r.src, archetype: r.archetype || r.id, year: r.year || (a && a.year) || 0,
				types: r.types.length ? r.types : a ? a.types : [], category: r.category || (a && a.category) || '',
				picture: r.picture || (a && a.picture) || '', cost: r.cost || (a && a.cost) || 0,
				resources: Object.assign({}, a && a.resources, r.resources)
			};
			if (!it.cost) return;
			it.group = categoryOf(it);
			it.domain = it.group === 'naval' ? 'nav' : 'mil';
			items.set(it.id, it);
		});
		Object.assign(P, { items, groups, loc, ready: true });
		return P;
	};
	P.item = (id) => P.items.get(id) || null;
	/** The generic name ("Infantry Equipment III"). */
	P.typeName = (id) => text(P.loc, id) || text(P.loc, (P.item(id) || {}).archetype) || pretty(id);
	/** The name a nation sees ("PPS-43"). */
	P.nameOf = (id, tag) => (tag && text(P.loc, tag + '_' + id)) || P.typeName(id);
	P.iconNames = function (id, tag) {
		const it = P.item(id), names = [];
		const add = (x) => { if (!x) return; if (tag) names.push('GFX_' + tag + '_' + x + '_medium'); names.push('GFX_' + x + '_medium'); };
		add(id);
		if (it) { add(it.picture); add(it.archetype); }
		return names;
	};
	P.iconOf = (id, tag) => { const n = P.iconNames(id, tag); return (FB.gfx && FB.gfx.find && FB.gfx.find(n)) || n[n.length - 1] || ''; };

	/** Whether an organization works on this equipment (its equipment_type, or that of the template it includes). */
	P.fits = function (org, id) {
		const it = P.item(id);
		if (!org || !it) return false;
		const mine = new Set([it.id, it.archetype].concat(it.types));
		Object.entries(P.groups).forEach(([g, list]) => { if (list.some((x) => mine.has(x))) mine.add(g); });
		const typesOf = (o, seen) => { if (!o || seen.has(o.id)) return []; seen.add(o.id); return o.equipment.length ? o.equipment : typesOf(o.include && FB.mios ? FB.mios.byId(o.include) : null, seen); };
		return typesOf(org, new Set()).some((t) => mine.has(t));
	};

	/** Factories per line the game allows. */
	P.maxFactories = function (line) {
		const it = P.item(line.id), s = (it ? it.types.join(' ') + ' ' + it.id : line.id || '') + '';
		if (/railway_gun|floating_harbor/.test(s)) return 5;
		if (line.domain !== 'nav') return 150;
		if (/convoy/.test(s)) return 15;
		return /capital_ship|carrier|heavy/.test(s) ? 5 : 10;
	};
	/**
	 * A rough output a day. setup: { efficiency %, bonus % }. Dockyards have no production efficiency.
	 * Returns null when the cost is unknown.
	 */
	P.perDay = function (line, setup) {
		if (!line.cost || !line.factories) return line.cost ? 0 : null;
		const eff = line.domain === 'nav' ? 1 : (Number(setup && setup.efficiency) || 50) / 100;
		return line.factories * P.SPEED[line.domain === 'nav' ? 'nav' : 'mil'] * eff * (1 + (Number(setup && setup.bonus) || 0) / 100) / line.cost;
	};
	P.rateText = function (line, setup) {
		const r = P.perDay(line, setup);
		if (r === null) return 'cost unknown';
		if (line.domain === 'nav') return r ? Math.ceil(1 / r) + ' days per ship' : 'no dockyards';
		return r >= 1 || !r ? +r.toFixed(2) + '/day' : +(r * 7).toFixed(2) + '/week';
	};
	/** Totals of a plan: factories used and resources needed (military lines need them for every factory). */
	P.totals = function (lines) {
		const out = { mil: 0, nav: 0, resources: {} };
		(lines || []).forEach((l) => {
			out[l.domain === 'nav' ? 'nav' : 'mil'] += l.factories || 0;
			Object.entries(l.resources || {}).forEach(([k, v]) => { const n = l.domain === 'nav' ? (l.factories ? v : 0) : v * (l.factories || 0); if (n) out.resources[k] = (out.resources[k] || 0) + n; });
		});
		return out;
	};
	P.resourceName = (k) => text(P.loc, 'PRODUCTION_MATERIALS_' + String(k).toUpperCase()) || pretty(k);

	const DIRS = [['common/units/equipment', /\.txt$/i], ['common/equipment_groups', /\.txt$/i]];
	P.DIRS = DIRS;
	const sig = () => (FB.server && FB.server.active ? 'g' : '') + '|' + (FB.ws.active ? FB.ws.name + (FB.ws.path || '') : '');
	let gameCache = null, pending = null;
	P.load = function (force) {
		if (pending) return pending;
		if (P.ready && !force && P.sig === sig()) return Promise.resolve();
		P.loading = true;
		pending = (async () => {
			try {
				if (!gameCache && FB.server && FB.server.active && FB.server.info && FB.server.info.game) gameCache = await FB.readGame(DIRS, /l_english\.ya?ml$/i);
			} catch (e) { /* game not available: mod only */ }
			const g = gameCache || { files: {}, loc: {} }, on = FB.ws.active;
			P.build(g.files, g.loc, on ? FB.ws.productionFiles || {} : {}, on ? FB.ws.loc : {}, on ? FB.ws.replacePaths : null);
			P.sig = sig(); P.loading = false; pending = null;
			P.status = P.items.size + ' things to build';
		})();
		return pending;
	};
})(window.FB = window.FB || {});
