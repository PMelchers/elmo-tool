/* Focus Builder - MIOs tab: every Military Industrial Organization of the base game and the open mod, grouped by
 * nation (an organization is for the nations in its `allowed` block; without one it is generic), drawn like the
 * game's own organization screen. From here you open a mod's organization in the editor, copy a base-game one into
 * your mod to change it, or add it to a guide. */
(function (FB) {
	'use strict';
	const h = FB.h;
	const ORG_DIR = 'common/military_industrial_organization/organizations/';
	const M = FB.mios = { list: [], ready: false, loading: false, status: '', sig: '', gameTexts: {} };
	const UI = { cur: '', q: '', sel: '' };
	let root, body;

	const pretty = (k) => { const s = String(k).replace(/^[A-Z][A-Z0-9]{2}_/, '').replace(/_organi[sz]ation$/, '').replace(/^generic_mio_(initial_)?trait_/, '').replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
	const natName = (tag) => (FB.gd && FB.gd.label('tag', tag)) || tag;
	const isBlock = (e) => e && Array.isArray(e.v);
	const sval = (e) => (e && typeof e.v === 'string' ? e.v : '');
	const bare = (e) => (isBlock(e) ? e.v.filter((x) => x.v === undefined).map((x) => x.k) : []);
	const find = (en, k) => en.find((x) => x.k === k);
	const BONUS = ['equipment_bonus', 'production_bonus', 'organization_modifier'];

	/* ---------- reading ---------- */

	/** Localised text: resolves $other_key$ references like the game does. */
	function locText(loc, key, fallback) {
		let v = loc[key];
		if (v == null) return fallback;
		for (let i = 0; i < 4 && /\$[\w.]+\$/.test(v); i++) v = v.replace(/\$([\w.]+)\$/g, (m, k) => (loc[k] != null ? loc[k] : m));
		v = v.replace(/§./g, '').replace(/\$[\w.]+\$/g, '').trim();
		return v || fallback;
	}

	/** "+5% soft attack" style text for a trait's bonuses. */
	M.bonusText = function (t) {
		const out = [];
		BONUS.forEach((k) => ((t.bonuses || {})[k] || []).forEach((r) => {
			const n = Number(r.v), pct = Math.abs(n) < 5;
			out.push((n > 0 ? '+' : '') + (pct ? Math.round(n * 1000) / 10 + '%' : n) + ' ' + String(r.k).replace(/^military_industrial_organization_/, '').replace(/_/g, ' '));
		}));
		return out.join(', ');
	};

	/** One trait block (trait, add_trait, override_trait or initial_trait) as plain data. Only fields written in it are set. */
	function traitOf(e, num, loc, initialToken) {
		const en = e.v, t = { kind: e.k };
		t.token = sval(find(en, 'token')) || initialToken || '';
		const nm = sval(find(en, 'name'));
		if (nm || e.k !== 'override_trait') t.name = locText(loc, nm || t.token, pretty(nm || t.token));
		if (find(en, 'icon')) t.icon = sval(find(en, 'icon'));
		if (find(en, 'special_trait_background')) t.special = sval(find(en, 'special_trait_background')) === 'yes';
		const pos = find(en, 'position');
		if (isBlock(pos)) t.pos = { x: num(sval(find(pos.v, 'x'))) || 0, y: num(sval(find(pos.v, 'y'))) || 0 };
		if (find(en, 'relative_position_id')) t.rel = sval(find(en, 'relative_position_id'));
		const groups = [];
		let hasParents = false;
		en.forEach((x) => {
			if (x.k === 'all_parents' || x.k === 'parent') { hasParents = true; bare(x).forEach((p) => groups.push([p])); }
			else if (x.k === 'any_parent') { hasParents = true; const g = bare(x); if (g.length) groups.push(g); }
		});
		if (hasParents) t.parents = groups;
		if (find(en, 'mutually_exclusive')) t.excl = bare(find(en, 'mutually_exclusive'));
		BONUS.forEach((k) => {
			const b = find(en, k);
			if (!isBlock(b)) return;
			t.bonuses = t.bonuses || {};
			t.bonuses[k] = b.v.filter((x) => typeof x.v === 'string' && num(x.v) != null).map((x) => ({ k: x.k, v: num(x.v) }));
		});
		if (find(en, 'limit_to_equipment_type')) t.limit = bare(find(en, 'limit_to_equipment_type')).join(' ');
		return t;
	}

	/** Organizations in one file. src: 'game' | 'mod'. */
	M.parseFile = function (text, path, src, loc) {
		loc = loc || {};
		return FB.importer.parseMioFile(text, path).map((t) => {
			const vars = t.vars || {};
			const num = (v) => { if (typeof v === 'string' && v[0] === '@' && vars[v.slice(1)] != null) v = vars[v.slice(1)]; const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n; };
			const en = t.entries;
			let initN = 0;
			const traits = [], overrides = [], removes = [], headers = [];
			en.forEach((e) => {
				if (!isBlock(e)) return;
				if (e.k === 'trait' || e.k === 'add_trait') traits.push(traitOf(e, num, loc));
				else if (e.k === 'initial_trait') traits.push(Object.assign(traitOf(e, num, loc, `${t.id}_initial_${++initN}`), { initial: true }));
				else if (e.k === 'override_trait') overrides.push(traitOf(e, num, loc));
				else if (e.k === 'remove_trait') removes.push(...bare(e));
				else if (e.k === 'tree_header_text') { const k = sval(find(e.v, 'text')); headers.push({ text: locText(loc, k, pretty(k)), x: num(sval(find(e.v, 'x'))) || 0 }); }
			});
			const al = find(en, 'allowed');
			const archetype = isBlock(al) && al.v.some((x) => x.k === 'always' && x.v === 'no');
			return {
				key: src + ':' + path + '#' + t.index, treeKey: path + '#' + t.index, id: t.id, src, file: path, index: t.index,
				tags: t.tags || [], archetype, name: locText(loc, sval(find(en, 'name')) || t.id, pretty(t.id)),
				include: sval(find(en, 'include')), icon: sval(find(en, 'icon')), equipment: bare(find(en, 'equipment_type')),
				traits, overrides, removes, headers
			};
		});
	};

	/**
	 * Builds the list from file texts. game/mod: {path: text}. A mod file with the same path as a game file replaces
	 * it (that is how HOI4 loads mods), and a mod organization with the same id hides the game one.
	 */
	M.build = function (game, gameLoc, mod, modLoc, replaced) {
		game = FB.withoutReplaced(game || {}, replaced);
		const loc = Object.assign({}, gameLoc || {}, modLoc || {});
		const list = [];
		Object.keys(mod || {}).sort().forEach((p) => list.push(...M.parseFile(mod[p], p, 'mod', loc)));
		const modIds = new Set(list.map((o) => o.id));
		Object.keys(game || {}).sort().forEach((p) => { if (!(mod && p in mod)) M.parseFile(game[p], p, 'game', loc).forEach((o) => { if (!modIds.has(o.id)) list.push(o); }); });
		list.sort((a, b) => (a.tags[0] || '~~~').localeCompare(b.tags[0] || '~~~') || a.name.localeCompare(b.name));
		M.list = list;
		M.gameTexts = Object.assign({}, game || {});
		M.ready = true;
		resolved.clear();
		return list;
	};

	M.byId = (id) => M.list.find((o) => o.id === id) || null;
	/** Organizations a nation can get: its own ones first, then the generic ones (templates marked always = no are left out). */
	M.forNation = (tag) => { tag = String(tag || '').toUpperCase(); return M.list.filter((o) => o.tags.includes(tag)).concat(M.list.filter((o) => !o.tags.length && !o.archetype)); };

	/** Unresolved traits after include / remove_trait / override_trait / add_trait, like the game builds them. */
	function rawTraits(org, seen) {
		if (!org || seen.has(org.id)) return [];
		seen.add(org.id);
		const inc = org.include ? M.byId(org.include) : null;
		let list = rawTraits(inc, seen).map((t) => Object.assign({}, t, { from: t.from || inc.id }));
		if (org.removes.length) list = list.filter((t) => !org.removes.includes(t.token));
		org.overrides.forEach((o) => { const i = list.findIndex((t) => t.token === o.token); if (i >= 0) { const c = Object.assign({}, o); delete c.kind; list[i] = Object.assign({}, list[i], c); } });
		org.traits.forEach((t) => { const i = list.findIndex((x) => x.token === t.token); const c = Object.assign({}, t); if (i >= 0) list[i] = c; else list.push(c); });
		return list;
	}
	const resolved = new Map();
	/** Every trait of an organization with its place on the grid (relative positions resolved). */
	M.traitsOf = function (org) {
		if (!org) return [];
		if (resolved.has(org.key)) return resolved.get(org.key);
		const raw = rawTraits(org, new Set());
		const by = new Map(raw.map((t) => [t.token, t]));
		const abs = new Map();
		const place = (t, seen) => {
			if (abs.has(t.token)) return abs.get(t.token);
			const p = t.pos || { x: 0, y: 0 };
			let v = { x: p.x, y: p.y };
			const r = t.rel && by.get(t.rel);
			if (r && !seen.has(t.token)) { seen.add(t.token); const b = place(r, seen); v = { x: b.x + p.x, y: b.y + p.y }; }
			abs.set(t.token, v);
			return v;
		};
		const out = raw.map((t) => Object.assign({ name: pretty(t.token), icon: '', parents: [], excl: [], bonuses: {}, limit: '', special: false }, t,
			t.initial ? { x: 0, y: 0 } : place(t, new Set())));
		resolved.set(org.key, out);
		return out;
	};
	/** Column headers (from the organization or the template it includes). */
	M.headersOf = (org, seen) => { seen = seen || new Set(); if (!org || seen.has(org.id)) return []; seen.add(org.id); return org.headers.length ? org.headers : M.headersOf(org.include ? M.byId(org.include) : null, seen); };
	M.iconOf = (org, seen) => { seen = seen || new Set(); if (!org || seen.has(org.id)) return ''; seen.add(org.id); return org.icon || M.iconOf(org.include ? M.byId(org.include) : null, seen); };

	/** The company logo (sprite), with a factory icon until the picture is known. */
	M.logo = function (icon, size) {
		const box = h('span', { class: 'mio-logo', style: { width: size + 'px', height: size + 'px' } }, FB.icon('factory', Math.round(size * 0.55)));
		if (icon && FB.gfx) box.appendChild(FB.gfx.picture(icon, 'mio-logo-img'));
		return box;
	};

	const LOC_RE = /(mio|industrial|organi[sz]ation)[a-z_]*l_english\.ya?ml$|^ideas[a-z_]*l_english\.ya?ml$/i;
	const sig = () => (FB.server && FB.server.active ? 'g' : '') + '|' + (FB.ws.active ? FB.ws.name + '|' + Object.entries(FB.ws.files).filter(([p]) => p.startsWith(ORG_DIR)).map(([p, f]) => p + ':' + f.text.length).join(',') : '');
	/** Reads the base game (through the helper; kept until force === 'game') and the open mod. */
	let gameCache = null;
	M.load = async function (force) {
		if (M.loading || (M.ready && !force && M.sig === sig())) return;
		M.loading = true;
		if (force === 'game') gameCache = null;
		const game = gameCache ? gameCache.game : {}, gameLoc = gameCache ? gameCache.loc : {};
		try {
			if (!gameCache && FB.server && FB.server.active && FB.server.info && FB.server.info.game) {
				M.status = 'Reading the base game’s organizations…'; redraw();
				await FB.server.post('open', { path: FB.server.info.game });
				const dir = FB.server.dir(FB.server.info.game, 'game');
				const files = [];
				try { let d = dir; for (const p of ORG_DIR.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p); await FB.fsutil.walk(d, ORG_DIR, files, 0, (n) => /\.txt$/i.test(n)); } catch (e) { /* no folder */ }
				for (const f of files) game[f.path] = await FB.fsutil.readText(f.handle);
				const lf = [];
				try { let d = dir; for (const p of ['localisation', 'english']) d = await d.getDirectoryHandle(p); await FB.fsutil.walk(d, '', lf, 0, (n) => LOC_RE.test(n)); } catch (e) { /* no loc */ }
				for (const f of lf.slice(0, 80)) FB.importer.parseLoc(await FB.fsutil.readText(f.handle), gameLoc);
				gameCache = { game, loc: gameLoc };
				M.gameLoc = gameLoc;   // game names for traits of copied organizations
			}
		} catch (e) { /* game not available: mod only */ }
		const mod = {};
		if (FB.ws.active) Object.entries(FB.ws.files).forEach(([p, f]) => { if (p.startsWith(ORG_DIR)) mod[p] = f.text; });
		M.build(game, gameLoc, mod, FB.ws.active ? FB.ws.loc : {}, FB.ws.active ? FB.ws.replacePaths : null);
		M.sig = sig(); M.loading = false;
		const nGame = M.list.filter((o) => o.src === 'game').length, nMod = M.list.length - nGame;
		M.status = `${M.list.length} organizations · ${nMod} from your mod · ${nGame} from the base game` + (FB.server && FB.server.active ? '' : ' (start Elmo tool with the helper to see the base game too)');
		FB.emit('mios');
		redraw();
	};

	/** Copies a base-game organization's file into the mod (same path, so it replaces the game file) to edit it. */
	M.copyToMod = async function (org) {
		const ws = FB.ws;
		if (!ws.active || org.src !== 'game' || M.gameTexts[org.file] == null) return null;
		const text = M.gameTexts[org.file];
		const others = M.parseFile(text, org.file, 'game', {}).length - 1;
		if (FB.dev && !confirm(`Copy ${org.file.replace(ORG_DIR, '')} into ${ws.name}?\n\nThe mod's copy replaces the game's file, so ${others ? 'its ' + others + ' other organization' + (others === 1 ? '' : 's') + ' come along unchanged and ' : ''}your edits to ${org.name} apply in game.`)) return null;
		await FB.fsutil.writeText(ws.dir, org.file, text);
		ws.files[org.file] = { handle: null, text };
		FB.importer.parseMioFile(text, org.file).forEach((t) => { t.key = org.file + '#' + t.index; if (!ws.treeOf(t.key)) ws.trees.push(t); });
		FB.emit('ws');
		await M.load(true);
		return org.file + '#' + org.index;
	};

	/* ---------- the organization screen, drawn like the game's ---------- */

	const CW = 84, CH = 84, R = 27, HEAD = 34;
	/**
	 * The trait tree of an organization. opts: { traits (else the organization's own), order: Map(token -> number),
	 * selected: token, onClick(trait), onMove(trait, x, y) (makes your own traits draggable on the grid) }.
	 * Circles with the trait icons on the game's grid, the parent lines between them, the column headers on top.
	 */
	M.treeView = function (org, opts) {
		opts = opts || {};
		const traits = (opts.traits || M.traitsOf(org)).filter((t) => !t.initial);
		const wrap = h('div', { class: 'mio-tree' });
		if (!traits.length) { wrap.appendChild(h('div', { class: 'tp-empty' }, 'No traits in this organization.')); return wrap; }
		const minX = Math.min(...traits.map((t) => t.x)), minY = Math.min(...traits.map((t) => t.y));
		const maxX = Math.max(...traits.map((t) => t.x)) + (opts.onMove ? 1 : 0), maxY = Math.max(...traits.map((t) => t.y)) + (opts.onMove ? 1 : 0);
		const W = (maxX - minX + 1) * CW, H = (maxY - minY + 1) * CH + HEAD;
		const cx = (t) => (t.x - minX) * CW + CW / 2, cy = (t) => (t.y - minY) * CH + CH / 2 + HEAD;
		const by = new Map(traits.map((t) => [t.token, t]));
		const NS = 'http://www.w3.org/2000/svg';
		const svg = document.createElementNS(NS, 'svg');
		svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('class', 'mio-lines');
		const line = (d, cls) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); svg.appendChild(p); };
		traits.forEach((t) => t.parents.forEach((g) => g.forEach((pt) => {
			const p = by.get(pt);
			if (!p) return;
			const x1 = cx(p), y1 = cy(p) + R, x2 = cx(t), y2 = cy(t) - R, my = y1 + Math.max(8, (y2 - y1) / 2);
			line(y2 > y1 ? `M${x1},${y1} V${my} H${x2} V${y2}` : `M${x1},${cy(p)} H${x2}`, 'mio-ln' + (g.length > 1 ? ' any' : '') + (opts.order && opts.order.has(pt) && opts.order.has(t.token) ? ' on' : ''));
		})));
		const seenEx = new Set();
		traits.forEach((t) => t.excl.forEach((o) => {
			const p = by.get(o), k = [t.token, o].sort().join('|');
			if (!p || seenEx.has(k)) return;
			seenEx.add(k);
			line(`M${cx(t)},${cy(t)} L${cx(p)},${cy(p)}`, 'mio-ln ex');
		}));
		const area = h('div', { class: 'mio-area' + (opts.onMove ? ' editing' : ''), style: { width: W + 'px', height: H + 'px', '--cw': CW + 'px', '--ch': CH + 'px', '--head': HEAD + 'px' } }, svg);
		const head = h('div', { class: 'mio-headbar', style: { width: W + 'px' } });
		M.headersOf(org).forEach((hd) => head.appendChild(h('span', { style: { left: ((hd.x - minX) * CW + CW / 2) + 'px' } }, hd.text)));
		area.appendChild(head);
		traits.forEach((t) => {
			const n = opts.order ? opts.order.get(t.token) : null;
			const b = h('button', { class: 'mio-node' + (t.special ? ' special' : '') + (n ? ' taken' : '') + (t.inherited ? ' inherited' : '') + (opts.selected === t.token ? ' sel' : ''), style: { left: (cx(t) - R) + 'px', top: (cy(t) - R) + 'px' },
				title: t.name + (M.bonusText(t) ? '\n' + M.bonusText(t) : '') + (t.parents.length ? '\nNeeds: ' + t.parents.map((g) => g.map((x) => (by.get(x) || {}).name || x).join(' or ')).join(' and ') : '') + (t.excl.length ? '\nNot together with: ' + t.excl.map((x) => (by.get(x) || {}).name || x).join(', ') : '') + (t.inherited ? '\nFrom the template ' + (t.from || '') + ': not part of this file' : '') },
			t.icon && FB.gfx ? FB.gfx.picture(t.icon, 'mio-node-img') : h('span', { class: 'mio-node-txt' }, t.name.slice(0, 2)),
			n ? h('span', { class: 'mio-badge' }, n) : null);
			if (opts.onMove && t.own) {
				// drag a trait to another cell; a short press is a click
				b.addEventListener('pointerdown', (e) => {
					if (e.button !== 0) return;
					const sx = e.clientX, sy = e.clientY, l0 = parseFloat(b.style.left), t0 = parseFloat(b.style.top);
					let moved = false;
					e.preventDefault();
					const mv = (ev) => { const dx = ev.clientX - sx, dy = ev.clientY - sy; if (!moved && Math.hypot(dx, dy) < 5) return; moved = true; b.classList.add('drag'); b.style.left = (l0 + dx) + 'px'; b.style.top = (t0 + dy) + 'px'; };
					const up = (ev) => {
						window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
						if (ev.type === 'pointercancel') { b.style.left = l0 + 'px'; b.style.top = t0 + 'px'; b.classList.remove('drag'); return; }
						if (!moved) { if (opts.onClick) opts.onClick(t); return; }
						const nx = Math.round((parseFloat(b.style.left) + R - CW / 2) / CW) + minX, ny = Math.max(0, Math.round((parseFloat(b.style.top) + R - CH / 2 - HEAD) / CH) + minY);
						if (nx === t.x && ny === t.y) { b.style.left = l0 + 'px'; b.style.top = t0 + 'px'; b.classList.remove('drag'); return; }
						opts.onMove(t, nx, ny);
					};
					window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
				});
			} else b.addEventListener('click', () => { if (opts.onClick) opts.onClick(t); });
			area.appendChild(b);
		});
		wrap.appendChild(area);
		return wrap;
	};

	const srcBadge = (o) => h('span', { class: 'mio-src ' + o.src, title: o.src === 'mod' ? 'In your mod: ' + o.file : 'Base game: ' + o.file }, o.src === 'mod' ? 'mod' : 'game');
	/** Bonus lines like the game's "Trait bonuses" list. */
	const bonusList = (t) => h('ul', { class: 'mio-bonus' }, M.bonusText(t).split(', ').filter(Boolean).map((b) => h('li', { class: /^-/.test(b) === /cost|time|consumption|weight|requirement|visibility/.test(b) ? 'good' : 'bad' }, b)));   // less cost is good, less attack is bad

	/* ---------- editing a mod's organization right in this screen ---------- */

	const SPECIAL_RE = /(^|\n)\s*special_trait_background\s*=\s*yes\s*(?=\n|$)/;
	/** Is this organization editable here (your mod, Development mode, mod open)? Makes it the open project. */
	function editProject(o) {
		const ws = FB.ws;
		if (!(FB.dev && FB.dev.on) || o.src !== 'mod' || !ws.active || !ws.treeOf(o.treeKey)) return null;
		if (ws.current !== o.treeKey) ws.switchTo(o.treeKey);
		return FB.state.project && FB.state.project.kind === 'mio' ? FB.state.project : null;
	}
	/** The traits to draw while editing: the project's own (editable) plus the template's (shown, not editable). */
	function editTraits(o, P) {
		const byUid = new Map(P.focuses.map((f) => [f.uid, f]));
		const own = P.focuses.map((f) => ({ own: true, uid: f.uid, token: f.id, name: f.name || f.id, icon: f.icon || '', initial: !!f.initial, x: f.x, y: f.y, relExt: f.relExt || '',
			parents: f.prereqs.map((g) => g.map((u) => (byUid.get(u) || {}).id).filter(Boolean)).concat(f.extParents || []),
			excl: f.excl.map((u) => (byUid.get(u) || {}).id).filter(Boolean).concat(f.exclExt || []),
			bonuses: f.bonuses || {}, special: SPECIAL_RE.test(f.extra || ''), limit: f.limit || '' }));
		const ownTok = new Set(own.map((t) => t.token));
		const full = M.traitsOf(o);
		const pos = new Map(full.map((t) => [t.token, t]));
		own.forEach((t) => { if (t.relExt && pos.has(t.relExt)) { const b = pos.get(t.relExt); t.base = { x: b.x, y: b.y }; t.x += b.x; t.y += b.y; } });
		return own.concat(full.filter((t) => t.from && !ownTok.has(t.token)).map((t) => Object.assign({}, t, { inherited: true })));
	}
	const commit = (k, full) => FB.commit('mio-screen-' + k, full ? { full: true } : {});

	function editPanel(o, P, all, t) {
		const f = P.focuses.find((x) => x.uid === t.uid);
		if (!f) return null;
		const fld = (label, ctl, hint) => h('label', { class: 'mio-fld' }, h('span', {}, label), ctl, hint ? h('small', {}, hint) : null);
		const nameOf = (tok) => (all.find((x) => x.token === tok) || {}).name || tok;
		const pic = h('span', { class: 'mio-node small' + (t.special ? ' special' : '') }, f.icon && FB.gfx ? FB.gfx.picture(f.icon, 'mio-node-img') : null);
		const iconIn = h('input', { type: 'text', class: 'mono', value: f.icon || '', placeholder: 'GFX_generic_mio_trait_icon_…', spellcheck: 'false', onchange: (e) => { f.icon = e.target.value.trim(); commit('icon', true); } });
		if (FB.attachCombo) FB.attachCombo(iconIn, { items: () => (FB.gfx && FB.gfx.sprites ? [...FB.gfx.sprites.values()].map((s) => s.name).filter((n) => /mio_(trait|department)_icon|mio_policy/i.test(n)).sort().map((n) => ({ label: n.replace(/^GFX_/, ''), key: n, value: n, pic: n })) : []),
			clear: false, limit: 150, group: 'field:mio-icon', onPick: (it) => { f.icon = it.value; commit('icon', true); } });
		const box = h('div', { class: 'mio-edit' },
			h('div', { class: 'mio-selh' }, pic, h('input', { type: 'text', class: 'mio-name', value: f.name, placeholder: 'Trait name', oninput: (e) => { f.name = e.target.value; commit('name'); } })),
			fld('Icon', iconIn),
			h('label', { class: 'mio-check' }, h('input', { type: 'checkbox', checked: SPECIAL_RE.test(f.extra || ''), onchange: (e) => {
				const ex = (f.extra || '').replace(SPECIAL_RE, '$1').replace(/^\n+/, '');
				f.extra = e.target.checked ? ('special_trait_background = yes\n' + ex).trim() : ex.trim(); commit('special', true);
			} }), 'Special (gold) background'));
		if (!f.initial) box.appendChild(h('div', { class: 'mio-row2' },
			fld('Column', h('input', { type: 'number', step: 1, value: t.x, onchange: (e) => { f.x = Math.round(Number(e.target.value) || 0) - (t.base ? t.base.x : 0); commit('x', true); } })),
			fld('Row', h('input', { type: 'number', step: 1, min: 0, value: t.y, onchange: (e) => { f.y = Math.round(Number(e.target.value) || 0) - (t.base ? t.base.y : 0); commit('y', true); } }))));
		/* bonuses */
		f.bonuses = f.bonuses || {};
		BONUS.forEach((k) => {
			f.bonuses[k] = f.bonuses[k] || [];
			const rows = f.bonuses[k];
			const sec = h('div', { class: 'mio-bgroup' }, h('div', { class: 'mio-blabel' }, { equipment_bonus: 'Equipment', production_bonus: 'Production', organization_modifier: 'Organization' }[k]));
			rows.forEach((r, i) => sec.appendChild(h('div', { class: 'mio-brow' },
				h('input', { type: 'text', class: 'mono', value: r.k, spellcheck: 'false', onchange: (e) => { r.k = e.target.value.trim(); commit('bonus', true); } }),
				h('input', { type: 'number', step: 'any', value: r.v, onchange: (e) => { r.v = e.target.value === '' ? 0 : Number(e.target.value); commit('bonus', true); } }),
				h('button', { class: 'ibtn danger', title: 'Remove', onclick: () => { rows.splice(i, 1); commit('bonus', true); } }, '✕'))));
			const add = h('input', { type: 'text', class: 'mono mio-badd', placeholder: '+ add a stat…', spellcheck: 'false' });
			const sug = new Set((FB.mio && FB.mio.SUGGEST && FB.mio.SUGGEST[k]) || []);
			M.list.forEach((x) => x.traits.forEach((tr) => ((tr.bonuses || {})[k] || []).forEach((b) => sug.add(b.k))));
			if (FB.attachCombo) FB.attachCombo(add, { items: () => [...sug].sort().map((s) => ({ label: s.replace(/_/g, ' '), key: s, value: s, sub: s })), clear: true, limit: 120, group: 'field:mio-' + k, onPick: (it) => { rows.push({ k: it.value, v: 0.05 }); commit('bonus', true); } });
			add.addEventListener('keydown', (e) => { if (e.key === 'Enter' && add.value.trim()) { rows.push({ k: add.value.trim(), v: 0.05 }); commit('bonus', true); } });
			sec.appendChild(add);
			box.appendChild(sec);
		});
		if (!f.initial) {
			/* needs / not together with: other traits of this file (by link) or of the template (by token) */
			const others = all.filter((x) => !x.initial && x.token !== t.token);
			const pick = (ph, onPick) => h('select', { class: 'mio-pick', onchange: (e) => { const x = others.find((y) => y.token === e.target.value); if (x) onPick(x); } },
				h('option', { value: '' }, ph), others.map((x) => h('option', { value: x.token }, x.name + (x.inherited ? ' (template)' : ''))));
			const chips = h('div', { class: 'mio-chips' });
			f.prereqs.forEach((g, gi) => chips.appendChild(h('span', { class: 'chip' }, g.map((u) => nameOf((P.focuses.find((y) => y.uid === u) || {}).id)).join(' or '), h('button', { title: 'Remove', onclick: () => { f.prereqs.splice(gi, 1); commit('parents', true); } }, '×'))));
			(f.extParents || []).forEach((g, gi) => chips.appendChild(h('span', { class: 'chip' }, g.map(nameOf).join(' or '), h('button', { title: 'Remove', onclick: () => { f.extParents.splice(gi, 1); commit('parents', true); } }, '×'))));
			box.appendChild(fld('Needs', h('div', {}, chips, pick('+ needs another trait…', (x) => {
				if (x.own) { if (!FB.addPrereq(f.uid, x.uid)) return; } else { f.extParents = f.extParents || []; if (!f.extParents.some((g) => g.length === 1 && g[0] === x.token)) f.extParents.push([x.token]); }
				commit('parents', true);
			}))));
			const ex = h('div', { class: 'mio-chips' });
			f.excl.forEach((u) => ex.appendChild(h('span', { class: 'chip red' }, nameOf((P.focuses.find((y) => y.uid === u) || {}).id), h('button', { title: 'Remove', onclick: () => { FB.toggleExclusive(f.uid, u, false); commit('excl', true); } }, '×'))));
			(f.exclExt || []).forEach((tok, i) => ex.appendChild(h('span', { class: 'chip red' }, nameOf(tok), h('button', { title: 'Remove', onclick: () => { f.exclExt.splice(i, 1); commit('excl', true); } }, '×'))));
			box.appendChild(fld('Not together with', h('div', {}, ex, pick('+ choose a trait…', (x) => {
				if (x.own) FB.toggleExclusive(f.uid, x.uid, true); else { f.exclExt = f.exclExt || []; if (!f.exclExt.includes(x.token)) f.exclExt.push(x.token); }
				commit('excl', true);
			}))));
		}
		box.appendChild(h('code', { class: 'mio-tok' }, f.id + (f.relExt ? ' · placed relative to ' + f.relExt : '')));
		box.appendChild(h('button', { class: 'mio-btn danger', onclick: () => { if (!confirm(`Delete the trait "${f.name}"?`)) return; FB.deleteFocus(f.uid); UI.sel = ''; commit('del', true); } }, FB.icon('trash', 14), 'Delete this trait'));
		return box;
	}

	function orgScreen(o) {
		const dev = FB.dev && FB.dev.on, ws = FB.ws;
		const P = editProject(o);
		const all = P ? editTraits(o, P) : M.traitsOf(o), init = all.filter((t) => t.initial);
		const sel = all.find((t) => t.token === UI.sel && !t.initial) || all.find((t) => t.token === UI.sel && t.own) || null;
		const act = [];
		if (P) {
			act.push(h('button', { class: 'mio-btn', onclick: () => {
				const below = all.filter((t) => !t.initial);
				const y = below.length ? Math.max(...below.map((t) => t.y)) + 1 : 0;
				const f = FB.addFocus({ x: 0, y });
				UI.sel = f.id; commit('add', true);
			} }, FB.icon('plus', 14), 'Add a trait'));
			const n = ws.dirtyCount();
			act.push(h('button', { class: 'mio-btn gold', disabled: !n, title: 'Ctrl+S', onclick: () => FB.ui.openSaveVersion() }, FB.icon('download', 14), n ? 'Save to mod' : 'Saved'));
		} else if (o.src === 'mod') act.push(h('div', { class: 'mio-none' }, ws.active ? 'Switch to Development mode (top bar) to edit this organization here.' : 'Open your mod to edit it.'));
		if (o.src === 'game') act.push(h('button', { class: 'mio-btn gold', disabled: !dev || !ws.active, title: !ws.active ? 'Open your mod first (Trees tab)' : !dev ? 'Switch to Development mode to change the mod' : 'Copies the game file into your mod so you can change it',
			onclick: async () => { try { const k = await M.copyToMod(o); if (k) { FB.toast(`${o.name} is now in your mod: edit it here, then Save to mod.`, 'ok'); UI.cur = 'mod:' + k; UI.sel = ''; render(); } } catch (e) { FB.toast('Could not copy: ' + (e.message || e), 'warn'); } } },
		FB.icon('copy', 14), 'Copy into my mod to edit'));
		if (FB.guides && FB.guides.addMio) act.push(h('button', { class: 'mio-btn', onclick: () => chooseGuide(o) }, FB.icon('scroll', 14), 'Add to a guide…'));
		const selBox = !sel ? h('div', { class: 'mio-none' }, P ? 'Click a trait to edit it, drag it to move it.' : 'Click a trait to see what it gives.')
			: P && sel.own ? editPanel(o, P, all, sel)
				: h('div', { class: 'mio-init' }, h('div', { class: 'mio-selh' }, h('span', { class: 'mio-node small' + (sel.special ? ' special' : '') }, sel.icon && FB.gfx ? FB.gfx.picture(sel.icon, 'mio-node-img') : null), h('b', {}, sel.name)),
					bonusList(sel), sel.limit ? h('div', { class: 'mio-none' }, 'Only for ' + sel.limit.replace(/_/g, ' ')) : null,
					sel.parents.length ? h('div', { class: 'mio-none' }, 'Needs ' + sel.parents.map((g) => g.map((x) => (all.find((y) => y.token === x) || {}).name || x).join(' or ')).join(' and ')) : null,
					P && sel.inherited ? h('div', { class: 'mio-none' }, 'This trait comes from the template ' + sel.from + ', not from this file, so it is not edited here.') : null,
					h('code', { class: 'mio-tok' }, sel.token + (sel.from ? ' · from ' + sel.from : '')));
		const side = h('aside', { class: 'mio-side' },
			h('div', { class: 'mio-title' }, M.logo(M.iconOf(o), 72), h('div', {}, h('h3', {}, o.name), h('div', { class: 'mio-sub' }, o.tags.length ? o.tags.map((t) => natName(t)).join(', ') : o.archetype ? 'Template for other organizations' : 'Any nation'), srcBadge(o), P ? h('span', { class: 'mio-src editing' }, 'editing') : null)),
			o.equipment.length ? h('div', { class: 'mio-eq' }, FB.icon('shield', 13), o.equipment.map((e) => e.replace(/^mio_cat_eq_(all_)?/, '').replace(/_/g, ' ')).join(', ')) : null,
			h('div', { class: 'mio-sec' }, 'Initial traits'),
			init.length ? init.map((t) => h('div', { class: 'mio-init' + (P && t.own ? ' click' : ''), onclick: P && t.own ? () => { UI.sel = t.token; render(); } : null }, h('b', {}, t.name), bonusList(t))) : h('div', { class: 'mio-none' }, 'None'),
			h('div', { class: 'mio-sec' }, sel ? (P && sel.own ? 'Edit trait' : 'Selected trait') : 'Trait'),
			selBox,
			h('div', { class: 'mio-acts' }, act),
			h('div', { class: 'mio-file' }, o.file.replace(ORG_DIR, ''), o.include ? ' · includes ' + o.include + (M.byId(o.include) ? '' : ' (not found)') : ''));
		const tree = M.treeView(o, { traits: all, selected: UI.sel, onClick: (t) => { UI.sel = UI.sel === t.token ? '' : t.token; render(); },
			onMove: P ? (t, x, y) => { const f = P.focuses.find((q) => q.uid === t.uid); if (!f) return; f.x = x - (t.base ? t.base.x : 0); f.y = y - (t.base ? t.base.y : 0); UI.sel = t.token; commit('move', true); } : null });
		return h('div', { class: 'mio-screen' }, side,
			h('div', { class: 'mio-main' }, h('div', { class: 'mio-tabs' }, h('span', { class: 'on' }, 'Traits'), h('span', { class: 'mio-count' }, (P ? 'Drag traits to move them · Ctrl+Z undoes · ' : '') + all.filter((t) => !t.initial).length + ' traits')), tree));
	}

	/* ---------- list ---------- */

	function listCol() {
		const col = h('aside', { class: 'tp-list mio-list' });
		const lst = h('div');
		const draw = () => {
			lst.innerHTML = '';
			const q = UI.q;
			const hit = (o) => !q || (o.name + ' ' + o.id + ' ' + o.tags.join(' ') + ' ' + o.tags.map(natName).join(' ') + ' ' + o.equipment.join(' ')).toLowerCase().includes(q);
			const groups = new Map();
			M.list.filter(hit).forEach((o) => { const k = o.tags.length ? o.tags[0] : o.archetype ? '~arch' : ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); });
			const rank = (k) => (k === '~arch' ? 2 : k ? 0 : 1);
			const keys = [...groups.keys()].sort((a, b) => rank(a) - rank(b) || natName(a).localeCompare(natName(b)));
			keys.forEach((k) => {
				lst.appendChild(h('div', { class: 'mio-nat' }, k === '~arch' ? h('b', {}, 'Templates (not given to a nation)') : k ? h('b', {}, natName(k)) : h('b', {}, 'Generic (any nation)'), k && k !== '~arch' ? h('span', { class: 'gd-nattag' }, k) : null));
				groups.get(k).forEach((o) => lst.appendChild(h('button', { class: 'tp-item mio-item' + (o.key === UI.cur ? ' on' : ''), onclick: () => { UI.cur = o.key; UI.sel = ''; render(); } },
					M.logo(M.iconOf(o), 36),
					h('span', { class: 'mio-item-t' }, h('b', {}, o.name), h('small', {}, [M.traitsOf(o).filter((t) => !t.initial).length + ' traits', o.equipment[0] ? o.equipment[0].replace(/^mio_cat_eq_(all_)?/, '').replace(/_/g, ' ') : '', o.tags.length > 1 ? 'also ' + o.tags.slice(1).join(', ') : ''].filter(Boolean).join(' · '))),
					srcBadge(o))));
			});
			if (!M.list.length) lst.appendChild(h('div', { class: 'tp-empty' }, M.loading ? 'Reading organizations…' : 'No organizations yet. Open your mod in the Trees tab; with the helper running the base game’s organizations are shown too.'));
			else if (!keys.length) lst.appendChild(h('div', { class: 'tp-empty' }, 'Nothing matches.'));
		};
		col.append(h('input', { type: 'search', value: UI.q, placeholder: 'Search a nation, company or equipment…', oninput: (e) => { UI.q = e.target.value.toLowerCase().trim(); draw(); } }), lst);
		draw();
		return col;
	}

	function chooseGuide(o) {
		const list = FB.guides.list();
		const close = FB.ui.modal('Add ' + o.name + ' to a guide', h('div', { class: 'gd-natpick' },
			h('p', { class: 'muted' }, 'The guide gets a MIO section where you click the traits in the order to take them and write why.'),
			h('div', { class: 'gd-natlist' },
				list.map((g) => h('button', { class: 'gd-nat', onclick: () => { close(); FB.guides.addMio(g.id, o); } }, h('b', {}, g.title || '(untitled)'), g.tag ? h('span', { class: 'gd-nattag' }, g.tag) : null,
					g.tag && o.tags.length && !o.tags.includes(g.tag) ? h('small', {}, 'other nation') : null)),
				h('button', { class: 'gd-nat', onclick: () => { close(); FB.guides.addMio('', o); } }, h('b', {}, '+ New guide for ' + (o.tags[0] ? natName(o.tags[0]) : 'this company'))))));
	}

	function redraw() { if (body && FB.modes.current === 'mios') render(); }
	let rendering = false;
	function render() {
		if (!body || rendering) return;
		rendering = true;
		try { draw(); } finally { rendering = false; }
	}
	function draw() {
		const oldList = body.querySelector('.mio-list'), oldTree = body.querySelector('.mio-tree'), oldSide = body.querySelector('.mio-side');
		const st = oldList ? oldList.scrollTop : 0, tx = oldTree ? oldTree.scrollLeft : 0, ty = oldTree ? oldTree.scrollTop : 0, ss = oldSide ? oldSide.scrollTop : 0;
		body.innerHTML = '';
		const frame = h('div', { class: 'dzf-frame' });
		frame.appendChild(h('div', { class: 'dzf-title' },
			h('h2', {}, 'MIO Companies'),
			h('div', { class: 'dzf-status' }, h('span', {}, M.status), h('button', { class: 'dzf-btn', onclick: () => M.load('game') }, FB.icon('undo', 14), 'Reload'))));
		const o = M.list.find((x) => x.key === UI.cur) || null;
		const list = listCol();
		frame.appendChild(h('div', { class: 'tp-main mio-wrap' }, list,
			o ? orgScreen(o) : h('section', { class: 'tp-edit' }, h('div', { class: 'dz-empty' }, h('h3', {}, 'Military Industrial Organizations'), h('p', {}, 'Pick a company on the left to see its traits like in the game, change it, or add the order to click its traits to a guide.')))));
		body.appendChild(frame);
		list.scrollTop = st;
		const nt = body.querySelector('.mio-tree'), ns = body.querySelector('.mio-side');
		if (nt) { nt.scrollLeft = tx; nt.scrollTop = ty; }
		if (ns) ns.scrollTop = ss;
	}

	M.init = function () {
		root = h('section', { id: 'mios' }, h('div', { id: 'mio-body' }));
		body = root.firstChild;
		FB.modes.register('mios', 'MIOs', 'factory', root, { open() { render(); M.load(false); if (FB.gfx && !FB.gfx.ready && FB.server.active && FB.gfx.load) FB.gfx.load().then((ok) => { if (ok) redraw(); }); }, close() {} });
		FB.on('ws', () => { if (FB.modes.current === 'mios' || FB.modes.current === 'guides') M.load(false); });
		FB.on('devmode', redraw);
		FB.on('change', (o) => { if (o && o.full && FB.modes.current === 'mios') redraw(); });   // edits, undo / redo
	};
	M.render = redraw;
})(window.FB = window.FB || {});
