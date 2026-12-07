import type { MinecraftItemCatalogueEntry, MinecraftItemCategory } from "../types/gui";

type ItemDefinition = readonly [material: string, label: string];

const ITEM_GROUPS: ReadonlyArray<{
  category: MinecraftItemCategory;
  items: ReadonlyArray<ItemDefinition>;
}> = [
  {
    category: "광물",
    items: [
      ["COAL", "석탄"], ["CHARCOAL", "목탄"], ["RAW_IRON", "철 원석"], ["IRON_INGOT", "철 주괴"],
      ["RAW_GOLD", "금 원석"], ["GOLD_INGOT", "금 주괴"], ["RAW_COPPER", "구리 원석"], ["COPPER_INGOT", "구리 주괴"],
      ["DIAMOND", "다이아몬드"], ["EMERALD", "에메랄드"], ["LAPIS_LAZULI", "청금석"], ["REDSTONE", "레드스톤 가루"],
      ["QUARTZ", "네더 석영"], ["NETHERITE_INGOT", "네더라이트 주괴"], ["NETHERITE_SCRAP", "네더라이트 파편"],
      ["AMETHYST_SHARD", "자수정 조각"], ["IRON_NUGGET", "철 조각"], ["GOLD_NUGGET", "금 조각"]
    ]
  },
  {
    category: "블록",
    items: [
      ["STONE", "돌"], ["COBBLESTONE", "조약돌"], ["DEEPSLATE", "심층암"], ["COBBLED_DEEPSLATE", "심층암 조약돌"],
      ["DIRT", "흙"], ["GRASS_BLOCK", "잔디 블록"], ["SAND", "모래"], ["RED_SAND", "붉은 모래"], ["GRAVEL", "자갈"],
      ["OAK_LOG", "참나무 원목"], ["OAK_PLANKS", "참나무 판자"], ["SPRUCE_PLANKS", "가문비나무 판자"],
      ["BIRCH_PLANKS", "자작나무 판자"], ["GLASS", "유리"], ["WHITE_WOOL", "하얀색 양털"],
      ["CHEST", "상자"], ["BARREL", "통"], ["CRAFTING_TABLE", "제작대"], ["FURNACE", "화로"],
      ["OBSIDIAN", "흑요석"], ["NETHERRACK", "네더랙"], ["GLOWSTONE", "발광석"], ["SEA_LANTERN", "바다 랜턴"],
      ["ENDER_CHEST", "엔더 상자"], ["TNT", "TNT"], ["BOOKSHELF", "책장"], ["BRICKS", "벽돌"],
      ["STONE_BRICKS", "석재 벽돌"], ["SMOOTH_STONE", "매끄러운 돌"], ["OAK_SLAB", "참나무 반 블록"],
      ["OAK_STAIRS", "참나무 계단"], ["LADDER", "사다리"], ["TORCH", "횃불"], ["LANTERN", "랜턴"]
    ]
  },
  {
    category: "도구",
    items: [
      ["WOODEN_PICKAXE", "나무 곡괭이"], ["STONE_PICKAXE", "돌 곡괭이"], ["IRON_PICKAXE", "철 곡괭이"],
      ["GOLDEN_PICKAXE", "금 곡괭이"], ["DIAMOND_PICKAXE", "다이아몬드 곡괭이"], ["NETHERITE_PICKAXE", "네더라이트 곡괭이"],
      ["WOODEN_AXE", "나무 도끼"], ["STONE_AXE", "돌 도끼"], ["IRON_AXE", "철 도끼"],
      ["GOLDEN_AXE", "금 도끼"], ["DIAMOND_AXE", "다이아몬드 도끼"], ["NETHERITE_AXE", "네더라이트 도끼"],
      ["WOODEN_SHOVEL", "나무 삽"], ["STONE_SHOVEL", "돌 삽"], ["IRON_SHOVEL", "철 삽"],
      ["GOLDEN_SHOVEL", "금 삽"], ["DIAMOND_SHOVEL", "다이아몬드 삽"], ["NETHERITE_SHOVEL", "네더라이트 삽"],
      ["WOODEN_HOE", "나무 괭이"], ["STONE_HOE", "돌 괭이"], ["IRON_HOE", "철 괭이"],
      ["GOLDEN_HOE", "금 괭이"], ["DIAMOND_HOE", "다이아몬드 괭이"], ["NETHERITE_HOE", "네더라이트 괭이"],
      ["FISHING_ROD", "낚싯대"], ["SHEARS", "가위"], ["FLINT_AND_STEEL", "부싯돌과 부시"]
    ]
  },
  {
    category: "무기",
    items: [
      ["WOODEN_SWORD", "나무 검"], ["STONE_SWORD", "돌 검"], ["IRON_SWORD", "철 검"],
      ["GOLDEN_SWORD", "금 검"], ["DIAMOND_SWORD", "다이아몬드 검"], ["NETHERITE_SWORD", "네더라이트 검"],
      ["BOW", "활"], ["CROSSBOW", "쇠뇌"], ["TRIDENT", "삼지창"], ["SHIELD", "방패"], ["ARROW", "화살"]
    ]
  },
  {
    category: "방어구",
    items: [
      ["LEATHER_HELMET", "가죽 모자"], ["LEATHER_CHESTPLATE", "가죽 튜닉"], ["LEATHER_LEGGINGS", "가죽 바지"], ["LEATHER_BOOTS", "가죽 장화"],
      ["IRON_HELMET", "철 투구"], ["IRON_CHESTPLATE", "철 흉갑"], ["IRON_LEGGINGS", "철 각반"], ["IRON_BOOTS", "철 부츠"],
      ["DIAMOND_HELMET", "다이아몬드 투구"], ["DIAMOND_CHESTPLATE", "다이아몬드 흉갑"],
      ["DIAMOND_LEGGINGS", "다이아몬드 각반"], ["DIAMOND_BOOTS", "다이아몬드 부츠"],
      ["NETHERITE_HELMET", "네더라이트 투구"], ["NETHERITE_CHESTPLATE", "네더라이트 흉갑"],
      ["NETHERITE_LEGGINGS", "네더라이트 각반"], ["NETHERITE_BOOTS", "네더라이트 부츠"],
      ["CHAINMAIL_CHESTPLATE", "사슬 흉갑"], ["GOLDEN_CHESTPLATE", "금 흉갑"], ["TURTLE_HELMET", "거북 등딱지"], ["ELYTRA", "겉날개"]
    ]
  },
  {
    category: "음식",
    items: [
      ["APPLE", "사과"], ["GOLDEN_APPLE", "황금 사과"], ["ENCHANTED_GOLDEN_APPLE", "마법이 부여된 황금 사과"],
      ["BREAD", "빵"], ["COOKED_BEEF", "스테이크"], ["COOKED_PORKCHOP", "구운 돼지고기"],
      ["COOKED_CHICKEN", "익힌 닭고기"], ["COOKED_MUTTON", "익힌 양고기"], ["COOKED_COD", "익힌 대구"],
      ["COOKED_SALMON", "익힌 연어"], ["CARROT", "당근"], ["POTATO", "감자"], ["BAKED_POTATO", "구운 감자"],
      ["GOLDEN_CARROT", "황금 당근"], ["MELON_SLICE", "수박 조각"], ["PUMPKIN_PIE", "호박 파이"],
      ["COOKIE", "쿠키"], ["CAKE", "케이크"], ["HONEY_BOTTLE", "꿀이 든 병"], ["SWEET_BERRIES", "달콤한 열매"]
    ]
  },
  {
    category: "재료",
    items: [
      ["STICK", "막대기"], ["STRING", "실"], ["LEATHER", "가죽"], ["FEATHER", "깃털"],
      ["PAPER", "종이"], ["BOOK", "책"], ["WRITABLE_BOOK", "책과 깃펜"], ["MAP", "지도"],
      ["COMPASS", "나침반"], ["CLOCK", "시계"], ["BUCKET", "양동이"], ["WATER_BUCKET", "물 양동이"],
      ["LAVA_BUCKET", "용암 양동이"], ["MILK_BUCKET", "우유 양동이"], ["SLIME_BALL", "슬라임 볼"],
      ["BONE", "뼈"], ["GUNPOWDER", "화약"], ["BLAZE_ROD", "블레이즈 막대"], ["ENDER_PEARL", "엔더 진주"],
      ["ENDER_EYE", "엔더의 눈"], ["PRISMARINE_SHARD", "프리즈머린 조각"], ["PHANTOM_MEMBRANE", "팬텀 막"],
      ["NAME_TAG", "이름표"], ["LEAD", "끈"], ["SADDLE", "안장"], ["TOTEM_OF_UNDYING", "불사의 토템"],
      ["FIREWORK_ROCKET", "폭죽 로켓"], ["NETHER_STAR", "네더의 별"], ["EXPERIENCE_BOTTLE", "경험치 병"],
      ["ENCHANTED_BOOK", "마법이 부여된 책"], ["SPYGLASS", "망원경"], ["BLAZE_POWDER", "블레이즈 가루"]
    ]
  },
  {
    category: "레드스톤",
    items: [
      ["REDSTONE_TORCH", "레드스톤 횃불"], ["REPEATER", "레드스톤 중계기"], ["COMPARATOR", "레드스톤 비교기"],
      ["PISTON", "피스톤"], ["STICKY_PISTON", "끈끈이 피스톤"], ["HOPPER", "깔때기"],
      ["DROPPER", "공급기"], ["DISPENSER", "발사기"], ["LEVER", "레버"], ["STONE_BUTTON", "돌 버튼"],
      ["OAK_PRESSURE_PLATE", "참나무 압력판"], ["OBSERVER", "관측기"], ["TARGET", "과녁"],
      ["DAYLIGHT_DETECTOR", "햇빛 감지기"], ["REDSTONE_BLOCK", "레드스톤 블록"], ["REDSTONE_LAMP", "레드스톤 램프"]
    ]
  },
  {
    category: "기타",
    items: [
      ["BARRIER", "방벽"], ["STRUCTURE_VOID", "구조물 공허"], ["KNOWLEDGE_BOOK", "지식의 책"],
      ["ANVIL", "모루"], ["ENCHANTING_TABLE", "마법 부여대"], ["BREWING_STAND", "양조기"],
      ["SMITHING_TABLE", "대장장이 작업대"], ["SMOKER", "훈연기"], ["BLAST_FURNACE", "용광로"],
      ["ENDER_CHEST", "엔더 상자"], ["ENDER_DRAGON_HEAD", "엔더 드래곤 머리"], ["DRAGON_EGG", "드래곤 알"],
      ["SHULKER_BOX", "셜커 상자"], ["BELL", "종"], ["BEACON", "신호기"], ["CONDUIT", "도관"],
      ["HEART_OF_THE_SEA", "바다의 심장"], ["MUSIC_DISC_13", "음반 13"], ["MUSIC_DISC_CAT", "음반 고양이"],
      ["TRIAL_KEY", "시련 열쇠"], ["OMINOUS_TRIAL_KEY", "불길한 시련 열쇠"]
    ]
  }
];

