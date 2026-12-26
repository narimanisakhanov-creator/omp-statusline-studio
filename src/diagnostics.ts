import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';
import { lookup } from '@oh-my-pi/pi-coding-agent/config/registry';
import { VERSION } from '@oh-my-pi/pi-utils';
import { rolePainterRegistrations } from '@oh-my-pi/pi-tui/term/paint';
import { fields, type Library } from './storage.ts';
import { supportsAdaptive } from './adaptive-runtime.ts';

// Only known field names and capability flags may cross the diagnostics boundary.
export function diagnostics(api: ExtensionAPI, library?: Library) {
	const scope = api.pi.settings;
	const lines = [[`OMP ${VERSION}`, `OMP ${VERSION}`]];
	const missing: string[] = [], overridden: string[] = [];
	const adaptive = supportsAdaptive(api);
	for (const key of fields) {
		const setting = lookup(`statusLine.${key}`);
		if (!setting) { missing.push(key); continue; }
		const origin = setting.provenance(scope);
		if (origin !== 'default' && origin !== 'global') overridden.push(key);
	}
	if (missing.length) lines.push([`Нет полей: ${missing.join(', ')}. Установи совместимую версию OMP из README.`, `Missing fields: ${missing.join(', ')}. Use a supported OMP build listed in README.`]);
	if (overridden.length) lines.push([`Убери временное или проектное переопределение statusLine: ${overridden.join(', ')}.`, `Remove project or runtime overrides for statusLine: ${overridden.join(', ')}.`]);
	if (!missing.length && !overridden.length) lines.push(['Поля профиля доступны без переопределений.', 'Profile fields available without overrides.']);
	const painters = rolePainterRegistrations();
	lines.push(painters.has('seg|omp.status.*') && painters.has('status|omp.status') ? ['Предпросмотр OMP доступен.', 'OMP preview available.'] : ['Нет отрисовщика. Открой интерактивный OMP.', 'No painter. Open interactive OMP.']);
	lines.push(adaptive && !missing.length ? ['W · Переключение по ширине доступно.', 'W · Width switching available.'] : ['Нет API переопределений. Используй обычный пресет.', 'No override API. Use a regular preset.']);
	if (library?.adaptive) lines.push([`Порог: ${library.adaptive.threshold} ячеек.`, `Threshold: ${library.adaptive.threshold} cells.`]);
	if (!lookup('git.enabled')?.get(scope)) lines.push(['Git выключен. Для ветки включи git.enabled.', 'Git disabled. Enable git.enabled for branch readings.']);
	lines.push(['V · Демо и снимок отличаются. F5 обновляет снимок.', 'V · Demo and snapshot differ. F5 refreshes the snapshot.']);
	return lines;
}
