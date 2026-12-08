/* Elmo tool - research and intelligence agency data for guides: the technologies (common/technologies) laid out like
 * the game's research screen (interface/countrytechtreeview.gui), and the agency upgrades
 * (common/intelligence_agency_upgrades), from the base game and the open mod. */
(function (FB) {
	'use strict';
	const h = (...a) => FB.h(...a);
	const R = FB.research = { folders: [], techs: new Map(), grids: {}, branches: [], loc: {}, ready: false, loading: false, sig: '', status: '' };
	const SLOT = 70;
	const isBlock = (e) => e && Array.isArray(e.v);
	const find = (en, k) => (en || []).find((e) => String(e.k).toLowerCase() === k);
	const sval = (e) => (e && typeof e.v === 'string' ? e.v.replace(/^"|"$/g, '') : '');
	const bare = (e) => (!e ? [] : isBlock(e) ? e.v.map((x) => (x.v === undefined || x.v === null ? x.k : x.k === undefined || x.k === null ? x.v : x.k)).filter(Boolean).map((s) => String(s).replace(/^"|"$/g, '')) : [sval(e)].filter(Boolean));
	const pretty = (id) => { const s = String(id || '').replace(/^(tech|upgrade|branch)_/, '').replace(/_folder$/, '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
	const clean = (s) => String(s || '').replace(/§./g, '').replace(/\$[^$]*\$/g, '').replace(/\[[^\]]*\]/g, '').trim();
	const text = (loc, k) => { let v = loc[k]; if (v === undefined) return ''; const ref = /^\$([A-Za-z0-9_]+)\$$/.exec(v); if (ref) v = loc[ref[1]]; return clean(v); };

	/* ---------- reading ---------- */

	/** Technologies of one file. Position variables (@1936 = 2) are defined at the top of the file or block. */
	R.parseTechs = function (src, path, from) {
		const vars = {}, out = [];
		const num = (v) => { const s = String(v || ''); const n = Number(s.startsWith('@') ? vars[s] : s); return Number.isFinite(n) ? n : 0; };
		const readVars = (en) => en.forEach((e) => { if (/^@/.test(e.k) && typeof e.v === 'string') vars[e.k] = num(e.v); });
		const top = FB.importer.parse(src);
		readVars(top);
		top.forEach((t) => {
			if (t.k !== 'technologies' || !isBlock(t)) return;
			readVars(t.v);
			t.v.forEach((e) => {
				if (!isBlock(e) || /^@/.test(e.k)) return;
				const folders = e.v.filter((x) => x.k === 'folder' && isBlock(x)).map((f) => { const p = find(f.v, 'position'); return { name: sval(find(f.v, 'name')), x: p && isBlock(p) ? num(sval(find(p.v, 'x'))) : 0, y: p && isBlock(p) ? num(sval(find(p.v, 'y'))) : 0 }; });
				out.push({
					id: e.k, src: from, file: path, folders,
					year: Number(sval(find(e.v, 'start_year'))) || 0,
					leads: e.v.filter((x) => x.k === 'path' && isBlock(x)).map((x) => sval(find(x.v, 'leads_to_tech'))).filter(Boolean),
					subs: bare(find(e.v, 'sub_technologies')),
					unlocks: ['enable_equipments', 'enable_subunits', 'enable_equipment_modules'].flatMap((k) => bare(find(e.v, k)))
				});
			});
		});
		return out;
	};

	/** The research screen: for every folder the boxes (<first tech>_tree) the trees are drawn in. */
	R.parseGui = function (src, into) {
		into = into || {};
		const pos = (en, at) => { const p = find(en, 'position'); return p && isBlock(p) ? { x: at.x + (Number(sval(find(p.v, 'x'))) || 0), y: at.y + (Number(sval(find(p.v, 'y'))) || 0) } : { x: at.x, y: at.y }; };
		const walk = (list, folder, at) => list.forEach((e) => {
			if (!isBlock(e)) return;
			const key = String(e.k).toLowerCase(), name = sval(find(e.v, 'name'));
			if (key === 'gridboxtype' && folder && /_tree$/i.test(name)) {
				const s = find(e.v, 'slotsize'), p = pos(e.v, at);
				into[folder] = into[folder] || {};
				into[folder][name.replace(/_tree$/i, '')] = { x: p.x, y: p.y, w: (s && isBlock(s) && Number(sval(find(s.v, 'width')))) || SLOT, h: (s && isBlock(s) && Number(sval(find(s.v, 'height')))) || SLOT, left: sval(find(e.v, 'format')).toUpperCase() === 'LEFT' };
			} else if (key === 'containerwindowtype') {
				if (/folder$/i.test(name) && !folder) walk(e.v, name, { x: 0, y: 0 });
				else walk(e.v, folder, folder ? pos(e.v, at) : at);
			} else walk(e.v, folder, at);
		});
		walk(FB.importer.parse(src), '', { x: 0, y: 0 });
		return into;
	};

	/** common/technology_tags: the order of the research tabs. Folders for players without a DLC are left out. */
	R.parseFolders = function (src) {
		const out = [];
		FB.importer.parse(src).forEach((t) => {
			if (t.k !== 'technology_folders' || !isBlock(t)) return;
			t.v.forEach((f) => {
				if (!isBlock(f) || sval(find(f.v, 'doctrine')) === 'yes') return;
				const av = find(f.v, 'available');
				const without = av && isBlock(av) && av.v.some((x) => String(x.k).toLowerCase() === 'not' && isBlock(x) && find(x.v, 'has_dlc'));
				out.push({ id: f.k, ledger: sval(find(f.v, 'ledger')), without: !!without });
			});
		});
		return out;
	};

	const UPGRADE_FLAT = /^(intelligence_agency_defense|.*_slots?)$/;
	function upgradeEffects(en, loc) {
		const plain = [], flat = [];
		en.forEach((e) => (UPGRADE_FLAT.test(e.k) && typeof e.v === 'string' ? flat : plain).push(e));
		const names = flat.map((e) => (Number(e.v) > 0 ? '+' : '') + Number(e.v) + ' ' + (text(loc, 'MODIFIER_' + e.k.toUpperCase()) || pretty(e.k)));
		return names.concat(FB.doctrines ? FB.doctrines.effects(plain, loc) : []);
	}

	/** common/intelligence_agency_upgrades: branches with upgrades, each with one or more levels. */
	R.parseUpgrades = function (src, from, loc) {
		loc = loc || {};
		const out = [];
		FB.importer.parse(src).forEach((b) => {
			if (!isBlock(b) || /^@/.test(b.k)) return;
			const upgrades = b.v.filter((u) => isBlock(u) && !/^@/.test(u.k)).map((u) => ({
				id: u.k, src: from, name: text(loc, u.k) || pretty(u.k), desc: text(loc, u.k + '_desc'), icon: sval(find(u.v, 'picture')),
				levels: u.v.filter((x) => x.k === 'level' && isBlock(x)).map((l) => { const m = find(l.v, 'modifier'); return m && isBlock(m) ? upgradeEffects(m.v, loc) : []; })
			}));
			if (upgrades.length) out.push({ id: b.k, name: text(loc, b.k) || pretty(b.k), upgrades });
		});
		return out;
	};

	/**
	 * Base game + mod. game / mod: { path: text } of technologies, technology_tags, agency upgrades and the research
	 * screen. A mod file with the same path replaces the game's, a mod definition with the same id wins.
	 */
	R.build = function (game, gameLoc, mod, modLoc, replaced) {
		const loc = Object.assign({}, gameLoc || {}, modLoc || {});
		const files = Object.assign({}, FB.withoutReplaced(game || {}, replaced));
		Object.keys(mod || {}).forEach((p) => { delete files[p]; });
		const all = Object.entries(files).map(([p, t]) => [p, t, 'game']).concat(Object.entries(mod || {}).map(([p, t]) => [p, t, 'mod'])).sort((a, b) => (a[2] === b[2] ? a[0].localeCompare(b[0]) : a[2] === 'game' ? -1 : 1));
		const techs = new Map(), grids = {}, branches = new Map();
		let folders = [];
		all.forEach(([path, src, from]) => {
			if (/^common\/technologies\//i.test(path)) R.parseTechs(src, path, from).forEach((t) => techs.set(t.id, t));
			else if (/^common\/technology_tags\//i.test(path)) R.parseFolders(src).forEach((f) => { folders = folders.filter((x) => x.id !== f.id).concat(f); });
			else if (/^common\/intelligence_agency_upgrades\//i.test(path)) R.parseUpgrades(src, from, loc).forEach((b) => {
				const had = branches.get(b.id);
				if (!had) { branches.set(b.id, b); return; }
				b.upgrades.forEach((u) => { const i = had.upgrades.findIndex((x) => x.id === u.id); if (i >= 0) had.upgrades[i] = u; else had.upgrades.push(u); });
			});
			else if (/\.gui$/i.test(path)) R.parseGui(src, grids);
		});
		const used = new Set();
		techs.forEach((t) => t.folders.forEach((f) => used.add(f.name)));
		used.forEach((id) => { if (id && !folders.some((f) => f.id === id)) folders.push({ id, ledger: '', without: false }); });
		folders = folders.filter((f) => used.has(f.id) && !f.without && !/doctrine/i.test(f.id)).map((f) => Object.assign({}, f, { name: text(loc, f.id) || text(loc, f.id + '_name') || text(loc, f.id.replace(/^(bba|nsb|mtg)_?/, '')) || pretty(f.id.replace(/^(bba|nsb|mtg)_/, '')) }));
		// a mod can keep the old tree next to its DLC version without saying which is which: only the newer one shows
		const OLD = { armour_folder: 'nsb_armour_folder', air_techs_folder: 'bba_air_techs_folder', naval_folder: 'mtgnavalfolder' };
		folders = folders.filter((f) => !(OLD[f.id] && folders.some((o) => o.id === OLD[f.id])));
		// two tabs with one name (two "Naval" folders) get their id's own word behind it
		folders.forEach((f) => { if (folders.some((o) => o !== f && o.name === f.name) && /support/i.test(f.id)) f.name += ' support'; });
		Object.assign(R, { techs, grids, folders, branches: [...branches.values()], loc, ready: true });
		return R;
	};

	R.tech = (id) => R.techs.get(id) || null;
	R.upgrade = (id) => { for (const b of R.branches) { const u = b.upgrades.find((x) => x.id === id); if (u) return Object.assign({ branch: b.name }, u); } return null; };
	R.folder = (id) => R.folders.find((f) => f.id === id) || null;
	/** The name a nation sees: its own equipment names come first. */
	R.techName = function (id, tag) {
		const t = R.tech(id), loc = R.loc, keys = [];
		const un = t ? t.unlocks : [];
		if (tag) { keys.push(tag + '_' + id); un.slice(0, 1).forEach((u) => keys.push(tag + '_' + u)); }
		keys.push(id);
		un.slice(0, 1).forEach((u) => keys.push(u));
		for (const k of keys) { const v = text(loc, k); if (v) return v; }
		return pretty(id);
	};
	/** Sprite names for a technology, the nation's own picture first. */
	R.iconNames = (id, tag) => (tag ? ['GFX_' + tag + '_' + id + '_medium'] : []).concat('GFX_' + id + '_medium');
	R.iconOf = function (id, tag) {
		const names = R.iconNames(id, tag);
		return (FB.gfx && FB.gfx.find && FB.gfx.find(names)) || names[names.length - 1];
	};

	/** Where every technology of a folder goes: {nodes: [{id, x, y}], width, height} in pixels. */
	R.layout = function (folderId) {
		const here = new Map();
		R.techs.forEach((t) => { const f = t.folders.find((x) => x.name === folderId); if (f) here.set(t.id, f); });
		const boxes = R.grids[folderId] || {};
		const boxOf = new Map();
		const claim = (rootId) => {
			const todo = [rootId];
			while (todo.length) {
				const id = todo.shift();
				if (boxOf.has(id) || !here.has(id) || (id !== rootId && boxes[id])) continue;
				boxOf.set(id, rootId);
				todo.push(...R.tech(id).leads);
			}
		};
		Object.keys(boxes).forEach(claim);
		const nodes = [];
		boxOf.forEach((rootId, id) => {
			const b = boxes[rootId], p = here.get(id);
			nodes.push({ id, x: b.x + (b.left ? p.y : p.x) * b.w, y: b.y + (b.left ? p.x : p.y) * b.h });
		});
		// technologies without a box in the screen file go underneath, the years from left to right
		const rest = [...here.keys()].filter((id) => !boxOf.has(id));
		if (rest.length) {
			const base = nodes.length ? Math.max(...nodes.map((n) => n.y)) + SLOT * 2 : 0;
			const left = nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0;
			const minX = Math.min(...rest.map((id) => here.get(id).x)), minY = Math.min(...rest.map((id) => here.get(id).y));
			rest.forEach((id) => { const p = here.get(id); nodes.push({ id, x: left + (p.y - minY) * SLOT, y: base + (p.x - minX) * SLOT }); });
		}
		if (!nodes.length) return { nodes, width: 0, height: 0 };
		const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y));
		nodes.forEach((n) => { n.x -= x0; n.y -= y0; });
		return { nodes, width: Math.max(...nodes.map((n) => n.x)), height: Math.max(...nodes.map((n) => n.y)) };
	};

	const DIRS = [['common/technologies', /\.txt$/i], ['common/technology_tags', /\.txt$/i], ['common/intelligence_agency_upgrades', /\.txt$/i], ['interface', /techtree.*\.gui$/i]];
	R.DIRS = DIRS;
	const LOC_RE = /^(research|operatives|modifiers|unit|tank|.*equip|.*tech|.*modules)[a-z0-9_]*l_english\.ya?ml$/i;
	const sig = () => (FB.server && FB.server.active ? 'g' : '') + '|' + (FB.ws.active ? FB.ws.name + (FB.ws.path || '') : '');
	let gameCache = null, pending = null;
	/** Reads the game (through the helper) and the open mod. Resolves when done; calls share one run. */
	R.load = function (force) {
		if (pending) return pending;
		if (R.ready && !force && R.sig === sig()) return Promise.resolve();
		if (force === 'game') gameCache = null;
		R.loading = true;
		pending = (async () => {
			let game = {}, gameLoc = {};
			try {
				if (!gameCache && FB.server && FB.server.active && FB.server.info && FB.server.info.game) {
					await FB.server.post('open', { path: FB.server.info.game });
					const dir = FB.server.dir(FB.server.info.game, 'game');
					const open = async (path) => { let d = dir; for (const p of path.split('/')) d = await d.getDirectoryHandle(p); return d; };
					for (const [path, re] of DIRS) {
						const list = [];
						try { await FB.fsutil.walk(await open(path), path + '/', list, 0, (n) => re.test(n)); } catch (e) { continue; }
						for (const f of list) game[f.path] = await FB.fsutil.readText(f.handle);
					}
					const lf = [];
					try { await FB.fsutil.walk(await open('localisation/english'), '', lf, 0, (n) => LOC_RE.test(n)); } catch (e) { /* no loc */ }
					for (const f of lf) FB.importer.parseLoc(await FB.fsutil.readText(f.handle), gameLoc);
					gameCache = { game, loc: gameLoc };
				}
			} catch (e) { /* game not available: mod only */ }
			if (gameCache) { game = gameCache.game; gameLoc = gameCache.loc; }
			R.build(game, gameLoc, FB.ws.active ? FB.ws.researchFiles || {} : {}, FB.ws.active ? FB.ws.loc : {}, FB.ws.active ? FB.ws.replacePaths : null);
			R.sig = sig(); R.loading = false; pending = null;
			const n = R.branches.reduce((a, b) => a + b.upgrades.length, 0);
			R.status = `${R.techs.size} technologies · ${n} agency upgrades`;
		})();
		return pending;
	};

	/* ---------- drawing ---------- */
	const picture = (icon, cls, fallback) => {
		const box = h('span', { class: cls }, FB.icon(fallback, 18));
		if (icon && FB.gfx) box.appendChild(FB.gfx.picture(icon, 'res-img'));
		return box;
	};
	R.pic = (icon) => picture(icon, 'res-pic', 'flask');
	R.upgradePic = (icon) => picture(icon, 'agc-pic', 'eye');

	/** One research folder as a tree. opts: { tag, order: Map(techId -> n), onClick(techId) }. */
	R.treeView = function (folderId, opts) {
		opts = opts || {};
		const lay = R.layout(folderId);
		if (!lay.nodes.length) return h('div', { class: 'tp-empty' }, 'No technologies in this folder.');
		// the nodes are as wide as the closest two neighbours on one row allow
		let gap = 150;
		const rows = new Map();
		lay.nodes.forEach((n) => { if (!rows.has(n.y)) rows.set(n.y, []); rows.get(n.y).push(n.x); });
		rows.forEach((xs) => { xs.sort((a, b) => a - b); for (let i = 1; i < xs.length; i++) if (xs[i] > xs[i - 1]) gap = Math.min(gap, xs[i] - xs[i - 1]); });
		const W = Math.max(66, Math.min(124, gap - 12)), H = 58, scale = gap < 78 ? 78 / gap : 1;
		const at = new Map(lay.nodes.map((n) => [n.id, { x: Math.round(n.x * scale) + 8, y: n.y + 8 }]));
		const width = Math.round(lay.width * scale) + W + 16, height = lay.height + H + 16;
		let lines = '';
		at.forEach((a, id) => R.tech(id).leads.forEach((to) => {
			const b = at.get(to);
			if (!b) return;
			const x1 = a.x + W / 2, y1 = a.y + H / 2, x2 = b.x + W / 2, y2 = b.y + H / 2;
			const mid = Math.abs(x2 - x1) >= Math.abs(y2 - y1) ? `L${(x1 + x2) / 2} ${y1} L${(x1 + x2) / 2} ${y2}` : `L${x1} ${(y1 + y2) / 2} L${x2} ${(y1 + y2) / 2}`;
			lines += `<path d="M${x1} ${y1} ${mid} L${x2} ${y2}"/>`;
		}));
		const canvas = h('div', { class: 'res-canvas', style: { width: width + 'px', height: height + 'px' } });
		canvas.appendChild(h('div', { class: 'res-lines', html: `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${lines}</svg>` }));
		at.forEach((p, id) => {
			const t = R.tech(id), name = R.techName(id, opts.tag), n = opts.order && opts.order.get(id);
			canvas.appendChild(h('button', { class: 'res-node' + (n ? ' on' : ''), style: { left: p.x + 'px', top: p.y + 'px', width: W + 'px', height: H + 'px' }, title: name + (t.year ? ' (' + t.year + ')' : '') + (t.src === 'mod' ? ' · your mod' : '') + '\n' + id, onclick: () => opts.onClick && opts.onClick(id) },
				R.pic(R.iconOf(id, opts.tag)), h('span', { class: 'res-name' }, name), t.year ? h('small', {}, t.year) : null, n ? h('span', { class: 'gd-num res-ord' }, n) : null));
		});
		return h('div', { class: 'res-wrap' }, canvas);
	};

	/** The agency screen: one column per branch. opts: { count(upgradeId) -> levels picked, onClick(upgrade) }. */
	R.agencyView = function (opts) {
		opts = opts || {};
		return h('div', { class: 'agc-board' }, R.branches.map((b) => h('div', { class: 'agc-branch' }, h('div', { class: 'agc-head' }, b.name), b.upgrades.map((u) => {
			const n = opts.count ? opts.count(u.id) : 0, max = Math.max(1, u.levels.length);
			const tip = u.name + (u.src === 'mod' ? ' (your mod)' : '') + u.levels.map((l, i) => (l.length ? '\n' + (max > 1 ? 'Level ' + (i + 1) + ': ' : '') + l.join(', ') : '')).join('');
			return h('button', { class: 'agc-up' + (n ? ' on' : ''), title: tip, disabled: n >= max, onclick: () => opts.onClick && opts.onClick(u) },
				R.upgradePic(u.icon), h('span', { class: 'agc-name' }, u.name), h('span', { class: 'agc-lv' }, Array.from({ length: max }, (x, i) => h('i', { class: i < n ? 'on' : '' }))));
		}))));
	};
})(window.FB = window.FB || {});