export const DEFAULT_MINECRAFT_ITEMS: MinecraftItemCatalogueEntry[] = ITEM_GROUPS.flatMap(({ category, items }) =>
  items.map(([material, label]) => ({
    material,
    label,
    category,
    renderKind: "sprite" as const,
    modelType: ""
  }))
);

const ITEM_FALLBACK_ICONS: Record<string, string> = {
  DIAMOND: "💎", EMERALD: "💚", IRON_INGOT: "⚙️", GOLD_INGOT: "🪙", COPPER_INGOT: "🟠",
  NETHERITE_INGOT: "⬛", COAL: "⚫", CHARCOAL: "⚫", REDSTONE: "🔴", LAPIS_LAZULI: "🔵",
  QUARTZ: "🤍", AMETHYST_SHARD: "💜", RAW_IRON: "🪨", RAW_GOLD: "🪨", RAW_COPPER: "🪨",
  APPLE: "🍎", GOLDEN_APPLE: "🍏", BREAD: "🍞", COOKED_BEEF: "🥩", COOKED_PORKCHOP: "🥓",
  COOKED_CHICKEN: "🍗", CARROT: "🥕", POTATO: "🥔", BAKED_POTATO: "🥔", COOKIE: "🍪",
  CAKE: "🎂", MELON_SLICE: "🍉", HONEY_BOTTLE: "🍯", SWEET_BERRIES: "🫐",
  STICK: "🪵", STRING: "🧵", LEATHER: "🟫", FEATHER: "🪶", PAPER: "📄", BOOK: "📕",
  MAP: "🗺️", COMPASS: "🧭", CLOCK: "🕒", BUCKET: "🪣", WATER_BUCKET: "🪣", LAVA_BUCKET: "🪣",
  SLIME_BALL: "🟢", BONE: "🦴", GUNPOWDER: "💨", BLAZE_ROD: "🔥", ENDER_PEARL: "🟣",
  ENDER_EYE: "🟢", NETHER_STAR: "⭐", EXPERIENCE_BOTTLE: "🧪", TOTEM_OF_UNDYING: "🧿",
  BOW: "🏹", CROSSBOW: "🏹", TRIDENT: "🔱", SHIELD: "🛡️", ARROW: "➶",
  FISHING_ROD: "🎣", SHEARS: "✂️", FLINT_AND_STEEL: "🔥", ELYTRA: "🪽",
  CRAFTING_TABLE: "🪚", FURNACE: "🔥", CHEST: "📦", BARREL: "🛢️", ENDER_CHEST: "🟪",
  OBSIDIAN: "⬛", GLOWSTONE: "🟨", SEA_LANTERN: "💠", TNT: "🧨", BOOKSHELF: "📚",
  TORCH: "🔦", LANTERN: "🏮", ANVIL: "🔨", ENCHANTING_TABLE: "✨", BREWING_STAND: "🧪",
  BARRIER: "🚫", DRAGON_EGG: "🥚", BEACON: "💠", BELL: "🔔", SPYGLASS: "🔭"
};

export function getMaterialFallbackIcon(material: string, category?: MinecraftItemCategory): string {
  const normalized = material.replace(/^minecraft:/i, "").toUpperCase();
  const exact = ITEM_FALLBACK_ICONS[normalized];
  if (exact) return exact;
  if (/_PICKAXE$|_AXE$|_SHOVEL$|_HOE$/.test(normalized)) return "⛏️";
  if (/_SWORD$|_HELMET$|_CHESTPLATE$|_LEGGINGS$|_BOOTS$/.test(normalized) || normalized.includes("ARMOR")) return "🛡️";
  switch (category) {
    case "광물": return "💎";
    case "블록": return "🧱";
    case "도구": return "⛏️";
    case "무기": return "⚔️";
    case "방어구": return "🛡️";
    case "음식": return "🍖";
    case "재료": return "🧩";
    case "레드스톤": return "🔴";
    default: return "📦";
  }
}
