/* Doctrines: grand doctrines, tracks and subdoctrines from the base game and the mod, readable bonuses, guides.
 * Run: node --test "tests/*.test.js" */
const test = require('node:test');
const assert = require('node:assert/strict');
const { FB, openMock } = require('./node_env.js');

/* written like the game's own files in common/doctrines */
const GAME = {
	'common/doctrines/folders/doctrine_folders.txt': 'land = {\n\tallowed = { always = yes }\n\tname = "land_doctrine_folder"\n\tledger = army\n\ttab_gfx = GFX_landdoctrine_tab_large\n}\nnaval = {\n\tname = "naval_doctrine_folder"\n\tledger = navy\n}\n',
	'common/doctrines/tracks/land_doctrine_tracks.txt': 'infantry = {\n\tname = DOCTRINE_TRACK_INFANTRY\n\ticon = "GFX_doctrine_milestone_infantry_land"\n\tmastery = { multiplier = 1.0 categories = { category_all_infantry } }\n}\narmor = { name = DOCTRINE_TRACK_ARMOR }\n',
	'common/doctrines/grand_doctrines/land_grand_doctrines.txt': [
		'grand_battleplan = {',
		'    folder = land',
		'    name = GRAND_DOCTRINE_GRAND_BATTLEPLAN',
		'    description = GRAND_DOCTRINE_GRAND_BATTLEPLAN_DESC',
		'    icon = GFX_doctrine_grand_battleplan_medium',
		'    available = { always = yes }',
		'    xp_cost = 100',
		'    xp_type = army',
		'    ai_will_do = { base = 1 }',
		'    tracks = {',
		'        infantry',
		'        armor',
		'    }',
		'    enable_tactic = tactic_well_planned_attack',
		'    max_planning = 0.1',
		'    milestones = {',
		'        {',
		'            additional_brigade_column_size = 1',
		'            effect = { set_variable = { infantry_milestone_var = 1 } }',
		'        }',
		'        {',
		'            category_tanks = { breakthrough = 0.15 }',
		'        }',
		'    }',
		'}'
	].join('\n'),
	'common/doctrines/subdoctrines/land/infantry_subdoctrines.txt': [
		'mobile_infantry = {',
		'    track = infantry',
		'    name = SUBDOCTRINE_MOBILE_INFANTRY',
		'    icon = GFX_doctrine_mobile_infantry_medium',
		'    xp_cost = 100',
		'    xp_type = army',
		'    category_all_infantry = { breakthrough = 0.1 }',
		'    effect = { add_tech_bonus = { bonus = 0.5 uses = 1 category = motorized_equipment } }',
		'    rewards = {',
		'        cavalry_charge = { category_cavalry = { breakthrough = 0.20 } }',
		'        combined_arms_planning = { category_all_infantry = { max_organisation = 10 maximum_speed = 0.05 } }',
		'    }',
		'    xor = { other_one }',
		'}',
		'tank_destroyers = {',
		'    track = { armor infantry }',
		'    name = SUBDOCTRINE_TANK_DESTROYERS',
		'    rewards = { a = { } }',
		'}'
	].join('\n')
};
const GAME_LOC = {
	land_doctrine_folder: 'Land Doctrine', naval_doctrine_folder: 'Naval Doctrine', DOCTRINE_TRACK_INFANTRY: 'Infantry', DOCTRINE_TRACK_ARMOR: 'Armor',
	GRAND_DOCTRINE_GRAND_BATTLEPLAN: 'Grand Battleplan', GRAND_DOCTRINE_GRAND_BATTLEPLAN_DESC: 'Plan §Yeverything§! [Root.GetName].',
	SUBDOCTRINE_MOBILE_INFANTRY: 'Mobile Infantry', mobile_infantry_cavalry_charge: 'Modernized Cavalry',
	tactic_well_planned_attack: 'Well-Planned Attack', MODIFIER_MAX_PLANNING: 'Max planning', category_all_infantry: 'All Infantry', motorized_equipment: 'Truck'
};

