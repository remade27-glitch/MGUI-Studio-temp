import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import { CanvasStage } from "./components/CanvasStage";
import { InspectorPanel } from "./components/InspectorPanel";
import { DeluxeMenusExportDialog } from "./components/DeluxeMenusExportDialog";
import { createDefaultDocument, createTemplateSlots } from "./presets/gui-presets";
import {
  createId,
  createSlot,
  createTextElement,
  getCustomFontFamilyName,
  createDesignObject,
  defaultSlotPosition,
  GUI_KINDS,
  GUI_KIND_LABELS,
  validateGuiDocument,
  type ActionType,
  type GuiClickRequirement,
  type GuiClickRequirementSide,
  type GuiDocument,
  type GuiKind,
  type GuiSlot,
  type GuiTextElement,
  type GuiDesignObject,
  type GuiCustomFont,
  type MinecraftItemCatalogueEntry,
  type MinecraftItemCategory
} from "./types/gui";

type LeftTab = "items" | "objects" | "slots" | "presets";
type CanvasTool = "select" | "place" | "text" | "merge" | "button" | "hide-slots";
type ItemCategory = "전체" | MinecraftItemCategory;
type BulkClickSide = "left" | "right" | "shiftLeft" | "shiftRight" | "middle";
type BulkEditorTab = "material" | "amount" | "name" | "lore" | "arrange" | "action" | "permission" | "condition";

const ITEM_CATEGORIES: ItemCategory[] = ["전체", "광물", "블록", "도구", "무기", "방어구", "음식", "재료", "레드스톤", "기타"];

const BULK_CLICK_ACTION_GROUPS: Array<{ label: string; options: Array<{ value: ActionType; label: string }> }> = [
  {
    label: "기본 동작",
    options: [
      { value: "none", label: "동작 없음" },
      { value: "player_command", label: "플레이어 명령어" },
      { value: "console_command", label: "콘솔 명령어" },
      { value: "custom_actions", label: "여러 액션 순차 실행" },
      { value: "open_gui", label: "GUI 열기" },
      { value: "close_gui", label: "GUI 닫기" },
      { value: "refresh_gui", label: "현재 GUI 새로고침" },
      { value: "next_page", label: "다음 페이지" },
      { value: "previous_page", label: "이전 페이지" }
    ]
  },
  {
    label: "메시지 및 화면 연출",
    options: [
      { value: "send_message", label: "메시지" },
      { value: "broadcast_message", label: "전체 채팅 공지" },
      { value: "actionbar_message", label: "액션바 메시지" },
      { value: "show_title", label: "타이틀 표시" },
      { value: "clear_title", label: "타이틀 지우기" },
      { value: "play_sound", label: "플레이어 효과음" },
      { value: "broadcast_world_sound", label: "월드 전체 효과음" },
      { value: "play_particle", label: "파티클 효과" }
    ]
  },
  {
    label: "아이템 · 경제 · 경험치",
    options: [
      { value: "buy", label: "구매" },
      { value: "sell", label: "판매" },
      { value: "give_money", label: "돈 지급" },
      { value: "take_money", label: "돈 차감" },
      { value: "give_item", label: "아이템 지급" },
      { value: "give_experience", label: "경험치 지급" },
      { value: "give_potion_effect", label: "포션 효과 적용" },
      { value: "clear_potion_effect", label: "포션 효과 제거" }
    ]
  },
  {
    label: "이동 · 쿨타임 · 플러그인",
    options: [
      { value: "teleport_player", label: "플레이어 이동" },
      { value: "set_ephemeral_cooldown", label: "쿨타임 시작" },
      { value: "craft", label: "제작 (외부 플러그인 필요)" },
      { value: "claim_reward", label: "보상 수령 (외부 플러그인 필요)" },
      { value: "upgrade", label: "강화 (외부 플러그인 필요)" }
    ]
  }
];

const BULK_REQUIREMENT_SIDE_OPTIONS: Array<{ value: GuiClickRequirementSide; label: string }> = [
  { value: "left", label: "좌클릭" },
  { value: "right", label: "우클릭" },
  { value: "shiftLeft", label: "쉬프트+좌클릭" },
  { value: "shiftRight", label: "쉬프트+우클릭" },
  { value: "middle", label: "가운데 클릭" }
];

const BULK_CLICK_SIDE_OPTIONS: Array<{ value: BulkClickSide; label: string }> = [
  { value: "left", label: "좌클릭" },
  { value: "right", label: "우클릭" },
  { value: "shiftLeft", label: "Shift + 좌클릭" },
  { value: "shiftRight", label: "Shift + 우클릭" },
  { value: "middle", label: "가운데 클릭" }
];

const BULK_ACTIONS_WITHOUT_VALUE: ActionType[] = [
  "none", "close_gui", "refresh_gui", "clear_title", "buy", "sell", "craft", "claim_reward", "upgrade"
];
const INITIAL_ITEM_WINDOW = 90;
const ITEM_TEXTURE_BATCH_SIZE = 48;
const MAX_CUSTOM_FONT_BYTES = 8 * 1024 * 1024;
const MAX_CUSTOM_FONT_TOTAL_BYTES = 24 * 1024 * 1024;
const MAX_CUSTOM_FONT_COUNT = 12;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return window.btoa(binary);
}

function getFontMimeType(fileName: string): GuiCustomFont["mimeType"] | null {
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (extension === "ttf") return "font/ttf";
  if (extension === "otf") return "font/otf";
  if (extension === "woff") return "font/woff";
  if (extension === "woff2") return "font/woff2";
  return null;
}

function registerBrowserFont(face: FontFace): void {
  const fontSet = window.document.fonts as FontFaceSet & { add: (font: FontFace) => FontFaceSet };
  fontSet.add(face);
}

function unregisterBrowserFont(face: FontFace): void {
  const fontSet = window.document.fonts as FontFaceSet & { delete: (font: FontFace) => boolean };
  fontSet.delete(face);
}


type GuiValidationIssue = {
  severity: "error" | "warning";
  title: string;
  detail: string;
  location: string;
  slotId?: string;
  objectId?: string;
};

function collectGuiValidationIssues(gui: GuiDocument): GuiValidationIssue[] {
  const issues: GuiValidationIssue[] = [];
  const add = (issue: GuiValidationIssue) => issues.push(issue);
  const slotIndices = new Map<number, string>();
  const requiredValueActions = new Set<string>([
    "player_command", "console_command", "custom_actions", "open_gui", "send_message", "broadcast_message",
    "give_money", "take_money", "play_sound", "give_item", "give_experience",
    "give_potion_effect", "teleport_player", "actionbar_message", "broadcast_world_sound",
    "show_title", "play_particle", "clear_potion_effect", "set_ephemeral_cooldown"
  ]);

  if (!gui.name.trim()) {
    add({ severity: "error", title: "프로젝트 이름이 비어 있습니다.", detail: "프로젝트 이름을 입력하세요.", location: "GUI 기본 정보" });
  }
  if (!gui.title.trim()) {
    add({ severity: "warning", title: "게임 내 GUI 제목이 비어 있습니다.", detail: "게임에서 메뉴를 구분하기 쉽도록 제목을 입력하는 것을 권장합니다.", location: "GUI 기본 정보" });
  }
  if (gui.slots.length === 0) {
    add({ severity: "warning", title: "배치된 아이템 슬롯이 없습니다.", detail: "캔버스에 아이템을 배치하거나 슬롯을 추가하세요.", location: "아이템 슬롯" });
  }

  for (const slot of gui.slots) {
    const location = "슬롯 " + slot.slotIndex;
    if (!Number.isInteger(slot.slotIndex) || slot.slotIndex < 0 || slot.slotIndex >= gui.rows * 9) {
      add({ severity: "error", title: "GUI 범위를 벗어난 슬롯입니다.", detail: location + "은(는) 현재 " + gui.rows + "행 인벤토리 범위에 포함되지 않습니다.", location, slotId: slot.id });
    }
    const previousId = slotIndices.get(slot.slotIndex);
    if (previousId && previousId !== slot.id) {
      add({ severity: "error", title: "슬롯 번호가 중복됩니다.", detail: location + "에 아이템이 두 개 이상 배치되어 있습니다.", location, slotId: slot.id });
    } else {
      slotIndices.set(slot.slotIndex, slot.id);
    }
    if (!slot.material.trim()) {
      add({ severity: "error", title: "아이템 Material이 비어 있습니다.", detail: "아이템 종류를 입력하거나 선택하세요.", location, slotId: slot.id });
    }
    if (!Number.isInteger(slot.amount) || slot.amount < 1 || slot.amount > 64) {
      add({ severity: "error", title: "아이템 수량이 올바르지 않습니다.", detail: "아이템 수량은 1~64 사이의 정수여야 합니다.", location, slotId: slot.id });
    }

    if (slot.additionalSlots?.trim()) {
      const raw = slot.additionalSlots.trim();
      const validFormat = /^\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*$/.test(raw);
      if (!validFormat) {
        add({ severity: "warning", title: "추가 배치 슬롯 형식을 확인하세요.", detail: "쉼표로 번호를 구분하거나 0-8처럼 범위를 입력하세요.", location, slotId: slot.id });
      } else {
        const values: number[] = [];
        for (const part of raw.split(",")) {
          const [startText, endText] = part.split("-").map(value => value.trim());
          const start = Number(startText);
          const end = endText === undefined ? start : Number(endText);
          if (end < start || start < 0 || end >= gui.rows * 9) {
            add({ severity: "warning", title: "추가 배치 슬롯이 GUI 범위를 벗어납니다.", detail: "추가 슬롯 번호는 현재 인벤토리의 0~" + (gui.rows * 9 - 1) + " 범위여야 합니다.", location, slotId: slot.id });
            break;
          }
          for (let index = start; index <= end; index += 1) values.push(index);
        }
        if (new Set(values).size !== values.length || values.includes(slot.slotIndex)) {
          add({ severity: "warning", title: "추가 배치 슬롯이 중복됩니다.", detail: "기본 슬롯 또는 추가 슬롯끼리 같은 번호를 사용하고 있습니다.", location, slotId: slot.id });
        }
      }
    }

    const clickActions = [
      ["좌클릭", slot.leftClickActionType ?? slot.actionType, slot.leftClickActionValue ?? slot.actionValue],
      ["우클릭", slot.rightClickActionType, slot.rightClickActionValue],
      ["Shift 좌클릭", slot.shiftLeftClickActionType, slot.shiftLeftClickActionValue],
      ["Shift 우클릭", slot.shiftRightClickActionType, slot.shiftRightClickActionValue],
      ["가운데 클릭", slot.middleClickActionType, slot.middleClickActionValue]
    ] as const;
    for (const [label, actionType, actionValue] of clickActions) {
      if (actionType && requiredValueActions.has(actionType) && !actionValue?.trim()) {
        add({ severity: "warning", title: label + " 실행 값이 비어 있습니다.", detail: "선택한 동작에 필요한 명령어·문구·값을 입력하세요.", location, slotId: slot.id });
      }
    }

    for (const [variantIndex, variant] of (slot.alternateItems ?? []).entries()) {
      if (!variant.material.trim()) {
        add({ severity: "warning", title: "대체 아이템 Material이 비어 있습니다.", detail: "대체 아이템 " + (variantIndex + 1) + "의 아이템 종류를 입력하세요.", location, slotId: slot.id });
      }
    }
  }

  if (gui.refresh === true && (!Number.isInteger(gui.refreshInterval ?? 10) || (gui.refreshInterval ?? 10) < 1 || (gui.refreshInterval ?? 10) > 3600)) {
    add({ severity: "warning", title: "GUI 자동 새로고침 간격을 확인하세요.", detail: "새로고침 간격은 1~3600초 사이의 정수여야 합니다.", location: "GUI 자동 새로고침" });
  }

  const buttonSlotOwners = new Map<number, string>();
  for (const object of gui.designObjects) {
    if (object.kind !== "button") continue;
    const actions = [
      object.leftClickActionType ?? object.actionType,
      object.rightClickActionType,
      object.shiftLeftClickActionType,
      object.shiftRightClickActionType,
      object.middleClickActionType
    ];
    if (object.slotIndices.length === 0 && actions.some(action => action && action !== "none")) {
      add({ severity: "warning", title: "클릭 액션이 연결된 슬롯이 없습니다.", detail: "버튼의 클릭 슬롯 연결에서 한 칸 이상 선택하세요.", location: object.name || "버튼 객체", objectId: object.id });
    }
    for (const slotIndex of object.slotIndices) {
      if (slotIndex < 0 || slotIndex >= gui.rows * 9) {
        add({ severity: "warning", title: "버튼 연결 슬롯이 GUI 범위를 벗어납니다.", detail: "현재 " + gui.rows + "행 인벤토리에는 슬롯 " + slotIndex + "이(가) 없습니다.", location: object.name || "버튼 객체", objectId: object.id });
      }
      if (slotIndices.has(slotIndex)) {
        add({ severity: "warning", title: "버튼과 아이템 슬롯이 겹칩니다.", detail: "슬롯 " + slotIndex + "에 아이템과 버튼 클릭 연결이 함께 있습니다.", location: object.name || "버튼 객체", objectId: object.id, slotId: slotIndices.get(slotIndex) });
      }
      const previousOwner = buttonSlotOwners.get(slotIndex);
      if (previousOwner && previousOwner !== object.id) {
        add({ severity: "warning", title: "여러 버튼이 같은 슬롯을 사용합니다.", detail: "슬롯 " + slotIndex + "이(가) 둘 이상의 버튼에 연결되어 있습니다.", location: object.name || "버튼 객체", objectId: object.id });
      } else {
        buttonSlotOwners.set(slotIndex, object.id);
      }
    }
  }

  return issues;
}

