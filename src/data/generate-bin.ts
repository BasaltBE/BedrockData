import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import nbt, { type NBT } from "prismarine-nbt";

import { Action } from "../action";

const bundledDataDirectory = resolve(import.meta.dir, "..", "..", "resources", "bedrock-data");

type JsonValue = null | boolean | number | string | JsonValue[] | {
	[key: string]: JsonValue;
};

type BlockType = {
	identifier: string;
	states: string[];
	hashes: number[];
	components: JsonValue;
	tags: string[];
	air: boolean;
	liquid: boolean;
	solid: boolean;
	blastResistance: number;
	brightness: number;
	flameEncouragement: number;
	flammability: number;
	friction: number;
	hardness: number;
	opacity: number;
};

type BlockPermutation = {
	hash: number;
	state: Record<string, JsonValue>;
};

type BlockDrops = {
	tools: string[];
	variants: string[];
	dropSets: JsonValue[];
	blocks: Array<{ identifier: string; dropSetIds: number[] }>;
};

type EntityDrops = {
	variants: string[];
	dropSets: JsonValue[];
	entities: Array<{ identifier: string; dropSetIds: number[] }>;
};

type NbtTag = { type: string; value: any };
type NbtCompound = Record<string, NbtTag>;

function readJson<T>(directory: string, fileName: string): Promise<T> {
	return readFile(resolve(directory, fileName), "utf8").then(
		(value) => JSON.parse(value) as T,
	);
}

function toNbt(value: JsonValue, path: string): NbtTag {
	if (value === null)
		throw new TypeError(`NBT does not support null at '${path}'.`);
	if (typeof value === "boolean") return { type: "byte", value: value ? 1 : 0 };
	if (typeof value === "string") return { type: "string", value };
	if (typeof value === "number") {
		if (!Number.isFinite(value))
			throw new TypeError(`NBT cannot encode a non-finite number at '${path}'.`);
		return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
			? { type: "int", value }
			: { type: "double", value };
	}
	if (Array.isArray(value)) {
		let elementType = "compound";
		const values = new Array<unknown>(value.length);
		for (let index = 0; index < value.length; index++) {
			const element = toNbt(value[index], `${path}[${index}]`);
			if (index === 0) elementType = element.type;
			else if (element.type !== elementType)
				throw new TypeError(`NBT list at '${path}' contains mixed value types.`);
			values[index] = element.value;
		}
		return { type: "list", value: { type: elementType, value: values } };
	}

	const compound: NbtCompound = {};
	for (const [name, element] of Object.entries(value))
		compound[name] = toNbt(element, `${path}.${name}`);
	return { type: "compound", value: compound };
}

class GenerateBinAction extends Action<[], void> {
	constructor(private readonly outputDirectory: string) {
		super("generate-bin");
	}