test('the game\'s doctrine files become folders, grand doctrines, tracks and subdoctrines with readable bonuses', () => {
	const D = FB.doctrines.build(GAME, GAME_LOC, {}, {});
	assert.deepEqual(D.folders.map((f) => f.id + ':' + FB.doctrines.folderLabel(f.id)), ['land:Army', 'naval:Navy']);
	const g = FB.doctrines.grand('grand_battleplan');
	assert.equal(g.name, 'Grand Battleplan');
	assert.equal(g.desc, 'Plan everything .');
	assert.deepEqual(g.tracks, ['infantry', 'armor']);
	assert.deepEqual(g.effects, ['Unlocks tactic: Well-Planned Attack', '+10% Max planning']);
	assert.deepEqual(g.milestones, [['+1 Additional brigade column size'], ['Tanks: +15% breakthrough']]);
	assert.equal(FB.doctrines.track('infantry').icon, 'GFX_doctrine_milestone_infantry_land');
	const s = FB.doctrines.sub('mobile_infantry');
	assert.deepEqual(s.effects, ['All Infantry: +10% breakthrough', '+50% research bonus for Truck']);
	assert.deepEqual(s.rewards.map((r) => r.name + ' ' + r.mastery), ['Modernized Cavalry 100', 'Combined arms planning 100']);
	assert.deepEqual(s.rewards[1].effects, ['All Infantry: +10 max organisation, +5% maximum speed']);
	assert.deepEqual(s.xor, ['other_one']);
	assert.deepEqual(FB.doctrines.subsFor('armor').map((x) => x.id), ['tank_destroyers'], 'a subdoctrine can be for several tracks');
	assert.deepEqual(FB.doctrines.subsFor('infantry').map((x) => x.id), ['mobile_infantry', 'tank_destroyers']);
});

test('opening a mod adds its doctrines; a mod file with the game\'s path replaces it', async () => {
	await openMock();
	assert.ok(FB.ws.doctrineFiles['common/doctrines/subdoctrines/land/elmo_infantry.txt'], 'the mod\'s doctrine files are read');
	FB.doctrines.build(GAME, GAME_LOC, FB.ws.doctrineFiles, FB.ws.loc);
	const s = FB.doctrines.sub('elmo_rifles');
	assert.equal(s.src, 'mod');
	assert.equal(s.name, 'Elmo Rifles');
	assert.equal(s.xp, 50);
	assert.deepEqual(s.rewards.map((r) => r.name + ' ' + r.mastery), ['Drill Sergeants 150', 'Volley 100']);
	assert.deepEqual(s.rewards[1].effects, ['Unlocks tactic: Volley', 'All Infantry: +5% soft attack']);
	assert.ok(FB.doctrines.subsFor('infantry').some((x) => x.id === 'mobile_infantry'), 'the game\'s subdoctrines stay');
	// the mod replaces the game's infantry file: only its own subdoctrines are left for that file
	const mod = Object.assign({}, FB.ws.doctrineFiles, { 'common/doctrines/subdoctrines/land/infantry_subdoctrines.txt': 'mobile_infantry = { track = armor name = SUBDOCTRINE_MOBILE_INFANTRY }' });
	FB.doctrines.build(GAME, GAME_LOC, mod, FB.ws.loc);
	assert.deepEqual(FB.doctrines.sub('mobile_infantry').tracks, ['armor']);
	assert.equal(FB.doctrines.sub('tank_destroyers'), null);
});

test('guides keep a grand doctrine with the subdoctrines to take, in order, and export them', async () => {
	await openMock();
	FB.doctrines.build(GAME, GAME_LOC, FB.ws.doctrineFiles, FB.ws.loc);
	const gd = FB.doctrines.grand('grand_battleplan');
	FB.guides.addDoctrine('', gd, { armor: 'tank_destroyers', infantry: 'elmo_rifles', operations: 'not_a_track_here' });
	const g = FB.guides.list().find((x) => x.doctrines && x.doctrines.some((p) => p.id === 'grand_battleplan'));
	assert.ok(g, 'a new guide was made');
	const plan = g.doctrines[0];
	assert.equal(plan.folderName, 'Army');
	assert.deepEqual(plan.picks.map((s) => s.track + ':' + s.sub + ':' + s.name), ['infantry:elmo_rifles:Elmo Rifles', 'armor:tank_destroyers:Tank destroyers']);
	plan.picks[0].note = 'Cheap and early.';
	plan.note = 'For an infantry army.';
	const md = FB.guides.toMarkdown(g);
	assert.match(md, /## Doctrines\n\n### Army: Grand Battleplan\n\nFor an infantry army\.\n\n1\. \*\*Elmo Rifles\*\* \(Infantry\) - Cheap and early\.\n2\. \*\*Tank destroyers\*\* \(Armor\)/);
	assert.match(FB.guides.toBBCode(g), /\[h2\]Doctrines\[\/h2\]\n\[h3\]Army: Grand Battleplan\[\/h3\][\s\S]*\[olist\]\n\[\*\]\[b\]Elmo Rifles\[\/b\] \(Infantry\)/);
	assert.match(FB.guides.toHtml(g, {}, {}), /<h2>Doctrines<\/h2><div class="card"><h3>Army: Grand Battleplan<\/h3>/);
});
