import {
  createId,
  createSlot,
  GUI_KIND_LABELS,
  type GuiDocument,
  type GuiKind,
  type GuiSlot
} from "../types/gui";

const DEFAULT_ROWS: Record<GuiKind, number> = {
  collection: 6,
  shop: 6,
  crafting: 3,
  storage: 6,
  quest: 6,
  achievement: 6,
  upgrade: 3,
  menu: 3
};

const DEFAULT_TITLES: Record<GuiKind, string> = {
  collection: "아이템 도감",
  shop: "서버 상점",
  crafting: "제작소",
  storage: "개인 창고",
  quest: "퀘스트 목록",
  achievement: "업적 목록",
  upgrade: "강화소",
  menu: "메인 메뉴"
};

export function createDefaultDocument(kind: GuiKind): GuiDocument {
  const now = new Date().toISOString();
  const rows = DEFAULT_ROWS[kind];
  return {
    format: "mgui-server",
    schemaVersion: 4,
    id: createId("gui"),
    name: `새 ${GUI_KIND_LABELS[kind]} 프로젝트`,
    kind,
    title: DEFAULT_TITLES[kind],
    openRequirementJavascriptExpression: "",
    openRequirementPermissions: [],
    openRequirementDeniedPermissions: [],
    rows,
    canvas: {
      width: 256,
      height: 256,
      background: "#252a33",
      showPixelGrid: false,
      showPlayerInventory: true,
      titleFontFamily: "malgun",
      titleBold: true,
      titleShadow: false,
      hiddenSlotIndices: []
    },
    slots: [],
    texts: [],
    designObjects: [],
    customFonts: [],
    createdAt: now,
    updatedAt: now
  };
}

function sampleSlot(
  kind: GuiKind,
  index: number,
  material: string,
  name: string,
  lore: string[],
  actionType: GuiSlot["actionType"] = "none",
  actionValue = "",
  extra: GuiSlot["extra"] = {},
  rows = DEFAULT_ROWS[kind]
): GuiSlot {
  const slot = createSlot(index, kind, rows);
  slot.material = material;
  slot.displayName = name;
  slot.lore = lore;
  slot.actionType = actionType;
  slot.actionValue = actionValue;
  slot.extra = { ...slot.extra, ...extra };
  return slot;
}

/**
 * Small editable example layout for each server GUI category.
 * This is a starter arrangement, not a plugin-specific configuration.
 */
