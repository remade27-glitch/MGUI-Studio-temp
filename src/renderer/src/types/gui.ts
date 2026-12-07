export const GUI_KINDS = [
  "collection",
  "shop",
  "crafting",
  "storage",
  "quest",
  "achievement",
  "upgrade",
  "menu"
] as const;

export type GuiKind = (typeof GUI_KINDS)[number];

export const GUI_KIND_LABELS: Record<GuiKind, string> = {
  collection: "아이템 도감",
  shop: "상점",
  crafting: "제작 · 요리",
  storage: "창고 · 백팩",
  quest: "퀘스트",
  achievement: "업적",
  upgrade: "강화",
  menu: "메인 메뉴"
};

export type ActionType =
  | "none"
  | "player_command"
  | "console_command"
  | "custom_actions"
  | "open_gui"
  | "close_gui"
  | "next_page"
  | "previous_page"
  | "send_message"
  | "buy"
  | "sell"
  | "craft"
  | "claim_reward"
  | "upgrade"
  | "refresh_gui"
  | "broadcast_message"
  | "give_money"
  | "take_money"
  | "play_sound"
  | "give_item"
  | "give_experience"
  | "give_potion_effect"
  | "teleport_player"
  | "actionbar_message"
  | "broadcast_world_sound"
  | "show_title"
  | "clear_title"
  | "play_particle"
  | "clear_potion_effect"
  | "set_ephemeral_cooldown";

export const GUI_ITEM_FLAGS = [
  "HIDE_ATTRIBUTES",
  "HIDE_ENCHANTS",
  "HIDE_UNBREAKABLE",
  "HIDE_DESTROYS",
  "HIDE_PLACED_ON",
  "HIDE_POTION_EFFECTS",
  "HIDE_DYE",
  "HIDE_ARMOR_TRIM",
  "HIDE_STORED_ENCHANTS",
  "HIDE_ITEM_NAME"
] as const;

export type GuiItemFlag = (typeof GUI_ITEM_FLAGS)[number];

export type GuiItemRarity = "COMMON" | "UNCOMMON" | "RARE" | "EPIC";
export type GuiLoreAppendMode = "IGNORE" | "OVERRIDE" | "BOTTOM" | "TOP";

/** Minecraft 1.21.4+ custom_model_data component values. */
export interface GuiCustomModelDataComponent {
  strings?: string[];
  floats?: string[];
  flags?: string[];
  colors?: string[];
}

export const GUI_BANNER_DYE_COLORS = [
  "WHITE", "ORANGE", "MAGENTA", "LIGHT_BLUE", "YELLOW", "LIME", "PINK", "GRAY",
  "LIGHT_GRAY", "CYAN", "PURPLE", "BLUE", "BROWN", "GREEN", "RED", "BLACK"
] as const;

export type GuiBannerDyeColor = (typeof GUI_BANNER_DYE_COLORS)[number];

export type GuiClickRequirementSide = "left" | "right" | "shiftLeft" | "shiftRight" | "middle";
export type GuiClickRequirementType =
  | "has_permission"
  | "does_not_have_permission"
  | "has_money"
  | "does_not_have_money"
  | "has_item"
  | "does_not_have_item"
  | "has_exp"
  | "does_not_have_exp"
  | "string_equals"
  | "string_equals_ignorecase"
  | "string_contains"
  | "regex_matches"
  | "compare"
  | "has_ephemeral_cooldown"
  | "does_not_have_ephemeral_cooldown";
export type GuiClickRequirementComparator = "==" | "!=" | ">" | ">=" | "<" | "<=";

export interface GuiClickRequirement {
  type: GuiClickRequirementType;
  /** Permission, item material, or PlaceholderAPI expression. */
  input: string;
  /** Expected string or numeric value for comparison requirements. */
  output: string;
  /** Required amount for money and item requirements. */
  amount: number;
  /** Optional item display name required by item click requirements. */
  itemName?: string;
  itemLore?: string[];
  itemNameContains?: boolean;
  itemNameIgnoreCase?: boolean;
  itemLoreContains?: boolean;
  itemStrict?: boolean;
  /** When true, amount is a player level; otherwise it is total experience points. */
  level?: boolean;
  /** Regular expression used when type is "regex_matches". */
  regex?: string;
  /** Numeric comparator used when type is "compare". */
  comparator: GuiClickRequirementComparator;
  /** Message shown when this click's requirement list is not met. */
  denyMessage: string;
}

export interface SlotExtra {
  /** Shop purchase price (Vault economy). */
  price?: number;
  /** Shop sell reward (Vault economy). */
  sellPrice?: number;
  /** Optional permission required for this item to be visible. */
  viewPermission?: string;
  currency?: string;
  recipe?: string;
  resultAmount?: number;
  collectionKey?: string;
  collectionCategory?: string;
  questId?: string;
  progressText?: string;
  reward?: string;
  targetCount?: number;
  successRate?: number;
  upgradeLevel?: number;
  destinationPage?: string;
  storagePage?: string;
  [key: string]: string | number | boolean | undefined;
}

export interface GuiSlotVariant {
  /** Stable editor identity for this alternate item. */
  id: string;
  /** Material displayed when this variant's view requirements pass. */
  material: string;
  amount: number;
  displayName: string;
  lore: string[];
  /** Custom NBT values for DeluxeMenus (one KEY:VALUE entry per line). */
  nbtStrings?: string[];
  nbtInts?: string[];
  nbtShorts?: string[];
  nbtBytes?: string[];
  /** How editor lore combines with lore already supplied by a custom item. */
  loreAppendMode?: GuiLoreAppendMode;
  /** Modern CustomModelData component values (Minecraft 1.21.4+). */
  modelDataComponent?: GuiCustomModelDataComponent;
  /** Potion effects in POTION;DURATION_TICKS;AMPLIFIER format. */
  potionEffects?: string[];
  /** Light block emission level (DeluxeMenus LIGHT material only, 1-15). */
  lightLevel?: number;
  /** Armor trim material registry key/name (requires trim_pattern too). */
  trimMaterial?: string;
  /** Armor trim pattern registry key/name (requires trim_material too). */
  trimPattern?: string;
  /** Banner or shield base dye color. */
  bannerBaseColor?: GuiBannerDyeColor;
  /** Banner/shield patterns in DYE_COLOR;PATTERN_TYPE format. */
  bannerMeta?: string[];
  /** Enchantments applied to this alternate item (ENCHANTMENT;LEVEL). */
  enchantments?: string[];
  /** Force the glint without adding a visible enchantment (Minecraft 1.20.5+). */
  enchantmentGlintOverride?: boolean;
  /** Tooltip sections hidden for this alternate item. */
  itemFlags?: GuiItemFlag[];
  /** Prevents this alternate item from showing durability damage. */
  unbreakable?: boolean;
  /** Hides the complete item tooltip (Minecraft 1.20.5+). */
  hideTooltip?: boolean;
  /** Minecraft item model namespaced key (1.21.2+), e.g. mypack:diamond_icon. */
  itemModel?: string;
  /** Custom tooltip style namespaced key (Minecraft 1.21.2+). */
  tooltipStyle?: string;
  /** RGB item tint as a six-digit HEX color (exported as DeluxeMenus rgb: R, G, B). */
  rgb?: string;
  /** Vanilla item rarity; affects the item's default name color, not gameplay stats. */
  rarity?: GuiItemRarity;
  /** Legacy numeric CustomModelData ID for older resource packs. */
  customModelData?: number;
  /** Durability damage applied to this alternate item (0 = undamaged). */
  damage?: number;
  /** Conditions that must pass for this alternate item to be shown. */
  viewRequirements: GuiClickRequirement[];
  /** Number of alternate view requirements that must pass; defaults to all. */
  viewRequirementMinimums?: number;
  /** Optional per-variant click action overrides. Unset values inherit the parent slot action. */
  leftClickActionType?: ActionType;
  leftClickActionValue?: string;
  rightClickActionType?: ActionType;
  rightClickActionValue?: string;
  shiftLeftClickActionType?: ActionType;
  shiftLeftClickActionValue?: string;
  shiftRightClickActionType?: ActionType;
  shiftRightClickActionValue?: string;
  middleClickActionType?: ActionType;
  middleClickActionValue?: string;
  /** Per-alternate-item click permission overrides; unset values inherit the base slot. */
  leftClickPermission?: string;
  rightClickPermission?: string;
  shiftLeftClickPermission?: string;
  shiftRightClickPermission?: string;
  middleClickPermission?: string;
  /** Per-alternate-item click requirements; an explicitly empty list disables inherited requirements for that direction. */
  clickRequirements?: Partial<Record<GuiClickRequirementSide, GuiClickRequirement[]>>;
  clickRequirementMinimums?: Partial<Record<GuiClickRequirementSide, number>>;
}

