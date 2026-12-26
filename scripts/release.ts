import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const owner = "narimanisakhanov-creator";

interface ReleaseNotes {
	benefitRu: string;
	benefitEn: string;
	ru: string;
	en: string;
}

function releaseText(input: ReleaseNotes, name: string, version: string, sdk: string, compatible: string) {
	const { benefitRu, benefitEn, ru, en } = input;
	if (![benefitRu, benefitEn].every(text => text.trim() && text.length <= 90 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text))
		|| !ru.trim() || !en.trim()) throw new Error("Expected bilingual benefits (one line, up to 90 characters each) and changes");
	const title = `Statusline Studio v${version} — ${benefitRu.trim()} / ${benefitEn.trim()}`;
	const install = `omp plugin marketplace add https://github.com/${owner}/${name}/releases/latest/download/marketplace.json
omp plugin install ${name}@${name}`;
	const update = `omp plugin marketplace update ${name}
omp plugin upgrade ${name}@${name} --scope user`;
	const files = `\`marketplace.json\`, \`${name}-${version}.tgz\`, \`SHA256SUMS\``;
	const notes = `## Русский

**${benefitRu.trim()}**

Для тех, кто настраивает строку состояния Oh My Pi в терминале.

**Что изменилось**

${ru.trim()}

**Совместимость.** Заявленные версии OMP: ${compatible}. Нужен Git.
- CI: SDK ${sdk} — проверка типов и тесты на Windows, Linux и macOS.
- Новые SDK проверяются отдельно после 72 часов выдержки. Эти проверки не заменяют запуск в терминале.

**Установка последней версии**

\`\`\`sh
${install}
\`\`\`

**Обновление вместо установки**

\`\`\`sh
${update}
\`\`\`

**Первое действие.** В новой сессии OMP открой \`/statusline ru\`. В разделе «Пресеты» выбери Forge стрелками и нажми пробел. В черновике появится Forge. Только Enter в главном окне применит раскладку ко всему профилю.

**Ограничения и файлы.** Нужна интерактивная сессия. Импорт: JSON v1 до 16 КиБ. Файлы: ${files}. Проверь SHA-256 каталога и архива по SHA256SUMS.

## English

**${benefitEn.trim()}**

For anyone arranging the Oh My Pi status line in a terminal.

**What changed**

${en.trim()}

**Compatibility.** Declared OMP versions: ${compatible}. Git required.
- CI: SDK ${sdk} — type checking and tests on Windows, Linux and macOS.
- New SDKs are checked separately after a 72-hour cooldown. These checks do not replace a terminal run.

**Install the latest version**

\`\`\`sh
${install}
\`\`\`

**Update an existing installation instead**

\`\`\`sh
${update}
\`\`\`

**First action.** Open \`/statusline en\` in a new OMP session. In Presets, select Forge with the arrow keys and press Space. The draft now shows Forge. Only Enter in the main editor applies the layout to the entire profile.

**Limits and files.** Interactive sessions only. Import: JSON v1 up to 16 KiB. Files: ${files}. Check the catalog and archive against SHA256SUMS.
`;
	return { title, notes };
}

export function buildRelease(confirmation: string, sha: string, dir: string, input?: ReleaseNotes) {
	const { name, version, description, peerDependencies, devDependencies } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	if (name !== "omp-statusline-studio" || typeof description !== "string" || !description.trim()) {
		throw new Error("Unexpected package identity or missing description");
	}
	if (confirmation !== version || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) {
		throw new Error("Confirm the exact stable package.json version (X.Y.Z)");
	}
	if (!/^[0-9a-f]{40}$/.test(sha) || sha === "0".repeat(40)) throw new Error("Expected a full commit SHA");

	const agent = "@oh-my-pi/pi-coding-agent";
	const text = input && releaseText(input, name, version, devDependencies[agent], peerDependencies[agent].split(" || ").join(", "));
	// Never pack into an existing directory, even for a repeated dry run.
	mkdirSync(dir);
	execFileSync(process.execPath, ["pm", "pack", "--ignore-scripts", "--destination", resolve(dir), "--quiet"], { cwd: root });
	const source = { source: "github", repo: `${owner}/${name}`, ref: `v${version}`, sha };
	const catalog = { name, owner: { name: owner }, plugins: [{ name, description, version, source }] };
	writeFileSync(join(dir, "marketplace.json"), JSON.stringify(catalog, null, 2) + "\n", { flag: "wx" });
	const sums = ["marketplace.json", `${name}-${version}.tgz`].map(file => {
		const hash = new Bun.CryptoHasher("sha256").update(readFileSync(join(dir, file))).digest("hex");
		return `${hash}  ${file}\n`;
	});
	writeFileSync(join(dir, "SHA256SUMS"), sums.join(""), { flag: "wx" });
	if (text) {
		writeFileSync(join(dir, "title.txt"), text.title + "\n", { flag: "wx" });
		writeFileSync(join(dir, "notes.md"), text.notes, { flag: "wx" });
	}
}

if (import.meta.main) {
	const [, , version, sha, dir] = process.argv;
	if (!dir) throw new Error("Usage: bun scripts/release.ts <version> <full-sha> <new-directory>");
	const { BENEFIT_RU: benefitRu = "", BENEFIT_EN: benefitEn = "", NOTES_RU: ru = "", NOTES_EN: en = "" } = process.env;
	const withNotes = process.env.PUBLISH === "true" || benefitRu || benefitEn || ru || en;
	buildRelease(version, sha, dir, withNotes ? { benefitRu, benefitEn, ru, en } : undefined);
}
