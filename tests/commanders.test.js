/* Generals, field marshals and admirals from the game and the mod, replace_path, guides.
 * Run: node --test "tests/*.test.js" */
const test = require('node:test');
const assert = require('node:assert/strict');
const { FB, openMock } = require('./node_env.js');

/* written like the game's own files */
const GAME = {
	'common/characters/GER.txt': 'characters = {\n\tGER_erich = {\n\t\tname = GER_erich\n\t\tportraits = { army = { large = GFX_portrait_GER_erich small = GFX_portrait_GER_erich_small } }\n\t\tfield_marshal = { traits = { old_guard } skill = 4 attack_skill = 3 defense_skill = 2 planning_skill = 4 logistics_skill = 1 }\n\t}\n\tGER_karl = { portraits = { army = { large = GFX_a } navy = { large = GFX_n } } navy_leader = { skill = 5 attack_skill = 1 defense_skill = 2 maneuvering_skill = 3 coordination_skill = 4 } }\n\tGER_advisor_only = { name = x advisor = { slot = army_chief } }\n\tSPR_in_germany = { instance = { corps_commander = { skill = 2 } } }\n}\n',
	'common/unit_leader/00_traits.txt': 'leader_traits = {\n\told_guard = { type = all field_marshal_modifier = { max_dig_in = 1 } }\n}\n',
	'history/countries/GER - Germany.txt': 'capital = 64\nif = { limit = { always = yes } recruit_character = SPR_in_germany }\ncreate_corps_commander = { name = "Hans Old" skill = 2 traits = { old_guard } }\n'
};
const LOC = { GER_erich: 'Erich von Test', old_guard: 'Old Guard' };

test('generals and field marshals come with their country, skills and traits', () => {
	const C = FB.commanders.build(GAME, LOC, {}, {});
	assert.deepEqual(C.list.map((c) => c.id), ['GER_erich', 'GER_Hans_Old', 'SPR_in_germany', 'GER_karl'], 'advisors are not commanders; field marshals, generals, admirals');
	const k = C.byId('GER_karl');
	assert.deepEqual([k.role, k.portrait, FB.commanders.statLine(k.stats, k.role)], ['navy_leader', 'GFX_n', 'Atk 1 · Def 2 · Man 3 · Coord 4']);
	const e = C.byId('GER_erich');
	assert.equal(e.name, 'Erich von Test');
	assert.equal(e.role, 'field_marshal');
	assert.deepEqual(e.stats, [3, 2, 4, 1]);
	assert.deepEqual(e.traitList.map((t) => t.name), ['Old Guard']);
	assert.deepEqual(C.byId('SPR_in_germany').tags, ['GER'], 'the country that recruits wins over the id');
	assert.equal(C.byId('GER_Hans_Old').name, 'Hans Old');
});

test('a mod adds commanders, and replace_path switches the game folder off', async () => {
	await openMock();
	assert.ok(FB.ws.replacePaths.has('common/characters'), 'replace_path is read from descriptor.mod');
	const C = FB.commanders.build(GAME, LOC, FB.ws.commanderFiles, FB.ws.loc, FB.ws.replacePaths);
	assert.deepEqual(C.list.map((c) => c.id + ':' + c.src), ['GER_mod_general:mod', 'GER_Hans_Old:game'], 'the game\'s characters are gone, its histories stay');
	assert.equal(C.byId('GER_mod_general').portrait, 'gfx/leaders/GER/mod.dds');
});

test('guides export the commanders', () => {
	const g = { title: 'Plan', tag: '', summary: '', focus: [], tanks: [], ships: [], templates: [], mio: [], doctrines: [], research: [], agency: [], text: [], images: [], generalsNote: 'Tanks go to Erich.', generals: [{ id: 'GER_erich', name: 'Erich', role: 'field_marshal', skill: 4, traits: ['Old Guard'], note: 'Main front.' }] };
	assert.match(FB.guides.toMarkdown(g), /## Commanders\n\nTanks go to Erich\.\n\n- \*\*Erich\*\* \(Field marshal · skill 4; Old Guard\) - Main front\./);
	assert.match(FB.guides.toBBCode(g), /\[h2\]Commanders\[\/h2\]/);
	assert.match(FB.guides.toHtml(g, {}, {}), /<h2>Commanders<\/h2>/);
});