export interface GuiSlot {
  id: string;
  /** Minecraft inventory index. This is independent from x/y. */
  slotIndex: number;
  /** Optional DeluxeMenus multi-slot placement, e.g. 0-8, 17. */
  additionalSlots?: string;
  /** DeluxeMenus item display priority: lower numbers are checked first; 0 is highest. */
  priority?: number;
  /** Pixel position in the 256x256 editor canvas. */
  x: number;
  y: number;
  width: 18;
  height: 18;
  material: string;
  amount: number;
  /** PlaceholderAPI expression that resolves to this item's stack amount. */
  dynamicAmount?: string;
  /** Minecraft item model namespaced key (1.21.2+), e.g. mypack:diamond_icon. */
  itemModel?: string;
  /** Custom tooltip style namespaced key (Minecraft 1.21.2+). */
  tooltipStyle?: string;
  /** RGB item tint as a six-digit HEX color (exported as DeluxeMenus rgb: R, G, B). */
  rgb?: string;
  /** Vanilla item rarity; affects the item's default name color, not gameplay stats. */
  rarity?: GuiItemRarity;
  /** Legacy numeric CustomModelData ID for older resource packs. */
  customModelData?: number;
  /** Durability damage applied to this item (0 = undamaged). */
  damage?: number;
  /** Prevents this item from showing durability damage. */
  unbreakable?: boolean;
  /** Hides vanilla item attributes in the tooltip (DeluxeMenus legacy option). */
  hideAttributes?: boolean;
  /** Hides enchantment details in the tooltip. */
  hideEnchantments?: boolean;
  /** Hides potion/effect details in the tooltip. */
  hideEffects?: boolean;
  /** Hides the unbreakable status line in the tooltip. */
  hideUnbreakable?: boolean;
  /** Hides the complete item tooltip (Minecraft 1.20.5+). */
  hideTooltip?: boolean;
  displayName: string;
  lore: string[];
  /** Custom NBT values for DeluxeMenus (one KEY:VALUE entry per line). */
  nbtStrings?: string[];
  nbtInts?: string[];
  nbtShorts?: string[];
  nbtBytes?: string[];
  /** How editor lore combines with lore already supplied by a custom item. */
  loreAppendMode?: GuiLoreAppendMode;
  /** Modern CustomModelData component values (Minecraft 1.21.4+). */
  modelDataComponent?: GuiCustomModelDataComponent;
  /** Re-resolve placeholders in this item on the menu update interval. */
  updatePlaceholders?: boolean;
  /** Potion effects in POTION;DURATION_TICKS;AMPLIFIER format. */
  potionEffects?: string[];
  /** Light block emission level (DeluxeMenus LIGHT material only, 1-15). */
  lightLevel?: number;
  /** Armor trim material registry key/name (requires trim_pattern too). */
  trimMaterial?: string;
  /** Armor trim pattern registry key/name (requires trim_material too). */
  trimPattern?: string;
  /** Banner or shield base dye color. */
  bannerBaseColor?: GuiBannerDyeColor;
  /** Banner/shield patterns in DYE_COLOR;PATTERN_TYPE format. */
  bannerMeta?: string[];
  /** DeluxeMenus enchantments use Bukkit names with levels, e.g. SHARPNESS;5. */
  enchantments?: string[];
  /** Force the enchanted glint without adding a visible enchantment (1.20.5+). */
  enchantmentGlintOverride?: boolean;
  /** DeluxeMenus item flags hide selected vanilla tooltip sections. */
  itemFlags?: GuiItemFlag[];
  /** Optional DeluxeMenus permission used to control whether this item is visible. */
  viewPermission?: string;
  /** "has" shows the item to players with the permission; "not" shows it to players without it. */
  viewPermissionMode?: "has" | "not";
  /** Additional DeluxeMenus conditions that control whether this item is visible. */
  viewRequirements?: GuiClickRequirement[];
  /** Number of additional view requirements that must pass; defaults to all. */
  viewRequirementMinimums?: number;
  /** Conditional alternate items shown in this slot before the base item fallback. */
  alternateItems?: GuiSlotVariant[];
  /** Optional permissions required for each click type on this item. */
  leftClickPermission?: string;
  rightClickPermission?: string;
  shiftLeftClickPermission?: string;
  shiftRightClickPermission?: string;
  middleClickPermission?: string;
  /** Optional DeluxeMenus conditions for each supported click direction. */
  clickRequirements?: Partial<Record<GuiClickRequirementSide, GuiClickRequirement[]>>;
  /** Minimum number of custom click requirements that must pass; defaults to all. */
  clickRequirementMinimums?: Partial<Record<GuiClickRequirementSide, number>>;
  /** Independent DeluxeMenus-compatible click actions. Legacy actionType remains for older projects. */
  leftClickActionType?: ActionType;
  leftClickActionValue?: string;
  rightClickActionType?: ActionType;
  rightClickActionValue?: string;
  shiftLeftClickActionType?: ActionType;
  shiftLeftClickActionValue?: string;
  shiftRightClickActionType?: ActionType;
  shiftRightClickActionValue?: string;
  middleClickActionType?: ActionType;
  middleClickActionValue?: string;
  actionType: ActionType;
  actionValue: string;
  extra: SlotExtra;
}

export type BuiltInGuiFontFamily = "minecraft" | "malgun" | "segoe" | "arial" | "gulim" | "consolas";
export type GuiFontFamily = BuiltInGuiFontFamily | `custom:${string}`;
export type GuiVerticalAlign = "top" | "middle" | "bottom";

/** User imported font bytes are embedded in the project JSON for portability. */
export interface GuiCustomFont {
  id: string;
  name: string;
  fileName: string;
  mimeType: "font/ttf" | "font/otf" | "font/woff" | "font/woff2";
  dataUrl: string;
  sizeBytes: number;
}