function App() {
  const [document, setDocument] = useState<GuiDocument>(() => createDefaultDocument("collection"));
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [bulkSelectedSlotIds, setBulkSelectedSlotIds] = useState<string[]>([]);
  const bulkSelectionAnchorIdRef = useRef<string | null>(null);
  const bulkSelectionShiftRef = useRef(false);
  const [slotListSearch, setSlotListSearch] = useState("");
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const loadedFontFacesRef = useRef<Map<string, FontFace>>(new Map());
  const customFontsRef = useRef(document.customFonts);
  customFontsRef.current = document.customFonts;
  const [zoom, setZoom] = useState(3.2);
  const [notice, setNotice] = useState("새 서버 GUI 프로젝트를 시작했습니다.");
  const [busy, setBusy] = useState(false);
  const [showDeluxeMenusExport, setShowDeluxeMenusExport] = useState(false);
  const [showValidationDialog, setShowValidationDialog] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftTab>("items");
  const [itemSearch, setItemSearch] = useState("");
  const [itemCategory, setItemCategory] = useState<ItemCategory>("전체");
  const [activeMaterial, setActiveMaterial] = useState<string | null>(null);
  const [bulkAmountInput, setBulkAmountInput] = useState("1");
  const [bulkDisplayNameInput, setBulkDisplayNameInput] = useState("");
  const [bulkLoreInput, setBulkLoreInput] = useState("");
  const [bulkClickSide, setBulkClickSide] = useState<BulkClickSide>("left");
  const [bulkActionType, setBulkActionType] = useState<ActionType>("none");
  const [bulkActionValue, setBulkActionValue] = useState("");
  const [bulkClickPermissionInput, setBulkClickPermissionInput] = useState("");
  const [bulkRequirementSide, setBulkRequirementSide] = useState<GuiClickRequirementSide>("left");
  const [bulkRequirementSourceSlotId, setBulkRequirementSourceSlotId] = useState("");
  const [bulkStartSlotInput, setBulkStartSlotInput] = useState("0");
  const [bulkEditorTab, setBulkEditorTab] = useState<BulkEditorTab>("material");
  const [activeTool, setActiveTool] = useState<CanvasTool>("select");
  const [showSlotNumbers, setShowSlotNumbers] = useState(false);
  const [showHiddenSlotGuides, setShowHiddenSlotGuides] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showAlignmentGuides, setShowAlignmentGuides] = useState(true);
  const [itemLibrary, setItemLibrary] = useState<MinecraftItemCatalogueEntry[]>([]);
  const [itemTextures, setItemTextures] = useState<Record<string, string[]>>({});
  const [chestTexture, setChestTexture] = useState<{ dataUrl: string; width: number; height: number; path: string } | null>(null);
  const [itemLabels, setItemLabels] = useState<Record<string, string>>({});
  const [itemRenderNotes, setItemRenderNotes] = useState<Record<string, string>>({});
  const [textureLookupDone, setTextureLookupDone] = useState<Record<string, boolean>>({});
  const [textureSourceVersion, setTextureSourceVersion] = useState("");
  const [catalogueLoaded, setCatalogueLoaded] = useState(false);
  const [loadingTextures, setLoadingTextures] = useState(false);
  const [displayLimit, setDisplayLimit] = useState(INITIAL_ITEM_WINDOW);
  const pendingTextureRequestsRef = useRef<Set<string>>(new Set<string>());
  const catalogueRevisionRef = useRef(0);

  const selectedSlot = useMemo(
    () => document.slots.find((slot) => slot.id === selectedSlotId) ?? null,
    [document.slots, selectedSlotId]
  );
  const selectedText = useMemo(
    () => document.designObjects.find((object): object is GuiTextElement => object.kind === "text" && object.id === selectedTextId) ?? null,
    [document.designObjects, selectedTextId]
  );
  const selectedObject = useMemo(
    () => document.designObjects.find((object) => object.id === selectedObjectId && object.kind !== "text") ?? null,
    [document.designObjects, selectedObjectId]
  );
  useEffect(() => {
    const availableIds = new Set(document.slots.map((slot) => slot.id));
    setBulkSelectedSlotIds((current) => current.filter((id) => availableIds.has(id)));
  }, [document.slots]);

  const validationIssues = useMemo(() => collectGuiValidationIssues(document), [document]);
  const validationErrorCount = validationIssues.filter((issue) => issue.severity === "error").length;
  const validationWarningCount = validationIssues.filter((issue) => issue.severity === "warning").length;

  useEffect(() => {
    const availableIds = new Set((document.customFonts ?? []).map((font) => font.id));
    for (const [fontId, face] of loadedFontFacesRef.current.entries()) {
      if (!availableIds.has(fontId)) {
        unregisterBrowserFont(face);
        loadedFontFacesRef.current.delete(fontId);
      }
    }
    for (const font of document.customFonts ?? []) {
      if (loadedFontFacesRef.current.has(font.id)) continue;
      const familyName = getCustomFontFamilyName(font.id);
      const face = new FontFace(familyName, `url("${font.dataUrl}")`);
      void face.load().then((loadedFace) => {
        // A font may have been removed while Chromium was decoding it.
        if (!customFontsRef.current.some((entry) => entry.id === font.id)) return;
        registerBrowserFont(loadedFace);
        loadedFontFacesRef.current.set(font.id, loadedFace);
        setDocument((current) => ({ ...current, customFonts: [...current.customFonts] }));
      }).catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error);
        setNotice(`글꼴 ${font.name}을 불러오지 못했습니다: ${detail}`);
      });
    }
  }, [document.customFonts]);

  const filteredItems = useMemo(() => {
    const query = itemSearch.trim().toLocaleLowerCase();
    return itemLibrary.filter((item) => {
      const categoryMatches = itemCategory === "전체" || item.category === itemCategory;
      const localizedName = itemLabels[item.material] ?? item.label;
      const queryMatches = !query || `${localizedName} ${item.label} ${item.material}`.toLocaleLowerCase().includes(query);
      return categoryMatches && queryMatches;
    });
  }, [itemSearch, itemCategory, itemLabels, itemLibrary]);

  useEffect(() => {
    if (!catalogueLoaded) return;
    const requested = new Set<string>();
    for (const item of filteredItems.slice(0, displayLimit)) requested.add(item.material);
    for (const slot of document.slots) requested.add(slot.material);
    const requestRevision = catalogueRevisionRef.current;
    const pendingKey = (material: string) => `${requestRevision}|${material}`;
    const needed = [...requested].filter((material) =>
      !textureLookupDone[material] && !pendingTextureRequestsRef.current.has(pendingKey(material))
    );
    if (needed.length === 0) return;
    const batch = needed.slice(0, ITEM_TEXTURE_BATCH_SIZE);
    batch.forEach((material) => pendingTextureRequestsRef.current.add(pendingKey(material)));

    void window.mgui.getItemTextures(batch, requestRevision)
      .then((result) => {
        if (requestRevision !== catalogueRevisionRef.current || result.stale) return;
        if (result.error) throw new Error(result.error);
        const found = result.items ?? [];
        setItemTextures((current) => {
          const next = { ...current };
          for (const item of found) if (item.layers.length > 0) next[item.material] = item.layers;
          return next;
        });
        setItemRenderNotes((current) => {
          const next = { ...current };
          for (const item of found) {
            if (item.note) next[item.material] = item.note;
          }
          return next;
        });
        setTextureLookupDone((current) => {
          const next = { ...current };
          for (const material of batch) next[material] = true;
          return next;
        });
      })
      .catch((error) => {
        if (requestRevision !== catalogueRevisionRef.current) return;
        const detail = error instanceof Error ? error.message : String(error);
        setNotice(`아이템 텍스처를 가져오지 못했습니다: ${detail}`);
        setTextureLookupDone((current) => {
          const next = { ...current };
          for (const material of batch) next[material] = true;
          return next;
        });
      })
      .finally(() => batch.forEach((material) => pendingTextureRequestsRef.current.delete(pendingKey(material))));
  }, [catalogueLoaded, filteredItems, displayLimit, document.slots, textureLookupDone]);

  const updateDocument = useCallback((patch: Partial<GuiDocument>) => {
    setDocument((current) => ({ ...current, ...patch, updatedAt: new Date().toISOString() }));
  }, []);

  const updateSlot = useCallback((patch: Partial<GuiSlot>) => {
    if (!selectedSlotId) return;
    setDocument((current) => ({
      ...current,
      updatedAt: new Date().toISOString(),
      slots: current.slots.map((slot) => slot.id === selectedSlotId ? { ...slot, ...patch } : slot)
    }));
  }, [selectedSlotId]);

  const createAtIndex = useCallback((slotIndex: number) => {
    const existing = document.slots.find((slot) => slot.slotIndex === slotIndex);
    if (existing) {
      setSelectedTextId(null);
      setSelectedObjectId(null);
      setSelectedSlotId(existing.id);
      return;
    }
    const slot = createSlot(slotIndex, document.kind, document.rows, document.canvas.showPlayerInventory);
    if (activeMaterial) slot.material = activeMaterial;
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setSelectedSlotId(slot.id);
    setDocument((current) => {
      if (current.slots.some((entry) => entry.slotIndex === slotIndex)) return current;
      return {
        ...current,
        rows: Math.max(current.rows, Math.floor(slotIndex / 9) + 1),
        slots: [...current.slots, slot],
        updatedAt: new Date().toISOString()
      };
    });
    setNotice(`${slotIndex}번 슬롯을 만들었습니다.`);
  }, [activeMaterial, document.kind, document.rows, document.slots, document.canvas.showPlayerInventory]);

  const placeItem = useCallback((slotIndex: number, material: string) => {
    const existing = document.slots.find((slot) => slot.slotIndex === slotIndex);
    if (existing) {
      setDocument((current) => ({
        ...current,
        slots: current.slots.map((slot) => slot.id === existing.id ? { ...slot, material } : slot),
        updatedAt: new Date().toISOString()
      }));
      setSelectedSlotId(existing.id);
      setSelectedObjectId(null);
    } else {
      const slot = createSlot(slotIndex, document.kind, document.rows, document.canvas.showPlayerInventory);
      slot.material = material;
      setDocument((current) => ({
        ...current,
        rows: Math.max(current.rows, Math.floor(slotIndex / 9) + 1),
        slots: [...current.slots, slot],
        updatedAt: new Date().toISOString()
      }));
      setSelectedSlotId(slot.id);
      setSelectedObjectId(null);
    }
    setSelectedTextId(null);
    const itemName = itemLibrary.find((item) => item.material === material)?.label ?? material;
    setNotice(`${slotIndex}번 슬롯에 ${itemName} 배치`);
  }, [document.kind, document.rows, document.slots, document.canvas.showPlayerInventory, itemLibrary]);

  const addMaterialToNextSlot = useCallback((material: string) => {
    const used = new Set([...document.slots.map((slot) => slot.slotIndex), ...document.canvas.hiddenSlotIndices]);
    let nextIndex = -1;
    for (let index = 0; index < document.rows * 9; index += 1) {
      if (!used.has(index)) { nextIndex = index; break; }
    }
    if (nextIndex < 0) {
      setNotice("현재 인벤토리에 빈 슬롯이 없습니다. 행 수를 늘리거나 기존 슬롯을 삭제해 주세요.");
      return;
    }
    const slot = createSlot(nextIndex, document.kind, document.rows, document.canvas.showPlayerInventory);
    slot.material = material;
    setDocument((current) => ({ ...current, slots: [...current.slots, slot], updatedAt: new Date().toISOString() }));
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setSelectedSlotId(slot.id);
    setLeftTab("slots");
    setActiveTool("select");
    const itemName = itemLibrary.find((item) => item.material === material)?.label ?? material;
    setNotice(`${itemName}을(를) ${nextIndex}번 슬롯에 추가했습니다.`);
  }, [document.kind, document.rows, document.slots, document.canvas.showPlayerInventory, itemLibrary]);

  const addSlot = useCallback(() => {
    const used = new Set([...document.slots.map((slot) => slot.slotIndex), ...document.canvas.hiddenSlotIndices]);
    let nextIndex = -1;
    for (let index = 0; index < document.rows * 9; index += 1) {
      if (!used.has(index)) { nextIndex = index; break; }
    }
    if (nextIndex < 0) {
      setNotice("현재 인벤토리에 빈 슬롯이 없습니다. 행 수를 늘려 주세요.");
      return;
    }
    createAtIndex(nextIndex);
    setNotice(`슬롯 ${nextIndex}번을 추가했습니다.`);
  }, [document.rows, document.slots, createAtIndex]);

  const loadTemplate = useCallback(() => {
    const rawSlots = createTemplateSlots(document.kind);
    const highestIndex = rawSlots.reduce((highest, slot) => Math.max(highest, slot.slotIndex), -1);
    const targetRows = Math.max(document.rows, Math.floor(highestIndex / 9) + 1);
    const slots = rawSlots.map((slot) => {
      const position = defaultSlotPosition(slot.slotIndex, targetRows, document.canvas.showPlayerInventory);
      return { ...slot, x: position.x, y: position.y };
    });
    setDocument((current) => ({
      ...current,
      slots,
      rows: targetRows,
      updatedAt: new Date().toISOString()
    }));
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setSelectedSlotId(slots[0]?.id ?? null);
    setLeftTab("slots");
    setActiveTool("select");
    setNotice(`${GUI_KIND_LABELS[document.kind]} 샘플 메뉴를 불러왔습니다.`);
  }, [document.kind, document.rows, document.canvas.showPlayerInventory]);

  const fillEmptySlots = useCallback(() => {
    const occupied = new Set(document.slots.map((slot) => slot.slotIndex));
    const additions: GuiSlot[] = [];
    for (let index = 0; index < document.rows * 9; index += 1) {
      if (occupied.has(index)) continue;
      const slot = createSlot(index, document.kind, document.rows, document.canvas.showPlayerInventory);
      slot.material = "minecraft:gray_stained_glass_pane";
      slot.displayName = " ";
      additions.push(slot);
    }
    setDocument((current) => ({ ...current, slots: [...current.slots, ...additions], updatedAt: new Date().toISOString() }));
    setSelectedSlotId(null);
    setNotice(`${additions.length}개 빈 슬롯을 회색 유리판으로 채웠습니다.`);
  }, [document.kind, document.rows, document.slots, document.canvas.showPlayerInventory]);

  const addBorder = useCallback(() => {
    const occupied = new Set(document.slots.map((slot) => slot.slotIndex));
    const perimeter = new Set<number>();
    for (let column = 0; column < 9; column += 1) {
      perimeter.add(column);
      perimeter.add((document.rows - 1) * 9 + column);
    }
    for (let row = 0; row < document.rows; row += 1) {
      perimeter.add(row * 9);
      perimeter.add(row * 9 + 8);
    }
    const additions: GuiSlot[] = [];
    perimeter.forEach((index) => {
      if (occupied.has(index)) return;
      const slot = createSlot(index, document.kind, document.rows, document.canvas.showPlayerInventory);
      slot.material = "minecraft:gray_stained_glass_pane";
      slot.displayName = " ";
      additions.push(slot);
    });
    setDocument((current) => ({ ...current, slots: [...current.slots, ...additions], updatedAt: new Date().toISOString() }));
    setNotice(`테두리 슬롯 ${additions.length}개를 추가했습니다.`);
  }, [document.kind, document.rows, document.slots, document.canvas.showPlayerInventory]);

  const clearAllSlots = useCallback(() => {
    setDocument((current) => ({ ...current, slots: [], updatedAt: new Date().toISOString() }));
    setSelectedSlotId(null);
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setNotice("모든 슬롯을 비웠습니다.");
  }, []);

  const deleteSelectedSlot = useCallback(() => {
    if (!selectedSlotId) {
      setNotice("삭제할 슬롯을 먼저 선택해 주세요.");
      return;
    }
    const deleted = document.slots.find((slot) => slot.id === selectedSlotId);
    setDocument((current) => ({
      ...current,
      slots: current.slots.filter((slot) => slot.id !== selectedSlotId),
      updatedAt: new Date().toISOString()
    }));
    setSelectedSlotId(null);
    setNotice(deleted ? `${deleted.slotIndex}번 슬롯을 삭제했습니다.` : "슬롯을 삭제했습니다.");
  }, [document.slots, selectedSlotId]);

  const toggleBulkSlotSelection = useCallback((slotId: string, checked: boolean) => {
    const nextIds = checked
      ? (bulkSelectedSlotIds.includes(slotId) ? bulkSelectedSlotIds : [...bulkSelectedSlotIds, slotId])
      : bulkSelectedSlotIds.filter((id) => id !== slotId);
    setBulkSelectedSlotIds(nextIds);
    if (checked) {
      setSelectedTextId(null);
      setSelectedObjectId(null);
      setSelectedSlotId(slotId);
    } else if (selectedSlotId === slotId) {
      setSelectedSlotId(nextIds[nextIds.length - 1] ?? null);
    }
  }, [bulkSelectedSlotIds, selectedSlotId]);

  const selectAllSlotsForBulk = useCallback(() => {
    const nextIds = document.slots.map((slot) => slot.id);
    bulkSelectionAnchorIdRef.current = nextIds[0] ?? null;
    setBulkSelectedSlotIds(nextIds);
    if (document.slots.length > 0) {
      setSelectedTextId(null);
      setSelectedObjectId(null);
      setSelectedSlotId(document.slots[0].id);
    }
    setNotice(`전체 슬롯 ${nextIds.length}개를 선택했습니다.`);
  }, [document.slots]);

  const selectFilteredSlotsForBulk = useCallback(() => {
    const query = slotListSearch.trim().toLocaleLowerCase();
    const matchingSlots = document.slots
      .filter((slot) => {
        const localizedName = itemLabels[slot.material]
          ?? itemLibrary.find((item) => item.material === slot.material)?.label
          ?? slot.material;
        const searchableText = [
          String(slot.slotIndex),
          slot.material,
          localizedName,
          slot.displayName,
          ...(slot.lore ?? [])
        ].join(" ").toLocaleLowerCase();
        return !query || searchableText.includes(query);
      })
      .sort((left, right) => left.slotIndex - right.slotIndex);

    bulkSelectionAnchorIdRef.current = matchingSlots[0]?.id ?? null;
    setBulkSelectedSlotIds(matchingSlots.map((slot) => slot.id));
    if (matchingSlots.length > 0) {
      setSelectedTextId(null);
      setSelectedObjectId(null);
      setSelectedSlotId(matchingSlots[0].id);
      setNotice(`검색 결과 ${matchingSlots.length}개 슬롯을 선택했습니다.`);
    } else {
      setNotice("선택할 검색 결과가 없습니다.");
    }
  }, [document.slots, itemLabels, itemLibrary, slotListSearch]);






  const clearBulkSlotSelection = useCallback(() => {
    bulkSelectionAnchorIdRef.current = null;
    setBulkSelectedSlotIds([]);
    setSelectedSlotId(null);
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setNotice("다중 선택과 현재 슬롯 선택을 모두 해제했습니다.");
  }, []);

  const deleteBulkSelectedSlots = useCallback(() => {
    if (bulkSelectedSlotIds.length === 0) {
      setNotice("먼저 여러 슬롯을 선택해 주세요.");
      return;
    }
    const selectedIds = new Set(bulkSelectedSlotIds);
    const removedCount = document.slots.filter((slot) => selectedIds.has(slot.id)).length;
    if (removedCount === 0) {
      setBulkSelectedSlotIds([]);
      setNotice("선택된 슬롯이 없습니다.");
      return;
    }
    setDocument((current) => ({
      ...current,
      slots: current.slots.filter((slot) => !selectedIds.has(slot.id)),
      updatedAt: new Date().toISOString()
    }));
    setSelectedSlotId((current) => current && selectedIds.has(current) ? null : current);
    setBulkSelectedSlotIds([]);
    setNotice(`선택한 아이템 슬롯 ${removedCount}개를 삭제했습니다.`);
  }, [bulkSelectedSlotIds, document.slots]);

  const moveBulkSelectedSlots = useCallback((columnDelta: number, rowDelta: number) => {
    if (bulkSelectedSlotIds.length === 0) {
      setNotice("이동할 슬롯을 먼저 선택해 주세요.");
      return;
    }
    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록이 현재 슬롯과 일치하지 않습니다. 선택을 해제하고 다시 선택해 주세요.");
      return;
    }

    const targets = selectedSlots.map((slot) => {
      const nextColumn = (slot.slotIndex % 9) + columnDelta;
      const nextRow = Math.floor(slot.slotIndex / 9) + rowDelta;
      return { slot, nextColumn, nextRow, nextIndex: nextRow * 9 + nextColumn };
    });

    const outOfBounds = targets.some((target) =>
      target.nextColumn < 0 || target.nextColumn > 8 ||
      target.nextRow < 0 || target.nextRow >= document.rows
    );
    if (outOfBounds) {
      setNotice("선택한 슬롯 중 일부가 인벤토리 범위를 벗어나 이동할 수 없습니다.");
      return;
    }

    const targetIndices = new Set(targets.map((target) => target.nextIndex));
    if (targetIndices.size !== targets.length) {
      setNotice("이동 대상 슬롯이 서로 겹칩니다. 이동을 취소했습니다.");
      return;
    }

    const hiddenTarget = targets.find((target) => document.canvas.hiddenSlotIndices.includes(target.nextIndex));
    if (hiddenTarget) {
      setNotice(`이동 대상 ${hiddenTarget.nextIndex}번 슬롯은 가려져 있습니다. 먼저 해당 슬롯을 복원해 주세요.`);
      return;
    }

    const conflict = document.slots.find((slot) =>
      !selectedIds.has(slot.id) && targetIndices.has(slot.slotIndex)
    );
    if (conflict) {
      setNotice(`이동 대상 ${conflict.slotIndex}번 슬롯에 다른 아이템이 있어 이동할 수 없습니다.`);
      return;
    }

    const targetById = new Map(targets.map((target) => {
      const position = defaultSlotPosition(target.nextIndex, document.rows, document.canvas.showPlayerInventory);
      return [target.slot.id, { slotIndex: target.nextIndex, x: position.x, y: position.y }] as const;
    }));
    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) => {
        const target = targetById.get(slot.id);
        return target ? { ...slot, ...target } : slot;
      }),
      updatedAt: new Date().toISOString()
    }));
    setNotice(`선택한 슬롯 ${targets.length}개를 함께 이동했습니다.`);
  }, [bulkSelectedSlotIds, document.canvas.hiddenSlotIndices, document.canvas.showPlayerInventory, document.rows, document.slots]);


  const duplicateBulkSelectedSlots = useCallback(() => {
    if (bulkSelectedSlotIds.length === 0) {
      setNotice("복제할 슬롯을 먼저 여러 개 선택해 주세요.");
      return;
    }

    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots
      .filter((slot) => selectedIds.has(slot.id))
      .sort((left, right) => left.slotIndex - right.slotIndex);

    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    const occupiedIndices = new Set([
      ...document.slots.map((slot) => slot.slotIndex),
      ...document.canvas.hiddenSlotIndices
    ]);
    const availableIndices: number[] = [];
    for (let index = 0; index < document.rows * 9; index += 1) {
      if (!occupiedIndices.has(index)) availableIndices.push(index);
    }

    if (availableIndices.length < selectedSlots.length) {
      setNotice(`복제할 빈 슬롯이 부족합니다. 필요한 칸: ${selectedSlots.length}개 / 사용 가능한 칸: ${availableIndices.length}개`);
      return;
    }

    const duplicatedSlots = selectedSlots.map((source, index) => {
      const nextIndex = availableIndices[index];
      const copied = JSON.parse(JSON.stringify(source)) as GuiSlot;
      const position = defaultSlotPosition(nextIndex, document.rows, document.canvas.showPlayerInventory);
      return {
        ...copied,
        id: createId("slot"),
        slotIndex: nextIndex,
        x: position.x,
        y: position.y,
        additionalSlots: undefined
      } satisfies GuiSlot;
    });

    setDocument((current) => ({
      ...current,
      slots: [...current.slots, ...duplicatedSlots],
      updatedAt: new Date().toISOString()
    }));
    const duplicatedIds = duplicatedSlots.map((slot) => slot.id);
    setBulkSelectedSlotIds(duplicatedIds);
    setSelectedSlotId(duplicatedIds[0] ?? null);
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setActiveTool("select");
    setLeftTab("slots");
    setNotice(`선택한 슬롯 ${selectedSlots.length}개를 빈 슬롯 ${duplicatedSlots.map((slot) => slot.slotIndex).join(", ")}번에 복제했습니다.`);
  }, [bulkSelectedSlotIds, document.canvas.hiddenSlotIndices, document.canvas.showPlayerInventory, document.rows, document.slots]);

  const applyMaterialToBulkSelectedSlots = useCallback(() => {
    if (!activeMaterial) {
      setNotice("먼저 왼쪽 아이템 목록에서 적용할 아이템을 선택해 주세요.");
      return;
    }

    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        selectedIds.has(slot.id) ? { ...slot, material: activeMaterial } : slot
      ),
      updatedAt: new Date().toISOString()
    }));
    const itemLabel = itemLabels[activeMaterial]
      ?? itemLibrary.find((item) => item.material === activeMaterial)?.label
      ?? activeMaterial;
    setActiveTool("select");
    setNotice(`${itemLabel}을(를) 선택한 슬롯 ${selectedSlots.length}개에 적용했습니다. 다른 슬롯 설정은 유지됩니다.`);
  }, [activeMaterial, bulkSelectedSlotIds, document.slots, itemLabels, itemLibrary]);


  const applyAmountToBulkSelectedSlots = useCallback(() => {
    const amount = Number(bulkAmountInput);
    if (!Number.isInteger(amount) || amount < 1 || amount > 64) {
      setNotice("아이템 수량은 1~64 사이의 정수로 입력해 주세요.");
      return;
    }

    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        selectedIds.has(slot.id) ? { ...slot, amount, dynamicAmount: undefined } : slot
      ),
      updatedAt: new Date().toISOString()
    }));
    setNotice(`수량 ${amount}개를 선택한 슬롯 ${selectedSlots.length}개에 적용했습니다. 기존 동적 수량 설정은 해제했습니다.`);
  }, [bulkAmountInput, bulkSelectedSlotIds, document.slots]);

  const applyDisplayNameToBulkSelectedSlots = useCallback(() => {
    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        selectedIds.has(slot.id) ? { ...slot, displayName: bulkDisplayNameInput } : slot
      ),
      updatedAt: new Date().toISOString()
    }));
    setNotice(
      bulkDisplayNameInput
        ? `표시 이름을 선택한 슬롯 ${selectedSlots.length}개에 적용했습니다.`
        : `선택한 슬롯 ${selectedSlots.length}개의 표시 이름을 비워 기본 아이템 이름을 사용하도록 했습니다.`
    );
  }, [bulkDisplayNameInput, bulkSelectedSlotIds, document.slots]);

  const applyLoreToBulkSelectedSlots = useCallback(() => {
    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    const lore = bulkLoreInput.length > 0 ? bulkLoreInput.split(String.fromCharCode(10)) : [];
    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        selectedIds.has(slot.id) ? { ...slot, lore } : slot
      ),
      updatedAt: new Date().toISOString()
    }));
    setNotice(
      lore.length > 0
        ? `설명 ${lore.length}줄을 선택한 슬롯 ${selectedSlots.length}개에 적용했습니다.`
        : `선택한 슬롯 ${selectedSlots.length}개의 설명을 모두 지웠습니다.`
    );
  }, [bulkLoreInput, bulkSelectedSlotIds, document.slots]);

  const applyClickActionToBulkSelectedSlots = useCallback(() => {
    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    const actionValue = BULK_ACTIONS_WITHOUT_VALUE.includes(bulkActionType)
      ? ""
      : bulkActionValue;

    if (bulkActionType === "custom_actions") {
      const actionLines = actionValue
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (actionLines.length === 0) {
        setNotice("순차 실행할 액션을 한 줄 이상 입력해 주세요.");
        return;
      }
      if (actionLines.length > 32) {
        setNotice("순차 실행 액션은 최대 32줄까지 적용할 수 있습니다.");
        return;
      }
      const invalidLine = actionLines.find((line) =>
        line.length > 512 || !/^\[[a-zA-Z0-9_:-]{1,64}\](?:\s|$)/.test(line)
      );
      if (invalidLine) {
        setNotice("각 액션은 [message] 또는 [console] 형식으로 시작해야 하며 한 줄 512자 이내여야 합니다.");
        return;
      }
    }
    const actionPatch: Partial<GuiSlot> = bulkClickSide === "left"
      ? { leftClickActionType: bulkActionType, leftClickActionValue: actionValue }
      : bulkClickSide === "right"
        ? { rightClickActionType: bulkActionType, rightClickActionValue: actionValue }
        : bulkClickSide === "shiftLeft"
          ? { shiftLeftClickActionType: bulkActionType, shiftLeftClickActionValue: actionValue }
          : bulkClickSide === "shiftRight"
            ? { shiftRightClickActionType: bulkActionType, shiftRightClickActionValue: actionValue }
            : { middleClickActionType: bulkActionType, middleClickActionValue: actionValue };

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        selectedIds.has(slot.id) ? { ...slot, ...actionPatch } : slot
      ),
      updatedAt: new Date().toISOString()
    }));

    const actionLabel = BULK_CLICK_ACTION_GROUPS
      .flatMap((group) => group.options)
      .find((option) => option.value === bulkActionType)?.label ?? "클릭 동작";
    const sideLabel = BULK_CLICK_SIDE_OPTIONS.find((option) => option.value === bulkClickSide)?.label ?? "클릭";
    setNotice(
      bulkActionType === "none"
        ? `선택 슬롯 ${selectedSlots.length}개의 ${sideLabel} 동작을 해제했습니다.`
        : `${sideLabel}에 ${actionLabel} 동작을 선택 슬롯 ${selectedSlots.length}개에 적용했습니다.`
    );
  }, [bulkActionType, bulkActionValue, bulkClickSide, bulkSelectedSlotIds, document.slots]);

  const applyClickPermissionToBulkSelectedSlots = useCallback(() => {
    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("선택 목록과 현재 슬롯이 일치하지 않습니다. 선택을 해제하고 다시 시도해 주세요.");
      return;
    }

    const permission = bulkClickPermissionInput.trim().slice(0, 128) || undefined;
    const permissionPatch: Partial<GuiSlot> = bulkClickSide === "left"
      ? { leftClickPermission: permission }
      : bulkClickSide === "right"
        ? { rightClickPermission: permission }
        : bulkClickSide === "shiftLeft"
          ? { shiftLeftClickPermission: permission }
          : bulkClickSide === "shiftRight"
            ? { shiftRightClickPermission: permission }
            : { middleClickPermission: permission };

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        selectedIds.has(slot.id) ? { ...slot, ...permissionPatch } : slot
      ),
      updatedAt: new Date().toISOString()
    }));

    const sideLabel = BULK_CLICK_SIDE_OPTIONS.find((option) => option.value === bulkClickSide)?.label ?? "클릭";
    setNotice(
      permission
        ? `${sideLabel} 권한 "${permission}"을(를) 선택 슬롯 ${selectedSlots.length}개에 적용했습니다.`
        : `선택 슬롯 ${selectedSlots.length}개의 ${sideLabel} 권한 제한을 해제했습니다.`
    );
  }, [bulkClickPermissionInput, bulkClickSide, bulkSelectedSlotIds, document.slots]);

  const applyClickRequirementsFromSource = useCallback(() => {
    const source = document.slots.find((slot) => slot.id === bulkRequirementSourceSlotId);
    if (!source) {
      setNotice("조건을 가져올 원본 슬롯을 먼저 선택해 주세요.");
      return;
    }

    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("조건을 적용할 슬롯을 선택해 주세요. 선택 목록이 현재 슬롯과 일치하지 않습니다.");
      return;
    }

    const sourceRequirements = source.clickRequirements?.[bulkRequirementSide] ?? [];
    const copiedRequirements: GuiClickRequirement[] = sourceRequirements.map((requirement) => ({
      ...requirement,
      itemLore: requirement.itemLore ? [...requirement.itemLore] : undefined
    }));
    const sourceMinimum = source.clickRequirementMinimums?.[bulkRequirementSide] ?? sourceRequirements.length;
    const safeMinimum = copiedRequirements.length > 0
      ? Math.max(1, Math.min(sourceMinimum, copiedRequirements.length))
      : undefined;

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) => {
        if (!selectedIds.has(slot.id)) return slot;

        const nextRequirements = { ...(slot.clickRequirements ?? {}) };
        const nextMinimums = { ...(slot.clickRequirementMinimums ?? {}) };

        if (copiedRequirements.length > 0) {
          nextRequirements[bulkRequirementSide] = copiedRequirements.map((requirement) => ({
            ...requirement,
            itemLore: requirement.itemLore ? [...requirement.itemLore] : undefined
          }));
          nextMinimums[bulkRequirementSide] = safeMinimum as number;
        } else {
          delete nextRequirements[bulkRequirementSide];
          delete nextMinimums[bulkRequirementSide];
        }

        return {
          ...slot,
          clickRequirements: Object.keys(nextRequirements).length > 0 ? nextRequirements : undefined,
          clickRequirementMinimums: Object.keys(nextMinimums).length > 0 ? nextMinimums : undefined
        };
      }),
      updatedAt: new Date().toISOString()
    }));

    const sideLabel = BULK_REQUIREMENT_SIDE_OPTIONS.find((option) => option.value === bulkRequirementSide)?.label ?? "클릭";
    setNotice(
      copiedRequirements.length > 0
        ? `슬롯 ${source.slotIndex}의 ${sideLabel} 조건 ${copiedRequirements.length}개와 통과 기준(${safeMinimum}개 이상)을 선택 슬롯 ${selectedSlots.length}개에 복사했습니다.`
        : `슬롯 ${source.slotIndex}에 ${sideLabel} 조건이 없어 선택 슬롯 ${selectedSlots.length}개의 해당 조건을 모두 지웠습니다.`
    );
  }, [bulkRequirementSide, bulkRequirementSourceSlotId, bulkSelectedSlotIds, document.slots]);

  const arrangeBulkSelectedSlots = useCallback(() => {
    const startIndex = Number(bulkStartSlotInput);
    if (!Number.isInteger(startIndex) || startIndex < 0) {
      setNotice("시작 슬롯 번호는 0 이상의 정수로 입력해 주세요.");
      return;
    }

    const selectedIds = new Set(bulkSelectedSlotIds);
    const selectedSlots = document.slots
      .filter((slot) => selectedIds.has(slot.id))
      .sort((left, right) => left.slotIndex - right.slotIndex);

    if (selectedSlots.length === 0 || selectedSlots.length !== selectedIds.size) {
      setNotice("연속 배치할 슬롯을 선택해 주세요. 선택 목록이 현재 슬롯과 일치하지 않습니다.");
      return;
    }

    const lastIndex = startIndex + selectedSlots.length - 1;
    if (lastIndex >= document.rows * 9) {
      setNotice(`선택 슬롯 ${selectedSlots.length}개를 배치하려면 ${startIndex}~${lastIndex}번 칸이 필요합니다. 현재 GUI 범위는 0~${document.rows * 9 - 1}번입니다.`);
      return;
    }

    const targetIndices = selectedSlots.map((_, index) => startIndex + index);
    const hiddenTarget = targetIndices.find((index) => document.canvas.hiddenSlotIndices.includes(index));
    if (hiddenTarget !== undefined) {
      setNotice(`배치 대상 ${hiddenTarget}번 슬롯이 가려져 있습니다. 먼저 해당 슬롯을 복원해 주세요.`);
      return;
    }

    const targetIndexSet = new Set(targetIndices);
    const conflict = document.slots.find((slot) =>
      !selectedIds.has(slot.id) && targetIndexSet.has(slot.slotIndex)
    );
    if (conflict) {
      setNotice(`배치 대상 ${conflict.slotIndex}번 슬롯에 선택하지 않은 아이템이 있어 연속 배치할 수 없습니다.`);
      return;
    }

    const targetById = new Map(selectedSlots.map((slot, index) => {
      const slotIndex = startIndex + index;
      const position = defaultSlotPosition(slotIndex, document.rows, document.canvas.showPlayerInventory);
      return [slot.id, { slotIndex, x: position.x, y: position.y }] as const;
    }));

    setDocument((current) => ({
      ...current,
      slots: current.slots.map((slot) => {
        const target = targetById.get(slot.id);
        return target ? { ...slot, ...target } : slot;
      }),
      updatedAt: new Date().toISOString()
    }));

    setNotice(`선택한 슬롯 ${selectedSlots.length}개를 기존 번호순으로 ${startIndex}~${lastIndex}번에 연속 배치했습니다.`);
  }, [bulkSelectedSlotIds, bulkStartSlotInput, document.canvas.hiddenSlotIndices, document.canvas.showPlayerInventory, document.rows, document.slots]);

  const duplicateSelectedSlot = useCallback(() => {
    const source = document.slots.find((slot) => slot.id === selectedSlotId);
    if (!source) {
      setNotice("복제할 아이템 슬롯을 먼저 선택해 주세요.");
      return;
    }

    const occupied = new Set([
      ...document.slots.map((slot) => slot.slotIndex),
      ...document.canvas.hiddenSlotIndices
    ]);
    let nextIndex = -1;
    for (let index = 0; index < document.rows * 9; index += 1) {
      if (!occupied.has(index)) {
        nextIndex = index;
        break;
      }
    }
    if (nextIndex < 0) {
      setNotice("복제할 빈 슬롯이 없습니다. 인벤토리 행 수를 늘리거나 사용하지 않는 슬롯을 비워 주세요.");
      return;
    }

    const copied = JSON.parse(JSON.stringify(source)) as GuiSlot;
    const position = defaultSlotPosition(nextIndex, document.rows, document.canvas.showPlayerInventory);
    const duplicated: GuiSlot = {
      ...copied,
      id: createId("slot"),
      slotIndex: nextIndex,
      x: position.x,
      y: position.y,
      additionalSlots: undefined
    };

    setDocument((current) => {
      if (current.slots.some((slot) => slot.slotIndex === nextIndex) || current.slots.length >= 54) {
        return current;
      }
      return {
        ...current,
        slots: [...current.slots, duplicated],
        updatedAt: new Date().toISOString()
      };
    });
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setSelectedSlotId(duplicated.id);
    setActiveTool("select");
    setLeftTab("slots");
    setNotice(`슬롯 ${source.slotIndex}의 설정을 ${nextIndex}번 슬롯으로 복제했습니다.`);
  }, [document.canvas.hiddenSlotIndices, document.canvas.showPlayerInventory, document.rows, document.slots, selectedSlotId]);


  const moveSlot = useCallback((slotId: string, targetSlotIndex: number) => {
    setDocument((current) => {
      const moving = current.slots.find((slot) => slot.id === slotId);
      if (!moving || targetSlotIndex < 0 || targetSlotIndex >= current.rows * 9) return current;
      if (moving.slotIndex === targetSlotIndex) return current;
      const target = current.slots.find((slot) => slot.slotIndex === targetSlotIndex);
      const movingPosition = defaultSlotPosition(targetSlotIndex, current.rows, current.canvas.showPlayerInventory);
      const originPosition = defaultSlotPosition(moving.slotIndex, current.rows, current.canvas.showPlayerInventory);
      const nextSlots = current.slots.map((slot) => {
        if (slot.id === moving.id) {
          return { ...slot, slotIndex: targetSlotIndex, x: movingPosition.x, y: movingPosition.y };
        }
        if (target && slot.id === target.id) {
          return { ...slot, slotIndex: moving.slotIndex, x: originPosition.x, y: originPosition.y };
        }
        return slot;
      });
      return { ...current, slots: nextSlots, updatedAt: new Date().toISOString() };
    });
    setNotice(`슬롯 ${targetSlotIndex}번 위치로 이동했습니다. 사용 중인 슬롯이면 두 아이템의 위치를 교환합니다.`);
  }, []);

  const changeSlotIndex = useCallback((nextIndex: number) => {
    if (!selectedSlotId || !Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex > 53) return;
    const occupied = document.slots.some((slot) => slot.slotIndex === nextIndex && slot.id !== selectedSlotId);
    if (occupied) {
      setNotice(`${nextIndex}번 슬롯은 이미 사용 중입니다.`);
      return;
    }
    const nextRows = Math.max(document.rows, Math.floor(nextIndex / 9) + 1);
    setDocument((current) => ({
      ...current,
      rows: nextRows,
      slots: current.slots.map((slot) => {
        const slotIndex = slot.id === selectedSlotId ? nextIndex : slot.slotIndex;
        const position = defaultSlotPosition(slotIndex, nextRows, current.canvas.showPlayerInventory);
        return { ...slot, slotIndex, x: position.x, y: position.y };
      }),
      updatedAt: new Date().toISOString()
    }));
    setNotice(`슬롯 번호를 ${nextIndex}번으로 변경했습니다.`);
  }, [document.rows, document.slots, selectedSlotId]);

  const changeRows = useCallback((rows: number) => {
    const highestSlotIndex = document.slots.reduce((highest, slot) => Math.max(highest, slot.slotIndex), -1);
    if (highestSlotIndex >= rows * 9) {
      setNotice(`${highestSlotIndex}번 슬롯이 있어 ${rows}행으로 줄일 수 없습니다. 슬롯을 먼저 이동하거나 삭제해 주세요.`);
      return;
    }
    const movedSlots = document.slots.map((slot) => {
      const nextDefault = defaultSlotPosition(slot.slotIndex, rows, document.canvas.showPlayerInventory);
      return { ...slot, x: nextDefault.x, y: nextDefault.y };
    });
    updateDocument({ rows, slots: movedSlots });
  }, [document.rows, document.slots, document.canvas.showPlayerInventory, updateDocument]);

  const togglePlayerInventory = useCallback((enabled: boolean) => {
    setDocument((current) => {
      if (current.canvas.showPlayerInventory === enabled) return current;
      const slots = current.slots.map((slot) => {
        const position = defaultSlotPosition(slot.slotIndex, current.rows, enabled);
        return { ...slot, x: position.x, y: position.y };
      });
      return {
        ...current,
        canvas: { ...current.canvas, showPlayerInventory: enabled },
        slots,
        updatedAt: new Date().toISOString()
      };
    });
    setNotice(enabled
      ? "플레이어 인벤토리 미리보기를 켰습니다. 체스트 아래에 27칸과 핫바 9칸을 표시합니다."
      : "플레이어 인벤토리 슬롯/제목을 숨겼습니다. 하단 프레임 7px는 유지됩니다.");
  }, []);

  const toggleHiddenSlots = useCallback((slotIndices: number[]) => {
    const validIndices = [...new Set(slotIndices.filter((index) => Number.isInteger(index) && index >= 0 && index < document.rows * 9))];
    if (validIndices.length === 0) return;
    setDocument((current) => {
      const hidden = new Set(current.canvas.hiddenSlotIndices ?? []);
      const shouldHide = validIndices.some((index) => !hidden.has(index));
      for (const index of validIndices) {
        if (shouldHide) hidden.add(index);
        else hidden.delete(index);
      }
      return {
        ...current,
        canvas: { ...current.canvas, hiddenSlotIndices: [...hidden].sort((a, b) => a - b) },
        updatedAt: new Date().toISOString()
      };
    });
    setNotice(validIndices.length === 1
      ? (document.canvas.hiddenSlotIndices.includes(validIndices[0]) ? `${validIndices[0]}번 슬롯을 표시합니다.` : `${validIndices[0]}번 슬롯을 가렸습니다.`)
      : `${validIndices.length}개 슬롯의 표시 상태를 변경했습니다.`);
  }, [document.canvas.hiddenSlotIndices, document.rows]);

  const restoreAllHiddenSlots = useCallback(() => {
    const count = document.canvas.hiddenSlotIndices.length;
    if (count === 0) return;
    updateDocument({ canvas: { ...document.canvas, hiddenSlotIndices: [] } });
    setNotice(`숨겨둔 슬롯 ${count}개를 모두 복원했습니다.`);
  }, [document.canvas, updateDocument]);

  const changeKind = useCallback((kind: GuiKind) => {
    const next = createDefaultDocument(kind);
    setDocument(next);
    setSelectedSlotId(null);
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setActiveMaterial(null);
    setActiveTool("select");
    setZoom(2.7);
    setNotice(`${GUI_KIND_LABELS[kind]} 템플릿으로 새 문서를 만들었습니다.`);
  }, []);

  const importCustomFont = useCallback(async (file: File | undefined) => {
    if (!file) return;
    const mimeType = getFontMimeType(file.name);
    if (!mimeType) {
      setNotice("지원하지 않는 글꼴입니다. TTF, OTF, WOFF, WOFF2 파일을 선택해 주세요.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_CUSTOM_FONT_BYTES) {
      setNotice("글꼴 파일은 1바이트 이상, 파일당 최대 8MB까지 추가할 수 있습니다.");
      return;
    }
    if (document.customFonts.length >= MAX_CUSTOM_FONT_COUNT) {
      setNotice(`사용자 글꼴은 한 프로젝트에 최대 ${MAX_CUSTOM_FONT_COUNT}개까지 등록할 수 있습니다.`);
      return;
    }
    const currentBytes = document.customFonts.reduce((total, font) => total + font.sizeBytes, 0);
    if (currentBytes + file.size > MAX_CUSTOM_FONT_TOTAL_BYTES) {
      setNotice("프로젝트에 포함할 사용자 글꼴의 총 용량은 24MB까지입니다.");
      return;
    }
    try {
      setBusy(true);
      setNotice(`${file.name} 글꼴을 읽고 사용할 수 있는지 확인하고 있습니다...`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dataUrl = `data:${mimeType};base64,${bytesToBase64(bytes)}`;
      const id = createId("font");
      const fontName = file.name.replace(/\.(ttf|otf|woff2?)$/i, "").slice(0, 80) || "사용자 글꼴";
      const familyName = getCustomFontFamilyName(id);
      const face = new FontFace(familyName, `url("${dataUrl}")`);
      const loadedFace = await face.load();
      registerBrowserFont(loadedFace);
      loadedFontFacesRef.current.set(id, loadedFace);
      const customFont: GuiCustomFont = { id, name: fontName, fileName: file.name, mimeType, dataUrl, sizeBytes: file.size };
      setDocument((current) => ({
        ...current,
        customFonts: [...current.customFonts, customFont],
        updatedAt: new Date().toISOString()
      }));
      setNotice(`${fontName} 글꼴을 추가했습니다. 글꼴 선택 목록에서 적용할 수 있습니다. 파일은 프로젝트 JSON에 포함됩니다.`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`글꼴을 읽지 못했습니다. 지원되는 TTF/OTF/WOFF/WOFF2 파일인지 확인해 주세요: ${detail}`);
    } finally {
      setBusy(false);
    }
  }, [document.customFonts]);

  const removeCustomFont = useCallback((fontId: string) => {
    const font = document.customFonts.find((entry) => entry.id === fontId);
    if (!font) return;
    const face = loadedFontFacesRef.current.get(fontId);
    if (face) unregisterBrowserFont(face);
    loadedFontFacesRef.current.delete(fontId);
    const fallback = "malgun" as const;
    setDocument((current) => ({
      ...current,
      customFonts: current.customFonts.filter((entry) => entry.id !== fontId),
      canvas: { ...current.canvas, titleFontFamily: current.canvas.titleFontFamily === `custom:${fontId}` ? fallback : current.canvas.titleFontFamily },
      designObjects: current.designObjects.map((object) => {
        if (!("fontFamily" in object) || object.fontFamily !== `custom:${fontId}`) return object;
        return { ...object, fontFamily: fallback } as GuiDesignObject;
      }),
      updatedAt: new Date().toISOString()
    }));
    setNotice(`${font.name} 글꼴을 프로젝트에서 제거했습니다. 이 글꼴을 사용하던 객체는 맑은 고딕으로 변경했습니다.`);
  }, [document.customFonts]);

  const saveJson = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const content = JSON.stringify({ ...document, updatedAt: new Date().toISOString() }, null, 2);
      const result = await window.mgui.saveJson({
        suggestedName: `${document.name.replace(/[\\/:*?"<>|]/g, "_") || "mgui-project"}.json`,
        content
      });
      if (result.error) throw new Error(result.error);
      setNotice(result.canceled ? "저장을 취소했습니다." : `JSON 프로젝트를 저장했습니다${result.filePath ? `: ${result.filePath}` : "."}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`JSON 저장 실패: ${detail}`);
    } finally {
      setBusy(false);
    }
  };

  const openJson = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await window.mgui.openJson();
      if (result.error) throw new Error(result.error);
      if (result.canceled || !result.content) {
        setNotice("불러오기를 취소했습니다.");
        return;
      }
      const parsed = validateGuiDocument(JSON.parse(result.content));
      setDocument(parsed);
      setSelectedSlotId(null);
      setSelectedTextId(null);
      setSelectedObjectId(null);
      setActiveTool("select");
      setActiveMaterial(null);
      setNotice(`${result.fileName ?? "JSON 프로젝트"} 파일을 불러왔습니다.`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`JSON 불러오기 실패: ${detail}`);
    } finally {
      setBusy(false);
    }
  };

  const newDocument = () => {
    changeKind(document.kind);
    setNotice("현재 GUI 종류의 새 문서를 만들었습니다.");
  };

  const getItemLabel = (material: string) => {
    return itemLabels[material] ?? itemLibrary.find((item) => item.material === material)?.label ?? material;
  };
  const filteredSlotList = useMemo(() => {
    const query = slotListSearch.trim().toLocaleLowerCase();
    return document.slots
      .filter((slot) => {
        const localizedName = itemLabels[slot.material]
          ?? itemLibrary.find((item) => item.material === slot.material)?.label
          ?? slot.material;
        const searchableText = [
          String(slot.slotIndex),
          slot.material,
          localizedName,
          slot.displayName,
          ...(slot.lore ?? [])
        ].join(" ").toLocaleLowerCase();
        return !query || searchableText.includes(query);
      })
      .sort((left, right) => left.slotIndex - right.slotIndex);
  }, [document.slots, itemLabels, itemLibrary, slotListSearch]);

  const handleBulkSlotSelectionChange = useCallback((
    slotId: string,
    checked: boolean,
    extendRange: boolean
  ) => {
    const clickedIndex = filteredSlotList.findIndex((slot) => slot.id === slotId);
    const anchorIndex = filteredSlotList.findIndex((slot) => slot.id === bulkSelectionAnchorIdRef.current);

    if (extendRange && clickedIndex >= 0 && anchorIndex >= 0) {
      const rangeStart = Math.min(anchorIndex, clickedIndex);
      const rangeEnd = Math.max(anchorIndex, clickedIndex);
      const rangeIds = filteredSlotList
        .slice(rangeStart, rangeEnd + 1)
        .map((slot) => slot.id);
      const rangeIdSet = new Set(rangeIds);

      setBulkSelectedSlotIds((current) => {
        const nextIds = new Set(current);
        for (const id of rangeIds) {
          if (checked) nextIds.add(id);
          else nextIds.delete(id);
        }
        return Array.from(nextIds);
      });

      if (checked) {
        setSelectedTextId(null);
        setSelectedObjectId(null);
        setSelectedSlotId(slotId);
        setNotice(`슬롯 목록 ${rangeIds.length}개를 범위 선택했습니다.`);
      } else {
        if (selectedSlotId && rangeIdSet.has(selectedSlotId)) {
          const remainingFocusId = bulkSelectedSlotIds.find((id) => !rangeIdSet.has(id)) ?? null;
          setSelectedSlotId(remainingFocusId);
        }
        setNotice(`슬롯 목록 ${rangeIds.length}개의 범위 선택을 해제했습니다.`);
      }
      return;
    }

    bulkSelectionAnchorIdRef.current = slotId;
    toggleBulkSlotSelection(slotId, checked);
  }, [bulkSelectedSlotIds, filteredSlotList, selectedSlotId, toggleBulkSlotSelection]);

  const invertFilteredSlotSelection = useCallback(() => {
    const visibleIds = new Set(filteredSlotList.map((slot) => slot.id));
    const selectedIds = new Set(bulkSelectedSlotIds);
    const retainedIds = bulkSelectedSlotIds.filter((id) => !visibleIds.has(id));
    const newlySelectedSlots = filteredSlotList.filter((slot) => !selectedIds.has(slot.id));
    const nextIds = [
      ...retainedIds,
      ...newlySelectedSlots.map((slot) => slot.id)
    ];

    setBulkSelectedSlotIds(nextIds);
    if (selectedSlotId && visibleIds.has(selectedSlotId) && !nextIds.includes(selectedSlotId)) {
      setSelectedSlotId(newlySelectedSlots[0]?.id ?? retainedIds[retainedIds.length - 1] ?? null);
    }
    setNotice(`현재 표시된 슬롯 선택 상태를 반전했습니다. ${nextIds.length}개 선택`);
  }, [filteredSlotList, bulkSelectedSlotIds, selectedSlotId]);




  const loadMinecraftItemCatalogue = async () => {
    if (loadingTextures) return;
    setLoadingTextures(true);
    setNotice("선택한 Minecraft client.jar에서 전체 아이템 목록과 모델 연결 정보를 분석하고 있습니다...");
    try {
      const result = await window.mgui.loadItemCatalogue();
      if (result.error) throw new Error(result.error);
      if (result.canceled) {
        setNotice("Minecraft 아이템 목록 불러오기를 취소했습니다.");
        return;
      }
      const catalogue = result.catalogue ?? [];
      if (catalogue.length === 0) throw new Error("Minecraft 아이템 목록을 찾지 못했습니다.");
      const labels: Record<string, string> = {};
      for (const item of catalogue) labels[item.material] = item.label;
      catalogueRevisionRef.current = result.revision ?? catalogueRevisionRef.current + 1;
      const guiTextureResult = await window.mgui.getGuiTextures(catalogueRevisionRef.current);
      if (!guiTextureResult.stale && !guiTextureResult.error && guiTextureResult.textures) {
        setChestTexture(guiTextureResult.textures.chest);
      } else {
        setChestTexture(null);
      }
      setItemLibrary(catalogue);
      setItemLabels(labels);
      setActiveMaterial(null);
      setItemTextures({});
      setItemRenderNotes({});
      setTextureLookupDone({});
      pendingTextureRequestsRef.current.clear();
      setTextureSourceVersion(result.version ?? "Minecraft");
      setCatalogueLoaded(true);
      setDisplayLimit(INITIAL_ITEM_WINDOW);
      setItemSearch("");
      setItemCategory("전체");
      const guiBackgroundStatus = guiTextureResult.textures?.chest ? "실제 체스트 GUI 배경도 연결했습니다." : "이 버전 JAR에서 체스트 GUI 배경을 찾지 못해 기본 프레임으로 표시합니다.";
      setNotice(`${result.version ?? "Minecraft"} 버전에서 ${catalogue.length.toLocaleString()}개 아이템 Material을 읽었습니다. ${guiBackgroundStatus}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`Minecraft 아이템 목록을 불러오지 못했습니다: ${detail}`);
    } finally {
      setLoadingTextures(false);
    }
  };

  const selectPaletteItem = (material: string) => {
    setSelectedTextId(null);
    setSelectedObjectId(null);
    setSelectedSlotId(null);
    setActiveMaterial(material);
    setActiveTool("place");
    setNotice(`${getItemLabel(material)} 선택 · 캔버스의 빈 슬롯을 클릭해 배치하세요.`);
  };

  const createTextAt = useCallback((x: number, y: number) => {
    const textElement = createTextElement(x, y);
    setDocument((current) => ({ ...current, designObjects: [...current.designObjects, textElement], updatedAt: new Date().toISOString() }));
    setSelectedSlotId(null);
    setSelectedObjectId(null);
    setSelectedTextId(textElement.id);
    setLeftTab("objects");
    setActiveTool("select");
    setNotice("텍스트 레이어를 추가했습니다. 레이어 순서와 글꼴 속성을 편집할 수 있습니다.");
  }, []);

  const updateText = useCallback((patch: Partial<GuiTextElement>) => {
    if (!selectedTextId) return;
    setDocument((current) => ({
      ...current,
      designObjects: current.designObjects.map((object) => {
        if (object.id !== selectedTextId || object.kind !== "text") return object;
        const next = { ...object, ...patch };
        next.fontSize = Math.max(6, Math.min(32, Math.round(next.fontSize)));
        next.width = Math.max(next.fontSize, Math.min(256, Math.round(next.width)));
        next.height = Math.max(Math.ceil(next.fontSize * 1.35), Math.min(256, Math.round(next.height)));
        next.x = Math.max(0, Math.min(256 - next.width, Math.round(next.x)));
        next.y = Math.max(0, Math.min(256 - next.height, Math.round(next.y)));
        return next;
      }),
      updatedAt: new Date().toISOString()
    }));
  }, [selectedTextId]);

  const moveText = useCallback((textId: string, x: number, y: number) => {
    setDocument((current) => ({
      ...current,
      designObjects: current.designObjects.map((object) => object.id === textId && object.kind === "text" ? { ...object, x, y } : object),
      updatedAt: new Date().toISOString()
    }));
  }, []);

  const deleteSelectedText = useCallback(() => {
    if (!selectedTextId) return;
    setDocument((current) => ({ ...current, designObjects: current.designObjects.filter((object) => object.id !== selectedTextId), updatedAt: new Date().toISOString() }));
    setSelectedTextId(null);
    setNotice("텍스트 레이어를 삭제했습니다.");
  }, [selectedTextId]);

  const addDesignObject = useCallback((kind: "header" | "button") => {
    const object = kind === "header"
      ? createDesignObject("header", 42, 30, 172, 18)
      : createDesignObject("button", 64, 184, 72, 24);
    setDocument((current) => ({ ...current, designObjects: [...current.designObjects, object], updatedAt: new Date().toISOString() }));
    setSelectedSlotId(null);
    setSelectedTextId(null);
    setSelectedObjectId(object.id);
    setActiveTool("select");
    setNotice(kind === "header" ? "헤더 객체를 추가했습니다. 제목과 배경을 오른쪽에서 편집하세요." : "버튼 객체를 추가했습니다. 크기·색상·클릭 동작을 설정하세요.");
  }, []);

  const createDrawnDesignObject = useCallback((kind: "button" | "merged-field", rect: { x: number; y: number; width: number; height: number }, slotIndices: number[]) => {
    if (kind === "merged-field" && slotIndices.length < 2) {
      setActiveTool("select");
      setNotice("병합 영역은 실제 인벤토리 슬롯 두 칸 이상을 가로질러 드래그해야 합니다.");
      return;
    }
    const object = kind === "button"
      ? { ...createDesignObject("button", rect.x, rect.y, rect.width, rect.height), slotIndices }
      : { ...createDesignObject("merged-field", rect.x, rect.y, rect.width, rect.height), slotIndices };
    setDocument((current) => ({ ...current, designObjects: [...current.designObjects, object], updatedAt: new Date().toISOString() }));
    setSelectedSlotId(null);
    setSelectedTextId(null);
    setSelectedObjectId(object.id);
    setActiveTool("select");
    setNotice(kind === "merged-field"
      ? `${slotIndices.length}개 슬롯을 묶은 병합 영역을 만들었습니다. 실제 슬롯 번호는 유지됩니다.`
      : `버튼 영역을 만들었습니다${slotIndices.length ? ` · ${slotIndices.length}개 슬롯과 연결` : ""}. 오른쪽에서 클릭 동작을 설정하세요.`);
  }, []);

  const updateDesignObject = useCallback((patch: Partial<GuiDesignObject>) => {
    if (!selectedObjectId) return;
    setDocument((current) => ({
      ...current,
      designObjects: current.designObjects.map((object) => object.id === selectedObjectId ? { ...object, ...patch } as GuiDesignObject : object),
      updatedAt: new Date().toISOString()
    }));
  }, [selectedObjectId]);

  const moveDesignObject = useCallback((objectId: string, patch: Partial<Pick<GuiDesignObject, "x" | "y" | "width" | "height">>) => {
    setDocument((current) => ({
      ...current,
      designObjects: current.designObjects.map((object) => object.id === objectId ? { ...object, ...patch } as GuiDesignObject : object),
      updatedAt: new Date().toISOString()
    }));
  }, []);

  const deleteSelectedObject = useCallback(() => {
    const targetId = selectedObjectId ?? selectedTextId;
    if (!targetId) return;
    setDocument((current) => ({ ...current, designObjects: current.designObjects.filter((object) => object.id !== targetId), updatedAt: new Date().toISOString() }));
    setSelectedObjectId(null);
    setSelectedTextId(null);
    setNotice("선택한 디자인 레이어를 삭제했습니다.");
  }, [selectedObjectId, selectedTextId]);

  const moveSelectedObjectLayer = useCallback((direction: "up" | "down") => {
    const targetId = selectedObjectId ?? selectedTextId;
    if (!targetId) return;
    setDocument((current) => {
      const index = current.designObjects.findIndex((object) => object.id === targetId);
      const target = direction === "up" ? index + 1 : index - 1;
      if (index < 0 || target < 0 || target >= current.designObjects.length) return current;
      const next = [...current.designObjects];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, designObjects: next, updatedAt: new Date().toISOString() };
    });
  }, [selectedObjectId, selectedTextId]);

  const importDesignImage = (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/webp", "image/jpeg"].includes(file.type)) {
      setNotice("PNG, WEBP, JPG 이미지 파일만 가져올 수 있습니다.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setNotice("이미지 한 개의 크기는 4MB 이하로 제한됩니다. 큰 이미지는 먼저 축소해 주세요.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, 144 / Math.max(image.naturalWidth, image.naturalHeight));
        const object = createDesignObject("image", 56, 64, Math.max(8, Math.round(image.naturalWidth * scale)), Math.max(8, Math.round(image.naturalHeight * scale)));
        object.fileName = file.name;
        object.dataUrl = dataUrl;
        setDocument((current) => ({ ...current, designObjects: [...current.designObjects, object], updatedAt: new Date().toISOString() }));
        setSelectedSlotId(null);
        setSelectedTextId(null);
        setSelectedObjectId(object.id);
        setActiveTool("select");
        setLeftTab("objects");
        setNotice(`${file.name} 이미지를 디자인 객체로 가져왔습니다.`);
      };
      image.onerror = () => setNotice("이미지 파일을 읽을 수 없습니다.");
      image.src = dataUrl;
    };
    reader.onerror = () => setNotice("이미지 파일을 읽지 못했습니다.");
    reader.readAsDataURL(file);
  };

  return (
    <main className="studio-shell">
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark">M</div>
          <div>
            <div className="brand-title">MGUI STUDIO</div>
            <div className="brand-subtitle">SERVER GUI EDITOR</div>
          </div>
        </div>
        <div className="document-heading">
          <strong>{document.name}</strong>
          <span>{GUI_KIND_LABELS[document.kind]}</span>
        </div>
        <div className="topbar-actions">
          <button className="toolbar-button" onClick={newDocument} disabled={busy}>새 GUI</button>
          <button className="toolbar-button" onClick={openJson} disabled={busy}>JSON 열기</button>
          <button className="toolbar-button validation-toolbar-button" onClick={() => setShowValidationDialog(true)} disabled={busy}>설정 검사{validationIssues.length > 0 ? " · " + validationIssues.length : ""}</button>
          <button className="toolbar-button" onClick={() => setShowDeluxeMenusExport(true)} disabled={busy}>DeluxeMenus YAML</button>
          <button className="toolbar-button primary" onClick={saveJson} disabled={busy}>{busy ? "처리 중…" : "JSON 저장"}</button>
        </div>
      </header>

      <div className="editor-toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">GUI 종류</span>
          <select value={document.kind} onChange={(event) => changeKind(event.target.value as GuiKind)}>
            {GUI_KINDS.map((kind) => <option key={kind} value={kind}>{GUI_KIND_LABELS[kind]}</option>)}
          </select>
        </div>
        <div className="toolbar-separator" />
        <div className="toolbar-group">
          <span className="toolbar-label">인벤토리</span>
          <select value={document.rows} onChange={(event) => changeRows(Number(event.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((rows) => <option key={rows} value={rows}>{rows}행 · {rows * 9}칸</option>)}
          </select>
        </div>
        <div className="toolbar-separator" />
        <div className="toolbar-group tool-switcher">
          <button className={`tool-button ${activeTool === "select" ? "active" : ""}`} onClick={() => setActiveTool("select")}>선택 / 이동</button>
          <button className={`tool-button ${activeTool === "place" ? "active" : ""}`} onClick={() => {
            if (!activeMaterial) { setLeftTab("items"); setNotice("먼저 왼쪽 아이템 팔레트에서 아이템을 선택해 주세요."); return; }
            setSelectedTextId(null); setSelectedObjectId(null); setActiveTool("place");
          }}>아이템 배치</button>
          <button className={`tool-button ${activeTool === "text" ? "active" : ""}`} onClick={() => { setSelectedSlotId(null); setSelectedObjectId(null); setActiveTool("text"); setNotice("텍스트 도구: GUI 캔버스에서 배치할 위치를 클릭하세요."); }}>텍스트 추가</button>
          <button className={`tool-button ${activeTool === "merge" ? "active" : ""}`} onClick={() => { setSelectedSlotId(null); setSelectedTextId(null); setSelectedObjectId(null); setActiveTool("merge"); setNotice("병합 도구: 인벤토리의 시작 슬롯부터 끝 슬롯까지 드래그하세요."); }}>슬롯 병합</button>
          <button className={`tool-button ${activeTool === "hide-slots" ? "active" : ""}`} onClick={() => { setSelectedTextId(null); setSelectedObjectId(null); setActiveTool("hide-slots"); setNotice("슬롯 가리기: 숨길 슬롯 범위를 드래그하세요. 다시 드래그하면 복원됩니다."); }}>슬롯 가리기</button>
          <button className={`tool-button ${activeTool === "button" ? "active" : ""}`} onClick={() => { setSelectedSlotId(null); setSelectedTextId(null); setSelectedObjectId(null); setActiveTool("button"); setNotice("버튼 도구: 캔버스에서 드래그해 버튼 영역을 만드세요."); }}>버튼 그리기</button>
        </div>
        <div className="toolbar-spacer" />
        <label className="player-inventory-toggle"><input type="checkbox" checked={document.canvas.showPlayerInventory} onChange={(event) => togglePlayerInventory(event.target.checked)} /> 플레이어 인벤토리 포함</label>
        <button className={`toolbar-button ${showSlotNumbers ? "toggle-on" : ""}`} onClick={() => setShowSlotNumbers((value) => !value)}>슬롯 번호 {showSlotNumbers ? "표시" : "숨김"}</button>
        <button className={`toolbar-button ${showHiddenSlotGuides ? "toggle-on" : ""}`} onClick={() => setShowHiddenSlotGuides((value) => !value)}>숨김 가이드 {showHiddenSlotGuides ? "표시" : "숨김"}</button>
        <button className={`toolbar-button ${snapEnabled ? "toggle-on" : ""}`} title="버튼·병합 영역은 슬롯 경계에, 텍스트·이미지는 객체와 캔버스 기준선에 맞춥니다. 아이템 슬롯은 항상 실제 슬롯에 배치됩니다." onClick={() => setSnapEnabled((value) => !value)}>스냅 {snapEnabled ? "ON" : "OFF"}</button>
        <button className={`toolbar-button ${showAlignmentGuides ? "toggle-on" : ""}`} title="드래그 중 맞춰지는 X/Y 정렬 기준선을 표시합니다." onClick={() => setShowAlignmentGuides((value) => !value)}>정렬 가이드 {showAlignmentGuides ? "표시" : "숨김"}</button>
        <button className={`toolbar-button ${document.canvas.showPixelGrid ? "toggle-on" : ""}`} onClick={() => updateDocument({ canvas: { ...document.canvas, showPixelGrid: !document.canvas.showPixelGrid } })}>픽셀 격자</button>
        <button className="toolbar-button zoom-button" onClick={() => setZoom((value) => Math.max(1.5, Number((value - 0.25).toFixed(2))))}>−</button>
        <span className="zoom-value">{Math.round(zoom * 100)}%</span>
        <button className="toolbar-button zoom-button" onClick={() => setZoom((value) => Math.min(5.5, Number((value + 0.25).toFixed(2))))}>＋</button>
        <button className="toolbar-button" onClick={() => setZoom(3.5)}>기본 확대</button>
      </div>

      <div className="workspace">
        <aside
          className="explorer-panel"
          onKeyDown={(event) => {
            if (leftTab !== "slots") return;
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;
            const tagName = target.tagName;
            const isTextEntry =
              tagName === "TEXTAREA"
              || tagName === "SELECT"
              || (tagName === "INPUT" && ["text", "search", "number", "password", "email", "url", "tel"].includes((target as HTMLInputElement).type))
              || target.isContentEditable
              || target.closest('[contenteditable="true"]') !== null;
            if (isTextEntry) return;

            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
              event.preventDefault();
              if (slotListSearch.trim()) selectFilteredSlotsForBulk();
              else selectAllSlotsForBulk();
              return;
            }

            if (event.key === "Escape" && bulkSelectedSlotIds.length > 0) {
              event.preventDefault();
              clearBulkSlotSelection();
              setNotice("다중 슬롯 선택을 해제했습니다.");
            }
          }}
        >
          <div className="panel-title-row">
            <strong>프로젝트 탐색기</strong>
            <span>{GUI_KIND_LABELS[document.kind]}</span>
          </div>
          <div className="left-tabs" role="tablist" aria-label="탐색기 보기">
            <button className={leftTab === "items" ? "active" : ""} onClick={() => setLeftTab("items")}>아이템</button>
            <button className={leftTab === "objects" ? "active" : ""} onClick={() => setLeftTab("objects")}>객체</button>
            <button className={leftTab === "slots" ? "active" : ""} onClick={() => setLeftTab("slots")}>슬롯</button>
            <button className={leftTab === "presets" ? "active" : ""} onClick={() => setLeftTab("presets")}>프리셋</button>
          </div>

          {leftTab === "items" && (
            <div className="left-panel-content">
              <div className="panel-subheading"><strong>아이템 라이브러리</strong><span>{catalogueLoaded ? `${itemLibrary.length.toLocaleString()}개` : "버전 JAR 필요"}</span></div>
              <button className="load-textures-button" onClick={loadMinecraftItemCatalogue} disabled={loadingTextures}>
                {loadingTextures ? "Minecraft 아이템 리소스 분석 중..." : catalogueLoaded ? "다른 Minecraft 버전 불러오기" : "Minecraft 버전 아이템 전체 불러오기"}
              </button>
              <div className={`texture-source-status ${textureSourceVersion ? "loaded" : "not-loaded"}`}>
                {textureSourceVersion ? `${textureSourceVersion} · ${itemLibrary.length.toLocaleString()}개 Material · 실제 아이콘 ${Object.keys(itemTextures).length.toLocaleString()}개 캐시` : "선택한 client.jar의 아이템 목록·모델·텍스처를 사용합니다."}
              </div>
              <input className="item-search" value={itemSearch} onChange={(event) => { setItemSearch(event.target.value); setDisplayLimit(INITIAL_ITEM_WINDOW); }} placeholder="아이템 이름 또는 Material ID 검색" />
              <div className="item-category-list">
                {ITEM_CATEGORIES.map((category) => (
                  <button key={category} className={itemCategory === category ? "active" : ""} onClick={() => { setItemCategory(category); setDisplayLimit(INITIAL_ITEM_WINDOW); }}>{category}</button>
                ))}
              </div>
              <div
                className="item-grid"
                onScroll={(event) => {
                  const element = event.currentTarget;
                  if (element.scrollHeight - element.scrollTop - element.clientHeight < 220) {
                    setDisplayLimit((current) => Math.min(filteredItems.length, current + INITIAL_ITEM_WINDOW));
                  }
                }}
              >
                {filteredItems.slice(0, displayLimit).map((item) => (
                  <button key={item.material} className={`item-card ${activeMaterial === item.material ? "selected" : ""}`} onClick={() => selectPaletteItem(item.material)} title={`${item.label} · ${item.material}${item.renderKind === "model-texture" ? " · 3D 모델의 대표 텍스처" : item.renderKind === "tinted-sprite" ? " · 런타임 색상 적용 가능" : item.renderKind === "special" ? " · 전용 특수 모델" : item.renderKind === "missing" ? " · 추출 가능한 PNG 레이어 없음" : ""}`}>
                    <span className="item-card-icon">
                      {itemTextures[item.material]?.length
                        ? itemTextures[item.material].map((layer, index) => <img key={`${item.material}-${index}`} className="item-icon-image layered-item-icon" src={layer} alt={index === 0 ? getItemLabel(item.material) : ""} />)
                        : <span className="item-icon-placeholder">{textureLookupDone[item.material] ? (item.renderKind === "special" ? "특수" : "없음") : "…"}</span>}
                      {item.renderKind === "model-texture" && <span className="item-render-badge">모델</span>}
                      {item.renderKind === "tinted-sprite" && <span className="item-render-badge tint">색상</span>}
                      {item.renderKind === "special" && <span className="item-render-badge">특수</span>}
                    </span>
                    <span>{getItemLabel(item.material)}</span>
                  </button>
                ))}
                {!catalogueLoaded && <div className="empty-list">Minecraft 버전 JAR을 불러오면 해당 버전의 전체 아이템 목록이 표시됩니다.</div>}
                {catalogueLoaded && filteredItems.length === 0 && <div className="empty-list">검색 결과가 없습니다.</div>}
                {catalogueLoaded && displayLimit < filteredItems.length && <div className="item-list-more">아래로 스크롤하면 나머지 {filteredItems.length - displayLimit}개 아이템을 불러옵니다.</div>}
              </div>
              <div className="selected-item-dock">
                {activeMaterial ? (
                  <>
                    <span className="selected-item-name">선택됨 · {getItemLabel(activeMaterial)}</span>
                    <div className="selected-item-actions">
                      <button className="toolbar-button primary block" onClick={() => addMaterialToNextSlot(activeMaterial)}>빈 슬롯에 추가</button>
                      <button className="toolbar-button block" onClick={() => setActiveTool("place")}>캔버스 클릭 배치</button>
                    </div>
                  </>
                ) : <span className="muted-copy">아이템을 선택해 슬롯에 배치하세요.</span>}
              </div>
            </div>
          )}

          {leftTab === "objects" && (
            <div className="left-panel-content objects-content">
              <div className="panel-subheading"><strong>디자인 객체</strong><span>{document.designObjects.length}개</span></div>
              <div className="object-create-grid">
                <button onClick={() => addDesignObject("header")}>＋ Header</button>
                <button onClick={() => { setActiveTool("merge"); setNotice("병합 영역: 슬롯 영역을 드래그해 여러 칸을 하나의 디자인 영역으로 묶으세요."); }}>＋ Merged field</button>
                <button onClick={() => addDesignObject("button")}>＋ Button</button>
                <button onClick={() => { setActiveTool("text"); setNotice("Text: 캔버스를 클릭해 텍스트를 추가하세요."); }}>＋ Text</button>
                <button className="wide" onClick={() => imageInputRef.current?.click()}>＋ PNG / 이미지 가져오기</button>
              </div>
              <input ref={imageInputRef} className="hidden-file-input" type="file" accept="image/png,image/webp,image/jpeg" onChange={(event) => { importDesignImage(event.target.files?.[0]); event.currentTarget.value = ""; }} />
              <div className="object-list-heading"><strong>레이어 / 객체 목록</strong><span>위쪽이 앞</span></div>
              <div className="object-list">
                {document.designObjects.slice().reverse().map((object) => (
                  <button key={object.id} className={`object-list-item ${selectedObjectId === object.id || selectedTextId === object.id ? "selected" : ""}`} onClick={() => {
                    setSelectedSlotId(null);
                    if (object.kind === "text") { setSelectedObjectId(null); setSelectedTextId(object.id); }
                    else { setSelectedTextId(null); setSelectedObjectId(object.id); }
                    setActiveTool("select");
                  }}>
                    <span className="object-kind-chip">{object.kind === "merged-field" ? "MERGE" : String(object.kind).toUpperCase()}</span>
                    <span className="object-name">{object.kind === "text" ? (object.text || object.name) : object.name}</span>
                    <span className="object-visibility">{!object.visible ? "숨김" : object.locked ? "잠금" : "표시"}</span>
                  </button>
                ))}
                {document.designObjects.length === 0 && <div className="empty-list">아직 디자인 객체가 없습니다.<br/>위 버튼으로 헤더·버튼·텍스트·이미지를 추가하세요.</div>}
              </div>
              <div className="explorer-footer">
                <button className="toolbar-button block" onClick={() => moveSelectedObjectLayer("up")} disabled={!selectedObject && !selectedText}>선택 레이어 앞으로</button>
                <button className="toolbar-button block" onClick={() => moveSelectedObjectLayer("down")} disabled={!selectedObject && !selectedText}>선택 레이어 뒤로</button>
                <button className="toolbar-button danger block" onClick={deleteSelectedObject} disabled={!selectedObject && !selectedText}>선택 레이어 삭제</button>
              </div>
            </div>
          )}

          {leftTab === "slots" && (
            <>
              <div className="slot-list-heading">
                <strong>슬롯 목록</strong>
                <span>{slotListSearch.trim() ? `${filteredSlotList.length}개 검색 결과 / ${document.slots.length}개` : `${document.slots.length}개 · 가림 ${document.canvas.hiddenSlotIndices.length}개 / ${document.rows * 9}`}</span>
              </div>
              <div className="slot-list-search-row">
                <input
                  className="slot-list-search"
                  type="search"
                  value={slotListSearch}
                  onChange={(event) => setSlotListSearch(event.target.value)}
                  placeholder="이름, Material ID, 슬롯 번호, Lore 검색"
                  aria-label="슬롯 목록 검색"
                />
                {slotListSearch.trim() && (
                  <button
                    type="button"
                    className="slot-search-select-results"
                    onClick={selectFilteredSlotsForBulk}
                    disabled={filteredSlotList.length === 0}
                    title="현재 검색 결과만 선택합니다."
                  >검색 결과 선택</button>
                )}
                <button
                  type="button"
                  onClick={() => setSlotListSearch("")}
                  disabled={!slotListSearch}
                  aria-label="슬롯 검색 지우기"
                >지우기</button>
              </div>
              <div className="slot-bulk-toolbar">
                <div className="slot-bulk-toolbar-heading">
                  <strong>슬롯 선택</strong>
                  <span>{bulkSelectedSlotIds.length}개 선택</span>
                </div>
                <div className="slot-bulk-toolbar-actions">
                  <button type="button" onClick={selectAllSlotsForBulk} disabled={document.slots.length === 0}>전체 선택</button>
                  <button
                    type="button"
                    onClick={invertFilteredSlotSelection}
                    disabled={filteredSlotList.length === 0}
                    title="현재 표시된 슬롯의 선택 상태를 반전합니다."
                  >선택 반전</button>
                  <button
                    type="button"
                    onClick={clearBulkSlotSelection}
                    disabled={bulkSelectedSlotIds.length === 0 && !selectedSlotId && !selectedTextId && !selectedObjectId}
                  >선택 해제</button>
                </div>
                <small className="slot-selection-shortcuts">Shift+클릭: 연속 범위 선택 · 전체 선택: 모든 슬롯 · 선택 반전: 표시된 슬롯</small>
              </div>
              <details className="slot-bulk-tools">
                <summary>
                  <span>일괄 편집 도구</span>
                  <span className="slot-bulk-tools-count">8개</span>
                </summary>
                <div className="slot-bulk-tool-tabs" role="tablist" aria-label="일괄 편집 기능">
                  {([
                    ["material", "아이템", "아이템 종류 일괄 변경"],
                    ["amount", "수량", "아이템 수량 일괄 변경"],
                    ["name", "이름", "표시 이름 일괄 변경"],
                    ["lore", "Lore", "설명 Lore 일괄 변경"],
                    ["arrange", "재배치", "선택 슬롯을 연속 번호로 배치"],
                    ["action", "클릭", "클릭 동작 일괄 변경"],
                    ["permission", "권한", "클릭 권한 일괄 변경"],
                    ["condition", "조건", "원본 슬롯의 클릭 조건을 복사"]
                  ] as Array<[BulkEditorTab, string, string]>).map(([tab, label, title]) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={bulkEditorTab === tab}
                      aria-pressed={bulkEditorTab === tab}
                      className={`slot-bulk-tool-tab ${bulkEditorTab === tab ? "active" : ""}`}
                      title={title}
                      onClick={() => setBulkEditorTab(tab)}
                    >{label}</button>
                  ))}
                </div>
                <div className="slot-bulk-tools-body">
              <div className={`slot-bulk-material ${bulkEditorTab === "material" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>아이템 종류 일괄 변경</strong>
                  <span>{activeMaterial ? getItemLabel(activeMaterial) : "아이템 미선택"}</span>
                </div>
                <button
                  type="button"
                  className="toolbar-button block slot-bulk-apply"
                  onClick={applyMaterialToBulkSelectedSlots}
                  disabled={bulkSelectedSlotIds.length === 0 || !activeMaterial}
                  title={activeMaterial ? `현재 선택한 아이템: ${getItemLabel(activeMaterial)}` : "아이템 탭에서 먼저 아이템을 선택하세요."}
                >
                  {activeMaterial
                    ? `선택 슬롯 ${bulkSelectedSlotIds.length}개에 ${getItemLabel(activeMaterial)} 적용`
                    : "아이템 탭에서 아이템을 선택하세요"}
                </button>
                <span className="slot-bulk-material-note">왼쪽 아이템 탭에서 아이템을 고른 뒤 적용하세요. 다른 슬롯 설정은 유지됩니다.</span>
              </div>
              <div className={`slot-bulk-material slot-bulk-amount ${bulkEditorTab === "amount" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>아이템 수량 일괄 변경</strong>
                  <span>1~64개</span>
                </div>
                <div className="slot-bulk-amount-controls">
                  <label htmlFor="bulk-slot-amount">수량</label>
                  <input
                    id="bulk-slot-amount"
                    className="slot-bulk-amount-input"
                    type="number"
                    min={1}
                    max={64}
                    step={1}
                    value={bulkAmountInput}
                    onChange={(event) => setBulkAmountInput(event.target.value)}
                    aria-label="선택 슬롯에 적용할 아이템 수량"
                  />
                  <button
                    type="button"
                    className="toolbar-button slot-bulk-apply"
                    onClick={applyAmountToBulkSelectedSlots}
                    disabled={
                      bulkSelectedSlotIds.length === 0
                      || !Number.isInteger(Number(bulkAmountInput))
                      || Number(bulkAmountInput) < 1
                      || Number(bulkAmountInput) > 64
                    }
                  >선택 슬롯 {bulkSelectedSlotIds.length}개 수량 적용</button>
                </div>
                <span className="slot-bulk-material-note">고정 수량을 적용합니다. 동적 수량(Placeholder) 설정이 있던 슬롯은 해제됩니다.</span>
              </div>
              <div className={`slot-bulk-material slot-bulk-name ${bulkEditorTab === "name" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>표시 이름 일괄 변경</strong>
                  <span>색상 코드 지원</span>
                </div>
                <input
                  className="slot-bulk-name-input"
                  type="text"
                  maxLength={256}
                  value={bulkDisplayNameInput}
                  onChange={(event) => setBulkDisplayNameInput(event.target.value)}
                  placeholder="예: &b다이아몬드"
                  aria-label="선택 슬롯에 적용할 표시 이름"
                />
                <button
                  type="button"
                  className="toolbar-button block slot-bulk-apply"
                  onClick={applyDisplayNameToBulkSelectedSlots}
                  disabled={bulkSelectedSlotIds.length === 0}
                >선택 슬롯 {bulkSelectedSlotIds.length}개에 이름 적용</button>
                <span className="slot-bulk-material-note">입력을 비우고 적용하면 기본 아이템 이름으로 돌아갑니다. 기존 Lore와 클릭 동작은 유지됩니다.</span>
              </div>
              <div className={`slot-bulk-material slot-bulk-lore ${bulkEditorTab === "lore" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>설명 Lore 일괄 변경</strong>
                  <span>여러 줄 입력 가능</span>
                </div>
                <textarea
                  className="slot-bulk-lore-input"
                  rows={3}
                  maxLength={4096}
                  value={bulkLoreInput}
                  onChange={(event) => setBulkLoreInput(event.target.value)}
                  placeholder="예: &7강화된 다이아몬드"
                  aria-label="선택 슬롯에 적용할 설명 Lore"
                />
                <button
                  type="button"
                  className="toolbar-button block slot-bulk-apply"
                  onClick={applyLoreToBulkSelectedSlots}
                  disabled={bulkSelectedSlotIds.length === 0}
                >선택 슬롯 {bulkSelectedSlotIds.length}개에 설명 적용</button>
                <span className="slot-bulk-material-note">한 줄마다 Lore 한 항목으로 적용합니다. 입력을 비우고 적용하면 기존 설명을 모두 지웁니다.</span>
              </div>
              <div className={`slot-bulk-material slot-bulk-arrange ${bulkEditorTab === "arrange" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>선택 슬롯 연속 재배치</strong>
                  <span>현재 번호순 유지</span>
                </div>
                <div className="slot-bulk-amount-controls">
                  <label htmlFor="bulk-slot-start-index">시작 번호</label>
                  <input
                    id="bulk-slot-start-index"
                    className="slot-bulk-amount-input"
                    type="number"
                    min={0}
                    max={document.rows * 9 - 1}
                    step={1}
                    value={bulkStartSlotInput}
                    onChange={(event) => setBulkStartSlotInput(event.target.value)}
                    aria-label="선택 슬롯을 배치할 시작 슬롯 번호"
                  />
                  <button
                    type="button"
                    className="toolbar-button slot-bulk-apply"
                    onClick={arrangeBulkSelectedSlots}
                    disabled={bulkSelectedSlotIds.length === 0}
                  >선택 슬롯 {bulkSelectedSlotIds.length}개 연속 배치</button>
                </div>
                <span className="slot-bulk-material-note">선택한 슬롯을 현재 번호가 낮은 순서대로 시작 번호부터 배치합니다. 대상 칸에 다른 아이템이 있거나 가려져 있으면 이동하지 않습니다.</span>
              </div>
              <div className={`slot-bulk-material slot-bulk-action ${bulkEditorTab === "action" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>클릭 동작 일괄 변경</strong>
                  <span>선택 슬롯에 공통 적용</span>
                </div>
                <label className="slot-bulk-action-field">
                  <span>적용할 클릭 종류</span>
                  <select
                    className="slot-bulk-action-select"
                    value={bulkClickSide}
                    onChange={(event) => setBulkClickSide(event.target.value as BulkClickSide)}
                    aria-label="일괄 적용할 클릭 종류"
                  >
                    {BULK_CLICK_SIDE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="slot-bulk-action-field">
                  <span>실행할 동작</span>
                  <select
                    className="slot-bulk-action-select"
                    value={bulkActionType}
                    onChange={(event) => {
                      setBulkActionType(event.target.value as ActionType);
                      setBulkActionValue("");
                    }}
                    aria-label="일괄 적용할 클릭 동작"
                  >
                    {BULK_CLICK_ACTION_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.options.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {BULK_ACTIONS_WITHOUT_VALUE.includes(bulkActionType) ? (
                  <span className="slot-bulk-material-note">
                    {bulkActionType === "none"
                      ? `적용하면 선택한 슬롯의 ${BULK_CLICK_SIDE_OPTIONS.find((option) => option.value === bulkClickSide)?.label ?? "클릭"} 동작이 해제됩니다.`
                      : "이 동작은 별도의 입력값이 필요하지 않습니다."}
                  </span>
                ) : (
                  <label className="slot-bulk-action-field">
                    <span>실행 값</span>
                    <textarea
                      className="slot-bulk-action-value"
                      rows={bulkActionType === "custom_actions" ? 6 : 2}
                      maxLength={bulkActionType === "custom_actions" ? 16384 : 2048}
                      value={bulkActionValue}
                      onChange={(event) => setBulkActionValue(event.target.value)}
                      placeholder={
                        bulkActionType === "player_command" ? "예: warp spawn"
                        : bulkActionType === "console_command" ? "예: give %player_name% diamond 1"
                        : bulkActionType === "custom_actions" ? "[message] &a안내 메시지\n[sound] ENTITY_PLAYER_LEVELUP 1 1\n[console] give %player_name% diamond 1\n[close]"
                        : bulkActionType === "open_gui" ? "예: shop_main"
                        : bulkActionType === "next_page" ? "예: shop_page_2"
                        : bulkActionType === "previous_page" ? "예: shop_page_1"
                        : bulkActionType === "give_item" ? "예: DIAMOND 3"
                        : bulkActionType === "give_experience" ? "예: 100 points 또는 5 levels"
                        : bulkActionType === "teleport_player" ? "예: 100 64 -20"
                        : "선택한 동작에 필요한 값을 입력하세요."
                      }
                      aria-label="일괄 적용할 클릭 동작 실행 값"
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="toolbar-button block slot-bulk-apply"
                  onClick={applyClickActionToBulkSelectedSlots}
                  disabled={
                    bulkSelectedSlotIds.length === 0
                    || (!BULK_ACTIONS_WITHOUT_VALUE.includes(bulkActionType) && !bulkActionValue.trim())
                  }
                >선택 슬롯 {bulkSelectedSlotIds.length}개에 클릭 동작 적용</button>
                <span className="slot-bulk-material-note">
                  {bulkActionType === "custom_actions"
                    ? "여러 액션을 한 줄에 하나씩 입력하면 순서대로 실행됩니다. 최대 32줄, 각 줄 512자까지 지원하며 선택한 모든 슬롯에 같은 순서로 적용합니다."
                    : "선택한 클릭 종류만 변경하며, 나머지 클릭 동작과 권한·실행 조건은 유지합니다."}
                </span>
              </div>
              <div className={`slot-bulk-material slot-bulk-permission ${bulkEditorTab === "permission" ? "" : "slot-bulk-editor-hidden"}`}>
                <div className="slot-bulk-material-heading">
                  <strong>클릭 권한 일괄 변경</strong>
                  <span>{BULK_CLICK_SIDE_OPTIONS.find((option) => option.value === bulkClickSide)?.label ?? "클릭"} 대상</span>
                </div>
                <label className="slot-bulk-action-field">
                  <span>필요한 권한 노드 (선택)</span>
                  <input
                    className="slot-bulk-name-input"
                    type="text"
                    maxLength={128}
                    value={bulkClickPermissionInput}
                    onChange={(event) => setBulkClickPermissionInput(event.target.value)}
                    placeholder="예: myserver.shop.use"
                    aria-label="선택한 클릭 종류에 적용할 권한 노드"
                    spellCheck={false}
                  />
                </label>
                <button
                  type="button"
                  className="toolbar-button block slot-bulk-apply"
                  onClick={applyClickPermissionToBulkSelectedSlots}
                  disabled={bulkSelectedSlotIds.length === 0}
                >선택 슬롯 {bulkSelectedSlotIds.length}개에 권한 적용</button>
                <span className="slot-bulk-material-note">위의 클릭 종류 선택에 적용합니다. 입력을 비우고 적용하면 해당 클릭의 권한 제한만 해제합니다.</span>
              </div>
                <div className={`slot-bulk-material slot-bulk-condition-copy ${bulkEditorTab === "condition" ? "" : "slot-bulk-editor-hidden"}`}>
                  <div className="slot-bulk-material-heading">
                    <strong>클릭 조건 복사</strong>
                    <span>복잡한 조건도 그대로 복사</span>
                  </div>
                  <label className="slot-bulk-action-field">
                    <span>클릭 종류</span>
                    <select
                      className="slot-bulk-action-select"
                      value={bulkRequirementSide}
                      onChange={(event) => setBulkRequirementSide(event.target.value as GuiClickRequirementSide)}
                      aria-label="복사할 클릭 조건 종류"
                    >
                      {BULK_REQUIREMENT_SIDE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="slot-bulk-action-field">
                    <span>조건을 가져올 원본 슬롯</span>
                    <select
                      className="slot-bulk-action-select"
                      value={bulkRequirementSourceSlotId}
                      onChange={(event) => setBulkRequirementSourceSlotId(event.target.value)}
                      aria-label="클릭 조건 복사 원본 슬롯"
                    >
                      <option value="">원본 슬롯 선택</option>
                      {[...document.slots].sort((left, right) => left.slotIndex - right.slotIndex).map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          슬롯 {slot.slotIndex} · {itemLabels[slot.material] ?? itemLibrary.find((item) => item.material === slot.material)?.label ?? slot.material}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="toolbar-button block slot-bulk-apply"
                    onClick={applyClickRequirementsFromSource}
                    disabled={bulkSelectedSlotIds.length === 0 || !bulkRequirementSourceSlotId}
                  >선택 슬롯 {bulkSelectedSlotIds.length}개에 조건 복사</button>
                  <span className="slot-bulk-material-note">원본 슬롯의 선택한 클릭 종류에 등록된 모든 조건과 '몇 개 이상 만족' 기준을 복사합니다. 원본에 조건이 없으면 대상 슬롯의 해당 클릭 조건을 지웁니다. 클릭 동작과 권한은 변경하지 않습니다.</span>
                </div>
              </div>
              </details>
              <div className="slot-list">
                {document.slots.length === 0 ? (
                  <div className="empty-list">아직 배치된 슬롯이 없습니다.<br />아이템 탭에서 아이템을 선택하거나<br />캔버스의 빈 칸을 클릭하세요.</div>
                ) : filteredSlotList.length === 0 ? (
                  <div className="empty-list">검색 결과가 없습니다.<br />아이템 이름, Material ID 또는 슬롯 번호를 확인해 주세요.</div>
                ) : filteredSlotList.map((slot) => (
                  <div className={`slot-list-row ${bulkSelectedSlotIds.includes(slot.id) ? "bulk-selected" : ""}`} key={slot.id}>
                    <label className="slot-list-bulk-check" title={`${slot.slotIndex}번 슬롯 일괄 선택`}>
                      <input
                        type="checkbox"
                        checked={bulkSelectedSlotIds.includes(slot.id)}
                        onClick={(event) => { bulkSelectionShiftRef.current = event.shiftKey; }}
                        onChange={(event) => {
                          const extendRange = bulkSelectionShiftRef.current;
                          bulkSelectionShiftRef.current = false;
                          handleBulkSlotSelectionChange(slot.id, event.target.checked, extendRange);
                        }}
                      />
                    </label>
                    <button className={`slot-list-item ${selectedSlotId === slot.id ? "selected" : ""}`} onClick={() => { setSelectedTextId(null); setSelectedObjectId(null); setSelectedSlotId(slot.id); }}>
                      <span className="slot-list-index">{slot.slotIndex}</span>
                      <span className="slot-list-name">{slot.displayName || getItemLabel(slot.material)}</span>
                      <span className="slot-list-coord">{slot.x},{slot.y}</span>
                      {document.canvas.hiddenSlotIndices.includes(slot.slotIndex) && <span className="slot-hidden-chip">가림</span>}
                    </button>
                  </div>
                ))}
              </div>
              {document.canvas.hiddenSlotIndices.length > 0 && (
                <details className="hidden-slot-manager">
                  <summary>가린 슬롯 {document.canvas.hiddenSlotIndices.length}개 · 개별 복원</summary>
                  <div className="hidden-slot-manager-body">
                  {document.canvas.hiddenSlotIndices.slice().sort((a, b) => a - b).map((index) => (
                    <button key={index} type="button" title={`${index}번 슬롯 복원`} onClick={() => toggleHiddenSlots([index])}>{index}</button>
                  ))}
                  <span className="hidden-slot-note">가리기는 편집 캔버스의 시각적 정리 기능입니다. 실제 게임에서 슬롯 제거 또는 클릭 차단을 의미하지는 않습니다.</span>
                  </div>
                </details>
              )}
              <div className="explorer-footer">
                <button className="toolbar-button block" onClick={addSlot}>＋ 빈 슬롯 추가</button>
                <details className="slot-footer-tools">
                  <summary>슬롯 관리 도구</summary>
                  <div className="slot-footer-tools-body">
<button
                  className="toolbar-button block"
                  onClick={duplicateBulkSelectedSlots}
                  disabled={bulkSelectedSlotIds.length === 0}
                >선택한 슬롯 {bulkSelectedSlotIds.length}개 복제</button>
                <div className="slot-bulk-move">
                  <span>선택 슬롯 함께 이동</span>
                  <div>
                    <button type="button" title="왼쪽으로 이동" onClick={() => moveBulkSelectedSlots(-1, 0)} disabled={bulkSelectedSlotIds.length === 0}>←</button>
                    <button type="button" title="위로 이동" onClick={() => moveBulkSelectedSlots(0, -1)} disabled={bulkSelectedSlotIds.length === 0}>↑</button>
                    <button type="button" title="아래로 이동" onClick={() => moveBulkSelectedSlots(0, 1)} disabled={bulkSelectedSlotIds.length === 0}>↓</button>
                    <button type="button" title="오른쪽으로 이동" onClick={() => moveBulkSelectedSlots(1, 0)} disabled={bulkSelectedSlotIds.length === 0}>→</button>
                  </div>
                </div>
                <button className="toolbar-button block" onClick={() => selectedSlot && toggleHiddenSlots([selectedSlot.slotIndex])} disabled={!selectedSlot}>
                  {selectedSlot && document.canvas.hiddenSlotIndices.includes(selectedSlot.slotIndex) ? "선택 슬롯 복원" : "선택 슬롯 가리기"}
                </button>
                <button
                  className="toolbar-button block"
                  onClick={() => {
                    const selectedIds = new Set(bulkSelectedSlotIds);
                    const selectedIndices = document.slots
                      .filter((slot) => selectedIds.has(slot.id))
                      .map((slot) => slot.slotIndex);
                    toggleHiddenSlots(selectedIndices);
                  }}
                  disabled={bulkSelectedSlotIds.length === 0}
                >
                  {(() => {
                    const selectedIds = new Set(bulkSelectedSlotIds);
                    const selectedSlots = document.slots.filter((slot) => selectedIds.has(slot.id));
                    const hasVisibleSlot = selectedSlots.some((slot) => !document.canvas.hiddenSlotIndices.includes(slot.slotIndex));
                    return hasVisibleSlot
                      ? `선택 슬롯 ${selectedSlots.length}개 가리기`
                      : `선택 슬롯 ${selectedSlots.length}개 복원`;
                  })()}
                </button>
                <button className="toolbar-button block" onClick={restoreAllHiddenSlots} disabled={document.canvas.hiddenSlotIndices.length === 0}>가린 슬롯 모두 복원</button>
                <button className="toolbar-button block danger" onClick={deleteSelectedSlot} disabled={!selectedSlot}>선택 슬롯 삭제</button>
                <button className="toolbar-button block danger" onClick={deleteBulkSelectedSlots} disabled={bulkSelectedSlotIds.length === 0}>선택한 슬롯 {bulkSelectedSlotIds.length}개 삭제</button>
                  </div>
                </details>
              </div>
            </>
          )}

          {leftTab === "presets" && (
            <div className="left-panel-content preset-content">
              <div className="panel-subheading"><strong>빠른 배치</strong><span>Quick</span></div>
              <button className="quick-action primary-quick" onClick={loadTemplate}>샘플 {GUI_KIND_LABELS[document.kind]} 메뉴</button>
              <button className="quick-action" onClick={addBorder}>아이템으로 테두리 만들기</button>
              <button className="quick-action" onClick={fillEmptySlots}>빈 슬롯 모두 채우기</button>
              <button className="quick-action danger-quick" onClick={clearAllSlots}>전체 비우기</button>
              <div className="preset-help">
                <strong>프리셋 사용 안내</strong>
                <p>샘플 메뉴는 선택한 GUI 종류에 맞는 예시 아이템과 클릭 동작을 배치합니다. 모든 슬롯은 이후 개별 수정할 수 있습니다.</p>
                <p>테두리와 빈 슬롯 채우기는 실제 슬롯 객체를 생성하므로 JSON에도 저장됩니다.</p>
              </div>
            </div>
          )}
        </aside>

        <section className="center-panel">
          <div className="canvas-toolbar-row">
            <div className="canvas-document-tab"><span className="tab-indicator" />{document.title}</div>
            <div className="canvas-tools-hint">
              {activeTool === "place" && activeMaterial ? `${getItemLabel(activeMaterial)} 배치 · ${activeMaterial}` : activeTool === "text" ? "텍스트 배치 · 캔버스를 클릭한 뒤 오른쪽에서 편집" : "실제 Minecraft GUI · 슬롯 / 병합 영역 / 버튼 / 텍스트 / 이미지 객체를 분리 편집"}
            </div>
          </div>
          <CanvasStage
            slots={document.slots}
            designObjects={document.designObjects}
            rows={document.rows}
            title={document.title}
            titleFontFamily={document.canvas.titleFontFamily}
            titleBold={document.canvas.titleBold}
            titleShadow={document.canvas.titleShadow}
            customFonts={document.customFonts}
            selectedSlotId={selectedSlotId}
            selectedTextId={selectedTextId}
            selectedObjectId={selectedObjectId}
            zoom={zoom}
            showPixelGrid={document.canvas.showPixelGrid}
            snapEnabled={snapEnabled}
            showAlignmentGuides={showAlignmentGuides}
            showSlotNumbers={showSlotNumbers}
            hiddenSlotIndices={document.canvas.hiddenSlotIndices}
            showHiddenSlotGuides={showHiddenSlotGuides}
            showPlayerInventory={document.canvas.showPlayerInventory}
            background={document.canvas.background}
            activeTool={activeTool}
            activeMaterial={activeMaterial}
            itemTextures={itemTextures}
            itemLabels={itemLabels}
            chestTexture={chestTexture}
            onSelectSlot={setSelectedSlotId}
            onSelectText={(id) => { setSelectedTextId(id); if (id) setLeftTab("objects"); }}
            onSelectObject={(id) => { setSelectedObjectId(id); if (id) setLeftTab("objects"); }}
            onCreateText={createTextAt}
            onCreateDesignObject={createDrawnDesignObject}
            onMoveText={moveText}
            onMoveObject={moveDesignObject}
            onCreateSlot={createAtIndex}
            onPlaceItem={placeItem}
            onMoveSlot={moveSlot}
            onToggleHiddenSlots={toggleHiddenSlots}
          />
          <footer className="statusbar">
            <span>{notice}</span>
            <span>{document.slots.length}개 아이템 슬롯 · 숨김 {document.canvas.hiddenSlotIndices.length}개 · {document.designObjects.length}개 디자인 객체 · 플레이어 인벤토리 {document.canvas.showPlayerInventory ? "포함" : "제외"}</span>
          </footer>
        </section>

        <InspectorPanel
          document={document}
          slot={selectedSlot}
          textElement={selectedText}
          designObject={selectedObject}
          itemTextures={itemTextures}
          itemLabels={itemLabels}
          itemRenderNotes={itemRenderNotes}
          onDocumentChange={(patch) => {
            const { rows, canvas: canvasPatch, ...other } = patch;
            if (typeof rows === "number") changeRows(rows);
            const nextPatch: Partial<GuiDocument> = { ...other };
            if (canvasPatch) nextPatch.canvas = { ...document.canvas, ...canvasPatch };
            if (Object.keys(nextPatch).length) updateDocument(nextPatch);
          }}
          onPlayerInventoryToggle={togglePlayerInventory}
          onSlotChange={updateSlot}
          onSlotDuplicate={duplicateSelectedSlot}
          onSlotIndexChange={changeSlotIndex}
          onTextChange={updateText}
          onTextDelete={deleteSelectedText}
          onDesignObjectChange={updateDesignObject}
          onDesignObjectDelete={deleteSelectedObject}
          onFontImport={importCustomFont}
          onFontRemove={removeCustomFont}
        />
      </div>

      {showValidationDialog && (
        <div
          className="validation-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setShowValidationDialog(false); }}
        >
          <section className="validation-dialog" role="dialog" aria-modal="true" aria-labelledby="validation-dialog-title">
            <header className="validation-dialog-header">
              <div>
                <h2 id="validation-dialog-title">GUI 설정 검사</h2>
                <p>{document.name} · {GUI_KIND_LABELS[document.kind]}</p>
              </div>
              <button type="button" className="toolbar-button" onClick={() => setShowValidationDialog(false)}>닫기</button>
            </header>
            <div className="validation-summary">
              <div className={validationErrorCount > 0 ? "has-errors" : "is-clear"}>
                <strong>{validationErrorCount}</strong><span>오류</span>
              </div>
              <div className={validationWarningCount > 0 ? "has-warnings" : "is-clear"}>
                <strong>{validationWarningCount}</strong><span>주의</span>
              </div>
              <div className="total-count">
                <strong>{validationIssues.length}</strong><span>전체 항목</span>
              </div>
            </div>
            <div className="validation-dialog-body">
              {validationIssues.length === 0 ? (
                <div className="validation-empty">
                  <strong>검사 결과 문제가 발견되지 않았습니다.</strong>
                  <p>현재 편집 데이터에서 기본 설정 오류와 슬롯 충돌을 찾지 못했습니다. 실제 서버 플러그인 및 버전 호환성까지 보장하는 검사는 아닙니다.</p>
                </div>
              ) : (
                <div className="validation-issue-list">
                  {validationIssues.map((issue, index) => (
                    <article className={"validation-issue " + issue.severity} key={issue.severity + "-" + index}>
                      <div className="validation-issue-main">
                        <div className="validation-issue-heading">
                          <span className="validation-severity">{issue.severity === "error" ? "오류" : "주의"}</span>
                          <strong>{issue.title}</strong>
                        </div>
                        <p>{issue.detail}</p>
                        <small>{issue.location}</small>
                      </div>
                      {issue.slotId && (
                        <button
                          type="button"
                          className="toolbar-button"
                          onClick={() => {
                            setSelectedSlotId(issue.slotId ?? null);
                            setSelectedTextId(null);
                            setSelectedObjectId(null);
                            setActiveTool("select");
                            setShowValidationDialog(false);
                          }}
                        >슬롯 선택</button>
                      )}
                      {!issue.slotId && issue.objectId && (
                        <button
                          type="button"
                          className="toolbar-button"
                          onClick={() => {
                            setSelectedSlotId(null);
                            setSelectedTextId(null);
                            setSelectedObjectId(issue.objectId ?? null);
                            setActiveTool("select");
                            setLeftTab("objects");
                            setShowValidationDialog(false);
                          }}
                        >객체 선택</button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
            <footer className="validation-dialog-footer">
              <span>검사는 현재 프로젝트 데이터 기준이며 YAML을 자동 수정하지 않습니다.</span>
              <div>
                {validationErrorCount === 0 && (
                  <button type="button" className="toolbar-button primary" onClick={() => { setShowValidationDialog(false); setShowDeluxeMenusExport(true); }}>YAML 내보내기</button>
                )}
                <button type="button" className="toolbar-button" onClick={() => setShowValidationDialog(false)}>확인</button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {showDeluxeMenusExport && <DeluxeMenusExportDialog document={document} onClose={() => setShowDeluxeMenusExport(false)} />}
    </main>
  );
}

export default App;