	async run(): Promise<void> {
		const [
			blockTypes,
			permutations,
			entityTypes,
			itemTypes,
			recipes,
			blockDrops,
			entityLootTables,
			entityDrops,
			experienceDrops,
			blockStates,
			blockTags,
			itemTags,
			blockComponents,
			enchantmentTypes,
			treeTypes,
			soundIdentifiers,
			biomeDefinitions,
			structures,
		] = await Promise.all([
			readJson<BlockType[]>(this.outputDirectory, "block-types.json"),
			readJson<BlockPermutation[]>(this.outputDirectory, "block_permutations.json"),
			readJson<JsonValue>(this.outputDirectory, "entity-types.json"),
			readJson<JsonValue>(this.outputDirectory, "item-types.json"),
			readJson<JsonValue>(this.outputDirectory, "recipes.json"),
			readJson<BlockDrops>(this.outputDirectory, "block-drops.json"),
			readJson<JsonValue>(this.outputDirectory, "entity_drops.json"),
			readJson<EntityDrops>(this.outputDirectory, "entity-drops.json"),
			readJson<JsonValue>(this.outputDirectory, "experience-drops.json"),
			readJson<JsonValue>(this.outputDirectory, "block_states.json"),
			readJson<JsonValue>(this.outputDirectory, "block-tags.json"),
			readJson<JsonValue>(this.outputDirectory, "item-tags.json"),
			readJson<JsonValue>(this.outputDirectory, "block-components.json"),
			readJson<JsonValue>(this.outputDirectory, "enchantment_types.json"),
			readJson<JsonValue>(this.outputDirectory, "tree_types.json"),
			readJson<string[]>(this.outputDirectory, "sound-identifiers.json"),
			readFile(resolve(bundledDataDirectory, "biome-definitions.bin")),
			readFile(resolve(bundledDataDirectory, "structures.nbt")),
		]);

		const typeByHash = new Map<number, string>();
		for (const type of blockTypes) {
			for (const hash of type.hashes) {
				if (!Number.isInteger(hash) || hash < -2147483648 || hash > 2147483647)
					throw new TypeError(`Block type '${type.identifier}' has an invalid hash.`);
				if (typeByHash.has(hash))
					throw new TypeError(`Block hash '${hash}' appears on multiple block types.`);
				typeByHash.set(hash, type.identifier);
			}
		}

		const permutationHashes = new Set<number>();
		for (const permutation of permutations) {
			if (!Number.isInteger(permutation.hash) ||
				permutation.hash < -2147483648 ||
				permutation.hash > 2147483647)
				throw new TypeError("A block permutation has an invalid hash.");
			if (permutationHashes.has(permutation.hash))
				throw new TypeError(`Block hash '${permutation.hash}' appears multiple times.`);
			if (!typeByHash.has(permutation.hash))
				throw new TypeError(`Block hash '${permutation.hash}' has no block type.`);
			permutationHashes.add(permutation.hash);
		}
		if (permutationHashes.size !== typeByHash.size)
			throw new TypeError("Block types and permutations contain different hashes.");

		const typeTags = blockTypes.map((type) => ({
			identifier: { type: "string", value: type.identifier },
			states: { type: "list", value: { type: "string", value: type.states } },
			hashes: { type: "intArray", value: type.hashes },
			components: toNbt(type.components, `${type.identifier}.components`),
			tags: { type: "list", value: { type: "string", value: type.tags } },
			air: { type: "byte", value: type.air ? 1 : 0 },
			liquid: { type: "byte", value: type.liquid ? 1 : 0 },
			solid: { type: "byte", value: type.solid ? 1 : 0 },
			blastResistance: { type: "float", value: type.blastResistance },
			brightness: { type: "int", value: type.brightness },
			flameEncouragement: { type: "int", value: type.flameEncouragement },
			flammability: { type: "int", value: type.flammability },
			friction: { type: "float", value: type.friction },
			hardness: { type: "float", value: type.hardness },
			opacity: { type: "float", value: type.opacity },
		}));
		const permutationTags = permutations.map((permutation) => ({
			hash: { type: "int", value: permutation.hash },
			state: toNbt(permutation.state, `permutation ${permutation.hash}.state`),
		}));
		const document = {
			type: "compound",
			name: "BedrockData",
			value: {
				"block-types": { type: "list", value: { type: "compound", value: typeTags } },
				block_permutations: { type: "list", value: { type: "compound", value: permutationTags } },
				"entity-types": toNbt(entityTypes, "entity-types"),
				"item-types": toNbt(itemTypes, "item-types"),
				recipes: toNbt(recipes, "recipes"),
				"block-drops": { type: "compound", value: {
					tools: { type: "list", value: { type: "string", value: blockDrops.tools } },
					variants: { type: "list", value: { type: "string", value: blockDrops.variants } },
					dropSets: toNbt(blockDrops.dropSets, "block-drops.dropSets"),
					blocks: { type: "list", value: { type: "compound", value: blockDrops.blocks.map((block) => ({
						identifier: { type: "string", value: block.identifier },
						dropSetIds: { type: "intArray", value: block.dropSetIds },
					})) } },
				} },
				entity_drops: toNbt(entityLootTables, "entity_drops"),
				"entity-drops": { type: "compound", value: {
					variants: { type: "list", value: { type: "string", value: entityDrops.variants } },
					dropSets: toNbt(entityDrops.dropSets, "entity-drops.dropSets"),
					entities: { type: "list", value: { type: "compound", value: entityDrops.entities.map((entity) => ({
						identifier: { type: "string", value: entity.identifier },
						dropSetIds: { type: "intArray", value: entity.dropSetIds },
					})) } },
				} },
				"experience-drops": toNbt(experienceDrops, "experience-drops"),
				block_states: toNbt(blockStates, "block_states"),
				"block-tags": toNbt(blockTags, "block-tags"),
				"item-tags": toNbt(itemTags, "item-tags"),
				"block-components": toNbt(blockComponents, "block-components"),
				"enchantment-types": toNbt(enchantmentTypes, "enchantment-types"),
				"tree-types": toNbt(treeTypes, "tree-types"),
				"sound-identifiers": { type: "list", value: { type: "string", value: soundIdentifiers } },
				"biome-definitions": {
					type: "byteArray",
					value: Array.from(biomeDefinitions, (byte) => byte > 127 ? byte - 256 : byte),
				},
				structures: {
					type: "byteArray",
					value: Array.from(structures, (byte) => byte > 127 ? byte - 256 : byte),
				},
			},
		} as NBT;

		await writeFile(
			resolve(this.outputDirectory, "bedrock-data.bin"),
			nbt.writeUncompressed(document, "little"),
		);
	}
}

export { GenerateBinAction };

if (import.meta.main) {
	const outputDirectory =
		process.argv[2] ?? resolve(import.meta.dir, "..", "..", ".temp", "output");
	await new GenerateBinAction(outputDirectory).run();
}
