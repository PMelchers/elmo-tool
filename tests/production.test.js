/* Production lines: equipment from the game and the mod, which organizations fit, output estimate, guides.
 * Run: node --test "tests/*.test.js" */
const test = require('node:test');
const assert = require('node:assert/strict');
const { FB, openMock } = require('./node_env.js');

/* written like the game's own files */
const GAME = {
	'common/units/equipment/infantry.txt': 'equipments = {\n\tinfantry_equipment = { is_archetype = yes is_buildable = no type = infantry picture = archetype_infantry_equipment interface_category = interface_category_land build_cost_ic = 0.5 resources = { steel = 2 } }\n\tinfantry_equipment_1 = { year = 1936 archetype = infantry_equipment }\n\tinfantry_equipment_2 = { year = 1939 archetype = infantry_equipment build_cost_ic = 0.7 resources = { steel = 3 } }\n}\n',
	'common/units/equipment/convoys.txt': 'equipments = {\n\tconvoy = { is_archetype = yes type = convoy build_cost_ic = 70 }\n\tconvoy_1 = { archetype = convoy resources = { steel = 1 } }\n}\n',
	'common/equipment_groups/groups.txt': 'mio_cat_eq_all_infantry = { equipment_type = { infantry_equipment } }\n'
};
const LOC = { infantry_equipment_2: 'Infantry Equipment II', SOV_infantry_equipment_2: 'PPSh-41' };

test('everything buildable, with what variants take from their archetype', () => {
	const P = FB.production.build(GAME, LOC, {}, {});
	assert.deepEqual([...P.items.keys()].sort(), ['convoy_1', 'infantry_equipment_1', 'infantry_equipment_2']);
	assert.equal(P.item('infantry_equipment_1').cost, 0.5);
	assert.deepEqual(P.item('infantry_equipment_2').resources, { steel: 3 });
	assert.equal(P.item('convoy_1').domain, 'nav');
	assert.equal(P.item('infantry_equipment_1').group, 'land');
	assert.equal(P.nameOf('infantry_equipment_2', 'SOV'), 'PPSh-41');
	assert.ok(P.fits({ id: 'a', equipment: ['mio_cat_eq_all_infantry'] }, 'infantry_equipment_2'), 'through an equipment group');
	assert.ok(!P.fits({ id: 'b', equipment: ['convoy'] }, 'infantry_equipment_2'));
});

test('output estimate and totals', () => {
	const P = FB.production.build(GAME, LOC, {}, {});
	const guns = { id: 'infantry_equipment_2', domain: 'mil', factories: 10, cost: 0.7, resources: { steel: 3 } };
	const ships = { id: 'convoy_1', domain: 'nav', factories: 10, cost: 70, resources: { steel: 1 } };
	assert.equal(P.rateText(guns, { efficiency: 50, bonus: 0 }), '25/day');
	assert.equal(P.rateText(ships, { efficiency: 50, bonus: 0 }), '4 days per ship');
	assert.deepEqual(P.totals([guns, ships]), { mil: 10, nav: 10, resources: { steel: 31 } });
	assert.equal(P.maxFactories(guns), 150);
	assert.equal(P.maxFactories(ships), 15);
});

test('a mod adds equipment and guides export the production lines', async () => {
	await openMock();
	assert.ok(FB.ws.productionFiles['common/units/equipment/elmo_equipment.txt'], 'the mod\'s equipment is read');
	FB.production.build(GAME, LOC, FB.ws.productionFiles, FB.ws.loc);
	assert.equal(FB.production.item('elmo_rifle').src, 'mod');
	const g = { title: 'Plan', tag: '', summary: '', focus: [], tanks: [], ships: [], templates: [], mio: [], doctrines: [], research: [], agency: [], generals: [], text: [], images: [], productionSetup: { mils: 40 }, productionNote: 'Guns first.',
		production: [{ id: 'infantry_equipment_2', name: 'PPSh-41', sub: 'Infantry Equipment II', domain: 'mil', factories: 15, mio: { id: 'm', name: 'Tula Arms Plant', icon: '' }, note: 'Keep it running.' }] };
	assert.match(FB.guides.toMarkdown(g), /## Production\n\nGuns first\.\n\nMilitary factories: 15 of 40\n\n1\. \*\*PPSh-41\*\* \(Infantry Equipment II · 15 factories · MIO: Tula Arms Plant\) - Keep it running\./);
	assert.match(FB.guides.toBBCode(g), /\[h2\]Production\[\/h2\]/);
	assert.match(FB.guides.toHtml(g, {}, {}), /<h2>Production<\/h2>/);
});
