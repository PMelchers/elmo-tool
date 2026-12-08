/* Focus Builder - Doctrines tab: the grand doctrines and subdoctrines of the base game and the open mod
 * (common/doctrines: folders, grand_doctrines, tracks, subdoctrines), drawn like the game's doctrine screen:
 * a column per track with the chosen subdoctrine on top, its rewards down the mastery line and the grand doctrine's
 * milestone at the bottom. A choice of grand doctrine + subdoctrines can be put in a guide. */
(function (FB) {
	'use strict';
	const h = FB.h;
	const DIR = 'common/doctrines/';
	const D = FB.doctrines = { folders: [], grands: [], tracks: new Map(), subs: [], ready: false, loading: false, status: '', sig: '' };
	const UI = { folder: '', grand: '', picks: {}, sel: null };   // picks: grand id -> { track -> subdoctrine id }
	let root, body;

	const isBlock = (e) => e && Array.isArray(e.v);
	const sval = (e) => (e && typeof e.v === 'string' ? e.v : '');
	const bare = (e) => (isBlock(e) ? e.v.filter((x) => x.v === undefined).map((x) => x.k) : (e && typeof e.v === 'string' ? [e.v] : []));
	const find = (en, k) => en.find((x) => x.k === k);
	const pretty = (k) => { const s = String(k).replace(/^(GRAND_DOCTRINE_|SUBDOCTRINE_|DOCTRINE_TRACK_|new_)/i, '').replace(/^(category|tactic)_/, '').replace(/_/g, ' ').toLowerCase().trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
	const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
	const DEFAULT_MASTERY = 100;   // NDefines.NDoctrines.DEFAULT_REWARD_MASTERY
	const FOLDER_ORDER = ['land', 'naval', 'air', 'special_forces'];
	const LEDGER = { army: 'Army', navy: 'Navy', air: 'Air' };

	/** Localised text: resolves $other_key$, drops colour codes and [Scope.Function] bits. */
	function locText(loc, key, fallback) {
		let v = key ? loc[key] : null;
		if (v == null) return fallback;
		for (let i = 0; i < 4 && /\$[\w.]+\$/.test(v); i++) v = v.replace(/\$([\w.]+)\$/g, (m, k) => (loc[k] != null ? loc[k] : m));
		v = v.replace(/§./g, '').replace(/\$[\w.|]+\$/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\n/g, '\n').replace(/£\w+/g, '').trim();
		return v || fallback;
	}

	/* ---------- activation effects as readable lines ---------- */

	const SKIP = new Set(['folder', 'name', 'description', 'icon', 'available', 'visible', 'allowed', 'xp_cost', 'xp_type', 'ai_will_do', 'tracks', 'track',
		'max_track_rows', 'max_track_columns', 'milestones', 'rewards', 'allow_in_multiple_tracks', 'reward_gfx', 'xor', 'mastery']);
	const FLAT = /organi[sz]ation$|column_size|_width$|_level$|_slots?$|_count$|_days$/;
	function num(v, key) {
		const n = Number(v);
		if (!Number.isFinite(n)) return String(v);
		const flat = (Number.isInteger(n) && Math.abs(n) >= 1) || FLAT.test(key);
		return (n > 0 ? '+' : '') + (flat ? n : Math.round(n * 1000) / 10 + '%');
	}
	const modName = (loc, k) => locText(loc, 'MODIFIER_' + String(k).toUpperCase(), '') || locText(loc, k, '') || locText(loc, 'STAT_' + String(k).toUpperCase(), '') || pretty(k);
	/** Lines like "+20% Planning Speed", "Unlocks tactic: Blitz", "Infantry: +10 organization". */
	D.effects = function (en, loc) {
		loc = loc || {};
		const out = [];
		(en || []).forEach((e) => {
			if (SKIP.has(e.k) || e.v === undefined) return;
			if (e.k === 'modifiers' && isBlock(e)) { out.push(...D.effects(e.v, loc)); return; }
			if (e.k === 'enable_tactic') { out.push('Unlocks tactic: ' + locText(loc, sval(e), pretty(sval(e)))); return; }
			if (e.k === 'effect' && isBlock(e)) {
				const bonus = [];
				const walk = (xs) => xs.forEach((x) => {
					if (x.k === 'add_tech_bonus' && isBlock(x)) {
						const c = x.v.filter((y) => y.k === 'category' || y.k === 'technology').flatMap(bare);
						bonus.push(num(sval(find(x.v, 'bonus')), 'bonus') + ' research bonus' + (c.length ? ' for ' + c.map((k) => locText(loc, k, pretty(k))).join(', ') : ''));
					} else if (isBlock(x) && x.k !== 'limit') walk(x.v);
				});
				walk(e.v);
				out.push(...bonus);   // other scripted effects (variables and such) have nothing to show
				return;
			}
			if (e.k === 'equipment_bonus' && isBlock(e)) {
				e.v.forEach((c) => { if (!isBlock(c)) return; const st = c.v.filter((s) => s.k !== 'instant' && typeof s.v === 'string').map((s) => num(s.v, s.k) + ' ' + modName(loc, s.k).toLowerCase()); if (st.length) out.push(locText(loc, c.k, pretty(c.k)) + ': ' + st.join(', ')); });
				return;
			}
			if (isBlock(e)) {   // a unit (category) with stat bonuses
				const st = e.v.filter((s) => typeof s.v === 'string').map((s) => num(s.v, s.k) + ' ' + modName(loc, s.k).toLowerCase());
				if (st.length) out.push(locText(loc, e.k, pretty(e.k)) + ': ' + st.join(', '));
				return;
			}
			if (typeof e.v === 'string') out.push(num(e.v, e.k) + ' ' + modName(loc, e.k));
		});
		return out;
	};

	/* ---------- reading ---------- */

	/** Every definition in one file: which kind it is follows from the folder it is in. */
	D.parseFile = function (text, path, src, loc) {
		loc = loc || {};
		const kind = /\/folders\//i.test(path) ? 'folder' : /\/grand_doctrines\//i.test(path) ? 'grand' : /\/subdoctrines\//i.test(path) ? 'sub' : /\/tracks\//i.test(path) ? 'track' : '';
		const out = [];
		if (!kind) return out;
		FB.importer.parse(text).forEach((e) => {
			if (!isBlock(e) || /^@/.test(e.k)) return;
			const en = e.v, nm = sval(find(en, 'name'));
			const base = { id: e.k, kind, src, file: path, name: locText(loc, nm || e.k, pretty(nm || e.k)), icon: sval(find(en, 'icon')) };
			if (kind === 'folder') Object.assign(base, { ledger: sval(find(en, 'ledger')), tab: sval(find(en, 'tab_gfx')), ledgerIcon: sval(find(en, 'ledger_gfx')) });
			else if (kind === 'track') Object.assign(base, { background: sval(find(en, 'background')) });
			else {
				const desc = sval(find(en, 'description'));
				Object.assign(base, {
					desc: locText(loc, desc || (nm ? nm + '_DESC' : ''), ''), xp: Number(sval(find(en, 'xp_cost'))) || 0, xpType: sval(find(en, 'xp_type')),
					effects: D.effects(en, loc)
				});
				if (kind === 'grand') {
					base.folder = sval(find(en, 'folder'));
					base.tracks = bare(find(en, 'tracks'));
					const ms = find(en, 'milestones');
					base.milestones = isBlock(ms) ? ms.v.filter(isBlock).map((m) => D.effects(m.v, loc)) : [];
				} else {
					base.tracks = bare(find(en, 'track'));
					base.xor = bare(find(en, 'xor'));
					const rw = find(en, 'rewards');
					base.rewards = isBlock(rw) ? rw.v.filter(isBlock).map((r, i) => {
						const key = /^\d+$/.test(r.k) || !r.k ? '' : r.k;
						return { key, name: locText(loc, key ? e.k + '_' + key : '', key ? pretty(key) : 'Reward ' + ROMAN[i]), mastery: Number(sval(find(r.v, 'mastery'))) || DEFAULT_MASTERY, effects: D.effects(r.v, loc) };
					}) : [];
				}
			}
			out.push(base);
		});
		return out;
	};

	/** Base game + mod: a mod file with the same path replaces the game's file, a mod definition with the same id wins. */
	D.build = function (game, gameLoc, mod, modLoc, replaced) {
		game = FB.withoutReplaced(game || {}, replaced);
		const loc = Object.assign({}, gameLoc || {}, modLoc || {});
		const all = [], seen = new Set();
		const add = (o) => { const k = o.kind + ':' + o.id; if (seen.has(k)) return; seen.add(k); all.push(o); };
		Object.keys(mod || {}).sort().forEach((p) => D.parseFile(mod[p], p, 'mod', loc).forEach(add));
		Object.keys(game || {}).sort().forEach((p) => { if (!(mod && p in mod)) D.parseFile(game[p], p, 'game', loc).forEach(add); });
		const of = (k) => all.filter((o) => o.kind === k);
		D.folders = of('folder');
		// a folder used by a grand doctrine but not defined anywhere still gets a tab
		of('grand').forEach((g) => { if (g.folder && !D.folders.some((f) => f.id === g.folder)) D.folders.push({ id: g.folder, kind: 'folder', src: g.src, name: pretty(g.folder), icon: '', ledger: '' }); });
		const rank = (f) => { const i = FOLDER_ORDER.indexOf(f.id); return i < 0 ? 99 : i; };
		D.folders.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
		D.grands = of('grand');
		D.subs = of('sub');
		D.tracks = new Map(of('track').map((t) => [t.id, t]));
		D.ready = true;
		return D;
	};
	D.grand = (id) => D.grands.find((g) => g.id === id) || null;
	D.sub = (id) => D.subs.find((s) => s.id === id) || null;
	D.track = (id) => D.tracks.get(id) || { id, name: pretty(id), icon: '', background: '' };
	D.folder = (id) => D.folders.find((f) => f.id === id) || { id, name: pretty(id) };
	/** "Army", "Navy", "Air" (from the folder's ledger), else the folder's own name. */
	D.folderLabel = (id) => { const f = D.folder(id); return id === 'special_forces' ? 'Special Forces' : f.ledger && LEDGER[f.ledger] ? LEDGER[f.ledger] : f.name; };
	D.grandsOf = (folder) => D.grands.filter((g) => g.folder === folder);
	D.subsFor = (track) => D.subs.filter((s) => s.tracks.includes(track));

	const LOC_RE = /doctrine|research|modifiers|tactic|^unit_|equipment/i;
	const sig = () => (FB.server && FB.server.active ? 'g' : '') + '|' + (FB.ws.active ? FB.ws.name + '|' + Object.entries(FB.ws.doctrineFiles || {}).map(([p, t]) => p + ':' + t.length).join(',') : '');
	let gameCache = null;
	/** Reads the base game (through the helper; kept until force === 'game') and the open mod. */
	D.load = async function (force) {
		if (D.loading || (D.ready && !force && D.sig === sig())) return;
		D.loading = true;
		if (force === 'game') gameCache = null;
		const game = gameCache ? gameCache.game : {}, gameLoc = gameCache ? gameCache.loc : {};
		try {
			if (!gameCache && FB.server && FB.server.active && FB.server.info && FB.server.info.game) {
				D.status = 'Reading the base game’s doctrines…'; redraw();
				await FB.server.post('open', { path: FB.server.info.game });
				const dir = FB.server.dir(FB.server.info.game, 'game');
				const files = [];
				try { let d = dir; for (const p of DIR.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p); await FB.fsutil.walk(d, DIR, files, 0, (n) => /\.txt$/i.test(n)); } catch (e) { /* no folder: older game */ }
				for (const f of files) game[f.path] = await FB.fsutil.readText(f.handle);
				const lf = [];
				try { let d = dir; for (const p of ['localisation', 'english']) d = await d.getDirectoryHandle(p); await FB.fsutil.walk(d, '', lf, 0, (n) => LOC_RE.test(n) && /l_english\.ya?ml$/i.test(n)); } catch (e) { /* no loc */ }
				for (const f of lf.slice(0, 60)) FB.importer.parseLoc(await FB.fsutil.readText(f.handle), gameLoc);
				gameCache = { game, loc: gameLoc };
			}
		} catch (e) { /* game not available: mod only */ }
		D.build(game, gameLoc, FB.ws.active ? FB.ws.doctrineFiles || {} : {}, FB.ws.active ? FB.ws.loc : {}, FB.ws.active ? FB.ws.replacePaths : null);
		D.sig = sig(); D.loading = false;
		const nMod = D.grands.concat(D.subs).filter((o) => o.src === 'mod').length;
		D.status = `${D.grands.length} grand doctrines · ${D.subs.length} subdoctrines` + (FB.ws.active ? ` · ${nMod} from your mod` : '') + (FB.server && FB.server.active ? '' : ' (start Elmo tool with the helper to see the base game too)');
		FB.emit('doctrines');
		redraw();
	};

	/* ---------- drawing, like the game's doctrine screen ---------- */

	/** A doctrine picture (sprite) in a round frame, with a star until the picture is known. */
	D.pic = function (icon, size, cls) {
		const box = h('span', { class: 'doc-pic' + (cls ? ' ' + cls : ''), style: { width: size + 'px', height: size + 'px' } }, FB.icon('star', Math.round(size * 0.45)));
		if (icon && FB.gfx) box.appendChild(FB.gfx.picture(icon, 'doc-pic-img'));
		return box;
	};
	const effList = (lines) => (lines && lines.length ? h('ul', { class: 'doc-eff' }, lines.map((l) => h('li', {}, l))) : h('div', { class: 'mio-none' }, 'No bonuses'));
	const tip = (name, lines) => name + (lines && lines.length ? '\n' + lines.join('\n') : '');

	/**
	 * The track columns of a grand doctrine. opts: { picks: {track: subId}, onPick(track, subId) (shows the
	 * subdoctrines to choose from under each slot), onSelect({type, track, sub, index}), selected, order: {track: n},
	 * compact }.
	 */
	D.board = function (g, opts) {
		opts = opts || {};
		const picks = opts.picks || {};
		const cols = g.tracks.map((tid, ti) => {
			const tr = D.track(tid), sub = D.sub(picks[tid]), alts = D.subsFor(tid);
			const isSel = (type, i) => opts.selected && opts.selected.type === type && opts.selected.track === tid && (i == null || opts.selected.index === i);
			const sel = (o) => (opts.onSelect ? (ev) => { ev.stopPropagation(); opts.onSelect(Object.assign({ track: tid, sub: sub ? sub.id : '' }, o)); } : null);
			const col = h('div', { class: 'doc-track' + (opts.compact ? ' compact' : '') });
			col.appendChild(h('div', { class: 'doc-tk-head' }, D.pic(tr.icon, opts.compact ? 30 : 40, 'tk'), h('b', {}, tr.name), opts.order && opts.order[tid] ? h('span', { class: 'gd-num doc-ord', title: 'Pick order' }, opts.order[tid]) : null));
			col.appendChild(h('div', { class: 'doc-slot' + (isSel('sub') ? ' sel' : ''), title: sub ? tip(sub.name, sub.effects) : '', onclick: sub ? sel({ type: 'sub' }) : null },
				D.pic(sub ? sub.icon : '', opts.compact ? 42 : 54, sub ? '' : 'empty'),
				h('div', { class: 'doc-slot-t' }, h('span', { class: 'doc-pill' }, sub ? sub.name : 'No subdoctrine'), sub && sub.xp ? h('small', { class: 'doc-xp' }, sub.xp + ' ' + (sub.xpType ? sub.xpType + ' XP' : 'XP')) : null)));
			if (opts.onPick && alts.length) {
				col.appendChild(h('div', { class: 'doc-alts' }, alts.map((s) => h('button', { class: 'doc-alt' + (sub && s.id === sub.id ? ' on' : ''), title: tip(s.name + (s.src === 'mod' ? ' (your mod)' : ''), s.effects), onclick: () => opts.onPick(tid, sub && s.id === sub.id ? '' : s.id) }, D.pic(s.icon, opts.compact ? 26 : 30)))));
			}
			const line = h('div', { class: 'doc-line' });
			let m = 0;
			(sub ? sub.rewards : []).forEach((r, i) => {
				m += r.mastery;
				line.appendChild(h('div', { class: 'doc-rw ' + (i % 2 ? 'r' : 'l') + (isSel('reward', i) ? ' sel' : ''), title: tip(r.name, r.effects), onclick: sel({ type: 'reward', index: i }) },
					h('span', { class: 'doc-mast' }, m),
					h('span', { class: 'doc-node' }, h('i', {}, ROMAN[i] || i + 1))));
			});
			if (!sub) line.appendChild(h('div', { class: 'doc-line-empty' }, opts.onPick ? 'Pick a subdoctrine above' : ''));
			col.appendChild(line);
			const ms = g.milestones[ti] || [];
			col.appendChild(h('div', { class: 'doc-ms' + (isSel('milestone') ? ' sel' : ''), title: tip('Milestone: ' + tr.name, ms), onclick: sel({ type: 'milestone' }) }, h('span', { class: 'doc-node ms' }, FB.icon('star', 14)), h('small', {}, 'Milestone')));
			return col;
		});
		const bg = h('div', { class: 'doc-board' }, cols);
		return bg;
	};

	/** The details of what is selected (or the grand doctrine itself). */
	function details(g) {
		const s = UI.sel, sub = s && s.sub ? D.sub(s.sub) : null;
		const box = h('aside', { class: 'mio-side doc-side' });
		if (s && s.type === 'reward' && sub && sub.rewards[s.index]) {
			const r = sub.rewards[s.index];
			box.append(h('div', { class: 'mio-sec' }, 'Reward ' + (ROMAN[s.index] || s.index + 1) + ' of ' + sub.name), h('h3', {}, r.name), h('div', { class: 'mio-sub' }, 'Unlocks at ' + sub.rewards.slice(0, s.index + 1).reduce((a, x) => a + x.mastery, 0) + ' mastery'), effList(r.effects));
		} else if (s && s.type === 'milestone') {
			const i = g.tracks.indexOf(s.track);
			box.append(h('div', { class: 'mio-sec' }, 'Milestone'), h('h3', {}, D.track(s.track).name + ' completed'), h('div', { class: 'mio-sub' }, 'From ' + g.name + ', given when every reward of the track is unlocked'), effList(g.milestones[i] || []));
		} else if (s && s.type === 'sub' && sub) {
			box.append(h('div', { class: 'mio-title' }, D.pic(sub.icon, 64), h('div', {}, h('h3', {}, sub.name), h('div', { class: 'mio-sub' }, 'Subdoctrine · ' + sub.tracks.map((t) => D.track(t).name).join(', ')), srcBadge(sub))),
				sub.xp ? h('div', { class: 'doc-cost' }, sub.xp + ' ' + (sub.xpType || '') + ' experience') : null,
				sub.desc ? h('p', { class: 'doc-desc' }, sub.desc) : null,
				h('div', { class: 'mio-sec' }, 'When picked'), effList(sub.effects),
				h('div', { class: 'mio-sec' }, 'Rewards'),
				sub.rewards.map((r, i) => h('div', { class: 'mio-init click', onclick: () => { UI.sel = { type: 'reward', track: s.track, sub: sub.id, index: i }; render(); } }, h('b', {}, (ROMAN[i] || i + 1) + '. ' + r.name), effList(r.effects))),
				sub.xor.length ? h('div', { class: 'mio-none' }, 'Cannot be used together with: ' + sub.xor.map((x) => (D.sub(x) || { name: x }).name).join(', ')) : null,
				h('div', { class: 'mio-file' }, sub.id + ' · ' + sub.file.replace(DIR, '')));
		} else {
			box.append(h('div', { class: 'mio-title' }, D.pic(g.icon, 72), h('div', {}, h('h3', {}, g.name), h('div', { class: 'mio-sub' }, 'Grand doctrine · ' + D.folderLabel(g.folder)), srcBadge(g))),
				g.xp ? h('div', { class: 'doc-cost' }, g.xp + ' ' + (g.xpType || '') + ' experience') : null,
				g.desc ? h('p', { class: 'doc-desc' }, g.desc) : null,
				h('div', { class: 'mio-sec' }, 'When picked'), effList(g.effects),
				h('div', { class: 'mio-sec' }, 'Tracks'), h('div', { class: 'mio-none' }, g.tracks.map((t) => D.track(t).name).join(', ') || 'None'),
				h('div', { class: 'mio-file' }, g.id + ' · ' + g.file.replace(DIR, '')));
		}
		box.appendChild(h('div', { class: 'mio-acts' },
			s ? h('button', { class: 'mio-btn', onclick: () => { UI.sel = null; render(); } }, FB.icon('undo', 14), 'Back to ' + g.name) : null,
			FB.guides ? h('button', { class: 'mio-btn gold', onclick: () => chooseGuide(g) }, FB.icon('scroll', 14), 'Add to a guide') : null));
		return box;
	}
	const srcBadge = (o) => h('span', { class: 'mio-src ' + o.src }, o.src === 'mod' ? 'your mod' : 'base game');

	function picksOf(g) {
		if (!UI.picks[g.id]) {   // start like a fresh game: the first subdoctrine of every track
			UI.picks[g.id] = {};
			g.tracks.forEach((t) => { const s = D.subsFor(t)[0]; if (s) UI.picks[g.id][t] = s.id; });
		}
		return UI.picks[g.id];
	}

	function chooseGuide(g) {
		const picks = Object.assign({}, picksOf(g));
		const list = FB.guides.list();
		const close = FB.ui.modal('Add ' + g.name + ' to a guide', h('div', { class: 'gd-natpick' },
			h('p', { class: 'muted' }, 'The guide gets this grand doctrine with the subdoctrines picked here. In the guide you set the order to take them and write why.'),
			h('div', { class: 'gd-natlist' },
				list.map((x) => h('button', { class: 'gd-nat', onclick: () => { close(); FB.guides.addDoctrine(x.id, g, picks); } }, h('b', {}, x.title || '(untitled)'), x.tag ? h('span', { class: 'gd-nattag' }, x.tag) : null)),
				h('button', { class: 'gd-nat', onclick: () => { close(); FB.guides.addDoctrine('', g, picks); } }, h('b', {}, '+ New guide')))));
	}

	function redraw() { if (body && FB.modes.current === 'doctrines') render(); }
	let rendering = false;
	function render() {
		if (!body || rendering) return;
		rendering = true;
		try { draw(); } finally { rendering = false; }
	}
	function draw() {
		const oldB = body.querySelector('.doc-board-wrap'), sx = oldB ? oldB.scrollLeft : 0, sy = oldB ? oldB.scrollTop : 0;
		body.innerHTML = '';
		if (!D.folders.some((f) => f.id === UI.folder)) UI.folder = D.folders[0] ? D.folders[0].id : '';
		const grands = D.grandsOf(UI.folder);
		let g = grands.find((x) => x.id === UI.grand);
		if (!g) { g = grands[0] || null; UI.grand = g ? g.id : ''; UI.sel = null; }
		const frame = h('div', { class: 'dzf-frame' });
		frame.appendChild(h('div', { class: 'dzf-title' },
			h('h2', {}, 'Doctrines'),
			h('div', { class: 'dzf-status' }, h('span', {}, D.status), h('button', { class: 'dzf-btn', onclick: () => D.load('game') }, FB.icon('undo', 14), 'Reload'))));
		frame.appendChild(h('div', { class: 'doc-folders' }, D.folders.map((f) => h('button', { class: 'doc-folder' + (f.id === UI.folder ? ' on' : ''), onclick: () => { UI.folder = f.id; UI.grand = ''; UI.sel = null; render(); } },
			D.pic(f.ledgerIcon || '', 22), h('span', {}, D.folderLabel(f.id)), h('small', {}, D.grandsOf(f.id).length)))));
		if (!D.grands.length) {
			frame.appendChild(h('div', { class: 'dz-empty' }, h('h3', {}, D.loading ? 'Reading doctrines…' : 'No doctrines yet'),
				h('p', {}, 'Start Elmo tool with the helper to see the base game’s doctrines, and open your mod in the Trees tab to see its own (common/doctrines).')));
			body.appendChild(frame);
			return;
		}
		frame.appendChild(h('div', { class: 'doc-grands' }, grands.map((x) => h('button', { class: 'doc-grand' + (g && x.id === g.id ? ' on' : ''), title: tip(x.name, x.effects), onclick: () => { UI.grand = x.id; UI.sel = null; render(); } },
			D.pic(x.icon, 44), h('span', {}, x.name), x.src === 'mod' ? h('small', { class: 'mio-src mod' }, 'mod') : null))));
		if (g) {
			const picks = picksOf(g);
			const board = D.board(g, { picks, selected: UI.sel, onSelect: (s) => { UI.sel = s; render(); }, onPick: (t, id) => { picks[t] = id; UI.sel = id ? { type: 'sub', track: t, sub: id } : null; render(); } });
			const wrap = h('div', { class: 'doc-board-wrap' },
				h('div', { class: 'doc-banner', onclick: () => { UI.sel = null; render(); } }, D.pic(g.icon, 46), h('span', { class: 'doc-pill big' }, g.name)),
				board);
			frame.appendChild(h('div', { class: 'tp-main doc-wrap' }, wrap, details(g)));
			body.appendChild(frame);
			const nb = body.querySelector('.doc-board-wrap');
			if (nb) { nb.scrollLeft = sx; nb.scrollTop = sy; }
			return;
		}
		frame.appendChild(h('div', { class: 'dz-empty' }, h('p', {}, 'No grand doctrines in this folder.')));
		body.appendChild(frame);
	}

	D.init = function () {
		root = h('section', { id: 'doctrines' }, h('div', { id: 'doc-body' }));
		body = root.firstChild;
		FB.modes.register('doctrines', 'Doctrines', 'star', root, { open() { render(); D.load(false); if (FB.gfx && !FB.gfx.ready && FB.server.active && FB.gfx.load) FB.gfx.load().then((ok) => { if (ok) redraw(); }); }, close() {} });
		FB.on('ws', () => { if (FB.modes.current === 'doctrines' || FB.modes.current === 'guides') D.load(false); });
	};
	D.render = redraw;
})(window.FB = window.FB || {});