export function getCustomFontFamilyName(id: string): string {
  return `MGUIFont_${id.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

export function getGuiFontOptions(customFonts: GuiCustomFont[] = []): Array<{ value: GuiFontFamily; label: string; description: string }> {
  return [
    ...GUI_FONT_OPTIONS,
    ...customFonts.map((font) => ({
      value: `custom:${font.id}` as GuiFontFamily,
      label: `${font.name} (사용자 글꼴)`,
      description: `${font.fileName} · 프로젝트에 글꼴 파일 포함`
    }))
  ];
}

export const GUI_FONT_OPTIONS: Array<{ value: GuiFontFamily; label: string; description: string }> = [
  { value: "malgun", label: "맑은 고딕 (추천 · 한글 선명)", description: "Windows 기본 한글 글꼴. 한글 메뉴에 권장합니다." },
  { value: "minecraft", label: "Minecraft 스타일 (유사 글꼴)", description: "Minecraft 느낌의 고정폭 글꼴 스택. 정확한 게임 폰트와 동일하지는 않습니다." },
  { value: "segoe", label: "Segoe UI", description: "깔끔한 Windows UI 글꼴" },
  { value: "arial", label: "Arial", description: "영문과 숫자에 적합한 기본 글꼴" },
  { value: "gulim", label: "굴림", description: "Windows 한글 글꼴" },
  { value: "consolas", label: "Consolas (코드형)", description: "영문·숫자 고정폭 글꼴. 한글은 대체 글꼴을 사용합니다." }
];

export interface GuiDesignObjectBase {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  locked: boolean;
}

/** Text is a first-class design layer, not a separate always-on-top overlay. */
export interface GuiTextElement extends GuiDesignObjectBase {
  kind: "text";
  text: string;
  fontSize: number;
  fontFamily: GuiFontFamily;
  color: string;
  bold: boolean;
  shadow: boolean;
  align: 'left' | 'center' | 'right';
  verticalAlign: GuiVerticalAlign;
}

export interface GuiHeaderObject extends GuiDesignObjectBase {
  kind: "header";
  text: string;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  fontSize: number;
  fontFamily: GuiFontFamily;
  bold: boolean;
  shadow: boolean;
  align: "left" | "center" | "right";
  verticalAlign: GuiVerticalAlign;
}

export interface GuiMergedFieldObject extends GuiDesignObjectBase {
  kind: "merged-field";
  label: string;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  fontSize: number;
  fontFamily: GuiFontFamily;
  bold: boolean;
  shadow: boolean;
  verticalAlign: GuiVerticalAlign;
  opacity: number;
  slotIndices: number[];
}

export type GuiButtonStyle = "minecraft" | "flat" | "outline";
export type GuiButtonVisualState = "normal" | "disabled";

export interface GuiButtonObject extends GuiDesignObjectBase {
  kind: "button";
  buttonStyle: GuiButtonStyle;
  visualState: GuiButtonVisualState;
  label: string;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  fontSize: number;
  fontFamily: GuiFontFamily;
  bold: boolean;
  shadow: boolean;
  align: "left" | "center" | "right";
  verticalAlign: GuiVerticalAlign;
  /** Independent click actions; legacy actionType remains for older projects. */
  leftClickActionType?: ActionType;
  leftClickActionValue?: string;
  rightClickActionType?: ActionType;
  rightClickActionValue?: string;
  shiftLeftClickActionType?: ActionType;
  shiftLeftClickActionValue?: string;
  shiftRightClickActionType?: ActionType;
  shiftRightClickActionValue?: string;
  middleClickActionType?: ActionType;
  middleClickActionValue?: string;
  /** Optional permissions required for each button click direction. */
  leftClickPermission?: string;
  rightClickPermission?: string;
  shiftLeftClickPermission?: string;
  shiftRightClickPermission?: string;
  middleClickPermission?: string;
  /** Optional click requirements owned by this button. */
  clickRequirements?: Partial<Record<GuiClickRequirementSide, GuiClickRequirement[]>>;
  clickRequirementMinimums?: Partial<Record<GuiClickRequirementSide, number>>;
  actionType: ActionType;
  actionValue: string;
  slotIndices: number[];
}

export interface GuiImageObject extends GuiDesignObjectBase {
  kind: "image";
  fileName: string;
  dataUrl: string;
  opacity: number;
}

/** Non-inventory visual objects. ItemSlot remains represented by GuiSlot. */
export type GuiDesignObject = GuiHeaderObject | GuiMergedFieldObject | GuiButtonObject | GuiImageObject | GuiTextElement;

export interface GuiDocument {
  format: "mgui-server";
  schemaVersion: 1 | 2 | 3 | 4;
  id: string;
  name: string;
  kind: GuiKind;
  title: string;
  /** Optional permission required to open this entire DeluxeMenus GUI. */
  openPermission?: string;
  /** Item required in the player inventory to open this GUI. */
  openRequirementItemMaterial?: string;
  /** When true, pass only if the player does not have the configured item. */
  openRequirementItemNot?: boolean;
  /** Minimum amount of the required item. */
  openRequirementItemAmount?: number;
  /** Optional legacy item durability/data value required by the GUI-open item check. */
  openRequirementItemData?: number;
  /** Optional CustomModelData value required by the GUI-open item check. */
  openRequirementItemModelData?: number;
  /** Optional exact or partial display name required on the GUI-open item. */
  openRequirementItemName?: string;
  /** Optional lore lines required on the GUI-open item. */
  openRequirementItemLore?: string[];
  openRequirementItemNameContains?: boolean;
  openRequirementItemNameIgnoreCase?: boolean;
  openRequirementItemLoreContains?: boolean;
  /** Only match items without custom model data, display name, or lore. */
  openRequirementItemStrict?: boolean;
  /** Also search player armor slots when checking the required item. */
  openRequirementItemArmor?: boolean;
  /** Also search player offhand when checking the required item. */
  openRequirementItemOffhand?: boolean;
  /** Minimum Vault balance required to open this GUI. */
  openRequirementMoneyAmount?: number;
  /** Optional PlaceholderAPI value used instead of a fixed Vault balance amount. */
  openRequirementMoneyPlaceholder?: string;
  /** When true, pass only if the player's balance is below the configured amount. */
  openRequirementMoneyNot?: boolean;
  /** Minimum experience points or levels required to open this GUI. */
  openRequirementExpAmount?: number;
  /** When true, pass only if the player's experience is below the configured amount. */
  openRequirementExpNot?: boolean;
  /** When true, the experience requirement checks levels instead of points. */
  openRequirementExpLevel?: boolean;
  /** Persistent metadata key required to open this GUI (DeluxeMenus 1.14+). */
  openRequirementMetaKey?: string;
  /** When true, pass only if the configured persistent metadata does not match. */
  openRequirementMetaNot?: boolean;
  /** Data type used to compare the required persistent metadata value. */
  openRequirementMetaType?: "STRING" | "DOUBLE" | "LONG" | "INTEGER";
  /** Expected persistent metadata value required to open this GUI. */
  openRequirementMetaValue?: string;
  /** World name for the GUI open proximity requirement. */
  openRequirementNearWorld?: string;
  /** X coordinate for the GUI open proximity requirement. */
  openRequirementNearX?: number;
  /** Y coordinate for the GUI open proximity requirement. */
  openRequirementNearY?: number;
  /** Z coordinate for the GUI open proximity requirement. */
  openRequirementNearZ?: number;
  /** Maximum distance from the configured location to open this GUI. */
  openRequirementNearDistance?: number;
  /** When true, pass only if the player is outside the configured proximity radius. */
  openRequirementNearNot?: boolean;
  /** JavaScript expression that must return true to allow this GUI to open. */
  openRequirementJavascriptExpression?: string;
  /** List of permissions checked when opening this GUI. */
  openRequirementPermissions?: string[];
  /** Minimum number of listed permissions required; omitted means all. */
  openRequirementPermissionMinimum?: number;
  /** Permissions that block this GUI from opening when the player has them. */
  openRequirementDeniedPermissions?: string[];
  /** PlaceholderAPI value that must match to open this GUI. */
  openRequirementPlaceholderInput?: string;
  /** Expected value for the GUI open placeholder requirement. */
  openRequirementPlaceholderOutput?: string;
  /** Compare the placeholder result without case sensitivity. */
  openRequirementPlaceholderIgnoreCase?: boolean;
  /** Check whether the placeholder result contains the expected value. */
  openRequirementPlaceholderContains?: boolean;
  openRequirementPlaceholderNotContains?: boolean;
  /** Require the placeholder result to differ from the expected string. */
  openRequirementPlaceholderNotEquals?: boolean;
  /** Java regular expression used to validate the placeholder result when configured. */
  openRequirementPlaceholderRegex?: string;
  /** Pass when the GUI-open placeholder does not match the configured Java regex. */
  openRequirementPlaceholderRegexNotMatches?: boolean;
  /** Minimum and maximum character count for the GUI-open placeholder result. */
  openRequirementPlaceholderMinLength?: number;
  openRequirementPlaceholderMaxLength?: number;
  /** Java object type required for the GUI-open placeholder result. */
  openRequirementPlaceholderObjectType?: "INT" | "DOUBLE" | "PLAYER" | "UUID";
  /** Numeric comparison applied to the GUI-open placeholder result. */
  openRequirementPlaceholderComparator?: ">" | ">=" | "==" | "!=" | "<=" | "<";
  /** Message shown when GUI open requirements are not met. */
  openRequirementDenyMessage?: string;
  /** Additional actions executed when the GUI-open requirement list fails. */
  openRequirementDenyCommands?: string[];
  /** Per-requirement failure actions in "requirementKey|[action]" format. */
  openRequirementPerRuleDenyCommands?: string[];
  /** Actions executed when the GUI-open requirement list succeeds. */
  openRequirementSuccessCommands?: string[];
  /** Per-requirement success actions in "requirementKey|[action]" format. */
  openRequirementPerRuleSuccessCommands?: string[];
  /** Minimum number of configured GUI-open requirements that must pass. */
  openRequirementMinimum?: number;
  /** Stop checking remaining optional GUI-open requirements once the minimum is met. */
  openRequirementStopAtSuccess?: boolean;
  /** Additional aliases accepted by DeluxeMenus open_command. */
  openCommandAliases?: string[];
  /** Positional argument placeholder names for the DeluxeMenus command. */
  args?: string[];
  /** Optional regular-expression validation for individual command arguments. */
  argumentRegexes?: Record<string, string>;
  /** Explicit allowed values for individual command arguments. */
  argumentAllowedValues?: Record<string, string[]>;
  /** Message sent when a command argument is not in its allowed-value list. */
  argumentAllowedValuesDenyMessage?: string;
  /** Java object type validation for individual command arguments. */
  argumentObjectTypes?: Record<string, "int" | "double" | "uuid" | "player">;
  /** Message sent when a command argument cannot be parsed as its configured object type. */
  argumentObjectDenyMessage?: string;
  /** Optional minimum/maximum character counts for individual command arguments. */
  argumentLengthRules?: Record<string, { min?: number; max?: number }>;
  /** Optional numeric minimum/maximum values for individual command arguments. */
  argumentNumberRules?: Record<string, { min?: number; max?: number }>;
  /** Message sent when a command argument fails its numeric range validation. */
  argumentNumberDenyMessage?: string;
  /** Message sent when a command argument fails its length validation. */
  argumentLengthDenyMessage?: string;
  /** Message sent when a command argument fails its regex validation. */
  argumentRegexDenyMessage?: string;
  /** Message displayed when required command arguments are missing. */
  argsUsageMessage?: string;
  /** Allow PlaceholderAPI placeholders inside arguments; disabled by default for security. */
  argumentsSupportPlaceholders?: boolean;
  /** Revert the placeholder/argument parsing order changed in DeluxeMenus 1.14.1. */
  parsePlaceholdersAfterArguments?: boolean;
  /** Whether DeluxeMenus should register these commands with the server. */
  registerCommand?: boolean;
  /** Allow players with the DeluxeMenus bypass permission to ignore open requirements. */
  bypassOpenRequirements?: boolean;
  /** Placeholder refresh interval in seconds for items marked update: true. */
  updateInterval?: number;
  /** Re-evaluate item view requirements and refresh the open menu periodically. */
  refresh?: boolean;
  /** Menu refresh interval in seconds. */
  refreshInterval?: number;
  /** Commands run once when this menu opens (DeluxeMenus action lines). */
  openCommands?: string[];
  /** Commands run when this menu closes through a DeluxeMenus [close] action. */
  closeCommands?: string[];
  rows: number;
  canvas: {
    width: 256;
    height: 256;
    background: string;
    showPixelGrid: boolean;
    showPlayerInventory: boolean;
    titleFontFamily: GuiFontFamily;
    titleBold: boolean;
    titleShadow: boolean;
    /** Inventory cells hidden only in the visual editor; their game slot indices remain intact. */
    hiddenSlotIndices: number[];
  };
  slots: GuiSlot[];
  /** Deprecated compatibility field. New text objects are stored in designObjects. */
  texts: GuiTextElement[];
  /** Ordered visual layer stack: header, merged field, button, text and image. */
  designObjects: GuiDesignObject[];
  customFonts: GuiCustomFont[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveJsonResult {
  canceled: boolean;
  filePath?: string;
  error?: string;
}

export interface OpenJsonResult {
  canceled: boolean;
  fileName?: string;
  content?: string;
  error?: string;
}

export type MinecraftItemCategory = "광물" | "블록" | "도구" | "무기" | "방어구" | "음식" | "재료" | "레드스톤" | "기타";
export type MinecraftItemRenderKind = "sprite" | "model-texture" | "tinted-sprite" | "special" | "missing";

export interface MinecraftItemCatalogueEntry {
  material: string;
  label: string;
  category: MinecraftItemCategory;
  renderKind: MinecraftItemRenderKind;
  modelType: string;
}

export interface MinecraftItemTextureResult {
  material: string;
  layers: string[];
  renderKind: MinecraftItemRenderKind;
  modelType: string;
  note?: string;
}

export interface LoadItemCatalogueResult {
  canceled: boolean;
  error?: string;
  version?: string;
  revision?: number;
  catalogue?: MinecraftItemCatalogueEntry[];
}

export interface LoadGuiTexturesResult {
  error?: string;
  stale?: boolean;
  revision?: number;
  textures?: {
    chest: { dataUrl: string; width: number; height: number; path: string } | null;
    slot: { dataUrl: string; width: number; height: number; path: string } | null;
  };
}

export interface LoadItemTexturesResult {
  error?: string;
  stale?: boolean;
  items?: MinecraftItemTextureResult[];
}

export interface MguiElectronApi {
  saveJson: (request: { suggestedName: string; content: string }) => Promise<SaveJsonResult>;
  openJson: () => Promise<OpenJsonResult>;
  /** Optional: loads a complete version-specific item registry from a selected local vanilla client JAR. */
  loadItemCatalogue: () => Promise<LoadItemCatalogueResult>;
  /** Optional: requests a small batch of item textures from the cached JAR index. */
  getItemTextures: (materials: string[], revision: number) => Promise<LoadItemTexturesResult>;
  getGuiTextures: (revision: number) => Promise<LoadGuiTexturesResult>;
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * When the player inventory preview is hidden, retain only a tiny lower
 * frame strip: a compact 7px lower frame strip.
 * The label and all player slots remain hidden.
 */
export const COMPACT_GUI_FOOTER_HEIGHT = 7;

export function defaultSlotPosition(slotIndex: number, rows = 6, showPlayerInventory = true): { x: number; y: number } {
  const safeRows = Math.max(1, Math.min(6, Math.trunc(rows)));
  const row = Math.floor(slotIndex / 9);
  const containerSectionHeight = safeRows * 18 + 17;
  const frameHeight = showPlayerInventory
    ? 114 + safeRows * 18
    : containerSectionHeight + COMPACT_GUI_FOOTER_HEIGHT;
  const frameY = Math.round((256 - frameHeight) / 2);
  return { x: 47 + (slotIndex % 9) * 18, y: frameY + 17 + row * 18 };
}

export function createTextElement(x = 48, y = 196): GuiTextElement {
  const fontSize = 9;
  const minWidth = fontSize;
  const minHeight = Math.ceil(fontSize * 1.35);
  const safeX = Math.max(0, Math.min(256 - minWidth, Math.round(x)));
  const safeY = Math.max(0, Math.min(256 - minHeight, Math.round(y)));
  const width = Math.max(minWidth, Math.min(160, 256 - safeX));
  const height = Math.max(minHeight, Math.min(48, 256 - safeY));
  return { id: createId('text'), kind: "text", name: "텍스트", text: '새 텍스트', x: safeX, y: safeY, width, height, fontSize, fontFamily: "malgun", color: '#ffffff', bold: true, shadow: false, align: 'left', verticalAlign: "top", visible: true, locked: false };
}


export function createDesignObject(kind: "header", x?: number, y?: number, width?: number, height?: number): GuiHeaderObject;
export function createDesignObject(kind: "merged-field", x?: number, y?: number, width?: number, height?: number): GuiMergedFieldObject;
export function createDesignObject(kind: "button", x?: number, y?: number, width?: number, height?: number): GuiButtonObject;
export function createDesignObject(kind: "image", x?: number, y?: number, width?: number, height?: number): GuiImageObject;
export function createDesignObject(kind: "text", x?: number, y?: number, width?: number, height?: number): GuiTextElement;
export function createDesignObject(kind: GuiDesignObject["kind"], x = 40, y = 36, width = 72, height = 22): GuiDesignObject {
  const base: GuiDesignObjectBase = {
    id: createId(kind), name: kind === "header" ? "헤더" : kind === "merged-field" ? "병합 영역" : kind === "button" ? "버튼" : kind === "image" ? "이미지" : "텍스트",
    x: Math.max(0, Math.min(256 - width, Math.round(x))),
    y: Math.max(0, Math.min(256 - height, Math.round(y))),
    width: Math.max(8, Math.min(256, Math.round(width))),
    height: Math.max(8, Math.min(256, Math.round(height))),
    visible: true,
    locked: false
  };
  if (kind === "header") return { ...base, kind, text: "메뉴 제목", backgroundColor: "#c6c6c6", borderColor: "#373737", textColor: "#404040", fontSize: 9, fontFamily: "malgun", bold: true, shadow: false, align: "center", verticalAlign: "middle" };
  if (kind === "merged-field") return { ...base, kind, label: "병합 영역", backgroundColor: "#5c7896", borderColor: "#9fc7ed", textColor: "#ffffff", fontSize: 8, fontFamily: "malgun", bold: true, shadow: false, verticalAlign: "middle", opacity: 0.28, slotIndices: [] };
  if (kind === "button") return { ...base, kind, buttonStyle: "minecraft", visualState: "normal", label: "새 버튼", backgroundColor: "#d8c18a", borderColor: "#51452e", textColor: "#28231a", fontSize: 9, fontFamily: "malgun", bold: true, shadow: false, align: "center", verticalAlign: "middle", actionType: "none", actionValue: "", slotIndices: [] };
  if (kind === "image") return { ...base, kind: "image", fileName: "image.png", dataUrl: "", opacity: 1 };
  return { ...base, kind: "text", text: "새 텍스트", fontSize: 9, fontFamily: "malgun", color: "#ffffff", bold: true, shadow: false, align: "left", verticalAlign: "top" };
}

export function createSlot(slotIndex: number, kind: GuiKind, rows = 6, showPlayerInventory = true): GuiSlot {
  const position = defaultSlotPosition(slotIndex, rows, showPlayerInventory);
  const extra: SlotExtra = {};

  if (kind === "shop") {
    extra.price = 100;
    extra.sellPrice = 0;
    extra.currency = "money";
  } else if (kind === "crafting") {
    extra.recipe = "";
    extra.resultAmount = 1;
  } else if (kind === "collection") {
    extra.collectionKey = "";
    extra.collectionCategory = "기본";
  } else if (kind === "quest") {
    extra.questId = "";
    extra.progressText = "0/1";
    extra.reward = "";
  } else if (kind === "achievement") {
    extra.targetCount = 1;
    extra.reward = "";
  } else if (kind === "upgrade") {
    extra.price = 100;
    extra.currency = "money";
    extra.successRate = 100;
    extra.upgradeLevel = 1;
  } else if (kind === "menu") {
    extra.destinationPage = "";
  }

  return {
    id: createId("slot"),
    slotIndex,
    x: position.x,
    y: position.y,
    width: 18,
    height: 18,
    material: "minecraft:stone",
    amount: 1,
    displayName: "",
    lore: [],
    actionType: "none",
    actionValue: "",
    extra
  };
}

export function isGuiFontFamily(value: unknown, customFonts: GuiCustomFont[] = []): value is GuiFontFamily {
  if (value === "minecraft" || value === "malgun" || value === "segoe" || value === "arial" || value === "gulim" || value === "consolas") return true;
  if (typeof value !== "string" || !value.startsWith("custom:")) return false;
  const id = value.slice("custom:".length);
  return customFonts.some((font) => font.id === id);
}

function normalizeVerticalAlign(value: unknown, fallback: GuiVerticalAlign = "top"): GuiVerticalAlign {
  return value === "middle" || value === "bottom" || value === "top" ? value : fallback;
}

function normalizeGuiCustomModelDataComponent(value: unknown): GuiCustomModelDataComponent | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;

  const strings = Array.isArray(raw.strings)
    ? raw.strings.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).slice(0, 20)
    : [];
  const floats = Array.isArray(raw.floats)
    ? raw.floats
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0 && Number.isFinite(Number(entry)))
        .slice(0, 20)
    : [];
  const flags = Array.isArray(raw.flags)
    ? raw.flags
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry === "true" || entry === "false")
        .slice(0, 20)
    : [];
  const colors = Array.isArray(raw.colors)
    ? raw.colors
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => {
          const channels = entry.split(",").map((part) => part.trim());
          if (channels.length !== 3 || channels.some((part) => part.length === 0)) return null;
          const numbers = channels.map(Number);
          return numbers.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)
            ? numbers.join(", ")
            : null;
        })
        .filter((entry): entry is string => entry !== null)
        .slice(0, 20)
    : [];

  if (strings.length + floats.length + flags.length + colors.length === 0) return undefined;
  return { strings, floats, flags, colors };
}

function normalizeGuiClickRequirementMinimums(value: unknown): GuiSlot["clickRequirementMinimums"] {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const sides: GuiClickRequirementSide[] = ["left", "right", "shiftLeft", "shiftRight", "middle"];
  const normalized: NonNullable<GuiSlot["clickRequirementMinimums"]> = {};
  for (const side of sides) {
    const amount = Number(raw[side]);
    if (Number.isFinite(amount) && Number.isInteger(amount) && amount >= 1 && amount <= 10) {
      normalized[side] = amount;
    }
  }
  return normalized;
}

function normalizeGuiViewRequirements(value: unknown): GuiClickRequirement[] {
  const normalized = normalizeGuiClickRequirements({ left: value })?.left ?? [];
  return normalized
    .filter((requirement) =>
      requirement.type !== "has_ephemeral_cooldown" &&
      requirement.type !== "does_not_have_ephemeral_cooldown"
    )
    .slice(0, 10);
}

function normalizeGuiClickRequirements(value: unknown): GuiSlot["clickRequirements"] {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const sides: GuiClickRequirementSide[] = ["left", "right", "shiftLeft", "shiftRight", "middle"];
  const types: GuiClickRequirementType[] = ["has_permission", "does_not_have_permission", "has_money", "does_not_have_money", "has_item", "does_not_have_item", "has_exp", "does_not_have_exp", "string_equals", "string_equals_ignorecase", "string_contains", "compare", "has_ephemeral_cooldown", "does_not_have_ephemeral_cooldown"];
  const comparators: GuiClickRequirementComparator[] = ["==", "!=", ">", ">=", "<", "<="];
  const normalized: NonNullable<GuiSlot["clickRequirements"]> = {};
  for (const side of sides) {
    const candidate = raw[side];
    const entries = Array.isArray(candidate) ? candidate : candidate && typeof candidate === "object" ? [candidate] : [];
    const sideRequirements: GuiClickRequirement[] = [];
    for (const entry of entries.slice(0, 10)) {
      if (!entry || typeof entry !== "object") continue;
      const requirement = entry as Record<string, unknown>;
      if (!types.includes(requirement.type as GuiClickRequirementType)) continue;
      const comparator = comparators.includes(requirement.comparator as GuiClickRequirementComparator)
        ? requirement.comparator as GuiClickRequirementComparator : ">=";
      const amountValue = Number(requirement.amount);
      sideRequirements.push({
        type: requirement.type as GuiClickRequirementType,
        input: typeof requirement.input === "string" ? requirement.input.slice(0, 256) : "",
        output: typeof requirement.output === "string" ? requirement.output.slice(0, 256) : "",
        amount: Number.isFinite(amountValue) ? Math.max(0, Math.min(1_000_000_000, amountValue)) : 1,
        itemName: typeof requirement.itemName === "string" ? requirement.itemName.slice(0, 256) : "",
        itemLore: Array.isArray(requirement.itemLore) ? requirement.itemLore.filter((line): line is string => typeof line === "string").slice(0, 32).map((line) => line.slice(0, 256)) : [],
        itemNameContains: requirement.itemNameContains === true,
        itemNameIgnoreCase: requirement.itemNameIgnoreCase === true,
        itemLoreContains: requirement.itemLoreContains === true,
        itemStrict: requirement.itemStrict === true,
        level: requirement.level === true,
        comparator,
        denyMessage: typeof requirement.denyMessage === "string" ? requirement.denyMessage.slice(0, 256) : ""
      });
    }
    if (sideRequirements.length > 0) normalized[side] = sideRequirements;
  }
  return normalized;
}

export function validateGuiDocument(value: unknown): GuiDocument {
  if (!value || typeof value !== "object") {
    throw new Error("JSON 프로젝트 형식이 올바르지 않습니다.");
  }

  const data = value as Partial<GuiDocument>;
  if (data.format !== "mgui-server" || (data.schemaVersion !== 1 && data.schemaVersion !== 2 && data.schemaVersion !== 3 && data.schemaVersion !== 4)) {
    throw new Error("지원하지 않는 MGUI 서버 프로젝트 형식입니다.");
  }
  if (!data.id || !data.name || !data.kind || !GUI_KINDS.includes(data.kind)) {
    throw new Error("프로젝트 기본 정보가 누락되었거나 올바르지 않습니다.");
  }
  if (!Array.isArray(data.slots) || data.slots.length > 54) {
    throw new Error("슬롯 데이터가 올바르지 않습니다. 슬롯은 최대 54개까지 지원합니다.");
  }

  const ids = new Set<string>();
  const indices = new Set<number>();
  for (const rawSlot of data.slots) {
    if (!rawSlot || typeof rawSlot !== "object") throw new Error("잘못된 슬롯 데이터가 있습니다.");
    const slot = rawSlot as GuiSlot;
    if (
      typeof slot.id !== "string" ||
      !Number.isInteger(slot.slotIndex) || slot.slotIndex < 0 || slot.slotIndex > 53 ||
      !Number.isFinite(slot.x) || slot.x < 0 || slot.x > 238 ||
      !Number.isFinite(slot.y) || slot.y < 0 || slot.y > 238 ||
      typeof slot.material !== "string" ||
      !Number.isFinite(slot.amount)
    ) {
      throw new Error("슬롯 번호, 좌표 또는 아이템 속성이 올바르지 않습니다.");
    }
    if (ids.has(slot.id) || indices.has(slot.slotIndex)) {
      throw new Error("중복된 슬롯 ID 또는 슬롯 번호가 있습니다.");
    }
    ids.add(slot.id);
    indices.add(slot.slotIndex);
  }

  const rows = Number(data.rows);
  if (!Number.isInteger(rows) || rows < 1 || rows > 6) {
    throw new Error("인벤토리 행 수는 1~6행이어야 합니다.");
  }
  if (!data.canvas || data.canvas.width !== 256 || data.canvas.height !== 256) {
    throw new Error("캔버스는 256×256 크기여야 합니다.");
  }

  const showPlayerInventory = data.canvas.showPlayerInventory !== false;
  const rawCustomFonts = Array.isArray(data.customFonts) ? data.customFonts : [];
  const customFonts: GuiCustomFont[] = [];
  let totalCustomFontBytes = 0;
  for (const rawFont of rawCustomFonts.slice(0, 12)) {
    if (!rawFont || typeof rawFont !== "object") continue;
    const font = rawFont as Partial<GuiCustomFont>;
    const mimeType = font.mimeType;
    if ((mimeType !== "font/ttf" && mimeType !== "font/otf" && mimeType !== "font/woff" && mimeType !== "font/woff2") || typeof font.id !== "string" || typeof font.name !== "string" || typeof font.fileName !== "string" || typeof font.dataUrl !== "string") continue;
    if (!font.dataUrl.startsWith(`data:${mimeType};base64,`) || font.dataUrl.length > 11_200_000) continue;
    const sizeBytes = Number(font.sizeBytes) || Math.floor(font.dataUrl.length * 0.75);
    if (sizeBytes <= 0 || sizeBytes > 8 * 1024 * 1024 || totalCustomFontBytes + sizeBytes > 24 * 1024 * 1024) continue;
    if (customFonts.some((entry) => entry.id === font.id)) continue;
    customFonts.push({ id: font.id, name: font.name.slice(0, 80), fileName: font.fileName.slice(0, 180), mimeType, dataUrl: font.dataUrl, sizeBytes });
    totalCustomFontBytes += sizeBytes;
  }
  const titleFontFamily: GuiFontFamily = isGuiFontFamily(data.canvas.titleFontFamily, customFonts) ? data.canvas.titleFontFamily : "malgun";
  const titleBold = data.canvas.titleBold !== false;
  const titleShadow = data.canvas.titleShadow === true;
  const hiddenSlotIndices = Array.isArray(data.canvas.hiddenSlotIndices)
    ? [...new Set(data.canvas.hiddenSlotIndices.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < rows * 9))]
    : [];
  const normalizedSlots = data.slots.map((slot) => {
    const currentDefault = defaultSlotPosition(slot.slotIndex, rows, showPlayerInventory);
    const viewRequirements = normalizeGuiViewRequirements(slot.viewRequirements);
    const rawViewMinimum = Number(slot.viewRequirementMinimums);
    const viewRequirementMinimums = viewRequirements.length > 0
      ? Number.isInteger(rawViewMinimum) && rawViewMinimum >= 1 && rawViewMinimum <= viewRequirements.length
        ? rawViewMinimum
        : viewRequirements.length
      : undefined;
    return {
    ...slot,
    // Inventory slot coordinates are determined by the actual Minecraft
    // container index. This migrates both v4 and manually-offset v4 items onto
    // the real chest grid rather than retaining impossible free-pixel slots.
    x: currentDefault.x,
    y: currentDefault.y,
    width: 18 as const,
    height: 18 as const,
    amount: Math.max(1, Math.min(64, Math.round(Number(slot.amount) || 1))),
    dynamicAmount: typeof slot.dynamicAmount === "string" ? slot.dynamicAmount.slice(0, 256) : undefined,
    itemModel: typeof slot.itemModel === "string" ? slot.itemModel.trim().slice(0, 128) : undefined,
    tooltipStyle: typeof slot.tooltipStyle === "string" ? slot.tooltipStyle.trim().slice(0, 128) : undefined,
    rgb: typeof slot.rgb === "string" && /^#[0-9a-fA-F]{6}$/.test(slot.rgb) ? slot.rgb.toUpperCase() : undefined,
    rarity: slot.rarity === "COMMON" || slot.rarity === "UNCOMMON" || slot.rarity === "RARE" || slot.rarity === "EPIC" ? slot.rarity : undefined,
    potionEffects: Array.isArray(slot.potionEffects) ? slot.potionEffects.filter((entry): entry is string => typeof entry === "string" && /^[A-Z0-9_]+;[1-9][0-9]{0,7};[0-9]{1,3}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()).slice(0, 10) : [],
    lightLevel: slot.lightLevel !== undefined && Number.isInteger(Number(slot.lightLevel)) && Number(slot.lightLevel) >= 0 && Number(slot.lightLevel) <= 15 ? Number(slot.lightLevel) : undefined,
    trimMaterial: typeof slot.trimMaterial === "string" && /^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(slot.trimMaterial.trim().toLowerCase()) ? slot.trimMaterial.trim().toLowerCase() : undefined,
    trimPattern: typeof slot.trimPattern === "string" && /^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(slot.trimPattern.trim().toLowerCase()) ? slot.trimPattern.trim().toLowerCase() : undefined,
    bannerBaseColor: GUI_BANNER_DYE_COLORS.includes(String(slot.bannerBaseColor ?? "").toUpperCase() as GuiBannerDyeColor) ? String(slot.bannerBaseColor).toUpperCase() as GuiBannerDyeColor : undefined,
    bannerMeta: Array.isArray(slot.bannerMeta) ? slot.bannerMeta.filter((entry): entry is string => typeof entry === "string" && GUI_BANNER_DYE_COLORS.includes(entry.trim().split(";", 2)[0].toUpperCase() as GuiBannerDyeColor) && /^[A-Z0-9_]+;([A-Z0-9_.-]+|[a-z0-9._-]+:[a-z0-9/._-]+)$/i.test(entry.trim())).map((entry) => { const [color, pattern] = entry.trim().split(";", 2); return `${color.toUpperCase()};${pattern.includes(":") ? pattern.toLowerCase() : pattern.toUpperCase()}`; }).slice(0, 20) : [],
    customModelData: Number.isInteger(Number(slot.customModelData)) && Number(slot.customModelData) >= 0 && Number(slot.customModelData) <= 2147483647
      ? Number(slot.customModelData)
      : undefined,
    damage: slot.damage !== undefined && slot.damage !== null && Number.isInteger(Number(slot.damage)) && Number(slot.damage) >= 0 && Number(slot.damage) <= 2147483647
      ? Number(slot.damage)
      : undefined,
    unbreakable: slot.unbreakable === true,
    hideTooltip: slot.hideTooltip === true,
    alternateItems: Array.isArray(slot.alternateItems)
      ? slot.alternateItems.slice(0, 10).map((variant) => ({
          ...variant,
          clickRequirements: normalizeGuiClickRequirements(variant.clickRequirements),
          clickRequirementMinimums: normalizeGuiClickRequirementMinimums(variant.clickRequirementMinimums),
          loreAppendMode: ["IGNORE", "OVERRIDE", "BOTTOM", "TOP"].includes(String(variant.loreAppendMode ?? "").toUpperCase()) ? String(variant.loreAppendMode).toUpperCase() as GuiLoreAppendMode : undefined,
          modelDataComponent: normalizeGuiCustomModelDataComponent(variant.modelDataComponent),
          tooltipStyle: typeof variant.tooltipStyle === "string" ? variant.tooltipStyle.trim().slice(0, 128) : undefined,
          rgb: typeof variant.rgb === "string" && /^#[0-9a-fA-F]{6}$/.test(variant.rgb) ? variant.rgb.toUpperCase() : undefined,
          rarity: variant.rarity === "COMMON" || variant.rarity === "UNCOMMON" || variant.rarity === "RARE" || variant.rarity === "EPIC" ? variant.rarity : undefined,
          potionEffects: Array.isArray(variant.potionEffects) ? variant.potionEffects.filter((entry): entry is string => typeof entry === "string" && /^[A-Z0-9_]+;[1-9][0-9]{0,7};[0-9]{1,3}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()).slice(0, 10) : [],
          lightLevel: variant.lightLevel !== undefined && Number.isInteger(Number(variant.lightLevel)) && Number(variant.lightLevel) >= 0 && Number(variant.lightLevel) <= 15 ? Number(variant.lightLevel) : undefined,
          trimMaterial: typeof variant.trimMaterial === "string" && /^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(variant.trimMaterial.trim().toLowerCase()) ? variant.trimMaterial.trim().toLowerCase() : undefined,
          trimPattern: typeof variant.trimPattern === "string" && /^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(variant.trimPattern.trim().toLowerCase()) ? variant.trimPattern.trim().toLowerCase() : undefined,
          bannerBaseColor: GUI_BANNER_DYE_COLORS.includes(String(variant.bannerBaseColor ?? "").toUpperCase() as GuiBannerDyeColor) ? String(variant.bannerBaseColor).toUpperCase() as GuiBannerDyeColor : undefined,
          bannerMeta: Array.isArray(variant.bannerMeta) ? variant.bannerMeta.filter((entry): entry is string => typeof entry === "string" && GUI_BANNER_DYE_COLORS.includes(entry.trim().split(";", 2)[0].toUpperCase() as GuiBannerDyeColor) && /^[A-Z0-9_]+;([A-Z0-9_.-]+|[a-z0-9._-]+:[a-z0-9/._-]+)$/i.test(entry.trim())).map((entry) => { const [color, pattern] = entry.trim().split(";", 2); return `${color.toUpperCase()};${pattern.includes(":") ? pattern.toLowerCase() : pattern.toUpperCase()}`; }).slice(0, 20) : [],
          customModelData: Number.isInteger(Number(variant.customModelData)) && Number(variant.customModelData) >= 0 && Number(variant.customModelData) <= 2147483647
            ? Number(variant.customModelData)
            : undefined,
          damage: variant.damage !== undefined && variant.damage !== null && Number.isInteger(Number(variant.damage)) && Number(variant.damage) >= 0 && Number(variant.damage) <= 2147483647
            ? Number(variant.damage)
            : undefined,
          unbreakable: variant.unbreakable === true,
          hideTooltip: variant.hideTooltip === true
        }))
      : [],
    updatePlaceholders: slot.updatePlaceholders === true,
    clickRequirements: normalizeGuiClickRequirements(slot.clickRequirements),
    clickRequirementMinimums: normalizeGuiClickRequirementMinimums(slot.clickRequirementMinimums),
    displayName: typeof slot.displayName === "string" ? slot.displayName : "",
    lore: Array.isArray(slot.lore) ? slot.lore.filter((line): line is string => typeof line === "string") : [],
    loreAppendMode: ["IGNORE", "OVERRIDE", "BOTTOM", "TOP"].includes(String(slot.loreAppendMode ?? "").toUpperCase()) ? String(slot.loreAppendMode).toUpperCase() as GuiLoreAppendMode : undefined,
    modelDataComponent: normalizeGuiCustomModelDataComponent(slot.modelDataComponent),
    enchantments: Array.isArray(slot.enchantments)
      ? slot.enchantments.filter((entry): entry is string => typeof entry === "string" && /^[A-Z0-9_]+;[1-9][0-9]{0,2}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()).slice(0, 16)
      : [],
    enchantmentGlintOverride: slot.enchantmentGlintOverride === true,
    itemFlags: Array.isArray(slot.itemFlags)
      ? [...new Set(slot.itemFlags.filter((flag): flag is GuiItemFlag => GUI_ITEM_FLAGS.includes(flag)))]
      : [],
    viewPermission: typeof slot.viewPermission === "string"
      ? slot.viewPermission.slice(0, 128)
      : undefined,
    viewPermissionMode: slot.viewPermissionMode === "not" ? "not" : "has",
    viewRequirements,
    viewRequirementMinimums,
    leftClickPermission: typeof slot.leftClickPermission === "string"
      ? slot.leftClickPermission.slice(0, 128)
      : undefined,
    rightClickPermission: typeof slot.rightClickPermission === "string"
      ? slot.rightClickPermission.slice(0, 128)
      : undefined,
    actionType: slot.actionType ?? "none",
    actionValue: typeof slot.actionValue === "string" ? slot.actionValue : "",
    extra: slot.extra && typeof slot.extra === "object" ? slot.extra : {}
  };
  });

  const legacyTexts: GuiTextElement[] = Array.isArray(data.texts)
    ? data.texts.filter((item): item is GuiTextElement => Boolean(item) && typeof item === "object" && typeof (item as GuiTextElement).id === "string" && typeof (item as GuiTextElement).text === "string").map((item) => {
        const fontSize = Math.max(6, Math.min(32, Math.round(Number(item.fontSize) || 9)));
        const width = Math.max(fontSize, Math.min(256, Math.round(Number(item.width) || 160)));
        const height = Math.max(Math.ceil(fontSize * 1.35), Math.min(256, Math.round(Number(item.height) || 48)));
        return {
          ...item,
          kind: "text" as const,
          name: typeof item.name === "string" ? item.name : "텍스트",
          text: item.text.slice(0, 2048),
          x: Math.max(0, Math.min(256 - width, Math.round(Number(item.x) || 0))),
          y: Math.max(0, Math.min(256 - height, Math.round(Number(item.y) || 0))),
          width,
          height,
          fontSize,
          fontFamily: isGuiFontFamily(item.fontFamily, customFonts) ? item.fontFamily : "malgun",
          verticalAlign: normalizeVerticalAlign((item as GuiTextElement).verticalAlign),
          color: typeof item.color === "string" && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : "#ffffff",
          bold: Boolean(item.bold),
          shadow: item.shadow !== false,
          align: item.align === "center" || item.align === "right" ? item.align : "left",
          visible: item.visible !== false,
          locked: Boolean(item.locked)
        };
      })
    : [];

  const rawObjects = Array.isArray((data as Partial<GuiDocument>).designObjects)
    ? (data as Partial<GuiDocument>).designObjects as unknown[]
    : [];
  if (rawObjects.length + legacyTexts.length > 128) throw new Error("디자인 객체는 최대 128개까지 지원합니다.");
  const normalizedObjects: GuiDesignObject[] = rawObjects.flatMap((raw): GuiDesignObject[] => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Partial<GuiDesignObject> & Record<string, unknown>;
    const kind = item.kind;
    if (kind !== "header" && kind !== "merged-field" && kind !== "button" && kind !== "image" && kind !== "text") return [];
    const width = Math.max(kind === "text" ? 6 : 8, Math.min(256, Math.round(Number(item.width) || (kind === "text" ? 160 : 72))));
    const height = Math.max(kind === "text" ? 9 : 8, Math.min(256, Math.round(Number(item.height) || (kind === "text" ? 48 : 22))));
    const x = Math.max(0, Math.min(256 - width, Math.round(Number(item.x) || 0)));
    const y = Math.max(0, Math.min(256 - height, Math.round(Number(item.y) || 0)));
    const base = {
      id: typeof item.id === "string" ? item.id : createId(kind),
      name: typeof item.name === "string" ? item.name.slice(0, 80) : (kind === "text" ? "텍스트" : kind),
      x, y, width, height,
      visible: item.visible !== false,
      locked: Boolean(item.locked)
    };
    const color = (value: unknown, fallback: string) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    const safeText = (value: unknown, fallback: string) => typeof value === "string" ? value.slice(0, 2048) : fallback;
    const safeFont = (value: unknown) => Math.max(6, Math.min(32, Math.round(Number(value) || 9)));
    const safeFamily = (value: unknown): GuiFontFamily => isGuiFontFamily(value, customFonts) ? value : "malgun";
    if (kind === "text") return [{
      ...base, kind, text: safeText(item.text, "새 텍스트"),
      fontSize: safeFont(item.fontSize), fontFamily: safeFamily(item.fontFamily), color: color(item.color, "#ffffff"),
      bold: Boolean(item.bold), shadow: item.shadow !== false, align: item.align === "center" || item.align === "right" ? item.align : "left", verticalAlign: normalizeVerticalAlign(item.verticalAlign)
    }];
    if (kind === "header") return [{
      ...base, kind, text: safeText(item.text, "메뉴 제목"),
      backgroundColor: color(item.backgroundColor, "#c6c6c6"), borderColor: color(item.borderColor, "#373737"),
      textColor: color(item.textColor, "#404040"), fontSize: safeFont(item.fontSize), fontFamily: safeFamily(item.fontFamily),
      bold: Boolean(item.bold), shadow: Boolean(item.shadow), align: item.align === "left" || item.align === "right" ? item.align : "center", verticalAlign: normalizeVerticalAlign(item.verticalAlign, "middle")
    }];
    if (kind === "merged-field") return [{
      ...base, kind, label: safeText(item.label, "병합 영역"),
      backgroundColor: color(item.backgroundColor, "#5c7896"), borderColor: color(item.borderColor, "#9fc7ed"),
      textColor: color(item.textColor, "#ffffff"), fontSize: safeFont(item.fontSize), fontFamily: safeFamily(item.fontFamily),
      bold: Boolean(item.bold), shadow: item.shadow !== false, verticalAlign: normalizeVerticalAlign(item.verticalAlign, "middle"), opacity: Math.max(0.05, Math.min(1, Number(item.opacity) || 0.28)),
      slotIndices: Array.isArray(item.slotIndices) ? item.slotIndices.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < 54).slice(0, 54) : []
    }];
    if (kind === "button") return [{
      ...base, kind,
      buttonStyle: item.buttonStyle === "flat" || item.buttonStyle === "outline" ? item.buttonStyle : "minecraft",
      visualState: item.visualState === "disabled" ? "disabled" : "normal",
      label: safeText(item.label, "새 버튼"),
      backgroundColor: color(item.backgroundColor, "#d8c18a"), borderColor: color(item.borderColor, "#51452e"),
      textColor: color(item.textColor, "#28231a"), fontSize: safeFont(item.fontSize), fontFamily: safeFamily(item.fontFamily),
      bold: Boolean(item.bold), shadow: item.shadow !== false, align: item.align === "left" || item.align === "right" ? item.align : "center", verticalAlign: normalizeVerticalAlign(item.verticalAlign, "middle"),
      actionType: typeof item.actionType === "string" ? item.actionType as ActionType : "none",
      actionValue: safeText(item.actionValue, ""),
      leftClickActionType: typeof item.leftClickActionType === "string" ? item.leftClickActionType as ActionType : undefined,
      leftClickActionValue: typeof item.leftClickActionValue === "string" ? safeText(item.leftClickActionValue, "") : undefined,
      rightClickActionType: typeof item.rightClickActionType === "string" ? item.rightClickActionType as ActionType : undefined,
      rightClickActionValue: typeof item.rightClickActionValue === "string" ? safeText(item.rightClickActionValue, "") : undefined,
      shiftLeftClickActionType: typeof item.shiftLeftClickActionType === "string" ? item.shiftLeftClickActionType as ActionType : undefined,
      shiftLeftClickActionValue: typeof item.shiftLeftClickActionValue === "string" ? safeText(item.shiftLeftClickActionValue, "") : undefined,
      shiftRightClickActionType: typeof item.shiftRightClickActionType === "string" ? item.shiftRightClickActionType as ActionType : undefined,
      shiftRightClickActionValue: typeof item.shiftRightClickActionValue === "string" ? safeText(item.shiftRightClickActionValue, "") : undefined,
      middleClickActionType: typeof item.middleClickActionType === "string" ? item.middleClickActionType as ActionType : undefined,
      middleClickActionValue: typeof item.middleClickActionValue === "string" ? safeText(item.middleClickActionValue, "") : undefined,
      leftClickPermission: typeof item.leftClickPermission === "string" ? item.leftClickPermission.slice(0, 128) : undefined,
      rightClickPermission: typeof item.rightClickPermission === "string" ? item.rightClickPermission.slice(0, 128) : undefined,
      shiftLeftClickPermission: typeof item.shiftLeftClickPermission === "string" ? item.shiftLeftClickPermission.slice(0, 128) : undefined,
      shiftRightClickPermission: typeof item.shiftRightClickPermission === "string" ? item.shiftRightClickPermission.slice(0, 128) : undefined,
      middleClickPermission: typeof item.middleClickPermission === "string" ? item.middleClickPermission.slice(0, 128) : undefined,
      clickRequirements: normalizeGuiClickRequirements(item.clickRequirements),
      clickRequirementMinimums: normalizeGuiClickRequirementMinimums(item.clickRequirementMinimums),
      slotIndices: Array.isArray(item.slotIndices) ? [...new Set(item.slotIndices.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < 54))].slice(0, 54) : []
    }];
    const dataUrl = typeof item.dataUrl === "string" && item.dataUrl.startsWith("data:image/") && item.dataUrl.length <= 8_000_000 ? item.dataUrl : "";
    return [{ ...base, kind: "image", fileName: safeText(item.fileName, "image.png"), dataUrl, opacity: Math.max(0, Math.min(1, Number(item.opacity ?? 1))) }];
  });
  // Merge legacy text storage into the ordered visual layer stack. Texts are no
  // longer forced above every image/button; their order is saved with layers.
  const objectIds = new Set(normalizedObjects.map((object) => object.id));
  for (const text of legacyTexts) if (!objectIds.has(text.id)) normalizedObjects.push(text);

  return {
    ...data,
    schemaVersion: 4,
    customFonts,
    openPermission: typeof data.openPermission === "string" ? data.openPermission.slice(0, 128) : "",
    openRequirementItemMaterial: typeof data.openRequirementItemMaterial === "string" ? data.openRequirementItemMaterial.slice(0, 128) : "",
    openRequirementItemAmount: Number.isFinite(Number(data.openRequirementItemAmount)) ? Math.max(1, Math.min(64, Math.round(Number(data.openRequirementItemAmount)))) : 1,
    openRequirementPlaceholderMinLength: Number.isInteger(data.openRequirementPlaceholderMinLength) && Number(data.openRequirementPlaceholderMinLength) >= 0 && Number(data.openRequirementPlaceholderMinLength) <= 1024 ? Number(data.openRequirementPlaceholderMinLength) : undefined,
    openRequirementPlaceholderMaxLength: Number.isInteger(data.openRequirementPlaceholderMaxLength) && Number(data.openRequirementPlaceholderMaxLength) >= 0 && Number(data.openRequirementPlaceholderMaxLength) <= 1024 ? Number(data.openRequirementPlaceholderMaxLength) : undefined,
    openRequirementDenyMessage: typeof data.openRequirementDenyMessage === "string" ? data.openRequirementDenyMessage.slice(0, 256) : "",
    openRequirementJavascriptExpression: typeof data.openRequirementJavascriptExpression === "string" ? data.openRequirementJavascriptExpression.slice(0, 1024) : "",
    openRequirementPermissions: Array.isArray(data.openRequirementPermissions)
      ? [...new Set(data.openRequirementPermissions.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean))].slice(0, 32)
      : [],
    openRequirementPermissionMinimum: typeof data.openRequirementPermissionMinimum === "number" && Number.isInteger(data.openRequirementPermissionMinimum) && data.openRequirementPermissionMinimum >= 1 && data.openRequirementPermissionMinimum <= 32
      ? data.openRequirementPermissionMinimum
      : undefined,
    openCommandAliases: Array.isArray(data.openCommandAliases) ? data.openCommandAliases.filter((entry): entry is string => typeof entry === "string").slice(0, 31).map((entry) => entry.slice(0, 128)) : [],
    args: Array.isArray(data.args) ? data.args.filter((entry): entry is string => typeof entry === "string").slice(0, 16).map((entry) => entry.trim().slice(0, 32)).filter(Boolean) : [],
    argumentRegexes: data.argumentRegexes && typeof data.argumentRegexes === "object" ? Object.fromEntries(Object.entries(data.argumentRegexes).filter(([name, pattern]) => /^[A-Za-z0-9_-]{1,32}$/.test(name) && typeof pattern === "string").slice(0, 16).map(([name, pattern]) => [name, pattern.slice(0, 256)])) : {},
    argumentRegexDenyMessage: typeof data.argumentRegexDenyMessage === "string" ? data.argumentRegexDenyMessage.slice(0, 256) : "",
    argumentAllowedValues: data.argumentAllowedValues && typeof data.argumentAllowedValues === "object"
      ? Object.fromEntries(Object.entries(data.argumentAllowedValues)
          .filter(([name, values]) => /^[A-Za-z0-9_-]{1,32}$/.test(name) && Array.isArray(values))
          .slice(0, 16)
          .map(([name, values]) => [
            name,
            values
              .filter((entry): entry is string => typeof entry === "string")
              .map((entry) => entry.trim().slice(0, 64))
              .filter(Boolean)
              .slice(0, 32)
          ])
          .filter(([, values]) => values.length > 0))
      : {},
    argumentAllowedValuesDenyMessage: typeof data.argumentAllowedValuesDenyMessage === "string" ? data.argumentAllowedValuesDenyMessage.slice(0, 256) : "",
    argumentLengthRules: data.argumentLengthRules && typeof data.argumentLengthRules === "object"
      ? Object.fromEntries(Object.entries(data.argumentLengthRules)
          .filter(([name, rule]) => /^[A-Za-z0-9_-]{1,32}$/.test(name) && rule !== null && typeof rule === "object")
          .slice(0, 16)
          .map(([name, rule]) => {
            const min = typeof rule.min === "number" && Number.isInteger(rule.min) && rule.min >= 0
              ? Math.min(256, rule.min)
              : undefined;
            const max = typeof rule.max === "number" && Number.isInteger(rule.max) && rule.max >= 0
              ? Math.min(256, rule.max)
              : undefined;
            return [name, { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }];
          })
          .filter(([, rule]) => Object.keys(rule).length > 0))
      : {},
    argumentLengthDenyMessage: typeof data.argumentLengthDenyMessage === "string" ? data.argumentLengthDenyMessage.slice(0, 256) : "",
    argumentNumberRules: data.argumentNumberRules && typeof data.argumentNumberRules === "object"
      ? Object.fromEntries(Object.entries(data.argumentNumberRules)
          .filter(([name, rule]) => /^[A-Za-z0-9_-]{1,32}$/.test(name) && rule !== null && typeof rule === "object")
          .slice(0, 16)
          .map(([name, rule]) => {
            const min = typeof rule.min === "number" && Number.isFinite(rule.min) && Math.abs(rule.min) <= 1_000_000_000_000
              ? rule.min
              : undefined;
            const max = typeof rule.max === "number" && Number.isFinite(rule.max) && Math.abs(rule.max) <= 1_000_000_000_000
              ? rule.max
              : undefined;
            return [name, { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }];
          })
          .filter(([, rule]) => Object.keys(rule).length > 0))
      : {},
    argumentNumberDenyMessage: typeof data.argumentNumberDenyMessage === "string" ? data.argumentNumberDenyMessage.slice(0, 256) : "",
    argsUsageMessage: typeof data.argsUsageMessage === "string" ? data.argsUsageMessage.slice(0, 256) : "",
    argumentsSupportPlaceholders: data.argumentsSupportPlaceholders === true,
    parsePlaceholdersAfterArguments: data.parsePlaceholdersAfterArguments === true,
    registerCommand: data.registerCommand === true,
    bypassOpenRequirements: data.bypassOpenRequirements === true,
    updateInterval: Number.isFinite(Number(data.updateInterval)) ? Math.max(1, Math.min(3600, Math.round(Number(data.updateInterval)))) : 10,
    refresh: data.refresh === true,
    refreshInterval: Number.isFinite(Number(data.refreshInterval)) ? Math.max(1, Math.min(3600, Math.round(Number(data.refreshInterval)))) : 10,
    openRequirementDenyCommands: Array.isArray(data.openRequirementDenyCommands)
      ? data.openRequirementDenyCommands.filter((entry): entry is string => typeof entry === "string").slice(0, 32).map((entry) => entry.slice(0, 512))
      : [],
    openRequirementPerRuleDenyCommands: Array.isArray(data.openRequirementPerRuleDenyCommands)
      ? data.openRequirementPerRuleDenyCommands.filter((entry): entry is string => typeof entry === "string").slice(0, 64).map((entry) => entry.slice(0, 768))
      : [],
    openRequirementSuccessCommands: Array.isArray(data.openRequirementSuccessCommands)
      ? data.openRequirementSuccessCommands.filter((entry): entry is string => typeof entry === "string").slice(0, 32).map((entry) => entry.slice(0, 512))
      : [],
    openRequirementPerRuleSuccessCommands: Array.isArray(data.openRequirementPerRuleSuccessCommands)
      ? data.openRequirementPerRuleSuccessCommands.filter((entry): entry is string => typeof entry === "string").slice(0, 64).map((entry) => entry.slice(0, 768))
      : [],
    openCommands: Array.isArray(data.openCommands) ? data.openCommands.filter((entry): entry is string => typeof entry === "string").slice(0, 32).map((entry) => entry.slice(0, 512)) : [],
    closeCommands: Array.isArray(data.closeCommands) ? data.closeCommands.filter((entry): entry is string => typeof entry === "string").slice(0, 32).map((entry) => entry.slice(0, 512)) : [],
    canvas: { ...data.canvas, showPlayerInventory, titleFontFamily, titleBold, titleShadow, hiddenSlotIndices },
    slots: normalizedSlots,
    texts: [],
    designObjects: normalizedObjects
  } as GuiDocument;
}

declare global {
  interface Window {
    mgui: MguiElectronApi;
  }
}
