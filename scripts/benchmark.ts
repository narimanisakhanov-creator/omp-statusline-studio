import '@oh-my-pi/pi-coding-agent/ui/styles/status/top';
import { Editor } from '../src/editor.ts';
import { baseLayout } from '../src/model.ts';

// Fixed input: last personal preset, no stored name (legacy library), demo, 110×28.
for (const size of [0, 100]) {
	const saved = Array.from({length:size}, (_, i) => ({ name:`Layout ${i}`, layout:{...baseLayout(), segmentOptions:{ path:{ maxLength:100+i } }} }));
	const current = structuredClone(saved.at(-1)?.layout ?? baseLayout());
	const open = () => new Editor(current, saved, 'en', true);
	const editor = open();
	let up = true;
	for (const [label, operation] of Object.entries({
		open: () => open().render(110,28),
		switch: () => { editor.input((up = !up) ? '\x1b[B' : '\x1b[A'); return editor.render(110,28); },
		redraw: () => editor.render(110,28),
	})) {
		const times = [];
		for (let run = -2; run < 7; run++) {
			const start = performance.now();
			for (let i=0; i<50; i++) operation();
			if (run >= 0) times.push((performance.now()-start)*20);
		}
		console.log(size, label, times.sort((a,b)=>a-b)[3]!.toFixed(1), 'µs');
	}
}
