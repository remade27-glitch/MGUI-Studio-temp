import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  type ChangeEvent,
} from "react";
import "./App.css";

type Mode = "vanilla" | "custom";
type ShapeTool = "line" | "rectangle" | "ellipse";
type BrushShape = "square" | "circle";
type ShapeFillMode = "outline" | "filled";
type Tool = "select" | "move" | "pencil" | "eraser" | "fill" | "eyedropper" | ShapeTool;
type Point = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };
type LayerMeta = { id: number; name: string; visible: boolean; locked: boolean; alphaLocked: boolean; opacity: number };
type LayerSnapshot = { meta: LayerMeta; png: string };
type HistorySnapshot = { width: number; height: number; activeLayerId: number; layers: LayerSnapshot[] };
type ShapePreview = { tool: ShapeTool; start: Point; end: Point };
type MovePreview = { canvas: HTMLCanvasElement; baseCanvas: HTMLCanvasElement; layerId: number; sourceRect: Rect; x: number; y: number; width: number; height: number; startPoint: Point };
type PixelPerfectStroke = {
  layerId: number;
  originalCanvas: HTMLCanvasElement;
  points: Point[];
  color: string;
  opacity: number;
  alphaLocked: boolean;
};
type SelectionResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type SelectionResizePreview = { canvas: HTMLCanvasElement; handle: SelectionResizeHandle; startSelection: Rect; startClient: Point; scaleX: number; scaleY: number; rect: Rect };
type LayerClipboard = { canvas: HTMLCanvasElement; x: number; y: number; opacity: number };
type ArchiveKind = "jar" | "zip";
type ArchiveSelection = { name: string; path: string; data: Uint8Array };
type RendererArchiveApi = { selectMinecraftArchive: (kind: ArchiveKind) => Promise<ArchiveSelection | null> };
type MguiSaveWritable = {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
};
type MguiSaveHandle = {
  createWritable: () => Promise<MguiSaveWritable>;
};
type MguiSavePickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<MguiSaveHandle>;
};

type ImportedTexture = {
  id: string;
  name: string;              // ZIP 안의 원본 영문 파일명
  path: string;              // ZIP 안의 원본 영문 경로
  category: string;          // 화면 표시용 한글 분류
  displayName: string;       // 화면 표시용 한글 이름
  searchText: string;        // 한글 이름 + 영문 원본 경로 + 영어 별칭
  width: number;
  height: number;
  dataUrl: string;
};
type LoadedTextureImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
};
type MguiProjectFile = {
  format: "MGUI_STUDIO_PROJECT";
  version: 1;
  savedAt: string;
  projectName: string;
  canvas: {
    width: number;
    height: number;
    activeLayerId: number;
    layers: LayerSnapshot[];
    workbenchActive: boolean;
    workbenchRegions: VanillaWorkbenchRegion[];
    workbenchBackup: HistorySnapshot | null;
  };
  editor: Record<string, unknown>;
  library: {
    importedTextures: ImportedTexture[];
    archiveName: string;
    archiveKind: "JAR" | "ZIP" | null;
    archiveSourcePath: string;
  };
  artwork: Record<string, unknown>;
};
type InventoryPreviewSlot = {
  id: string;
  x: number;
  y: number;
  title: string;
  armor?: "helmet" | "chestplate" | "leggings" | "boots";
};
type VanillaWorkbenchRegion = {
  texturePath: string;
  x: number;
  y: number;
  drawWidth: number;
  drawHeight: number;
  sourceWidth: number;
  sourceHeight: number;
  scale: number;
};
type ZipEntry = {
  name: string;
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

const MAX_ARCHIVE_FILE_SIZE = 512 * 1024 * 1024;
const MAX_MGUI_PROJECT_FILE_SIZE = 256 * 1024 * 1024;
const MAX_ARCHIVE_TEXTURES = 4000;
const INITIAL_TEXTURE_LIST_LIMIT = 120;
const MAX_ARCHIVE_TEXTURE_BYTES = 96 * 1024 * 1024;
const MAX_ARCHIVE_ENTRY_BYTES = 12 * 1024 * 1024;
const INITIAL_WIDTH = 800;
const INITIAL_HEIGHT = 800;
const MAX_CANVAS_SIDE = 2048;
const MIN_ZOOM = 50;
const MAX_ZOOM = 50000;
const MAX_BRUSH_SIZE = 32;
const MAX_PALETTE_COLORS = 32;
const PALETTE_STORAGE_KEY = "mgui-studio-color-palette-v1";
const DEFAULT_PALETTE = [
  "#171717", "#3A3A3A", "#666666", "#999999",
  "#CCCCCC", "#FFFFFF", "#7A2626", "#C74440",
  "#D87935", "#E6B84A", "#7E9B45", "#397B50",
  "#3B8C91", "#426FAD", "#6655A5", "#A85C91",
];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    table[index] = value >>> 0;
  }
  return table;
})();

function calculateCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) crc = CRC32_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function readZipDirectory(buffer: ArrayBuffer): ZipEntry[] {
  if (buffer.byteLength < 22) {
    throw new Error("파일 크기가 너무 작아 ZIP 구조를 확인할 수 없습니다.");
  }

  const view = new DataView(buffer);
  const minimumEocdSize = 22;
  const searchStart = Math.max(0, buffer.byteLength - minimumEocdSize - 0xffff);
  let eocdOffset: number | null = null;

  // ZIP 파일 끝에서 EOCD 레코드를 역방향으로 찾습니다.
  let offset = buffer.byteLength - minimumEocdSize;
  while (offset >= searchStart) {
    const signature = view.getUint32(offset, true);

    if (signature === 0x06054b50) {
      const commentLength = view.getUint16(offset + 20, true);
      const recordEnd = offset + minimumEocdSize + commentLength;

      if (recordEnd <= buffer.byteLength) {
        eocdOffset = offset;
        break;
      }
    }

    offset -= 1;
  }

  if (eocdOffset === null) {
    throw new Error("ZIP 구조를 확인할 수 없습니다. .jar 또는 .zip 파일인지 확인해 주세요.");
  }

  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const centralDirectoryDisk = view.getUint16(eocdOffset + 6, true);
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirectorySize = view.getUint32(eocdOffset + 12, true);
  const centralDirectoryOffset = view.getUint32(eocdOffset + 16, true);

  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new Error("여러 디스크로 분할된 ZIP 파일은 지원하지 않습니다.");
  }

  if (
    totalEntries === 0xffff ||
    centralDirectorySize === 0xffffffff ||
    centralDirectoryOffset === 0xffffffff
  ) {
    throw new Error("ZIP64 형식은 아직 지원하지 않습니다. 일반적인 Minecraft JAR/리소스팩 ZIP을 사용해 주세요.");
  }

  if (totalEntries > 200000) {
    throw new Error("압축 파일 내부 항목이 너무 많습니다.");
  }

  if (centralDirectoryOffset + centralDirectorySize > buffer.byteLength) {
    throw new Error("ZIP 목차가 파일 범위를 벗어났습니다.");
  }

  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let cursor = centralDirectoryOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > buffer.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("ZIP 파일 목차가 손상되었습니다.");
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    const nextCursor = nameEnd + extraLength + commentLength;

    if (nameEnd > buffer.byteLength || nextCursor > buffer.byteLength) {
      throw new Error("ZIP 파일 경로 정보가 손상되었습니다.");
    }

    const name = decoder.decode(new Uint8Array(buffer, nameStart, nameLength)).replace(/\\/g, "/");

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new Error("ZIP64 항목은 아직 지원하지 않습니다.");
    }

    entries.push({
      name,
      flags,
      method,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor = nextCursor;
  }

  return entries;
}

async function extractZipEntry(buffer: ArrayBuffer, entry: ZipEntry): Promise<Uint8Array> {
  if (entry.flags & 0x0001) throw new Error(`암호화된 파일은 불러올 수 없습니다: ${entry.name}`);
  if (entry.uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) throw new Error(`이미지 파일 크기 제한을 초과했습니다: ${entry.name}`);
  const view = new DataView(buffer);
  const localOffset = entry.localHeaderOffset;
  if (localOffset + 30 > buffer.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) {
    throw new Error(`압축 파일 항목이 손상되었습니다: ${entry.name}`);
  }

  const localNameLength = view.getUint16(localOffset + 26, true);
  const localExtraLength = view.getUint16(localOffset + 28, true);
  const dataStart = localOffset + 30 + localNameLength + localExtraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart < 0 || dataEnd > buffer.byteLength || dataEnd < dataStart) throw new Error(`압축 파일 데이터가 손상되었습니다: ${entry.name}`);

  const compressedBuffer = buffer.slice(dataStart, dataEnd);
  let outputBuffer: ArrayBuffer;
  if (entry.method === 0) {
    outputBuffer = compressedBuffer;
  } else if (entry.method === 8) {
    if (typeof DecompressionStream === "undefined") throw new Error("현재 Electron 환경에서 ZIP 압축 해제를 지원하지 않습니다. Electron을 업데이트해 주세요.");
    const compressedBlob = new Blob([compressedBuffer], { type: "application/octet-stream" });
    const decompressed = compressedBlob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
    outputBuffer = await new Response(decompressed).arrayBuffer();
  } else {
    throw new Error(`지원하지 않는 ZIP 압축 방식(${entry.method})입니다: ${entry.name}`);
  }

  const bytes = new Uint8Array(outputBuffer);
  if (bytes.byteLength !== entry.uncompressedSize) throw new Error(`압축 해제된 파일 크기가 일치하지 않습니다: ${entry.name}`);
  if (calculateCrc32(bytes) !== entry.crc32) throw new Error(`파일 무결성 검사에 실패했습니다: ${entry.name}`);
  return bytes;
}

function isUiTexturePath(path: string, onlyMinecraftNamespace: boolean): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const namespaceMatch = normalized.match(/(?:^|\/)assets\/([^/]+)\/textures\//);
  if (!namespaceMatch) return false;
  if (onlyMinecraftNamespace && namespaceMatch[1] !== "minecraft") return false;
  return (
    /(?:^|\/)assets\/[^/]+\/textures\/gui\/.+\.png$/i.test(normalized) ||
    /(?:^|\/)assets\/[^/]+\/textures\/misc\/(?:pumpkinblur|vignette|underwater|spyglass_scope|powder_snow_outline)\.png$/i.test(normalized)
  );
}

function isInventoryItemTexturePath(path: string, onlyMinecraftNamespace: boolean): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const namespaceMatch = normalized.match(/(?:^|\/)assets\/([^/]+)\/textures\//);
  if (!namespaceMatch) return false;
  if (onlyMinecraftNamespace && namespaceMatch[1] !== "minecraft") return false;
  return /(?:^|\/)assets\/[^/]+\/textures\/items?\/.+\.png$/i.test(normalized);
}

function classifyUiTexture(path: string): string {
  const value = path.toLowerCase().replaceAll(String.fromCharCode(92), "/");
  const fileName = value.split("/").pop() ?? value;
  if (isInventoryItemTexturePath(path, false)) return "아이템";
  if (fileName === "icons.png" || value.includes("crosshair") || value.includes("hotbar") || value.includes("heart") || value.includes("armor") || value.includes("food") || value.includes("air_meter") || value.includes("experience_bar") || value.includes("jump_bar") || value.includes("vehicle_health") || value.includes("/hud/")) return "HUD 아이콘";
  if (value.includes("inventory") || value.includes("player_inventory")) return "인벤토리";
  if (value.includes("hopper")) return "호퍼";
  if (value.endsWith("/gui/container/horse.png")) return "말 인벤토리";
  if (["villager.png", "villager2.png", "merchant.png"].some((name) => value.endsWith("/gui/container/" + name))) return "주민 거래";
  if (value.endsWith("/gui/container/beacon.png")) return "신호기";
  if (["generic_54", "generic_27", "generic_9"].some((name) => value.includes(name)) || value.includes("chest") || value.includes("shulker") || value.includes("barrel")) return "상자 및 보관함";
  if (value.includes("cartography_table")) return "지도 제작대";
  if (value.includes("stonecutter")) return "돌절단기";
  if (value.includes("crafter")) return "자동 제작기";
  if (value.includes("crafting") || value.includes("crafting_table")) return "작업대";
  if (value.includes("furnace") || value.includes("blast_furnace") || value.includes("smoker")) return "화로";
  if (value.includes("grindstone")) return "숫돌";
  if (value.includes("anvil")) return "모루";
  if (value.includes("smithing")) return "대장장이 작업대";
  if (value.includes("brewing")) return "양조기";
  if (value.includes("enchanting_table") || value.includes("enchanting")) return "마법 부여대";
  if (value.includes("loom")) return "베틀";
  if (fileName === "book.png" || ["page_backward.png", "page_backward_highlighted.png", "page_forward.png", "page_forward_highlighted.png"].includes(fileName)) return "책 UI";
  if (value.includes("creative_inventory")) return "크리에이티브 인벤토리";
  if (["inworld_menu_background.png", "inworld_menu_list_background.png", "inworld_header_separator.png", "inworld_footer_separator.png"].includes(fileName)
    || value.includes("/gui/sprites/pause_menu/")) return "일시 정지 메뉴";
  if (value.includes("/gui/title/") || ["panorama_0.png", "panorama_1.png", "panorama_2.png", "panorama_3.png", "panorama_4.png", "panorama_5.png"].includes(fileName)) return "타이틀 화면";
  if (["options_background.png", "menu_background.png", "menu_list_background.png", "header_separator.png", "footer_separator.png"].includes(fileName)
    || (value.includes("/gui/sprites/icon/") && ["accessibility", "language", "realms_news", "controls", "video", "sound", "resource_pack"].some((name) => fileName.includes(name)))) return "설정 메뉴";
  if (value.includes("/gui/advancements/") || value.includes("/gui/sprites/advancements/")) return "발전 과제";
  if (value.includes("widgets") || value.includes("widget") || value.includes("button") || value.includes("slider") || value.includes("tab") || value.includes("recipe_book")) return "위젯";
  if ((value.includes("/sprites/") && value.includes("icon")) || value.includes("/icons/")) return "아이콘";
  if (value.includes("pumpkinblur") || value.includes("vignette") || value.includes("underwater") || value.includes("spyglass_scope") || value.includes("powder_snow_outline")) return "화면 효과";
  return "기타 UI";
}

const EXACT_TEXTURE_NAMES: Record<string, string> = {
  "inventory": "인벤토리",
  "player_inventory": "플레이어 인벤토리",
  "generic_54": "대형 상자 (54칸)",
  "generic_27": "보관함 (27칸)",
  "generic_9": "소형 보관함 (9칸)",
  "crafting_table": "작업대",
  "crafter": "자동 제작기",
  "disabled_slot": "비활성 슬롯",
  "powered_redstone": "작동 중 레드스톤 표시",
  "unpowered_redstone": "대기 중 레드스톤 표시",
  "page_backward": "책 이전 페이지 버튼",
  "page_backward_highlighted": "책 이전 페이지 버튼 (강조)",
  "page_forward": "책 다음 페이지 버튼",
  "page_forward_highlighted": "책 다음 페이지 버튼 (강조)",
  "tab_items": "크리에이티브 아이템 탭",
  "tab_item_search": "크리에이티브 검색 탭",
  "tab_inventory": "크리에이티브 생존 인벤토리 탭",
  "tabs": "크리에이티브 탭 통합 텍스처",
  "tab_top_selected_1": "상단 선택 탭 1",
  "tab_top_unselected_1": "상단 비선택 탭 1",
  "tab_bottom_selected_1": "하단 선택 탭 1",
  "tab_bottom_unselected_1": "하단 비선택 탭 1",
  "scroller": "크리에이티브 목록 스크롤 손잡이",
  "scroller_disabled": "크리에이티브 비활성 스크롤 손잡이",
  "window": "발전 과제 창 프레임",
  "box_obtained": "달성한 발전 과제 상자",
  "box_unobtained": "미달성 발전 과제 상자",
  "task_frame_obtained": "달성한 일반 과제 프레임",
  "task_frame_unobtained": "미달성 일반 과제 프레임",
  "goal_frame_obtained": "달성한 목표 과제 프레임",
  "goal_frame_unobtained": "미달성 목표 과제 프레임",
  "challenge_frame_obtained": "달성한 도전 과제 프레임",
  "challenge_frame_unobtained": "미달성 도전 과제 프레임",
  "title_box": "발전 과제 제목 상자",
  "tab_above_left": "위쪽 탭 왼쪽",
  "tab_above_middle": "위쪽 탭 가운데",
  "tab_above_right": "위쪽 탭 오른쪽",
  "tab_below_left": "아래쪽 탭 왼쪽",
  "tab_below_middle": "아래쪽 탭 가운데",
  "tab_below_right": "아래쪽 탭 오른쪽",
  "tab_left_top": "왼쪽 탭 위",
  "tab_left_middle": "왼쪽 탭 가운데",
  "tab_left_bottom": "왼쪽 탭 아래",
  "tab_right_top": "오른쪽 탭 위",
  "tab_right_middle": "오른쪽 탭 가운데",
  "tab_right_bottom": "오른쪽 탭 아래",
  "inworld_menu_background": "일시 정지 메뉴 배경",
  "inworld_menu_list_background": "일시 정지 메뉴 목록 배경",
  "inworld_header_separator": "메뉴 상단 구분선",
  "inworld_footer_separator": "메뉴 하단 구분선",
  "bug": "버그 신고 아이콘",
  "feedback": "피드백 아이콘",
  "other_players": "다른 플레이어 아이콘",
  "player_reporting": "플레이어 신고 아이콘",
  "social_interactions": "소셜 상호작용 아이콘",
  "options_background": "구버전 설정 화면 배경",
  "menu_background": "메뉴 공통 배경",
  "menu_list_background": "메뉴 목록 배경",
  "header_separator": "메뉴 상단 구분선",
  "footer_separator": "메뉴 하단 구분선",
  "accessibility": "접근성 설정 아이콘",
  "language": "언어 설정 아이콘",
  "realms_news": "Realms 소식 아이콘",
  "minecraft": "마인크래프트 로고",
  "edition": "에디션 로고",
  "realms": "Realms 로고",
  "panorama_0": "타이틀 파노라마 1면",
  "panorama_1": "타이틀 파노라마 2면",
  "panorama_2": "타이틀 파노라마 3면",
  "panorama_3": "타이틀 파노라마 4면",
  "panorama_4": "타이틀 파노라마 5면",
  "panorama_5": "타이틀 파노라마 6면",
  "panorama_overlay": "타이틀 파노라마 어두움 오버레이",
  "furnace": "화로",
  "blast_furnace": "용광로",
  "smoker": "훈연기",
  "anvil": "모루",
  "smithing": "대장장이 작업대",
  "brewing_stand": "양조기",
  "hopper": "호퍼",
  "dispenser": "발사기",
  "dropper": "발사기 보조 장치",
  "enchanting_table": "마법 부여대",
  "beacon": "신호기",
  "horse": "말 인벤토리",
  "villager": "주민 거래창",
  "villager2": "주민 거래창",
  "merchant": "주민 거래창",
  "loom": "베틀",
  "cartography_table": "지도 제작대",
  "grindstone": "숫돌",
  "stonecutter": "돌절단기",
  "shulker_box": "셜커 상자",
  "barrel": "통 보관함",
  "widgets": "버튼 및 UI 위젯",
  "spectator_widgets": "관전자 위젯",
  "icons": "HUD 아이콘",
  "recipe_book": "제작법 책",
  "recipe_button": "제작법 버튼",
  "advancements": "발전 과제",
  "book": "책 UI",
  "background": "배경 이미지",
  "title": "타이틀 화면",
  "pumpkinblur": "호박 머리 시야 효과",
  "vignette": "화면 가장자리 효과",
  "underwater": "수중 시야 효과",
  "spyglass_scope": "망원경 조준 화면",
  "powder_snow_outline": "눈 속 외곽선 효과",
};

const TEXTURE_WORDS: Record<string, string> = {
  gui: "GUI", ui: "UI", inventory: "인벤토리", player: "플레이어", generic: "일반",
  container: "보관함", chest: "상자", shulker: "셜커", barrel: "통", hopper: "호퍼",
  crafting: "제작", table: "대", furnace: "화로", blast: "용광로", smoker: "훈연기",
  anvil: "모루", grindstone: "숫돌", smithing: "대장장이", brewing: "양조", stand: "대", dispenser: "발사기",
  dropper: "공급기", enchanting: "마법 부여", beacon: "신호기", horse: "말", villager: "주민",
  merchant: "거래", loom: "베틀", cartography: "지도 제작", stonecutter: "돌절단기",
  widgets: "위젯", widget: "위젯", spectator: "관전자", icons: "아이콘", icon: "아이콘",
  recipe: "제작법", book: "책", button: "버튼", background: "배경", advancements: "발전 과제",
  advancement: "발전 과제", stats: "통계", options: "설정", tab: "탭", slot: "슬롯", slots: "슬롯",
  crosshair: "조준점", hotbar: "핫바", heart: "체력", armor: "방어구", food: "허기", air: "공기",
  experience: "경험치", health: "체력", jump: "점프", vehicle: "탈것", powder: "파우더", snow: "눈",
  pumpkin: "호박", blur: "흐림", vignette: "가장자리 효과", underwater: "수중", spyglass: "망원경",
  scope: "조준경", outline: "외곽선", menu: "메뉴", pause: "일시 정지", world: "세계",
  multiplayer: "멀티플레이", server: "서버", game: "게임", logo: "로고", loading: "로딩",
  save: "저장", search: "검색", status: "상태", effect: "효과", progress: "진행", toast: "알림",
};

function getTextureDisplayName(path: string, category: string, fallbackNumber: number): string {
  const fileName = path.replace(/\\/g, "/").split("/").pop() ?? path;
  const baseName = fileName.replace(/\.png$/i, "").toLowerCase();
  const exact = EXACT_TEXTURE_NAMES[baseName];
  if (exact) return exact;
  const genericMatch = baseName.match(/^generic_(\d+)$/);
  if (genericMatch) return `일반 보관함 (${genericMatch[1]}칸)`;

  const translated = baseName.split(/[_-]+/).map((word) => TEXTURE_WORDS[word]).filter(Boolean);
  if (translated.length > 0) return translated.join(" ");
  return `${category} 텍스처 ${fallbackNumber}`;
}

function getTextureEnglishAliases(path: string): string[] {
  const value = path.toLowerCase().replaceAll(String.fromCharCode(92), "/");
  const fileName = value.split("/").pop() ?? value;
  const aliases: string[] = [];
  if (value.includes("generic_54") || value.includes("chest") || value.includes("shulker") || value.includes("barrel")) aliases.push("chest", "large chest", "container", "storage");
  if (value.includes("inventory")) aliases.push("inventory", "player inventory");
  if (value.includes("crafter")) aliases.push("crafter", "automatic crafter", "auto crafting", "crafter GUI");
  if (value.includes("crafting_table") || value.includes("crafting")) aliases.push("crafting table", "workbench", "crafting");
  if (value.includes("furnace") || value.includes("blast_furnace") || value.includes("smoker")) aliases.push("furnace", "blast furnace", "smoker");
  if (value.includes("anvil")) aliases.push("anvil");
  if (value.includes("smithing")) aliases.push("smithing table");
  if (value.includes("brewing")) aliases.push("brewing stand");
  if (value.includes("widgets") || value.includes("widget")) aliases.push("widgets", "ui widget", "button");
  if (fileName === "icons.png" || value.includes("crosshair") || value.includes("hotbar") || value.includes("heart") || value.includes("armor") || value.includes("food") || value.includes("air_meter")) aliases.push("hud", "icons", "status bar");
  if (value.includes("creative_inventory")) aliases.push("creative inventory", "creative mode inventory", "creative tabs", "creative search tab", "creative item tab", "creative survival tab");
  if (value.includes("/gui/sprites/pause_menu/") || ["inworld_menu_background.png", "inworld_menu_list_background.png", "inworld_header_separator.png", "inworld_footer_separator.png"].includes(fileName)) aliases.push("pause menu", "in-game menu", "escape menu", "game menu", "pause screen", "inworld menu");
  if (value.includes("/gui/title/") || fileName.startsWith("panorama_")) aliases.push("title screen", "main menu", "minecraft title", "minecraft logo", "title panorama", "panorama background", "title background", "edition logo");
  if (["options_background.png", "menu_background.png", "menu_list_background.png", "header_separator.png", "footer_separator.png"].includes(fileName)
    || (value.includes("/gui/sprites/icon/") && ["accessibility", "language", "realms_news", "controls", "video", "sound", "resource_pack"].some((name) => fileName.includes(name)))) aliases.push("options", "options screen", "settings menu", "game settings", "video settings", "sound settings", "controls menu", "accessibility settings", "language settings");
  if (value.includes("/gui/advancements/") || value.includes("/gui/sprites/advancements/")) aliases.push("advancements", "advancement screen", "achievement screen", "advancement tab", "advancement frame", "task frame", "goal frame", "challenge frame");
  if (fileName === "book.png" || fileName.startsWith("page_backward") || fileName.startsWith("page_forward")) aliases.push("book screen", "written book", "writable book", "book and quill", "book page", "page turn");
  if (value.includes("recipe")) aliases.push("recipe book", "recipe button");
  if (["villager.png", "villager2.png", "merchant.png"].some((name) => value.endsWith("/gui/container/" + name))) aliases.push("villager", "merchant", "trading", "trade screen");
  if (value.endsWith("/gui/container/beacon.png")) aliases.push("beacon", "beacon GUI", "payment slot");
  return aliases;
}

function createTextureSearchText(path: string, name: string, category: string, displayName: string): string {
  return [path, name, category, displayName, ...getTextureEnglishAliases(path)]
    .join(" ")
    .toLocaleLowerCase();
}


// 각 바닐라 GUI 화면에 실제로 사용되는 텍스처를 파일 경로와 이름으로 연결합니다.
// 버전별로 파일이 통합/분리되어 있기 때문에 폴더명과 텍스처 이름을 함께 검사합니다.
function matchesVanillaPage(texture: ImportedTexture, page: string): boolean {
  const path = texture.path.replaceAll(String.fromCharCode(92), "/").toLowerCase();
  const fileName = path.split("/").pop() ?? path;
  switch (page) {
    case "HUD":
      return ["icons.png", "widgets.png", "bars.png"].includes(fileName) || path.includes("/hud/") || path.includes("crosshair") || path.includes("hotbar") || path.includes("heart") || path.includes("armor") || path.includes("food") || path.includes("air_meter") || path.includes("experience_bar") || path.includes("jump_bar") || path.includes("vehicle_health") || path.includes("mount_health");
    case "인벤토리":
      return path.includes("inventory") || path.includes("player_inventory");
    case "말 인벤토리":
      return path.endsWith("/gui/container/horse.png");
    case "상자":
      return path.includes("generic_9") || path.includes("generic_27") || path.includes("generic_54") || path.includes("chest") || path.includes("shulker") || path.includes("barrel") || path.includes("dispenser") || path.includes("dropper");
    case "호퍼":
      return path.includes("hopper");
    case "마법 부여대":
      return path.includes("enchanting_table") || path.includes("enchanting");
    case "베틀":
      return fileName === "loom.png" || path.includes("/loom/");
    case "지도 제작대":
      return path.includes("cartography_table");
    case "작업대":
      return path.includes("crafting") || path.includes("recipe_book") || path.includes("recipe_button");
    case "자동 제작기":
      return fileName === "crafter.png" || path.includes("/crafter/");
    case "돌절단기":
      return path.includes("stonecutter");
    case "책 UI":
      return fileName === "book.png" || fileName.startsWith("page_backward") || fileName.startsWith("page_forward");
    case "크리에이티브 인벤토리":
      return path.includes("/creative_inventory/");
    case "발전 과제":
      return path.includes("/gui/advancements/") || path.includes("/gui/sprites/advancements/");
    case "일시 정지 메뉴":
      return ["inworld_menu_background.png", "inworld_menu_list_background.png", "inworld_header_separator.png", "inworld_footer_separator.png"].includes(fileName)
        || path.includes("/gui/sprites/pause_menu/");
    case "타이틀 화면":
      return path.includes("/gui/title/") || ["panorama_0.png", "panorama_1.png", "panorama_2.png", "panorama_3.png", "panorama_4.png", "panorama_5.png"].includes(fileName);
    case "설정 메뉴":
      return ["options_background.png", "menu_background.png", "menu_list_background.png", "header_separator.png", "footer_separator.png"].includes(fileName)
        || (path.includes("/gui/sprites/icon/") && ["accessibility", "language", "realms_news", "controls", "video", "sound", "resource_pack"].some((name) => fileName.includes(name)));
    case "신호기":
      return path.endsWith("/gui/container/beacon.png");
    case "주민 거래":
      return ["villager.png", "villager2.png", "merchant.png"].includes(fileName) && path.includes("/gui/container/");
    case "화로":
      return path.includes("furnace") || path.includes("blast_furnace") || path.includes("smoker");
    case "모루":
      return path.includes("anvil");
    case "숫돌":
      return path.includes("grindstone");
    case "대장장이 작업대":
      return path.includes("smithing");
    case "양조기":
      return path.includes("brewing");
    case "발사기·공급기":
      return fileName === "dispenser.png" || fileName === "dropper.png";
    case "위젯":
      return fileName === "widgets.png" || fileName === "spectator_widgets.png" || path.includes("/widget/") || path.includes("/widgets/") || path.includes("button") || path.includes("slider") || path.includes("tab");
    default:
      return false;
  }
}

function findTextureBySuffix(textures: ImportedTexture[], ...suffixes: string[]): ImportedTexture | undefined {
  const matches = textures.filter((texture) => {
    const path = texture.path.replace(/\\/g, "/").toLowerCase();
    return suffixes.some((suffix) => path.endsWith(suffix.toLowerCase()));
  });

  // 같은 파일명이 여러 네임스페이스에 있으면 바닐라 원본인 minecraft를 우선합니다.
  return matches.find((texture) =>
    /assets\/minecraft\/textures\//i.test(texture.path.replace(/\\/g, "/"))
  ) ?? matches[0];
}

function parseStoredPalette(value: string | null): string[] | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    const valid = parsed.filter((item): item is string => typeof item === "string" && /^#[0-9a-fA-F]{6}$/.test(item));
    const unique = Array.from(new Set(valid.map((item) => item.toUpperCase())));
    return unique.length > 0 ? unique.slice(0, MAX_PALETTE_COLORS) : null;
  } catch {
    return null;
  }
}

const vanillaItems = ["인벤토리", "말 인벤토리", "상자", "작업대", "자동 제작기", "책 UI", "크리에이티브 인벤토리", "발전 과제", "일시 정지 메뉴", "타이틀 화면", "설정 메뉴", "돌절단기", "신호기", "주민 거래", "화로", "모루", "숫돌", "대장장이 작업대", "양조기", "발사기·공급기", "호퍼", "마법 부여대", "베틀", "지도 제작대", "위젯", "HUD"];
const customPages = ["메인 메뉴", "상점", "퀘스트", "워프", "스탯"];
const toolItems: [Tool, string, string][] = [
  ["select", "선택", "V"], ["move", "이동", "M"], ["pencil", "연필", "B"],
  ["eraser", "지우개", "E"], ["fill", "채우기", "G"], ["eyedropper", "스포이드", "I"],
  ["line", "직선", "L"], ["rectangle", "사각형", "R"], ["ellipse", "타원", "O"],
];

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [Number.parseInt(value.slice(0, 2), 16), Number.parseInt(value.slice(2, 4), 16), Number.parseInt(value.slice(4, 6), 16)];
}

function normalizeRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 };
}

/**
 * 작은 텍스처일수록 한 픽셀을 충분히 크게 보여 주고,
 * 256px 이상은 긴 변이 약 896 화면 픽셀에 오도록 기본 배율을 계산한다.
 * 예: 1px → 12,800%, 256px → 350%, 800px → 약 110%.
 */
function calculateRecommendedZoom(width: number, height: number): number {
  const longestSide = Math.max(1, width, height);
  const logSize = Math.min(8, Math.max(0, Math.log2(longestSide)));
  const targetDisplaySize = 128 + (896 - 128) * (logSize / 8);
  const rawZoom = (targetDisplaySize / longestSide) * 100;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(rawZoom / 10) * 10));
}

function getZoomStep(currentZoom: number): number {
  if (currentZoom >= 10000) return 1000;
  if (currentZoom >= 5000) return 500;
  if (currentZoom >= 2000) return 250;
  if (currentZoom >= 1000) return 100;
  return 50;
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const brushPreviewRef = useRef<HTMLDivElement>(null);
  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const saveProjectActionRef = useRef<() => void>(() => undefined);
  const layerCanvasesRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const compositeFrameRef = useRef<number | null>(null);
  const compositeDirtyRectRef = useRef<Rect | null>(null);
  const compositeNeedsFullRenderRef = useRef(false);
  const hoverUpdateFrameRef = useRef<number | null>(null);
  const pendingHoverUpdateRef = useRef<{ canvas: HTMLCanvasElement; point: Point; clientX: number; clientY: number } | null>(null);
  const historyRestoreTokenRef = useRef(0);
  const circleBrushMasksRef = useRef<Map<number, Point[]>>(new Map());
  const isDrawingRef = useRef(false);
  const isSelectingRef = useRef(false);
  const isMovingRef = useRef(false);
  const selectionStartRef = useRef<Point | null>(null);
  const lastPointRef = useRef<Point | null>(null);
  const pixelPerfectStrokeRef = useRef<PixelPerfectStroke | null>(null);
  const selectionRef = useRef<Rect | null>(null);
  const shapePreviewRef = useRef<ShapePreview | null>(null);
  const shapePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const movePreviewRef = useRef<MovePreview | null>(null);
  const moveStartPositionRef = useRef<Point | null>(null);
  const selectionResizePreviewRef = useRef<SelectionResizePreview | null>(null);
  const layerClipboardRef = useRef<LayerClipboard | null>(null);
  const historyRef = useRef<HistorySnapshot[]>([]);
  const historyIndexRef = useRef(-1);
  const nextLayerIdRef = useRef(2);
  const layersRef = useRef<LayerMeta[]>([{ id: 1, name: "기본 픽셀 레이어", visible: true, locked: false, alphaLocked: false, opacity: 100 }]);
  const sizeRef = useRef({ width: INITIAL_WIDTH, height: INITIAL_HEIGHT });
  const activeLayerRef = useRef(1);

  const [projectName, setProjectName] = useState("새 프로젝트");
  const [mode, setMode] = useState<Mode>("vanilla");
  const [selected, setSelected] = useState("인벤토리");
  const [tool, setTool] = useState<Tool>("pencil");
  const [zoom, setZoom] = useState(() => calculateRecommendedZoom(INITIAL_WIDTH, INITIAL_HEIGHT));
  const zoomRef = useRef(zoom);
  const [activeTab, setActiveTab] = useState("탐색기");
  const [showVanillaLibrary, setShowVanillaLibrary] = useState(false);
  const [selectedVanillaPage, setSelectedVanillaPage] = useState("인벤토리");
  const [vanillaWorkbenchActive, setVanillaWorkbenchActive] = useState(false);
  const [vanillaWorkbenchRegions, setVanillaWorkbenchRegions] = useState<VanillaWorkbenchRegion[]>([]);
  const vanillaWorkbenchActiveRef = useRef(false);
  const vanillaWorkbenchBackupRef = useRef<HistorySnapshot | null>(null);
  const vanillaWorkbenchRegionsRef = useRef<VanillaWorkbenchRegion[]>([]);
  const vanillaHudLoadSequenceRef = useRef(0);
  const [showGrid, setShowGrid] = useState(true);
  const [color, setColor] = useState("#FFFFFF");
  const [brushSize, setBrushSize] = useState(1);
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [brushShape, setBrushShape] = useState<BrushShape>("square");
  const [shapeFillMode, setShapeFillMode] = useState<ShapeFillMode>("outline");
  const [fillTolerance, setFillTolerance] = useState(0);
  const [pixelPerfectEnabled, setPixelPerfectEnabled] = useState(false);
  const [paletteColors, setPaletteColors] = useState<string[]>(DEFAULT_PALETTE);
  const [selectedPaletteColor, setSelectedPaletteColor] = useState<string | null>(null);
  const [replaceSourceColor, setReplaceSourceColor] = useState("#FFFFFF");
  const [replaceTolerance, setReplaceTolerance] = useState(0);
  const [saved, setSaved] = useState(true);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [pointerPosition, setPointerPosition] = useState("X: —  Y: —");
  const [hoverPoint, setHoverPoint] = useState<Point | null>(null);
  const [layers, setLayers] = useState<LayerMeta[]>(layersRef.current);
  const layerOpacityChangePendingRef = useRef(false);
  const [activeLayerId, setActiveLayerId] = useState(1);
  const [editingLayerId, setEditingLayerId] = useState<number | null>(null);
  const [editingLayerName, setEditingLayerName] = useState("");
  const [hasLayerClipboard, setHasLayerClipboard] = useState(false);
  const [canvasWidth, setCanvasWidth] = useState(INITIAL_WIDTH);
  const [canvasHeight, setCanvasHeight] = useState(INITIAL_HEIGHT);
  const [canvasSizeDraftWidth, setCanvasSizeDraftWidth] = useState(INITIAL_WIDTH);
  const [canvasSizeDraftHeight, setCanvasSizeDraftHeight] = useState(INITIAL_HEIGHT);
  const [selectionRect, setSelectionRect] = useState<Rect | null>(null);
  const [hoverSelectionHandle, setHoverSelectionHandle] = useState<SelectionResizeHandle | null>(null);
  const [selectionMoveStep, setSelectionMoveStep] = useState<1 | 10>(1);
  const [importedTextures, setImportedTextures] = useState<ImportedTexture[]>([]);
  const [importedArchiveName, setImportedArchiveName] = useState("");
  const [importedArchiveKind, setImportedArchiveKind] = useState<"JAR" | "ZIP" | null>(null);
  const [importedArchiveSourcePath, setImportedArchiveSourcePath] = useState("");
  const [textureCategoryFilter, setTextureCategoryFilter] = useState("전체");
  const [textureSearch, setTextureSearch] = useState("");
  const [textureListLimit, setTextureListLimit] = useState(INITIAL_TEXTURE_LIST_LIMIT);
  const [selectedTexturePath, setSelectedTexturePath] = useState<string | null>(null);
  const [selectedHudTexturePath, setSelectedHudTexturePath] = useState<string | null>(null);
  const [selectedWorkbenchTexturePath, setSelectedWorkbenchTexturePath] = useState<string | null>(null);
  const [inventorySlotArtwork, setInventorySlotArtwork] = useState<Record<string, string>>({});
  const [inventoryBackgroundArtwork, setInventoryBackgroundArtwork] = useState<string | null>(null);
  const [chestBackgroundArtwork, setChestBackgroundArtwork] = useState<Record<string, string>>({});
  const [craftingBackgroundArtwork, setCraftingBackgroundArtwork] = useState<string | null>(null);
  const [craftingPreviewBackgroundDataUrl, setCraftingPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [crafterBackgroundArtwork, setCrafterBackgroundArtwork] = useState<string | null>(null);
  const [crafterPreviewBackgroundDataUrl, setCrafterPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [bookBackgroundArtwork, setBookBackgroundArtwork] = useState<string | null>(null);
  const [bookPreviewBackgroundDataUrl, setBookPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [furnaceBackgroundArtwork, setFurnaceBackgroundArtwork] = useState<Record<string, string>>({});
  const [furnacePreviewBackgroundDataUrl, setFurnacePreviewBackgroundDataUrl] = useState<string | null>(null);
  const [anvilBackgroundArtwork, setAnvilBackgroundArtwork] = useState<string | null>(null);
  const [anvilPreviewBackgroundDataUrl, setAnvilPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [smithingBackgroundArtwork, setSmithingBackgroundArtwork] = useState<string | null>(null);
  const [smithingPreviewBackgroundDataUrl, setSmithingPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [brewingBackgroundArtwork, setBrewingBackgroundArtwork] = useState<string | null>(null);
  const [brewingPreviewBackgroundDataUrl, setBrewingPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [hopperBackgroundArtwork, setHopperBackgroundArtwork] = useState<string | null>(null);
  const [hopperPreviewBackgroundDataUrl, setHopperPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [enchantingBackgroundArtwork, setEnchantingBackgroundArtwork] = useState<string | null>(null);
  const [enchantingPreviewBackgroundDataUrl, setEnchantingPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [loomBackgroundArtwork, setLoomBackgroundArtwork] = useState<string | null>(null);
  const [loomPreviewBackgroundDataUrl, setLoomPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [cartographyBackgroundArtwork, setCartographyBackgroundArtwork] = useState<string | null>(null);
  const [cartographyPreviewBackgroundDataUrl, setCartographyPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [grindstoneBackgroundArtwork, setGrindstoneBackgroundArtwork] = useState<string | null>(null);
  const [grindstonePreviewBackgroundDataUrl, setGrindstonePreviewBackgroundDataUrl] = useState<string | null>(null);
  const [stonecutterBackgroundArtwork, setStonecutterBackgroundArtwork] = useState<string | null>(null);
  const [stonecutterPreviewBackgroundDataUrl, setStonecutterPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [beaconBackgroundArtwork, setBeaconBackgroundArtwork] = useState<string | null>(null);
  const [beaconPreviewBackgroundDataUrl, setBeaconPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [villagerBackgroundArtwork, setVillagerBackgroundArtwork] = useState<string | null>(null);
  const [villagerPreviewBackgroundDataUrl, setVillagerPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [horseBackgroundArtwork, setHorseBackgroundArtwork] = useState<string | null>(null);
  const [horsePreviewBackgroundDataUrl, setHorsePreviewBackgroundDataUrl] = useState<string | null>(null);
  const [horseMountType, setHorseMountType] = useState<"horse" | "donkey" | "llama">("horse");
  const [horseHasChest, setHorseHasChest] = useState(false);
  const [llamaCargoColumns, setLlamaCargoColumns] = useState(5);
  const [widgetAssetSearch, setWidgetAssetSearch] = useState("");
  const [creativeInventoryAssetSearch, setCreativeInventoryAssetSearch] = useState("");
  const [advancementAssetSearch, setAdvancementAssetSearch] = useState("");
  const [pauseMenuAssetSearch, setPauseMenuAssetSearch] = useState("");
  const [titleScreenAssetSearch, setTitleScreenAssetSearch] = useState("");
  const [settingsMenuAssetSearch, setSettingsMenuAssetSearch] = useState("");
  const [selectedFurnaceType, setSelectedFurnaceType] = useState<"furnace" | "blast_furnace" | "smoker">("furnace");
  const [selectedChestSize, setSelectedChestSize] = useState<"single" | "double">("single");
  const [chestPreviewBackgroundDataUrl, setChestPreviewBackgroundDataUrl] = useState<string | null>(null);
  const [selectedInventorySlotTitle, setSelectedInventorySlotTitle] = useState("");
  const [isImportingArchive, setIsImportingArchive] = useState(false);
  const [notice, setNotice] = useState("준비 완료");

  const items = mode === "vanilla" ? vanillaItems : customPages;
  const canUndo = historyIndexRef.current > 0;
  const canRedo = historyIndexRef.current >= 0 && historyIndexRef.current < historyRef.current.length - 1;
  const activeLayer = layers.find((layer) => layer.id === activeLayerId) ?? null;

  function updateSelection(next: Rect | null) {
    selectionRef.current = next;
    setSelectionRect(next);
    window.requestAnimationFrame(renderComposite);
  }

  function getLayerCanvas(id: number, width = sizeRef.current.width, height = sizeRef.current.height): HTMLCanvasElement {
    let layerCanvas = layerCanvasesRef.current.get(id);
    if (!layerCanvas) {
      layerCanvas = document.createElement("canvas");
      layerCanvas.width = width;
      layerCanvas.height = height;
      layerCanvasesRef.current.set(id, layerCanvas);
    }
    return layerCanvas;
  }

  function ensureEditableActiveLayer(): LayerMeta {
    let active = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (active && !active.locked) return active;
    const nextId = Math.max(nextLayerIdRef.current, ...layersRef.current.map((layer) => layer.id + 1), 2);
    nextLayerIdRef.current = nextId + 1;
    active = { id: nextId, name: "그리기 레이어", visible: true, locked: false, alphaLocked: false, opacity: 100 };
    layersRef.current = [...layersRef.current, active];
    setLayers(layersRef.current);
    activeLayerRef.current = nextId;
    setActiveLayerId(nextId);
    getLayerCanvas(nextId);
    return active;
  }

  function stampBrush(context: CanvasRenderingContext2D, left: number, top: number, size: number, erase = false) {
    if (brushShape === "square") {
      if (erase) context.clearRect(left, top, size, size);
      else context.fillRect(left, top, size, size);
      return;
    }
    let mask = circleBrushMasksRef.current.get(size);
    if (!mask) {
      mask = [];
      const center = (size - 1) / 2;
      const radius = size % 2 === 0 ? size / 2 : Math.max(0.5, center + 0.2);
      const radiusSquared = radius * radius;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x - center;
          const dy = y - center;
          if (dx * dx + dy * dy <= radiusSquared) mask.push({ x, y });
        }
      }
      circleBrushMasksRef.current.set(size, mask);
    }
    for (const pixel of mask) {
      if (erase) context.clearRect(left + pixel.x, top + pixel.y, 1, 1);
      else context.fillRect(left + pixel.x, top + pixel.y, 1, 1);
    }
  }

  function drawShape(context: CanvasRenderingContext2D, preview: ShapePreview, preserveAlpha = false) {
    const { start, end, tool: shapeTool } = preview;
    context.save();
    context.imageSmoothingEnabled = false;
    context.globalAlpha = brushOpacity / 100;
    if (preserveAlpha) context.globalCompositeOperation = "source-atop";
    context.fillStyle = color;
    const stampPixel = (x: number, y: number) => {
      const region = vanillaWorkbenchActiveRef.current
        ? vanillaWorkbenchRegionsRef.current.find((item) => x >= item.x && y >= item.y && x < item.x + item.drawWidth && y < item.y + item.drawHeight)
        : undefined;
      const scale = region?.scale ?? 1;
      const snappedX = region ? region.x + Math.floor((x - region.x) / scale) * scale : x;
      const snappedY = region ? region.y + Math.floor((y - region.y) / scale) * scale : y;
      const scaledBrushSize = Math.max(1, brushSize * scale);
      // 확대 배치된 HUD 영역에서는 브러시 중심을 확대 배율이 아닌 원본 픽셀 단위로 계산합니다.
      const offset = region ? Math.floor(brushSize / 2) * scale : Math.floor(scaledBrushSize / 2);
      stampBrush(context, snappedX - offset, snappedY - offset, scaledBrushSize);
    };
    const drawPixelLine = (from: Point, to: Point) => {
      let x = from.x;
      let y = from.y;
      const dx = Math.abs(to.x - from.x);
      const sx = from.x < to.x ? 1 : -1;
      const dy = -Math.abs(to.y - from.y);
      const sy = from.y < to.y ? 1 : -1;
      let error = dx + dy;
      while (true) {
        stampPixel(x, y);
        if (x === to.x && y === to.y) break;
        const twiceError = 2 * error;
        if (twiceError >= dy) { error += dy; x += sx; }
        if (twiceError <= dx) { error += dx; y += sy; }
      }
    };

    if (shapeTool === "line") {
      drawPixelLine(start, end);
    } else if (shapeTool === "rectangle") {
      const left = Math.min(start.x, end.x);
      const right = Math.max(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const bottom = Math.max(start.y, end.y);
      if (shapeFillMode === "filled") {
        for (let y = top; y <= bottom; y += 1) drawPixelLine({ x: left, y }, { x: right, y });
      } else {
        drawPixelLine({ x: left, y: top }, { x: right, y: top });
        if (bottom !== top) drawPixelLine({ x: left, y: bottom }, { x: right, y: bottom });
        if (right !== left) {
          drawPixelLine({ x: left, y: top }, { x: left, y: bottom });
          drawPixelLine({ x: right, y: top }, { x: right, y: bottom });
        }
      }
    } else {
      const left = Math.min(start.x, end.x);
      const right = Math.max(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const bottom = Math.max(start.y, end.y);
      const radiusX = (right - left) / 2;
      const radiusY = (bottom - top) / 2;
      const centerX = (left + right) / 2;
      const centerY = (top + bottom) / 2;
      if (shapeFillMode === "filled" && radiusX > 0 && radiusY > 0) {
        for (let x = left; x <= right; x += 1) {
          const normalizedX = (x - centerX) / radiusX;
          const verticalRadius = radiusY * Math.sqrt(Math.max(0, 1 - normalizedX * normalizedX));
          drawPixelLine({ x, y: Math.ceil(centerY - verticalRadius) }, { x, y: Math.floor(centerY + verticalRadius) });
        }
      } else if (radiusX === 0) {
        drawPixelLine({ x: left, y: top }, { x: left, y: bottom });
      } else if (radiusY === 0) {
        drawPixelLine({ x: left, y: top }, { x: right, y: top });
      } else {
        let previousTop: Point | null = null;
        let previousBottom: Point | null = null;
        for (let x = left; x <= right; x += 1) {
          const normalizedX = (x - centerX) / radiusX;
          const remaining = Math.max(0, 1 - normalizedX * normalizedX);
          const verticalRadius = radiusY * Math.sqrt(remaining);
          const topY = Math.round(centerY - verticalRadius);
          const bottomY = Math.round(centerY + verticalRadius);
          const currentTop = { x, y: topY };
          const currentBottom = { x, y: bottomY };
          if (previousTop) drawPixelLine(previousTop, currentTop);
          else stampPixel(currentTop.x, currentTop.y);
          if (previousBottom) drawPixelLine(previousBottom, currentBottom);
          else if (bottomY !== topY) stampPixel(currentBottom.x, currentBottom.y);
          previousTop = currentTop;
          previousBottom = currentBottom;
        }
      }
    }
    context.restore();
  }

  function scheduleCompositeFrame() {
    if (compositeFrameRef.current !== null) return;
    compositeFrameRef.current = window.requestAnimationFrame(() => {
      compositeFrameRef.current = null;
      const dirty = compositeDirtyRectRef.current;
      const needsFullRender = compositeNeedsFullRenderRef.current;
      compositeDirtyRectRef.current = null;
      compositeNeedsFullRenderRef.current = false;

      if (
        needsFullRender ||
        !dirty ||
        selectionRef.current ||
        movePreviewRef.current ||
        selectionResizePreviewRef.current ||
        shapePreviewRef.current
      ) {
        renderCompositeNow();
      } else {
        renderCompositeRegionNow(dirty);
      }
    });
  }

  function renderComposite() {
    compositeNeedsFullRenderRef.current = true;
    scheduleCompositeFrame();
  }

  function renderCompositeDirty(rect: Rect) {
    if (rect.width <= 0 || rect.height <= 0) return;
    if (!compositeNeedsFullRenderRef.current) {
      const current = compositeDirtyRectRef.current;
      if (!current) {
        compositeDirtyRectRef.current = { ...rect };
      } else {
        const left = Math.min(current.x, rect.x);
        const top = Math.min(current.y, rect.y);
        const right = Math.max(current.x + current.width, rect.x + rect.width);
        const bottom = Math.max(current.y + current.height, rect.y + rect.height);
        compositeDirtyRectRef.current = { x: left, y: top, width: right - left, height: bottom - top };
      }
    }
    scheduleCompositeFrame();
  }

  function renderCompositeNow() {
    const display = canvasRef.current;
    if (!display) return;
    const { width, height } = sizeRef.current;
    if (display.width !== width) display.width = width;
    if (display.height !== height) display.height = height;
    const context = display.getContext("2d");
    if (!context) return;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, width, height);

    for (const layer of layersRef.current) {
      if (!layer.visible) continue;
      const movingPreview = movePreviewRef.current?.layerId === layer.id ? movePreviewRef.current : null;
      const layerCanvas = movingPreview?.baseCanvas ?? layerCanvasesRef.current.get(layer.id);
      if (layerCanvas) {
        context.save();
        context.globalAlpha = Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100;
        context.drawImage(layerCanvas, 0, 0);
        context.restore();
      }

      // 이동 중에는 실제 레이어를 수정하지 않은 복제본을 표시합니다.
      // 미리보기는 반투명하게 겹쳐 보여 목적지의 기존 그림도 확인할 수 있습니다.
      if (movingPreview) {
        context.save();
        context.globalAlpha = (Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100) * 0.65;
        context.imageSmoothingEnabled = false;
        context.drawImage(movingPreview.canvas, movingPreview.x, movingPreview.y);
        context.restore();
      }

      // 크기 조절 미리보기 역시 해당 레이어의 실제 쌓임 순서에 표시합니다.
      if (layer.id === activeLayerRef.current && selectionResizePreviewRef.current) {
        const preview = selectionResizePreviewRef.current;
        context.save();
        context.imageSmoothingEnabled = false;
        context.globalAlpha = Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100;
        context.drawImage(preview.canvas, preview.rect.x, preview.rect.y, preview.rect.width, preview.rect.height);
        context.restore();
      }
    }
    if (shapePreviewRef.current) {
      const preview = shapePreviewRef.current;
      const activeMeta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
      const activeCanvas = activeMeta ? layerCanvasesRef.current.get(activeMeta.id) : undefined;
      if (activeMeta?.alphaLocked && activeCanvas) {
        let previewCanvas = shapePreviewCanvasRef.current;
        if (!previewCanvas || previewCanvas.width !== width || previewCanvas.height !== height) {
          previewCanvas = document.createElement("canvas");
          previewCanvas.width = width;
          previewCanvas.height = height;
          shapePreviewCanvasRef.current = previewCanvas;
        }
        const previewContext = previewCanvas.getContext("2d");
        if (previewContext) {
          previewContext.clearRect(0, 0, width, height);
          drawShape(previewContext, preview);
          previewContext.save();
          previewContext.globalCompositeOperation = "destination-in";
          previewContext.drawImage(activeCanvas, 0, 0);
          previewContext.restore();
          context.save();
          context.globalAlpha = Math.max(0, Math.min(100, activeMeta.opacity ?? 100)) / 100;
          context.drawImage(previewCanvas, 0, 0);
          context.restore();
        }
      } else {
        drawShape(context, preview);
      }
    }
    const selection = selectionRef.current;
    if (selection && selection.width > 0 && selection.height > 0) {
      context.save();
      context.lineWidth = 1;
      context.setLineDash([3, 2]);
      context.strokeStyle = "#ffffff";
      context.strokeRect(selection.x + 0.5, selection.y + 0.5, Math.max(0, selection.width - 1), Math.max(0, selection.height - 1));
      context.lineDashOffset = 3;
      context.strokeStyle = "#242424";
      context.strokeRect(selection.x + 0.5, selection.y + 0.5, Math.max(0, selection.width - 1), Math.max(0, selection.height - 1));
      context.restore();
    }
  }

  function renderCompositeRegionNow(rect: Rect) {
    const display = canvasRef.current;
    if (!display) return;
    const { width, height } = sizeRef.current;
    if (display.width !== width) display.width = width;
    if (display.height !== height) display.height = height;

    const left = Math.max(0, Math.floor(rect.x));
    const top = Math.max(0, Math.floor(rect.y));
    const right = Math.min(width, Math.ceil(rect.x + rect.width));
    const bottom = Math.min(height, Math.ceil(rect.y + rect.height));
    const regionWidth = right - left;
    const regionHeight = bottom - top;
    if (regionWidth <= 0 || regionHeight <= 0) return;

    const context = display.getContext("2d");
    if (!context) return;
    context.save();
    context.beginPath();
    context.rect(left, top, regionWidth, regionHeight);
    context.clip();
    context.clearRect(left, top, regionWidth, regionHeight);
    context.imageSmoothingEnabled = false;

    for (const layer of layersRef.current) {
      if (!layer.visible) continue;
      const layerCanvas = layerCanvasesRef.current.get(layer.id);
      if (!layerCanvas) continue;
      context.save();
      context.globalAlpha = Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100;
      context.drawImage(layerCanvas, left, top, regionWidth, regionHeight, left, top, regionWidth, regionHeight);
      context.restore();
    }
    context.restore();
  }

  function updateLayers(next: LayerMeta[]) {
    layersRef.current = next;
    setLayers(next);
    window.requestAnimationFrame(renderComposite);
  }

  function createSnapshot(): HistorySnapshot {
    return {
      width: sizeRef.current.width,
      height: sizeRef.current.height,
      activeLayerId: activeLayerRef.current,
      layers: layersRef.current.map((meta) => ({ meta: { ...meta }, png: getLayerCanvas(meta.id).toDataURL("image/png") })),
    };
  }

  function commitHistory(message = "변경 사항 있음") {
    const next = historyRef.current.slice(0, historyIndexRef.current + 1);
    next.push(createSnapshot());
    if (next.length > 51) next.shift();
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    setHistoryVersion((value) => value + 1);
    setSaved(false);
    setNotice(message);
  }

  useEffect(() => {
    getLayerCanvas(1);
    renderComposite();
    historyRef.current = [createSnapshot()];
    historyIndexRef.current = 0;
    setHistoryVersion((value) => value + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (compositeFrameRef.current !== null) window.cancelAnimationFrame(compositeFrameRef.current);
    if (hoverUpdateFrameRef.current !== null) window.cancelAnimationFrame(hoverUpdateFrameRef.current);
    historyRestoreTokenRef.current += 1;
  }, []);

  // pointermove보다 잦은 원시 포인터 샘플을 받아 브러시 표시만 즉시 추적합니다.
  // 지원되지 않는 환경에서는 아래 React pointermove 경로가 그대로 대체 동작합니다.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || (tool !== "pencil" && tool !== "eraser")) return;

    const handleRawPointerUpdate = (event: Event) => {
      const pointerEvent = event as PointerEvent;
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      let sample: PointerEvent = pointerEvent;
      try {
        const coalesced = pointerEvent.getCoalescedEvents?.();
        if (coalesced && coalesced.length > 0) sample = coalesced[coalesced.length - 1];
      } catch {
        // Chromium 환경에서 coalesced samples를 지원하지 않으면 원본 이벤트를 사용합니다.
      }
      updateBrushPreviewPositionAt(canvas, sample.clientX, sample.clientY);
    };

    canvas.addEventListener("pointerrawupdate", handleRawPointerUpdate, { passive: true });
    return () => canvas.removeEventListener("pointerrawupdate", handleRawPointerUpdate);
  }, [tool, brushSize, brushShape, canvasWidth, canvasHeight]);

  useEffect(() => {
    try {
      const storedPalette = parseStoredPalette(window.localStorage.getItem(PALETTE_STORAGE_KEY));
      if (storedPalette) setPaletteColors(storedPalette);
    } catch (error) {
      console.warn("Could not load the saved MGUI color palette:", error);
    }
  }, []);

  // 캔버스 화면이 전환되어 DOM 요소가 새로 연결된 직후에도 실제 합성 결과를 그립니다.
  // 이전 화면의 캔버스를 대상으로 예약된 RAF가 먼저 실행되어 새 캔버스가 비는 문제를 막습니다.
  useLayoutEffect(() => {
    if (!canvasRef.current) return;
    renderCompositeNow();
  }, [layers, canvasWidth, canvasHeight, selectionRect, showVanillaLibrary, vanillaWorkbenchActive]);

  useEffect(() => {
    setCanvasSizeDraftWidth(canvasWidth);
    setCanvasSizeDraftHeight(canvasHeight);
  }, [canvasWidth, canvasHeight]);

  function resizeAllLayers(width: number, height: number) {
    for (const meta of layersRef.current) {
      const oldCanvas = getLayerCanvas(meta.id);
      if (oldCanvas.width === width && oldCanvas.height === height) continue;
      const preserved = document.createElement("canvas");
      preserved.width = oldCanvas.width;
      preserved.height = oldCanvas.height;
      const preservedContext = preserved.getContext("2d");
      if (preservedContext) preservedContext.drawImage(oldCanvas, 0, 0);
      oldCanvas.width = width;
      oldCanvas.height = height;
      const context = oldCanvas.getContext("2d");
      if (context) {
        context.imageSmoothingEnabled = false;
        context.drawImage(preserved, 0, 0);
      }
    }
    sizeRef.current = { width, height };
    setCanvasWidth(width);
    setCanvasHeight(height);
    updateSelection(null);
    window.requestAnimationFrame(renderComposite);
  }

  function applyZoom(nextZoom: number): number {
    const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom)));
    zoomRef.current = clampedZoom;
    setZoom(clampedZoom);
    return clampedZoom;
  }

  function handleCanvasWheel(event: ReactWheelEvent<HTMLDivElement>) {
    // 캔버스 영역에서 휠을 굴리면 마우스 포인터가 가리키는 픽셀을 기준으로 확대/축소합니다.
    event.preventDefault();
    const viewport = event.currentTarget;
    const canvas = canvasRef.current;
    if (!canvas || event.deltaY === 0) return;

    const currentZoom = zoomRef.current;
    const step = getZoomStep(currentZoom);
    const nextZoom = applyZoom(currentZoom + (event.deltaY < 0 ? step : -step));
    if (nextZoom === currentZoom) return;

    const viewportBounds = viewport.getBoundingClientRect();
    const canvasBounds = canvas.getBoundingClientRect();
    const pointerX = event.clientX - viewportBounds.left - viewport.clientLeft;
    const pointerY = event.clientY - viewportBounds.top - viewport.clientTop;
    const { width, height } = sizeRef.current;
    const currentScaleX = canvasBounds.width > 0 ? canvasBounds.width / width : currentZoom / 100;
    const currentScaleY = canvasBounds.height > 0 ? canvasBounds.height / height : currentZoom / 100;
    const anchorCanvasX = (event.clientX - canvasBounds.left) / currentScaleX;
    const anchorCanvasY = (event.clientY - canvasBounds.top) / currentScaleY;
    const nextScale = nextZoom / 100;

    window.requestAnimationFrame(() => {
      // React가 새 캔버스 크기를 적용한 뒤 포인터 아래의 이미지 좌표가 같은 화면 위치에 오도록 스크롤을 보정합니다.
      if (canvasScrollRef.current !== viewport) return;
      const targetLeft = anchorCanvasX * nextScale - pointerX;
      const targetTop = anchorCanvasY * nextScale - pointerY;
      viewport.scrollLeft = Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, targetLeft));
      viewport.scrollTop = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, targetTop));
    });
  }

  function fitCanvasToView() {
    const viewport = canvasScrollRef.current;
    const { width, height } = sizeRef.current;
    if (!viewport || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) {
      const recommended = calculateRecommendedZoom(width, height);
      applyZoom(recommended);
      setNotice(`캔버스 권장 배율 ${recommended.toLocaleString()}%로 변경했습니다.`);
      return;
    }

    const availableWidth = Math.max(1, viewport.clientWidth - 32);
    const availableHeight = Math.max(1, viewport.clientHeight - 32);
    const fitScale = Math.min(availableWidth / width, availableHeight / height);
    const fittedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.floor(fitScale * 100)));
    applyZoom(fittedZoom);
    window.requestAnimationFrame(() => {
      const currentViewport = canvasScrollRef.current;
      if (currentViewport) {
        currentViewport.scrollLeft = 0;
        currentViewport.scrollTop = 0;
      }
    });
    setNotice(`캔버스를 화면에 맞췄습니다 (${fittedZoom.toLocaleString()}%).`);
  }

  function fitVanillaHudTextureToView() {
    const viewport = canvasScrollRef.current;
    const { width, height } = sizeRef.current;
    if (!viewport || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) {
      applyZoom(calculateRecommendedZoom(width, height));
      return;
    }

    // 개별 HUD 스프라이트는 픽셀 경계를 선명하게 보기 위해 정수 CSS 배율만 사용합니다.
    const availableWidth = Math.max(1, viewport.clientWidth - 48);
    const availableHeight = Math.max(1, viewport.clientHeight - 48);
    const integerPixelScale = Math.max(1, Math.floor(Math.min(availableWidth / width, availableHeight / height)));
    applyZoom(Math.min(MAX_ZOOM, integerPixelScale * 100));
    window.requestAnimationFrame(() => {
      const currentViewport = canvasScrollRef.current;
      if (currentViewport) {
        currentViewport.scrollLeft = 0;
        currentViewport.scrollTop = 0;
      }
    });
  }

  function setCanvasToActualSize() {
    applyZoom(100);
    window.requestAnimationFrame(() => {
      const viewport = canvasScrollRef.current;
      if (viewport) {
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      }
    });
    setNotice("캔버스를 원본 픽셀 크기인 100%로 표시합니다.");
  }

  function applyCanvasSizeChange() {
    const width = Math.round(canvasSizeDraftWidth);
    const height = Math.round(canvasSizeDraftHeight);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      setNotice("캔버스 너비와 높이는 1px 이상이어야 합니다.");
      return;
    }
    if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) {
      setNotice(`캔버스 최대 크기는 ${MAX_CANVAS_SIDE} × ${MAX_CANVAS_SIDE}px입니다.`);
      return;
    }
    if (width === sizeRef.current.width && height === sizeRef.current.height) {
      setNotice("캔버스 크기가 이미 동일합니다.");
      return;
    }
    resizeAllLayers(width, height);
    commitHistory(`캔버스 크기를 ${width} × ${height}px로 변경했습니다.`);
    setNotice(`캔버스 크기를 ${width} × ${height}px로 변경했습니다. 왼쪽 위 기준으로 기존 픽셀을 유지했습니다.`);
  }

  function flipEntireCanvas(direction: "horizontal" | "vertical") {
    const { width, height } = sizeRef.current;
    const backups: Array<{ context: CanvasRenderingContext2D; canvas: HTMLCanvasElement }> = [];

    // 실제 레이어를 수정하기 전에 모든 레이어의 복제본과 2D 컨텍스트를 준비합니다.
    // 중간에 복제에 실패해도 일부 레이어만 뒤집힌 상태로 남지 않게 합니다.
    for (const layer of layersRef.current) {
      const sourceCanvas = getLayerCanvas(layer.id);
      const copy = createLayerCanvasCopy(sourceCanvas);
      const context = sourceCanvas.getContext("2d");
      if (!copy || !context) {
        setNotice("전체 캔버스 반전을 위한 레이어 복제본을 만들지 못했습니다. 원본은 변경하지 않았습니다.");
        return;
      }
      backups.push({ context, canvas: copy });
    }

    // 표시/숨김 및 잠금 여부와 관계없이 모든 레이어 픽셀을 함께 반전합니다.
    for (const item of backups) {
      const context = item.context;
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, width, height);
      context.imageSmoothingEnabled = false;
      if (direction === "horizontal") {
        context.translate(width, 0);
        context.scale(-1, 1);
      } else {
        context.translate(0, height);
        context.scale(1, -1);
      }
      context.drawImage(item.canvas, 0, 0);
      context.restore();
    }

    // 선택 테두리도 뒤집힌 이미지의 같은 위치를 가리키도록 이동합니다.
    const selection = selectionRef.current;
    if (selection) {
      updateSelection(direction === "horizontal"
        ? { ...selection, x: width - selection.x - selection.width }
        : { ...selection, y: height - selection.y - selection.height });
    } else {
      renderComposite();
    }

    const message = direction === "horizontal"
      ? "전체 캔버스와 모든 레이어를 좌우 반전했습니다."
      : "전체 캔버스와 모든 레이어를 상하 반전했습니다.";
    commitHistory(message);
    setNotice(message);
  }

  function getCanvasPoint(event: ReactPointerEvent<HTMLCanvasElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    const { width, height } = sizeRef.current;
    if (bounds.width <= 0 || bounds.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(width - 1, Math.floor(((event.clientX - bounds.left) * width) / bounds.width))),
      y: Math.max(0, Math.min(height - 1, Math.floor(((event.clientY - bounds.top) * height) / bounds.height))),
    };
  }

  function getSelectionResizeHandle(event: ReactPointerEvent<HTMLCanvasElement>, selection: Rect | null): SelectionResizeHandle | null {
    if (!selection) return null;
    const bounds = event.currentTarget.getBoundingClientRect();
    const { width, height } = sizeRef.current;
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    const scaleX = bounds.width / width;
    const scaleY = bounds.height / height;
    const left = bounds.left + selection.x * scaleX;
    const right = bounds.left + (selection.x + selection.width) * scaleX;
    const top = bounds.top + selection.y * scaleY;
    const bottom = bounds.top + (selection.y + selection.height) * scaleY;
    const middleX = (left + right) / 2;
    const middleY = (top + bottom) / 2;
    const handles: Array<{ id: SelectionResizeHandle; x: number; y: number }> = [
      { id: "nw", x: left, y: top },
      { id: "n", x: middleX, y: top },
      { id: "ne", x: right, y: top },
      { id: "e", x: right, y: middleY },
      { id: "se", x: right, y: bottom },
      { id: "s", x: middleX, y: bottom },
      { id: "sw", x: left, y: bottom },
      { id: "w", x: left, y: middleY },
    ];
    let nearest: SelectionResizeHandle | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const handle of handles) {
      const dx = event.clientX - handle.x;
      const dy = event.clientY - handle.y;
      const distance = Math.hypot(dx, dy);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = handle.id;
      }
    }
    return nearestDistance <= 12 ? nearest : null;
  }

  function updateBrushPreviewPositionAt(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
    const preview = brushPreviewRef.current;
    if (!preview) return;
    const stage = canvas.parentElement;
    if (!stage) return;
    const canvasBounds = canvas.getBoundingClientRect();
    const stageBounds = stage.getBoundingClientRect();
    const { width, height } = sizeRef.current;
    if (canvasBounds.width <= 0 || canvasBounds.height <= 0) return;
    // 원시 마우스 좌표에서 바로 픽셀 위치를 계산해 그리기 입력과 동일한 기준을 사용합니다.
    const point = {
      x: Math.max(0, Math.min(width - 1, Math.floor(((clientX - canvasBounds.left) * width) / canvasBounds.width))),
      y: Math.max(0, Math.min(height - 1, Math.floor(((clientY - canvasBounds.top) * height) / canvasBounds.height))),
    };

    const region = vanillaWorkbenchActiveRef.current
      ? vanillaWorkbenchRegionsRef.current.find((item) => point.x >= item.x && point.y >= item.y
        && point.x < item.x + item.drawWidth && point.y < item.y + item.drawHeight)
      : undefined;
    const scale = region?.scale ?? 1;
    const displaySize = Math.max(1, brushSize * scale);
    const offset = region ? Math.floor(brushSize / 2) * scale : Math.floor(displaySize / 2);
    const snappedX = region ? region.x + Math.floor((point.x - region.x) / scale) * scale : point.x;
    const snappedY = region ? region.y + Math.floor((point.y - region.y) / scale) * scale : point.y;
    const rawLeft = snappedX - offset;
    const rawTop = snappedY - offset;
    const left = Math.max(0, rawLeft);
    const top = Math.max(0, rawTop);
    const visibleWidth = Math.max(0, Math.min(width, rawLeft + displaySize) - left);
    const visibleHeight = Math.max(0, Math.min(height, rawTop + displaySize) - top);
    const scaleX = canvasBounds.width / width;
    const scaleY = canvasBounds.height / height;

    // left/top 레이아웃을 매번 다시 계산하지 않고 transform만 바꿔 합성 레이어에서 이동합니다.
    preview.style.transform = `translate3d(${canvasBounds.left - stageBounds.left + left * scaleX}px, ${canvasBounds.top - stageBounds.top + top * scaleY}px, 0)`;
    preview.style.width = `${visibleWidth * scaleX}px`;
    preview.style.height = `${visibleHeight * scaleY}px`;
    preview.style.display = visibleWidth > 0 && visibleHeight > 0 ? "block" : "none";
  }

  function updateBrushPreviewPosition(event: ReactPointerEvent<HTMLCanvasElement>, _point: Point) {
    updateBrushPreviewPositionAt(event.currentTarget, event.clientX, event.clientY);
  }

  function updateHoverCursor(event: ReactPointerEvent<HTMLCanvasElement>, point: Point) {
    pendingHoverUpdateRef.current = {
      canvas: event.currentTarget,
      point,
      clientX: event.clientX,
      clientY: event.clientY,
    };
    if (hoverUpdateFrameRef.current !== null) return;

    hoverUpdateFrameRef.current = window.requestAnimationFrame(() => {
      hoverUpdateFrameRef.current = null;
      const pending = pendingHoverUpdateRef.current;
      pendingHoverUpdateRef.current = null;
      if (!pending || isDrawingRef.current) return;

      setPointerPosition(`X: ${pending.point.x}  Y: ${pending.point.y}`);
      setHoverPoint((current) =>
        current?.x === pending.point.x && current?.y === pending.point.y ? current : pending.point
      );
      const hoverEvent = {
        currentTarget: pending.canvas,
        clientX: pending.clientX,
        clientY: pending.clientY,
      } as unknown as ReactPointerEvent<HTMLCanvasElement>;
      setHoverSelectionHandle(tool === "select" ? getSelectionResizeHandle(hoverEvent, selectionRef.current) : null);
    });
  }

  function getBrushDirtyRect(from: Point, to: Point): Rect {
    const maxRegionScale = vanillaWorkbenchActiveRef.current
      ? vanillaWorkbenchRegionsRef.current.reduce((maximum, region) => Math.max(maximum, region.scale), 1)
      : 1;
    const padding = Math.ceil((Math.max(1, brushSize * maxRegionScale) / 2) + 2);
    const { width, height } = sizeRef.current;
    const left = Math.max(0, Math.floor(Math.min(from.x, to.x) - padding));
    const top = Math.max(0, Math.floor(Math.min(from.y, to.y) - padding));
    const right = Math.min(width, Math.ceil(Math.max(from.x, to.x) + padding + 1));
    const bottom = Math.min(height, Math.ceil(Math.max(from.y, to.y) + padding + 1));
    return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }

  function beginPixelPerfectStroke(layerId: number) {
    const meta = layersRef.current.find((layer) => layer.id === layerId);
    if (vanillaWorkbenchActiveRef.current || !meta || meta.locked || tool !== "pencil" || !pixelPerfectEnabled || brushSize !== 1) return;
    const originalCanvas = createLayerCanvasCopy(getLayerCanvas(layerId));
    if (!originalCanvas) {
      setNotice("픽셀 퍼펙트 작업을 위한 원본 복사본을 만들지 못해 일반 연필로 그립니다.");
      return;
    }
    pixelPerfectStrokeRef.current = {
      layerId,
      originalCanvas,
      points: [],
      color,
      opacity: brushOpacity,
      alphaLocked: meta.alphaLocked,
    };
  }

  function getPixelPerfectPoints(points: Point[]): Point[] {
    const uniqueConsecutive: Point[] = [];
    for (const point of points) {
      const previous = uniqueConsecutive[uniqueConsecutive.length - 1];
      if (!previous || previous.x !== point.x || previous.y !== point.y) {
        uniqueConsecutive.push({ x: point.x, y: point.y });
      }
    }

    // Aseprite 스타일의 코너 정리: 수평/수직으로 이어진 두 선분이
    // 직각으로 꺾이는 지점의 가운데 픽셀을 건너뛰어 불필요한 계단 모양을 줄입니다.
    const cleaned: Point[] = [];
    let index = 0;
    while (index < uniqueConsecutive.length) {
      if (index > 0 && index + 1 < uniqueConsecutive.length) {
        const previous = uniqueConsecutive[index - 1];
        const current = uniqueConsecutive[index];
        const next = uniqueConsecutive[index + 1];
        const previousIsOrthogonal = previous.x === current.x || previous.y === current.y;
        const nextIsOrthogonal = next.x === current.x || next.y === current.y;
        const previousAndNextAreDiagonal = previous.x !== next.x && previous.y !== next.y;
        if (previousIsOrthogonal && nextIsOrthogonal && previousAndNextAreDiagonal) {
          cleaned.push(next);
          index += 2;
          continue;
        }
      }
      cleaned.push(uniqueConsecutive[index]);
      index += 1;
    }
    return cleaned;
  }

  function finishPixelPerfectStroke(): boolean {
    const stroke = pixelPerfectStrokeRef.current;
    if (!stroke) return false;
    pixelPerfectStrokeRef.current = null;
    const layerCanvas = layerCanvasesRef.current.get(stroke.layerId);
    const context = layerCanvas?.getContext("2d");
    if (!layerCanvas || !context) return false;

    // 드래그 중 임시로 표시했던 일반 스트로크를 원본으로 되돌린 다음,
    // 정리된 픽셀 경로만 다시 적용합니다.
    context.clearRect(0, 0, layerCanvas.width, layerCanvas.height);
    context.drawImage(stroke.originalCanvas, 0, 0);
    const points = getPixelPerfectPoints(stroke.points);
    context.save();
    context.imageSmoothingEnabled = false;
    context.globalAlpha = Math.max(0, Math.min(100, stroke.opacity)) / 100;
    if (stroke.alphaLocked) context.globalCompositeOperation = "source-atop";
    context.fillStyle = stroke.color;
    for (const point of points) context.fillRect(point.x, point.y, 1, 1);
    context.restore();
    renderComposite();
    setNotice(`픽셀 퍼펙트 연필로 ${points.length.toLocaleString()}개 경로 픽셀을 정리했습니다.`);
    return true;
  }

  function cancelPixelPerfectStroke() {
    const stroke = pixelPerfectStrokeRef.current;
    if (!stroke) return false;
    pixelPerfectStrokeRef.current = null;
    const layerCanvas = layerCanvasesRef.current.get(stroke.layerId);
    const context = layerCanvas?.getContext("2d");
    if (context) {
      context.clearRect(0, 0, stroke.originalCanvas.width, stroke.originalCanvas.height);
      context.drawImage(stroke.originalCanvas, 0, 0);
    }
    isDrawingRef.current = false;
    lastPointRef.current = null;
    renderComposite();
    setNotice("픽셀 퍼펙트 그리기를 취소했습니다. 원본 그림을 유지했습니다.");
    return true;
  }

  function paintPointWithContext(point: Point, context: CanvasRenderingContext2D) {
    const region = vanillaWorkbenchActiveRef.current
      ? vanillaWorkbenchRegionsRef.current.find((item) => point.x >= item.x && point.y >= item.y && point.x < item.x + item.drawWidth && point.y < item.y + item.drawHeight)
      : undefined;
    const scale = region?.scale ?? 1;
    const paintX = region ? region.x + Math.floor((point.x - region.x) / scale) * scale : point.x;
    const paintY = region ? region.y + Math.floor((point.y - region.y) / scale) * scale : point.y;
    const scaledBrushSize = Math.max(1, brushSize * scale);
    const offset = region ? Math.floor(brushSize / 2) * scale : Math.floor(scaledBrushSize / 2);
    stampBrush(context, paintX - offset, paintY - offset, scaledBrushSize, tool === "eraser");
  }

  function paintPoint(point: Point) {
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) return;
    const stroke = pixelPerfectStrokeRef.current;
    if (stroke && stroke.layerId === meta.id && tool === "pencil") {
      const previous = stroke.points[stroke.points.length - 1];
      if (!previous || previous.x !== point.x || previous.y !== point.y) stroke.points.push({ x: point.x, y: point.y });
    }
    const context = getLayerCanvas(meta.id).getContext("2d");
    if (!context) return;
    context.save();
    context.imageSmoothingEnabled = false;
    if (tool !== "eraser") {
      context.globalAlpha = brushOpacity / 100;
      if (meta.alphaLocked) context.globalCompositeOperation = "source-atop";
      context.fillStyle = color;
    }
    paintPointWithContext(point, context);
    context.restore();
  }

  // 한 프레임 동안 모인 포인터 샘플을 한 번의 Canvas 작업으로 처리합니다.
  // 레이어 조회, context save/restore, dirty 영역 갱신을 포인터 이벤트마다 반복하지 않습니다.
  function paintStrokePoints(points: Point[]) {
    if (points.length === 0) return;
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) return;
    const context = getLayerCanvas(meta.id).getContext("2d");
    if (!context) return;

    const stroke = pixelPerfectStrokeRef.current;
    if (stroke && stroke.layerId === meta.id && tool === "pencil") {
      for (const point of points) {
        const previous = stroke.points[stroke.points.length - 1];
        if (!previous || previous.x !== point.x || previous.y !== point.y) {
          stroke.points.push({ x: point.x, y: point.y });
        }
      }
    }

    // 통합 GUI 작업 공간은 한 텍스처 영역으로 열리므로 스트로크 시작 때 영역을 한 번만 찾습니다.
    const region = vanillaWorkbenchActiveRef.current
      ? vanillaWorkbenchRegionsRef.current.find((item) => {
          const point = points[0];
          return point.x >= item.x && point.y >= item.y
            && point.x < item.x + item.drawWidth && point.y < item.y + item.drawHeight;
        })
      : undefined;
    const scale = region?.scale ?? 1;
    const scaledBrushSize = Math.max(1, brushSize * scale);
    const offset = region ? Math.floor(brushSize / 2) * scale : Math.floor(scaledBrushSize / 2);
    const erase = tool === "eraser";
    let circleMask: Point[] | null = null;

    if (brushShape === "circle") {
      circleMask = circleBrushMasksRef.current.get(scaledBrushSize) ?? null;
      if (!circleMask) {
        circleMask = [];
        const center = (scaledBrushSize - 1) / 2;
        const radius = scaledBrushSize % 2 === 0 ? scaledBrushSize / 2 : Math.max(0.5, center + 0.2);
        const radiusSquared = radius * radius;
        for (let y = 0; y < scaledBrushSize; y += 1) {
          for (let x = 0; x < scaledBrushSize; x += 1) {
            const dx = x - center;
            const dy = y - center;
            if (dx * dx + dy * dy <= radiusSquared) circleMask.push({ x, y });
          }
        }
        circleBrushMasksRef.current.set(scaledBrushSize, circleMask);
      }
    }

    context.save();
    context.imageSmoothingEnabled = false;
    if (!erase) {
      context.globalAlpha = brushOpacity / 100;
      if (meta.alphaLocked) context.globalCompositeOperation = "source-atop";
      context.fillStyle = color;
    }

    const stamp = (point: Point) => {
      if (region && (point.x < region.x || point.y < region.y
        || point.x >= region.x + region.drawWidth || point.y >= region.y + region.drawHeight)) return;
      const paintX = region ? region.x + Math.floor((point.x - region.x) / scale) * scale : point.x;
      const paintY = region ? region.y + Math.floor((point.y - region.y) / scale) * scale : point.y;
      const left = paintX - offset;
      const top = paintY - offset;
      if (!circleMask) {
        if (erase) context.clearRect(left, top, scaledBrushSize, scaledBrushSize);
        else context.fillRect(left, top, scaledBrushSize, scaledBrushSize);
        return;
      }
      for (const pixel of circleMask) {
        if (erase) context.clearRect(left + pixel.x, top + pixel.y, 1, 1);
        else context.fillRect(left + pixel.x, top + pixel.y, 1, 1);
      }
    };

    const drawSegment = (from: Point, to: Point) => {
      let x = from.x;
      let y = from.y;
      const dx = Math.abs(to.x - from.x);
      const sx = from.x < to.x ? 1 : -1;
      const dy = -Math.abs(to.y - from.y);
      const sy = from.y < to.y ? 1 : -1;
      let error = dx + dy;
      let isFirstPixel = true;
      while (true) {
        // from 지점은 이전 프레임에서 이미 칠해졌으므로 중복 도장을 생략합니다.
        if (!isFirstPixel) stamp({ x, y });
        isFirstPixel = false;
        if (x === to.x && y === to.y) {
          if (from.x === to.x && from.y === to.y) stamp({ x, y });
          break;
        }
        const twiceError = 2 * error;
        if (twiceError >= dy) { error += dy; x += sx; }
        if (twiceError <= dx) { error += dx; y += sy; }
      }
    };

    if (points.length === 1) {
      stamp(points[0]);
    } else {
      for (let index = 1; index < points.length; index += 1) {
        drawSegment(points[index - 1], points[index]);
      }
    }
    context.restore();

    const padding = Math.ceil((scaledBrushSize / 2) + 2);
    let minX = points[0].x;
    let minY = points[0].y;
    let maxX = points[0].x;
    let maxY = points[0].y;
    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const { width, height } = sizeRef.current;
    const left = Math.max(0, Math.floor(minX - padding));
    const top = Math.max(0, Math.floor(minY - padding));
    const right = Math.min(width, Math.ceil(maxX + padding + 1));
    const bottom = Math.min(height, Math.ceil(maxY + padding + 1));
    const dirtyRect = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    // 스트로크를 처리한 현재 프레임 안에서 바로 화면에 합성해 이중 RAF 지연을 피합니다.
    if (selectionRef.current || movePreviewRef.current || selectionResizePreviewRef.current || shapePreviewRef.current) {
      renderCompositeNow();
    } else {
      renderCompositeRegionNow(dirtyRect);
    }
  }

  function paintPointerSamples(points: Point[]) {
    if (!isDrawingRef.current || points.length === 0) return;
    const previous = lastPointRef.current;
    const path = previous ? [previous, ...points] : points;
    paintStrokePoints(path);
    lastPointRef.current = points[points.length - 1];
  }

  function floodFill(start: Point) {
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) return;
    const layerCanvas = getLayerCanvas(meta.id);
    const context = layerCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    const { width, height } = sizeRef.current;
    const fillRegion = vanillaWorkbenchActiveRef.current
      ? vanillaWorkbenchRegionsRef.current.find((item) => start.x >= item.x && start.y >= item.y && start.x < item.x + item.drawWidth && start.y < item.y + item.drawHeight)
      : undefined;
    if (vanillaWorkbenchActiveRef.current && !fillRegion) {
      setNotice("한 캔버스에서는 각 텍스처 이미지 안쪽에서만 색을 채울 수 있습니다.");
      return;
    }
    const bounds = fillRegion
      ? { left: fillRegion.x, top: fillRegion.y, right: fillRegion.x + fillRegion.drawWidth - 1, bottom: fillRegion.y + fillRegion.drawHeight - 1 }
      : { left: 0, top: 0, right: width - 1, bottom: height - 1 };
    const image = context.getImageData(0, 0, width, height);
    const data = image.data;
    const startIndex = (start.y * width + start.x) * 4;
    const target = [data[startIndex], data[startIndex + 1], data[startIndex + 2], data[startIndex + 3]];
    const matchesTargetColor = (offset: number) => (
      Math.abs(data[offset] - target[0]) <= fillTolerance &&
      Math.abs(data[offset + 1] - target[1]) <= fillTolerance &&
      Math.abs(data[offset + 2] - target[2]) <= fillTolerance &&
      Math.abs(data[offset + 3] - target[3]) <= fillTolerance
    );
    if (meta.alphaLocked && target[3] === 0) {
      setNotice("투명 픽셀 잠금이 켜져 있어 투명한 영역에는 색을 채울 수 없습니다.");
      return;
    }
    const [red, green, blue] = hexToRgb(color);
    const fillOpacity = brushOpacity / 100;
    if (target[0] === red && target[1] === green && target[2] === blue && target[3] === 255 && fillOpacity === 1) return;
    const visited = new Uint8Array(width * height);
    const stack = [start.y * width + start.x];
    while (stack.length) {
      const pixel = stack.pop()!;
      if (visited[pixel]) continue;
      visited[pixel] = 1;
      const offset = pixel * 4;
      if (!matchesTargetColor(offset)) continue;
      const destinationAlpha = data[offset + 3] / 255;
      if (meta.alphaLocked) {
        // 투명 픽셀은 시작 지점 검사와 RGBA 경계 검사로 제외되고, 기존 알파값은 그대로 보존합니다.
        data[offset] = Math.round(red * fillOpacity + data[offset] * (1 - fillOpacity));
        data[offset + 1] = Math.round(green * fillOpacity + data[offset + 1] * (1 - fillOpacity));
        data[offset + 2] = Math.round(blue * fillOpacity + data[offset + 2] * (1 - fillOpacity));
      } else {
        const outputAlpha = fillOpacity + destinationAlpha * (1 - fillOpacity);
        if (outputAlpha > 0) {
          data[offset] = Math.round((red * fillOpacity + data[offset] * destinationAlpha * (1 - fillOpacity)) / outputAlpha);
          data[offset + 1] = Math.round((green * fillOpacity + data[offset + 1] * destinationAlpha * (1 - fillOpacity)) / outputAlpha);
          data[offset + 2] = Math.round((blue * fillOpacity + data[offset + 2] * destinationAlpha * (1 - fillOpacity)) / outputAlpha);
          data[offset + 3] = Math.round(outputAlpha * 255);
        }
      }
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      if (x > bounds.left) stack.push(pixel - 1);
      if (x < bounds.right) stack.push(pixel + 1);
      if (y > bounds.top) stack.push(pixel - width);
      if (y < bounds.bottom) stack.push(pixel + width);
    }
    context.putImageData(image, 0, 0);
    renderComposite();
  }

  function drawSelectedShape(preview: ShapePreview) {
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) { setNotice("선택한 레이어가 잠겨 있습니다."); return false; }
    const context = getLayerCanvas(meta.id).getContext("2d");
    if (!context) return false;
    drawShape(context, preview, meta.alphaLocked);
    return true;
  }

  function startResizingSelection(event: ReactPointerEvent<HTMLCanvasElement>, handle: SelectionResizeHandle): boolean {
    const selection = selectionRef.current;
    if (!selection) return false;
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) {
      setNotice("선택한 레이어가 잠겨 있어 이미지 크기를 조절할 수 없습니다.");
      return true;
    }

    const sourceCanvas = getLayerCanvas(meta.id);
    const floatingCanvas = document.createElement("canvas");
    floatingCanvas.width = selection.width;
    floatingCanvas.height = selection.height;
    const floatingContext = floatingCanvas.getContext("2d");
    if (!floatingContext) {
      setNotice("크기를 조절할 임시 이미지를 만들지 못했습니다.");
      return true;
    }
    floatingContext.imageSmoothingEnabled = false;
    floatingContext.drawImage(sourceCanvas, selection.x, selection.y, selection.width, selection.height, 0, 0, selection.width, selection.height);
    sourceCanvas.getContext("2d")?.clearRect(selection.x, selection.y, selection.width, selection.height);

    const startSelection = { ...selection };
    const canvasBounds = event.currentTarget.getBoundingClientRect();
    const { width: canvasWidth, height: canvasHeight } = sizeRef.current;
    const scaleX = canvasBounds.width / canvasWidth;
    const scaleY = canvasBounds.height / canvasHeight;
    if (scaleX <= 0 || scaleY <= 0) {
      setNotice("캔버스 화면 배율을 확인할 수 없어 크기 조절을 시작하지 못했습니다.");
      return true;
    }
    selectionResizePreviewRef.current = {
      canvas: floatingCanvas,
      handle,
      startSelection,
      startClient: { x: event.clientX, y: event.clientY },
      scaleX,
      scaleY,
      rect: { ...selection },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    renderComposite();
    setNotice("선택 이미지 크기를 조절 중입니다. Shift를 누르면 가로·세로 비율을 유지합니다.");
    return true;
  }

  function updateSelectionResize(event: ReactPointerEvent<HTMLCanvasElement>) {
    const preview = selectionResizePreviewRef.current;
    if (!preview) return;
    const start = preview.startSelection;
    const handle = preview.handle;
    const { width: canvasW, height: canvasH } = sizeRef.current;
    // 시작 포인터와 현재 포인터의 화면상 이동량만 사용해 픽셀 이동량으로 환산합니다.
    // 캔버스가 화면에서 어느 위치에 놓였는지와 무관하게 선택 원점에서 정확히 크기를 조절합니다.
    const dx = (event.clientX - preview.startClient.x) / preview.scaleX;
    const dy = (event.clientY - preview.startClient.y) / preview.scaleY;
    let left = start.x;
    let right = start.x + start.width;
    let top = start.y;
    let bottom = start.y + start.height;

    if (handle.includes("w")) left = Math.max(0, Math.min(right - 1, Math.round(start.x + dx)));
    if (handle.includes("e")) right = Math.min(canvasW, Math.max(left + 1, Math.round(start.x + start.width + dx)));
    if (handle.includes("n")) top = Math.max(0, Math.min(bottom - 1, Math.round(start.y + dy)));
    if (handle.includes("s")) bottom = Math.min(canvasH, Math.max(top + 1, Math.round(start.y + start.height + dy)));

    // Shift 키를 누른 상태에서 모서리를 드래그하면 원본 비율을 유지합니다.
    if (event.shiftKey && handle.length === 2) {
      const originalRatio = start.width / start.height;
      const proposedWidth = Math.max(1, right - left);
      const proposedHeight = Math.max(1, bottom - top);
      const widthChange = Math.abs(proposedWidth - start.width) / start.width;
      const heightChange = Math.abs(proposedHeight - start.height) / start.height;
      if (widthChange >= heightChange) {
        const adjustedHeight = Math.max(1, Math.round(proposedWidth / originalRatio));
        if (handle.includes("n")) top = Math.max(0, bottom - adjustedHeight);
        else bottom = Math.min(canvasH, top + adjustedHeight);
      } else {
        const adjustedWidth = Math.max(1, Math.round(proposedHeight * originalRatio));
        if (handle.includes("w")) left = Math.max(0, right - adjustedWidth);
        else right = Math.min(canvasW, left + adjustedWidth);
      }
    }

    preview.rect = {
      x: Math.max(0, left),
      y: Math.max(0, top),
      width: Math.max(1, Math.min(canvasW, right) - Math.max(0, left)),
      height: Math.max(1, Math.min(canvasH, bottom) - Math.max(0, top)),
    };
    updateSelection(preview.rect);
  }

  function createLayerCanvasCopy(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement | null {
    const copy = document.createElement("canvas");
    copy.width = sourceCanvas.width;
    copy.height = sourceCanvas.height;
    const context = copy.getContext("2d");
    if (!context) return null;
    context.imageSmoothingEnabled = false;
    context.drawImage(sourceCanvas, 0, 0);
    return copy;
  }

  function hasOpaquePixelOverlap(
    destinationCanvas: HTMLCanvasElement,
    movingCanvas: HTMLCanvasElement,
    destinationX: number,
    destinationY: number,
  ): boolean {
    const overlapWidth = Math.min(movingCanvas.width, destinationCanvas.width - destinationX);
    const overlapHeight = Math.min(movingCanvas.height, destinationCanvas.height - destinationY);
    if (overlapWidth <= 0 || overlapHeight <= 0) return false;

    const destinationContext = destinationCanvas.getContext("2d", { willReadFrequently: true });
    const movingContext = movingCanvas.getContext("2d", { willReadFrequently: true });
    if (!destinationContext || !movingContext) return false;

    const destinationPixels = destinationContext.getImageData(destinationX, destinationY, overlapWidth, overlapHeight).data;
    const movingPixels = movingContext.getImageData(0, 0, overlapWidth, overlapHeight).data;
    for (let offset = 3; offset < movingPixels.length; offset += 4) {
      if (movingPixels[offset] > 0 && destinationPixels[offset] > 0) return true;
    }
    return false;
  }

  function commitSelectionMove(
    layerId: number,
    sourceRect: Rect,
    movingCanvas: HTMLCanvasElement,
    destinationX: number,
    destinationY: number,
    destinationBaseCanvas: HTMLCanvasElement,
    historyMessage: string,
  ) {
    const sourceMeta = layersRef.current.find((layer) => layer.id === layerId);
    if (!sourceMeta || sourceMeta.locked) {
      setNotice("선택한 레이어가 잠겨 있어 이동을 확정할 수 없습니다.");
      renderComposite();
      return;
    }

    const sourceLayerCanvas = getLayerCanvas(layerId);
    const sourceContext = sourceLayerCanvas.getContext("2d");
    if (!sourceContext) {
      setNotice("이동 결과를 레이어에 적용하지 못했습니다.");
      renderComposite();
      return;
    }

    // 목적지에 같은 레이어의 다른 픽셀이 있다면 원래 레이어에 덮어쓰지 않습니다.
    // 이동한 픽셀만 새 레이어로 분리해 목적지의 기존 픽셀을 그대로 보존합니다.
    const overlapsExistingPixels = hasOpaquePixelOverlap(
      destinationBaseCanvas,
      movingCanvas,
      destinationX,
      destinationY,
    );

    sourceContext.clearRect(sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height);

    if (overlapsExistingPixels) {
      const { width, height } = sizeRef.current;
      const movedLayerId = nextLayerIdRef.current++;
      const movedLayerCanvas = document.createElement("canvas");
      movedLayerCanvas.width = width;
      movedLayerCanvas.height = height;
      const movedLayerContext = movedLayerCanvas.getContext("2d");
      if (!movedLayerContext) {
        // 새 레이어를 만들 수 없는 경우에도 목적지의 기존 그림을 덮지 않습니다.
        sourceContext.drawImage(movingCanvas, sourceRect.x, sourceRect.y);
        setNotice("겹치는 이미지 보존용 레이어를 만들지 못해 원래 위치로 되돌렸습니다.");
        renderComposite();
        return;
      }
      movedLayerContext.imageSmoothingEnabled = false;
      movedLayerContext.drawImage(movingCanvas, destinationX, destinationY);
      layerCanvasesRef.current.set(movedLayerId, movedLayerCanvas);

      const sourceLayerIndex = layersRef.current.findIndex((layer) => layer.id === layerId);
      const movedLayerMeta: LayerMeta = {
        id: movedLayerId,
        name: `${sourceMeta.name} 이동 영역`,
        visible: sourceMeta.visible,
        locked: false,
        alphaLocked: sourceMeta.alphaLocked,
        opacity: sourceMeta.opacity ?? 100,
      };
      const nextLayers = [...layersRef.current];
      nextLayers.splice(Math.max(0, sourceLayerIndex + 1), 0, movedLayerMeta);
      updateLayers(nextLayers);
      activeLayerRef.current = movedLayerId;
      setActiveLayerId(movedLayerId);
    } else {
      sourceContext.imageSmoothingEnabled = false;
      sourceContext.drawImage(movingCanvas, destinationX, destinationY);
      setNotice("선택 영역을 이동했습니다.");
    }

    updateSelection({
      x: destinationX,
      y: destinationY,
      width: movingCanvas.width,
      height: movingCanvas.height,
    });
    renderComposite();
    commitHistory(historyMessage);
    if (overlapsExistingPixels) {
      setNotice("겹쳐 있던 그림을 보존했습니다. 이동한 이미지는 별도 레이어에 있습니다.");
    }
  }

  function startMovingSelection(event: ReactPointerEvent<HTMLCanvasElement>, point: Point): boolean {
    const selection = selectionRef.current;
    if (!selection) return false;

    const inside = point.x >= selection.x && point.y >= selection.y
      && point.x < selection.x + selection.width
      && point.y < selection.y + selection.height;
    if (!inside) return false;

    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) {
      setNotice("선택한 레이어가 잠겨 있어 선택 영역을 이동할 수 없습니다.");
      return true;
    }

    const sourceCanvas = getLayerCanvas(meta.id);
    const floatingCanvas = document.createElement("canvas");
    floatingCanvas.width = selection.width;
    floatingCanvas.height = selection.height;
    const floatingContext = floatingCanvas.getContext("2d");
    if (!floatingContext) {
      setNotice("선택 영역을 이동할 임시 이미지를 만들지 못했습니다.");
      return true;
    }
    const baseCanvas = createLayerCanvasCopy(sourceCanvas);
    const baseContext = baseCanvas?.getContext("2d");
    if (!baseCanvas || !baseContext) {
      setNotice("이동 미리보기를 위한 임시 레이어를 만들지 못했습니다.");
      return true;
    }

    floatingContext.imageSmoothingEnabled = false;
    floatingContext.drawImage(sourceCanvas, selection.x, selection.y, selection.width, selection.height, 0, 0, selection.width, selection.height);
    // 원본 레이어 대신 화면 표시용 복제본에서만 원래 위치를 비웁니다.
    // 실제 픽셀 데이터는 마우스를 놓아 이동을 확정할 때까지 전혀 변경하지 않습니다.
    baseContext.clearRect(selection.x, selection.y, selection.width, selection.height);

    moveStartPositionRef.current = { x: selection.x, y: selection.y };
    movePreviewRef.current = {
      canvas: floatingCanvas,
      baseCanvas,
      layerId: meta.id,
      sourceRect: { ...selection },
      x: selection.x,
      y: selection.y,
      width: selection.width,
      height: selection.height,
      startPoint: point,
    };
    isMovingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    renderComposite();
    setNotice("선택 영역을 이동 중입니다. 목적지의 기존 그림은 미리보기 중 변경되지 않습니다.");
    return true;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (tool === "select") {
      event.preventDefault();
      const point = getCanvasPoint(event);
      updateHoverCursor(event, point);

      // 선택 테두리의 8개 조절점을 잡으면 이미지 크기를 조절한다.
      const resizeHandle = getSelectionResizeHandle(event, selectionRef.current);
      if (resizeHandle && startResizingSelection(event, resizeHandle)) return;

      // 기존 선택 영역 안에서 드래그하면 새 선택 대신 해당 영역을 이동한다.
      if (startMovingSelection(event, point)) return;

      // 선택 영역 바깥에서 드래그하면 새 선택 영역을 만든다.
      isSelectingRef.current = true;
      selectionStartRef.current = point;
      updateSelection({ x: point.x, y: point.y, width: 1, height: 1 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    if (tool === "move") {
      event.preventDefault();
      const point = getCanvasPoint(event);
      updateHoverCursor(event, point);
      const selection = selectionRef.current;
      if (!selection) { setNotice("먼저 선택 도구로 이동할 영역을 선택해 주세요."); return; }
      const inside = point.x >= selection.x && point.y >= selection.y && point.x < selection.x + selection.width && point.y < selection.y + selection.height;
      if (!inside) { setNotice("선택 영역 안쪽을 눌러 이동해 주세요."); return; }
      startMovingSelection(event, point);
      return;
    }

    event.preventDefault();
    const point = getCanvasPoint(event);
    updateHoverCursor(event, point);
    const activeMeta = ensureEditableActiveLayer();

    if (tool === "eyedropper") {
      const pixel = event.currentTarget.getContext("2d", { willReadFrequently: true })?.getImageData(point.x, point.y, 1, 1).data;
      if (pixel && pixel[3] > 0) {
        const pickedColor = `#${[pixel[0], pixel[1], pixel[2]].map((value) => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
        setColor(pickedColor);
        setSelectedPaletteColor(paletteColors.find((item) => item.toUpperCase() === pickedColor) ?? null);
        setNotice("캔버스에서 색상을 추출했습니다.");
      }
      return;
    }
    if (tool === "fill") { floodFill(point); commitHistory("영역 채우기 완료"); return; }
    if (tool === "line" || tool === "rectangle" || tool === "ellipse") {
      shapePreviewRef.current = { tool, start: point, end: point };
      isDrawingRef.current = true;
      lastPointRef.current = point;
      event.currentTarget.setPointerCapture(event.pointerId);
      renderComposite();
      return;
    }
    isDrawingRef.current = true;
    lastPointRef.current = point;
    // 이전 hover 갱신이 그리기 시작 뒤 다시 실행되지 않도록 취소합니다.
    pendingHoverUpdateRef.current = null;
    if (hoverUpdateFrameRef.current !== null) {
      window.cancelAnimationFrame(hoverUpdateFrameRef.current);
      hoverUpdateFrameRef.current = null;
    }
    // 브러시 사각형은 스트로크 중에도 유지하고 DOM 위치만 포인터에 즉시 맞춥니다.
    setHoverPoint(point);
    if (tool === "pencil" || tool === "eraser") updateBrushPreviewPosition(event, point);
    if (tool === "pencil" && pixelPerfectEnabled && brushSize === 1) beginPixelPerfectStroke(activeMeta.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    paintPoint(point);
    renderCompositeDirty(getBrushDirtyRect(point, point));
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const point = getCanvasPoint(event);
    // 브러시 표시 사각형은 렌더링 프레임을 기다리지 않고 포인터 이벤트에서 직접 이동합니다.
    if (tool === "pencil" || tool === "eraser") {
      if (!isDrawingRef.current) updateHoverCursor(event, point);
      updateBrushPreviewPosition(event, point);
    } else if (!isDrawingRef.current) {
      updateHoverCursor(event, point);
    }
    if (isSelectingRef.current) {
      const start = selectionStartRef.current;
      if (start) updateSelection(normalizeRect(start, point));
      return;
    }
    if (selectionResizePreviewRef.current) {
      updateSelectionResize(event);
      return;
    }
    if (isMovingRef.current && movePreviewRef.current) {
      const preview = movePreviewRef.current;
      const dx = point.x - preview.startPoint.x;
      const dy = point.y - preview.startPoint.y;
      const { width, height } = sizeRef.current;
      const original = moveStartPositionRef.current;
      if (original) {
        preview.x = Math.max(0, Math.min(width - preview.width, original.x + dx));
        preview.y = Math.max(0, Math.min(height - preview.height, original.y + dy));
      }
      updateSelection({ x: preview.x, y: preview.y, width: preview.width, height: preview.height });
      return;
    }
    if (shapePreviewRef.current && isDrawingRef.current) {
      shapePreviewRef.current.end = point;
      renderComposite();
      return;
    }
    if (!isDrawingRef.current) return;

    // 고주사율 마우스/펜의 중간 샘플을 모아 프레임마다 한 번만 그립니다.
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const { width, height } = sizeRef.current;
    const nativeEvent = event.nativeEvent;
    let samples: PointerEvent[] = [];
    try {
      samples = typeof nativeEvent.getCoalescedEvents === "function"
        ? nativeEvent.getCoalescedEvents()
        : [];
    } catch {
      samples = [];
    }
    samples.push(nativeEvent);
    const points: Point[] = [];
    for (const sample of samples) {
      points.push({
        x: Math.max(0, Math.min(width - 1, Math.floor(((sample.clientX - bounds.left) * width) / bounds.width))),
        y: Math.max(0, Math.min(height - 1, Math.floor(((sample.clientY - bounds.top) * height) / bounds.height))),
      });
    }
    paintPointerSamples(points);
  }

  function finishPointerAction(event?: ReactPointerEvent<HTMLCanvasElement>) {
    if (isSelectingRef.current) {
      isSelectingRef.current = false;
      selectionStartRef.current = null;
      setNotice(selectionRef.current ? "선택 영역을 만들었습니다." : "선택 영역이 없습니다.");
      renderComposite();
      return;
    }
    if (selectionResizePreviewRef.current) {
      const preview = selectionResizePreviewRef.current;
      const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
      if (meta && !meta.locked) {
        const context = getLayerCanvas(meta.id).getContext("2d");
        if (context) {
          context.save();
          context.imageSmoothingEnabled = false;
          context.drawImage(preview.canvas, preview.rect.x, preview.rect.y, preview.rect.width, preview.rect.height);
          context.restore();
        }
      }
      selectionResizePreviewRef.current = null;
      renderComposite();
      commitHistory(`선택 이미지를 ${preview.rect.width} × ${preview.rect.height}px로 조절했습니다.`);
      return;
    }
    if (isMovingRef.current && movePreviewRef.current) {
      const preview = movePreviewRef.current;
      movePreviewRef.current = null;
      isMovingRef.current = false;
      moveStartPositionRef.current = null;
      if (preview.x === preview.sourceRect.x && preview.y === preview.sourceRect.y) {
        renderComposite();
        setNotice("이동한 위치가 없어 원본 그림을 그대로 유지했습니다.");
        return;
      }
      commitSelectionMove(
        preview.layerId,
        preview.sourceRect,
        preview.canvas,
        preview.x,
        preview.y,
        preview.baseCanvas,
        "선택 영역 이동 완료",
      );
      return;
    }
    if (shapePreviewRef.current && isDrawingRef.current) {
      const preview = shapePreviewRef.current;
      const changed = drawSelectedShape(preview);
      shapePreviewRef.current = null;
      isDrawingRef.current = false;
      lastPointRef.current = null;
      renderComposite();
      if (changed) commitHistory("도형 그리기 완료");
      return;
    }
    if (!isDrawingRef.current) return;
    // pointerup 위치가 마지막 pointermove와 다를 수 있으므로 최종 좌표도 즉시 포함합니다.
    if (event) {
      const finalPoint = getCanvasPoint(event);
      const previous = lastPointRef.current;
      if (!previous || previous.x !== finalPoint.x || previous.y !== finalPoint.y) {
        paintPointerSamples([finalPoint]);
      }
    }
    const usedPixelPerfect = finishPixelPerfectStroke();
    isDrawingRef.current = false;
    lastPointRef.current = null;
    commitHistory(usedPixelPerfect ? "픽셀 퍼펙트 그리기 완료" : "그리기 작업 완료");
  }

  function cancelPointerAction() {
    if (cancelPixelPerfectStroke()) return;
    if (movePreviewRef.current) {
      const sourceRect = movePreviewRef.current.sourceRect;
      movePreviewRef.current = null;
      isMovingRef.current = false;
      moveStartPositionRef.current = null;
      updateSelection(sourceRect);
      renderComposite();
      setNotice("이동을 취소했습니다. 원본과 목적지의 그림은 변경되지 않았습니다.");
      return;
    }
    finishPointerAction();
  }

  async function restoreHistory(index: number) {
    const snapshot = historyRef.current[index];
    if (!snapshot) return;
    const restoreToken = ++historyRestoreTokenRef.current;

    // 기존 화면과 레이어 참조를 유지한 채 모든 레이어 PNG를 먼저 디코딩합니다.
    // 하나라도 아직 로드되지 않은 상태에서 전체 캔버스를 지우는 현상을 막습니다.
    setNotice("작업 기록을 복원하고 있습니다...");
    try {
      const restored = await Promise.all(snapshot.layers.map(({ meta, png }) => new Promise<{ meta: LayerMeta; canvas: HTMLCanvasElement }>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = snapshot.width;
          canvas.height = snapshot.height;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error(`레이어 캔버스를 복원하지 못했습니다: ${meta.name}`));
            return;
          }
          context.imageSmoothingEnabled = false;
          context.clearRect(0, 0, snapshot.width, snapshot.height);
          context.drawImage(image, 0, 0);
          resolve({ meta: { ...meta }, canvas });
        };
        image.onerror = () => reject(new Error(`레이어 이미지 기록을 읽지 못했습니다: ${meta.name}`));
        image.src = png;
      })));

      if (restoreToken !== historyRestoreTokenRef.current) return;

      // 복원 도중 남아 있던 펜 입력/합성 프레임이 새 화면을 덮지 못하게 정리합니다.
      if (compositeFrameRef.current !== null) {
        window.cancelAnimationFrame(compositeFrameRef.current);
        compositeFrameRef.current = null;
      }
      compositeDirtyRectRef.current = null;
      compositeNeedsFullRenderRef.current = false;
      pendingHoverUpdateRef.current = null;
      if (hoverUpdateFrameRef.current !== null) {
        window.cancelAnimationFrame(hoverUpdateFrameRef.current);
        hoverUpdateFrameRef.current = null;
      }

      const restoredMap = new Map<number, HTMLCanvasElement>();
      for (const item of restored) restoredMap.set(item.meta.id, item.canvas);
      layerCanvasesRef.current = restoredMap;
      layersRef.current = restored.map((item) => item.meta);
      sizeRef.current = { width: snapshot.width, height: snapshot.height };
      activeLayerRef.current = snapshot.activeLayerId;

      isDrawingRef.current = false;
      isSelectingRef.current = false;
      isMovingRef.current = false;
      selectionStartRef.current = null;
      lastPointRef.current = null;
      pixelPerfectStrokeRef.current = null;
      movePreviewRef.current = null;
      moveStartPositionRef.current = null;
      selectionResizePreviewRef.current = null;
      shapePreviewRef.current = null;
      updateSelection(null);

      setLayers(layersRef.current);
      setCanvasWidth(snapshot.width);
      setCanvasHeight(snapshot.height);
      setActiveLayerId(snapshot.activeLayerId);
      historyIndexRef.current = index;
      setHistoryVersion((value) => value + 1);
      setSaved(false);
      setNotice("작업 기록을 복원했습니다.");

      // 지금 연결된 캔버스에도 완성된 레이어 전체를 즉시 그리고,
      // 크기 변경으로 DOM 캔버스가 재설정되면 useLayoutEffect가 다시 전체를 그립니다.
      renderCompositeNow();
      compositeNeedsFullRenderRef.current = true;
    } catch (error) {
      if (restoreToken !== historyRestoreTokenRef.current) return;
      console.error("History restoration failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`작업 기록을 복원하지 못했습니다: ${detail}`);
    }
  }

  function undo() { if (canUndo) restoreHistory(historyIndexRef.current - 1); }
  function redo() { if (canRedo) restoreHistory(historyIndexRef.current + 1); }

  function selectAllCanvas() {
    const { width, height } = sizeRef.current;
    updateSelection({ x: 0, y: 0, width, height });
    setNotice(`캔버스 전체 ${width} × ${height}px를 선택했습니다.`);
  }

  function deleteSelection() {
    const selection = selectionRef.current;
    if (!selection) { setNotice("먼저 선택 도구로 삭제할 영역을 선택해 주세요."); return; }
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta) { setNotice("삭제할 레이어를 찾을 수 없습니다."); return; }
    if (meta.locked) { setNotice("잠긴 레이어에서는 선택 영역을 삭제할 수 없습니다."); return; }
    const context = getLayerCanvas(meta.id).getContext("2d");
    if (!context) { setNotice("선택 영역을 삭제할 수 없습니다."); return; }
    context.clearRect(selection.x, selection.y, selection.width, selection.height);
    renderComposite();
    commitHistory("선택 영역을 삭제했습니다.");
  }

  function nudgeSelection(dx: number, dy: number) {
    const selection = selectionRef.current;
    if (!selection) return;

    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta) {
      setNotice("이동할 레이어를 찾을 수 없습니다.");
      return;
    }
    if (meta.locked) {
      setNotice("잠긴 레이어에서는 선택 영역을 이동할 수 없습니다.");
      return;
    }

    const { width, height } = sizeRef.current;
    const nextX = Math.max(0, Math.min(width - selection.width, selection.x + dx));
    const nextY = Math.max(0, Math.min(height - selection.height, selection.y + dy));
    if (nextX === selection.x && nextY === selection.y) {
      setNotice("선택 영역이 캔버스 가장자리에 도달했습니다.");
      return;
    }

    const sourceCanvas = getLayerCanvas(meta.id);
    const baseCanvas = createLayerCanvasCopy(sourceCanvas);
    const baseContext = baseCanvas?.getContext("2d");
    const floatingCanvas = document.createElement("canvas");
    floatingCanvas.width = selection.width;
    floatingCanvas.height = selection.height;
    const floatingContext = floatingCanvas.getContext("2d");
    if (!baseCanvas || !baseContext || !floatingContext) {
      setNotice("선택 영역을 정밀 이동할 수 없습니다.");
      return;
    }

    floatingContext.imageSmoothingEnabled = false;
    floatingContext.drawImage(sourceCanvas, selection.x, selection.y, selection.width, selection.height, 0, 0, selection.width, selection.height);
    // 이동 원본을 복제본에서만 제거해 목적지 충돌 여부를 확인합니다.
    baseContext.clearRect(selection.x, selection.y, selection.width, selection.height);

    const movedX = nextX - selection.x;
    const movedY = nextY - selection.y;
    const direction = movedX !== 0 ? (movedX > 0 ? "오른쪽" : "왼쪽") : (movedY > 0 ? "아래" : "위");
    commitSelectionMove(
      meta.id,
      selection,
      floatingCanvas,
      nextX,
      nextY,
      baseCanvas,
      `선택 영역을 ${direction}으로 ${Math.abs(movedX || movedY)}px 이동했습니다.`,
    );
  }

  function flipSelection(direction: "horizontal" | "vertical") {
    const selection = selectionRef.current;
    if (!selection) {
      setNotice("먼저 선택 도구로 반전할 영역을 선택해 주세요.");
      return;
    }

    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta) {
      setNotice("반전할 레이어를 찾을 수 없습니다.");
      return;
    }
    if (meta.locked) {
      setNotice("잠긴 레이어에서는 선택 영역을 반전할 수 없습니다.");
      return;
    }

    const layerCanvas = getLayerCanvas(meta.id);
    const layerContext = layerCanvas.getContext("2d");
    if (!layerContext) {
      setNotice("선택 영역을 반전할 수 없습니다.");
      return;
    }

    const flippedCanvas = document.createElement("canvas");
    flippedCanvas.width = selection.width;
    flippedCanvas.height = selection.height;
    const flippedContext = flippedCanvas.getContext("2d");
    if (!flippedContext) {
      setNotice("반전용 캔버스를 만들지 못했습니다.");
      return;
    }

    flippedContext.imageSmoothingEnabled = false;
    flippedContext.drawImage(
      layerCanvas,
      selection.x,
      selection.y,
      selection.width,
      selection.height,
      0,
      0,
      selection.width,
      selection.height,
    );

    layerContext.clearRect(selection.x, selection.y, selection.width, selection.height);
    layerContext.save();
    layerContext.imageSmoothingEnabled = false;
    if (direction === "horizontal") {
      layerContext.translate(selection.x + selection.width, selection.y);
      layerContext.scale(-1, 1);
    } else {
      layerContext.translate(selection.x, selection.y + selection.height);
      layerContext.scale(1, -1);
    }
    layerContext.drawImage(flippedCanvas, 0, 0);
    layerContext.restore();

    renderComposite();
    commitHistory(direction === "horizontal" ? "선택 영역을 좌우 반전했습니다." : "선택 영역을 상하 반전했습니다.");
  }

  function rotateSelection(direction: "clockwise" | "counterclockwise") {
    const selection = selectionRef.current;
    if (!selection) {
      setNotice("먼저 선택 도구로 회전할 영역을 선택해 주세요.");
      return;
    }

    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta) {
      setNotice("회전할 레이어를 찾을 수 없습니다.");
      return;
    }
    if (meta.locked) {
      setNotice("잠긴 레이어에서는 선택 영역을 회전할 수 없습니다.");
      return;
    }

    const layerCanvas = getLayerCanvas(meta.id);
    const layerContext = layerCanvas.getContext("2d");
    if (!layerContext) {
      setNotice("선택 영역을 회전할 수 없습니다.");
      return;
    }

    const rotatedCanvas = document.createElement("canvas");
    rotatedCanvas.width = selection.height;
    rotatedCanvas.height = selection.width;
    const rotatedContext = rotatedCanvas.getContext("2d");
    if (!rotatedContext) {
      setNotice("회전용 캔버스를 만들지 못했습니다.");
      return;
    }

    rotatedContext.imageSmoothingEnabled = false;
    if (direction === "clockwise") {
      rotatedContext.translate(rotatedCanvas.width, 0);
      rotatedContext.rotate(Math.PI / 2);
    } else {
      rotatedContext.translate(0, rotatedCanvas.height);
      rotatedContext.rotate(-Math.PI / 2);
    }
    rotatedContext.drawImage(
      layerCanvas,
      selection.x,
      selection.y,
      selection.width,
      selection.height,
      0,
      0,
      selection.width,
      selection.height,
    );

    const nextX = Math.round(selection.x + (selection.width - rotatedCanvas.width) / 2);
    const nextY = Math.round(selection.y + (selection.height - rotatedCanvas.height) / 2);
    layerContext.clearRect(selection.x, selection.y, selection.width, selection.height);
    layerContext.drawImage(rotatedCanvas, nextX, nextY);

    const { width, height } = sizeRef.current;
    const clippedX = Math.max(0, nextX);
    const clippedY = Math.max(0, nextY);
    const clippedRight = Math.min(width, nextX + rotatedCanvas.width);
    const clippedBottom = Math.min(height, nextY + rotatedCanvas.height);
    if (clippedRight > clippedX && clippedBottom > clippedY) {
      updateSelection({ x: clippedX, y: clippedY, width: clippedRight - clippedX, height: clippedBottom - clippedY });
    } else {
      updateSelection(null);
    }

    renderComposite();
    commitHistory(direction === "clockwise" ? "선택 영역을 시계 방향으로 90° 회전했습니다." : "선택 영역을 반시계 방향으로 90° 회전했습니다.");
  }

  function copySelectionToClipboard(cut: boolean) {
    const selection = selectionRef.current;
    if (!selection) { setNotice("먼저 선택 도구로 복사할 영역을 선택해 주세요."); return; }
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta) { setNotice("복사할 레이어를 찾을 수 없습니다."); return; }
    if (cut && meta.locked) { setNotice("잠긴 레이어에서는 선택 영역을 잘라낼 수 없습니다."); return; }
    const clipboardCanvas = document.createElement("canvas");
    clipboardCanvas.width = selection.width;
    clipboardCanvas.height = selection.height;
    const clipboardContext = clipboardCanvas.getContext("2d");
    if (!clipboardContext) { setNotice("선택 영역을 복사할 수 없습니다."); return; }
    clipboardContext.imageSmoothingEnabled = false;
    clipboardContext.drawImage(getLayerCanvas(meta.id), selection.x, selection.y, selection.width, selection.height, 0, 0, selection.width, selection.height);
    layerClipboardRef.current = { canvas: clipboardCanvas, x: selection.x, y: selection.y, opacity: meta.opacity ?? 100 };
    setHasLayerClipboard(true);
    if (cut) {
      getLayerCanvas(meta.id).getContext("2d")?.clearRect(selection.x, selection.y, selection.width, selection.height);
      renderComposite();
      commitHistory("선택 영역을 잘라냈습니다. Ctrl+V로 새 레이어에 붙여넣을 수 있습니다.");
    } else setNotice("선택 영역을 복사했습니다. Ctrl+V로 새 레이어에 붙여넣을 수 있습니다.");
  }

  function pasteClipboardAsLayer() {
    const clipboard = layerClipboardRef.current;
    if (!clipboard) { setNotice("먼저 선택 영역을 복사해 주세요."); return; }
    const { width, height } = sizeRef.current;
    const pasteX = clipboard.x;
    const pasteY = clipboard.y;
    if (pasteX >= width || pasteY >= height || pasteX + clipboard.canvas.width <= 0 || pasteY + clipboard.canvas.height <= 0) {
      setNotice("복사한 영역이 현재 캔버스 범위 밖에 있어 붙여넣을 수 없습니다.");
      return;
    }
    const id = nextLayerIdRef.current++;
    const pastedCanvas = document.createElement("canvas");
    pastedCanvas.width = width;
    pastedCanvas.height = height;
    const context = pastedCanvas.getContext("2d");
    if (!context) { setNotice("붙여넣을 레이어를 만들지 못했습니다."); return; }
    context.imageSmoothingEnabled = false;
    context.drawImage(clipboard.canvas, pasteX, pasteY);
    layerCanvasesRef.current.set(id, pastedCanvas);
    updateLayers([...layersRef.current, { id, name: `붙여넣은 영역 ${id}`, visible: true, locked: false, alphaLocked: false, opacity: clipboard.opacity }]);
    activeLayerRef.current = id;
    setActiveLayerId(id);
    updateSelection({ x: pasteX, y: pasteY, width: Math.min(clipboard.canvas.width, width - pasteX), height: Math.min(clipboard.canvas.height, height - pasteY) });
    commitHistory("선택 영역을 새 레이어에 붙여넣었습니다.");
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      const commandPressed = event.ctrlKey || event.metaKey;
      if (commandPressed && !event.altKey) {
        if (event.code === "KeyS" && !event.shiftKey) { event.preventDefault(); saveProjectActionRef.current(); return; }
        if (event.code === "KeyO" && !event.shiftKey) { event.preventDefault(); projectInputRef.current?.click(); return; }
        if ((event.code === "Digit0" || event.code === "Numpad0") && !event.shiftKey) { event.preventDefault(); fitCanvasToView(); return; }
        if ((event.code === "Digit1" || event.code === "Numpad1") && !event.shiftKey) { event.preventDefault(); setCanvasToActualSize(); return; }
        if (event.code === "KeyA" && !event.shiftKey) { event.preventDefault(); selectAllCanvas(); return; }
        if (event.code === "KeyZ" && !event.shiftKey) { event.preventDefault(); if (canUndo) restoreHistory(historyRef.current.length > 0 ? historyIndexRef.current - 1 : -1); return; }
        if ((event.code === "KeyY" && !event.shiftKey) || (event.code === "KeyZ" && event.shiftKey)) { event.preventDefault(); if (canRedo) restoreHistory(historyIndexRef.current + 1); return; }
        if (event.code === "KeyC" && selectionRef.current) { event.preventDefault(); copySelectionToClipboard(false); return; }
        if (event.code === "KeyX" && selectionRef.current) { event.preventDefault(); copySelectionToClipboard(true); return; }
        if (event.code === "KeyV" && layerClipboardRef.current) { event.preventDefault(); pasteClipboardAsLayer(); return; }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.code === "Delete" || event.code === "Backspace") {
        if (selectionRef.current) { event.preventDefault(); deleteSelection(); }
        return;
      }
      if (
        selectionRef.current
        && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)
        && !event.ctrlKey && !event.metaKey && !event.altKey
      ) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const offsets: Record<string, Point> = {
          ArrowUp: { x: 0, y: -step },
          ArrowDown: { x: 0, y: step },
          ArrowLeft: { x: -step, y: 0 },
          ArrowRight: { x: step, y: 0 },
        };
        const offset = offsets[event.code];
        if (offset) nudgeSelection(offset.x, offset.y);
        return;
      }
      const shortcuts: Record<string, Tool> = {
        KeyV: "select", KeyM: "move", KeyB: "pencil", KeyE: "eraser", KeyG: "fill",
        KeyI: "eyedropper", KeyL: "line", KeyR: "rectangle", KeyO: "ellipse",
      };
      const nextTool = shortcuts[event.code];
      if (nextTool) {
        event.preventDefault();
        setTool(nextTool);
        setNotice(`${toolItems.find(([id]) => id === nextTool)?.[1] ?? nextTool} 도구로 전환했습니다.`);
        return;
      }
      if (event.code === "BracketLeft") { event.preventDefault(); setBrushSize((value) => Math.max(1, value - 1)); return; }
      if (event.code === "BracketRight") { event.preventDefault(); setBrushSize((value) => Math.min(MAX_BRUSH_SIZE, value + 1)); return; }
      if (event.code === "Escape" && pixelPerfectStrokeRef.current) {
        event.preventDefault();
        cancelPixelPerfectStroke();
        return;
      }
      if (event.code === "Escape" && movePreviewRef.current) {
        event.preventDefault();
        const sourceRect = movePreviewRef.current.sourceRect;
        movePreviewRef.current = null;
        isMovingRef.current = false;
        moveStartPositionRef.current = null;
        updateSelection(sourceRect);
        renderComposite();
        setNotice("이동을 취소했습니다. 원본과 목적지의 그림은 변경되지 않았습니다.");
        return;
      }
      if (event.code === "Escape" && selectionRef.current) { event.preventDefault(); updateSelection(null); setNotice("선택 영역을 해제했습니다."); }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canUndo, canRedo]);

  function addLayer() {
    const id = nextLayerIdRef.current++;
    getLayerCanvas(id);
    updateLayers([...layersRef.current, { id, name: `레이어 ${id}`, visible: true, locked: false, alphaLocked: false, opacity: 100 }]);
    activeLayerRef.current = id;
    setActiveLayerId(id);
    commitHistory("새 레이어를 추가했습니다.");
  }

  function deleteLayer(id: number) {
    if (vanillaWorkbenchActiveRef.current && id === 1) {
      setNotice("바닐라 GUI의 기본 배경 레이어는 원본 이미지 보호를 위해 삭제할 수 없습니다.");
      return;
    }
    if (layersRef.current.length <= 1) { setNotice("마지막 레이어는 삭제할 수 없습니다."); return; }
    const next = layersRef.current.filter((layer) => layer.id !== id);
    layerCanvasesRef.current.delete(id);
    updateLayers(next);
    if (activeLayerRef.current === id) { activeLayerRef.current = next[next.length - 1].id; setActiveLayerId(activeLayerRef.current); }
    commitHistory("레이어를 삭제했습니다.");
  }

  function duplicateLayer(id: number) {
    const source = layersRef.current.find((layer) => layer.id === id);
    if (!source) return;
    const newId = nextLayerIdRef.current++;
    const sourceCanvas = getLayerCanvas(id);
    const newCanvas = document.createElement("canvas");
    newCanvas.width = sizeRef.current.width;
    newCanvas.height = sizeRef.current.height;
    newCanvas.getContext("2d")?.drawImage(sourceCanvas, 0, 0);
    layerCanvasesRef.current.set(newId, newCanvas);
    updateLayers([...layersRef.current, { ...source, id: newId, name: `${source.name} 복사본`, locked: false }]);
    activeLayerRef.current = newId;
    setActiveLayerId(newId);
    commitHistory("레이어를 복제했습니다.");
  }

  function moveLayer(id: number, direction: "up" | "down") {
    const currentIndex = layersRef.current.findIndex((layer) => layer.id === id);
    if (currentIndex < 0) return;
    const targetIndex = direction === "up" ? currentIndex + 1 : currentIndex - 1;
    if (targetIndex < 0 || targetIndex >= layersRef.current.length) return;
    if (vanillaWorkbenchActiveRef.current && (id === 1 || layersRef.current[targetIndex].id === 1)) {
      setNotice("바닐라 GUI의 기본 배경 레이어는 항상 맨 아래에 유지됩니다.");
      return;
    }
    const next = [...layersRef.current];
    [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
    updateLayers(next);
    commitHistory(direction === "up" ? "레이어를 위로 이동했습니다." : "레이어를 아래로 이동했습니다.");
  }

  function mergeLayerDown(id: number) {
    const upperIndex = layersRef.current.findIndex((layer) => layer.id === id);
    if (upperIndex <= 0) { setNotice("아래에 병합할 레이어가 없습니다."); return; }
    const upper = layersRef.current[upperIndex];
    const lower = layersRef.current[upperIndex - 1];
    if (!upper.visible || !lower.visible) { setNotice("병합하기 전에 두 레이어의 표시 상태를 모두 켜 주세요."); return; }
    if (upper.locked || lower.locked) { setNotice("잠긴 레이어는 병합할 수 없습니다. 두 레이어의 잠금을 해제해 주세요."); return; }

    // 각 레이어의 불투명도를 투명 캔버스에 먼저 합성해야 병합 후에도 보이는 결과가 유지됩니다.
    const mergedCanvas = document.createElement("canvas");
    mergedCanvas.width = sizeRef.current.width;
    mergedCanvas.height = sizeRef.current.height;
    const mergedContext = mergedCanvas.getContext("2d");
    if (!mergedContext) { setNotice("레이어를 병합할 캔버스를 만들지 못했습니다."); return; }
    mergedContext.imageSmoothingEnabled = false;
    mergedContext.globalAlpha = Math.max(0, Math.min(100, lower.opacity ?? 100)) / 100;
    mergedContext.drawImage(getLayerCanvas(lower.id), 0, 0);
    mergedContext.globalAlpha = Math.max(0, Math.min(100, upper.opacity ?? 100)) / 100;
    mergedContext.drawImage(getLayerCanvas(upper.id), 0, 0);

    const lowerCanvas = getLayerCanvas(lower.id);
    const lowerContext = lowerCanvas.getContext("2d");
    if (!lowerContext) { setNotice("아래 레이어에 병합 결과를 적용하지 못했습니다."); return; }
    lowerContext.clearRect(0, 0, sizeRef.current.width, sizeRef.current.height);
    lowerContext.drawImage(mergedCanvas, 0, 0);
    const nextLayers = layersRef.current
      .filter((layer) => layer.id !== upper.id)
      .map((layer) => layer.id === lower.id ? { ...layer, opacity: 100 } : layer);
    updateLayers(nextLayers);
    layerCanvasesRef.current.delete(upper.id);
    activeLayerRef.current = lower.id;
    setActiveLayerId(lower.id);
    commitHistory(`'${upper.name}' 레이어를 '${lower.name}' 레이어에 병합했습니다.`);
  }

  function toggleLayerVisibility(id: number) {
    if (vanillaWorkbenchActiveRef.current && id === 1 && layersRef.current.find((layer) => layer.id === 1)?.locked) {
      setNotice("기본 배경 레이어는 잠금 상태입니다. 개별 슬롯 편집에서는 미리보기 전용으로 숨겨져 있습니다.");
      return;
    }
    updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer, visible: !layer.visible } : layer));
    commitHistory("레이어 표시 상태를 변경했습니다.");
  }

  function toggleLayerLock(id: number) {
    if (vanillaWorkbenchActiveRef.current && id === 1) {
      setNotice("원본 인벤토리 및 슬롯 기본 모양 레이어는 보호를 위해 잠금 상태를 유지합니다.");
      return;
    }
    updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer, locked: !layer.locked } : layer));
    commitHistory("레이어 잠금 상태를 변경했습니다.");
  }

  function toggleLayerAlphaLock(id: number) {
    const current = layersRef.current.find((layer) => layer.id === id);
    if (!current) return;
    const nextAlphaLocked = !current.alphaLocked;
    updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer, alphaLocked: nextAlphaLocked } : layer));
    commitHistory(nextAlphaLocked ? `'${current.name}' 레이어의 투명 픽셀 잠금을 켰습니다.` : `'${current.name}' 레이어의 투명 픽셀 잠금을 해제했습니다.`);
  }

  function setLayerOpacity(id: number, opacityValue: number) {
    const opacity = Math.max(0, Math.min(100, Math.round(opacityValue)));
    const current = layersRef.current.find((layer) => layer.id === id);
    if (!current || (current.opacity ?? 100) === opacity) return;
    layerOpacityChangePendingRef.current = true;
    updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer, opacity } : layer));
    setSaved(false);
  }

  function commitLayerOpacityChange() {
    if (!layerOpacityChangePendingRef.current) return;
    layerOpacityChangePendingRef.current = false;
    const current = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    commitHistory(current ? `'${current.name}' 레이어 불투명도를 ${current.opacity}%로 변경했습니다.` : "레이어 불투명도를 변경했습니다.");
  }

  function startRenameLayer(id: number) {
    const current = layersRef.current.find((layer) => layer.id === id);
    if (!current) return;
    setEditingLayerId(id);
    setEditingLayerName(current.name);
  }

  function commitLayerRename(id: number) {
    const name = editingLayerName.trim();
    if (!name) { setNotice("레이어 이름은 비워 둘 수 없습니다."); return; }
    const current = layersRef.current.find((layer) => layer.id === id);
    if (!current) { setEditingLayerId(null); return; }
    if (current.name !== name) {
      updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer, name } : layer));
      commitHistory("레이어 이름을 변경했습니다.");
    }
    setEditingLayerId(null);
  }

  function cancelLayerRename() { setEditingLayerId(null); setEditingLayerName(""); }

  function choosePaletteColor(nextColor: string) {
    const normalized = nextColor.toUpperCase();
    setColor(normalized);
    setSelectedPaletteColor(normalized);
    setNotice(`${normalized} 색상을 선택했습니다.`);
  }

  function addCurrentColorToPalette() {
    const normalized = color.toUpperCase();
    if (paletteColors.some((item) => item.toUpperCase() === normalized)) { setSelectedPaletteColor(normalized); setNotice("이미 팔레트에 등록된 색상입니다."); return; }
    if (paletteColors.length >= MAX_PALETTE_COLORS) { setNotice(`팔레트에는 최대 ${MAX_PALETTE_COLORS}개 색상까지 등록할 수 있습니다.`); return; }
    setPaletteColors((current) => [...current, normalized]);
    setSelectedPaletteColor(normalized);
    setNotice(`${normalized} 색상을 팔레트에 추가했습니다.`);
  }

  function removeSelectedPaletteColor() {
    if (!selectedPaletteColor) { setNotice("삭제할 팔레트 색상을 먼저 선택해 주세요."); return; }
    setPaletteColors((current) => current.filter((item) => item.toUpperCase() !== selectedPaletteColor.toUpperCase()));
    setSelectedPaletteColor(null);
    setNotice(`${selectedPaletteColor.toUpperCase()} 색상을 팔레트에서 삭제했습니다.`);
  }

  function savePalette() {
    try { window.localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(paletteColors)); setNotice(`팔레트 ${paletteColors.length}개 색상을 이 컴퓨터에 저장했습니다.`); }
    catch (error) { console.error("Could not save the MGUI color palette:", error); setNotice("팔레트를 저장하지 못했습니다. 앱 저장 공간을 확인해 주세요."); }
  }

  function loadPalette() {
    try {
      const storedPalette = parseStoredPalette(window.localStorage.getItem(PALETTE_STORAGE_KEY));
      if (!storedPalette) { setNotice("저장된 팔레트가 없습니다. 먼저 팔레트 저장을 눌러 주세요."); return; }
      setPaletteColors(storedPalette);
      setSelectedPaletteColor(null);
      setNotice(`저장된 팔레트 ${storedPalette.length}개 색상을 불러왔습니다.`);
    } catch (error) { console.error("Could not load the MGUI color palette:", error); setNotice("저장된 팔레트를 불러오지 못했습니다."); }
  }

  function replaceActiveLayerColor() {
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) { setNotice("잠긴 레이어의 색상은 교체할 수 없습니다."); return; }
    const sourceColor = hexToRgb(replaceSourceColor);
    const destinationColor = hexToRgb(color);
    if (sourceColor.every((value, index) => value === destinationColor[index])) { setNotice("교체할 색상과 현재 전경색이 같습니다."); return; }
    const tolerance = Math.max(0, Math.min(255, Math.round(replaceTolerance)));
    const context = getLayerCanvas(meta.id).getContext("2d", { willReadFrequently: true });
    if (!context) { setNotice("레이어의 픽셀 데이터를 읽을 수 없습니다."); return; }
    const { width, height } = sizeRef.current;
    const image = context.getImageData(0, 0, width, height);
    const data = image.data;
    let replacedCount = 0;
    for (let index = 0; index < data.length; index += 4) {
      const matchesColor = data[index + 3] > 0
        && Math.abs(data[index] - sourceColor[0]) <= tolerance
        && Math.abs(data[index + 1] - sourceColor[1]) <= tolerance
        && Math.abs(data[index + 2] - sourceColor[2]) <= tolerance;
      if (matchesColor) {
        data[index] = destinationColor[0];
        data[index + 1] = destinationColor[1];
        data[index + 2] = destinationColor[2];
        replacedCount += 1;
      }
    }
    if (replacedCount === 0) {
      setNotice(`${replaceSourceColor.toUpperCase()} 색상(허용 오차 ${tolerance})을 현재 레이어에서 찾지 못했습니다.`);
      return;
    }
    context.putImageData(image, 0, 0);
    renderComposite();
    commitHistory(`${replacedCount.toLocaleString()}개 픽셀의 색상을 허용 오차 ${tolerance}로 교체했습니다.`);
  }

  function clearActiveLayer() {
    const meta = layersRef.current.find((layer) => layer.id === activeLayerRef.current);
    if (!meta || meta.locked) { setNotice("잠긴 레이어는 지울 수 없습니다."); return; }
    getLayerCanvas(meta.id).getContext("2d")?.clearRect(0, 0, sizeRef.current.width, sizeRef.current.height);
    renderComposite();
    commitHistory("현재 레이어를 비웠습니다.");
  }

  async function saveMguiProject() {
    // Electron의 JS prompt 대화상자는 환경에 따라 표시되지 않을 수 있으므로
    // 파일 이름은 현재 프로젝트 이름을 사용하고 실제 저장 위치 선택은 파일 저장 대화상자에 맡깁니다.
    const normalizedProjectName = projectName.trim().slice(0, 80) || "새 프로젝트";

    try {
      setNotice("프로젝트 데이터를 저장 파일로 준비하고 있습니다...");
      // 저장 준비 상태가 화면에 먼저 표시되도록 현재 프레임을 양보합니다.
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      // 통합 GUI 편집 중인 경우 최신 레이어 픽셀을 텍스처 데이터에도 반영합니다.
      if (vanillaWorkbenchActiveRef.current) syncVanillaWorkbenchTextures();
      const project: MguiProjectFile = {
        format: "MGUI_STUDIO_PROJECT",
        version: 1,
        savedAt: new Date().toISOString(),
        projectName: normalizedProjectName,
        canvas: {
          width: sizeRef.current.width,
          height: sizeRef.current.height,
          activeLayerId: activeLayerRef.current,
          layers: layersRef.current.map((meta) => ({
            meta: { ...meta },
            png: getLayerCanvas(meta.id).toDataURL("image/png"),
          })),
          workbenchActive: vanillaWorkbenchActiveRef.current,
          workbenchRegions: vanillaWorkbenchRegionsRef.current.map((region) => ({ ...region })),
          workbenchBackup: vanillaWorkbenchBackupRef.current
            ? {
                ...vanillaWorkbenchBackupRef.current,
                layers: vanillaWorkbenchBackupRef.current.layers.map((layer) => ({
                  meta: { ...layer.meta },
                  png: layer.png,
                })),
              }
            : null,
        },
        editor: {
          mode,
          selected,
          tool,
          zoom,
          activeTab,
          showVanillaLibrary,
          selectedVanillaPage,
          showGrid,
          color,
          brushSize,
          brushOpacity,
          brushShape,
          shapeFillMode,
          fillTolerance,
          pixelPerfectEnabled,
          paletteColors,
          selectedPaletteColor,
          replaceSourceColor,
          replaceTolerance,
          selectionMoveStep,
          textureCategoryFilter,
          textureSearch,
          textureListLimit,
          selectedTexturePath,
          selectedHudTexturePath,
          selectedWorkbenchTexturePath,
          selectedFurnaceType,
          selectedChestSize,
          selectedInventorySlotTitle,
          horseMountType,
          horseHasChest,
          llamaCargoColumns,
          widgetAssetSearch,
          creativeInventoryAssetSearch,
          advancementAssetSearch,
          pauseMenuAssetSearch,
          titleScreenAssetSearch,
          settingsMenuAssetSearch,
        },
        library: {
          importedTextures,
          archiveName: importedArchiveName,
          archiveKind: importedArchiveKind,
          archiveSourcePath: importedArchiveSourcePath,
        },
        artwork: {
          inventorySlotArtwork,
          inventoryBackgroundArtwork,
          chestBackgroundArtwork,
          craftingBackgroundArtwork,
          craftingPreviewBackgroundDataUrl,
          crafterBackgroundArtwork,
          crafterPreviewBackgroundDataUrl,
          bookBackgroundArtwork,
          bookPreviewBackgroundDataUrl,
          furnaceBackgroundArtwork,
          furnacePreviewBackgroundDataUrl,
          anvilBackgroundArtwork,
          anvilPreviewBackgroundDataUrl,
          smithingBackgroundArtwork,
          smithingPreviewBackgroundDataUrl,
          brewingBackgroundArtwork,
          brewingPreviewBackgroundDataUrl,
          hopperBackgroundArtwork,
          hopperPreviewBackgroundDataUrl,
          enchantingBackgroundArtwork,
          enchantingPreviewBackgroundDataUrl,
          loomBackgroundArtwork,
          loomPreviewBackgroundDataUrl,
          cartographyBackgroundArtwork,
          cartographyPreviewBackgroundDataUrl,
          grindstoneBackgroundArtwork,
          grindstonePreviewBackgroundDataUrl,
          stonecutterBackgroundArtwork,
          stonecutterPreviewBackgroundDataUrl,
          beaconBackgroundArtwork,
          beaconPreviewBackgroundDataUrl,
          villagerBackgroundArtwork,
          villagerPreviewBackgroundDataUrl,
          horseBackgroundArtwork,
          horsePreviewBackgroundDataUrl,
          chestPreviewBackgroundDataUrl,
        },
      };

      const json = JSON.stringify(project);
      const blob = new Blob([json], { type: "application/x-mgui-project+json" });
      if (blob.size > MAX_MGUI_PROJECT_FILE_SIZE) {
        setNotice(`프로젝트 파일이 너무 큽니다. 현재 ${(blob.size / (1024 * 1024)).toFixed(1)}MB이며 최대 256MB까지 저장할 수 있습니다.`);
        return;
      }

      const safeName = normalizedProjectName.replace(/[\\/:*?"<>|]/g, "-") || "새 프로젝트";
      const fileName = safeName.toLowerCase().endsWith(".mgui") ? safeName : `${safeName}.mgui`;
      const saveWindow = window as MguiSavePickerWindow;
      let savedWithFilePicker = false;

      // Chromium의 파일 시스템 저장 대화상자가 지원되면 사용자가 위치와 파일명을 직접 선택합니다.
      if (typeof saveWindow.showSaveFilePicker === "function") {
        try {
          const handle = await saveWindow.showSaveFilePicker({
            suggestedName: fileName,
            types: [{ description: "MGUI Studio 프로젝트", accept: { "application/json": [".mgui"] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          savedWithFilePicker = true;
        } catch (pickerError) {
          if (pickerError instanceof DOMException && pickerError.name === "AbortError") {
            setNotice("프로젝트 저장을 취소했습니다.");
            return;
          }
          // Electron 환경에서 파일 저장 API가 존재해도 실행 권한/지원 문제로 실패하면
          // 브라우저 다운로드 방식으로 다시 시도합니다.
          console.warn("Native project save picker failed; using download fallback:", pickerError);
        }
      }

      // Electron에서 파일 시스템 저장 대화상자가 제공되지 않으면 다운로드로 저장합니다.
      if (!savedWithFilePicker) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        // 큰 프로젝트 다운로드가 완료되기 전에 URL이 해제되지 않도록 여유 시간을 둡니다.
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }

      setProjectName(normalizedProjectName);
      setSaved(true);
      setNotice(savedWithFilePicker
        ? `프로젝트를 ${fileName} 파일로 저장했습니다. 캔버스 레이어 ${project.canvas.layers.length}개와 GUI 텍스처 ${project.library.importedTextures.length}개가 포함되었습니다.`
        : `${fileName} 다운로드를 요청했습니다. 브라우저/앱의 다운로드 목록 또는 Windows 다운로드 폴더를 확인해 주세요. 레이어 ${project.canvas.layers.length}개 · 텍스처 ${project.library.importedTextures.length}개`);
    } catch (error) {
      console.error("MGUI project save failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`프로젝트를 저장하지 못했습니다: ${detail}`);
    }
  }

  async function loadMguiProjectFile(file: File) {
    if (file.size <= 0) throw new Error("선택한 프로젝트 파일이 비어 있습니다.");
    if (file.size > MAX_MGUI_PROJECT_FILE_SIZE) {
      throw new Error("프로젝트 파일이 256MB 제한을 초과했습니다.");
    }
    if (!saved && !window.confirm("저장하지 않은 변경 사항이 있습니다. 현재 작업을 닫고 프로젝트를 열까요?")) return;

    const parsed: unknown = JSON.parse(await file.text());
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      typeof value === "object" && value !== null && !Array.isArray(value);
    if (!isRecord(parsed) || parsed.format !== "MGUI_STUDIO_PROJECT" || parsed.version !== 1) {
      throw new Error("지원하지 않는 프로젝트 형식입니다. MGUI Studio에서 저장한 .mgui 파일인지 확인해 주세요.");
    }
    if (!isRecord(parsed.canvas) || !isRecord(parsed.library) || !isRecord(parsed.editor) || !isRecord(parsed.artwork)) {
      throw new Error("프로젝트 파일의 필수 데이터가 누락되었습니다.");
    }

    const canvasData = parsed.canvas;
    const width = Number(canvasData.width);
    const height = Number(canvasData.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) {
      throw new Error(`프로젝트 캔버스 크기가 올바르지 않습니다. 최대 크기는 ${MAX_CANVAS_SIDE} × ${MAX_CANVAS_SIDE}px입니다.`);
    }
    if (!Array.isArray(canvasData.layers) || canvasData.layers.length < 1 || canvasData.layers.length > 100) {
      throw new Error("프로젝트 레이어 구성이 올바르지 않습니다.");
    }

    const layerSnapshots = canvasData.layers as unknown[];
    const layerIds = new Set<number>();
    const restoredLayers = await Promise.all(layerSnapshots.map(async (item, index) => {
      if (!isRecord(item) || !isRecord(item.meta) || typeof item.png !== "string"
        || !item.png.startsWith("data:image/png;base64,")) {
        throw new Error(`${index + 1}번째 레이어 데이터가 올바르지 않습니다.`);
      }
      const meta = item.meta;
      const id = Number(meta.id);
      if (!Number.isInteger(id) || id < 1 || layerIds.has(id) || typeof meta.name !== "string") {
        throw new Error(`${index + 1}번째 레이어 정보가 올바르지 않습니다.`);
      }
      layerIds.add(id);
      const restoredMeta: LayerMeta = {
        id,
        name: meta.name.slice(0, 80),
        visible: meta.visible !== false,
        locked: meta.locked === true,
        alphaLocked: meta.alphaLocked === true,
        opacity: Math.max(0, Math.min(100, Number(meta.opacity ?? 100))),
      };
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error(`${restoredMeta.name} 레이어 PNG를 읽지 못했습니다.`));
        image.src = item.png as string;
      });
      const layerCanvas = document.createElement("canvas");
      layerCanvas.width = width;
      layerCanvas.height = height;
      const context = layerCanvas.getContext("2d");
      if (!context) throw new Error(`${restoredMeta.name} 레이어 캔버스를 만들지 못했습니다.`);
      context.imageSmoothingEnabled = false;
      context.clearRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      return { meta: restoredMeta, canvas: layerCanvas, png: item.png as string };
    }));

    const library = parsed.library;
    if (!Array.isArray(library.importedTextures) || library.importedTextures.length > MAX_ARCHIVE_TEXTURES) {
      throw new Error("프로젝트의 GUI 텍스처 목록이 올바르지 않습니다.");
    }
    const restoredTextures = library.importedTextures.map((item, index) => {
      if (!isRecord(item)
        || typeof item.id !== "string"
        || typeof item.name !== "string"
        || typeof item.path !== "string"
        || typeof item.category !== "string"
        || typeof item.displayName !== "string"
        || typeof item.searchText !== "string"
        || typeof item.dataUrl !== "string"
        || !item.dataUrl.startsWith("data:image/png;base64,")
        || !Number.isInteger(Number(item.width))
        || !Number.isInteger(Number(item.height))
        || Number(item.width) < 1
        || Number(item.height) < 1
        || Number(item.width) > MAX_CANVAS_SIDE
        || Number(item.height) > MAX_CANVAS_SIDE) {
        throw new Error(`${index + 1}번째 GUI 텍스처 데이터가 올바르지 않습니다.`);
      }
      return {
        id: item.id,
        name: item.name,
        path: item.path,
        category: item.category,
        displayName: item.displayName,
        searchText: item.searchText,
        width: Number(item.width),
        height: Number(item.height),
        dataUrl: item.dataUrl,
      } satisfies ImportedTexture;
    });

    if (canvasData.workbenchRegions !== undefined && !Array.isArray(canvasData.workbenchRegions)) {
      throw new Error("통합 GUI 편집 영역 데이터가 올바르지 않습니다.");
    }
    const regions: VanillaWorkbenchRegion[] = (canvasData.workbenchRegions as unknown[] | undefined ?? []).map((item, index) => {
      if (!isRecord(item) || typeof item.texturePath !== "string") {
        throw new Error(`${index + 1}번째 통합 GUI 편집 영역이 올바르지 않습니다.`);
      }
      const region = {
        texturePath: item.texturePath,
        x: Number(item.x),
        y: Number(item.y),
        drawWidth: Number(item.drawWidth),
        drawHeight: Number(item.drawHeight),
        sourceWidth: Number(item.sourceWidth),
        sourceHeight: Number(item.sourceHeight),
        scale: Number(item.scale),
      };
      if (![region.x, region.y, region.drawWidth, region.drawHeight, region.sourceWidth, region.sourceHeight, region.scale].every(Number.isFinite)
        || region.x < 0 || region.y < 0
        || region.drawWidth < 1 || region.drawHeight < 1
        || region.sourceWidth < 1 || region.sourceHeight < 1
        || region.sourceWidth > MAX_CANVAS_SIDE || region.sourceHeight > MAX_CANVAS_SIDE
        || region.scale <= 0
        || region.x + region.drawWidth > width || region.y + region.drawHeight > height) {
        throw new Error(`${index + 1}번째 통합 GUI 편집 영역이 캔버스 범위를 벗어났습니다.`);
      }
      return region;
    });

    const rawBackup = canvasData.workbenchBackup;
    let restoredBackup: HistorySnapshot | null = null;
    if (rawBackup !== null && rawBackup !== undefined) {
      if (!isRecord(rawBackup)) throw new Error("통합 GUI 원본 백업 데이터가 올바르지 않습니다.");
      const backupWidth = Number(rawBackup.width);
      const backupHeight = Number(rawBackup.height);
      if (!Number.isInteger(backupWidth) || !Number.isInteger(backupHeight)
        || backupWidth < 1 || backupHeight < 1
        || backupWidth > MAX_CANVAS_SIDE || backupHeight > MAX_CANVAS_SIDE
        || !Array.isArray(rawBackup.layers) || rawBackup.layers.length < 1 || rawBackup.layers.length > 100) {
        throw new Error("통합 GUI 원본 백업의 캔버스 또는 레이어 구성이 올바르지 않습니다.");
      }
      const backupIds = new Set<number>();
      const backupLayers: LayerSnapshot[] = rawBackup.layers.map((item, index) => {
        if (!isRecord(item) || !isRecord(item.meta)
          || typeof item.png !== "string" || !item.png.startsWith("data:image/png;base64,")) {
          throw new Error(`${index + 1}번째 원본 백업 레이어 데이터가 올바르지 않습니다.`);
        }
        const meta = item.meta;
        const id = Number(meta.id);
        if (!Number.isInteger(id) || id < 1 || backupIds.has(id) || typeof meta.name !== "string") {
          throw new Error(`${index + 1}번째 원본 백업 레이어 정보가 올바르지 않습니다.`);
        }
        backupIds.add(id);
        return {
          meta: {
            id,
            name: meta.name.slice(0, 80),
            visible: meta.visible !== false,
            locked: meta.locked === true,
            alphaLocked: meta.alphaLocked === true,
            opacity: Math.max(0, Math.min(100, Number(meta.opacity ?? 100))),
          },
          png: item.png,
        };
      });
      const backupActiveLayerId = Number(rawBackup.activeLayerId);
      restoredBackup = {
        width: backupWidth,
        height: backupHeight,
        activeLayerId: backupIds.has(backupActiveLayerId) ? backupActiveLayerId : backupLayers[0].meta.id,
        layers: backupLayers,
      };
    }

    const editor = parsed.editor;
    const artwork = parsed.artwork;
    const getEditor = <T,>(key: string, fallback: T): T =>
      editor[key] === undefined ? fallback : editor[key] as T;
    const getArtwork = <T,>(key: string, fallback: T): T =>
      artwork[key] === undefined ? fallback : artwork[key] as T;
    const validZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(getEditor("zoom", 300)) || 300));
    const validMode: Mode = getEditor<string>("mode", "vanilla") === "custom" ? "custom" : "vanilla";
    const savedTool = getEditor<string>("tool", "pencil");
    const validTool: Tool = ["select", "move", "pencil", "eraser", "fill", "eyedropper", "line", "rectangle", "ellipse"].includes(savedTool)
      ? savedTool as Tool
      : "pencil";
    const validPalette = getEditor<unknown>("paletteColors", DEFAULT_PALETTE);
    const palette = Array.isArray(validPalette)
      ? validPalette.filter((value): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)).slice(0, MAX_PALETTE_COLORS)
      : DEFAULT_PALETTE;
    const savedProjectName = typeof parsed.projectName === "string" && parsed.projectName.trim()
      ? parsed.projectName.trim().slice(0, 80)
      : file.name.replace(/\.mgui$/i, "");

    // 모든 이미지 디코딩과 검증이 끝난 다음에만 현재 프로젝트를 교체합니다.
    if (compositeFrameRef.current !== null) {
      window.cancelAnimationFrame(compositeFrameRef.current);
      compositeFrameRef.current = null;
    }
    if (hoverUpdateFrameRef.current !== null) {
      window.cancelAnimationFrame(hoverUpdateFrameRef.current);
      hoverUpdateFrameRef.current = null;
    }
    historyRestoreTokenRef.current += 1;
    compositeDirtyRectRef.current = null;
    compositeNeedsFullRenderRef.current = false;
    const restoredMap = new Map<number, HTMLCanvasElement>();
    for (const item of restoredLayers) restoredMap.set(item.meta.id, item.canvas);
    layerCanvasesRef.current = restoredMap;
    layersRef.current = restoredLayers.map((item) => item.meta);
    sizeRef.current = { width, height };
    activeLayerRef.current = layerIds.has(Number(canvasData.activeLayerId))
      ? Number(canvasData.activeLayerId)
      : restoredLayers[0].meta.id;
    nextLayerIdRef.current = Math.max(...restoredLayers.map((item) => item.meta.id)) + 1;

    isDrawingRef.current = false;
    isSelectingRef.current = false;
    isMovingRef.current = false;
    selectionStartRef.current = null;
    lastPointRef.current = null;
    pixelPerfectStrokeRef.current = null;
    movePreviewRef.current = null;
    moveStartPositionRef.current = null;
    selectionResizePreviewRef.current = null;
    shapePreviewRef.current = null;
    selectionRef.current = null;
    setSelectionRect(null);
    setHoverPoint(null);
    if (brushPreviewRef.current) brushPreviewRef.current.style.display = "none";

    vanillaWorkbenchActiveRef.current = canvasData.workbenchActive === true;
    vanillaWorkbenchRegionsRef.current = regions;
    vanillaWorkbenchBackupRef.current = restoredBackup;
    setVanillaWorkbenchActive(vanillaWorkbenchActiveRef.current);
    setVanillaWorkbenchRegions(regions);
    setShowVanillaLibrary(getEditor<boolean>("showVanillaLibrary", false) === true);
    setSelectedVanillaPage(getEditor("selectedVanillaPage", "인벤토리"));
    setMode(validMode);
    setSelected(getEditor("selected", "인벤토리"));
    setProjectName(savedProjectName);
    setTool(validTool);
    zoomRef.current = validZoom;
    setZoom(validZoom);
    setActiveTab(getEditor("activeTab", "탐색기"));
    setShowGrid(getEditor("showGrid", true));
    setColor(typeof getEditor("color", "#FFFFFF") === "string" ? getEditor("color", "#FFFFFF") : "#FFFFFF");
    setBrushSize(Math.max(1, Math.min(MAX_BRUSH_SIZE, Number(getEditor("brushSize", 1)) || 1)));
    setBrushOpacity(Math.max(1, Math.min(100, Number(getEditor("brushOpacity", 100)) || 100)));
    setBrushShape(getEditor<string>("brushShape", "square") === "circle" ? "circle" : "square");
    setShapeFillMode(getEditor<string>("shapeFillMode", "outline") === "filled" ? "filled" : "outline");
    setFillTolerance(Math.max(0, Math.min(255, Number(getEditor("fillTolerance", 0)) || 0)));
    setPixelPerfectEnabled(getEditor<boolean>("pixelPerfectEnabled", false) === true);
    setPaletteColors(palette.length > 0 ? palette : DEFAULT_PALETTE);
    setSelectedPaletteColor(getEditor<string | null>("selectedPaletteColor", null));
    setReplaceSourceColor(getEditor("replaceSourceColor", "#FFFFFF"));
    setReplaceTolerance(Math.max(0, Math.min(255, Number(getEditor("replaceTolerance", 0)) || 0)));
    setSelectionMoveStep(getEditor<number>("selectionMoveStep", 1) === 10 ? 10 : 1);
    setTextureCategoryFilter(getEditor("textureCategoryFilter", "전체"));
    setTextureSearch(getEditor("textureSearch", ""));
    setTextureListLimit(Math.max(INITIAL_TEXTURE_LIST_LIMIT, Number(getEditor("textureListLimit", INITIAL_TEXTURE_LIST_LIMIT)) || INITIAL_TEXTURE_LIST_LIMIT));
    setSelectedTexturePath(getEditor<string | null>("selectedTexturePath", null));
    setSelectedHudTexturePath(getEditor<string | null>("selectedHudTexturePath", null));
    setSelectedWorkbenchTexturePath(getEditor<string | null>("selectedWorkbenchTexturePath", null));
    const savedFurnaceType = getEditor<string>("selectedFurnaceType", "furnace");
    setSelectedFurnaceType(savedFurnaceType === "blast_furnace" || savedFurnaceType === "smoker" ? savedFurnaceType : "furnace");
    setSelectedChestSize(getEditor<string>("selectedChestSize", "single") === "double" ? "double" : "single");
    setSelectedInventorySlotTitle(getEditor("selectedInventorySlotTitle", ""));
    const savedHorseMountType = getEditor<string>("horseMountType", "horse");
    setHorseMountType(savedHorseMountType === "donkey" || savedHorseMountType === "llama" ? savedHorseMountType : "horse");
    setHorseHasChest(getEditor<boolean>("horseHasChest", false) === true);
    setLlamaCargoColumns(Math.max(1, Math.min(15, Number(getEditor("llamaCargoColumns", 5)) || 5)));
    setWidgetAssetSearch(getEditor("widgetAssetSearch", ""));
    setCreativeInventoryAssetSearch(getEditor("creativeInventoryAssetSearch", ""));
    setAdvancementAssetSearch(getEditor("advancementAssetSearch", ""));
    setPauseMenuAssetSearch(getEditor("pauseMenuAssetSearch", ""));
    setTitleScreenAssetSearch(getEditor("titleScreenAssetSearch", ""));
    setSettingsMenuAssetSearch(getEditor("settingsMenuAssetSearch", ""));

    setImportedTextures(restoredTextures);
    setImportedArchiveName(typeof library.archiveName === "string" ? library.archiveName : "");
    setImportedArchiveKind(library.archiveKind === "JAR" || library.archiveKind === "ZIP" ? library.archiveKind : null);
    setImportedArchiveSourcePath(typeof library.archiveSourcePath === "string" ? library.archiveSourcePath : "");

    setInventorySlotArtwork(getArtwork<Record<string, string>>("inventorySlotArtwork", {}));
    setInventoryBackgroundArtwork(getArtwork<string | null>("inventoryBackgroundArtwork", null));
    setChestBackgroundArtwork(getArtwork<Record<string, string>>("chestBackgroundArtwork", {}));
    setCraftingBackgroundArtwork(getArtwork<string | null>("craftingBackgroundArtwork", null));
    setCraftingPreviewBackgroundDataUrl(getArtwork<string | null>("craftingPreviewBackgroundDataUrl", null));
    setCrafterBackgroundArtwork(getArtwork<string | null>("crafterBackgroundArtwork", null));
    setCrafterPreviewBackgroundDataUrl(getArtwork<string | null>("crafterPreviewBackgroundDataUrl", null));
    setBookBackgroundArtwork(getArtwork<string | null>("bookBackgroundArtwork", null));
    setBookPreviewBackgroundDataUrl(getArtwork<string | null>("bookPreviewBackgroundDataUrl", null));
    setFurnaceBackgroundArtwork(getArtwork<Record<string, string>>("furnaceBackgroundArtwork", {}));
    setFurnacePreviewBackgroundDataUrl(getArtwork<string | null>("furnacePreviewBackgroundDataUrl", null));
    setAnvilBackgroundArtwork(getArtwork<string | null>("anvilBackgroundArtwork", null));
    setAnvilPreviewBackgroundDataUrl(getArtwork<string | null>("anvilPreviewBackgroundDataUrl", null));
    setSmithingBackgroundArtwork(getArtwork<string | null>("smithingBackgroundArtwork", null));
    setSmithingPreviewBackgroundDataUrl(getArtwork<string | null>("smithingPreviewBackgroundDataUrl", null));
    setBrewingBackgroundArtwork(getArtwork<string | null>("brewingBackgroundArtwork", null));
    setBrewingPreviewBackgroundDataUrl(getArtwork<string | null>("brewingPreviewBackgroundDataUrl", null));
    setHopperBackgroundArtwork(getArtwork<string | null>("hopperBackgroundArtwork", null));
    setHopperPreviewBackgroundDataUrl(getArtwork<string | null>("hopperPreviewBackgroundDataUrl", null));
    setEnchantingBackgroundArtwork(getArtwork<string | null>("enchantingBackgroundArtwork", null));
    setEnchantingPreviewBackgroundDataUrl(getArtwork<string | null>("enchantingPreviewBackgroundDataUrl", null));
    setLoomBackgroundArtwork(getArtwork<string | null>("loomBackgroundArtwork", null));
    setLoomPreviewBackgroundDataUrl(getArtwork<string | null>("loomPreviewBackgroundDataUrl", null));
    setCartographyBackgroundArtwork(getArtwork<string | null>("cartographyBackgroundArtwork", null));
    setCartographyPreviewBackgroundDataUrl(getArtwork<string | null>("cartographyPreviewBackgroundDataUrl", null));
    setGrindstoneBackgroundArtwork(getArtwork<string | null>("grindstoneBackgroundArtwork", null));
    setGrindstonePreviewBackgroundDataUrl(getArtwork<string | null>("grindstonePreviewBackgroundDataUrl", null));
    setStonecutterBackgroundArtwork(getArtwork<string | null>("stonecutterBackgroundArtwork", null));
    setStonecutterPreviewBackgroundDataUrl(getArtwork<string | null>("stonecutterPreviewBackgroundDataUrl", null));
    setBeaconBackgroundArtwork(getArtwork<string | null>("beaconBackgroundArtwork", null));
    setBeaconPreviewBackgroundDataUrl(getArtwork<string | null>("beaconPreviewBackgroundDataUrl", null));
    setVillagerBackgroundArtwork(getArtwork<string | null>("villagerBackgroundArtwork", null));
    setVillagerPreviewBackgroundDataUrl(getArtwork<string | null>("villagerPreviewBackgroundDataUrl", null));
    setHorseBackgroundArtwork(getArtwork<string | null>("horseBackgroundArtwork", null));
    setHorsePreviewBackgroundDataUrl(getArtwork<string | null>("horsePreviewBackgroundDataUrl", null));
    setChestPreviewBackgroundDataUrl(getArtwork<string | null>("chestPreviewBackgroundDataUrl", null));

    setLayers(layersRef.current);
    setCanvasWidth(width);
    setCanvasHeight(height);
    setCanvasSizeDraftWidth(width);
    setCanvasSizeDraftHeight(height);
    setActiveLayerId(activeLayerRef.current);
    setSaved(true);
    setHasLayerClipboard(false);
    setEditingLayerId(null);
    historyRef.current = [createSnapshot()];
    historyIndexRef.current = 0;
    setHistoryVersion((value) => value + 1);
    renderCompositeNow();
    compositeNeedsFullRenderRef.current = true;
    setNotice(`프로젝트 ${savedProjectName}을(를) 열었습니다. 레이어 ${restoredLayers.length}개 · GUI 텍스처 ${restoredTextures.length}개`);
  }

  async function handleProjectFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await loadMguiProjectFile(file);
    } catch (error) {
      console.error("MGUI project open failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`프로젝트를 열지 못했습니다: ${detail}`);
    } finally {
      event.target.value = "";
    }
  }

  function downloadPng() {
    const { width, height } = sizeRef.current;
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const context = output.getContext("2d");
    if (!context) return;
    context.imageSmoothingEnabled = false;
    for (const layer of layersRef.current) {
      if (!layer.visible) continue;
      context.save();
      context.globalAlpha = Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100;
      context.drawImage(getLayerCanvas(layer.id), 0, 0);
      context.restore();
    }
    const link = document.createElement("a");
    // 가져온 텍스처는 화면 한글 이름이 아닌 원본 영어 파일명으로 PNG를 저장한다.
    const originalFileName = selectedTexturePath?.replace(/\\/g, "/").split("/").pop();
    const safeName = originalFileName || selected.replace(/[\\/:*?"<>|]/g, "-");
    link.download = safeName.toLowerCase().endsWith(".png") ? safeName : `${safeName || "mgui-texture"}.png`;
    link.href = output.toDataURL("image/png");
    link.click();
    setSaved(true);
    setNotice(`보이는 레이어를 ${safeName} 이름으로 PNG 저장했습니다. 원본 텍스처 경로는 프로젝트 정보에 유지됩니다.`);
  }

  function downloadSelectionPng() {
    const selection = selectionRef.current;
    if (!selection) {
      setNotice("먼저 PNG로 저장할 영역을 선택해 주세요.");
      return;
    }
    if (movePreviewRef.current || selectionResizePreviewRef.current) {
      setNotice("이동 또는 크기 조절을 확정하거나 취소한 뒤 PNG로 저장해 주세요.");
      return;
    }

    const { width: canvasWidth, height: canvasHeight } = sizeRef.current;
    const left = Math.max(0, Math.floor(selection.x));
    const top = Math.max(0, Math.floor(selection.y));
    const right = Math.min(canvasWidth, Math.ceil(selection.x + selection.width));
    const bottom = Math.min(canvasHeight, Math.ceil(selection.y + selection.height));
    const outputWidth = right - left;
    const outputHeight = bottom - top;

    if (outputWidth <= 0 || outputHeight <= 0) {
      setNotice("선택 영역의 크기가 올바르지 않아 PNG로 저장할 수 없습니다.");
      return;
    }

    const output = document.createElement("canvas");
    output.width = outputWidth;
    output.height = outputHeight;
    const context = output.getContext("2d");
    if (!context) {
      setNotice("선택 영역 PNG를 만들 캔버스를 생성하지 못했습니다.");
      return;
    }

    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, outputWidth, outputHeight);
    for (const layer of layersRef.current) {
      if (!layer.visible) continue;
      const sourceCanvas = layerCanvasesRef.current.get(layer.id);
      if (!sourceCanvas) continue;
      context.save();
      context.globalAlpha = Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100;
      context.drawImage(
        sourceCanvas,
        left, top, outputWidth, outputHeight,
        0, 0, outputWidth, outputHeight,
      );
      context.restore();
    }

    try {
      const link = document.createElement("a");
      link.download = `mgui-selection-${outputWidth}x${outputHeight}.png`;
      link.href = output.toDataURL("image/png");
      link.click();
      setNotice(`보이는 레이어를 합성한 ${outputWidth} × ${outputHeight}px 선택 영역을 PNG로 저장했습니다.`);
    } catch (error) {
      console.error("Selection PNG export failed:", error);
      setNotice("선택 영역 PNG 저장에 실패했습니다.");
    }
  }

  function readPngAsImage(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
      reader.onload = () => {
        if (typeof reader.result !== "string") { reject(new Error("파일 데이터를 읽을 수 없습니다.")); return; }
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("PNG 이미지 데이터를 디코딩하지 못했습니다."));
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function loadPngFile(file: File | undefined) {
    if (!file) return;
    const hasPngExtension = file.name.toLowerCase().endsWith(".png");
    if (file.type !== "image/png" && !hasPngExtension) { setNotice("PNG 파일만 불러올 수 있습니다. 파일 확장자가 .png인지 확인해 주세요."); return; }
    if (file.size === 0) { setNotice("선택한 파일이 비어 있습니다."); return; }

    // 바닐라 통합 화면이나 개별 GUI 작업 공간 위에서 PNG를 선택했다면
    // 숨겨진 캔버스에만 그려지는 일이 없도록 일반 편집 화면으로 전환합니다.
    if (vanillaWorkbenchActiveRef.current) leaveVanillaWorkbench(false);
    setShowVanillaLibrary(false);
    setVanillaWorkbenchActive(false);
    vanillaWorkbenchActiveRef.current = false;
    setVanillaWorkbenchRegions([]);
    vanillaWorkbenchRegionsRef.current = [];

    const meta = ensureEditableActiveLayer();
    if (meta.alphaLocked) {
      meta.alphaLocked = false;
      layersRef.current = layersRef.current.map((layer) => layer.id === meta.id ? { ...layer, alphaLocked: false } : layer);
      setLayers(layersRef.current);
    }
    setNotice(`${file.name} 불러오는 중...`);
    let bitmap: ImageBitmap | null = null;
    let fallbackImage: HTMLImageElement | null = null;
    try {
      if (typeof createImageBitmap === "function") {
        try { bitmap = await createImageBitmap(file); }
        catch (bitmapError) { console.warn("ImageBitmap decode failed; trying FileReader fallback:", bitmapError); }
      }
      if (!bitmap) fallbackImage = await readPngAsImage(file);
      const width = bitmap?.width ?? fallbackImage?.naturalWidth ?? 0;
      const height = bitmap?.height ?? fallbackImage?.naturalHeight ?? 0;
      if (!width || !height) throw new Error("이미지의 가로 또는 세로 크기를 확인할 수 없습니다.");
      if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) { setNotice(`이미지가 너무 큽니다. 최대 ${MAX_CANVAS_SIDE} × ${MAX_CANVAS_SIDE}px까지 지원합니다.`); return; }
      resizeAllLayers(width, height);
      applyZoom(calculateRecommendedZoom(width, height));
      setSelectedTexturePath(null);
      setSelectedWorkbenchTexturePath(null);
      setSelectedHudTexturePath(null);
      const layerCanvas = getLayerCanvas(meta.id, width, height);
      const context = layerCanvas.getContext("2d");
      if (!context) throw new Error("이미지를 그릴 캔버스를 만들지 못했습니다.");
      context.clearRect(0, 0, width, height);
      context.imageSmoothingEnabled = false;
      const imageSource: CanvasImageSource = bitmap ?? fallbackImage!;
      context.drawImage(imageSource, 0, 0, width, height);
      renderComposite();
      commitHistory(`${file.name} 불러오기 완료`);
      setSelected(file.name.replace(/\.png$/i, ""));
      setActiveTab("탐색기");
      setShowVanillaLibrary(false);
      setNotice(`${file.name} · ${width} × ${height}px 불러오기 완료. 원본 크기를 유지하고 크기에 맞는 기본 배율을 적용했습니다.`);
    } catch (error) {
      console.error("PNG import failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`PNG를 불러오지 못했습니다: ${detail}`);
    } finally { bitmap?.close(); }
  }
  function importPng(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    void loadPngFile(file);
  }

  async function loadImportedTextureImage(texture: ImportedTexture): Promise<LoadedTextureImage> {
    // 탐색기 썸네일과 편집 캔버스가 동일한 안정적 PNG 데이터 주소를 사용합니다.
    // Blob/object URL을 별도로 다시 디코딩하지 않아 두 화면의 이미지 불일치를 방지합니다.
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`GUI 텍스처 이미지를 열지 못했습니다: ${texture.path}`));
      image.src = texture.dataUrl;
    });
    if (image.naturalWidth < 1 || image.naturalHeight < 1) {
      throw new Error(`GUI 텍스처 크기를 읽지 못했습니다: ${texture.path}`);
    }
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => undefined,
    };
  }

  async function loadTextureArchive(file: File | undefined, sourcePath = "") {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const isJar = lowerName.endsWith(".jar");
    const isZip = lowerName.endsWith(".zip");
    if (!isJar && !isZip) { setNotice("Minecraft 버전 .jar 또는 리소스팩 .zip 파일을 선택해 주세요."); return; }
    if (file.size <= 0) { setNotice("선택한 압축 파일이 비어 있습니다."); return; }
    if (file.size > MAX_ARCHIVE_FILE_SIZE) { setNotice("압축 파일이 너무 큽니다. 최대 512MB까지 불러올 수 있습니다."); return; }

    setIsImportingArchive(true);
    setNotice(`${file.name} 내부의 GUI 텍스처를 검색하고 있습니다...`);
    try {
      const buffer = await file.arrayBuffer();
      const entries = readZipDirectory(buffer);
      const normalizedNames = entries.map((entry) => entry.name.replace(/\\/g, "/"));
      const hasResourcePackMetadata = normalizedNames.some((path) => /(?:^|\/)pack\.mcmeta$/i.test(path));
      const hasAssetsFolder = normalizedNames.some((path) => /(?:^|\/)assets\//i.test(path));
      if (isZip && !hasResourcePackMetadata && !hasAssetsFolder) throw new Error("리소스팩 ZIP 구조가 아닙니다. pack.mcmeta 또는 assets 폴더가 있는 ZIP을 선택해 주세요.");
      const candidates = entries.filter((entry) => isUiTexturePath(entry.name, isJar));
      if (candidates.length === 0) throw new Error(isJar
        ? "JAR 안에서 Minecraft GUI 텍스처를 찾지 못했습니다. 실제 버전 client JAR 파일인지 확인해 주세요."
        : "ZIP 안에서 GUI 텍스처를 찾지 못했습니다. assets/<namespace>/textures/gui 또는 textures/item 폴더가 있는 리소스팩인지 확인해 주세요.");

      const imported: ImportedTexture[] = [];
      const categoryCounters = new Map<string, number>();
      let totalBytes = 0;
      let skipped = 0;
      const limitedCandidates = candidates.slice(0, MAX_ARCHIVE_TEXTURES);
      for (let index = 0; index < limitedCandidates.length; index += 1) {
        const entry = limitedCandidates[index];
        if (entry.uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) { skipped += 1; continue; }
        if (totalBytes + entry.uncompressedSize > MAX_ARCHIVE_TEXTURE_BYTES) { skipped += limitedCandidates.length - index; break; }
        try {
          const bytes = await extractZipEntry(buffer, entry);
          const imageBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          const blob = new Blob([imageBuffer], { type: "image/png" });
          const pathParts = entry.name.replace(/\\/g, "/").split("/");
          const name = pathParts[pathParts.length - 1] || entry.name;
          let width = 0;
          let height = 0;
          let previewDataUrl = "";
          if (typeof createImageBitmap === "function") {
            const bitmap = await createImageBitmap(blob);
            try {
              width = bitmap.width;
              height = bitmap.height;
              if (width > 0 && height > 0 && width <= MAX_CANVAS_SIDE && height <= MAX_CANVAS_SIDE) {
                // 브라우저에서 실제 디코딩된 픽셀을 새 PNG로 인코딩해 썸네일/편집기가 공유합니다.
                const previewCanvas = document.createElement("canvas");
                previewCanvas.width = width;
                previewCanvas.height = height;
                const previewContext = previewCanvas.getContext("2d");
                if (!previewContext) throw new Error("PNG 미리보기 캔버스를 만들지 못했습니다.");
                previewContext.imageSmoothingEnabled = false;
                previewContext.clearRect(0, 0, width, height);
                previewContext.drawImage(bitmap, 0, 0);
                previewDataUrl = previewCanvas.toDataURL("image/png");
              }
            } finally {
              bitmap.close();
            }
          } else {
            const fallbackImage = await readPngAsImage(new File([blob], name, { type: "image/png" }));
            width = fallbackImage.naturalWidth;
            height = fallbackImage.naturalHeight;
            if (width > 0 && height > 0 && width <= MAX_CANVAS_SIDE && height <= MAX_CANVAS_SIDE) {
              const previewCanvas = document.createElement("canvas");
              previewCanvas.width = width;
              previewCanvas.height = height;
              const previewContext = previewCanvas.getContext("2d");
              if (!previewContext) throw new Error("PNG 미리보기 캔버스를 만들지 못했습니다.");
              previewContext.imageSmoothingEnabled = false;
              previewContext.drawImage(fallbackImage, 0, 0);
              previewDataUrl = previewCanvas.toDataURL("image/png");
            }
          }
          if (!width || !height || width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE || !previewDataUrl.startsWith("data:image/png;base64,")) { skipped += 1; continue; }
          const category = classifyUiTexture(entry.name);
          const categoryIndex = (categoryCounters.get(category) ?? 0) + 1;
          categoryCounters.set(category, categoryIndex);
          const displayName = getTextureDisplayName(entry.name, category, categoryIndex);
          imported.push({
            id: entry.name,
            name,
            path: entry.name,
            category,
            displayName,
            searchText: createTextureSearchText(entry.name, name, category, displayName),
            width,
            height,
            dataUrl: previewDataUrl,
          });
          totalBytes += entry.uncompressedSize;
        } catch (entryError) {
          console.warn(`GUI texture import skipped: ${entry.name}`, entryError);
          skipped += 1;
        }
        if ((index + 1) % 12 === 0) {
          setNotice(`${file.name} 텍스처 분석 중... ${index + 1}/${limitedCandidates.length}`);
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        }
      }
      if (imported.length === 0) throw new Error("편집 가능한 PNG GUI 텍스처를 찾지 못했습니다. 지원 형식은 일반 PNG 이미지입니다.");
      setImportedTextures(imported);
      // 새 JAR/리소스팩을 불러오면 이전 원본에 연결된 바닐라 GUI 편집 결과를 초기화합니다.
      setInventoryBackgroundArtwork(null);
      setChestBackgroundArtwork({});
      setCraftingBackgroundArtwork(null);
      setFurnaceBackgroundArtwork({});
      setAnvilBackgroundArtwork(null);
      setSmithingBackgroundArtwork(null);
      setBrewingBackgroundArtwork(null);
      setInventorySlotArtwork({});
      setImportedArchiveName(file.name);
      setImportedArchiveKind(isJar ? "JAR" : "ZIP");
      setImportedArchiveSourcePath(sourcePath || file.name);
      setTextureCategoryFilter("전체");
      setTextureSearch("");
      setTextureListLimit(INITIAL_TEXTURE_LIST_LIMIT);
      setSelectedTexturePath(null);
      setActiveTab(mode === "vanilla" ? "탐색기" : "에셋");
      const limitNotice = candidates.length > MAX_ARCHIVE_TEXTURES ? ` (안전 제한으로 앞의 ${MAX_ARCHIVE_TEXTURES}개 항목만 검사)` : "";
      const skippedNotice = skipped > 0 ? ` · ${skipped}개 항목 제외` : "";
      const minecraftCount = imported.filter((texture) => isUiTexturePath(texture.path, true)).length;
      const namespaceCounts = new Map<string, number>();
      for (const texture of imported) {
        const namespace = texture.path.replace(/\\/g, "/").match(/assets\/([^/]+)\/textures\//i)?.[1];
        if (namespace) namespaceCounts.set(namespace, (namespaceCounts.get(namespace) ?? 0) + 1);
      }
      const namespaceSummary = Array.from(namespaceCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([namespace, count]) => `${namespace}: ${count}개`)
        .join(", ");
      const libraryNotice = minecraftCount > 0
        ? ` · Minecraft GUI ${minecraftCount}개`
        : ` · minecraft 경로가 없어 대체 네임스페이스 사용 (${namespaceSummary || "경로 확인 필요"})`;
      setNotice(`${file.name}에서 GUI 텍스처 ${imported.length}개를 불러왔습니다.${libraryNotice}${skippedNotice}${limitNotice}`);
    } catch (error) {
      console.error("Minecraft archive import failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`압축 파일을 불러오지 못했습니다: ${detail}`);
    } finally { setIsImportingArchive(false); }
  }

  async function chooseTextureArchive(kind: ArchiveKind) {
    if (isImportingArchive) return;
    const archiveApi = (window as Window & { api?: RendererArchiveApi }).api;
    if (!archiveApi || typeof archiveApi.selectMinecraftArchive !== "function") {
      setNotice("파일 선택 API와 연결되지 않았습니다. main/index.ts와 preload/index.ts를 교체한 뒤 앱을 다시 실행해 주세요.");
      return;
    }
    setIsImportingArchive(true);
    setNotice(kind === "jar"
      ? "마인크래프트 versions 폴더에서 버전 JAR 파일을 선택해 주세요..."
      : "마인크래프트 resourcepacks 폴더에서 리소스팩 ZIP 파일을 선택해 주세요...");
    try {
      const selection = await archiveApi.selectMinecraftArchive(kind);
      if (!selection) { setNotice("파일 선택을 취소했습니다."); return; }
      const incoming = new Uint8Array(selection.data);
      const archiveBuffer = new ArrayBuffer(incoming.byteLength);
      new Uint8Array(archiveBuffer).set(incoming);
      const mimeType = kind === "jar" ? "application/java-archive" : "application/zip";
      const file = new File([archiveBuffer], selection.name, { type: mimeType });
      await loadTextureArchive(file, selection.path);
    } catch (error) {
      console.error("Minecraft archive picker failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`파일을 선택하거나 읽지 못했습니다: ${detail}`);
    } finally { setIsImportingArchive(false); }
  }

  async function loadImportedTexture(texture: ImportedTexture) {
    const meta = ensureEditableActiveLayer();
    if (meta.alphaLocked) {
      meta.alphaLocked = false;
      layersRef.current = layersRef.current.map((layer) => layer.id === meta.id ? { ...layer, alphaLocked: false } : layer);
      setLayers(layersRef.current);
    }
    setNotice(`${texture.displayName} 불러오는 중...`);
    let loadedImage: LoadedTextureImage | null = null;
    try {
      loadedImage = await loadImportedTextureImage(texture);
      const image = loadedImage.source;
      const width = loadedImage.width;
      const height = loadedImage.height;
      if (width < 1 || height < 1) throw new Error("이미지 크기를 확인할 수 없습니다.");
      if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) throw new Error(`캔버스 최대 크기(${MAX_CANVAS_SIDE}px)를 초과합니다.`);
      resizeAllLayers(width, height);
      applyZoom(calculateRecommendedZoom(width, height));
      const layerCanvas = getLayerCanvas(meta.id, width, height);
      const context = layerCanvas.getContext("2d");
      if (!context) throw new Error("이미지를 그릴 캔버스를 만들지 못했습니다.");
      context.clearRect(0, 0, width, height);
      context.imageSmoothingEnabled = false;
      context.drawImage(image, 0, 0);
      setSelected(texture.displayName);
      setSelectedTexturePath(texture.path);
      setShowVanillaLibrary(false);
      setActiveTab("탐색기");
      renderComposite();
      commitHistory(`${texture.displayName} 불러오기 완료`);
      setNotice(`${texture.displayName} · ${width} × ${height}px 불러오기 완료. 원본 크기를 유지하고 크기에 맞는 기본 배율을 적용했습니다.`);
    } catch (error) {
      console.error("Imported GUI texture load failed:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`GUI 텍스처를 불러오지 못했습니다: ${detail}`);
    } finally {
      loadedImage?.dispose();
    }
  }
  function returnToVanillaPreview() {
    const sourcePath = selectedTexturePath;
    const displayCanvas = canvasRef.current;
    if (sourcePath && displayCanvas) {
      try {
        const updatedDataUrl = displayCanvas.toDataURL("image/png");
        setImportedTextures((current) => current.map((texture) => texture.path === sourcePath
          ? { ...texture, dataUrl: updatedDataUrl, width: displayCanvas.width, height: displayCanvas.height }
          : texture));
      } catch (error) {
        console.error("Could not refresh the vanilla GUI preview texture:", error);
        setNotice("미리보기 이미지를 갱신하지 못했습니다. PNG로 저장한 뒤 다시 불러와 주세요.");
        return;
      }
    }
    setShowVanillaLibrary(true);
    setActiveTab("탐색기");
    setNotice("수정한 텍스처를 GUI 미리보기에 반영했습니다.");
  }

  function changeMode(next: Mode) {
    if (vanillaWorkbenchActiveRef.current) leaveVanillaWorkbench(false);
    setMode(next);
    setShowVanillaLibrary(false);
    setSelected(next === "vanilla" ? "인벤토리" : "메인 메뉴");
    if (next === "vanilla") setSelectedVanillaPage("인벤토리");
  }

  const importedCategories = useMemo(
    () => Array.from(new Set(importedTextures.map((texture) => texture.category))).sort((a, b) => a.localeCompare(b, "ko")),
    [importedTextures],
  );
  const normalizedTextureSearch = textureSearch.trim().toLocaleLowerCase();
  const visibleImportedTextures = useMemo(() => importedTextures.filter((texture) => {
    const categoryMatches = textureCategoryFilter === "전체" || texture.category === textureCategoryFilter;
    const searchMatches = !normalizedTextureSearch || texture.searchText.includes(normalizedTextureSearch);
    return categoryMatches && searchMatches;
  }), [importedTextures, textureCategoryFilter, normalizedTextureSearch]);
  const displayedImportedTextures = visibleImportedTextures.slice(0, textureListLimit);

  // minecraft 네임스페이스를 우선 사용하되, ZIP/JAR 구조에 따라 다른 네임스페이스만
  // 들어온 경우에도 GUI 편집기가 텍스처 목록을 비워 버리지 않도록 대체 목록을 사용합니다.
  const vanillaLibraryTextures = useMemo(() => {
    const guiTextures = importedTextures.filter((texture) => isUiTexturePath(texture.path, false));
    const minecraftTextures = guiTextures.filter((texture) =>
      /assets\/minecraft\/textures\//i.test(texture.path.replace(/\\/g, "/"))
    );
    return minecraftTextures.length > 0 ? minecraftTextures : guiTextures;
  }, [importedTextures]);
  const inventoryBackgroundTexture = findTextureBySuffix(
    vanillaLibraryTextures,
    "/textures/gui/container/inventory.png",
    "/gui/container/inventory.png",
    "/gui/sprites/container/inventory.png",
    "/sprites/container/inventory.png",
    "/player_inventory.png",
  );
  const craftingTableTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/crafting_table.png", "/gui/container/crafting_table.png", "/crafting_table.png");
  const crafterBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/crafter.png", "/gui/container/crafter.png", "/crafter.png");
  const crafterDisabledSlotTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/container/crafter/disabled_slot.png", "/gui/sprites/container/crafter/disabled_slot.png", "/sprites/container/crafter/disabled_slot.png");
  const crafterPoweredRedstoneTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/container/crafter/powered_redstone.png", "/gui/sprites/container/crafter/powered_redstone.png", "/sprites/container/crafter/powered_redstone.png");
  const crafterUnpoweredRedstoneTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/container/crafter/unpowered_redstone.png", "/gui/sprites/container/crafter/unpowered_redstone.png", "/sprites/container/crafter/unpowered_redstone.png");
  const bookBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/book.png", "/gui/book.png", "/book.png");
  const bookPageBackwardTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/widget/page_backward.png", "/gui/sprites/widget/page_backward.png", "/sprites/widget/page_backward.png");
  const bookPageBackwardHighlightedTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/widget/page_backward_highlighted.png", "/gui/sprites/widget/page_backward_highlighted.png", "/sprites/widget/page_backward_highlighted.png");
  const bookPageForwardTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/widget/page_forward.png", "/gui/sprites/widget/page_forward.png", "/sprites/widget/page_forward.png");
  const bookPageForwardHighlightedTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/sprites/widget/page_forward_highlighted.png", "/gui/sprites/widget/page_forward_highlighted.png", "/sprites/widget/page_forward_highlighted.png");
  const creativeTabItemsTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/creative_inventory/tab_items.png", "/gui/container/creative_inventory/tab_items.png");
  const creativeTabSearchTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/creative_inventory/tab_item_search.png", "/gui/container/creative_inventory/tab_item_search.png");
  const creativeTabInventoryTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/creative_inventory/tab_inventory.png", "/gui/container/creative_inventory/tab_inventory.png");
  const furnaceBackgroundTextures = {
    furnace: findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/furnace.png", "/gui/container/furnace.png", "/furnace.png"),
    blast_furnace: findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/blast_furnace.png", "/gui/container/blast_furnace.png", "/blast_furnace.png"),
    smoker: findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/smoker.png", "/gui/container/smoker.png", "/smoker.png"),
  };
  const selectedFurnaceTexture = furnaceBackgroundTextures[selectedFurnaceType];
  const anvilBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/anvil.png", "/gui/container/anvil.png", "/anvil.png");
  const smithingBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/smithing.png", "/gui/container/smithing.png", "/smithing.png");
  const brewingBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/brewing_stand.png", "/gui/container/brewing_stand.png", "/brewing_stand.png");
  const dispenserBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/dispenser.png", "/gui/container/dispenser.png", "/dispenser.png");
  const dropperBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/dropper.png", "/gui/container/dropper.png", "/dropper.png");
  const hopperBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/hopper.png", "/gui/container/hopper.png", "/hopper.png");
  const enchantingBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/enchanting_table.png", "/gui/container/enchanting_table.png", "/enchanting_table.png");
  const loomBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/loom.png", "/gui/container/loom.png", "/loom.png");
  const cartographyBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/cartography_table.png", "/gui/container/cartography_table.png", "/cartography_table.png");
  const grindstoneBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/grindstone.png", "/gui/container/grindstone.png", "/grindstone.png");
  const stonecutterBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/stonecutter.png", "/gui/container/stonecutter.png", "/stonecutter.png");
  const beaconBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/beacon.png", "/gui/container/beacon.png", "/beacon.png");
  const villagerBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/villager.png", "/gui/container/villager.png", "/textures/gui/container/villager2.png", "/gui/container/villager2.png");
  const horseBackgroundTexture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/horse.png", "/gui/container/horse.png", "/horse.png");
  // 바닐라 상자는 일반/큰 상자가 generic_54.png를 공유합니다.
  // generic_27.png가 별도로 있으면 일반 상자에 우선 사용하고,
  // 없으면 generic_54의 상자 3줄과 아래 플레이어 인벤토리 영역을 재배치해 27칸 미리보기를 만듭니다.
  const generic54Texture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/generic_54.png", "/gui/container/generic_54.png", "/generic_54.png");
  const generic27Texture = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/container/generic_27.png", "/generic_27.png");
  const chestBackgroundTextures = {
    single: generic27Texture ?? generic54Texture,
    double: generic54Texture,
  };
  const chestBackgroundTexture = chestBackgroundTextures[selectedChestSize];
  const chestRowCount = selectedChestSize === "single" ? 3 : 6;
  const chestGuiHeight = selectedChestSize === "single" ? 168 : 222;
  // 바닐라 컨테이너 슬롯 좌표: 플레이어 인벤토리는 화면 하단에서 82px 위,
  // 핫바는 하단에서 24px 위에 배치됩니다.
  const chestPlayerInventoryTop = chestGuiHeight - 82;
  const chestHotbarTop = chestGuiHeight - 24;
  const inventorySlotTexture = findTextureBySuffix(vanillaLibraryTextures, "/sprites/container/slot.png", "/gui/sprites/container/slot.png");
  // 방어구 슬롯의 빈 아이콘은 버전에 따라 개별 GUI 스프라이트로 제공됩니다.
  // 해당 리소스가 없는 버전에서는 undefined로 두고 기본 슬롯만 표시합니다.
  const inventoryArmorSlotTextures = {
    helmet: findTextureBySuffix(vanillaLibraryTextures, "/sprites/container/slot/helmet.png", "/gui/sprites/container/slot/helmet.png"),
    chestplate: findTextureBySuffix(vanillaLibraryTextures, "/sprites/container/slot/chestplate.png", "/gui/sprites/container/slot/chestplate.png"),
    leggings: findTextureBySuffix(vanillaLibraryTextures, "/sprites/container/slot/leggings.png", "/gui/sprites/container/slot/leggings.png"),
    boots: findTextureBySuffix(vanillaLibraryTextures, "/sprites/container/slot/boots.png", "/gui/sprites/container/slot/boots.png"),
  };
  const chestBackgroundArtworkForPreview = chestBackgroundTexture
    ? chestBackgroundArtwork[chestBackgroundTexture.path] ?? null
    : null;

  useEffect(() => {
    let cancelled = false;
    if (!brewingBackgroundTexture?.dataUrl) {
      setBrewingPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("양조기 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(brewingBackgroundTexture.dataUrl);
        const overlay = brewingBackgroundArtwork ? await loadImage(brewingBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("양조기 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setBrewingPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose brewing stand preview:", error);
        if (!cancelled) setBrewingPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [brewingBackgroundTexture?.dataUrl, brewingBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!hopperBackgroundTexture?.dataUrl) {
      setHopperPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("호퍼 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(hopperBackgroundTexture.dataUrl);
        const overlay = hopperBackgroundArtwork ? await loadImage(hopperBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 133;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("호퍼 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(133 * scaleY, base.naturalHeight), 0, 0, 176, 133);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(133 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 133);
        }
        if (!cancelled) setHopperPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose hopper preview:", error);
        if (!cancelled) setHopperPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [hopperBackgroundTexture?.dataUrl, hopperBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!cartographyBackgroundTexture?.dataUrl) {
      setCartographyPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("지도 제작대 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(cartographyBackgroundTexture.dataUrl);
        const overlay = cartographyBackgroundArtwork ? await loadImage(cartographyBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("지도 제작대 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setCartographyPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose cartography table preview:", error);
        if (!cancelled) setCartographyPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [cartographyBackgroundTexture?.dataUrl, cartographyBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!grindstoneBackgroundTexture?.dataUrl) {
      setGrindstonePreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("숫돌 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(grindstoneBackgroundTexture.dataUrl);
        const overlay = grindstoneBackgroundArtwork ? await loadImage(grindstoneBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("숫돌 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setGrindstonePreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose grindstone preview:", error);
        if (!cancelled) setGrindstonePreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [grindstoneBackgroundTexture?.dataUrl, grindstoneBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!horseBackgroundTexture?.dataUrl) {
      setHorsePreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("말 인벤토리 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(horseBackgroundTexture.dataUrl);
        const overlay = horseBackgroundArtwork ? await loadImage(horseBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("말 인벤토리 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const cropWidth = Math.min(176, base.naturalWidth);
        const cropHeight = Math.min(166, base.naturalHeight);
        context.drawImage(base, 0, 0, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
        if (overlay) {
          const overlayWidth = Math.min(176, overlay.naturalWidth);
          const overlayHeight = Math.min(166, overlay.naturalHeight);
          context.drawImage(overlay, 0, 0, overlayWidth, overlayHeight, 0, 0, overlayWidth, overlayHeight);
        }
        if (!cancelled) setHorsePreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose horse inventory preview:", error);
        if (!cancelled) setHorsePreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [horseBackgroundTexture?.dataUrl, horseBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!villagerBackgroundTexture?.dataUrl) {
      setVillagerPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("주민 거래 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(villagerBackgroundTexture.dataUrl);
        const overlay = villagerBackgroundArtwork ? await loadImage(villagerBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 276;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("주민 거래 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const cropWidth = Math.min(276, base.naturalWidth);
        const cropHeight = Math.min(166, base.naturalHeight);
        context.drawImage(base, 0, 0, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
        if (overlay) {
          const overlayWidth = Math.min(276, overlay.naturalWidth);
          const overlayHeight = Math.min(166, overlay.naturalHeight);
          context.drawImage(overlay, 0, 0, overlayWidth, overlayHeight, 0, 0, overlayWidth, overlayHeight);
        }
        if (!cancelled) setVillagerPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose villager trading preview:", error);
        if (!cancelled) setVillagerPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [villagerBackgroundTexture?.dataUrl, villagerBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!beaconBackgroundTexture?.dataUrl) {
      setBeaconPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("신호기 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(beaconBackgroundTexture.dataUrl);
        const overlay = beaconBackgroundArtwork ? await loadImage(beaconBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 230;
        canvas.height = 219;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("신호기 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(230 * scaleX, base.naturalWidth), Math.min(219 * scaleY, base.naturalHeight), 0, 0, 230, 219);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(230 * overlayScaleX, overlay.naturalWidth), Math.min(219 * overlayScaleY, overlay.naturalHeight), 0, 0, 230, 219);
        }
        if (!cancelled) setBeaconPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose beacon preview:", error);
        if (!cancelled) setBeaconPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [beaconBackgroundTexture?.dataUrl, beaconBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!stonecutterBackgroundTexture?.dataUrl) {
      setStonecutterPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("돌절단기 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(stonecutterBackgroundTexture.dataUrl);
        const overlay = stonecutterBackgroundArtwork ? await loadImage(stonecutterBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("돌절단기 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setStonecutterPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose stonecutter preview:", error);
        if (!cancelled) setStonecutterPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [stonecutterBackgroundTexture?.dataUrl, stonecutterBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!loomBackgroundTexture?.dataUrl) {
      setLoomPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("베틀 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(loomBackgroundTexture.dataUrl);
        const overlay = loomBackgroundArtwork ? await loadImage(loomBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("베틀 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setLoomPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose loom preview:", error);
        if (!cancelled) setLoomPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [loomBackgroundTexture?.dataUrl, loomBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!enchantingBackgroundTexture?.dataUrl) {
      setEnchantingPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("마법 부여대 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(enchantingBackgroundTexture.dataUrl);
        const overlay = enchantingBackgroundArtwork ? await loadImage(enchantingBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("마법 부여대 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setEnchantingPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose enchanting table preview:", error);
        if (!cancelled) setEnchantingPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [enchantingBackgroundTexture?.dataUrl, enchantingBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!smithingBackgroundTexture?.dataUrl) {
      setSmithingPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("대장장이 작업대 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(smithingBackgroundTexture.dataUrl);
        const overlay = smithingBackgroundArtwork ? await loadImage(smithingBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("대장장이 작업대 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setSmithingPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose smithing preview:", error);
        if (!cancelled) setSmithingPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [smithingBackgroundTexture?.dataUrl, smithingBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!anvilBackgroundTexture?.dataUrl) {
      setAnvilPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("모루 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(anvilBackgroundTexture.dataUrl);
        const overlay = anvilBackgroundArtwork ? await loadImage(anvilBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("모루 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const scaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const scaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * scaleX, base.naturalWidth), Math.min(166 * scaleY, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * overlayScaleX, overlay.naturalWidth), Math.min(166 * overlayScaleY, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setAnvilPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose anvil preview:", error);
        if (!cancelled) setAnvilPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [anvilBackgroundTexture?.dataUrl, anvilBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedFurnaceTexture?.dataUrl) {
      setFurnacePreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("화로 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(selectedFurnaceTexture.dataUrl);
        const overlayDataUrl = furnaceBackgroundArtwork[selectedFurnaceTexture.path] ?? null;
        const overlay = overlayDataUrl ? await loadImage(overlayDataUrl) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("화로 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const sx = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const sy = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * sx, base.naturalWidth), Math.min(166 * sy, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const osx = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const osy = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * osx, overlay.naturalWidth), Math.min(166 * osy, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setFurnacePreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose furnace preview:", error);
        if (!cancelled) setFurnacePreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedFurnaceTexture?.dataUrl, selectedFurnaceTexture?.path, furnaceBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!craftingTableTexture?.dataUrl) {
      setCraftingPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("작업대 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(craftingTableTexture.dataUrl);
        const overlay = craftingBackgroundArtwork ? await loadImage(craftingBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("작업대 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        // crafting_table.png는 보통 256×256 텍스처이며,
        // 실제 GUI는 좌측 상단 176×166 영역만 사용합니다.
        const baseScaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const baseScaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        const baseSourceWidth = Math.min(176 * baseScaleX, base.naturalWidth);
        const baseSourceHeight = Math.min(166 * baseScaleY, base.naturalHeight);
        context.drawImage(base, 0, 0, baseSourceWidth, baseSourceHeight, 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          const overlaySourceWidth = Math.min(176 * overlayScaleX, overlay.naturalWidth);
          const overlaySourceHeight = Math.min(166 * overlayScaleY, overlay.naturalHeight);
          context.drawImage(overlay, 0, 0, overlaySourceWidth, overlaySourceHeight, 0, 0, 176, 166);
        }
        if (!cancelled) setCraftingPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose crafting preview:", error);
        if (!cancelled) setCraftingPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [craftingTableTexture?.dataUrl, craftingBackgroundArtwork]);


  useEffect(() => {
    let cancelled = false;
    if (!selectedFurnaceTexture?.dataUrl) {
      setFurnacePreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("화로 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(selectedFurnaceTexture.dataUrl);
        const overlayDataUrl = furnaceBackgroundArtwork[selectedFurnaceTexture.path] ?? null;
        const overlay = overlayDataUrl ? await loadImage(overlayDataUrl) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("화로 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        const sx = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const sy = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        context.drawImage(base, 0, 0, Math.min(176 * sx, base.naturalWidth), Math.min(166 * sy, base.naturalHeight), 0, 0, 176, 166);
        if (overlay) {
          const osx = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const osy = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          context.drawImage(overlay, 0, 0, Math.min(176 * osx, overlay.naturalWidth), Math.min(166 * osy, overlay.naturalHeight), 0, 0, 176, 166);
        }
        if (!cancelled) setFurnacePreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose furnace preview:", error);
        if (!cancelled) setFurnacePreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedFurnaceTexture?.dataUrl, selectedFurnaceTexture?.path, furnaceBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!crafterBackgroundTexture?.dataUrl) {
      setCrafterPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("자동 제작기 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(crafterBackgroundTexture.dataUrl);
        const overlay = crafterBackgroundArtwork ? await loadImage(crafterBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = 176;
        canvas.height = 166;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("자동 제작기 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        // crafter.png는 보통 256×256 텍스처이며,
        // 실제 GUI는 좌측 상단 176×166 영역만 사용합니다.
        const baseScaleX = base.naturalWidth >= 256 ? base.naturalWidth / 256 : 1;
        const baseScaleY = base.naturalHeight >= 256 ? base.naturalHeight / 256 : 1;
        const baseSourceWidth = Math.min(176 * baseScaleX, base.naturalWidth);
        const baseSourceHeight = Math.min(166 * baseScaleY, base.naturalHeight);
        context.drawImage(base, 0, 0, baseSourceWidth, baseSourceHeight, 0, 0, 176, 166);
        if (overlay) {
          const overlayScaleX = overlay.naturalWidth >= 256 ? overlay.naturalWidth / 256 : 1;
          const overlayScaleY = overlay.naturalHeight >= 256 ? overlay.naturalHeight / 256 : 1;
          const overlaySourceWidth = Math.min(176 * overlayScaleX, overlay.naturalWidth);
          const overlaySourceHeight = Math.min(166 * overlayScaleY, overlay.naturalHeight);
          context.drawImage(overlay, 0, 0, overlaySourceWidth, overlaySourceHeight, 0, 0, 176, 166);
        }
        if (!cancelled) setCrafterPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose crafter preview:", error);
        if (!cancelled) setCrafterPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [crafterBackgroundTexture?.dataUrl, crafterBackgroundArtwork]);

  useEffect(() => {
    let cancelled = false;
    if (!bookBackgroundTexture?.dataUrl) {
      setBookPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("책 GUI 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });
    void (async () => {
      try {
        const base = await loadImage(bookBackgroundTexture.dataUrl);
        const overlay = bookBackgroundArtwork ? await loadImage(bookBackgroundArtwork) : null;
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = base.naturalWidth;
        canvas.height = base.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("책 GUI 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;
        context.drawImage(base, 0, 0);
        if (overlay) context.drawImage(overlay, 0, 0, canvas.width, canvas.height);
        if (!cancelled) setBookPreviewBackgroundDataUrl(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose book GUI preview:", error);
        if (!cancelled) setBookPreviewBackgroundDataUrl(null);
      }
    })();
    return () => { cancelled = true; };
  }, [bookBackgroundTexture?.dataUrl, bookBackgroundArtwork]);

  // 미리보기는 실제 화면 크기(176px 폭)로 합성합니다.
  // generic_54에서 27칸을 표시할 때는 상자 슬롯 3줄만 남기고,
  // 원본 하단의 플레이어 인벤토리/핫바 영역을 위로 54px 이동합니다.
  useEffect(() => {
    let cancelled = false;
    const sourceDataUrl = chestBackgroundTexture?.dataUrl;
    if (!sourceDataUrl) {
      setChestPreviewBackgroundDataUrl(null);
      return () => { cancelled = true; };
    }

    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("상자 미리보기 이미지를 불러오지 못했습니다."));
      image.src = src;
    });

    void (async () => {
      try {
        const baseImage = await loadImage(sourceDataUrl);
        const overlayImage = chestBackgroundArtworkForPreview
          ? await loadImage(chestBackgroundArtworkForPreview)
          : null;
        if (cancelled) return;

        const output = document.createElement("canvas");
        output.width = 176;
        output.height = chestGuiHeight;
        const context = output.getContext("2d");
        if (!context) throw new Error("상자 미리보기 캔버스를 만들지 못했습니다.");
        context.imageSmoothingEnabled = false;

        const usesShared54Layout = selectedChestSize === "single"
          && !/generic_27(?:\.png)?$/i.test(chestBackgroundTexture?.path ?? "");

        const drawGuiLayer = (image: HTMLImageElement) => {
          const scaleX = image.naturalWidth >= 256 ? image.naturalWidth / 256 : 1;
          const scaleY = image.naturalHeight >= 256 ? image.naturalHeight / 256 : 1;
          if (usesShared54Layout) {
            // 상단의 상자 3줄(18~72px)은 그대로 두고,
            // 플레이어 인벤토리 영역(140~222px)을 일반 상자 위치(86~168px)로 옮깁니다.
            context.drawImage(
              image,
              0, 0, 176 * scaleX, 72 * scaleY,
              0, 0, 176, 72
            );
            context.drawImage(
              image,
              0, 140 * scaleY, 176 * scaleX, 82 * scaleY,
              0, 86, 176, 82
            );
          } else {
            const sourceWidth = Math.min(176 * scaleX, image.naturalWidth);
            const sourceHeight = Math.min(chestGuiHeight * scaleY, image.naturalHeight);
            context.drawImage(
              image,
              0, 0, sourceWidth, sourceHeight,
              0, 0, 176, chestGuiHeight
            );
          }
        };

        drawGuiLayer(baseImage);
        if (overlayImage) drawGuiLayer(overlayImage);

        if (!cancelled) setChestPreviewBackgroundDataUrl(output.toDataURL("image/png"));
      } catch (error) {
        console.error("Could not compose chest preview:", error);
        if (!cancelled) setChestPreviewBackgroundDataUrl(null);
      }
    })();

    return () => { cancelled = true; };
  }, [
    chestBackgroundTexture?.dataUrl,
    chestBackgroundTexture?.path,
    chestBackgroundArtworkForPreview,
    selectedChestSize,
    chestGuiHeight,
  ]);
  const inventoryPreviewSlots: InventoryPreviewSlot[] = [
    { id: "armor-helmet", x: 8, y: 8, title: "투구 슬롯", armor: "helmet" },
    { id: "armor-chestplate", x: 8, y: 26, title: "흉갑 슬롯", armor: "chestplate" },
    { id: "armor-leggings", x: 8, y: 44, title: "각반 슬롯", armor: "leggings" },
    { id: "armor-boots", x: 8, y: 62, title: "부츠 슬롯", armor: "boots" },
    { id: "offhand", x: 77, y: 62, title: "보조 손 슬롯" },
    ...Array.from({ length: 4 }, (_, index) => ({
      id: `craft-${index}`,
      x: 98 + (index % 2) * 18,
      y: 18 + Math.floor(index / 2) * 18,
      title: "제작 슬롯",
    })),
    { id: "craft-result", x: 154, y: 27, title: "제작 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({
      id: `inventory-${index}`,
      x: 8 + (index % 9) * 18,
      y: 84 + Math.floor(index / 9) * 18,
      title: `인벤토리 슬롯 ${index + 1}`,
    })),
    ...Array.from({ length: 9 }, (_, index) => ({
      id: `hotbar-${index}`,
      x: 8 + index * 18,
      y: 142,
      title: `핫바 슬롯 ${index + 1}`,
    })),
  ];
  const chestPreviewSlots: InventoryPreviewSlot[] = [
    ...Array.from({ length: chestRowCount * 9 }, (_, index) => ({
      id: `chest-${selectedChestSize}-storage-${index}`,
      x: 8 + (index % 9) * 18,
      y: 18 + Math.floor(index / 9) * 18,
      title: `상자 슬롯 ${index + 1}`,
    })),
    ...Array.from({ length: 27 }, (_, index) => ({
      id: `chest-player-inventory-${index}`,
      x: 8 + (index % 9) * 18,
      y: chestPlayerInventoryTop + Math.floor(index / 9) * 18,
      title: `플레이어 인벤토리 슬롯 ${index + 1}`,
    })),
    ...Array.from({ length: 9 }, (_, index) => ({
      id: `chest-player-hotbar-${index}`,
      x: 8 + index * 18,
      y: chestHotbarTop,
      title: `플레이어 핫바 슬롯 ${index + 1}`,
    })),
  ];
  const hopperPreviewSlots: InventoryPreviewSlot[] = [
    ...Array.from({ length: 5 }, (_, index) => ({ id: `hopper-storage-${index}`, x: 44 + index * 18, y: 20, title: `호퍼 슬롯 ${index + 1}` })),
    ...Array.from({ length: 27 }, (_, index) => ({ id: `hopper-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 51 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `hopper-player-hotbar-${index}`, x: 8 + index * 18, y: 109, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const enchantingPreviewSlots: InventoryPreviewSlot[] = [
    { id: "enchanting-item", x: 15, y: 47, title: "마법 부여 대상 아이템 슬롯" },
    { id: "enchanting-lapis", x: 35, y: 47, title: "청금석 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `enchanting-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `enchanting-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const loomPreviewSlots: InventoryPreviewSlot[] = [
    { id: "loom-banner", x: 13, y: 26, title: "베틀 현수막 슬롯" },
    { id: "loom-dye", x: 13, y: 47, title: "베틀 염료 슬롯" },
    { id: "loom-pattern", x: 13, y: 68, title: "베틀 현수막 무늬 아이템 슬롯" },
    { id: "loom-result", x: 143, y: 57, title: "베틀 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `loom-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `loom-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const cartographyPreviewSlots: InventoryPreviewSlot[] = [
    { id: "cartography-map", x: 15, y: 15, title: "지도 제작대 지도 입력 슬롯" },
    { id: "cartography-material", x: 15, y: 52, title: "지도 제작대 추가 재료 슬롯" },
    { id: "cartography-result", x: 145, y: 39, title: "지도 제작대 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `cartography-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `cartography-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const grindstonePreviewSlots: InventoryPreviewSlot[] = [
    { id: "grindstone-input", x: 49, y: 19, title: "숫돌 첫 번째 입력 슬롯" },
    { id: "grindstone-additional", x: 49, y: 40, title: "숫돌 두 번째 입력 슬롯" },
    { id: "grindstone-result", x: 129, y: 34, title: "숫돌 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `grindstone-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `grindstone-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const stonecutterPreviewSlots: InventoryPreviewSlot[] = [
    { id: "stonecutter-input", x: 20, y: 33, title: "돌절단기 재료 입력 슬롯" },
    { id: "stonecutter-result", x: 143, y: 33, title: "돌절단기 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `stonecutter-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `stonecutter-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const beaconPreviewSlots: InventoryPreviewSlot[] = [
    { id: "beacon-payment", x: 136, y: 110, title: "신호기 결제 아이템 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `beacon-player-inventory-${index}`, x: 36 + (index % 9) * 18, y: 137 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `beacon-player-hotbar-${index}`, x: 36 + index * 18, y: 195, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const villagerPreviewSlots: InventoryPreviewSlot[] = [
    { id: "villager-payment-primary", x: 136, y: 37, title: "주민 거래 첫 번째 재료 슬롯" },
    { id: "villager-payment-secondary", x: 162, y: 37, title: "주민 거래 두 번째 재료 슬롯" },
    { id: "villager-trade-result", x: 220, y: 37, title: "주민 거래 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `villager-player-inventory-${index}`, x: 108 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `villager-player-hotbar-${index}`, x: 108 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const horseCargoColumnCount = horseMountType === "llama" ? llamaCargoColumns : 5;
  const horsePreviewSlots: InventoryPreviewSlot[] = [
    ...(horseMountType === "horse"
      ? [
          { id: "horse-saddle", x: 8, y: 18, title: "말 안장 슬롯" },
          { id: "horse-armor", x: 8, y: 36, title: "말 갑옷 슬롯" },
        ]
      : horseMountType === "llama"
        ? [{ id: "horse-llama-carpet", x: 8, y: 36, title: "라마 카펫 슬롯" }]
        : [{ id: "horse-saddle", x: 8, y: 18, title: "당나귀·노새 안장 슬롯" }]),
    ...(horseHasChest && horseMountType !== "horse"
      ? Array.from({ length: horseCargoColumnCount * 3 }, (_, index) => ({
          id: `horse-cargo-${index}`,
          x: 80 + (index % horseCargoColumnCount) * 18,
          y: 18 + Math.floor(index / horseCargoColumnCount) * 18,
          title: `탈것 보관 슬롯 ${index + 1}`,
        }))
      : []),
    ...Array.from({ length: 27 }, (_, index) => ({ id: `horse-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `horse-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const brewingPreviewSlots: InventoryPreviewSlot[] = [
    { id: "brewing-fuel", x: 17, y: 17, title: "양조기 연료 슬롯" },
    { id: "brewing-ingredient", x: 79, y: 17, title: "양조 재료 슬롯" },
    { id: "brewing-bottle-left", x: 56, y: 46, title: "왼쪽 물약 슬롯" },
    { id: "brewing-bottle-middle", x: 79, y: 53, title: "가운데 물약 슬롯" },
    { id: "brewing-bottle-right", x: 102, y: 46, title: "오른쪽 물약 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({
      id: `brewing-player-inventory-${index}`,
      x: 8 + (index % 9) * 18,
      y: 84 + Math.floor(index / 9) * 18,
      title: `플레이어 인벤토리 슬롯 ${index + 1}`,
    })),
    ...Array.from({ length: 9 }, (_, index) => ({
      id: `brewing-player-hotbar-${index}`,
      x: 8 + index * 18,
      y: 142,
      title: `플레이어 핫바 슬롯 ${index + 1}`,
    })),
  ];
  const smithingPreviewSlots: InventoryPreviewSlot[] = [
    { id: "smithing-template", x: 8, y: 48, title: "대장장이 작업대 템플릿 슬롯" },
    { id: "smithing-base", x: 26, y: 48, title: "대장장이 작업대 장비 슬롯" },
    { id: "smithing-addition", x: 44, y: 48, title: "대장장이 작업대 재료 슬롯" },
    { id: "smithing-result", x: 98, y: 48, title: "대장장이 작업대 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({
      id: `smithing-player-inventory-${index}`,
      x: 8 + (index % 9) * 18,
      y: 84 + Math.floor(index / 9) * 18,
      title: `플레이어 인벤토리 슬롯 ${index + 1}`,
    })),
    ...Array.from({ length: 9 }, (_, index) => ({
      id: `smithing-player-hotbar-${index}`,
      x: 8 + index * 18,
      y: 142,
      title: `플레이어 핫바 슬롯 ${index + 1}`,
    })),
  ];
  const anvilPreviewSlots: InventoryPreviewSlot[] = [
    { id: "anvil-input-left", x: 27, y: 47, title: "모루 왼쪽 재료 슬롯" },
    { id: "anvil-input-right", x: 76, y: 47, title: "모루 오른쪽 재료 슬롯" },
    { id: "anvil-result", x: 134, y: 47, title: "모루 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `anvil-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `anvil-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const furnacePreviewSlots: InventoryPreviewSlot[] = [
    { id: "furnace-input", x: 56, y: 17, title: "화로 투입 슬롯" },
    { id: "furnace-fuel", x: 56, y: 53, title: "화로 연료 슬롯" },
    { id: "furnace-result", x: 116, y: 35, title: "화로 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `furnace-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `furnace-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const craftingPreviewSlots: InventoryPreviewSlot[] = [
    ...Array.from({ length: 9 }, (_, index) => ({ id: `crafting-input-${index}`, x: 30 + (index % 3) * 18, y: 17 + Math.floor(index / 3) * 18, title: `제작 재료 슬롯 ${index + 1}` })),
    { id: "crafting-result", x: 124, y: 35, title: "제작 결과 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `crafting-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `crafting-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const crafterPreviewSlots: InventoryPreviewSlot[] = [
    ...Array.from({ length: 9 }, (_, index) => ({ id: `crafter-input-${index}`, x: 24 + (index % 3) * 18, y: 16 + Math.floor(index / 3) * 18, title: `자동 제작기 입력 슬롯 ${index + 1}` })),
    { id: "crafter-result", x: 128, y: 30, title: "자동 제작기 결과 미리보기 슬롯" },
    ...Array.from({ length: 27 }, (_, index) => ({ id: `crafter-player-inventory-${index}`, x: 8 + (index % 9) * 18, y: 84 + Math.floor(index / 9) * 18, title: `플레이어 인벤토리 슬롯 ${index + 1}` })),
    ...Array.from({ length: 9 }, (_, index) => ({ id: `crafter-player-hotbar-${index}`, x: 8 + index * 18, y: 142, title: `플레이어 핫바 슬롯 ${index + 1}` })),
  ];
  const creativeInventoryTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "크리에이티브 인벤토리"));
  const creativeInventorySearchText = creativeInventoryAssetSearch.trim().toLocaleLowerCase();
  const filteredCreativeInventoryTextures = creativeInventoryTextures.filter((texture) =>
    !creativeInventorySearchText
    || texture.displayName.toLocaleLowerCase().includes(creativeInventorySearchText)
    || texture.path.toLocaleLowerCase().includes(creativeInventorySearchText)
    || getTextureEnglishAliases(texture.path).some((alias) => alias.includes(creativeInventorySearchText))
  );
  const creativeInventoryMainSheets = filteredCreativeInventoryTextures.filter((texture) => texture.path.toLowerCase().includes("/container/creative_inventory/") && !texture.path.toLowerCase().includes("/sprites/") && texture.path.toLowerCase().endsWith(".png"));
  const creativeInventorySprites = filteredCreativeInventoryTextures.filter((texture) => texture.path.toLowerCase().includes("/sprites/container/creative_inventory/"));
  const advancementTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "발전 과제"));
  const advancementSearchText = advancementAssetSearch.trim().toLocaleLowerCase();
  const filteredAdvancementTextures = advancementTextures.filter((texture) =>
    !advancementSearchText
    || texture.displayName.toLocaleLowerCase().includes(advancementSearchText)
    || texture.path.toLocaleLowerCase().includes(advancementSearchText)
    || getTextureEnglishAliases(texture.path).some((alias) => alias.includes(advancementSearchText))
  );
  const advancementBackgrounds = filteredAdvancementTextures.filter((texture) => texture.path.toLowerCase().includes("/gui/advancements/backgrounds/"));
  const advancementSprites = filteredAdvancementTextures.filter((texture) => texture.path.toLowerCase().includes("/gui/sprites/advancements/"));
  const pauseMenuTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "일시 정지 메뉴"));
  const pauseMenuSearchText = pauseMenuAssetSearch.trim().toLocaleLowerCase();
  const filteredPauseMenuTextures = pauseMenuTextures.filter((texture) =>
    !pauseMenuSearchText
    || texture.displayName.toLocaleLowerCase().includes(pauseMenuSearchText)
    || texture.path.toLocaleLowerCase().includes(pauseMenuSearchText)
    || getTextureEnglishAliases(texture.path).some((alias) => alias.includes(pauseMenuSearchText))
  );
  const pauseMenuPanels = filteredPauseMenuTextures.filter((texture) => !texture.path.toLowerCase().includes("/sprites/pause_menu/"));
  const pauseMenuSprites = filteredPauseMenuTextures.filter((texture) => texture.path.toLowerCase().includes("/sprites/pause_menu/"));
  const titleScreenTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "타이틀 화면"));
  const titleScreenSearchText = titleScreenAssetSearch.trim().toLocaleLowerCase();
  const filteredTitleScreenTextures = titleScreenTextures.filter((texture) =>
    !titleScreenSearchText
    || texture.displayName.toLocaleLowerCase().includes(titleScreenSearchText)
    || texture.path.toLocaleLowerCase().includes(titleScreenSearchText)
    || getTextureEnglishAliases(texture.path).some((alias) => alias.includes(titleScreenSearchText))
  );
  const titlePanoramaFaces = filteredTitleScreenTextures.filter((texture) => /panorama_[0-5]\\.png$/.test(texture.path.toLowerCase()));
  const titlePanoramaOverlay = filteredTitleScreenTextures.filter((texture) => texture.path.toLowerCase().endsWith("/panorama_overlay.png"));
  const titleBrandAssets = filteredTitleScreenTextures.filter((texture) => !/panorama_[0-5]\\.png$|panorama_overlay\\.png$/.test(texture.path.toLowerCase()));
  const settingsMenuTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "설정 메뉴"));
  const settingsMenuSearchText = settingsMenuAssetSearch.trim().toLocaleLowerCase();
  const filteredSettingsMenuTextures = settingsMenuTextures.filter((texture) =>
    !settingsMenuSearchText
    || texture.displayName.toLocaleLowerCase().includes(settingsMenuSearchText)
    || texture.path.toLocaleLowerCase().includes(settingsMenuSearchText)
    || getTextureEnglishAliases(texture.path).some((alias) => alias.includes(settingsMenuSearchText))
  );
  const settingsBackgroundTextures = filteredSettingsMenuTextures.filter((texture) => /options_background\\.png$|menu_background\\.png$|menu_list_background\\.png$/.test(texture.path.toLowerCase()));
  const settingsSeparatorTextures = filteredSettingsMenuTextures.filter((texture) => /header_separator\\.png$|footer_separator\\.png$/.test(texture.path.toLowerCase()));
  const settingsIconTextures = filteredSettingsMenuTextures.filter((texture) => texture.path.toLowerCase().includes("/gui/sprites/icon/"));
  const widgetTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "위젯"));
  const widgetSearchText = widgetAssetSearch.trim().toLocaleLowerCase();
  const filteredWidgetTextures = widgetTextures.filter((texture) =>
    !widgetSearchText
    || texture.displayName.toLocaleLowerCase().includes(widgetSearchText)
    || texture.path.toLocaleLowerCase().includes(widgetSearchText)
  );
  const widgetTextureGroups = [
    { title: "버튼", description: "기본·비활성·강조 상태", textures: filteredWidgetTextures.filter((texture) => /button|pressable/.test(texture.path.toLowerCase())) },
    { title: "슬라이더", description: "슬라이더 막대와 손잡이", textures: filteredWidgetTextures.filter((texture) => /slider|handle/.test(texture.path.toLowerCase())) },
    { title: "탭 및 선택", description: "탭·체크박스·토글", textures: filteredWidgetTextures.filter((texture) => /tab|checkbox|toggle|switch/.test(texture.path.toLowerCase())) },
    { title: "기타 위젯", description: "나머지 UI 구성 요소", textures: filteredWidgetTextures.filter((texture) => !/button|pressable|slider|handle|tab|checkbox|toggle|switch/.test(texture.path.toLowerCase())) },
  ].filter((group) => group.textures.length > 0);
  const legacyWidgetAtlas = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/widgets.png", "/gui/widgets.png");
  const legacySpectatorWidgetAtlas = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/spectator_widgets.png", "/gui/spectator_widgets.png");
  const vanillaPageCounts = vanillaItems.map((page) => ({
    page,
    // 인벤토리는 현재 한 개의 배경 텍스처를 편집하므로 관련 파일 전체 수가 아니라 배경 이미지 존재 여부를 표시합니다.
    count: page === "인벤토리"
      ? (inventoryBackgroundTexture ? 1 : 0)
      : page === "상자"
        ? (generic54Texture || generic27Texture ? 1 : 0)
        : vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, page)).length,
  }));
  // Minecraft 1.20.2+ HUD sprites are individual files. Older versions are detected as atlases but are not mapped as individual click targets yet.
  const hudAtlas = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/icons.png", "/gui/icons.png");
  const hudTextures = {
    hotbar: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/hotbar.png"),
    hotbarSelection: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/hotbar_selection.png"),
    offhandLeft: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/hotbar_offhand_left.png"),
    offhandRight: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/hotbar_offhand_right.png"),
    heartContainer: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/heart/container.png"),
    heartFull: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/heart/full.png"),
    heartHalf: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/heart/half.png"),
    armorFull: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/armor_full.png"),
    armorHalf: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/armor_half.png"),
    armorEmpty: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/armor_empty.png"),
    foodFull: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/food_full.png"),
    foodHalf: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/food_half.png"),
    foodEmpty: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/food_empty.png"),
    air: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/air.png", "/sprites/hud/air_empty.png"),
    airBursting: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/air_bursting.png"),
    experienceBackground: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/experience_bar_background.png"),
    experienceProgress: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/experience_bar_progress.png"),
    crosshair: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/crosshair.png"),
    effectBackground: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/effect_background.png"),
    effectBackgroundAmbient: findTextureBySuffix(vanillaLibraryTextures, "/sprites/hud/effect_background_ambient.png"),
    bossBarBackground: findTextureBySuffix(vanillaLibraryTextures, "/sprites/boss_bar/purple_background.png"),
    bossBarProgress: findTextureBySuffix(vanillaLibraryTextures, "/sprites/boss_bar/purple_progress.png"),
  };
  const canvasScale = zoom / 100;
  const selectedWorkbenchTexture = selectedWorkbenchTexturePath
    ? importedTextures.find((texture) => texture.path === selectedWorkbenchTexturePath)
    : undefined;
  // 선택 조절점은 stage가 아닌 실제 canvas의 화면 좌표를 기준으로 배치합니다.
  // 캔버스가 stage 안에서 패딩/정렬 등의 이유로 이동해도 조절점이 선택 테두리와 어긋나지 않습니다.
  const isHudWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "HUD" && vanillaWorkbenchActive;
  const isInventoryWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "인벤토리" && vanillaWorkbenchActive;
  const isChestWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "상자" && vanillaWorkbenchActive;
  const isCraftingWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "작업대" && vanillaWorkbenchActive;
  const isFurnaceWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "화로" && vanillaWorkbenchActive;
  const isAnvilWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "모루" && vanillaWorkbenchActive;
  const isSmithingWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "대장장이 작업대" && vanillaWorkbenchActive;
  const isBrewingWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "양조기" && vanillaWorkbenchActive;
  const isHopperWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "호퍼" && vanillaWorkbenchActive;
  const isEnchantingWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "마법 부여대" && vanillaWorkbenchActive;
  const isLoomWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "베틀" && vanillaWorkbenchActive;
  const isCartographyWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "지도 제작대" && vanillaWorkbenchActive;
  const isGrindstoneWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "숫돌" && vanillaWorkbenchActive;
  const isStonecutterWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "돌절단기" && vanillaWorkbenchActive;
  const isBeaconWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "신호기" && vanillaWorkbenchActive;
  const isVillagerWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "주민 거래" && vanillaWorkbenchActive;
  const isHorseWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "말 인벤토리" && vanillaWorkbenchActive;
  const isCrafterWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "자동 제작기" && vanillaWorkbenchActive;
  const isBookWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "책 UI" && vanillaWorkbenchActive;
  const isCreativeInventoryWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "크리에이티브 인벤토리" && vanillaWorkbenchActive;
  const isAdvancementsWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "발전 과제" && vanillaWorkbenchActive;
  const isPauseMenuWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "일시 정지 메뉴" && vanillaWorkbenchActive;
  const isTitleScreenWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "타이틀 화면" && vanillaWorkbenchActive;
  const isSettingsMenuWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "설정 메뉴" && vanillaWorkbenchActive;
  const isDispenserWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "발사기·공급기" && vanillaWorkbenchActive;
  const isWidgetWorkbench = mode === "vanilla" && showVanillaLibrary && selectedVanillaPage === "위젯" && vanillaWorkbenchActive;
  const isVanillaWorkbench = isHudWorkbench || isInventoryWorkbench || isChestWorkbench || isCraftingWorkbench || isFurnaceWorkbench || isAnvilWorkbench || isSmithingWorkbench || isBrewingWorkbench || isHopperWorkbench || isEnchantingWorkbench || isLoomWorkbench || isCartographyWorkbench || isGrindstoneWorkbench || isStonecutterWorkbench || isBeaconWorkbench || isVillagerWorkbench || isHorseWorkbench || isCrafterWorkbench || isBookWorkbench || isCreativeInventoryWorkbench || isAdvancementsWorkbench || isPauseMenuWorkbench || isTitleScreenWorkbench || isSettingsMenuWorkbench || isDispenserWorkbench || isWidgetWorkbench;

  // 파일 불러오기는 캔버스 도구막대가 아닌 왼쪽 프로젝트 탐색기에서만 제공합니다.
  const explorerImportControls = (
    <div style={{ padding: "8px", borderBottom: "1px solid #343843", background: "#1b1f27", display: "grid", gap: 6 }}>
      <div style={{ color: "#aeb6c5", fontSize: 9, fontWeight: 700 }}>파일 불러오기</div>
      <div style={{ display: "grid", gridTemplateColumns: mode === "vanilla" ? "repeat(3, minmax(0, 1fr))" : "minmax(0, 1fr)", gap: 5 }}>
        <label title="PNG 이미지 불러오기" style={{ position: "relative", display: "grid", placeItems: "center", minWidth: 0, padding: "7px 3px", border: "1px solid #414653", borderRadius: 4, background: "#30343f", color: "#c5cbd6", fontSize: 10, textAlign: "center", cursor: "pointer" }}>
          PNG
          <input ref={importInputRef} type="file" accept="image/png,.png" onChange={importPng} aria-label="PNG 파일 선택" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer" }} />
        </label>
        {mode === "vanilla" && <>
          <button type="button" className="import-button" title="Minecraft 버전 JAR 불러오기" style={{ minWidth: 0, padding: "7px 3px", fontSize: 10 }} onClick={() => void chooseTextureArchive("jar")} disabled={isImportingArchive}>{isImportingArchive ? "진행 중" : "JAR"}</button>
          <button type="button" className="import-button" title="리소스팩 ZIP 불러오기" style={{ minWidth: 0, padding: "7px 3px", fontSize: 10 }} onClick={() => void chooseTextureArchive("zip")} disabled={isImportingArchive}>{isImportingArchive ? "진행 중" : "ZIP"}</button>
        </>}
      </div>
      <div style={{ color: "#788394", fontSize: 9, lineHeight: 1.4 }}>원본 파일은 여기에서 등록합니다. 캔버스 도구 옆에는 중복 불러오기 버튼을 표시하지 않습니다.</div>
    </div>
  );

  async function openVanillaHudTextureEditor(texture: ImportedTexture, initial = false, page: "HUD" | "인벤토리" | "상자" | "작업대" | "화로" | "모루" | "대장장이 작업대" | "양조기" | "발사기·공급기" | "호퍼" | "마법 부여대" | "베틀" | "지도 제작대" | "숫돌" | "돌절단기" | "신호기" | "주민 거래" | "말 인벤토리" | "자동 제작기" | "책 UI" | "크리에이티브 인벤토리" | "발전 과제" | "일시 정지 메뉴" | "타이틀 화면" | "설정 메뉴" | "위젯" = "HUD", baseLayerDataUrl?: string, isInventorySlotArtwork = false) {
    if (!initial && !vanillaWorkbenchActiveRef.current) return;
    if (!initial && selectedWorkbenchTexturePath === texture.path) return;

    // 기존 스프라이트의 현재 편집 결과를 먼저 원본 텍스처 데이터에 반영합니다.
    if (!initial) syncVanillaWorkbenchTextures();
    const loadSequence = ++vanillaHudLoadSequenceRef.current;
    setNotice(`${texture.displayName} 편집 캔버스를 여는 중...`);

    let loadedImage: LoadedTextureImage | null = null;
    try {
      loadedImage = await loadImportedTextureImage(texture);
      const image = loadedImage.source;
      if (loadSequence !== vanillaHudLoadSequenceRef.current) return;
      let baseImage: HTMLImageElement | null = null;
      if (baseLayerDataUrl) {
        baseImage = new Image();
        await new Promise<void>((resolve, reject) => {
          baseImage!.onload = () => resolve();
          baseImage!.onerror = () => reject(new Error("슬롯 기본 모양을 불러오지 못했습니다."));
          baseImage!.src = baseLayerDataUrl;
        });
        if (loadSequence !== vanillaHudLoadSequenceRef.current) return;
      }
      // 인벤토리/상자 배경은 원본과 사용자가 그린 오버레이를 별도 레이어로 분리합니다.
      const isInventoryBackgroundArtwork = page === "인벤토리" && !isInventorySlotArtwork;
      const isChestBackgroundArtwork = page === "상자" && !isInventorySlotArtwork;
      const isCraftingBackgroundArtwork = page === "작업대" && !isInventorySlotArtwork;
      const isFurnaceBackgroundArtwork = page === "화로" && !isInventorySlotArtwork;
      const isAnvilBackgroundArtwork = page === "모루" && !isInventorySlotArtwork;
      const isSmithingBackgroundArtwork = page === "대장장이 작업대" && !isInventorySlotArtwork;
      const isBrewingBackgroundArtwork = page === "양조기" && !isInventorySlotArtwork;
      const isHopperBackgroundArtwork = page === "호퍼" && !isInventorySlotArtwork;
      const isEnchantingBackgroundArtwork = page === "마법 부여대" && !isInventorySlotArtwork;
      const isLoomBackgroundArtwork = page === "베틀" && !isInventorySlotArtwork;
      const isCartographyBackgroundArtwork = page === "지도 제작대" && !isInventorySlotArtwork;
      const isGrindstoneBackgroundArtwork = page === "숫돌" && !isInventorySlotArtwork;
      const isStonecutterBackgroundArtwork = page === "돌절단기" && !isInventorySlotArtwork;
      const isBeaconBackgroundArtwork = page === "신호기" && !isInventorySlotArtwork;
      const isVillagerBackgroundArtwork = page === "주민 거래" && !isInventorySlotArtwork;
      const isHorseBackgroundArtwork = page === "말 인벤토리" && !isInventorySlotArtwork;
      const isCrafterBackgroundArtwork = page === "자동 제작기" && !isInventorySlotArtwork;
      const isBookBackgroundArtwork = page === "책 UI" && !isInventorySlotArtwork;
      let containerOverlayImage: HTMLImageElement | null = null;
      const storedContainerOverlay = isInventoryBackgroundArtwork
        ? inventoryBackgroundArtwork
        : isChestBackgroundArtwork
          ? chestBackgroundArtwork[texture.path] ?? null
          : isCraftingBackgroundArtwork
            ? craftingBackgroundArtwork
            : isFurnaceBackgroundArtwork
              ? furnaceBackgroundArtwork[texture.path] ?? null
              : isAnvilBackgroundArtwork
                ? anvilBackgroundArtwork
                : isSmithingBackgroundArtwork
                  ? smithingBackgroundArtwork
                  : isBrewingBackgroundArtwork
                    ? brewingBackgroundArtwork
                    : isHopperBackgroundArtwork
                      ? hopperBackgroundArtwork
                      : isEnchantingBackgroundArtwork
                        ? enchantingBackgroundArtwork
                        : isLoomBackgroundArtwork
                          ? loomBackgroundArtwork
                          : isCartographyBackgroundArtwork
                            ? cartographyBackgroundArtwork
                            : isGrindstoneBackgroundArtwork
                              ? grindstoneBackgroundArtwork
                              : isStonecutterBackgroundArtwork
                                ? stonecutterBackgroundArtwork
                                : isBeaconBackgroundArtwork
                                  ? beaconBackgroundArtwork
                                  : isVillagerBackgroundArtwork
                                    ? villagerBackgroundArtwork
                                    : isHorseBackgroundArtwork
                                      ? horseBackgroundArtwork
                                      : isCrafterBackgroundArtwork
                                        ? crafterBackgroundArtwork
                                        : isBookBackgroundArtwork
                                          ? bookBackgroundArtwork
                                          : null;
      if ((isInventoryBackgroundArtwork || isChestBackgroundArtwork || isCraftingBackgroundArtwork || isFurnaceBackgroundArtwork || isAnvilBackgroundArtwork || isSmithingBackgroundArtwork || isBrewingBackgroundArtwork || isHopperBackgroundArtwork || isEnchantingBackgroundArtwork || isLoomBackgroundArtwork || isCartographyBackgroundArtwork || isGrindstoneBackgroundArtwork || isStonecutterBackgroundArtwork || isBeaconBackgroundArtwork || isVillagerBackgroundArtwork || isHorseBackgroundArtwork || isCrafterBackgroundArtwork || isBookBackgroundArtwork) && storedContainerOverlay) {
        containerOverlayImage = new Image();
        await new Promise<void>((resolve, reject) => {
          containerOverlayImage!.onload = () => resolve();
          containerOverlayImage!.onerror = () => reject(new Error("저장된 GUI 편집 레이어를 불러오지 못했습니다."));
          containerOverlayImage!.src = storedContainerOverlay;
        });
        if (loadSequence !== vanillaHudLoadSequenceRef.current) return;
      }
      if (!loadedImage || loadedImage.width < 1 || loadedImage.height < 1
        || loadedImage.width > MAX_CANVAS_SIDE || loadedImage.height > MAX_CANVAS_SIDE) {
        throw new Error(`지원하지 않는 텍스처 크기입니다: ${loadedImage?.width ?? 0} × ${loadedImage?.height ?? 0}px`);
      }

      if (!vanillaWorkbenchBackupRef.current) vanillaWorkbenchBackupRef.current = createSnapshot();

      // GUI 텍스처는 합성 보드에 확대해 얹지 않고 원본 픽셀 크기 그대로 편집합니다.
      // 따라서 캔버스 좌표 1칸이 원본 PNG의 픽셀 1개와 정확히 대응합니다.
      const width = loadedImage!.width;
      const height = loadedImage!.height;
      const backgroundCanvas = document.createElement("canvas");
      const textureCanvas = document.createElement("canvas");
      backgroundCanvas.width = width;
      backgroundCanvas.height = height;
      textureCanvas.width = width;
      textureCanvas.height = height;
      const backgroundContext = backgroundCanvas.getContext("2d");
      const textureContext = textureCanvas.getContext("2d");
      if (!backgroundContext || !textureContext) throw new Error("개별 텍스처 편집 캔버스를 만들지 못했습니다.");
      backgroundContext.imageSmoothingEnabled = false;
      textureContext.imageSmoothingEnabled = false;
      backgroundContext.clearRect(0, 0, width, height);
      textureContext.clearRect(0, 0, width, height);
      if (baseImage) {
        backgroundContext.drawImage(baseImage, 0, 0, width, height);
      } else if (isInventoryBackgroundArtwork || isChestBackgroundArtwork || isCraftingBackgroundArtwork || isFurnaceBackgroundArtwork || isAnvilBackgroundArtwork || isSmithingBackgroundArtwork || isBrewingBackgroundArtwork || isHopperBackgroundArtwork || isEnchantingBackgroundArtwork || isLoomBackgroundArtwork || isCartographyBackgroundArtwork || isGrindstoneBackgroundArtwork || isStonecutterBackgroundArtwork || isBeaconBackgroundArtwork || isVillagerBackgroundArtwork || isHorseBackgroundArtwork || isCrafterBackgroundArtwork || isBookBackgroundArtwork) {
        // 원본 컨테이너 텍스처는 보호된 1번 레이어에만 둡니다.
        backgroundContext.drawImage(image, 0, 0, width, height);
      }

      if (isInventoryBackgroundArtwork || isChestBackgroundArtwork || isCraftingBackgroundArtwork || isFurnaceBackgroundArtwork || isAnvilBackgroundArtwork || isSmithingBackgroundArtwork || isBrewingBackgroundArtwork || isHopperBackgroundArtwork || isEnchantingBackgroundArtwork || isLoomBackgroundArtwork || isCartographyBackgroundArtwork || isGrindstoneBackgroundArtwork || isStonecutterBackgroundArtwork || isBeaconBackgroundArtwork || isVillagerBackgroundArtwork || isHorseBackgroundArtwork || isCrafterBackgroundArtwork || isBookBackgroundArtwork) {
        // 편집 레이어에는 기존에 그린 오버레이만 불러옵니다. 원본 이미지는 복사하지 않습니다.
        if (containerOverlayImage) textureContext.drawImage(containerOverlayImage, 0, 0, width, height);
      } else {
        textureContext.drawImage(image, 0, 0, width, height);
      }

      const backgroundLayer: LayerMeta = {
        id: 1,
        name: isInventorySlotArtwork
          ? "슬롯 기본 모양 (미리보기 전용)"
          : isInventoryBackgroundArtwork
            ? "원본 인벤토리 (보호)"
            : isChestBackgroundArtwork
              ? "원본 상자 배경 (보호)"
              : isCraftingBackgroundArtwork
                ? "원본 작업대 배경 (보호)"
                : isFurnaceBackgroundArtwork
                  ? "원본 화로 배경 (보호)"
                  : isAnvilBackgroundArtwork
                    ? "원본 모루 배경 (보호)"
                    : isSmithingBackgroundArtwork
                      ? "원본 대장장이 작업대 배경 (보호)"
                      : isBrewingBackgroundArtwork
                        ? "원본 양조기 배경 (보호)"
                        : isHopperBackgroundArtwork
                          ? "원본 호퍼 배경 (보호)"
                          : isEnchantingBackgroundArtwork
                            ? "원본 마법 부여대 배경 (보호)"
                            : isLoomBackgroundArtwork
                              ? "원본 베틀 배경 (보호)"
                              : isCartographyBackgroundArtwork
                                ? "원본 지도 제작대 배경 (보호)"
                                : isGrindstoneBackgroundArtwork
                                  ? "원본 숫돌 배경 (보호)"
                                  : isStonecutterBackgroundArtwork
                                    ? "원본 돌절단기 배경 (보호)"
                                    : isBeaconBackgroundArtwork
                                      ? "원본 신호기 배경 (보호)"
                                      : isVillagerBackgroundArtwork
                                        ? "원본 주민 거래 배경 (보호)"
                                        : isHorseBackgroundArtwork
                                          ? "원본 말 인벤토리 배경 (보호)"
                                          : isCrafterBackgroundArtwork
                                            ? "원본 자동 제작기 배경 (보호)"
                                            : isBookBackgroundArtwork
                                              ? "원본 책 GUI 배경 (보호)"
                                              : "투명 배경",
        visible: !isInventorySlotArtwork,
        locked: true,
        alphaLocked: false,
        opacity: 100,
      };
      const textureLayer: LayerMeta = {
        id: 2,
        name: isInventoryBackgroundArtwork || isChestBackgroundArtwork || isCraftingBackgroundArtwork || isFurnaceBackgroundArtwork || isAnvilBackgroundArtwork || isSmithingBackgroundArtwork || isBrewingBackgroundArtwork || isHopperBackgroundArtwork || isEnchantingBackgroundArtwork || isLoomBackgroundArtwork || isCartographyBackgroundArtwork || isGrindstoneBackgroundArtwork || isStonecutterBackgroundArtwork || isBeaconBackgroundArtwork || isVillagerBackgroundArtwork || isHorseBackgroundArtwork || isCrafterBackgroundArtwork || isBookBackgroundArtwork ? "연필 편집 레이어" : texture.displayName,
        visible: true,
        locked: false,
        alphaLocked: false,
        opacity: 100,
      };
      layerCanvasesRef.current = new Map([[1, backgroundCanvas], [2, textureCanvas]]);
      layersRef.current = [backgroundLayer, textureLayer];
      setLayers(layersRef.current);
      activeLayerRef.current = 2;
      setActiveLayerId(2);
      nextLayerIdRef.current = 3;

      sizeRef.current = { width, height };
      setCanvasWidth(width);
      setCanvasHeight(height);
      setCanvasSizeDraftWidth(width);
      setCanvasSizeDraftHeight(height);

      selectionRef.current = null;
      setSelectionRect(null);
      movePreviewRef.current = null;
      moveStartPositionRef.current = null;
      selectionResizePreviewRef.current = null;
      shapePreviewRef.current = null;
      pixelPerfectStrokeRef.current = null;
      isMovingRef.current = false;
      isDrawingRef.current = false;
      isSelectingRef.current = false;
      lastPointRef.current = null;

      const region: VanillaWorkbenchRegion = {
        texturePath: isInventoryBackgroundArtwork
          ? `mgui-inventory-background:${texture.path}`
          : isChestBackgroundArtwork
            ? `mgui-chest-background:${texture.path}`
            : isCraftingBackgroundArtwork
              ? `mgui-crafting-background:${texture.path}`
              : isFurnaceBackgroundArtwork
                ? `mgui-furnace-background:${texture.path}`
                : isAnvilBackgroundArtwork
                  ? `mgui-anvil-background:${texture.path}`
                  : isSmithingBackgroundArtwork
                    ? `mgui-smithing-background:${texture.path}`
                    : isBrewingBackgroundArtwork
                      ? `mgui-brewing-background:${texture.path}`
                      : isHopperBackgroundArtwork
                        ? `mgui-hopper-background:${texture.path}`
                        : isEnchantingBackgroundArtwork
                          ? `mgui-enchanting-background:${texture.path}`
                          : isLoomBackgroundArtwork
                            ? `mgui-loom-background:${texture.path}`
                            : isCartographyBackgroundArtwork
                              ? `mgui-cartography-background:${texture.path}`
                              : isGrindstoneBackgroundArtwork
                                ? `mgui-grindstone-background:${texture.path}`
                                : isStonecutterBackgroundArtwork
                                  ? `mgui-stonecutter-background:${texture.path}`
                                  : isBeaconBackgroundArtwork
                                    ? `mgui-beacon-background:${texture.path}`
                                    : isVillagerBackgroundArtwork
                                      ? `mgui-villager-background:${texture.path}`
                                      : isHorseBackgroundArtwork
                                        ? `mgui-horse-background:${texture.path}`
                                        : isCrafterBackgroundArtwork
                                          ? `mgui-crafter-background:${texture.path}`
                                          : isBookBackgroundArtwork
                                            ? `mgui-book-background:${texture.path}`
                                            : texture.path,
        x: 0,
        y: 0,
        drawWidth: width,
        drawHeight: height,
        sourceWidth: width,
        sourceHeight: height,
        scale: 1,
      };
      vanillaWorkbenchRegionsRef.current = [region];
      setVanillaWorkbenchRegions([region]);

      historyRef.current = [createSnapshot()];
      historyIndexRef.current = 0;
      setHistoryVersion((value) => value + 1);

      vanillaWorkbenchActiveRef.current = true;
      setVanillaWorkbenchActive(true);
      setSelectedVanillaPage(page);
      setSelected(page);
      setSelectedTexturePath(texture.path);
      setSelectedWorkbenchTexturePath(texture.path);
      setSelectedInventorySlotTitle(isInventorySlotArtwork ? texture.displayName : "");
      setSelectedHudTexturePath(page === "HUD" ? texture.path : null);
      setShowVanillaLibrary(true);
      setShowGrid(true);
      if (initial) {
        setActiveTab("탐색기");
        setTool("pencil");
      }
      renderComposite();
      setNotice(`${texture.displayName} · ${width} × ${height}px 개별 편집 캔버스를 열었습니다. 1칸이 원본 1픽셀입니다.`);
    } catch (error) {
      console.error("Could not open a vanilla GUI texture editor:", error);
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`GUI 텍스처 편집 화면을 열지 못했습니다: ${detail}`);
    } finally {
      loadedImage?.dispose();
    }
  }

  async function buildVanillaHudWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (vanillaLibraryTextures.length === 0) {
      setNotice("HUD 텍스처가 없습니다. 왼쪽 탐색기 위쪽의 JAR 또는 ZIP 버튼으로 원본을 한 번 등록해 주세요.");
      return;
    }

    const availableModernTextures = Object.values(hudTextures)
      .filter((texture): texture is ImportedTexture => Boolean(texture));
    const allHudTextures = vanillaLibraryTextures.filter((texture) => matchesVanillaPage(texture, "HUD"));
    const legacyWidgets = findTextureBySuffix(vanillaLibraryTextures, "/textures/gui/widgets.png", "/gui/widgets.png");
    const initialTexture = hudTextures.heartFull
      ?? hudTextures.hotbar
      ?? availableModernTextures[0]
      ?? hudAtlas
      ?? legacyWidgets
      ?? allHudTextures[0];

    if (!initialTexture) {
      setNotice("현재 리소스에서 편집 가능한 HUD 텍스처를 찾지 못했습니다. Minecraft 버전 또는 리소스팩을 확인해 주세요.");
      return;
    }

    setNotice("HUD 개별 스프라이트 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(initialTexture, true);
  }

  async function buildVanillaInventoryWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const texture = inventoryBackgroundTexture
      ?? findTextureBySuffix(vanillaLibraryTextures, "/inventory.png", "/player_inventory.png");
    if (!texture) {
      setNotice("인벤토리 배경 텍스처(inventory.png)를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("플레이어 인벤토리 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(texture, true, "인벤토리");
  }

  async function buildVanillaWidgetWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const firstIndividualSprite = widgetTextures.find((texture) => {
      const normalizedPath = texture.path.replace(/\\/g, "/").toLowerCase();
      const isSpriteFolder = normalizedPath.includes("/sprites/widget/") || normalizedPath.includes("/sprites/widgets/");
      const fileName = normalizedPath.split("/").pop() ?? normalizedPath;
      return isSpriteFolder && fileName !== "widgets.png";
    });
    const initialTexture = firstIndividualSprite ?? legacyWidgetAtlas ?? legacySpectatorWidgetAtlas ?? widgetTextures[0];
    if (!initialTexture) {
      setNotice("편집 가능한 위젯 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("위젯 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(initialTexture, true, "위젯");
  }

  async function buildVanillaDispenserWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const texture = dispenserBackgroundTexture ?? dropperBackgroundTexture;
    if (!texture) {
      setNotice("발사기 또는 공급기 GUI 텍스처 dispenser.png / dropper.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice(`${texture.displayName} GUI 편집 화면을 준비하고 있습니다...`);
    await openVanillaHudTextureEditor(texture, true, "발사기·공급기");
  }

  async function buildVanillaHorseWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!horseBackgroundTexture) {
      setNotice("말 인벤토리 GUI 배경 텍스처 horse.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("말 인벤토리 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(horseBackgroundTexture, true, "말 인벤토리");
  }

  async function buildVanillaVillagerWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!villagerBackgroundTexture) {
      setNotice("주민 거래 GUI 배경 텍스처 villager.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("주민 거래 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(villagerBackgroundTexture, true, "주민 거래");
  }

  async function buildVanillaBeaconWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!beaconBackgroundTexture) {
      setNotice("신호기 GUI 배경 텍스처 beacon.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("신호기 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(beaconBackgroundTexture, true, "신호기");
  }

  async function buildVanillaStonecutterWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!stonecutterBackgroundTexture) {
      setNotice("돌절단기 GUI 배경 텍스처 stonecutter.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("돌절단기 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(stonecutterBackgroundTexture, true, "돌절단기");
  }

  async function buildVanillaGrindstoneWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!grindstoneBackgroundTexture) {
      setNotice("숫돌 GUI 배경 텍스처 grindstone.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("숫돌 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(grindstoneBackgroundTexture, true, "숫돌");
  }

  async function buildVanillaCartographyWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!cartographyBackgroundTexture) {
      setNotice("지도 제작대 GUI 배경 텍스처 cartography_table.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("지도 제작대 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(cartographyBackgroundTexture, true, "지도 제작대");
  }

  async function buildVanillaLoomWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!loomBackgroundTexture) {
      setNotice("베틀 GUI 배경 텍스처 loom.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("베틀 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(loomBackgroundTexture, true, "베틀");
  }

  async function buildVanillaEnchantmentWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!enchantingBackgroundTexture) {
      setNotice("마법 부여대 GUI 텍스처 enchanting_table.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("마법 부여대 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(enchantingBackgroundTexture, true, "마법 부여대");
  }

  async function buildVanillaHopperWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!hopperBackgroundTexture) {
      setNotice("호퍼 GUI 배경 텍스처 hopper.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("호퍼 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(hopperBackgroundTexture, true, "호퍼");
  }

  async function buildVanillaBrewingWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!brewingBackgroundTexture) {
      setNotice("양조기 배경 텍스처 brewing_stand.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("양조기 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(brewingBackgroundTexture, true, "양조기");
  }

  async function buildVanillaSmithingWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!smithingBackgroundTexture) {
      setNotice("대장장이 작업대 배경 텍스처 smithing.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("대장장이 작업대 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(smithingBackgroundTexture, true, "대장장이 작업대");
  }

  async function buildVanillaAnvilWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!anvilBackgroundTexture) {
      setNotice("모루 배경 텍스처 anvil.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
      return;
    }
    setNotice("모루 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(anvilBackgroundTexture, true, "모루");
  }

  async function buildVanillaFurnaceWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const texture = furnaceBackgroundTextures[selectedFurnaceType];
    if (!texture) {
      setNotice("선택한 화로 GUI 텍스처를 찾지 못했습니다. furnace.png, blast_furnace.png 또는 smoker.png를 JAR/ZIP에서 확인해 주세요.");
      return;
    }
    setNotice("화로 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(texture, true, "화로");
  }

  async function buildVanillaCraftingWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!craftingTableTexture) { setNotice("작업대 배경 텍스처 crafting_table.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."); return; }
    setNotice("작업대 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(craftingTableTexture, true, "작업대");
  }

  async function buildVanillaCrafterWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!crafterBackgroundTexture) {
      setNotice("자동 제작기 GUI 배경 텍스처 crafter.png를 찾지 못했습니다. Minecraft 1.21 이상 JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("자동 제작기 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(crafterBackgroundTexture, true, "자동 제작기");
  }

  async function buildVanillaBookWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    if (!bookBackgroundTexture) {
      setNotice("책 GUI 배경 텍스처 book.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("책과 깃펜 / 작성된 책 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(bookBackgroundTexture, true, "책 UI");
  }

  async function buildVanillaCreativeInventoryWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const firstTexture = creativeTabItemsTexture ?? creativeTabSearchTexture ?? creativeTabInventoryTexture ?? creativeInventoryTextures[0];
    if (!firstTexture) {
      setNotice("크리에이티브 인벤토리 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("크리에이티브 인벤토리 텍스처 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(firstTexture, true, "크리에이티브 인벤토리");
  }

  async function buildVanillaAdvancementsWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const firstTexture = advancementTextures.find((texture) => texture.path.toLowerCase().endsWith("/gui/advancements/window.png")) ?? advancementTextures[0];
    if (!firstTexture) {
      setNotice("발전 과제 GUI 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("발전 과제 GUI 텍스처 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(firstTexture, true, "발전 과제");
  }

  async function buildVanillaPauseMenuWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const firstTexture = pauseMenuTextures.find((texture) => texture.path.toLowerCase().endsWith("/inworld_menu_background.png"))
      ?? pauseMenuTextures.find((texture) => texture.path.toLowerCase().endsWith("/inworld_menu_list_background.png"))
      ?? pauseMenuTextures[0];
    if (!firstTexture) {
      setNotice("일시 정지 메뉴 GUI 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("일시 정지 메뉴 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(firstTexture, true, "일시 정지 메뉴");
  }

  async function buildVanillaTitleScreenWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const firstTexture = titleScreenTextures.find((texture) => texture.path.toLowerCase().endsWith("/minecraft.png"))
      ?? titleScreenTextures.find((texture) => /panorama_0\\.png$/.test(texture.path.toLowerCase()))
      ?? titleScreenTextures[0];
    if (!firstTexture) {
      setNotice("타이틀 화면 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("타이틀 화면 GUI 편집기를 준비하고 있습니다...");
    await openVanillaHudTextureEditor(firstTexture, true, "타이틀 화면");
  }

  async function buildVanillaSettingsMenuWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    const firstTexture = settingsMenuTextures.find((texture) => texture.path.toLowerCase().endsWith("/options_background.png"))
      ?? settingsMenuTextures.find((texture) => texture.path.toLowerCase().endsWith("/menu_background.png"))
      ?? settingsMenuTextures.find((texture) => texture.path.toLowerCase().endsWith("/menu_list_background.png"))
      ?? settingsMenuTextures[0];
    if (!firstTexture) {
      setNotice("설정 메뉴 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 불러와 주세요.");
      return;
    }
    setNotice("게임 설정 GUI 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(firstTexture, true, "설정 메뉴");
  }

  async function buildVanillaChestWorkbench() {
    if (vanillaWorkbenchActiveRef.current) return;
    let size = selectedChestSize;
    let texture = chestBackgroundTextures[size];
    if (!texture) {
      const fallbackSize = size === "single" ? "double" : "single";
      const fallbackTexture = chestBackgroundTextures[fallbackSize];
      if (!fallbackTexture) {
        setNotice("상자 배경 텍스처 generic_27.png 또는 generic_54.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요.");
        return;
      }
      size = fallbackSize;
      texture = fallbackTexture;
      setSelectedChestSize(fallbackSize);
    }
    setNotice(size === "single" ? "일반 상자 편집 화면을 준비하고 있습니다..." : "큰 상자 편집 화면을 준비하고 있습니다...");
    await openVanillaHudTextureEditor(texture, true, "상자");
  }

  async function buildInventorySlotBaseDataUrl(slot: InventoryPreviewSlot): Promise<string> {
    const canvas = document.createElement("canvas");
    canvas.width = 18;
    canvas.height = 18;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("슬롯 미리보기 캔버스를 만들지 못했습니다.");
    context.imageSmoothingEnabled = false;

    if (inventorySlotTexture) {
      const slotImage = new Image();
      await new Promise<void>((resolve, reject) => {
        slotImage.onload = () => resolve();
        slotImage.onerror = () => reject(new Error("공통 슬롯 텍스처를 불러오지 못했습니다."));
        slotImage.src = inventorySlotTexture.dataUrl;
      });
      context.drawImage(slotImage, 0, 0, 18, 18);
    } else {
      const gradient = context.createLinearGradient(0, 0, 18, 18);
      gradient.addColorStop(0, "#858585");
      gradient.addColorStop(1, "#626262");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 18, 18);
      context.strokeStyle = "#414141";
      context.lineWidth = 2;
      context.strokeRect(1, 1, 16, 16);
      context.strokeStyle = "#bdbdbd";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(2, 16);
      context.lineTo(2, 2);
      context.lineTo(16, 2);
      context.stroke();
    }

    const armorTexture = slot.armor ? inventoryArmorSlotTextures[slot.armor] : undefined;
    if (armorTexture) {
      const armorImage = new Image();
      await new Promise<void>((resolve, reject) => {
        armorImage.onload = () => resolve();
        armorImage.onerror = () => reject(new Error("방어구 빈 슬롯 아이콘을 불러오지 못했습니다."));
        armorImage.src = armorTexture.dataUrl;
      });
      context.drawImage(armorImage, 1, 1, 16, 16);
    }

    return canvas.toDataURL("image/png");
  }

  function handleInventorySlotClick(slot: InventoryPreviewSlot, page: "인벤토리" | "상자" | "작업대" | "화로" | "모루" | "대장장이 작업대" | "양조기" | "호퍼" | "마법 부여대" | "베틀" | "지도 제작대" | "숫돌" | "돌절단기" | "신호기" | "주민 거래" | "말 인벤토리" | "자동 제작기" = "인벤토리") {
    void openVanillaInventorySlotEditor(slot, page);
  }

  async function openVanillaInventorySlotEditor(slot: InventoryPreviewSlot, page: "인벤토리" | "상자" | "작업대" | "화로" | "모루" | "대장장이 작업대" | "양조기" | "호퍼" | "마법 부여대" | "베틀" | "지도 제작대" | "숫돌" | "돌절단기" | "신호기" | "주민 거래" | "말 인벤토리" | "자동 제작기" = "인벤토리") {
    const virtualPath = `mgui-inventory-slot:${slot.id}`;
    if (vanillaWorkbenchActiveRef.current && selectedWorkbenchTexturePath === virtualPath) return;

    try {
      const baseDataUrl = await buildInventorySlotBaseDataUrl(slot);
      let artwork = inventorySlotArtwork[slot.id];
      if (!artwork) {
        const blank = document.createElement("canvas");
        blank.width = 18;
        blank.height = 18;
        artwork = blank.toDataURL("image/png");
      }
      const virtualTexture: ImportedTexture = {
        id: `inventory-slot-${slot.id}`,
        name: slot.id,
        path: virtualPath,
        category: "인벤토리 슬롯",
        displayName: slot.title,
        searchText: slot.title.toLocaleLowerCase(),
        width: 18,
        height: 18,
        dataUrl: artwork,
      };
      await openVanillaHudTextureEditor(virtualTexture, false, page, baseDataUrl, true);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setNotice(`개별 슬롯 편집 화면을 열지 못했습니다: ${detail}`);
    }
  }

  function syncVanillaWorkbenchTextures() {
    const regions = vanillaWorkbenchRegionsRef.current;
    if (!vanillaWorkbenchActiveRef.current || regions.length === 0) return;
    const { width, height } = sizeRef.current;
    const mergedCanvas = document.createElement("canvas");
    mergedCanvas.width = width;
    mergedCanvas.height = height;
    const mergedContext = mergedCanvas.getContext("2d");
    if (!mergedContext) return;
    mergedContext.imageSmoothingEnabled = false;

    // 인벤토리 원본/슬롯 기본 모양은 보호 레이어로 유지하고,
    // 오른쪽 미리보기에는 사용자가 그린 오버레이 레이어만 별도로 전달합니다.
    const isInventorySlotArtwork = regions.every((region) => region.texturePath.startsWith("mgui-inventory-slot:"));
    const isInventoryBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-inventory-background:"));
    const isChestBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-chest-background:"));
    const isCraftingBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-crafting-background:"));
    const isFurnaceBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-furnace-background:"));
    const isAnvilBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-anvil-background:"));
    const isSmithingBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-smithing-background:"));
    const isBrewingBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-brewing-background:"));
    const isHopperBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-hopper-background:"));
    const isEnchantingBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-enchanting-background:"));
    const isLoomBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-loom-background:"));
    const isCartographyBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-cartography-background:"));
    const isGrindstoneBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-grindstone-background:"));
    const isStonecutterBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-stonecutter-background:"));
    const isBeaconBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-beacon-background:"));
    const isVillagerBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-villager-background:"));
    const isHorseBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-horse-background:"));
    const isCrafterBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-crafter-background:"));
    const isBookBackgroundArtwork = regions.every((region) => region.texturePath.startsWith("mgui-book-background:"));
    for (const layer of layersRef.current) {
      if (!layer.visible || ((isInventorySlotArtwork || isInventoryBackgroundArtwork || isChestBackgroundArtwork || isCraftingBackgroundArtwork || isFurnaceBackgroundArtwork || isAnvilBackgroundArtwork || isSmithingBackgroundArtwork || isBrewingBackgroundArtwork || isHopperBackgroundArtwork || isEnchantingBackgroundArtwork || isLoomBackgroundArtwork || isCartographyBackgroundArtwork || isGrindstoneBackgroundArtwork || isStonecutterBackgroundArtwork || isBeaconBackgroundArtwork || isVillagerBackgroundArtwork || isHorseBackgroundArtwork || isCrafterBackgroundArtwork || isBookBackgroundArtwork) && layer.id === 1)) continue;
      const source = layerCanvasesRef.current.get(layer.id);
      if (!source) continue;
      mergedContext.save();
      mergedContext.globalAlpha = Math.max(0, Math.min(100, layer.opacity ?? 100)) / 100;
      mergedContext.drawImage(source, 0, 0);
      mergedContext.restore();
    }

    const updates = new Map<string, { dataUrl: string; width: number; height: number }>();
    for (const region of regions) {
      const crop = document.createElement("canvas");
      crop.width = region.sourceWidth;
      crop.height = region.sourceHeight;
      const cropContext = crop.getContext("2d");
      if (!cropContext) continue;
      cropContext.imageSmoothingEnabled = false;
      cropContext.drawImage(
        mergedCanvas,
        region.x, region.y, region.drawWidth, region.drawHeight,
        0, 0, region.sourceWidth, region.sourceHeight,
      );
      updates.set(region.texturePath, { dataUrl: crop.toDataURL("image/png"), width: region.sourceWidth, height: region.sourceHeight });
    }

    const inventorySlotUpdates = new Map<string, string>();
    let inventoryBackgroundUpdate: string | null = null;
    const chestBackgroundUpdates = new Map<string, string>();
    let craftingBackgroundUpdate: string | null = null;
    const furnaceBackgroundUpdates = new Map<string, string>();
    let anvilBackgroundUpdate: string | null = null;
    let smithingBackgroundUpdate: string | null = null;
    let brewingBackgroundUpdate: string | null = null;
    let hopperBackgroundUpdate: string | null = null;
    let enchantingBackgroundUpdate: string | null = null;
    let loomBackgroundUpdate: string | null = null;
    let cartographyBackgroundUpdate: string | null = null;
    let grindstoneBackgroundUpdate: string | null = null;
    let stonecutterBackgroundUpdate: string | null = null;
    let beaconBackgroundUpdate: string | null = null;
    let villagerBackgroundUpdate: string | null = null;
    let horseBackgroundUpdate: string | null = null;
    let crafterBackgroundUpdate: string | null = null;
    let bookBackgroundUpdate: string | null = null;
    for (const [path, update] of updates) {
      if (path.startsWith("mgui-inventory-slot:")) {
        inventorySlotUpdates.set(path.slice("mgui-inventory-slot:".length), update.dataUrl);
      } else if (path.startsWith("mgui-inventory-background:")) {
        inventoryBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-chest-background:")) {
        chestBackgroundUpdates.set(path.slice("mgui-chest-background:".length), update.dataUrl);
      } else if (path.startsWith("mgui-crafting-background:")) {
        craftingBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-furnace-background:")) {
        furnaceBackgroundUpdates.set(path.slice("mgui-furnace-background:".length), update.dataUrl);
      } else if (path.startsWith("mgui-anvil-background:")) {
        anvilBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-smithing-background:")) {
        smithingBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-brewing-background:")) {
        brewingBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-hopper-background:")) {
        hopperBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-enchanting-background:")) {
        enchantingBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-loom-background:")) {
        loomBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-cartography-background:")) {
        cartographyBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-grindstone-background:")) {
        grindstoneBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-stonecutter-background:")) {
        stonecutterBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-beacon-background:")) {
        beaconBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-villager-background:")) {
        villagerBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-horse-background:")) {
        horseBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-crafter-background:")) {
        crafterBackgroundUpdate = update.dataUrl;
      } else if (path.startsWith("mgui-book-background:")) {
        bookBackgroundUpdate = update.dataUrl;
      }
    }
    if (inventoryBackgroundUpdate) setInventoryBackgroundArtwork(inventoryBackgroundUpdate);
    if (anvilBackgroundUpdate) setAnvilBackgroundArtwork(anvilBackgroundUpdate);
    if (smithingBackgroundUpdate) setSmithingBackgroundArtwork(smithingBackgroundUpdate);
    if (brewingBackgroundUpdate) setBrewingBackgroundArtwork(brewingBackgroundUpdate);
    if (hopperBackgroundUpdate) setHopperBackgroundArtwork(hopperBackgroundUpdate);
    if (enchantingBackgroundUpdate) setEnchantingBackgroundArtwork(enchantingBackgroundUpdate);
    if (loomBackgroundUpdate) setLoomBackgroundArtwork(loomBackgroundUpdate);
    if (cartographyBackgroundUpdate) setCartographyBackgroundArtwork(cartographyBackgroundUpdate);
    if (grindstoneBackgroundUpdate) setGrindstoneBackgroundArtwork(grindstoneBackgroundUpdate);
    if (stonecutterBackgroundUpdate) setStonecutterBackgroundArtwork(stonecutterBackgroundUpdate);
    if (beaconBackgroundUpdate) setBeaconBackgroundArtwork(beaconBackgroundUpdate);
    if (villagerBackgroundUpdate) setVillagerBackgroundArtwork(villagerBackgroundUpdate);
    if (horseBackgroundUpdate) setHorseBackgroundArtwork(horseBackgroundUpdate);
    if (crafterBackgroundUpdate) setCrafterBackgroundArtwork(crafterBackgroundUpdate);
    if (bookBackgroundUpdate) setBookBackgroundArtwork(bookBackgroundUpdate);
    if (craftingBackgroundUpdate) setCraftingBackgroundArtwork(craftingBackgroundUpdate);
    if (furnaceBackgroundUpdates.size > 0) {
      setFurnaceBackgroundArtwork((current) => {
        const next = { ...current };
        for (const [path, dataUrl] of furnaceBackgroundUpdates) next[path] = dataUrl;
        return next;
      });
    }
    if (chestBackgroundUpdates.size > 0) {
      setChestBackgroundArtwork((current) => {
        const next = { ...current };
        for (const [path, dataUrl] of chestBackgroundUpdates) next[path] = dataUrl;
        return next;
      });
    }
    if (inventorySlotUpdates.size > 0) {
      setInventorySlotArtwork((current) => {
        const next = { ...current };
        for (const [slotId, dataUrl] of inventorySlotUpdates) next[slotId] = dataUrl;
        return next;
      });
    }

    setImportedTextures((current) => current.map((texture) => {
      const update = updates.get(texture.path);
      return update ? { ...texture, dataUrl: update.dataUrl, width: update.width, height: update.height } : texture;
    }));
  }

  function leaveVanillaWorkbench(keepLibraryOpen = false) {
    if (vanillaWorkbenchActiveRef.current) {
      syncVanillaWorkbenchTextures();
      vanillaWorkbenchActiveRef.current = false;
      setVanillaWorkbenchActive(false);
      const backup = vanillaWorkbenchBackupRef.current;
      vanillaWorkbenchBackupRef.current = null;
      vanillaWorkbenchRegionsRef.current = [];
      setVanillaWorkbenchRegions([]);
      if (backup) {
        historyRef.current = [backup];
        historyIndexRef.current = 0;
        restoreHistory(0);
      }
    }
    setShowVanillaLibrary(keepLibraryOpen);
    setSelectedTexturePath(null);
  }

  useEffect(() => {
    if (mode !== "vanilla" || !showVanillaLibrary || vanillaLibraryTextures.length === 0 || vanillaWorkbenchActiveRef.current) return;
    if (selectedVanillaPage === "HUD") void buildVanillaHudWorkbench();
    if (selectedVanillaPage === "인벤토리") void buildVanillaInventoryWorkbench();
    if (selectedVanillaPage === "상자") void buildVanillaChestWorkbench();
    if (selectedVanillaPage === "작업대") void buildVanillaCraftingWorkbench();
    if (selectedVanillaPage === "자동 제작기") void buildVanillaCrafterWorkbench();
    if (selectedVanillaPage === "책 UI") void buildVanillaBookWorkbench();
    if (selectedVanillaPage === "크리에이티브 인벤토리") void buildVanillaCreativeInventoryWorkbench();
    if (selectedVanillaPage === "발전 과제") void buildVanillaAdvancementsWorkbench();
    if (selectedVanillaPage === "일시 정지 메뉴") void buildVanillaPauseMenuWorkbench();
    if (selectedVanillaPage === "타이틀 화면") void buildVanillaTitleScreenWorkbench();
    if (selectedVanillaPage === "설정 메뉴") void buildVanillaSettingsMenuWorkbench();
    if (selectedVanillaPage === "화로") void buildVanillaFurnaceWorkbench();
    if (selectedVanillaPage === "모루") void buildVanillaAnvilWorkbench();
    if (selectedVanillaPage === "대장장이 작업대") void buildVanillaSmithingWorkbench();
    if (selectedVanillaPage === "양조기") void buildVanillaBrewingWorkbench();
    if (selectedVanillaPage === "호퍼") void buildVanillaHopperWorkbench();
    if (selectedVanillaPage === "발사기·공급기") void buildVanillaDispenserWorkbench();
    if (selectedVanillaPage === "마법 부여대") void buildVanillaEnchantmentWorkbench();
    if (selectedVanillaPage === "베틀") void buildVanillaLoomWorkbench();
    if (selectedVanillaPage === "지도 제작대") void buildVanillaCartographyWorkbench();
    if (selectedVanillaPage === "숫돌") void buildVanillaGrindstoneWorkbench();
    if (selectedVanillaPage === "돌절단기") void buildVanillaStonecutterWorkbench();
    if (selectedVanillaPage === "신호기") void buildVanillaBeaconWorkbench();
    if (selectedVanillaPage === "주민 거래") void buildVanillaVillagerWorkbench();
    if (selectedVanillaPage === "말 인벤토리") void buildVanillaHorseWorkbench();
    if (selectedVanillaPage === "위젯") void buildVanillaWidgetWorkbench();
    // Each page workbench opens only when that GUI page is selected or its source textures are imported.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, showVanillaLibrary, selectedVanillaPage, vanillaLibraryTextures]);

  useEffect(() => {
    if (!vanillaWorkbenchActive || !vanillaWorkbenchActiveRef.current) return;
    syncVanillaWorkbenchTextures();
    // Pixel edits create a history snapshot; layer changes also refresh the side preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vanillaWorkbenchActive, historyVersion, layers]);

  useEffect(() => {
    if (!vanillaWorkbenchActive || !isVanillaWorkbench) return;
    window.requestAnimationFrame(() => fitVanillaHudTextureToView());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vanillaWorkbenchActive, isVanillaWorkbench, canvasWidth, canvasHeight, selectedWorkbenchTexturePath]);

  const canvasOverlayGeometry = (() => {
    const canvas = canvasRef.current;
    const stage = canvas?.parentElement;
    if (!canvas || !stage) {
      return { left: 0, top: 0, scaleX: canvasScale, scaleY: canvasScale };
    }
    const canvasBounds = canvas.getBoundingClientRect();
    const stageBounds = stage.getBoundingClientRect();
    const scaleX = canvasBounds.width / canvasWidth;
    const scaleY = canvasBounds.height / canvasHeight;
    if (canvasBounds.width <= 0 || canvasBounds.height <= 0 || !Number.isFinite(scaleX) || !Number.isFinite(scaleY)) {
      return { left: 0, top: 0, scaleX: canvasScale, scaleY: canvasScale };
    }
    return {
      left: canvasBounds.left - stageBounds.left,
      top: canvasBounds.top - stageBounds.top,
      scaleX,
      scaleY,
    };
  })();
  const isPointerOverSelection = Boolean(
    hoverPoint && selectionRect
    && hoverPoint.x >= selectionRect.x
    && hoverPoint.y >= selectionRect.y
    && hoverPoint.x < selectionRect.x + selectionRect.width
    && hoverPoint.y < selectionRect.y + selectionRect.height,
  );
  const selectionHandleCursor: Record<SelectionResizeHandle, string> = {
    nw: "nwse-resize", n: "ns-resize", ne: "nesw-resize", e: "ew-resize",
    se: "nwse-resize", s: "ns-resize", sw: "nesw-resize", w: "ew-resize",
  };
  const checkerboard = "conic-gradient(#c4c4c4 25%, #eeeeee 0 50%, #c4c4c4 0 75%, #eeeeee 0)";
  // 바닐라 GUI 이미지는 낮은 배율에서 큰 격자선이 원본을 타일처럼 가리지 않도록 합니다.
  // 픽셀 경계를 구분할 수 있는 800% 이상에서만 1px 격자를 표시합니다.
  const shouldDrawPixelGrid = showGrid && (!isVanillaWorkbench || zoom >= 800);
  const gridStep = canvasScale;
  const gridBackground = shouldDrawPixelGrid
    ? `linear-gradient(to right, rgba(0,0,0,.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,.22) 1px, transparent 1px), ${checkerboard}`
    : checkerboard;
  const gridBackgroundSize = shouldDrawPixelGrid
    ? `${gridStep}px ${gridStep}px, ${gridStep}px ${gridStep}px, 32px 32px`
    : "32px 32px";

  saveProjectActionRef.current = saveMguiProject;

  return (
    <main className="studio">
      <input
        ref={projectInputRef}
        type="file"
        accept=".mgui,application/json"
        aria-label="MGUI 프로젝트 파일 열기"
        onChange={handleProjectFileChange}
        style={{ display: "none" }}
      />
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">M</div>
          <div>
            <div className="brand-name">MGUI STUDIO</div>
            <div className="brand-subtitle">MINECRAFT GUI CREATOR</div>
          </div>
        </div>
        <div className="project-name"><span className="status-dot" />{projectName} {!saved && <span className="unsaved">*</span>}</div>
        <div className="top-actions">
          <button type="button" onClick={saveMguiProject} title="캔버스, 레이어, GUI 텍스처와 편집 설정을 .mgui 프로젝트로 저장">프로젝트 저장</button>
          <button type="button" onClick={() => projectInputRef.current?.click()} title="저장한 .mgui 프로젝트 열기">프로젝트 열기</button>
          <button onClick={isVanillaWorkbench ? () => { syncVanillaWorkbenchTextures(); setNotice(`${isSettingsMenuWorkbench ? "설정 메뉴" : isTitleScreenWorkbench ? "타이틀 화면" : isPauseMenuWorkbench ? "일시 정지 메뉴" : isAdvancementsWorkbench ? "발전 과제" : isCreativeInventoryWorkbench ? "크리에이티브 인벤토리" : isBookWorkbench ? "책 GUI" : isCrafterWorkbench ? "자동 제작기" : isHudWorkbench ? "HUD" : "인벤토리"} 텍스처를 미리보기 데이터에 반영했습니다.`); } : downloadPng}>{isVanillaWorkbench ? "미리보기 갱신" : "PNG 저장"}</button>
          <button onClick={undo} disabled={!canUndo}>실행 취소</button>
          <button onClick={redo} disabled={!canRedo}>다시 실행</button>
          {!isVanillaWorkbench && <button onClick={() => window.alert("인게임 미리보기는 다음 개발 단계에서 연결할게요.")}>미리보기</button>}
          <button className="primary-button" onClick={() => window.alert("리소스팩 및 플러그인 내보내기는 다음 개발 단계에서 구현할게요.")}>내보내기</button>
        </div>
      </header>

      <nav className="modebar">
        <button className={mode === "vanilla" ? "mode active" : "mode"} onClick={() => changeMode("vanilla")}>◈ 바닐라 UI 편집기</button>
        <button className={mode === "custom" ? "mode active" : "mode"} onClick={() => changeMode("custom")}>▦ 서버 커스텀 GUI</button>
        <div className="mode-description">{mode === "vanilla" ? "Minecraft 기본 인터페이스 텍스처 편집" : "서버 전용 커스텀 인벤토리 GUI 제작"}</div>
      </nav>

      <div className="workspace" style={isVanillaWorkbench ? { display: "flex", flexDirection: "row", alignItems: "stretch", minWidth: 0, minHeight: 0, overflow: "hidden" } : undefined}>
        <aside className="left-panel" style={isVanillaWorkbench ? { flex: "0 0 190px", width: 190, minWidth: 190, maxWidth: 190, minHeight: 0, overflow: "hidden" } : undefined}>
          <div className="panel-heading"><span>프로젝트 탐색기</span><span className="muted">•••</span></div>
          <div className="side-tabs">
            {["탐색기", "에셋", "기록"].map((tab) => (
              <button key={tab} className={activeTab === tab ? "side-tab selected" : "side-tab"} onClick={() => setActiveTab(tab)}>{tab}</button>
            ))}
          </div>

          {activeTab === "탐색기" ? (
            showVanillaLibrary && mode === "vanilla" ? (
              <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, overflow: "hidden" }}>
                <div style={{ padding: "8px 9px", borderBottom: "1px solid #343843", display: "flex", alignItems: "center", gap: 7 }}>
                  <button type="button" onClick={() => leaveVanillaWorkbench(false)} title="프로젝트 탐색기로 돌아가기" style={{ padding: "5px 7px", border: "1px solid #414653", borderRadius: 4, background: "#252a34", color: "#c5cbd6", fontSize: 10 }}>← 뒤로</button>
                  <strong style={{ color: "#d7dce7", fontSize: 11 }}>바닐라 GUI 화면</strong>
                </div>
                {explorerImportControls}
                <div style={{ padding: 8, borderBottom: "1px solid #343843", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                  GUI 화면을 선택하면 해당 화면에 필요한 편집 작업 공간이 열립니다.
                  {importedArchiveName
                    ? <div style={{ marginTop: 3, color: "#aeb6c5", overflowWrap: "anywhere" }}>연결된 소스: {importedArchiveName} · 바닐라 텍스처 {vanillaLibraryTextures.length}개</div>
                    : <div style={{ marginTop: 3 }}>위의 파일 불러오기로 등록한 Minecraft 텍스처를 자동으로 사용합니다.</div>}
                </div>
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 7 }}>
                  <div style={{ margin: "2px 3px 7px", color: "#8992a3", fontSize: 9, fontWeight: 700 }}>GUI 화면 선택</div>
                  {vanillaPageCounts.map(({ page, count }) => (
                    <button
                      key={page}
                      type="button"
                      aria-pressed={selectedVanillaPage === page}
                      onClick={() => {
                        if (vanillaWorkbenchActiveRef.current && page !== selectedVanillaPage) leaveVanillaWorkbench(false);
                        setSelectedVanillaPage(page);
                        setSelected(page);
                        setShowVanillaLibrary(true);
                      }}
                      style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4, padding: "8px 9px", border: selectedVanillaPage === page ? "1px solid #9273f2" : "1px solid transparent", borderRadius: 4, background: selectedVanillaPage === page ? "#39304f" : "#20242d", color: selectedVanillaPage === page ? "#e1d7ff" : "#c5cbd6", textAlign: "left", cursor: "pointer", fontSize: 10 }}
                    >
                      <span>{page}</span>
                      <span style={{ color: selectedVanillaPage === page ? "#d7caff" : "#8992a3", fontSize: 9 }}>{count}개</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="tree-section">
                <div className="tree-title">▾ 프로젝트</div>
                {explorerImportControls}
                <div className="tree-folder">▾ {mode === "vanilla" ? "Vanilla UI" : "Custom GUI"}</div>
                {mode === "vanilla" && (
                  <button type="button" onClick={() => { if (vanillaWorkbenchActiveRef.current) leaveVanillaWorkbench(false); setSelectedVanillaPage("HUD"); setSelected("HUD"); setShowVanillaLibrary(true); }} style={{ width: "100%", margin: "3px 0 7px", padding: "7px 8px", border: "1px solid #66509b", borderRadius: 4, background: "#39304f", color: "#d7caff", textAlign: "left", fontSize: 10 }}>
                    ▦ 바닐라 GUI 작업 공간 ({vanillaLibraryTextures.length})
                  </button>
                )}
                {items.map((item) => (
                  <button key={item} className={selected === item ? "tree-item chosen" : "tree-item"} onClick={() => {
                    if (vanillaWorkbenchActiveRef.current) leaveVanillaWorkbench(false);
                    setSelected(item);
                    if (mode === "vanilla") {
                      setSelectedVanillaPage(item);
                      setShowVanillaLibrary(true);
                    }
                  }}>
                    <span className="tree-file-icon">▧</span>{item}
                  </button>
                ))}
                <div className="tree-folder collapsed">▸ Assets</div>
                <div className="tree-folder collapsed">▸ Fonts</div>
              </div>
            )
          ) : activeTab === "에셋" ? (
            <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, overflow: "hidden" }}>
              <div title={importedArchiveSourcePath} style={{ padding: "10px 10px 8px", borderBottom: "1px solid #343843", color: "#aeb6c5", fontSize: 10, lineHeight: 1.6 }}>
                {importedArchiveName ? <><strong style={{ display: "block", color: "#d7dce7", overflowWrap: "anywhere" }}>{importedArchiveName}</strong><span>{importedArchiveKind} · GUI 텍스처 {importedTextures.length}개</span></> : <span>마인크래프트 JAR 또는 리소스팩 ZIP을 불러오면 GUI 이미지가 여기에 표시됩니다.</span>}
              </div>

              {importedTextures.length > 0 ? <>
                <div style={{ padding: 8, borderBottom: "1px solid #343843", display: "grid", gap: 7 }}>
                  <input
                    type="search"
                    aria-label="한글 또는 영어로 GUI 텍스처 검색"
                    placeholder="텍스처 검색 (한글 / English)"
                    value={textureSearch}
                    onChange={(event) => { setTextureSearch(event.target.value); setTextureListLimit(INITIAL_TEXTURE_LIST_LIMIT); }}
                    style={{ width: "100%", minWidth: 0, padding: 7, border: "1px solid #414653", borderRadius: 4, background: "#191c23", color: "#c5cbd6", fontSize: 11 }}
                  />
                  <select aria-label="GUI 텍스처 분류 필터" value={textureCategoryFilter} onChange={(event) => { setTextureCategoryFilter(event.target.value); setTextureListLimit(INITIAL_TEXTURE_LIST_LIMIT); }} style={{ width: "100%", padding: 7, border: "1px solid #414653", borderRadius: 4, background: "#191c23", color: "#c5cbd6", fontSize: 11 }}>
                    <option value="전체">전체 분류 ({importedTextures.length})</option>
                    {importedCategories.map((category) => <option key={category} value={category}>{category} ({importedTextures.filter((texture) => texture.category === category).length})</option>)}
                  </select>
                  <div style={{ color: "#8992a3", fontSize: 9 }}>검색 결과 {visibleImportedTextures.length}개 · 현재 {displayedImportedTextures.length}개 표시 · 영어 파일명과 한글 이름 모두 검색 가능</div>
                </div>
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 6 }}>
                  {displayedImportedTextures.map((texture) => (
                    <button key={texture.id} type="button" title={`${texture.displayName}\n${texture.path}\n${texture.width} × ${texture.height}px`} onClick={() => { if (vanillaWorkbenchActiveRef.current) void openVanillaHudTextureEditor(texture); else void loadImportedTexture(texture); }} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minWidth: 0, padding: 6, marginBottom: 5, border: selectedTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #3b414e", borderRadius: 4, background: selectedTexturePath === texture.path ? "#39304f" : "#191c23", color: "#c5cbd6", textAlign: "left" }}>
                      <img src={texture.dataUrl} alt={texture.displayName} loading="lazy" style={{ width: 42, height: 42, flex: "0 0 42px", objectFit: "contain", imageRendering: "pixelated", background: "#30343f", borderRadius: 2 }} />
                      <span style={{ display: "block", flex: 1, minWidth: 0, overflow: "hidden" }}>
                        <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 10 }}>{texture.displayName}</strong>
                        <span style={{ display: "block", marginTop: 3, color: "#8992a3", fontSize: 9 }}>{texture.category} · {texture.width}×{texture.height}px</span>
                      </span>
                    </button>
                  ))}
                  {visibleImportedTextures.length === 0 && <div className="empty-panel">검색 결과가 없습니다. 한글 이름 또는 원본 영어 파일명으로 검색해 보세요.</div>}
                  {displayedImportedTextures.length < visibleImportedTextures.length && (
                    <button type="button" onClick={() => setTextureListLimit((current) => Math.min(current + INITIAL_TEXTURE_LIST_LIMIT, visibleImportedTextures.length))} style={{ width: "100%", padding: "8px 6px", marginTop: 5, border: "1px solid #66509b", borderRadius: 4, background: "#302941", color: "#d7caff", fontSize: 10, cursor: "pointer" }}>
                      더 불러오기 · {displayedImportedTextures.length}/{visibleImportedTextures.length}
                    </button>
                  )}
                </div>
              </> : <div className="empty-panel">PNG 텍스처를 불러오면 자동 분류된 이미지 목록이 여기에 표시됩니다.</div>}
            </div>
          ) : <div className="empty-panel">실행 취소 기록 {historyRef.current.length}/51</div>}

          <div className="left-footer"><div>프로젝트 상태</div><span className="footer-status">● 로컬 작업 공간</span></div>
        </aside>

        <section className="editor" style={isVanillaWorkbench ? { flex: "1 1 0", width: 0, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" } : undefined}>
          {showVanillaLibrary && mode === "vanilla" && selectedVanillaPage === "HUD" && !vanillaWorkbenchActive ? (
            <div style={{ display: "grid", placeItems: "center", flex: "1 1 0", minWidth: 0, minHeight: 0, padding: 28, background: "#20232b", color: "#d7dce7", textAlign: "center" }}>
              <div style={{ maxWidth: 460, display: "grid", gap: 10 }}>
                <strong style={{ fontSize: 15 }}>HUD 텍스처가 연결되지 않았습니다.</strong>
                <span style={{ color: "#a8b0be", fontSize: 12, lineHeight: 1.7 }}>HUD 편집 작업 공간에는 별도의 불러오기 버튼을 두지 않습니다. 앱의 공용 에셋에 등록된 Minecraft 기본 텍스처를 연결해 한 캔버스에서 함께 편집합니다.</span>
                <button type="button" onClick={() => leaveVanillaWorkbench(false)} style={{ justifySelf: "center", padding: "8px 14px", border: "1px solid #66509b", borderRadius: 4, background: "#39304f", color: "#d7caff", fontSize: 11 }}>기존 편집 화면으로 돌아가기</button>
              </div>
            </div>
          ) : showVanillaLibrary && mode === "vanilla" && selectedVanillaPage !== "HUD" && !vanillaWorkbenchActive ? (
            <div style={{ display: "grid", placeItems: "center", flex: "1 1 0", minWidth: 0, minHeight: 0, padding: 28, background: "#20232b", color: "#d7dce7", textAlign: "center" }}>
              <div style={{ maxWidth: 500, display: "grid", gap: 10 }}>
                <strong style={{ fontSize: 15 }}>{selectedVanillaPage} 통합 편집 작업 공간</strong>
                <span style={{ color: "#a8b0be", fontSize: 12, lineHeight: 1.7 }}>{selectedVanillaPage === "인벤토리"
                    ? "현재 연결된 Minecraft 리소스에서 인벤토리 배경 텍스처(inventory.png)를 찾지 못했습니다. 올바른 버전의 JAR 또는 리소스팩 ZIP을 등록해 주세요."
                    : selectedVanillaPage === "상자"
                      ? "상자 배경 텍스처 generic_27.png 또는 generic_54.png를 찾지 못했습니다. JAR 또는 리소스팩 ZIP에 해당 파일이 있는지 확인해 주세요."
                      : selectedVanillaPage === "작업대"
                         ? "작업대 배경 텍스처 crafting_table.png를 찾지 못했습니다. JAR 또는 리소스팩 ZIP에 해당 파일이 있는지 확인해 주세요."
                         : selectedVanillaPage === "화로"
                            ? "화로 배경 텍스처 furnace.png, blast_furnace.png 또는 smoker.png를 찾지 못했습니다. JAR 또는 리소스팩 ZIP을 확인해 주세요."
                            : selectedVanillaPage === "모루"
                              ? "모루 배경 텍스처 anvil.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                              : selectedVanillaPage === "대장장이 작업대"
                              ? "대장장이 작업대 배경 텍스처 smithing.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                              : selectedVanillaPage === "양조기"
                                ? "양조기 배경 텍스처 brewing_stand.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                : selectedVanillaPage === "발사기·공급기"
                                ? "발사기(dispenser.png) 또는 공급기(dropper.png) 배경 텍스처를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                : selectedVanillaPage === "호퍼"
                                  ? "호퍼 GUI 배경 텍스처 hopper.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                  : selectedVanillaPage === "마법 부여대"
                                    ? "마법 부여대 GUI 배경 텍스처 enchanting_table.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                    : selectedVanillaPage === "베틀"
                                      ? "베틀 GUI 배경 텍스처 loom.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                      : selectedVanillaPage === "지도 제작대"
                                        ? "지도 제작대 GUI 배경 텍스처 cartography_table.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                        : selectedVanillaPage === "숫돌"
                                          ? "숫돌 GUI 배경 텍스처 grindstone.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                          : selectedVanillaPage === "돌절단기"
                                            ? "돌절단기 GUI 배경 텍스처 stonecutter.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                            : selectedVanillaPage === "신호기"
                                              ? "신호기 GUI 배경 텍스처 beacon.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                              : selectedVanillaPage === "주민 거래"
                                                ? "주민 거래 GUI 배경 텍스처 villager.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                                : selectedVanillaPage === "말 인벤토리"
                                                  ? "말 인벤토리 GUI 배경 텍스처 horse.png를 찾지 못했습니다. Minecraft JAR 또는 리소스팩 ZIP을 확인해 주세요."
                                                  : selectedVanillaPage === "위젯"
                                  ? "편집 가능한 위젯 텍스처를 찾지 못했습니다. widgets.png 또는 gui/sprites/widget 경로를 확인해 주세요."
                                  : "이 GUI 화면의 통합 편집 작업 공간은 다음 개발 단계에서 연결할 예정입니다."}</span>
                <button type="button" onClick={() => { setSelectedVanillaPage("HUD"); setSelected("HUD"); }} style={{ justifySelf: "center", padding: "8px 14px", border: "1px solid #66509b", borderRadius: 4, background: "#39304f", color: "#d7caff", fontSize: 11 }}>HUD 작업 공간으로 이동</button>
              </div>
            </div>
          ) : (
          <>
          <div className="document-tab"><span className="document-icon">▧</span>{isVanillaWorkbench ? `${selectedWorkbenchTexture?.displayName ?? (isHudWorkbench ? "HUD 스프라이트" : isChestWorkbench ? "상자 텍스처" : isCraftingWorkbench ? "작업대 텍스처" : isFurnaceWorkbench ? "화로 텍스처" : isAnvilWorkbench ? "모루 텍스처" : isSmithingWorkbench ? "대장장이 작업대 텍스처" : isBrewingWorkbench ? "양조기 텍스처" : isDispenserWorkbench ? "발사기·공급기 텍스처" : isHopperWorkbench ? "호퍼 텍스처" : isEnchantingWorkbench ? "마법 부여대 텍스처" : isLoomWorkbench ? "베틀 텍스처" : isCartographyWorkbench ? "지도 제작대 텍스처" : isGrindstoneWorkbench ? "숫돌 텍스처" : isStonecutterWorkbench ? "돌절단기 텍스처" : isBeaconWorkbench ? "신호기 텍스처" : isVillagerWorkbench ? "주민 거래 텍스처" : isHorseWorkbench ? "말 인벤토리 텍스처" : isCrafterWorkbench ? "자동 제작기 텍스처" : isBookWorkbench ? "책 GUI 텍스처" : isCreativeInventoryWorkbench ? "크리에이티브 인벤토리 텍스처" : isAdvancementsWorkbench ? "발전 과제 텍스처" : isPauseMenuWorkbench ? "일시 정지 메뉴 텍스처" : isTitleScreenWorkbench ? "타이틀 화면 텍스처" : isSettingsMenuWorkbench ? "설정 메뉴 텍스처" : isWidgetWorkbench ? "위젯" : selectedInventorySlotTitle || "인벤토리 텍스처")} 편집` : selected}<span className="tab-close">×</span></div>
          <div className="canvas-toolbar" style={{ overflowX: "auto", justifyContent: "flex-start" }}>
            <div className="tool-group">
              {toolItems.map(([id, label, shortcut]) => <button key={id} title={id === "select" ? "바깥 드래그: 선택 · 안쪽 드래그: 이동 · 테두리 조절점 드래그: 크기 변경 (V)" : `${label} (${shortcut})`} className={tool === id ? "tool active-tool" : "tool"} onClick={() => setTool(id)}>{label}</button>)}
            </div>
            <div className="canvas-options">
              {mode === "vanilla" && selectedTexturePath && !isVanillaWorkbench && <button type="button" className="import-button" onClick={returnToVanillaPreview} title="수정한 텍스처를 GUI 화면 미리보기에 반영">← GUI 미리보기</button>}
              <label className="grid-toggle"><input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} />격자</label>
              <button title="축소" onClick={() => applyZoom(zoomRef.current - getZoomStep(zoomRef.current))}>−</button>
              <span>{zoom.toLocaleString()}%</span>
              <button title="확대" onClick={() => applyZoom(zoomRef.current + getZoomStep(zoomRef.current))}>+</button>
              <button type="button" title="캔버스를 편집 영역 안에 맞춤 (Ctrl+0)" onClick={fitCanvasToView}>맞춤</button>
              <button type="button" title="원본 픽셀 크기로 표시 (Ctrl+1)" onClick={setCanvasToActualSize}>100%</button>
              <button onClick={clearActiveLayer}>레이어 지우기</button>
            </div>
          </div>

          <div className="canvas-area" style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}>
            <div className="canvas-caption" style={{ flex: "0 0 auto" }}><span>{isVanillaWorkbench ? `${selectedWorkbenchTexture?.displayName ?? (isCraftingWorkbench ? "작업대 텍스처" : isFurnaceWorkbench ? "화로 텍스처" : isAnvilWorkbench ? "모루 텍스처" : isSmithingWorkbench ? "대장장이 작업대 텍스처" : isBrewingWorkbench ? "양조기 텍스처" : isHopperWorkbench ? "호퍼 텍스처" : isEnchantingWorkbench ? "마법 부여대 텍스처" : isLoomWorkbench ? "베틀 텍스처" : isCartographyWorkbench ? "지도 제작대 텍스처" : isGrindstoneWorkbench ? "숫돌 텍스처" : isStonecutterWorkbench ? "돌절단기 텍스처" : isBeaconWorkbench ? "신호기 텍스처" : isVillagerWorkbench ? "주민 거래 텍스처" : isHorseWorkbench ? "말 인벤토리 텍스처" : isCrafterWorkbench ? "자동 제작기 텍스처" : isBookWorkbench ? "책 GUI 텍스처" : isCreativeInventoryWorkbench ? "크리에이티브 인벤토리 텍스처" : isAdvancementsWorkbench ? "발전 과제 텍스처" : isPauseMenuWorkbench ? "일시 정지 메뉴 텍스처" : isTitleScreenWorkbench ? "타이틀 화면 텍스처" : isSettingsMenuWorkbench ? "설정 메뉴 텍스처" : isWidgetWorkbench ? "위젯" : selectedInventorySlotTitle || "GUI 텍스처")} 개별 편집` : selected}</span><span>{canvasWidth} × {canvasHeight}px · {isVanillaWorkbench ? "1칸 = 원본 PNG 1픽셀 · 투명 배경" : "원본 픽셀 크기 유지"}</span></div>
            <div ref={canvasScrollRef} className="canvas-scroll" title="마우스 휠: 포인터 위치를 기준으로 확대·축소" style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, overflow: "auto" }} onWheel={handleCanvasWheel} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
              event.preventDefault();
              const droppedFiles = Array.from(event.dataTransfer.files) as File[];
              const droppedArchive = droppedFiles.find((file) => /\.(jar|zip)$/i.test(file.name));
              const droppedPng = droppedFiles.find((file) => file.type === "image/png" || file.name.toLowerCase().endsWith(".png"));
              if (isVanillaWorkbench) {
                setNotice("바닐라 GUI 작업 공간에는 파일을 직접 놓지 않습니다. 원본 리소스는 왼쪽 탐색기의 불러오기로 한 번만 등록해 주세요.");
              } else if (droppedArchive) void loadTextureArchive(droppedArchive, droppedArchive.name);
              else if (droppedPng) void loadPngFile(droppedPng);
              else setNotice("PNG, Minecraft JAR 또는 리소스팩 ZIP 파일을 끌어다 놓아 주세요.");
            }}>
              <div className="canvas-stage" style={{ position: "relative", width: `${canvasWidth * canvasScale}px`, height: `${canvasHeight * canvasScale}px`, flex: "0 0 auto" }}>
                <canvas ref={canvasRef} className="pixel-canvas" width={canvasWidth} height={canvasHeight} aria-label="픽셀 아트 편집 캔버스" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={finishPointerAction} onPointerCancel={cancelPointerAction} style={{
                  width: `${canvasWidth * canvasScale}px`,
                  height: `${canvasHeight * canvasScale}px`,
                  backgroundColor: "transparent",
                  backgroundImage: gridBackground,
                  backgroundSize: gridBackgroundSize,
                  backgroundRepeat: "repeat",
                  imageRendering: "pixelated",
                  touchAction: "none",
                  cursor: tool === "pencil" || tool === "eraser"
                    ? (isVanillaWorkbench ? "crosshair" : "none")
                    : tool === "select" && hoverSelectionHandle
                      ? selectionHandleCursor[hoverSelectionHandle]
                      : tool === "move" || (tool === "select" && isPointerOverSelection)
                        ? "move"
                        : "crosshair",
                  outline: "1px solid #777f8e",
                }} onPointerLeave={() => {
                  if (!isDrawingRef.current && !isSelectingRef.current && !isMovingRef.current && !selectionResizePreviewRef.current) {
                    pendingHoverUpdateRef.current = null;
                    if (hoverUpdateFrameRef.current !== null) {
                      window.cancelAnimationFrame(hoverUpdateFrameRef.current);
                      hoverUpdateFrameRef.current = null;
                    }
                    setHoverPoint(null);
                    if (brushPreviewRef.current) brushPreviewRef.current.style.display = "none";
                    setHoverSelectionHandle(null);
                  }
                }} />
                {tool === "select" && selectionRect && ([
                  { id: "nw", x: selectionRect.x, y: selectionRect.y },
                  { id: "n", x: selectionRect.x + selectionRect.width / 2, y: selectionRect.y },
                  { id: "ne", x: selectionRect.x + selectionRect.width, y: selectionRect.y },
                  { id: "e", x: selectionRect.x + selectionRect.width, y: selectionRect.y + selectionRect.height / 2 },
                  { id: "se", x: selectionRect.x + selectionRect.width, y: selectionRect.y + selectionRect.height },
                  { id: "s", x: selectionRect.x + selectionRect.width / 2, y: selectionRect.y + selectionRect.height },
                  { id: "sw", x: selectionRect.x, y: selectionRect.y + selectionRect.height },
                  { id: "w", x: selectionRect.x, y: selectionRect.y + selectionRect.height / 2 },
                ] as Array<{ id: SelectionResizeHandle; x: number; y: number }>).map((handle) => <div key={handle.id} aria-hidden="true" style={{
                  position: "absolute",
                  left: `${canvasOverlayGeometry.left + handle.x * canvasOverlayGeometry.scaleX}px`,
                  top: `${canvasOverlayGeometry.top + handle.y * canvasOverlayGeometry.scaleY}px`,
                  width: 8,
                  height: 8,
                  transform: "translate(-50%, -50%)",
                  boxSizing: "border-box",
                  background: "#ffffff",
                  border: "1px solid #6f55a9",
                  boxShadow: "0 0 0 1px rgba(0,0,0,.8)",
                  pointerEvents: "none",
                  zIndex: 3,
                }} />)}
                {(tool === "pencil" || tool === "eraser") && <div ref={brushPreviewRef} aria-hidden="true" style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  transform: "translate3d(0, 0, 0)",
                  willChange: "transform",
                  width: 0,
                  height: 0,
                  display: "none",
                  boxSizing: "border-box",
                  background: tool === "eraser" ? "rgba(255, 75, 75, 0.28)" : color,
                  opacity: 0.58,
                  border: "1px solid rgba(255,255,255,0.95)",
                  borderRadius: brushShape === "circle" ? "50%" : 0,
                  outline: "1px solid rgba(0,0,0,0.95)",
                  pointerEvents: "none",
                  zIndex: 2,
                }} />}
              </div>
            </div>
          </div>

          <footer className="editor-status"><span>{saved ? "✓ 저장 상태" : "● 변경 사항 있음"}</span><span>도구: {tool}</span><span>{pointerPosition}</span><span>{zoom.toLocaleString()}%</span><span>{notice}</span></footer>
          </>
          )}
        </section>

        <aside className="right-panel" style={isVanillaWorkbench ? { display: "flex", flexDirection: "column", alignSelf: "stretch", width: "clamp(380px, 38vw, 620px)", flex: "0 0 clamp(380px, 38vw, 620px)", minWidth: 380, maxWidth: 620, minHeight: 0, overflow: "hidden", position: "relative", zIndex: 2, background: "#1c2028", borderLeft: "1px solid #343843" } : undefined}>
          {isHudWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 14, display: "flex", flexDirection: "column", gap: 10, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>HUD 전체 미리보기</strong>
                   <span style={{ color: "#8992a3", fontSize: 10 }}>HUD 아이콘을 직접 클릭하면 해당 이미지의 픽셀 편집 캔버스가 열립니다</span>
                </div>
                <span style={{ flex: "0 0 auto", padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>실시간</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 2 }}>
                <div style={{ width: "100%", maxWidth: "100%", maxHeight: "100%", aspectRatio: "854 / 420", flex: "0 1 auto", position: "relative", overflow: "hidden", border: "2px solid #78869b", borderRadius: 3, boxShadow: "0 10px 30px rgba(0,0,0,.45)", background: "linear-gradient(180deg,#465b70 0%,#52667a 54%,#5c634e 54.2%,#4c5542 100%)" }}>
                 <div style={{ position: "absolute", left: 0, bottom: 0, width: "100%", height: "43%", background: "linear-gradient(180deg,#58634b 0 22%,#4b573f 22% 58%,#66513f 58% 100%)" }} />
                 <div style={{ position: "absolute", left: "9%", top: "14%", width: "13%", height: "3%", background: "rgba(220,230,240,.42)", boxShadow: "3vw -1.2vw 0 rgba(220,230,240,.42), 6vw 0 0 rgba(220,230,240,.42)" }} />
                <div style={{ position: "absolute", left: "70%", top: "20%", width: "2.5%", height: "24%", background: "#61442d", boxShadow: "-1.3vw -1.3vw 0 1vw #3d703e, 1.3vw -1.1vw 0 .8vw #315d35" }} />
                 {hudTextures.bossBarBackground && <img src={hudTextures.bossBarBackground.dataUrl} alt="보스 바 배경" title="클릭하여 보스 바 배경 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.bossBarBackground!)} style={{ position: "absolute", left: "29%", top: "4%", width: "42%", height: "4.5%", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.bossBarBackground.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.bossBarProgress && <img src={hudTextures.bossBarProgress.dataUrl} alt="보스 바 진행" title="클릭하여 보스 바 진행 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.bossBarProgress!)} style={{ position: "absolute", left: "29%", top: "4%", width: "29%", height: "4.5%", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.bossBarProgress.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.effectBackground && <div style={{ position: "absolute", right: "1.8%", top: "3%", display: "grid", gap: "0.7%" }}>{[0, 1, 2, 3].map((index) => { const texture = index % 2 === 0 ? hudTextures.effectBackground : hudTextures.effectBackgroundAmbient ?? hudTextures.effectBackground; return <img key={index} src={texture?.dataUrl ?? ""} alt="상태 효과 배경" title="클릭하여 상태 효과 배경 편집" onClick={() => texture && void openVanillaHudTextureEditor(texture)} style={{ width: "8.5%", maxWidth: 70, aspectRatio: "1", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === texture?.path ? "2px solid #b69aff" : "none" }} />; })}</div>}
                 <div style={{ position: "absolute", left: "17%", bottom: "31%", width: "31%", height: "8.5%", display: "flex" }}>{Array.from({ length: 10 }, (_, index) => { const texture = index < 8 ? hudTextures.armorFull : hudTextures.armorHalf ?? hudTextures.armorFull; return <img key={index} src={texture?.dataUrl} alt="방어구" title="클릭하여 방어구 스프라이트 편집" onClick={() => texture && void openVanillaHudTextureEditor(texture)} style={{ width: "10%", height: "100%", objectFit: "contain", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === texture?.path ? "2px solid #b69aff" : "none" }} />; })}</div>
                 <div style={{ position: "absolute", left: "17%", bottom: "20%", width: "31%", height: "8.5%", display: "flex" }}>{Array.from({ length: 10 }, (_, index) => { const texture = index === 9 ? hudTextures.heartHalf ?? hudTextures.heartFull : hudTextures.heartFull; return <img key={index} src={texture?.dataUrl} alt="체력" title="클릭하여 하트 스프라이트 편집" onClick={() => texture && void openVanillaHudTextureEditor(texture)} style={{ width: "10%", height: "100%", objectFit: "contain", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === texture?.path ? "2px solid #b69aff" : "none" }} />; })}</div>
                 <div style={{ position: "absolute", right: "17%", bottom: "20%", width: "31%", height: "8.5%", display: "flex" }}>{Array.from({ length: 10 }, (_, index) => { const texture = index === 9 ? hudTextures.foodHalf ?? hudTextures.foodFull : hudTextures.foodFull; return <img key={index} src={texture?.dataUrl} alt="허기" title="클릭하여 허기 스프라이트 편집" onClick={() => texture && void openVanillaHudTextureEditor(texture)} style={{ width: "10%", height: "100%", objectFit: "contain", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === texture?.path ? "2px solid #b69aff" : "none" }} />; })}</div>
                 {hudTextures.air && <div style={{ position: "absolute", right: "17%", bottom: "31%", width: "31%", height: "8.5%", display: "flex" }}>{Array.from({ length: 10 }, (_, index) => { const texture = index === 9 ? hudTextures.airBursting ?? hudTextures.air : hudTextures.air; return <img key={index} src={texture?.dataUrl} alt="산소" title="클릭하여 산소 스프라이트 편집" onClick={() => texture && void openVanillaHudTextureEditor(texture)} style={{ width: "10%", height: "100%", objectFit: "contain", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === texture?.path ? "2px solid #b69aff" : "none" }} />; })}</div>}
                 {hudTextures.experienceBackground && <img src={hudTextures.experienceBackground.dataUrl} alt="경험치 배경" title="클릭하여 경험치 바 배경 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.experienceBackground!)} style={{ position: "absolute", left: "20%", bottom: "20%", width: "60%", height: "4%", zIndex: 4, imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.experienceBackground.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.experienceProgress && <img src={hudTextures.experienceProgress.dataUrl} alt="경험치 진행" title="클릭하여 경험치 진행 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.experienceProgress!)} style={{ position: "absolute", left: "20%", bottom: "20%", width: "31%", height: "4%", zIndex: 5, imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.experienceProgress.path ? "2px solid #b69aff" : "none" }} />}
                <span style={{ position: "absolute", left: "49.3%", bottom: "24%", zIndex: 6, color: "#7bff20", fontSize: "clamp(8px, .7vw, 12px)", fontWeight: 700, textShadow: "1px 1px #25351b" }}>30</span>
                 {hudTextures.hotbar && <img src={hudTextures.hotbar.dataUrl} alt="핫바" title="클릭하여 핫바 배경 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.hotbar!)} style={{ position: "absolute", left: "14%", bottom: "2%", width: "72%", height: "18%", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.hotbar.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.hotbarSelection && <img src={hudTextures.hotbarSelection.dataUrl} alt="선택 슬롯" title="클릭하여 선택 슬롯 테두리 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.hotbarSelection!)} style={{ position: "absolute", left: "45.8%", bottom: "1.2%", width: "8.4%", height: "19%", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.hotbarSelection.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.offhandLeft && <img src={hudTextures.offhandLeft.dataUrl} alt="왼손 슬롯" title="클릭하여 왼손 슬롯 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.offhandLeft!)} style={{ position: "absolute", left: "2.5%", bottom: "2%", width: "10%", height: "18%", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.offhandLeft.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.offhandRight && <img src={hudTextures.offhandRight.dataUrl} alt="오른손 슬롯" title="클릭하여 오른손 슬롯 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.offhandRight!)} style={{ position: "absolute", right: "2.5%", bottom: "2%", width: "10%", height: "18%", imageRendering: "pixelated", cursor: "pointer", outline: selectedHudTexturePath === hudTextures.offhandRight.path ? "2px solid #b69aff" : "none" }} />}
                 {hudTextures.crosshair && <img src={hudTextures.crosshair.dataUrl} alt="조준점" title="클릭하여 조준점 편집" onClick={() => void openVanillaHudTextureEditor(hudTextures.crosshair!)} style={{ position: "absolute", left: "47%", top: "43%", width: "6%", height: "11%", imageRendering: "pixelated", cursor: "pointer", filter: "drop-shadow(0 0 1px rgba(0,0,0,.9))", outline: selectedHudTexturePath === hudTextures.crosshair.path ? "2px solid #b69aff" : "none" }} />}
                </div>
              </div>
              <div style={{ flex: "0 0 auto", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, paddingTop: 8, borderTop: "1px solid #343843", color: "#8992a3", fontSize: 10 }}>
                <span>왼쪽의 한 캔버스에서 텍스처를 편집하면 이 화면에 자동 반영됩니다.</span>
                <span>연결된 텍스처 {vanillaWorkbenchRegions.length}개</span>
              </div>
            </div>
          ) : isInventoryWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>플레이어 인벤토리 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>인벤토리 배경을 클릭하면 원본 픽셀 편집 화면이 열립니다</span>
                </div>
                <span style={{ flex: "0 0 auto", padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>실시간</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {inventoryBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "linear-gradient(135deg,#777 0%,#555 100%)" }}>
                    <img
                      src={inventoryBackgroundTexture.dataUrl}
                      alt="Minecraft 플레이어 인벤토리 배경 텍스처"
                      title="클릭하여 인벤토리 배경 텍스처 편집"
                      onClick={() => void openVanillaHudTextureEditor(inventoryBackgroundTexture, false, "인벤토리")}
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: `${(inventoryBackgroundTexture.width / 176) * 100}%`,
                        height: `${(inventoryBackgroundTexture.height / 166) * 100}%`,
                        maxWidth: "none",
                        maxHeight: "none",
                        imageRendering: "pixelated",
                        cursor: "pointer",
                        outline: selectedWorkbenchTexturePath === inventoryBackgroundTexture.path ? "2px solid #b69aff" : "none",
                      }}
                    />
                    {inventoryBackgroundArtwork && (
                      <img
                        src={inventoryBackgroundArtwork}
                        alt="사용자가 그린 인벤토리 편집 레이어"
                        draggable={false}
                        style={{
                          position: "absolute",
                          left: 0,
                          top: 0,
                          width: `${(inventoryBackgroundTexture.width / 176) * 100}%`,
                          height: `${(inventoryBackgroundTexture.height / 166) * 100}%`,
                          maxWidth: "none",
                          maxHeight: "none",
                          imageRendering: "pixelated",
                          pointerEvents: "none",
                          zIndex: 1,
                        }}
                      />
                    )}
                    <div style={{ position: "absolute", left: "28.4%", top: "4.8%", width: "14.8%", height: "43.4%", pointerEvents: "none" }} title="플레이어 캐릭터 표시 영역">
                      <div style={{ position: "absolute", left: "31%", top: "4%", width: "38%", height: "18%", borderRadius: 2, background: "#c0c5cc", border: "1px solid #535b67" }} />
                      <div style={{ position: "absolute", left: "28%", top: "24%", width: "44%", height: "30%", borderRadius: 2, background: "#71839a", border: "1px solid #3d4b5d" }} />
                      <div style={{ position: "absolute", left: "7%", top: "26%", width: "20%", height: "29%", borderRadius: 2, background: "#8794a5" }} />
                      <div style={{ position: "absolute", right: "7%", top: "26%", width: "20%", height: "29%", borderRadius: 2, background: "#8794a5" }} />
                      <div style={{ position: "absolute", left: "29%", top: "55%", width: "19%", height: "38%", borderRadius: 2, background: "#596b86" }} />
                      <div style={{ position: "absolute", right: "29%", top: "55%", width: "19%", height: "38%", borderRadius: 2, background: "#596b86" }} />
                    </div>
                    <span style={{ position: "absolute", left: "55.7%", top: "4.5%", color: "#e5e7eb", fontSize: "clamp(6px, .72vw, 10px)", textShadow: "1px 1px #353535", pointerEvents: "none" }}>제작</span>
                    <span style={{ position: "absolute", left: "79%", top: "18%", width: "7%", color: "#d4d8df", fontSize: "clamp(8px, .9vw, 13px)", textAlign: "center", pointerEvents: "none" }}>→</span>
                    {inventoryPreviewSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        aria-label={slot.title}
                        title={`${slot.title} · 클릭하여 슬롯 텍스처 개별 편집`}
                        onClick={() => handleInventorySlotClick(slot)}
                        onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot); }}
                        style={{
                          position: "absolute",
                          left: `${(slot.x / 176) * 100}%`,
                          top: `${(slot.y / 166) * 100}%`,
                          width: `${(18 / 176) * 100}%`,
                          height: `${(18 / 166) * 100}%`,
                          padding: 0,
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                          outline: selectedWorkbenchTexturePath === `mgui-inventory-slot:${slot.id}` ? "2px solid #b69aff" : "none",
                          zIndex: selectedWorkbenchTexturePath === `mgui-inventory-slot:${slot.id}` ? 5 : 2,
                        }}
                      >
                        {/* 슬롯 모양은 원본 GUI 배경에 이미 포함되어 있으므로 중복 렌더링하지 않습니다. */}
                        {/* 방어구 빈 슬롯 아이콘도 inventory.png 배경에 포함되어 있습니다. */}
                        {inventorySlotArtwork[slot.id] && (
                          <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, display: "block", width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none", zIndex: 3 }} />
                        )}
                      </button>
                    ))}
                    <span style={{ position: "absolute", left: "4.5%", top: "46%", color: "#d8dbe1", fontSize: "clamp(6px, .68vw, 9px)", textShadow: "1px 1px #333", pointerEvents: "none" }}>인벤토리</span>
                  </div>
                ) : (
                  <div style={{ color: "#a8b0be", fontSize: 11, textAlign: "center" }}>inventory.png 텍스처를 찾을 수 없습니다.</div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, padding: "5px 2px 0", borderTop: "1px solid #343843", color: "#8992a3", fontSize: 9 }}>
                <span>27칸 인벤토리 · 9칸 핫바 · 방어구 · 제작 · 보조 손</span>
                <span>{inventoryBackgroundTexture ? `${inventoryBackgroundTexture.width} × ${inventoryBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isWidgetWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 9, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>바닐라 UI 위젯</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>버튼·슬라이더·탭을 선택하면 원본 크기의 픽셀 편집 화면에서 열립니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>{widgetTextures.length}개 텍스처</span>
              </div>
              <input
                type="search"
                aria-label="위젯 텍스처 검색"
                placeholder="버튼, slider, tab 등 검색"
                value={widgetAssetSearch}
                onChange={(event) => setWidgetAssetSearch(event.target.value)}
                style={{ flex: "0 0 auto", width: "100%", boxSizing: "border-box", padding: "7px 9px", border: "1px solid #414653", borderRadius: 4, background: "#252a34", color: "#e1e6ef", fontSize: 10 }}
              />
              <div style={{ flex: "1 1 0", minHeight: 0, overflowY: "auto", display: "grid", alignContent: "start", gap: 10, paddingRight: 3 }}>
                {widgetTextureGroups.map((group) => (
                  <section key={group.title} style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                      <strong style={{ color: "#dce2ec", fontSize: 11 }}>{group.title}</strong>
                      <span style={{ color: "#8992a3", fontSize: 9 }}>{group.description} · {group.textures.length}개</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(118px, 1fr))", gap: 6 }}>
                      {group.textures.map((texture) => (
                        <button
                          key={texture.path}
                          type="button"
                          title={`${texture.displayName}\n${texture.path}\n클릭하여 픽셀 편집`}
                          onClick={() => void openVanillaHudTextureEditor(texture, false, "위젯")}
                          style={{ minWidth: 0, minHeight: 76, padding: 7, display: "grid", gridTemplateColumns: "42px minmax(0, 1fr)", alignItems: "center", gap: 7, textAlign: "left", border: selectedWorkbenchTexturePath === texture.path ? "1px solid #b69aff" : "1px solid #3b414e", borderRadius: 5, background: selectedWorkbenchTexturePath === texture.path ? "#332b46" : "#252a34", color: "#dce2ec", cursor: "pointer" }}
                        >
                          <span style={{ width: 42, height: 42, display: "grid", placeItems: "center", overflow: "hidden", border: "1px solid #3b414e", borderRadius: 3, backgroundColor: "#1a1e26", backgroundImage: "linear-gradient(45deg,#343a46 25%,transparent 25%),linear-gradient(-45deg,#343a46 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#343a46 75%),linear-gradient(-45deg,transparent 75%,#343a46 75%)", backgroundSize: "10px 10px", backgroundPosition: "0 0,0 5px,5px -5px,-5px 0" }}>
                            <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", imageRendering: "pixelated" }} />
                          </span>
                          <span style={{ minWidth: 0, display: "grid", gap: 3 }}>
                            <strong style={{ color: "#e2e7ef", fontSize: 9, lineHeight: 1.25, overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                            <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
                {filteredWidgetTextures.length === 0 && (
                  <div style={{ padding: 18, color: "#8992a3", fontSize: 10, textAlign: "center" }}>
                    {widgetTextures.length === 0 ? "이 리소스팩에는 위젯 텍스처가 없습니다." : "검색 결과가 없습니다."}
                  </div>
                )}
              </div>
              {legacyWidgetAtlas && (
                <div style={{ flex: "0 0 auto", padding: "8px 9px", border: "1px solid #4c435f", borderRadius: 5, background: "#25212f", display: "grid", gap: 4 }}>
                  <strong style={{ color: "#e0d6ff", fontSize: 10 }}>구버전 통합 스프라이트 시트 감지</strong>
                  <span style={{ color: "#b4a9c8", fontSize: 9, lineHeight: 1.45 }}>widgets.png는 여러 위젯이 한 이미지에 모여 있습니다. 현재는 전체 시트를 원본 크기로 편집할 수 있으며, 개별 조각 자동 분할은 지원하지 않습니다.</span>
                  <button type="button" onClick={() => void openVanillaHudTextureEditor(legacyWidgetAtlas, false, "위젯")} style={{ justifySelf: "start", padding: "5px 8px", border: "1px solid #66509b", borderRadius: 4, background: "#39304f", color: "#e3d9ff", fontSize: 9, cursor: "pointer" }}>widgets.png 전체 편집</button>
                </div>
              )}
              {legacySpectatorWidgetAtlas && (
                <button type="button" onClick={() => void openVanillaHudTextureEditor(legacySpectatorWidgetAtlas, false, "위젯")} style={{ flex: "0 0 auto", justifySelf: "start", padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, background: "#292e38", color: "#dce2ec", fontSize: 9, cursor: "pointer" }}>관전자 위젯 시트 편집</button>
              )}
            </div>
          ) : isHorseWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>말 인벤토리 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>말·당나귀·노새·라마의 장비와 상자 슬롯을 전환하며 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>공통 horse.png</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, color: "#cbd2de", fontSize: 10 }}>
                  탈것 종류
                  <select value={horseMountType} onChange={(event) => { const next = event.target.value as "horse" | "donkey" | "llama"; setHorseMountType(next); setHorseHasChest(next !== "horse"); }} style={{ minWidth: 118, padding: "5px 7px", border: "1px solid #454d5c", borderRadius: 4, background: "#292e38", color: "#e2e7f0", fontSize: 10 }}>
                    <option value="horse">말</option>
                    <option value="donkey">당나귀 / 노새</option>
                    <option value="llama">라마</option>
                  </select>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, color: "#cbd2de", fontSize: 10, opacity: horseMountType === "horse" ? 0.5 : 1 }}>
                  <input type="checkbox" checked={horseHasChest && horseMountType !== "horse"} disabled={horseMountType === "horse"} onChange={(event) => setHorseHasChest(event.target.checked)} />
                  상자 장착
                </label>
                {horseMountType === "llama" && horseHasChest && (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, color: "#cbd2de", fontSize: 10 }}>
                    라마 힘 / 보관 열
                    <select value={llamaCargoColumns} onChange={(event) => setLlamaCargoColumns(Number(event.target.value))} style={{ minWidth: 54, padding: "5px 7px", border: "1px solid #454d5c", borderRadius: 4, background: "#292e38", color: "#e2e7f0", fontSize: 10 }}>
                      {[1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count}</option>)}
                    </select>
                  </label>
                )}
                <span style={{ marginLeft: "auto", color: "#8992a3", fontSize: 9 }}>{horsePreviewSlots.length - 36} 탈것 슬롯 · 플레이어 36칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {horseBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {horsePreviewBackgroundDataUrl ? (
                      <img src={horsePreviewBackgroundDataUrl} alt="Minecraft 말 인벤토리 GUI 미리보기" title="클릭하여 말 인벤토리 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(horseBackgroundTexture, false, "말 인벤토리")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === horseBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>말 인벤토리 미리보기를 준비하는 중...</div>
                    )}
                    {horsePreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "말 인벤토리")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "말 인벤토리"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: slot.id.startsWith("horse-cargo-") ? "1px solid rgba(190,201,218,.48)" : "none", background: slot.id.startsWith("horse-cargo-") ? "rgba(15,18,24,.12)" : "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>말 인벤토리 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 gui/container/horse.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>{horseMountType === "horse" ? "안장 1칸 · 말 갑옷 1칸" : horseMountType === "llama" ? `라마 카펫 1칸 · 상자 ${horseHasChest ? `${llamaCargoColumns * 3}칸` : "없음"}` : `안장 1칸 · 상자 ${horseHasChest ? "15칸" : "없음"}`} · 플레이어 27칸 · 핫바 9칸</span>
                <span>176 × 166px · {horseBackgroundTexture ? `${horseBackgroundTexture.width} × ${horseBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>안장·말 갑옷·라마 카펫의 빈 슬롯 표시는 게임에서 별도 스프라이트로 그려질 수 있습니다. 슬롯 위치를 선택해 개별 편집하고, 상자 슬롯은 장착 및 라마 힘 설정에 따라 미리보기에서 바뀝니다.</div>
            </div>
          ) : isVillagerWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>주민 거래 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>재료 2칸 · 거래 결과 1칸 · 플레이어 인벤토리</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>거래 슬롯 3칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {villagerBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 620px)", aspectRatio: "276 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {villagerPreviewBackgroundDataUrl ? (
                      <img src={villagerPreviewBackgroundDataUrl} alt="Minecraft 주민 거래 GUI 미리보기" title="클릭하여 주민 거래 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(villagerBackgroundTexture, false, "주민 거래")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === villagerBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>주민 거래 미리보기를 준비하는 중...</div>
                    )}
                    {villagerPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "주민 거래")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "주민 거래"); }} style={{ position: "absolute", left: `${(slot.x / 276) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 276) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>주민 거래 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 gui/container/villager.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>재료 2칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{villagerBackgroundTexture ? `${villagerBackgroundTexture.width} × ${villagerBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>왼쪽 거래 목록은 주민의 거래 항목 수에 따라 최대 7개씩 보이고 스크롤로 이동하는 동적 영역입니다. 거래 행과 진행 표시, 잠금 상태는 배경 텍스처에서 편집합니다.</div>
            </div>
          ) : isBeaconWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>신호기 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>결제 아이템 슬롯과 플레이어 인벤토리를 개별 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>결제 슬롯 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {beaconBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "230 / 219", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {beaconPreviewBackgroundDataUrl ? (
                      <img src={beaconPreviewBackgroundDataUrl} alt="Minecraft 신호기 GUI 미리보기" title="클릭하여 신호기 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(beaconBackgroundTexture, false, "신호기")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === beaconBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>신호기 미리보기를 준비하는 중...</div>
                    )}
                    {beaconPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "신호기")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "신호기"); }} style={{ position: "absolute", left: `${(slot.x / 230) * 100}%`, top: `${(slot.y / 219) * 100}%`, width: `${(18 / 230) * 100}%`, height: `${(18 / 219) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>신호기 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 gui/container/beacon.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>결제 슬롯 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{beaconBackgroundTexture ? `${beaconBackgroundTexture.width} × ${beaconBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>주 효과·보조 효과 선택 버튼과 확인/취소 버튼은 신호기 단계와 선택 상태에 따라 게임에서 동적으로 표시되므로 슬롯으로 중복 생성하지 않습니다.</div>
            </div>
          ) : isStonecutterWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>돌절단기 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>재료 입력 슬롯과 결과 슬롯, 플레이어 인벤토리를 각각 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>입력 1칸 · 결과 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {stonecutterBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {stonecutterPreviewBackgroundDataUrl ? (
                      <img src={stonecutterPreviewBackgroundDataUrl} alt="Minecraft 돌절단기 GUI 미리보기" title="클릭하여 돌절단기 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(stonecutterBackgroundTexture, false, "돌절단기")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === stonecutterBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>돌절단기 미리보기를 준비하는 중...</div>
                    )}
                    {stonecutterPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "돌절단기")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "돌절단기"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>돌절단기 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 stonecutter.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>재료 입력 1칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{stonecutterBackgroundTexture ? `${stonecutterBackgroundTexture.width} × ${stonecutterBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>오른쪽 제작법 목록은 입력 재료에 따라 게임에서 동적으로 채워지므로 고정 슬롯으로 분리하지 않고 배경 텍스처에서 편집합니다.</div>
            </div>
          ) : isGrindstoneWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>숫돌 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>두 입력 슬롯과 결과 슬롯, 플레이어 인벤토리를 각각 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>입력 2칸 · 결과 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {grindstoneBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {grindstonePreviewBackgroundDataUrl ? (
                      <img src={grindstonePreviewBackgroundDataUrl} alt="Minecraft 숫돌 GUI 미리보기" title="클릭하여 숫돌 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(grindstoneBackgroundTexture, false, "숫돌")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === grindstoneBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>숫돌 미리보기를 준비하는 중...</div>
                    )}
                    {grindstonePreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "숫돌")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "숫돌"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>숫돌 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 grindstone.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>입력 2칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{grindstoneBackgroundTexture ? `${grindstoneBackgroundTexture.width} × ${grindstoneBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isCartographyWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>지도 제작대 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>지도·추가 재료·결과 슬롯과 플레이어 인벤토리를 각각 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>입력 2칸 · 결과 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {cartographyBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {cartographyPreviewBackgroundDataUrl ? (
                      <img src={cartographyPreviewBackgroundDataUrl} alt="Minecraft 지도 제작대 GUI 미리보기" title="클릭하여 지도 제작대 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(cartographyBackgroundTexture, false, "지도 제작대")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === cartographyBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>지도 제작대 미리보기를 준비하는 중...</div>
                    )}
                    {cartographyPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "지도 제작대")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "지도 제작대"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>지도 제작대 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 cartography_table.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>지도 1칸 · 추가 재료 1칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{cartographyBackgroundTexture ? `${cartographyBackgroundTexture.width} × ${cartographyBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>지도 확대·복제·잠금에 따른 결과 지도 이미지는 게임에서 동적으로 만들어지므로 별도 슬롯이 아닌 배경 텍스처와 결과 슬롯 영역에서 확인합니다.</div>
            </div>
          ) : isLoomWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>베틀 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>현수막·염료·무늬 재료·결과 슬롯과 플레이어 인벤토리를 개별 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>입력 3칸 · 결과 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {loomBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {loomPreviewBackgroundDataUrl ? (
                      <img src={loomPreviewBackgroundDataUrl} alt="Minecraft 베틀 GUI 미리보기" title="클릭하여 베틀 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(loomBackgroundTexture, false, "베틀")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === loomBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>베틀 미리보기를 준비하는 중...</div>
                    )}
                    {loomPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "베틀")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "베틀"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>베틀 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 loom.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>현수막 1칸 · 염료 1칸 · 무늬 재료 1칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{loomBackgroundTexture ? `${loomBackgroundTexture.width} × ${loomBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>가운데 무늬 선택 목록과 현수막 결과 미리보기는 게임에서 동적으로 표시되므로 배경 텍스처에서 편집합니다.</div>
            </div>
          ) : isEnchantingWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>마법 부여대 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>마법 부여 대상 아이템·청금석 슬롯과 플레이어 인벤토리를 개별 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>아이템 1칸 · 청금석 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 240, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {enchantingBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {enchantingPreviewBackgroundDataUrl ? (
                      <img src={enchantingPreviewBackgroundDataUrl} alt="Minecraft 마법 부여대 GUI 미리보기" title="클릭하여 마법 부여대 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(enchantingBackgroundTexture, false, "마법 부여대")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === enchantingBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>마법 부여대 미리보기를 준비하는 중...</div>
                    )}
                    {enchantingPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "마법 부여대")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "마법 부여대"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>마법 부여대 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 enchanting_table.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>아이템 1칸 · 청금석 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{enchantingBackgroundTexture ? `${enchantingBackgroundTexture.width} × ${enchantingBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>세 가지 마법 부여 선택지와 룬 문자는 게임에서 동적으로 표시되므로 별도 슬롯이 아닌 배경 텍스처에서 편집합니다.</div>
            </div>
          ) : isHopperWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>호퍼 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>호퍼 5칸과 플레이어 인벤토리 슬롯을 각각 선택해 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>호퍼 5칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 220, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {hopperBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 133", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {hopperPreviewBackgroundDataUrl ? (
                      <img src={hopperPreviewBackgroundDataUrl} alt="Minecraft 호퍼 GUI 미리보기" title="클릭하여 호퍼 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(hopperBackgroundTexture, false, "호퍼")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === hopperBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>호퍼 미리보기를 준비하는 중...</div>
                    )}
                    {hopperPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "호퍼")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "호퍼"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 133) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 133) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>호퍼 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 hopper.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>호퍼 5칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{hopperBackgroundTexture ? `${hopperBackgroundTexture.width} × ${hopperBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isBrewingWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>양조기 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>연료·재료·물약 3칸과 플레이어 인벤토리 슬롯을 각각 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>연료 1칸 · 재료 1칸 · 물약 3칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {brewingBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {brewingPreviewBackgroundDataUrl ? (
                      <img
                        src={brewingPreviewBackgroundDataUrl}
                        alt="Minecraft 양조기 GUI 미리보기"
                        title="클릭하여 양조기 배경 텍스처 편집"
                        onClick={() => void openVanillaHudTextureEditor(brewingBackgroundTexture, false, "양조기")}
                        draggable={false}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === brewingBackgroundTexture.path ? "2px solid #b69aff" : "none" }}
                      />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>양조기 미리보기를 준비하는 중...</div>
                    )}
                    {brewingPreviewSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        title={`${slot.title} · 클릭하여 개별 편집`}
                        aria-label={slot.title}
                        onClick={() => handleInventorySlotClick(slot, "양조기")}
                        onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "양조기"); }}
                        style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}
                      >
                        {inventorySlotArtwork[slot.id] && (
                          <img
                            src={inventorySlotArtwork[slot.id]}
                            alt=""
                            draggable={false}
                            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }}
                          />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>양조기 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 brewing_stand.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>연료 1칸 · 재료 1칸 · 물약 3칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{brewingBackgroundTexture ? `${brewingBackgroundTexture.width} × ${brewingBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isSmithingWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>대장장이 작업대 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>템플릿·장비·재료·결과 슬롯과 플레이어 인벤토리를 각각 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>템플릿 1칸 · 재료 2칸 · 결과 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {smithingBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {smithingPreviewBackgroundDataUrl ? (
                      <img
                        src={smithingPreviewBackgroundDataUrl}
                        alt="Minecraft 대장장이 작업대 GUI 미리보기"
                        title="클릭하여 대장장이 작업대 배경 텍스처 편집"
                        onClick={() => void openVanillaHudTextureEditor(smithingBackgroundTexture, false, "대장장이 작업대")}
                        draggable={false}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === smithingBackgroundTexture.path ? "2px solid #b69aff" : "none" }}
                      />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>대장장이 작업대 미리보기를 준비하는 중...</div>
                    )}
                    {smithingPreviewSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        title={`${slot.title} · 클릭하여 개별 편집`}
                        aria-label={slot.title}
                        onClick={() => handleInventorySlotClick(slot, "대장장이 작업대")}
                        onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "대장장이 작업대"); }}
                        style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}
                      >
                        {inventorySlotArtwork[slot.id] && (
                          <img
                            src={inventorySlotArtwork[slot.id]}
                            alt=""
                            draggable={false}
                            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }}
                          />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>대장장이 작업대 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 smithing.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>템플릿 1칸 · 장비 1칸 · 재료 1칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{smithingBackgroundTexture ? `${smithingBackgroundTexture.width} × ${smithingBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>오른쪽 장비 미리보기 모델과 안내 문구는 게임이 동적으로 표시하는 요소이며, 배경 PNG 편집과는 별개입니다.</div>
            </div>
          ) : isAnvilWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>모루 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>재료 슬롯, 결과 슬롯, 플레이어 인벤토리와 배경을 각각 편집할 수 있습니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>재료 2칸 · 결과 1칸</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {anvilBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {anvilPreviewBackgroundDataUrl ? (
                      <img
                        src={anvilPreviewBackgroundDataUrl}
                        alt="Minecraft 모루 GUI 미리보기"
                        title="클릭하여 모루 배경 텍스처 편집"
                        onClick={() => void openVanillaHudTextureEditor(anvilBackgroundTexture, false, "모루")}
                        draggable={false}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === anvilBackgroundTexture.path ? "2px solid #b69aff" : "none" }}
                      />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>모루 미리보기를 준비하는 중...</div>
                    )}
                    {anvilPreviewSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        title={`${slot.title} · 클릭하여 개별 편집`}
                        aria-label={slot.title}
                        onClick={() => handleInventorySlotClick(slot, "모루")}
                        onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "모루"); }}
                        style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}
                      >
                        {inventorySlotArtwork[slot.id] && (
                          <img
                            src={inventorySlotArtwork[slot.id]}
                            alt=""
                            draggable={false}
                            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }}
                          />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>모루 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 anvil.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>재료 2칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{anvilBackgroundTexture ? `${anvilBackgroundTexture.width} × ${anvilBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ color: "#788394", fontSize: 9 }}>이름 입력 및 경험치 비용 문구는 게임이 동적으로 표시하는 UI 요소이며, 배경 PNG 편집과는 별개입니다.</div>
            </div>
          ) : isFurnaceWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>화로 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>투입·연료·결과 슬롯과 플레이어 인벤토리 슬롯을 각각 편집할 수 있습니다</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                  <button type="button" onClick={() => setSelectedFurnaceType("furnace")} aria-pressed={selectedFurnaceType === "furnace"} style={{ padding: "6px 9px", border: selectedFurnaceType === "furnace" ? "1px solid #9273f2" : "1px solid #454d5c", borderRadius: 4, background: selectedFurnaceType === "furnace" ? "#39304f" : "#292e38", color: "#dce2ec", fontSize: 10, cursor: "pointer" }}>화로</button>
                  <button type="button" onClick={() => setSelectedFurnaceType("blast_furnace")} aria-pressed={selectedFurnaceType === "blast_furnace"} style={{ padding: "6px 9px", border: selectedFurnaceType === "blast_furnace" ? "1px solid #9273f2" : "1px solid #454d5c", borderRadius: 4, background: selectedFurnaceType === "blast_furnace" ? "#39304f" : "#292e38", color: "#dce2ec", fontSize: 10, cursor: "pointer" }}>용광로</button>
                  <button type="button" onClick={() => setSelectedFurnaceType("smoker")} aria-pressed={selectedFurnaceType === "smoker"} style={{ padding: "6px 9px", border: selectedFurnaceType === "smoker" ? "1px solid #9273f2" : "1px solid #454d5c", borderRadius: 4, background: selectedFurnaceType === "smoker" ? "#39304f" : "#292e38", color: "#dce2ec", fontSize: 10, cursor: "pointer" }}>훈연기</button>
                </div>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {selectedFurnaceTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {furnacePreviewBackgroundDataUrl ? (
                      <img src={furnacePreviewBackgroundDataUrl} alt="Minecraft 화로 GUI 미리보기" title="클릭하여 화로 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(selectedFurnaceTexture, false, "화로")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === selectedFurnaceTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>화로 미리보기를 준비하는 중...</div>
                    )}
                    {furnacePreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "화로")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "화로"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>{selectedFurnaceType === "furnace" ? "일반 화로" : selectedFurnaceType === "blast_furnace" ? "용광로" : "훈연기"} 텍스처를 찾을 수 없습니다.</strong>
                    선택한 GUI PNG가 리소스팩에 없으면 해당 종류를 편집할 수 없습니다. 다른 종류를 선택하거나 JAR/ZIP을 확인해 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>투입 1칸 · 연료 1칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{selectedFurnaceTexture ? `${selectedFurnaceTexture.width} × ${selectedFurnaceTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isSettingsMenuWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 9, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>게임 설정 GUI 에셋</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>설정 화면 배경, 목록 배경, 구분선과 설정 관련 아이콘을 개별 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>Java Edition</span>
              </div>
              <input aria-label="설정 메뉴 텍스처 검색" type="search" value={settingsMenuAssetSearch} onChange={(event) => setSettingsMenuAssetSearch(event.target.value)} placeholder="옵션·설정·접근성·언어 텍스처 검색..." style={{ width: "100%", boxSizing: "border-box", padding: "8px 9px", border: "1px solid #414653", borderRadius: 4, background: "#191d25", color: "#d7dce7", fontSize: 10 }} />
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>설정 화면 배경</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{settingsBackgroundTextures.length}개</span>
                </div>
                {settingsBackgroundTextures.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8 }}>
                    {settingsBackgroundTextures.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "설정 메뉴")} style={{ minWidth: 0, display: "grid", gridTemplateColumns: "64px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, textAlign: "left", border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#d7dce7", cursor: "pointer" }}>
                        <span style={{ width: 64, height: 64, display: "grid", placeItems: "center", overflow: "hidden", borderRadius: 3, background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 12px 12px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                          <strong style={{ fontSize: 10, overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                          <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                          <span style={{ color: "#8992a3", fontSize: 8, overflowWrap: "anywhere" }}>{texture.path.split("/").slice(-2).join("/")}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                    이 Minecraft 버전에서 개별 설정 배경 텍스처를 찾지 못했습니다. 1.20.5 이후 버전은 menu_background와 menu_list_background를 사용합니다.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>상단·하단 구분선</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{settingsSeparatorTextures.length}개</span>
                </div>
                {settingsSeparatorTextures.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(125px, 1fr))", gap: 7 }}>
                    {settingsSeparatorTextures.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "설정 메뉴")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: "100%", height: 42, display: "grid", placeItems: "center", overflow: "hidden", background: "#252a34" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 9 }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 10, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>별도 구분선 텍스처가 없는 버전입니다.</div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>접근성·언어·설정 아이콘</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{settingsIconTextures.length}개</span>
                </div>
                {settingsIconTextures.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 7 }}>
                    {settingsIconTextures.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "설정 메뉴")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: 54, height: 48, display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 8, textAlign: "center", overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 10, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>이 버전에서 별도 설정 아이콘을 찾지 못했습니다.</div>
                )}
              </div>
              <div style={{ padding: "8px 9px", border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                버튼·슬라이더·체크박스 같은 공통 컨트롤은 기존 위젯 편집기에서 편집합니다. 설정 화면의 옵션 이름과 값은 게임이 글꼴과 설정 상태에 따라 표시하므로 PNG 편집 대상과 분리했습니다.
              </div>
              {filteredSettingsMenuTextures.length === 0 && (
                <div style={{ padding: 12, border: "1px solid #4c435f", borderRadius: 5, background: "#25212f", color: "#b4a9c8", fontSize: 9 }}>
                  검색 결과가 없습니다. 검색어를 지우거나 다른 이름으로 검색해 주세요.
                </div>
              )}
            </div>
          ) : isTitleScreenWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 9, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>타이틀 화면 GUI 에셋</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>메인 메뉴 로고와 파노라마 배경 6면, 어두움 오버레이를 각각 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>Java Edition</span>
              </div>
              <input aria-label="타이틀 화면 텍스처 검색" type="search" value={titleScreenAssetSearch} onChange={(event) => setTitleScreenAssetSearch(event.target.value)} placeholder="로고 또는 파노라마 텍스처 검색..." style={{ width: "100%", boxSizing: "border-box", padding: "8px 9px", border: "1px solid #414653", borderRadius: 4, background: "#191d25", color: "#d7dce7", fontSize: 10 }} />
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>마인크래프트 로고 및 타이틀 그래픽</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{titleBrandAssets.length}개</span>
                </div>
                {titleBrandAssets.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8 }}>
                    {titleBrandAssets.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "타이틀 화면")} style={{ minWidth: 0, display: "grid", gridTemplateColumns: "72px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, textAlign: "left", border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#d7dce7", cursor: "pointer" }}>
                        <span style={{ width: 72, height: 56, display: "grid", placeItems: "center", overflow: "hidden", borderRadius: 3, background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 12px 12px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                          <strong style={{ fontSize: 10, overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                          <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                          <span style={{ color: "#8992a3", fontSize: 8, overflowWrap: "anywhere" }}>{texture.path.split("/").slice(-2).join("/")}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>이 버전에서 별도 타이틀 로고 텍스처를 찾지 못했습니다.</div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>파노라마 배경 6면</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{titlePanoramaFaces.length}/6</span>
                </div>
                {titlePanoramaFaces.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 7 }}>
                    {titlePanoramaFaces.map((texture, index) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "타이틀 화면")} style={{ minWidth: 0, display: "grid", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: "100%", aspectRatio: "1 / 1", display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 9 }}>파노라마 {index + 1}면</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>파노라마 이미지가 없습니다. 배경 6면은 버전에 따라 포함되지 않을 수 있습니다.</div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>파노라마 오버레이</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{titlePanoramaOverlay.length}개</span>
                </div>
                {titlePanoramaOverlay.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 7 }}>
                    {titlePanoramaOverlay.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "타이틀 화면")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: 64, height: 52, display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 9 }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ color: "#8992a3", fontSize: 9 }}>별도 파노라마 오버레이가 없습니다.</div>
                )}
              </div>
              {filteredTitleScreenTextures.length === 0 && (
                <div style={{ padding: 12, border: "1px solid #4c435f", borderRadius: 5, background: "#25212f", color: "#b4a9c8", fontSize: 9 }}>검색 결과가 없습니다. 검색어를 지우거나 다른 이름으로 검색해 주세요.</div>
              )}
              <div style={{ padding: "8px 9px", border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                파노라마는 6면 이미지가 3D로 회전하는 배경입니다. 여기서는 각 면과 오버레이를 독립적으로 픽셀 편집하며, 실시간 3D 회전 미리보기는 아직 포함하지 않았습니다. 메인 메뉴 버튼은 기존 위젯 편집기에서 관리합니다.
              </div>
            </div>
          ) : isPauseMenuWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 9, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>일시 정지 메뉴 GUI 에셋</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>메뉴 배경·목록 배경·구분선과 일시 정지 메뉴 전용 아이콘을 개별 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>Java Edition</span>
              </div>
              <input aria-label="일시 정지 메뉴 텍스처 검색" type="search" value={pauseMenuAssetSearch} onChange={(event) => setPauseMenuAssetSearch(event.target.value)} placeholder="메뉴 텍스처 이름 또는 경로 검색..." style={{ width: "100%", boxSizing: "border-box", padding: "8px 9px", border: "1px solid #414653", borderRadius: 4, background: "#191d25", color: "#d7dce7", fontSize: 10 }} />
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>메뉴 배경 및 구분선</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{pauseMenuPanels.length}개</span>
                </div>
                {pauseMenuPanels.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8 }}>
                    {pauseMenuPanels.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "일시 정지 메뉴")} style={{ minWidth: 0, display: "grid", gridTemplateColumns: "64px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, textAlign: "left", border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#d7dce7", cursor: "pointer" }}>
                        <span style={{ width: 64, height: 64, display: "grid", placeItems: "center", overflow: "hidden", borderRadius: 3, background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 12px 12px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                          <strong style={{ fontSize: 10, overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                          <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                          <span style={{ color: "#8992a3", fontSize: 8, overflowWrap: "anywhere" }}>{texture.path.split("/").slice(-2).join("/")}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                    이 버전에서 개별 메뉴 배경이나 구분선 텍스처를 찾지 못했습니다.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>일시 정지 메뉴 전용 아이콘</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{pauseMenuSprites.length}개</span>
                </div>
                {pauseMenuSprites.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 7 }}>
                    {pauseMenuSprites.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "일시 정지 메뉴")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: 54, height: 48, display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 8, textAlign: "center", overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>
                    개별 일시 정지 메뉴 아이콘 스프라이트가 없습니다.
                  </div>
                )}
              </div>
              {filteredPauseMenuTextures.length === 0 && (
                <div style={{ padding: 12, border: "1px solid #4c435f", borderRadius: 5, background: "#25212f", color: "#b4a9c8", fontSize: 9 }}>
                  검색 결과가 없습니다. 검색어를 지우거나 다른 이름으로 검색해 주세요.
                </div>
              )}
              <div style={{ padding: "8px 9px", border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                공통 버튼·슬라이더·체크박스는 기존 위젯 편집기에서 관리합니다. 메인 메뉴 파노라마는 6면 이미지 세트로 별도 처리되므로 이 페이지의 배경 텍스처와 분리해 두었습니다.
              </div>
            </div>
          ) : isAdvancementsWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 9, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>발전 과제 GUI 에셋</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>창 프레임, 탭 배경, 달성 상태와 과제 프레임을 개별 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>Java Edition</span>
              </div>
              <input aria-label="발전 과제 텍스처 검색" type="search" value={advancementAssetSearch} onChange={(event) => setAdvancementAssetSearch(event.target.value)} placeholder="발전 과제 텍스처 이름 또는 경로 검색..." style={{ width: "100%", boxSizing: "border-box", padding: "8px 9px", border: "1px solid #414653", borderRadius: 4, background: "#191d25", color: "#d7dce7", fontSize: 10 }} />
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>발전 과제 창 프레임</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{filteredAdvancementTextures.filter((texture) => texture.path.toLowerCase().endsWith("/gui/advancements/window.png")).length}개</span>
                </div>
                {filteredAdvancementTextures.some((texture) => texture.path.toLowerCase().endsWith("/gui/advancements/window.png")) ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8 }}>
                    {filteredAdvancementTextures.filter((texture) => texture.path.toLowerCase().endsWith("/gui/advancements/window.png")).map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "발전 과제")} style={{ minWidth: 0, display: "grid", gridTemplateColumns: "64px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, textAlign: "left", border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#d7dce7", cursor: "pointer" }}>
                        <span style={{ width: 64, height: 64, display: "grid", placeItems: "center", overflow: "hidden", borderRadius: 3, background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 12px 12px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                          <strong style={{ fontSize: 10 }}>발전 과제 창 프레임</strong>
                          <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                          <span style={{ color: "#8992a3", fontSize: 8, overflowWrap: "anywhere" }}>{texture.path}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                    개별 창 프레임(window.png)을 찾지 못했습니다. 아래 탭 배경과 프레임 스프라이트를 편집할 수 있습니다.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>발전 과제 탭 배경</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{advancementBackgrounds.length}개</span>
                </div>
                {advancementBackgrounds.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))", gap: 7 }}>
                    {advancementBackgrounds.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "발전 과제")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: 72, height: 56, display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 9, overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>이 버전 또는 리소스팩에는 개별 탭 배경이 없습니다.</div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>발전 과제 프레임 및 탭 스프라이트</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{advancementSprites.length}개</span>
                </div>
                {advancementSprites.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 7 }}>
                    {advancementSprites.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "발전 과제")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: 54, height: 48, display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 8, textAlign: "center", overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9 }}>개별 발전 과제 스프라이트가 없습니다.</div>
                )}
              </div>
              {filteredAdvancementTextures.length === 0 && (
                <div style={{ padding: 12, border: "1px solid #4c435f", borderRadius: 5, background: "#25212f", color: "#b4a9c8", fontSize: 9 }}>검색 결과가 없습니다. 검색어를 지우거나 다른 이름으로 검색해 주세요.</div>
              )}
              <div style={{ padding: "8px 9px", border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                발전 과제 트리와 아이콘 내용은 데이터팩에 따라 달라집니다. 이 편집기는 리소스팩에서 교체할 수 있는 창·배경·프레임 PNG를 원본 픽셀 크기로 편집합니다.
              </div>
            </div>
          ) : isCreativeInventoryWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 9, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>크리에이티브 인벤토리 GUI 에셋</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>아이템·검색·생존 탭 시트와 선택/비선택 탭 스프라이트를 개별 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>Java Edition</span>
              </div>
              <input aria-label="크리에이티브 인벤토리 텍스처 검색" type="search" value={creativeInventoryAssetSearch} onChange={(event) => setCreativeInventoryAssetSearch(event.target.value)} placeholder="텍스처 이름 또는 경로 검색..." style={{ width: "100%", boxSizing: "border-box", padding: "8px 9px", border: "1px solid #414653", borderRadius: 4, background: "#191d25", color: "#d7dce7", fontSize: 10 }} />
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>주요 탭 텍스처</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{creativeInventoryMainSheets.length}개</span>
                </div>
                {creativeInventoryMainSheets.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8 }}>
                    {creativeInventoryMainSheets.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "크리에이티브 인벤토리")} style={{ minWidth: 0, display: "grid", gridTemplateColumns: "64px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, textAlign: "left", border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#d7dce7", cursor: "pointer" }}>
                        <span style={{ width: 64, height: 64, display: "grid", placeItems: "center", overflow: "hidden", borderRadius: 3, background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 12px 12px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                          <strong style={{ fontSize: 10, overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                          <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                          <span style={{ color: "#8992a3", fontSize: 8, overflowWrap: "anywhere" }}>{texture.path.split("/").slice(-2).join("/")}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                    주요 탭 텍스처를 찾지 못했습니다. 구버전 또는 새 버전의 리소스팩에서는 아래 스프라이트 목록만 제공될 수 있습니다.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ color: "#cbd2de", fontSize: 11 }}>탭·스크롤 스프라이트</strong>
                  <span style={{ color: "#8992a3", fontSize: 9 }}>{creativeInventorySprites.length}개</span>
                </div>
                {creativeInventorySprites.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 7 }}>
                    {creativeInventorySprites.map((texture) => (
                      <button key={texture.path} type="button" onClick={() => void openVanillaHudTextureEditor(texture, false, "크리에이티브 인벤토리")} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 7, border: selectedWorkbenchTexturePath === texture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}>
                        <span style={{ width: 54, height: 48, display: "grid", placeItems: "center", overflow: "hidden", background: "repeating-conic-gradient(#343943 0% 25%, #252a34 0% 50%) 50% / 10px 10px" }}>
                          <img src={texture.dataUrl} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "100%", imageRendering: "pixelated" }} />
                        </span>
                        <strong style={{ fontSize: 8, textAlign: "center", overflowWrap: "anywhere" }}>{texture.displayName}</strong>
                        <span style={{ color: "#8992a3", fontSize: 8 }}>{texture.width} × {texture.height}px</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: 12, border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                    개별 탭 스프라이트가 없습니다. 이 버전에서는 주요 탭 텍스처 또는 통합 시트를 편집해 주세요.
                  </div>
                )}
              </div>
              {filteredCreativeInventoryTextures.length === 0 && (
                <div style={{ padding: 12, border: "1px solid #4c435f", borderRadius: 5, background: "#25212f", color: "#b4a9c8", fontSize: 9 }}>
                  검색 결과가 없습니다. 검색어를 지우거나 다른 이름으로 검색해 주세요.
                </div>
              )}
              <div style={{ padding: "8px 9px", border: "1px solid #3b414e", borderRadius: 5, background: "#191d25", color: "#8992a3", fontSize: 9, lineHeight: 1.5 }}>
                크리에이티브 아이템 목록과 탭 아이콘은 게임 데이터에 따라 내용이 달라집니다. 이 편집기는 리소스팩으로 바꿀 수 있는 GUI PNG와 스프라이트를 원본 픽셀 크기로 편집합니다.
              </div>
            </div>
          ) : isBookWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>책과 깃펜 / 작성된 책 GUI</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>책 화면의 배경을 원본 픽셀 크기로 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>공통 book.png</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 250, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {bookBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: `${bookBackgroundTexture.width} / ${bookBackgroundTexture.height}`, maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {bookPreviewBackgroundDataUrl ? (
                      <img src={bookPreviewBackgroundDataUrl} alt="Minecraft 책 GUI 배경 미리보기" title="클릭하여 책 GUI 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(bookBackgroundTexture, false, "책 UI")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === bookBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>책 GUI 미리보기를 준비하는 중...</div>
                    )}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>책 GUI 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 textures/gui/book.png를 찾지 못했습니다. 파일을 불러온 뒤 다시 선택해 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>책 배경 전체 픽셀 편집 · 원본 보호 레이어 · 투명 편집 레이어</span>
                <span>{bookBackgroundTexture ? `${bookBackgroundTexture.width} × ${bookBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 6 }}>
                <strong style={{ color: "#cbd2de", fontSize: 11 }}>책 페이지 전환 버튼</strong>
                <span style={{ color: "#8992a3", fontSize: 9, lineHeight: 1.45 }}>1.20.2 이후 버전의 페이지 이동 버튼은 별도 스프라이트입니다. 버튼 상태 이미지를 각각 열어 픽셀 편집할 수 있습니다.</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
                  {bookPageBackwardTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(bookPageBackwardTexture, false, "책 UI", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 4, padding: 6, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={bookPageBackwardTexture.dataUrl} alt="" draggable={false} style={{ width: 28, height: 28, imageRendering: "pixelated" }} /><strong style={{ fontSize: 8 }}>이전 페이지</strong><span style={{ color: "#8992a3", fontSize: 8 }}>기본</span></button>}
                  {bookPageBackwardHighlightedTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(bookPageBackwardHighlightedTexture, false, "책 UI", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 4, padding: 6, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={bookPageBackwardHighlightedTexture.dataUrl} alt="" draggable={false} style={{ width: 28, height: 28, imageRendering: "pixelated" }} /><strong style={{ fontSize: 8 }}>이전 페이지</strong><span style={{ color: "#8992a3", fontSize: 8 }}>강조</span></button>}
                  {bookPageForwardTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(bookPageForwardTexture, false, "책 UI", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 4, padding: 6, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={bookPageForwardTexture.dataUrl} alt="" draggable={false} style={{ width: 28, height: 28, imageRendering: "pixelated" }} /><strong style={{ fontSize: 8 }}>다음 페이지</strong><span style={{ color: "#8992a3", fontSize: 8 }}>기본</span></button>}
                  {bookPageForwardHighlightedTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(bookPageForwardHighlightedTexture, false, "책 UI", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 4, padding: 6, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={bookPageForwardHighlightedTexture.dataUrl} alt="" draggable={false} style={{ width: 28, height: 28, imageRendering: "pixelated" }} /><strong style={{ fontSize: 8 }}>다음 페이지</strong><span style={{ color: "#8992a3", fontSize: 8 }}>강조</span></button>}
                </div>
                {!bookPageBackwardTexture && !bookPageBackwardHighlightedTexture && !bookPageForwardTexture && !bookPageForwardHighlightedTexture && <div style={{ color: "#8992a3", fontSize: 9 }}>이 버전에는 페이지 버튼 스프라이트가 개별 파일로 제공되지 않습니다. 구버전은 위젯 통합 시트(widgets.png)에서 편집할 수 있습니다.</div>}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #4c435f", borderRadius: 6, background: "#25212f", color: "#b4a9c8", fontSize: 9, lineHeight: 1.5 }}>
                책 본문 글자와 페이지 내용은 Minecraft가 글꼴로 별도 렌더링합니다. 이 편집기는 책 배경 PNG와 페이지 전환 버튼 스프라이트를 편집합니다.
              </div>
            </div>
          ) : isCrafterWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>자동 제작기 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>3×3 입력 슬롯, 결과 미리보기, 플레이어 인벤토리를 실제 배치에 맞춰 편집합니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>Minecraft 1.21+</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 250, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {crafterBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {crafterPreviewBackgroundDataUrl ? (
                      <img src={crafterPreviewBackgroundDataUrl} alt="Minecraft 자동 제작기 GUI 미리보기" title="자동 제작기 배경 텍스처" onClick={() => void openVanillaHudTextureEditor(crafterBackgroundTexture, false, "자동 제작기")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === crafterBackgroundTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>자동 제작기 미리보기를 준비하는 중...</div>
                    )}
                    {crafterPreviewSlots.map((slot) => (
                      <button key={slot.id} type="button" title={`${slot.title} · 클릭하여 개별 편집`} aria-label={slot.title} onClick={() => handleInventorySlotClick(slot, "자동 제작기")} onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "자동 제작기"); }} style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}>
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>자동 제작기 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft 1.21 이상 JAR 또는 리소스팩 ZIP에서 crafter.png를 찾지 못했습니다. 파일을 불러온 뒤 다시 선택해 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>입력 9칸 · 결과 미리보기 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{crafterBackgroundTexture ? `${crafterBackgroundTexture.width} × ${crafterBackgroundTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
              <div style={{ flex: "0 0 auto", display: "grid", gap: 6 }}>
                <strong style={{ color: "#cbd2de", fontSize: 11 }}>자동 제작기 전용 스프라이트</strong>
                <span style={{ color: "#8992a3", fontSize: 9, lineHeight: 1.45 }}>슬롯 비활성 표시와 레드스톤 화살표 상태는 별도 텍스처입니다. 각 카드를 눌러 원본 픽셀을 직접 편집할 수 있습니다.</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 7 }}>
                  {crafterDisabledSlotTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(crafterDisabledSlotTexture, false, "자동 제작기", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 8, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={crafterDisabledSlotTexture.dataUrl} alt="" draggable={false} style={{ width: 36, height: 36, imageRendering: "pixelated" }} /><strong style={{ fontSize: 9 }}>비활성 슬롯</strong><span style={{ color: "#8992a3", fontSize: 8 }}>{crafterDisabledSlotTexture.width}×{crafterDisabledSlotTexture.height}px</span></button>}
                  {crafterPoweredRedstoneTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(crafterPoweredRedstoneTexture, false, "자동 제작기", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 8, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={crafterPoweredRedstoneTexture.dataUrl} alt="" draggable={false} style={{ width: 36, height: 36, imageRendering: "pixelated" }} /><strong style={{ fontSize: 9 }}>작동 중 화살표</strong><span style={{ color: "#8992a3", fontSize: 8 }}>{crafterPoweredRedstoneTexture.width}×{crafterPoweredRedstoneTexture.height}px</span></button>}
                  {crafterUnpoweredRedstoneTexture && <button type="button" onClick={() => void openVanillaHudTextureEditor(crafterUnpoweredRedstoneTexture, false, "자동 제작기", undefined, true)} style={{ minWidth: 0, display: "grid", justifyItems: "center", gap: 5, padding: 8, border: "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#cbd2de", cursor: "pointer" }}><img src={crafterUnpoweredRedstoneTexture.dataUrl} alt="" draggable={false} style={{ width: 36, height: 36, imageRendering: "pixelated" }} /><strong style={{ fontSize: 9 }}>대기 중 화살표</strong><span style={{ color: "#8992a3", fontSize: 8 }}>{crafterUnpoweredRedstoneTexture.width}×{crafterUnpoweredRedstoneTexture.height}px</span></button>}
                </div>
                {!crafterDisabledSlotTexture && !crafterPoweredRedstoneTexture && !crafterUnpoweredRedstoneTexture && <div style={{ color: "#8992a3", fontSize: 9 }}>이 버전에는 별도 자동 제작기 스프라이트가 없거나 통합 텍스처를 사용합니다. crafter.png 배경 편집은 계속 사용할 수 있습니다.</div>}
              </div>
            </div>
          ) : isCraftingWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>작업대 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>원본 배경 또는 각 제작 슬롯을 클릭하면 개별 픽셀 편집 화면이 열립니다</span>
                </div>
                <span style={{ padding: "5px 8px", border: "1px solid #454d5c", borderRadius: 4, color: "#b8c1d0", fontSize: 10 }}>3×3 제작 공간</span>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {craftingTableTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: "176 / 166", maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "#777" }}>
                    {craftingPreviewBackgroundDataUrl ? (
                      <img src={craftingPreviewBackgroundDataUrl} alt="Minecraft 작업대 GUI 미리보기" title="클릭하여 작업대 배경 텍스처 편집" onClick={() => void openVanillaHudTextureEditor(craftingTableTexture, false, "작업대")} draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === craftingTableTexture.path ? "2px solid #b69aff" : "none" }} />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>작업대 미리보기를 준비하는 중...</div>
                    )}
                    {craftingPreviewSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        title={`${slot.title} · 클릭하여 개별 편집`}
                        aria-label={slot.title}
                        onClick={() => handleInventorySlotClick(slot, "작업대")}
                        onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "작업대"); }}
                        style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / 166) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / 166) * 100}%`, padding: 0, border: "none", background: "transparent", cursor: "pointer", boxSizing: "border-box" }}
                      >
                        {inventorySlotArtwork[slot.id] && (
                          <img
                            src={inventorySlotArtwork[slot.id]}
                            alt=""
                            draggable={false}
                            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none" }}
                          />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>작업대 배경 텍스처를 찾을 수 없습니다.</strong>
                    Minecraft JAR 또는 리소스팩 ZIP에서 crafting_table.png를 찾지 못했습니다. 파일을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", padding: "7px 9px", border: "1px solid #3b414e", borderRadius: 6, background: "#191d25", color: "#8992a3", fontSize: 9, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>제작 재료 9칸 · 결과 1칸 · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{craftingTableTexture ? `${craftingTableTexture.width} × ${craftingTableTexture.height}px 원본` : "원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isChestWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 8, overflow: "hidden", background: "#20242d" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flex: "0 0 auto" }}>
                <div style={{ display: "grid", gap: 3 }}>
                  <strong style={{ color: "#e0e4ed", fontSize: 14 }}>상자 GUI 미리보기</strong>
                  <span style={{ color: "#8992a3", fontSize: 10 }}>상자 배경 또는 슬롯을 클릭하면 개별 픽셀 편집 화면이 열립니다</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <button type="button" onClick={() => setSelectedChestSize("single")} aria-pressed={selectedChestSize === "single"} style={{ padding: "6px 9px", border: selectedChestSize === "single" ? "1px solid #9273f2" : "1px solid #454d5c", borderRadius: 4, background: selectedChestSize === "single" ? "#39304f" : "#292e38", color: "#dce2ec", fontSize: 10, cursor: "pointer" }}>일반 상자 · 27칸</button>
                  <button type="button" onClick={() => setSelectedChestSize("double")} aria-pressed={selectedChestSize === "double"} style={{ padding: "6px 9px", border: selectedChestSize === "double" ? "1px solid #9273f2" : "1px solid #454d5c", borderRadius: 4, background: selectedChestSize === "double" ? "#39304f" : "#292e38", color: "#dce2ec", fontSize: 10, cursor: "pointer" }}>큰 상자 · 54칸</button>
                </div>
              </div>
              <div style={{ flex: "1 1 0", minHeight: 260, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "auto", padding: 10, background: "#191d25", border: "1px solid #3b414e", borderRadius: 6 }}>
                {chestBackgroundTexture ? (
                  <div style={{ position: "relative", width: "min(100%, 560px)", aspectRatio: `176 / ${chestGuiHeight}`, maxHeight: "100%", flex: "0 1 auto", overflow: "hidden", boxShadow: "0 8px 24px rgba(0,0,0,.35)", background: "linear-gradient(135deg,#777 0%,#555 100%)" }}>
                    {chestPreviewBackgroundDataUrl ? (
                      <img
                        src={chestPreviewBackgroundDataUrl}
                        alt={selectedChestSize === "single" ? "Minecraft 일반 상자 27칸 미리보기" : "Minecraft 큰 상자 54칸 미리보기"}
                        title="클릭하여 상자 배경 텍스처 편집"
                        onClick={() => void openVanillaHudTextureEditor(chestBackgroundTexture, false, "상자")}
                        draggable={false}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", cursor: "pointer", outline: selectedWorkbenchTexturePath === chestBackgroundTexture.path ? "2px solid #b69aff" : "none" }}
                      />
                    ) : (
                      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#c4cbd7", fontSize: 10 }}>상자 미리보기를 준비하는 중...</div>
                    )}
                    {chestPreviewSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        title={`${slot.title} · 클릭하여 개별 편집`}
                        onClick={() => handleInventorySlotClick(slot, "상자")}
                        onDoubleClick={(event) => { event.preventDefault(); void openVanillaInventorySlotEditor(slot, "상자"); }}
                        style={{ position: "absolute", left: `${(slot.x / 176) * 100}%`, top: `${(slot.y / chestGuiHeight) * 100}%`, width: `${(18 / 176) * 100}%`, height: `${(18 / chestGuiHeight) * 100}%`, padding: 0, border: "none", background: "transparent", boxSizing: "border-box", cursor: "pointer", zIndex: 2 }}
                      >
                        {/* 상자 원본 배경에 슬롯 테두리가 있으므로 클릭 영역만 투명하게 둡니다. */}
                        {inventorySlotArtwork[slot.id] && <img src={inventorySlotArtwork[slot.id]} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", imageRendering: "pixelated", pointerEvents: "none", zIndex: 3 }} />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ maxWidth: 360, color: "#a8b0be", fontSize: 11, lineHeight: 1.7, textAlign: "center" }}>
                    <strong style={{ display: "block", color: "#e0e4ed", marginBottom: 5 }}>상자 배경 텍스처를 찾을 수 없습니다.</strong>
                    현재 선택한 크기의 {selectedChestSize === "single" ? "generic_27.png" : "generic_54.png"}가 필요합니다. Minecraft JAR 또는 리소스팩 ZIP을 다시 불러와 주세요.
                  </div>
                )}
              </div>
              <div style={{ flex: "0 0 auto", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6, padding: "5px 2px 0", borderTop: "1px solid #343843", color: "#8992a3", fontSize: 9 }}>
                <span>{selectedChestSize === "single" ? "상자 27칸" : "상자 54칸"} · 플레이어 인벤토리 27칸 · 핫바 9칸</span>
                <span>{chestBackgroundTexture ? `${chestBackgroundTexture.width} × ${chestBackgroundTexture.height}px 원본` : "상자 원본 텍스처 없음"}</span>
              </div>
            </div>
          ) : isDispenserWorkbench ? (
            <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, boxSizing: "border-box", padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto", background: "#20242d" }}>
              <div style={{ display: "grid", gap: 4 }}>
                <strong style={{ color: "#e0e4ed", fontSize: 14 }}>발사기 · 공급기 텍스처</strong>
                <span style={{ color: "#8992a3", fontSize: 10, lineHeight: 1.5 }}>편집할 GUI 배경을 선택하면 중앙 캔버스에 원본 픽셀 크기로 엽니다.</span>
              </div>
              {dispenserBackgroundTexture ? (
                <button type="button" onClick={() => void openVanillaHudTextureEditor(dispenserBackgroundTexture, true, "발사기·공급기")} style={{ display: "grid", gridTemplateColumns: "68px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, border: selectedWorkbenchTexturePath === dispenserBackgroundTexture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#dce2ec", textAlign: "left", cursor: "pointer" }}>
                  <img src={dispenserBackgroundTexture.dataUrl} alt="" draggable={false} style={{ width: 68, height: 68, objectFit: "contain", imageRendering: "pixelated", background: "#30343f" }} />
                  <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                    <strong style={{ fontSize: 11 }}>발사기 · dispenser.png</strong>
                    <span style={{ color: "#8992a3", fontSize: 9 }}>{dispenserBackgroundTexture.width} × {dispenserBackgroundTexture.height}px</span>
                  </span>
                </button>
              ) : (
                <div style={{ padding: 8, border: "1px solid #414653", borderRadius: 5, color: "#8992a3", fontSize: 10 }}>dispenser.png를 찾지 못했습니다.</div>
              )}
              {dropperBackgroundTexture ? (
                <button type="button" onClick={() => void openVanillaHudTextureEditor(dropperBackgroundTexture, true, "발사기·공급기")} style={{ display: "grid", gridTemplateColumns: "68px minmax(0, 1fr)", alignItems: "center", gap: 9, padding: 8, border: selectedWorkbenchTexturePath === dropperBackgroundTexture.path ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 5, background: "#191d25", color: "#dce2ec", textAlign: "left", cursor: "pointer" }}>
                  <img src={dropperBackgroundTexture.dataUrl} alt="" draggable={false} style={{ width: 68, height: 68, objectFit: "contain", imageRendering: "pixelated", background: "#30343f" }} />
                  <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
                    <strong style={{ fontSize: 11 }}>공급기 · dropper.png</strong>
                    <span style={{ color: "#8992a3", fontSize: 9 }}>{dropperBackgroundTexture.width} × {dropperBackgroundTexture.height}px</span>
                  </span>
                </button>
              ) : (
                <div style={{ padding: 8, border: "1px solid #414653", borderRadius: 5, color: "#8992a3", fontSize: 10 }}>dropper.png를 찾지 못했습니다.</div>
              )}
            </div>
          ) : null}
          <div className="inspector" style={isVanillaWorkbench ? { flex: "0 0 310px", maxHeight: "42%", minHeight: 190, overflowY: "auto", borderTop: "1px solid #343843" } : undefined}>
            <div className="panel-heading">속성 검사기</div>
            <div className="inspector-tabs"><span className="inspector-tab active-inspector">속성</span><span className="inspector-tab">슬롯</span><span className="inspector-tab">액션</span></div>
            <div className="property-group">
              <div className="property-title">문서 정보</div>
              <label>이름</label><div className="property-value">{selected}</div>
              <label>작업 모드</label><div className="property-value">{mode === "vanilla" ? "Vanilla UI" : "Custom GUI"}</div>
              <label>캔버스 크기</label><div className="property-value">{canvasWidth} × {canvasHeight}px</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 7 }}>
                <label style={{ display: "grid", gap: 4 }}>너비 (px)
                  <input aria-label="캔버스 너비" type="number" min={1} max={MAX_CANVAS_SIDE} value={canvasSizeDraftWidth} onChange={(event) => setCanvasSizeDraftWidth(Number(event.target.value))} style={{ width: "100%", minWidth: 0, boxSizing: "border-box", padding: 6, border: "1px solid #414653", borderRadius: 4, background: "#191c23", color: "#c5cbd6", fontSize: 10 }} />
                </label>
                <label style={{ display: "grid", gap: 4 }}>높이 (px)
                  <input aria-label="캔버스 높이" type="number" min={1} max={MAX_CANVAS_SIDE} value={canvasSizeDraftHeight} onChange={(event) => setCanvasSizeDraftHeight(Number(event.target.value))} style={{ width: "100%", minWidth: 0, boxSizing: "border-box", padding: 6, border: "1px solid #414653", borderRadius: 4, background: "#191c23", color: "#c5cbd6", fontSize: 10 }} />
                </label>
              </div>
              <button onClick={applyCanvasSizeChange} style={{ width: "100%", marginTop: 6, padding: "7px 6px", border: "1px solid #66509b", borderRadius: 4, background: "#39304f", color: "#d7caff", fontSize: 10 }}>캔버스 크기 적용</button>
              <div className="layer-footer" style={{ padding: 0, borderTop: 0, marginTop: 6 }}>
                <button title="선택 영역이 아닌 캔버스 전체와 모든 레이어를 좌우 반전" onClick={() => flipEntireCanvas("horizontal")}>전체 좌우 반전 ↔</button>
                <button title="선택 영역이 아닌 캔버스 전체와 모든 레이어를 상하 반전" onClick={() => flipEntireCanvas("vertical")}>전체 상하 반전 ↕</button>
              </div>
              <div style={{ marginTop: 4, color: "#8992a3", fontSize: 9, lineHeight: 1.4 }}>최대 {MAX_CANVAS_SIDE} × {MAX_CANVAS_SIDE}px · 크기를 줄이면 바깥쪽 픽셀이 잘립니다. 전체 반전은 숨겨진 레이어에도 적용됩니다.</div>
              <label>확대 배율</label><div className="property-value">{zoom.toLocaleString()}%</div>
              <label>활성 레이어</label><div className="property-value">{layers.find((layer) => layer.id === activeLayerId)?.name ?? "없음"}</div>
              <label>선택 영역</label><div className="property-value">{selectionRect ? `${selectionRect.width} × ${selectionRect.height}px` : "없음"}</div>
              <div className="layer-footer" style={{ padding: 0, borderTop: 0, marginTop: 8 }}>
                <button title="Ctrl+A · 캔버스 전체 선택" onClick={selectAllCanvas}>전체 선택</button>
                <button disabled={!selectionRect} title="Delete · 선택 영역 삭제" onClick={deleteSelection}>삭제</button>
              </div>
              <div className="layer-footer" style={{ padding: 0, borderTop: 0, marginTop: 5 }}>
                <button disabled={!selectionRect} title="Ctrl+C · 선택 영역 복사" onClick={() => copySelectionToClipboard(false)}>복사</button>
                <button disabled={!selectionRect} title="Ctrl+X · 선택 영역 잘라내기" onClick={() => copySelectionToClipboard(true)}>잘라내기</button>
                <button disabled={!hasLayerClipboard} title="Ctrl+V · 새 레이어에 붙여넣기" onClick={pasteClipboardAsLayer}>붙여넣기</button>
              </div>
              <div className="layer-footer" style={{ padding: 0, borderTop: 0, marginTop: 5 }}>
                <button disabled={!selectionRect} title="선택 영역 좌우 반전" aria-label="선택 영역 좌우 반전" onClick={() => flipSelection("horizontal")}>좌우 반전 ↔</button>
                <button disabled={!selectionRect} title="선택 영역 상하 반전" aria-label="선택 영역 상하 반전" onClick={() => flipSelection("vertical")}>상하 반전 ↕</button>
              </div>
              <div className="layer-footer" style={{ padding: 0, borderTop: 0, marginTop: 5 }}>
                <button disabled={!selectionRect} title="선택 영역을 시계 방향으로 90도 회전" onClick={() => rotateSelection("clockwise")}>시계 방향 90° ↻</button>
                <button disabled={!selectionRect} title="선택 영역을 반시계 방향으로 90도 회전" onClick={() => rotateSelection("counterclockwise")}>반시계 90° ↺</button>
              </div>
              <button
                disabled={!selectionRect}
                title="보이는 모든 레이어를 합성해 선택 영역만 투명 PNG로 저장"
                onClick={downloadSelectionPng}
                style={{ width: "100%", marginTop: 6, padding: "7px 6px", border: "1px solid #66509b", borderRadius: 4, background: selectionRect ? "#39304f" : "#252a34", color: selectionRect ? "#d7caff" : "#747b88", fontSize: 10, cursor: selectionRect ? "pointer" : "not-allowed" }}
              >
                선택 영역 PNG 저장
              </button>
              <div style={{ marginTop: 10, padding: 8, border: "1px solid #3b414e", borderRadius: 4, background: "#191c23" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 7 }}>
                  <strong style={{ color: "#c5cbd6", fontSize: 10 }}>마우스로 정밀 이동</strong>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button type="button" disabled={!selectionRect} aria-pressed={selectionMoveStep === 1} onClick={() => setSelectionMoveStep(1)} style={{ padding: "4px 7px", border: selectionMoveStep === 1 ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 3, background: selectionMoveStep === 1 ? "#39304f" : "#252a34", color: selectionMoveStep === 1 ? "#e0d5ff" : "#aeb6c5", fontSize: 9 }}>1px</button>
                    <button type="button" disabled={!selectionRect} aria-pressed={selectionMoveStep === 10} onClick={() => setSelectionMoveStep(10)} style={{ padding: "4px 7px", border: selectionMoveStep === 10 ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 3, background: selectionMoveStep === 10 ? "#39304f" : "#252a34", color: selectionMoveStep === 10 ? "#e0d5ff" : "#aeb6c5", fontSize: 9 }}>10px</button>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 34px)", gridTemplateRows: "repeat(2, 30px)", justifyContent: "center", gap: 4 }}>
                  <span />
                  <button type="button" disabled={!selectionRect} title={`${selectionMoveStep}px 위로 이동`} aria-label={`${selectionMoveStep}px 위로 이동`} onClick={() => nudgeSelection(0, -selectionMoveStep)} style={{ border: "1px solid #414653", borderRadius: 4, background: "#252a34", color: "#d7dce7", fontSize: 15, cursor: selectionRect ? "pointer" : "not-allowed" }}>↑</button>
                  <span />
                  <button type="button" disabled={!selectionRect} title={`${selectionMoveStep}px 왼쪽으로 이동`} aria-label={`${selectionMoveStep}px 왼쪽으로 이동`} onClick={() => nudgeSelection(-selectionMoveStep, 0)} style={{ border: "1px solid #414653", borderRadius: 4, background: "#252a34", color: "#d7dce7", fontSize: 15, cursor: selectionRect ? "pointer" : "not-allowed" }}>←</button>
                  <button type="button" disabled={!selectionRect} title={`${selectionMoveStep}px 아래로 이동`} aria-label={`${selectionMoveStep}px 아래로 이동`} onClick={() => nudgeSelection(0, selectionMoveStep)} style={{ border: "1px solid #414653", borderRadius: 4, background: "#252a34", color: "#d7dce7", fontSize: 15, cursor: selectionRect ? "pointer" : "not-allowed" }}>↓</button>
                  <button type="button" disabled={!selectionRect} title={`${selectionMoveStep}px 오른쪽으로 이동`} aria-label={`${selectionMoveStep}px 오른쪽으로 이동`} onClick={() => nudgeSelection(selectionMoveStep, 0)} style={{ border: "1px solid #414653", borderRadius: 4, background: "#252a34", color: "#d7dce7", fontSize: 15, cursor: selectionRect ? "pointer" : "not-allowed" }}>→</button>
                </div>
                <div style={{ marginTop: 6, color: "#8992a3", fontSize: 9, textAlign: "center" }}>버튼을 클릭해 선택 영역을 {selectionMoveStep}px씩 이동합니다.</div>
              </div>
              <div style={{ marginTop: 6, color: "#8992a3", fontSize: 10, lineHeight: 1.5 }}>선택 영역 안쪽을 마우스로 드래그해 자유롭게 이동할 수도 있습니다. 방향키로 1px 이동 · Shift+방향키로 10px 이동 · Ctrl+A 전체 선택 · Delete 삭제 · Ctrl+C 복사 · Ctrl+X 잘라내기 · Ctrl+V 새 레이어 붙여넣기 · Esc 선택 해제</div>
            </div>

            <div className="property-group">
              <div className="property-title">색상 및 팔레트</div>
              <label>전경색</label>
              <div className="color-row"><input aria-label="전경색 선택" type="color" value={color} onChange={(event) => { setColor(event.target.value.toUpperCase()); setSelectedPaletteColor(null); }} style={{ width: 30, height: 24, padding: 0, border: 0, background: "transparent" }} /><strong>{color.toUpperCase()}</strong></div>
              <label>팔레트 색상 ({paletteColors.length}/{MAX_PALETTE_COLORS})</label>
              <div role="group" aria-label="색상 팔레트" style={{ display: "grid", gridTemplateColumns: "repeat(8, minmax(0, 1fr))", gap: 5, padding: 8, border: "1px solid #3b414e", borderRadius: 4, background: "#191c23" }}>
                {paletteColors.map((paletteColor) => {
                  const isSelected = selectedPaletteColor === paletteColor;
                  return <button key={paletteColor} type="button" title={`${paletteColor} 선택`} aria-label={`${paletteColor} 색상 선택`} aria-pressed={isSelected} onClick={() => choosePaletteColor(paletteColor)} style={{ width: "100%", aspectRatio: "1", minWidth: 0, padding: 0, border: isSelected ? "2px solid #ffffff" : "1px solid #707887", borderRadius: 3, background: paletteColor, boxShadow: isSelected ? "0 0 0 2px #9273f2" : "none" }} />;
                })}
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                <button onClick={addCurrentColorToPalette} style={{ flex: 1, padding: "6px 4px", border: "1px solid #414653", borderRadius: 4, background: "#30343f", color: "#c5cbd6", fontSize: 10 }}>현재 색상 추가</button>
                <button onClick={removeSelectedPaletteColor} disabled={!selectedPaletteColor} style={{ flex: 1, padding: "6px 4px", border: "1px solid #414653", borderRadius: 4, background: "#30343f", color: "#c5cbd6", fontSize: 10, opacity: selectedPaletteColor ? 1 : 0.45 }}>선택 색상 삭제</button>
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                <button onClick={savePalette} style={{ flex: 1, padding: "6px 4px", border: "1px solid #66509b", borderRadius: 4, background: "#39304f", color: "#d7caff", fontSize: 10 }}>팔레트 저장</button>
                <button onClick={loadPalette} style={{ flex: 1, padding: "6px 4px", border: "1px solid #414653", borderRadius: 4, background: "#30343f", color: "#c5cbd6", fontSize: 10 }}>저장본 불러오기</button>
              </div>
              <label>현재 레이어 색상 교체</label>
              <div className="color-row"><input aria-label="교체할 기존 색상" type="color" value={replaceSourceColor} onChange={(event) => setReplaceSourceColor(event.target.value.toUpperCase())} style={{ width: 30, height: 24, padding: 0, border: 0, background: "transparent" }} /><span>{replaceSourceColor.toUpperCase()} → {color.toUpperCase()}</span></div>
              <label style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>색상 허용 오차 <strong>{replaceTolerance}</strong></label>
              <input
                aria-label="색상 교체 허용 오차"
                type="range"
                min={0}
                max={255}
                step={1}
                value={replaceTolerance}
                onChange={(event) => setReplaceTolerance(Number(event.target.value))}
                style={{ width: "100%", accentColor: "#9273f2" }}
              />
              <button onClick={replaceActiveLayerColor} style={{ width: "100%", marginTop: 6, padding: "7px 6px", border: "1px solid #414653", borderRadius: 4, background: "#30343f", color: "#c5cbd6", fontSize: 10 }}>색상 일괄 교체</button>
              <div style={{ marginTop: 5, color: "#8992a3", fontSize: 10, lineHeight: 1.5 }}>0은 정확히 같은 색만 교체하고, 값을 높이면 RGB 각 채널의 색상 차이가 설정값 이하인 픽셀도 함께 바꿉니다. 투명도는 유지됩니다.</div>
            </div>

            <div className="property-group">
              <div className="property-title">그리기 설정</div>
              <label>브러시 불투명도: {brushOpacity}%</label>
              <input aria-label="브러시 불투명도" type="range" min={1} max={100} step={1} value={brushOpacity} onChange={(event) => setBrushOpacity(Number(event.target.value))} style={{ width: "100%", accentColor: "#9273f2" }} />
              <label>브러시 크기: {brushSize}px</label>
              <div className="property-value" style={{ display: "flex", alignItems: "center", gap: 8 }}><button onClick={() => setBrushSize((value) => Math.max(1, value - 1))}>−</button><strong>{brushSize} px</strong><button onClick={() => setBrushSize((value) => Math.min(MAX_BRUSH_SIZE, value + 1))}>＋</button></div>
              <input aria-label="브러시 크기" type="range" min={1} max={MAX_BRUSH_SIZE} step={1} value={brushSize} onChange={(event) => setBrushSize(Number(event.target.value))} style={{ width: "100%", marginTop: 10, accentColor: "#9273f2" }} />
              <label style={{ marginTop: 10 }}>브러시 모양</label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <button type="button" aria-pressed={brushShape === "square"} onClick={() => setBrushShape("square")} style={{ padding: "6px 5px", border: brushShape === "square" ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 4, background: brushShape === "square" ? "#39304f" : "#252a34", color: "#dce2ec", fontSize: 10 }}>사각 브러시</button>
                <button type="button" aria-pressed={brushShape === "circle"} onClick={() => setBrushShape("circle")} style={{ padding: "6px 5px", border: brushShape === "circle" ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 4, background: brushShape === "circle" ? "#39304f" : "#252a34", color: "#dce2ec", fontSize: 10 }}>원형 브러시</button>
              </div>
              <label style={{ marginTop: 10 }}>사각형·타원 도형 방식</label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <button type="button" aria-pressed={shapeFillMode === "outline"} onClick={() => setShapeFillMode("outline")} style={{ padding: "6px 5px", border: shapeFillMode === "outline" ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 4, background: shapeFillMode === "outline" ? "#39304f" : "#252a34", color: "#dce2ec", fontSize: 10 }}>테두리만</button>
                <button type="button" aria-pressed={shapeFillMode === "filled"} onClick={() => setShapeFillMode("filled")} style={{ padding: "6px 5px", border: shapeFillMode === "filled" ? "1px solid #9273f2" : "1px solid #414653", borderRadius: 4, background: shapeFillMode === "filled" ? "#39304f" : "#252a34", color: "#dce2ec", fontSize: 10 }}>내부 채우기</button>
              </div>
              <label style={{ display: "flex", justifyContent: "space-between", marginTop: 10 }}>채우기 허용 오차 <strong>{fillTolerance}</strong></label>
              <input aria-label="페인트 통 허용 오차" type="range" min={0} max={255} step={1} value={fillTolerance} onChange={(event) => setFillTolerance(Number(event.target.value))} style={{ width: "100%", accentColor: "#9273f2" }} />
              <div style={{ color: "#8992a3", fontSize: 9, lineHeight: 1.4 }}>0은 같은 색만 채우고, 값을 높이면 비슷한 색상도 함께 채웁니다. 원형 브러시는 연필과 지우개에 공통 적용됩니다.</div>
              <label style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 10, cursor: tool === "pencil" && brushSize === 1 ? "pointer" : "not-allowed" }}>
                <input
                  aria-label="픽셀 퍼펙트 연필"
                  type="checkbox"
                  checked={pixelPerfectEnabled}
                  disabled={tool !== "pencil" || brushSize !== 1 || isVanillaWorkbench}
                  onChange={(event) => setPixelPerfectEnabled(event.target.checked)}
                />
                <strong style={{ color: pixelPerfectEnabled ? "#d7caff" : "#c5cbd6" }}>픽셀 퍼펙트</strong>
                <span style={{ color: "#8992a3", fontSize: 9 }}>Aseprite 스타일</span>
              </label>
              <div style={{ marginTop: 4, color: "#8992a3", fontSize: 9, lineHeight: 1.45 }}>
                {isVanillaWorkbench ? "원본 GUI 텍스처의 픽셀 단위로 편집합니다." : "1px 연필의 직각 꺾임에서 불필요한 코너 픽셀을 정리합니다. 연필 도구와 브러시 1px에서 사용할 수 있습니다."}
              </div>
              <label>브러시 단축키</label><div className="property-value">[ 감소　 /　 ] 증가</div>
              <label>격자 표시</label><div className="property-value">{showGrid ? "켜짐" : "꺼짐"}</div>
            </div>
          </div>

          <div className="layers-panel" style={isVanillaWorkbench ? { flex: "0 0 165px", height: 165, maxHeight: 165, minHeight: 140, overflowY: "auto", borderTop: "1px solid #343843" } : undefined}>
            <div className="panel-heading"><span>레이어 ({layers.length})</span><button className="layer-add" onClick={addLayer} title="새 레이어 추가">＋</button></div>
            <div className="layers-list">
              {[...layers].reverse().map((layer) => {
                const layerIndex = layers.findIndex((item) => item.id === layer.id);
                return <div key={layer.id} className={activeLayerId === layer.id ? "layer-row active-layer-row" : "layer-row"}>
                  <button className="layer-control" title={layer.visible ? "레이어 숨기기" : "레이어 표시"} onClick={() => toggleLayerVisibility(layer.id)}>{layer.visible ? "◉" : "○"}</button>
                  <button className="layer-control" title={layer.locked ? "잠금 해제" : "레이어 잠금"} aria-label={`${layer.name} ${layer.locked ? "잠금 해제" : "잠금"}`} onClick={() => toggleLayerLock(layer.id)}>{layer.locked ? "🔒" : "🔓"}</button>
                  <button className="layer-control" title={layer.alphaLocked ? "투명 픽셀 잠금 해제" : "투명 픽셀 잠금"} aria-label={`${layer.name} ${layer.alphaLocked ? "투명 픽셀 잠금 해제" : "투명 픽셀 잠금"}`} aria-pressed={layer.alphaLocked} onClick={() => toggleLayerAlphaLock(layer.id)} style={layer.alphaLocked ? { color: "#e0d4ff", background: "#493963", borderColor: "#8b70c4" } : undefined}>α</button>
                  <button className="layer-control" title="레이어 위로" aria-label={`${layer.name} 레이어 위로`} disabled={layerIndex === layers.length - 1} onClick={() => moveLayer(layer.id, "up")}>↑</button>
                  <button className="layer-control" title="레이어 아래로" aria-label={`${layer.name} 레이어 아래로`} disabled={layerIndex === 0} onClick={() => moveLayer(layer.id, "down")}>↓</button>
                  {editingLayerId === layer.id ? <div className="layer-rename-editor">
                    <input className="layer-rename-input" aria-label="새 레이어 이름" value={editingLayerName} onChange={(event) => setEditingLayerName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitLayerRename(layer.id); } if (event.key === "Escape") { event.preventDefault(); cancelLayerRename(); } }} autoFocus maxLength={48} />
                    <button className="layer-control rename-confirm" title="이름 저장" onClick={() => commitLayerRename(layer.id)}>✓</button>
                    <button className="layer-control" title="취소" onClick={cancelLayerRename}>×</button>
                  </div> : <button className="layer-name" onClick={() => { activeLayerRef.current = layer.id; setActiveLayerId(layer.id); }}>{layer.name}</button>}
                  {editingLayerId !== layer.id && <button className="layer-control" title="이름 변경" onClick={() => startRenameLayer(layer.id)}>✎</button>}
                  <button className="layer-control" title="복제" onClick={() => duplicateLayer(layer.id)}>▣</button>
                  <button className="layer-control danger" title="삭제" onClick={() => deleteLayer(layer.id)}>×</button>
                </div>;
              })}
            </div>
            <div className="layer-footer"><button title="활성 레이어를 바로 아래 레이어와 병합" onClick={() => mergeLayerDown(activeLayerId)}>병합 ↓</button><button onClick={() => duplicateLayer(activeLayerId)}>복제</button><button onClick={() => deleteLayer(activeLayerId)}>삭제</button></div>
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #343a46" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5, color: "#c5cbd6", fontSize: 10 }}>
                <span>선택 레이어 불투명도</span>
                <strong>{activeLayer?.opacity ?? 100}%</strong>
              </div>
              <input
                aria-label="선택 레이어 불투명도"
                type="range"
                min={0}
                max={100}
                step={1}
                value={activeLayer?.opacity ?? 100}
                disabled={!activeLayer}
                onChange={(event) => { if (activeLayer) setLayerOpacity(activeLayer.id, Number(event.target.value)); }}
                onPointerUp={commitLayerOpacityChange}
                onPointerCancel={commitLayerOpacityChange}
                onKeyUp={commitLayerOpacityChange}
                onBlur={commitLayerOpacityChange}
                style={{ width: "100%", accentColor: "#9273f2" }}
              />
              <div style={{ marginTop: 5, color: "#8992a3", fontSize: 9, lineHeight: 1.45 }}>α 잠금: 투명 영역은 보호하고 기존 픽셀에만 그립니다.</div>
            </div>
          </div>
        </aside>
      </div>

      <footer className="global-status"><span>● MGUI Studio</span><span>{mode === "vanilla" ? "Vanilla UI" : "Custom GUI"}</span><span>{selected}</span><span className="global-right">{notice} · 기록 {historyRef.current.length}/51</span></footer>
    </main>
  );
}

export default App;
