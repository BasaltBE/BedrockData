import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { Action } from "../action";
import type { ExperienceDrops, ExperienceReward } from "./types/experience-drops";

type EntityFile = {
	"minecraft:entity"?: {
		description?: { identifier?: string };
		components?: Record<string, unknown>;
		component_groups?: Record<string, Record<string, unknown>>;
	};
};

type BlockType = {
	identifier: string;
};

const archiveHeaderSize = 16;
const archiveEntrySize = 256;
const archiveDataOffsetPosition = 248;

async function readArchiveFiles(path: string): Promise<Map<string, Buffer>> {
	const archive = await readFile(path);
	const entries: Array<{ name: string; offset: number; size: number }> = [];

	for (
		let position = archiveHeaderSize;
		position + archiveEntrySize <= archive.length;
		position += archiveEntrySize
	) {
		const nameLength = archive[position];
		if (nameLength === 0 || nameLength > archiveDataOffsetPosition - 1) break;

		const name = archive
			.subarray(position + 1, position + 1 + nameLength)
			.toString("utf8");
		if (!name.endsWith(".json") || name.includes("/") || name.includes("\\"))
			break;

		entries.push({
			name,
			offset: archive.readUInt32LE(position + archiveDataOffsetPosition),
			size: archive.readUInt32LE(position + archiveDataOffsetPosition + 4),
		});
	}

	const dataOffset = archiveHeaderSize + entries.length * archiveEntrySize;
	const files = new Map<string, Buffer>();
	for (const entry of entries) {
		const start = dataOffset + entry.offset;
		const end = start + entry.size;
		if (end > archive.length) throw new Error(`Invalid archive entry: ${entry.name}`);
		files.set(entry.name, archive.subarray(start, end));
	}

	return files;
}

function experienceReward(value: unknown): ExperienceReward | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as ExperienceReward)
		: undefined;
}

class GenerateExperienceDropsAction extends Action<[], void> {
	constructor(
		private readonly serverPath: string,
		private readonly blockExperiencePath: string,
		private readonly outputDirectory: string,
	) {
		super("generate-experience-drops");
	}

	async run(): Promise<void> {
		const entityFiles = await readArchiveFiles(
			resolve(
				this.serverPath,
				"behavior_packs",
				"vanilla",
				"__brarchive",
				"entities.brarchive",
			),
		);
		const entities: ExperienceDrops["entities"] = [];

		for (const contents of entityFiles.values()) {
			const file = JSON.parse(contents.toString("utf8")) as EntityFile;
			const entity = file["minecraft:entity"];
			const identifier = entity?.description?.identifier;
			if (!identifier) continue;

			const component = experienceReward(
				entity.components?.["minecraft:experience_reward"],
			);
			const componentGroups = Object.fromEntries(
				Object.entries(entity.component_groups ?? {}).flatMap(([name, group]) => {
					const reward = experienceReward(
						group["minecraft:experience_reward"],
					);
					return reward ? [[name, reward]] : [];
				}),
			);

			if (!component && Object.keys(componentGroups).length === 0) continue;
			entities.push({
				identifier,
				...(component ? { components: component } : {}),
				...(Object.keys(componentGroups).length > 0 ? { componentGroups } : {}),
			});
		}

		const [blocks, blockExperience] = await Promise.all([
			readFile(resolve(this.outputDirectory, "block-types.json"), "utf8").then(
				(value) => JSON.parse(value) as BlockType[],
			),
			readFile(this.blockExperiencePath, "utf8").then(
				(value) => JSON.parse(value) as ExperienceDrops["blocks"],
			),
		]);
		const blockExperienceById = new Map(
			blockExperience.map((drop) => [drop.identifier, drop] as const),
		);
		const blockDrops: ExperienceDrops["blocks"] = blocks.flatMap(({ identifier }) =>
			blockExperienceById.has(identifier)
				? [blockExperienceById.get(identifier)!]
				: [],
		).sort((left, right) => left.identifier.localeCompare(right.identifier));

		const result: ExperienceDrops = { entities, blocks: blockDrops };
		await writeFile(
			resolve(this.outputDirectory, "experience-drops.json"),
			JSON.stringify(result, null, 2),
		);
	}
}

export { GenerateExperienceDropsAction };
