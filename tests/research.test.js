/* Research and agency: technologies and upgrades from the game and the mod, the research screen layout, guides.
 * Run: node --test "tests/*.test.js" */
const test = require('node:test');
const assert = require('node:assert/strict');
const { FB, openMock } = require('./node_env.js');

/* written like the game's own files */
const GAME = {
	'common/technologies/infantry.txt': 'technologies = {\n\t@1936 = 2\n\t@1938 = 4\n\trifles = {\n\t\tenable_equipments = { infantry_equipment_1 }\n\t\tpath = { leads_to_tech = rifles2 research_cost_coeff = 1 }\n\t\tstart_year = 1936\n\t\tfolder = { name = infantry_folder position = { x = 0 y = @1936 } }\n\t}\n\trifles2 = {\n\t\tstart_year = 1938\n\t\tfolder = { name = infantry_folder position = { x = 0 y = @1938 } }\n\t}\n\tloose = {\n\t\tfolder = { name = infantry_folder position = { x = 0 y = 0 } }\n\t}\n\told_tank = { folder = { name = armour_folder position = { x = 0 y = 0 } } }\n}\n',
	'common/technology_tags/00_technology.txt': 'technology_folders = {\n\tinfantry_folder = { ledger = army }\n\tarmour_folder = { ledger = army available = { NOT = { has_dlc = "No Step Back" } } }\n\tland_doctrine_folder = { ledger = army doctrine = yes }\n}\n',
	'interface/countrytechtreeview.gui': 'guiTypes = {\n\tcontainerWindowType = {\n\t\tname = "countrytechtreeview"\n\t\tcontainerWindowType = {\n\t\t\tname = "infantry_folder"\n\t\t\tposition = { x=0 y=47 }\n\t\t\tgridboxtype = {\n\t\t\t\tname = "rifles_tree"\n\t\t\t\tposition = { x = 140 y = 325 }\n\t\t\t\tslotsize = { width = 70 height = 70 }\n\t\t\t\tformat = "LEFT"\n\t\t\t}\n\t\t}\n\t}\n}\n',
	'common/intelligence_agency_upgrades/upgrades.txt': 'branch_defense = {\n\tupgrade_passive_defense = {\n\t\tpicture = GFX_agency_defense_department\n\t\tmodifiers_during_progress = { civilian_factory_use = 5 }\n\t\tlevel = { modifier = { intelligence_agency_defense = 1.5 } }\n\t\tlevel = { modifier = { root_out_resistance_effectiveness_factor = 0.25 } }\n\t}\n}\n'
};
const LOC = { infantry_folder: 'Infantry', infantry_equipment_1: 'Infantry Equipment I', GER_infantry_equipment_1: 'Karabiner 98k', branch_defense: 'Defense', upgrade_passive_defense: 'Passive defense' };

test('technologies are laid out like the research screen, with the nation\'s own names', () => {
	const R = FB.research.build(GAME, LOC, {}, {});
	assert.deepEqual(R.folders.map((f) => f.id + ':' + f.name), ['infantry_folder:Infantry'], 'no-DLC and doctrine folders are left out');
	assert.equal(R.techName('rifles'), 'Infantry Equipment I');
	assert.equal(R.techName('rifles', 'GER'), 'Karabiner 98k');
	const lay = R.layout('infantry_folder');
	const at = Object.fromEntries(lay.nodes.map((n) => [n.id, [n.x, n.y]]));
	assert.deepEqual(at.rifles, [0, 0]);
	assert.deepEqual(at.rifles2, [140, 0], 'with format LEFT the years run from left to right');
	assert.ok(at.loose[1] > 0, 'a technology without a box goes underneath');
});

test('agency upgrades keep their levels, and a mod adds and replaces technologies', async () => {
	const R = FB.research.build(GAME, LOC, {}, {});
	const u = R.upgrade('upgrade_passive_defense');
	assert.equal(u.branch, 'Defense');
	assert.equal(u.levels.length, 2);
	assert.match(u.levels[0][0], /^\+1\.5 /);
	assert.match(u.levels[1][0], /^\+25% /);
	await openMock();
	assert.ok(FB.ws.researchFiles['common/technologies/elmo_tech.txt'], 'the mod\'s technologies are read');
	FB.research.build(GAME, LOC, FB.ws.researchFiles, FB.ws.loc);
	assert.equal(FB.research.tech('elmo_gun').src, 'mod');
	assert.ok(FB.research.tech('rifles'), 'the game\'s technologies stay');
});

test('guides export the research order and the agency text', () => {
	const g = {
		title: 'Plan', tag: '', summary: '', focus: [], tanks: [], ships: [], templates: [], mio: [], doctrines: [], text: [], images: [],
		research: [{ id: 'rifles', name: 'Rifles', folderName: 'Infantry', year: 1936, note: 'First.' }], researchNote: 'Industry first.',
		agency: [{ id: 'upgrade_passive_defense', name: 'Passive defense', level: 2, levels: 2, note: '' }], agencyNote: '- Make it in 1936'
	};
	assert.match(FB.guides.toMarkdown(g), /## Research\n\nIndustry first\.\n\n1\. \*\*Rifles\*\* \(Infantry, 1936\) - First\.\n\n## Intelligence agency\n\n- Make it in 1936\n\n1\. \*\*Passive defense\*\* \(level 2\)/);
	assert.match(FB.guides.toBBCode(g), /\[h2\]Intelligence agency\[\/h2\]\n\[list\]\n\[\*\]Make it in 1936\n\[\/list\]/);
	assert.match(FB.guides.toHtml(g, {}, {}), /<h2>Research<\/h2><p>Industry first\.<\/p>[\s\S]*<h2>Intelligence agency<\/h2><ul>/);
});
