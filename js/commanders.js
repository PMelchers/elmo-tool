/* Elmo tool - generals, field marshals and admirals for guides, from the base game and the open mod: common/characters,
 * the traits in common/unit_leader, and history/countries (which country recruits whom; also old-style
 * create_corps_commander / create_field_marshal / create_navy_leader). */
(function (FB) {
	'use strict';
	const h = (...a) => FB.h(...a);
	const C = FB.commanders = { list: [], ready: false, loading: false, sig: '', status: '' };
	const ROLES = { field_marshal: 'Field marshal', corps_commander: 'General', navy_leader: 'Admiral' };
	const RANK = Object.keys(ROLES);
	const LAND = ['attack', 'defense', 'planning', 'logistics'], SEA = ['attack', 'defense', 'maneuvering', 'coordination'];
	const SHORT = { attack: 'Atk', defense: 'Def', planning: 'Plan', logistics: 'Log', maneuvering: 'Man', coordination: 'Coord' };
	const skillsOf = (role) => (role === 'navy_leader' ? SEA : LAND);
	C.ROLES = ROLES;
	const isBlock = (e) => e && Array.isArray(e.v);
	const key = (e) => String(e.k).toLowerCase();
	const find = (en, k) => (en || []).find((e) => key(e) === k);
	const sval = (e) => (e && typeof e.v === 'string' ? e.v.replace(/^"|"$/g, '') : '');
	const bare = (e) => (!e ? [] : isBlock(e) ? e.v.map((x) => (x.v === undefined || x.v === null ? x.k : x.k === undefined || x.k === null ? x.v : x.k)).filter(Boolean).map((s) => String(s).replace(/^"|"$/g, '')) : [sval(e)].filter(Boolean));
	const pretty = (id) => { const s = String(id || '').replace(/^[A-Z][A-Z0-9]{2}_/, '').replace(/^trait_/, '').replace(/_/g, ' '); return s.replace(/(^|\s)\S/g, (c) => c.toUpperCase()); };
	const text = (loc, k) => { let v = loc[k]; if (v === undefined) return ''; const ref = /^\$([A-Za-z0-9_]+)\$$/.exec(v); if (ref) v = loc[ref[1]] || ''; return String(v).replace(/§./g, '').replace(/\$[^$]*\$/g, '').replace(/\[[^\]]*\]/g, '').trim(); };
	const nameOf = (loc, raw, id) => text(loc, raw) || (/\s/.test(raw) ? raw : '') || text(loc, id) || pretty(raw || id);

	/* ---------- reading ---------- */
	function portraitOf(en, role) {
		const p = find(en, 'portraits');
		if (p && isBlock(p)) {
			for (const group of role === 'navy_leader' ? ['navy', 'army', 'civilian'] : ['army', 'navy', 'civilian']) {
				const g = find(p.v, group);
				if (g && isBlock(g)) { const v = sval(find(g.v, 'large')) || sval(find(g.v, 'small')); if (v) return v; }
			}
		}
		return sval(find(en, 'portrait_path')) || sval(find(en, 'picture'));
	}
	function leader(role, en) {
		const num = (k) => Number(sval(find(en, k))) || 0;
		return {
			role, skill: num('skill'), stats: skillsOf(role).map((k) => num(k + '_skill')),
			traits: bare(find(en, 'traits')), locked: !!(find(en, 'visible') || find(en, 'allowed'))
		};
	}

	/** Characters of one common/characters file that can lead an army or a fleet (also inside instance blocks). */
	C.parseCharacters = function (src, from) {
		const out = [];
		FB.importer.parse(src).forEach((top) => {
			if (key(top) !== 'characters' || !isBlock(top)) return;
			top.v.forEach((c) => {
				if (!isBlock(c)) return;
				const blocks = [c.v].concat(c.v.filter((x) => key(x) === 'instance' && isBlock(x)).map((x) => x.v));
				for (const en of blocks) {
					const e = en.find((x) => ROLES[key(x)] && isBlock(x));
					if (!e) continue;
					out.push(Object.assign(leader(key(e), e.v), { id: c.k, src: from, nameKey: sval(find(en, 'name')) || sval(find(c.v, 'name')) || c.k, portrait: portraitOf(en, key(e)) || portraitOf(c.v, key(e)) }));
					return;
				}
			});
		});
		return out;
	};

	/** A country history file: the characters it recruits, and leaders written out the old way. */
	C.parseHistory = function (src, tag, from) {
		const recruits = [], leaders = [];
		const walk = (list) => list.forEach((e) => {
			const k = key(e);
			if (k === 'recruit_character' && typeof e.v === 'string') { recruits.push(sval(e)); return; }
			if (!isBlock(e)) return;
			const m = /^(?:create|add)_(corps_commander|field_marshal|navy_leader)$/.exec(k);
			if (m) {
				const nm = sval(find(e.v, 'name'));
				if (nm) leaders.push(Object.assign(leader(m[1], e.v), { id: tag + '_' + nm.replace(/\s+/g, '_'), src: from, nameKey: nm, portrait: portraitOf(e.v, m[1]), locked: false }));
			} else walk(e.v);
		});
		walk(FB.importer.parse(src));
		return { recruits, leaders };
	};

	/** common/unit_leader: the traits and what they give. */
	C.parseTraits = function (src, loc, into) {
		FB.importer.parse(src).forEach((top) => {
			if (key(top) !== 'leader_traits' || !isBlock(top)) return;
			top.v.forEach((t) => {
				if (!isBlock(t)) return;
				const en = t.v.filter((x) => /^(modifier|non_shared_modifier|corps_commander_modifier|field_marshal_modifier)$/.test(key(x)) && isBlock(x)).flatMap((x) => x.v);
				into[t.k] = { name: text(loc, t.k) || pretty(t.k), effects: FB.doctrines ? FB.doctrines.effects(en, loc) : [] };
			});
		});
		return into;
	};

	/**
	 * Base game + mod, { path: text } each. A mod file with the same path replaces the game's file, a game folder in
	 * replaced (the mod's replace_path lines) is left out, and a mod character with the same id wins.
	 */
	C.build = function (game, gameLoc, mod, modLoc, replaced) {
		const loc = Object.assign({}, gameLoc || {}, modLoc || {});
		const files = Object.assign({}, FB.withoutReplaced(game || {}, replaced));
		Object.keys(mod || {}).forEach((p) => { delete files[p]; });
		const all = Object.entries(files).map(([p, t]) => [p, t, 'game']).concat(Object.entries(mod || {}).map(([p, t]) => [p, t, 'mod']));
		const chars = new Map(), old = [], recruited = new Map(), traits = {};
		all.forEach(([path, src, from]) => {
			if (/^common\/characters\//i.test(path)) C.parseCharacters(src, from).forEach((c) => chars.set(c.id, c));
			else if (/^common\/unit_leader\//i.test(path)) C.parseTraits(src, loc, traits);
			else if (/^history\/countries\//i.test(path)) {
				const m = /\/([A-Z][A-Z0-9]{2})[^/]*$/i.exec(path);
				if (!m) return;
				const tag = m[1].toUpperCase(), r = C.parseHistory(src, tag, from);
				r.recruits.forEach((id) => { if (!recruited.has(id)) recruited.set(id, new Set()); recruited.get(id).add(tag); });
				r.leaders.forEach((l) => old.push(Object.assign(l, { tags: [tag] })));
			}
		});
		chars.forEach((c) => {
			const prefix = /^([A-Z][A-Z0-9]{2})_/.exec(c.id);
			c.tags = recruited.has(c.id) ? [...recruited.get(c.id)] : prefix ? [prefix[1]] : [];
		});
		const seen = new Set(chars.keys());
		const list = [...chars.values()].concat(old.filter((l) => (seen.has(l.id) ? false : seen.add(l.id))));
		list.forEach((c) => {
			c.name = nameOf(loc, c.nameKey, c.id);
			c.traitList = c.traits.map((t) => traits[t] || { name: text(loc, t) || pretty(t), effects: [] });
		});
		list.sort((a, b) => RANK.indexOf(a.role) - RANK.indexOf(b.role) || b.skill - a.skill || a.name.localeCompare(b.name));
		Object.assign(C, { list, ready: true });
		return C;
	};
	C.forNation = (tag) => C.list.filter((c) => c.tags.includes(tag));
	C.byId = (id) => C.list.find((c) => c.id === id) || null;

	const DIRS = [['common/characters', /\.txt$/i], ['common/unit_leader', /\.txt$/i], ['history/countries', /\.txt$/i]];
	C.DIRS = DIRS;
	const sig = () => (FB.server && FB.server.active ? 'g' : '') + '|' + (FB.ws.active ? FB.ws.name + (FB.ws.path || '') : '');
	let gameCache = null, pending = null;
	C.load = function (force) {
		if (pending) return pending;
		if (C.ready && !force && C.sig === sig()) return Promise.resolve();
		C.loading = true;
		pending = (async () => {
			try {
				if (!gameCache && FB.server && FB.server.active && FB.server.info && FB.server.info.game) gameCache = await FB.readGame(DIRS, /l_english\.ya?ml$/i);
			} catch (e) { /* game not available: mod only */ }
			const g = gameCache || { files: {}, loc: {} }, on = FB.ws.active;
			C.build(g.files, g.loc, on ? FB.ws.commanderFiles || {} : {}, on ? FB.ws.loc : {}, on ? FB.ws.replacePaths : null);
			C.sig = sig(); C.loading = false; pending = null;
			C.status = RANK.map((r) => C.list.filter((c) => c.role === r).length + ' ' + ROLES[r].toLowerCase() + 's').join(' · ');
		})();
		return pending;
	};

	/* ---------- drawing ---------- */
	/** The portrait: a sprite name, or (in many mods) the path of the picture file. */
	C.spriteOf = (c) => (c.portrait && /[\\/]/.test(c.portrait) && FB.gfx && FB.gfx.addPath ? FB.gfx.addPath(c.portrait, c.src === 'mod') : c.portrait || '');
	C.pic = function (icon) {
		const box = h('span', { class: 'cmd-pic' }, FB.icon('users', 22));
		if (icon && FB.gfx) box.appendChild(FB.gfx.picture(icon, 'cmd-img'));
		return box;
	};
	C.statLine = (stats, role) => skillsOf(role).map((k, i) => SHORT[k] + ' ' + (stats[i] || 0)).join(' · ');
	/** A commander as a card. opts: { n (pick number), onClick } */
	C.card = function (c, opts) {
		opts = opts || {};
		return h('button', { class: 'cmd-card ' + c.role + (opts.n ? ' on' : ''), title: c.id + (c.src === 'mod' ? ' (your mod)' : '') + (c.locked ? '\nAppears only when its conditions are met' : ''), onclick: opts.onClick },
			C.pic(C.spriteOf(c)),
			h('span', { class: 'cmd-body' },
				h('b', {}, c.name),
				h('small', {}, ROLES[c.role] + ' · skill ' + c.skill + (c.locked ? ' · unlocked later' : '')),
				h('small', {}, C.statLine(c.stats, c.role)),
				h('span', { class: 'cmd-traits' }, c.traitList.map((t) => h('i', { title: t.effects.join('\n') }, t.name)))),
			opts.n ? h('span', { class: 'gd-num cmd-ord' }, opts.n) : null);
	};
})(window.FB = window.FB || {});