export function createTemplateSlots(kind: GuiKind): GuiSlot[] {
  const rows = DEFAULT_ROWS[kind];
  switch (kind) {
    case "collection":
      return [
        sampleSlot(kind, 10, "minecraft:diamond", "&b다이아몬드", ["&7수집한 아이템", "&e클릭하여 상세 정보 확인"], "send_message", "도감 항목: diamond", { collectionKey: "diamond", collectionCategory: "광물" }),
        sampleSlot(kind, 12, "minecraft:emerald", "&a에메랄드", ["&7수집 진행도를 확인하세요."], "send_message", "도감 항목: emerald", { collectionKey: "emerald", collectionCategory: "광물" }),
        sampleSlot(kind, 14, "minecraft:iron_ingot", "&f철 주괴", ["&7아직 발견하지 못한 아이템"], "send_message", "아직 수집하지 않은 항목입니다.", { collectionKey: "iron_ingot", collectionCategory: "광물" }),
        sampleSlot(kind, 48, "minecraft:arrow", "&f이전 페이지", ["&7이전 도감 페이지"], "previous_page"),
        sampleSlot(kind, 50, "minecraft:arrow", "&f다음 페이지", ["&7다음 도감 페이지"], "next_page")
      ];
    case "shop":
      return [
        sampleSlot(kind, 11, "minecraft:diamond", "&b다이아몬드", ["&7구매 가격: 1,000원", "&e클릭하여 구매"], "buy", "diamond", { price: 1000, currency: "money" }),
        sampleSlot(kind, 13, "minecraft:emerald", "&a에메랄드", ["&7구매 가격: 500원", "&e클릭하여 구매"], "buy", "emerald", { price: 500, currency: "money" }),
        sampleSlot(kind, 15, "minecraft:golden_apple", "&6황금 사과", ["&7구매 가격: 2,500원", "&e클릭하여 구매"], "buy", "golden_apple", { price: 2500, currency: "money" }),
        sampleSlot(kind, 45, "minecraft:arrow", "&f이전 페이지", ["&7이전 상품"], "previous_page"),
        sampleSlot(kind, 49, "minecraft:gold_nugget", "&6잔액 안내", ["&7보유 금액을 표시할 위치"], "none"),
        sampleSlot(kind, 53, "minecraft:arrow", "&f다음 페이지", ["&7다음 상품"], "next_page")
      ];
    case "crafting":
      return [
        sampleSlot(kind, 10, "minecraft:iron_ingot", "&f철 주괴", ["&7재료 슬롯"], "none", "", { recipe: "iron_ingot" }, rows),
        sampleSlot(kind, 11, "minecraft:iron_ingot", "&f철 주괴", ["&7재료 슬롯"], "none", "", { recipe: "iron_ingot" }, rows),
        sampleSlot(kind, 12, "minecraft:stick", "&f막대기", ["&7재료 슬롯"], "none", "", { recipe: "stick" }, rows),
        sampleSlot(kind, 14, "minecraft:iron_sword", "&f철 검", ["&7제작 결과", "&e클릭하여 제작"], "craft", "iron_sword", { recipe: "2x iron_ingot + stick", resultAmount: 1 })
      ];
    case "storage":
      return [
        sampleSlot(kind, 0, "minecraft:chest", "&6창고 안내", ["&7이 영역에 저장 슬롯을 배치하세요."], "none", "", { storagePage: "main" }),
        sampleSlot(kind, 49, "minecraft:arrow", "&f다음 페이지", ["&7창고 페이지 이동"], "next_page", "", { storagePage: "2" })
      ];
    case "quest":
      return [
        sampleSlot(kind, 11, "minecraft:iron_pickaxe", "&e광부의 의뢰", ["&7철 광석 0/32개 채굴", "&a보상: 500원"], "send_message", "퀘스트 상세: miner_01", { questId: "miner_01", progressText: "0/32", reward: "500 money" }),
        sampleSlot(kind, 13, "minecraft:fishing_rod", "&b낚시꾼의 의뢰", ["&7물고기 0/10마리 낚시"], "send_message", "퀘스트 상세: fisher_01", { questId: "fisher_01", progressText: "0/10", reward: "낚싯대" }),
        sampleSlot(kind, 49, "minecraft:book", "&f퀘스트 안내", ["&7퀘스트를 선택해 상세 내용을 확인하세요."])
      ];
    case "achievement":
      return [
        sampleSlot(kind, 11, "minecraft:wooden_pickaxe", "&6첫 채굴", ["&7블록 1개 채굴", "&e진행도: 0/1"], "claim_reward", "first_mine", { targetCount: 1, reward: "100 money" }),
        sampleSlot(kind, 13, "minecraft:diamond", "&b보석 수집가", ["&7다이아몬드 10개 수집", "&e진행도: 0/10"], "claim_reward", "gem_collector", { targetCount: 10, reward: "칭호: 보석 수집가" })
      ];
    case "upgrade":
      return [
        sampleSlot(kind, 11, "minecraft:diamond_sword", "&b강화할 아이템", ["&7강화 대상 슬롯"]),
        sampleSlot(kind, 13, "minecraft:nether_star", "&d강화 실행", ["&7비용: 1,000원", "&7성공 확률: 80%", "&e클릭하여 강화"], "upgrade", "diamond_sword", { price: 1000, currency: "money", successRate: 80, upgradeLevel: 1 }),
        sampleSlot(kind, 22, "minecraft:gold_ingot", "&6강화 재료", ["&7필요 재료를 배치하세요."])
      ];
    case "menu":
      return [
        sampleSlot(kind, 10, "minecraft:compass", "&a워프", ["&7이동할 장소 선택"], "open_gui", "warps", { destinationPage: "warps" }),
        sampleSlot(kind, 12, "minecraft:emerald", "&6상점", ["&7아이템 구매 및 판매"], "open_gui", "shop", { destinationPage: "shop" }),
        sampleSlot(kind, 14, "minecraft:book", "&b도감", ["&7아이템 수집 현황"], "open_gui", "collection", { destinationPage: "collection" }),
        sampleSlot(kind, 16, "minecraft:paper", "&e퀘스트", ["&7진행 중인 퀘스트 확인"], "open_gui", "quests", { destinationPage: "quests" }),
        sampleSlot(kind, 22, "minecraft:barrier", "&c닫기", ["&7메뉴 닫기"], "close_gui")
      ];
  }
}
