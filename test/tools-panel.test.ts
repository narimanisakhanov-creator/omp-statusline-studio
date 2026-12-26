import { expect, test } from 'bun:test';
import '@oh-my-pi/pi-coding-agent/ui/styles/status/top';
import { Editor } from '../src/editor.ts';
import { baseLayout, width, type Layout } from '../src/model.ts';
import { builtins } from '../src/presets.ts';

const esc = '\x1b', down = '\x1b[B', right = '\x1b[C';
function screen(editor: Editor, columns = 100, rows = 24) {
	const lines = editor.render(columns, rows);
	expect(lines.length).toBeLessThanOrEqual(rows);
	for (const line of lines) expect(width(line)).toBeLessThanOrEqual(columns);
	return Bun.stripANSI(lines.join('\n'));
}

test('context, inspector, comparison and text ownership survive help and resize', () => {
	for (const lang of ['ru', 'en'] as const) {
		const e = new Editor(baseLayout(), [], lang, true);
		for (const keys of [[], ['a'], [esc, '\t', down], ['e'], [esc, '\t']]) {
			for (const key of keys) e.input(key);
			const before = screen(e);
			e.input('?');
			expect(screen(e)).toContain(lang === 'en' ? 'Help' : 'Справка');
			for (const [w,h] of [[20,6],[40,9],[44,11],[77,15],[78,20],[120,30]]) screen(e,w,h);
			e.input(esc);
			expect(screen(e)).toEqual(before);
		}
		e.input('s');
		for (const char of 'wojg?h') e.input(char);
		expect(screen(e)).toContain('wojg?h');
		e.input(esc);
		e.input('\t');
		e.input('/');
		e.input('?');
		expect(screen(e)).not.toContain(lang === 'en' ? 'Help' : 'Справка');
	}
});

test('a proposal is preview-only until Space and a single undo restores all copies', () => {
	const layout: Layout = { ...baseLayout(), leftSegments: ['model','cost','cost'], rightSegments: [], contextLine: 'off', separator: 'none', segmentOptions: { model: { display: 'full', showProvider: true } } };
	for (const accept of [true,false]) {
		const e = new Editor(layout, [], 'en', true);
		screen(e,49);
		e.input('o');
		expect(screen(e,49)).toContain('Cost #2');
		e.input(accept ? ' ' : esc);
		if (accept) e.input('z');
		expect(e.input('\r')).toEqual({ type: 'cancel' });
	}
	const empty = new Editor({ ...baseLayout(), leftSegments: [], rightSegments: [] }, [], 'ru', false);
	screen(empty);
	empty.input('щ');
	expect(screen(empty)).toContain('Нет улучшения');
	empty.input(' ');
	empty.input(esc);
	expect(empty.input('\r')).toEqual({type:'cancel'});
});

test('optimisation cannot apply an obsolete recommendation after crossing a breakpoint', () => {
	const narrow: Layout = { ...baseLayout(), leftSegments: ['model','cost','cost'], rightSegments: [], contextLine: 'off', separator: 'none', segmentOptions: { model: { display: 'full', showProvider: true } } };
	const e = new Editor({ ...baseLayout(), leftSegments:[], rightSegments:[], adaptive:{threshold:90,narrow} }, [], 'en', true);
	screen(e,49); e.input('o');
	expect(screen(e,49)).toContain('Cost #2');
	expect(screen(e,90)).toContain('No improvement');
	e.input(' '); e.input(esc);
	expect(e.input('\r')).toEqual({type:'cancel'});
});

test('tool help returns to the chosen breakpoint without triggering the underlying command', () => {
	const e = new Editor(baseLayout(), [], 'en', true);
	e.input('w'); e.input(right); e.input(down);
	const before = screen(e, 40, 9);
	e.input('?'); e.input(' ');
	expect(screen(e,40,9)).toContain('Below the threshold');
	e.input(esc);
	expect(screen(e,40,9)).toBe(before);
	e.input(esc); expect(e.input('\r')).toEqual({type:'cancel'});
});

test('restore and save-error help describe the real confirmation and return keys', () => {
	const e = new Editor(baseLayout(), [], 'en', true);
	e.input('r'); e.input('?');
	expect(screen(e)).toContain('Space immediately restores');
	e.input(esc); e.input(esc); e.saveFailed('offline'); e.input('?');
	expect(screen(e)).toContain('returns to unsaved edits');
	e.input(esc); expect(screen(e)).toContain('offline');
});

test('narrow threshold has inclusive endpoints, can be removed or cancelled', () => {
	for (const [key,limit] of [[right,240],['\x1b[D',40]] as const) {
		const e = new Editor(baseLayout(), [], 'ru', true);
		e.input('ц');
		for (let i=0;i<250;i++) e.input(key);
		expect(screen(e)).toContain(`${limit} →`);
		e.input(' ');
		const action = e.input('\r');
		expect(action).toMatchObject({type:'apply', layout:{ adaptive:{ threshold:limit, narrow:builtins[1]!.layout } }});
		if (action?.type !== 'apply') throw Error('Expected staged variant');
		const next = new Editor(action.layout, [], 'en', true);
		next.input('w'); next.input('d');
		expect(next.input('\r')).toMatchObject({type:'apply', layout:baseLayout()});
	}
});

test('favourites use preset identity, not layout equality; rename, copy, delete and undo', () => {
	const saved = ['One','Two'].map(name=>({name,layout:baseLayout()}));
	const e = new Editor(baseLayout(), saved, 'en', true, { activePreset:'Two', favorites:['One', 'Orbit'] });
	e.input('*');
	e.input('*');
	e.input('n'); e.input('\x15');
	for (const c of 'New') e.input(c);
	e.input('\r');
	e.input('c'); e.input('\x15');
	for (const c of 'Third') e.input(c);
	e.input('\r');
	e.input('*'); e.input('*'); e.input('d'); e.input(' ');
	e.input('z');
	const result = e.input('\r');
	expect(result).toMatchObject({type:'apply',activePreset:'Two'});
	if (result?.type !== 'apply') throw Error('Expected library edits');
	expect(result.favorites?.slice().sort()).toEqual(['New','Orbit']);
	expect(result.presets.map(p=>p.name)).toEqual(['New','Two','Third']);
});
