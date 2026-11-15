type ExperienceReward = Record<string, unknown>;

type EntityExperienceDrop = {
	identifier: string;
	components?: ExperienceReward;
	componentGroups?: Record<string, ExperienceReward>;
};

type BlockExperienceDrop = {
	identifier: string;
	minExperience: number;
	maxExperience: number;
	silkTouchDropsXp?: boolean;
	naturallyGenerated?: boolean;
	requiresPickaxe?: boolean;
};

type ExperienceDrops = {
	entities: EntityExperienceDrop[];
	blocks: BlockExperienceDrop[];
};

export type { ExperienceDrops, ExperienceReward };
