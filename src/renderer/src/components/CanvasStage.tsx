import { memo, useCallback, useEffect, useRef, type DragEvent as ReactDragEvent, type PointerEvent } from "react";
import { getMaterialFallbackIcon } from "../data/item-catalogue";
import { COMPACT_GUI_FOOTER_HEIGHT, getCustomFontFamilyName, type GuiCustomFont, type GuiDesignObject, type GuiFontFamily, type GuiSlot, type GuiVerticalAlign } from "../types/gui";

type Point = { x: number; y: number };
type SnapGuide = { axis: "x" | "y"; value: number };
type SlotDragState = {
  kind: "slot"; pointerId: number; id: string; start: Point; origin: Point;
  originIndex: number; preview: Point; targetIndex: number | null;
};
type TextDragState = {
  kind: "text"; pointerId: number; id: string; start: Point; origin: Point;
  preview: Point; width: number; height: number; guides: SnapGuide[];
};
type ObjectDragState = {
  kind: "object"; pointerId: number; id: string; start: Point; origin: Point;
  preview: Point; width: number; height: number; mode: "move" | "resize"; guides: SnapGuide[];
};
type DrawObjectState = {
  kind: "draw-object"; pointerId: number; objectKind: "button" | "merged-field";
  start: Point; current: Point; guides: SnapGuide[];
};
type HideSlotsState = { kind: "hide-slots"; pointerId: number; start: Point; current: Point };
type DragState = SlotDragState | TextDragState | ObjectDragState | DrawObjectState | HideSlotsState;
type CanvasTool = "select" | "text" | "merge" | "button" | "hide-slots";
type GameTexture = { dataUrl: string; width: number; height: number; path: string } | null;

interface CanvasStageProps {
  slots: GuiSlot[];
  designObjects: GuiDesignObject[];
  rows: number;
  title: string;
  titleFontFamily: GuiFontFamily;
  titleBold: boolean;
  titleShadow: boolean;
  customFonts: GuiCustomFont[];
  selectedSlotId: string | null;
  selectedTextId: string | null;
  selectedObjectId: string | null;
  zoom: number;
  showPixelGrid: boolean;
  snapEnabled: boolean;
  showAlignmentGuides: boolean;
  showSlotNumbers: boolean;
  hiddenSlotIndices: number[];
  showHiddenSlotGuides: boolean;
  showPlayerInventory: boolean;
  background: string;
  activeTool: CanvasTool;
  activeMaterial: string | null;
  itemTextures: Record<string, string[]>;
  itemLabels: Record<string, string>;
  chestTexture: GameTexture;
  onSelectSlot: (slotId: string | null) => void;
  onSelectText: (textId: string | null) => void;
  onSelectObject: (objectId: string | null) => void;
  onCreateText: (x: number, y: number) => void;
  onCreateDesignObject: (kind: "button" | "merged-field", rect: { x: number; y: number; width: number; height: number }, slotIndices: number[]) => void;
  onPlaceItem: (slotIndex: number, material: string) => void;
  onMoveSlot: (slotId: string, targetSlotIndex: number) => void;
  onToggleHiddenSlots: (slotIndices: number[]) => void;
  onMoveText: (textId: string, x: number, y: number) => void;
  onMoveObject: (objectId: string, patch: Partial<Pick<GuiDesignObject, "x" | "y" | "width" | "height">>) => void;
}

const SIZE = 256;
const FRAME_WIDTH = 176;
const SLOT_SIZE = 18;
const FONT_STACK = '"Malgun Gothic", "맑은 고딕", "Segoe UI", sans-serif';
const TEXT_RENDER_SCALE = 4;

function getFontStack(family: GuiFontFamily = "malgun", customFonts: GuiCustomFont[] = []): string {
  if (family.startsWith("custom:")) {
    const id = family.slice("custom:".length);
    const font = customFonts.find((entry) => entry.id === id);
    if (font) return `"${getCustomFontFamilyName(font.id)}", "Malgun Gothic", "맑은 고딕", sans-serif`;
  }
  switch (family) {
    case "malgun": return '"Malgun Gothic", "맑은 고딕", "Segoe UI", sans-serif';
    case "segoe": return '"Segoe UI", "Malgun Gothic", "맑은 고딕", sans-serif';
    case "arial": return 'Arial, "Malgun Gothic", "맑은 고딕", sans-serif';
    case "gulim": return 'Gulim, "굴림", "Malgun Gothic", sans-serif';
    case "consolas": return 'Consolas, "Malgun Gothic", "맑은 고딕", monospace';
    default: return '"Minecraft", "Minecraftia", "Mojangles", "Courier New", "Malgun Gothic", "맑은 고딕", monospace';
  }
}
const MINECRAFT_COLORS: Record<string, string> = {
  "0": "#000000", "1": "#0000aa", "2": "#00aa00", "3": "#00aaaa",
  "4": "#aa0000", "5": "#aa00aa", "6": "#ffaa00", "7": "#aaaaaa",
  "8": "#555555", "9": "#5555ff", a: "#55ff55", b: "#55ffff",
  c: "#ff5555", d: "#ff55ff", e: "#ffff55", f: "#ffffff"
};

function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }

function getInventoryLayout(rows: number, showPlayerInventory: boolean) {
  const safeRows = Math.max(1, Math.min(6, Math.trunc(rows)));
  // Match Minecraft's generic_54.png composition:
  // upper container panel = rows * 18 + 17 px; player panel = 96 px.
  // Minecraft places the player panel at destination Y = rows * 18 + 17,
  // while its source region starts at texture Y = 126.
  const containerSectionHeight = safeRows * SLOT_SIZE + 17;
  const frameHeight = showPlayerInventory
    ? 114 + safeRows * SLOT_SIZE
    : containerSectionHeight + COMPACT_GUI_FOOTER_HEIGHT;
  const frameX = Math.round((SIZE - FRAME_WIDTH) / 2);
  const frameY = Math.round((SIZE - frameHeight) / 2);
  return {
    frameX,
    frameY,
    frameWidth: FRAME_WIDTH,
    frameHeight,
    containerSectionHeight,
    blankFooterHeight: showPlayerInventory ? 0 : COMPACT_GUI_FOOTER_HEIGHT,
    playerSectionY: frameY + containerSectionHeight,
    gridX: frameX + 7,
    gridY: frameY + 17
  };
}

function getCanvasPoint(event: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  return { x: ((event.clientX - bounds.left) / bounds.width) * SIZE, y: ((event.clientY - bounds.top) / bounds.height) * SIZE };
}

function findInventoryIndex(point: Point, rows: number, showPlayerInventory: boolean): number {
  const layout = getInventoryLayout(rows, showPlayerInventory);
  const localX = point.x - layout.gridX;
  const localY = point.y - layout.gridY;
  if (localX < 0 || localY < 0) return -1;
  const column = Math.floor(localX / SLOT_SIZE);
  const row = Math.floor(localY / SLOT_SIZE);
  if (column < 0 || column >= 9 || row < 0 || row >= rows) return -1;
  return row * 9 + column;
}

function getInventorySlotPosition(slotIndex: number, rows: number, showPlayerInventory: boolean): Point {
  const layout = getInventoryLayout(rows, showPlayerInventory);
  return { x: layout.gridX + (slotIndex % 9) * SLOT_SIZE, y: layout.gridY + Math.floor(slotIndex / 9) * SLOT_SIZE };
}

function findSlotAt(slots: GuiSlot[], point: Point, hiddenSlotIndices: number[] = []): GuiSlot | undefined {
  for (let index = slots.length - 1; index >= 0; index -= 1) {
    const slot = slots[index];
    if (hiddenSlotIndices.includes(slot.slotIndex)) continue;
    if (point.x >= slot.x && point.x <= slot.x + slot.width && point.y >= slot.y && point.y <= slot.y + slot.height) return slot;
  }
  return undefined;
}
function findObjectAt(objects: GuiDesignObject[], point: Point): GuiDesignObject | undefined {
  for (let index = objects.length - 1; index >= 0; index -= 1) {
    const object = objects[index];
    if (object.visible && point.x >= object.x && point.x <= object.x + object.width && point.y >= object.y && point.y <= object.y + object.height) return object;
  }
  return undefined;
}

function drawRichMinecraftText(
  context: CanvasRenderingContext2D,
  value: string,
  rect: { x: number; y: number; width: number; height: number },
  options: { fontSize: number; color: string; fontFamily?: GuiFontFamily; customFonts?: GuiCustomFont[]; bold?: boolean; align?: "left" | "center" | "right"; verticalAlign?: GuiVerticalAlign; shadow?: boolean; maxLines?: number }
): number {
  const fontSize = clamp(options.fontSize, 6, 32);
  const align = options.align ?? "left";
  const fontStack = getFontStack(options.fontFamily, options.customFonts);
  type Run = { text: string; color: string; bold: boolean };
  type Line = { runs: Run[]; width: number; ascent: number; descent: number };
  const createLine = (): Line => ({ runs: [], width: 0, ascent: 0, descent: 0 });
  const lines: Line[] = [createLine()];
  let color = options.color;
  let bold = Boolean(options.bold);
  const setFont = (isBold: boolean) => {
    context.font = `${isBold ? "700 " : "400 "}${fontSize}px ${fontStack}`;
  };

  const append = (character: string) => {
    if (!character) return;
    const currentLine = lines[lines.length - 1];
    const last = currentLine.runs[currentLine.runs.length - 1];
    if (last && last.color === color && last.bold === bold) last.text += character;
    else currentLine.runs.push({ text: character, color, bold });
  };

  // Parse Minecraft colour/bold codes and wrap by the selected font's real
  // advance width. Newlines are retained as explicit line breaks.
  const chars = Array.from(value ?? "");
  for (let index = 0; index < chars.length; index += 1) {
    const character = chars[index];
    if ((character === "&" || character === "§") && index + 1 < chars.length) {
      const code = chars[index + 1].toLowerCase();
      if (MINECRAFT_COLORS[code]) { color = MINECRAFT_COLORS[code]; bold = false; index += 1; continue; }
      if (code === "l") { bold = true; index += 1; continue; }
      if (code === "r") { color = options.color; bold = Boolean(options.bold); index += 1; continue; }
    }
    if (character === "\n") { lines.push(createLine()); continue; }

    setFont(bold);
    const currentLine = lines[lines.length - 1];
    const characterWidth = context.measureText(character).width;
    if (currentLine.width > 0 && currentLine.width + characterWidth > rect.width) {
      lines.push(createLine());
    }
    append(character);
    lines[lines.length - 1].width += characterWidth;
  }

  // Measure actual ink bounds, not the CSS/em line box. The old implementation
  // vertically aligned a 13px line box inside a 13px text box, so middle and
  // bottom alignment had a zero offset. Actual glyph metrics make alignment
  // move even in compact Minecraft-sized buttons and headers.
  const fallbackAscent = fontSize * 0.8;
  const fallbackDescent = fontSize * 0.2;
  for (const line of lines) {
    line.width = 0;
    for (const run of line.runs) {
      setFont(run.bold);
      const metrics = context.measureText(run.text) as TextMetrics & {
        fontBoundingBoxAscent?: number;
        fontBoundingBoxDescent?: number;
      };
      line.width += metrics.width;
      const actualAscent = Number.isFinite(metrics.actualBoundingBoxAscent) ? metrics.actualBoundingBoxAscent : undefined;
      const actualDescent = Number.isFinite(metrics.actualBoundingBoxDescent) ? metrics.actualBoundingBoxDescent : undefined;
      const fontAscent = Number.isFinite(metrics.fontBoundingBoxAscent) ? metrics.fontBoundingBoxAscent : undefined;
      const fontDescent = Number.isFinite(metrics.fontBoundingBoxDescent) ? metrics.fontBoundingBoxDescent : undefined;
      line.ascent = Math.max(line.ascent, (actualAscent !== undefined && actualAscent > 0) ? actualAscent : (fontAscent ?? fallbackAscent));
      line.descent = Math.max(line.descent, (actualDescent !== undefined) ? Math.max(0, actualDescent) : (fontDescent ?? fallbackDescent));
    }
    // Empty lines still occupy the correct line height.
    if (line.runs.length === 0) {
      line.ascent = fallbackAscent;
      line.descent = fallbackDescent;
    }
  }

  const maxAscent = Math.max(fallbackAscent, ...lines.map((line) => line.ascent));
  const maxDescent = Math.max(0, ...lines.map((line) => line.descent));
  const glyphHeight = maxAscent + maxDescent;
  const lineHeight = Math.max(Math.ceil(fontSize * 1.35), Math.ceil(glyphHeight + 2));
  const safeInset = rect.height >= 4 ? 1 : 0;
  const innerHeight = Math.max(0, rect.height - safeInset * 2);
  const maxLinesByHeight = Math.max(1, 1 + Math.floor(Math.max(0, innerHeight - glyphHeight) / lineHeight));
  const allowedLines = Math.max(1, Math.min(options.maxLines ?? 100, maxLinesByHeight));
  const visibleLines = lines.slice(0, allowedLines);
  const visibleTextHeight = visibleLines.length > 0
    ? glyphHeight + (visibleLines.length - 1) * lineHeight
    : 0;

  const verticalAlign = options.verticalAlign ?? "top";
  const freeVerticalSpace = Math.max(0, innerHeight - visibleTextHeight);
  const verticalOffset = verticalAlign === "middle"
    ? freeVerticalSpace / 2
    : verticalAlign === "bottom"
      ? freeVerticalSpace
      : 0;

  context.save();
  context.beginPath();
  context.rect(rect.x, rect.y, rect.width, rect.height);
  context.clip();
  // Use an alphabetic baseline computed from measured glyph ascent. This adds
  // a 1px safety inset and prevents Hangul/accent glyphs from being clipped at
  // the top edge by browser-specific `textBaseline = "top"` metrics.
  context.textBaseline = "alphabetic";
  for (let lineIndex = 0; lineIndex < visibleLines.length; lineIndex += 1) {
    const line = visibleLines[lineIndex];
    let cursorX = align === "center"
      ? rect.x + (rect.width - line.width) / 2
      : align === "right"
        ? rect.x + rect.width - line.width
        : rect.x;
    const baselineY = rect.y + safeInset + verticalOffset + maxAscent + lineIndex * lineHeight;
    for (const run of line.runs) {
      setFont(run.bold);
      context.fillStyle = "rgba(16,16,16,.8)";
      if (options.shadow !== false) context.fillText(run.text, cursorX + 1, baselineY + 1);
      context.fillStyle = run.color;
      context.fillText(run.text, cursorX, baselineY);
      cursorX += context.measureText(run.text).width;
    }
  }
  context.restore();

  if (lines.length > allowedLines && rect.width >= 8 && rect.height >= 8) {
    context.save();
    context.fillStyle = "#d34c4c";
    context.fillRect(rect.x + rect.width - 5, rect.y + rect.height - 5, 5, 5);
    context.fillStyle = "#ffffff";
    context.font = `bold 5px ${FONT_STACK}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("!", rect.x + rect.width - 2.5, rect.y + rect.height - 2.5);
    context.restore();
  }

  return visibleTextHeight;
}

function drawItemIcon(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  textureUrls: string[] | undefined,
  tint: string | undefined,
  cache: Map<string, HTMLImageElement>,
  tintedCache: Map<string, HTMLCanvasElement>,
  onImageReady: () => void,
  fallbackIcon: string
) {
  if (!textureUrls || textureUrls.length === 0) {
    context.save();
    context.fillStyle = "#252b34";
    context.fillRect(x, y, 16, 16);
    context.strokeStyle = "#657386";
    context.lineWidth = 1;
    context.strokeRect(x + 0.5, y + 0.5, 15, 15);
    context.font = '12px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(fallbackIcon, x + 8, y + 8);
    context.restore();
    return;
  }

  const normalizedTint = typeof tint === "string" && /^#[0-9a-fA-F]{6}$/.test(tint)
    ? tint.toUpperCase()
    : undefined;

  for (const textureUrl of textureUrls) {
    let image = cache.get(textureUrl);
    if (!image) {
      image = new Image();
      cache.set(textureUrl, image);
      image.onload = onImageReady;
      image.onerror = onImageReady;
      image.src = textureUrl;
    }
    if (!image.complete || image.naturalWidth <= 0) continue;

    context.imageSmoothingEnabled = false;
    if (!normalizedTint) {
      context.drawImage(image, x, y, 16, 16);
      continue;
    }

    // Cache a tinted copy per source texture and RGB value. Multiply preserves
    // the original pixel shading; destination-in restores the source alpha.
    const tintKey = `${normalizedTint}|${textureUrl}`;
    let tintedImage = tintedCache.get(tintKey);
    if (!tintedImage) {
      const tintedCanvas = document.createElement("canvas");
      tintedCanvas.width = 16;
      tintedCanvas.height = 16;
      const tintContext = tintedCanvas.getContext("2d");
      if (tintContext) {
        tintContext.imageSmoothingEnabled = false;
        tintContext.drawImage(image, 0, 0, 16, 16);
        tintContext.globalCompositeOperation = "multiply";
        tintContext.fillStyle = normalizedTint;
        tintContext.fillRect(0, 0, 16, 16);
        tintContext.globalCompositeOperation = "destination-in";
        tintContext.drawImage(image, 0, 0, 16, 16);
        tintedCache.set(tintKey, tintedCanvas);
        tintedImage = tintedCanvas;
      }
    }
    if (tintedImage) context.drawImage(tintedImage, x, y, 16, 16);
  }
}

function drawDesignObject(
  context: CanvasRenderingContext2D,
  textContext: CanvasRenderingContext2D,
  object: GuiDesignObject,
  position: Point,
  selected: boolean,
  imageCache: Map<string, HTMLImageElement>,
  onImageReady: () => void,
  customFonts: GuiCustomFont[]
) {
  if (!object.visible) return;
  context.save();
  if (object.kind === "text") {
    drawRichMinecraftText(textContext, object.text, { x: position.x, y: position.y, width: object.width, height: object.height }, { fontSize: object.fontSize, fontFamily: object.fontFamily, customFonts, color: object.color, bold: object.bold, align: object.align, verticalAlign: object.verticalAlign, shadow: object.shadow });
  } else if (object.kind === "header") {
    context.fillStyle = object.backgroundColor; context.fillRect(position.x, position.y, object.width, object.height);
    context.strokeStyle = object.borderColor; context.lineWidth = 1; context.strokeRect(position.x + 0.5, position.y + 0.5, object.width - 1, object.height - 1);
    context.fillStyle = "rgba(255,255,255,.22)"; context.fillRect(position.x + 2, position.y + 2, Math.max(0, object.width - 4), 1);
    drawRichMinecraftText(textContext, object.text, { x: position.x + 3, y: position.y + 3, width: object.width - 6, height: object.height - 6 }, { fontSize: object.fontSize, fontFamily: object.fontFamily, customFonts, color: object.textColor, bold: object.bold, align: object.align, verticalAlign: object.verticalAlign, shadow: object.shadow, maxLines: 2 });
  } else if (object.kind === "merged-field") {
    context.globalAlpha = object.opacity;
    context.fillStyle = object.backgroundColor; context.fillRect(position.x, position.y, object.width, object.height);
    context.globalAlpha = Math.min(1, object.opacity + 0.45);
    context.strokeStyle = object.borderColor; context.lineWidth = 1; context.setLineDash([3, 2]);
    context.strokeRect(position.x + 0.5, position.y + 0.5, object.width - 1, object.height - 1);
    context.globalAlpha = 1;
    if (object.label.trim()) drawRichMinecraftText(textContext, object.label, { x: position.x + 3, y: position.y + 3, width: object.width - 6, height: object.height - 6 }, { fontSize: object.fontSize, fontFamily: object.fontFamily, customFonts, color: object.textColor, bold: object.bold, align: "center", verticalAlign: object.verticalAlign, shadow: object.shadow, maxLines: 2 });
  } else if (object.kind === "button") {
    const isDisabledPreview = object.visualState === "disabled";
    context.save();
    context.globalAlpha = isDisabledPreview ? 0.55 : 1;
    if (object.buttonStyle === "outline") {
      context.globalAlpha *= 0.14;
      context.fillStyle = object.backgroundColor;
      context.fillRect(position.x, position.y, object.width, object.height);
      context.globalAlpha = isDisabledPreview ? 0.55 : 1;
      context.strokeStyle = object.borderColor;
      context.lineWidth = 1.25;
      context.strokeRect(position.x + 0.625, position.y + 0.625, object.width - 1.25, object.height - 1.25);
    } else {
      context.fillStyle = object.backgroundColor;
      context.fillRect(position.x, position.y, object.width, object.height);
      context.strokeStyle = object.borderColor;
      context.lineWidth = object.buttonStyle === "minecraft" ? 1.5 : 1;
      context.strokeRect(position.x + 0.5, position.y + 0.5, object.width - 1, object.height - 1);
      if (object.buttonStyle === "minecraft") {
        context.fillStyle = "rgba(255,255,255,.28)";
        context.fillRect(position.x + 2, position.y + 2, Math.max(0, object.width - 4), 1);
        context.fillStyle = "rgba(0,0,0,.16)";
        context.fillRect(position.x + 2, position.y + object.height - 3, Math.max(0, object.width - 4), 1);
      }
    }
    context.restore();
    drawRichMinecraftText(textContext, object.label, { x: position.x + 3, y: position.y + 3, width: object.width - 6, height: object.height - 6 }, { fontSize: object.fontSize, fontFamily: object.fontFamily, customFonts, color: isDisabledPreview ? "#8b8b8b" : object.textColor, bold: object.bold, align: object.align, verticalAlign: object.verticalAlign, shadow: object.shadow, maxLines: 3 });
  } else if (object.kind === "image") {
    if (object.dataUrl) {
      let image = imageCache.get(object.dataUrl);
      if (!image) { image = new Image(); imageCache.set(object.dataUrl, image); image.onload = onImageReady; image.onerror = onImageReady; image.src = object.dataUrl; }
      if (image.complete && image.naturalWidth > 0) {
        context.globalAlpha = object.opacity; context.imageSmoothingEnabled = false;
        context.drawImage(image, position.x, position.y, object.width, object.height);
      } else {
        context.fillStyle = "rgba(90,110,130,.35)"; context.fillRect(position.x, position.y, object.width, object.height);
        context.strokeStyle = "#7895b2"; context.setLineDash([3, 2]); context.strokeRect(position.x + 0.5, position.y + 0.5, object.width - 1, object.height - 1);
      }
    }
  }
  context.restore();
  if (selected) {
    context.save(); context.strokeStyle = "#62b1ff"; context.lineWidth = 1; context.setLineDash([3, 2]);
    context.strokeRect(position.x - 1, position.y - 1, object.width + 2, object.height + 2);
    context.setLineDash([]); context.fillStyle = "#a4d6ff"; context.fillRect(position.x + object.width - 3, position.y + object.height - 3, 5, 5);
    context.strokeStyle = "#173c60"; context.lineWidth = 0.75; context.strokeRect(position.x + object.width - 3, position.y + object.height - 3, 5, 5);
    context.restore();
  }
}

function fitTitleFontSize(context: CanvasRenderingContext2D, text: string, maxWidth: number, requestedSize: number, fontFamily: GuiFontFamily = "malgun", customFonts: GuiCustomFont[] = []): number {
  const plainText = (text ?? "").replace(/[&§][0-9a-frl-or]/gi, "");
  for (let size = requestedSize; size >= 6; size -= 1) {
    context.font = `${size}px ${getFontStack(fontFamily, customFonts)}`;
    const longestLine = plainText.split("\n").reduce((longest, line) => Math.max(longest, context.measureText(line).width), 0);
    if (longestLine <= maxWidth) return size;
  }
  return 6;
}

const GUI_PANEL_COLOR_CACHE = new WeakMap<HTMLImageElement, string>();

/**
 * Finds the dominant opaque colour in the chest title/panel area. Resource
 * packs may recolour the vanilla panel, so the compact OFF footer should use
 * the selected JAR texture's colour instead of a hard-coded grey.
 */
function getGuiPanelFillColor(image: HTMLImageElement): string {
  const cached = GUI_PANEL_COLOR_CACHE.get(image);
  if (cached) return cached;

  try {
    const sample = document.createElement("canvas");
    sample.width = FRAME_WIDTH;
    sample.height = 24;
    const sampleContext = sample.getContext("2d", { willReadFrequently: true });
    if (!sampleContext) return "#c6c6c6";
    sampleContext.drawImage(image, 0, 0, FRAME_WIDTH, 24, 0, 0, FRAME_WIDTH, 24);
    const pixels = sampleContext.getImageData(8, 3, FRAME_WIDTH - 16, 14).data;
    const counts = new Map<string, number>();
    let bestColor = "#c6c6c6";
    let bestCount = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const red = pixels[index];
      const green = pixels[index + 1];
      const blue = pixels[index + 2];
      const alpha = pixels[index + 3];
      if (alpha < 220 || red < 72 || green < 72 || blue < 72) continue;
      const color = `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
      const count = (counts.get(color) ?? 0) + 1;
      counts.set(color, count);
      if (count > bestCount) {
        bestCount = count;
        bestColor = color;
      }
    }
    GUI_PANEL_COLOR_CACHE.set(image, bestColor);
    return bestColor;
  } catch {
    return "#c6c6c6";
  }
}

/**
 * Player-inventory OFF does not collapse the whole GUI. It retains a 48px
 * blank lower panel (half of the 96px player inventory section), with the
 * selected resource pack's side and bottom frame pixels, but without player
 * slots, hotbar slots, or the inventory label.
 */
function drawCompactBlankFooter(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  layout: ReturnType<typeof getInventoryLayout>
): void {
  const { frameX, frameWidth, playerSectionY, blankFooterHeight } = layout;
  if (blankFooterHeight <= 0) return;

  context.save();
  context.imageSmoothingEnabled = false;
  context.fillStyle = getGuiPanelFillColor(image);
  context.fillRect(frameX + 7, playerSectionY, frameWidth - 14, blankFooterHeight);

  // Reuse the original GUI texture's left and right frame strips so custom
  // resource-pack bevels remain consistent with the chest portion above.
  if (image.naturalHeight >= 126 + blankFooterHeight) {
    context.drawImage(image, 0, 126, 7, blankFooterHeight, frameX, playerSectionY, 7, blankFooterHeight);
    context.drawImage(image, 169, 126, 7, blankFooterHeight, frameX + 169, playerSectionY, 7, blankFooterHeight);
  } else {
    // Older/sliced GUI assets may not contain the full 222px atlas. Continue
    // the beveled side frame without inventing player-slot wells.
    context.fillStyle = "#8b8b8b"; context.fillRect(frameX, playerSectionY, 1, blankFooterHeight);
    context.fillStyle = "#ffffff"; context.fillRect(frameX + 1, playerSectionY, 1, blankFooterHeight);
    context.fillStyle = "#555555"; context.fillRect(frameX + frameWidth - 2, playerSectionY, 1, blankFooterHeight);
    context.fillStyle = "#1b1b1b"; context.fillRect(frameX + frameWidth - 1, playerSectionY, 1, blankFooterHeight);
  }

  // Preserve the real outer bottom bevel from generic_54.png.
  if (image.naturalHeight >= 222) {
    context.drawImage(image, 0, 220, FRAME_WIDTH, 2, frameX, playerSectionY + blankFooterHeight - 2, FRAME_WIDTH, 2);
  } else {
    context.fillStyle = "#555555";
    context.fillRect(frameX + 1, playerSectionY + blankFooterHeight - 2, frameWidth - 2, 1);
    context.fillStyle = "#1b1b1b";
    context.fillRect(frameX, playerSectionY + blankFooterHeight - 1, frameWidth, 1);
  }
  context.restore();
}

function drawCanvas(
  canvas: HTMLCanvasElement,
  textCanvas: HTMLCanvasElement,
  props: CanvasStageProps,
  drag: DragState | null,
  hoverSlotId: string | null,
  imageCache: Map<string, HTMLImageElement>,
  tintedImageCache: Map<string, HTMLCanvasElement>,
  guiImageCache: Map<string, HTMLImageElement>,
  onImageReady: () => void
): void {
  const context = canvas.getContext("2d");
  const textContext = textCanvas.getContext("2d");
  if (!context || !textContext) return;
  if (textCanvas.width !== SIZE * TEXT_RENDER_SCALE) textCanvas.width = SIZE * TEXT_RENDER_SCALE;
  if (textCanvas.height !== SIZE * TEXT_RENDER_SCALE) textCanvas.height = SIZE * TEXT_RENDER_SCALE;
  textContext.setTransform(TEXT_RENDER_SCALE, 0, 0, TEXT_RENDER_SCALE, 0, 0);
  textContext.clearRect(0, 0, SIZE, SIZE);
  textContext.imageSmoothingEnabled = true;
  context.imageSmoothingEnabled = false; context.clearRect(0, 0, SIZE, SIZE);
  context.fillStyle = props.background; context.fillRect(0, 0, SIZE, SIZE);
  if (props.showPixelGrid) {
    context.strokeStyle = "rgba(255,255,255,0.075)"; context.lineWidth = 0.5; context.beginPath();
    for (let x = 0; x <= SIZE; x += 16) { context.moveTo(x + 0.25, 0); context.lineTo(x + 0.25, SIZE); }
    for (let y = 0; y <= SIZE; y += 16) { context.moveTo(0, y + 0.25); context.lineTo(SIZE, y + 0.25); }
    context.stroke();
  }

  const layout = getInventoryLayout(props.rows, props.showPlayerInventory);
  let chestImage = guiImageCache.get(props.chestTexture?.dataUrl ?? "");
  if (props.chestTexture && !chestImage) { chestImage = new Image(); guiImageCache.set(props.chestTexture.dataUrl, chestImage); chestImage.onload = onImageReady; chestImage.onerror = onImageReady; chestImage.src = props.chestTexture.dataUrl; }
  const hasVanillaChestTexture = Boolean(
    chestImage?.complete &&
    chestImage.naturalWidth >= FRAME_WIDTH &&
    chestImage.naturalHeight >= (props.showPlayerInventory ? 222 : layout.containerSectionHeight)
  );
  if (hasVanillaChestTexture && chestImage) {
    // Vanilla ContainerScreen does NOT stretch one continuous 176x222 crop.
    // It draws the chest rows from texture (0, 0), then draws the player
    // inventory panel from texture Y=126 below the chest rows.
    context.imageSmoothingEnabled = false;
    context.drawImage(
      chestImage,
      0, 0, FRAME_WIDTH, layout.containerSectionHeight,
      layout.frameX, layout.frameY, FRAME_WIDTH, layout.containerSectionHeight
    );
    if (props.showPlayerInventory) {
      context.drawImage(
        chestImage,
        0, 126, FRAME_WIDTH, 96,
        layout.frameX, layout.playerSectionY, FRAME_WIDTH, 96
      );
    } else {
      drawCompactBlankFooter(context, chestImage, layout);
    }
  } else {
    // Do not fake a Minecraft-looking frame when the selected JAR does not
    // contain the expected generic_54.png dimensions. Keep a neutral guide
    // and tell the user the selected version's texture could not be matched.
    context.fillStyle = "#1b1b1b"; context.fillRect(layout.frameX - 2, layout.frameY - 2, FRAME_WIDTH + 4, layout.frameHeight + 4);
    context.fillStyle = "#c6c6c6"; context.fillRect(layout.frameX, layout.frameY, FRAME_WIDTH, layout.frameHeight);
    context.fillStyle = "#8b8b8b"; context.fillRect(layout.frameX + 1, layout.frameY + 1, FRAME_WIDTH - 2, 1);
    context.fillStyle = "#ffffff"; context.fillRect(layout.frameX + 2, layout.frameY + 2, FRAME_WIDTH - 4, 1);
    context.fillStyle = "#555555"; context.fillRect(layout.frameX + 2, layout.frameY + layout.frameHeight - 3, FRAME_WIDTH - 4, 1);
    context.fillStyle = "#373737"; context.fillRect(layout.frameX + 3, layout.frameY + 3, FRAME_WIDTH - 6, layout.frameHeight - 6);
  }
  const fittedTitleSize = fitTitleFontSize(textContext, props.title, FRAME_WIDTH - 16, 9, props.titleFontFamily, props.customFonts);
  drawRichMinecraftText(textContext, props.title, { x: layout.frameX + 8, y: layout.frameY + 6, width: FRAME_WIDTH - 16, height: 14 }, { fontSize: fittedTitleSize, fontFamily: props.titleFontFamily, customFonts: props.customFonts, color: "#404040", bold: props.titleBold, shadow: props.titleShadow, maxLines: 1 });
  if (props.showPlayerInventory) {
    // AbstractContainerScreen places the player inventory label at imageHeight - 94.
    const inventoryLabelY = layout.frameY + 20 + Math.max(1, Math.min(6, props.rows)) * SLOT_SIZE;
    drawRichMinecraftText(textContext, "인벤토리", { x: layout.frameX + 8, y: inventoryLabelY, width: 92, height: 9 }, { fontSize: 8, fontFamily: props.titleFontFamily, customFonts: props.customFonts, color: "#404040", shadow: false, maxLines: 1 });
  }

  // Hidden inventory cells remain in the logical inventory. Only the visual
  // well and placed item are covered; slot index and click/action data remain.
  const hiddenSlots = new Set(props.hiddenSlotIndices);
  const hiddenFill = chestImage?.complete && chestImage.naturalWidth > 0
    ? getGuiPanelFillColor(chestImage)
    : "#c6c6c6";
  for (const index of hiddenSlots) {
    if (index < 0 || index >= props.rows * 9) continue;
    const x = layout.gridX + (index % 9) * SLOT_SIZE;
    const y = layout.gridY + Math.floor(index / 9) * SLOT_SIZE;
    context.save();
    context.fillStyle = hiddenFill;
    context.fillRect(x, y, SLOT_SIZE, SLOT_SIZE);
    if (props.showHiddenSlotGuides) {
      context.fillStyle = "rgba(84, 153, 216, .10)";
      context.fillRect(x + 1, y + 1, SLOT_SIZE - 2, SLOT_SIZE - 2);
      context.strokeStyle = "#7db8e9";
      context.lineWidth = 1;
      context.setLineDash([2, 2]);
      context.strokeRect(x + 1.5, y + 1.5, SLOT_SIZE - 3, SLOT_SIZE - 3);
    }
    context.restore();
  }

  // Slot wells are already baked into vanilla generic_54.png. Do not draw
  // a second slot sprite over them: that creates a visibly different border,
  // changes the inner slot colour, and causes a 1px offset against item icons.
  for (let index = 0; index < props.rows * 9; index += 1) {
    const x = layout.gridX + (index % 9) * SLOT_SIZE;
    const y = layout.gridY + Math.floor(index / 9) * SLOT_SIZE;
    if (props.showSlotNumbers && (!props.hiddenSlotIndices.includes(index) || props.showHiddenSlotGuides)) drawRichMinecraftText(textContext, String(index), { x: x + 1, y: y + 1, width: 14, height: 7 }, { fontSize: 5, fontFamily: props.titleFontFamily, customFonts: props.customFonts, color: "#ffffff", shadow: true, maxLines: 1 });
  }

  if (drag?.kind === "slot" && drag.targetIndex !== null && drag.targetIndex >= 0) {
    const targetPosition = getInventorySlotPosition(drag.targetIndex, props.rows, props.showPlayerInventory);
    context.save();
    context.fillStyle = "rgba(72, 169, 235, .12)";
    context.fillRect(targetPosition.x, targetPosition.y, SLOT_SIZE, SLOT_SIZE);
    context.strokeStyle = "#65c8ff";
    context.lineWidth = 1;
    context.setLineDash([2, 2]);
    context.strokeRect(targetPosition.x + 0.5, targetPosition.y + 0.5, SLOT_SIZE - 1, SLOT_SIZE - 1);
    context.restore();
  }

  for (const slot of props.slots) {
    const isDraggedSlot = drag?.kind === "slot" && drag.id === slot.id;
    const isSwapTarget = drag?.kind === "slot" && drag.targetIndex !== null && drag.targetIndex === slot.slotIndex && slot.id !== drag.id;
    const preview = isDraggedSlot ? drag.preview : isSwapTarget && drag?.kind === "slot" ? drag.origin : { x: slot.x, y: slot.y };
    if (!hiddenSlots.has(slot.slotIndex) && slot.material && slot.material !== "minecraft:air") drawItemIcon(context, preview.x + 1, preview.y + 1, props.itemTextures[slot.material], slot.rgb, imageCache, tintedImageCache, onImageReady, getMaterialFallbackIcon(slot.material));
    if (!hiddenSlots.has(slot.slotIndex) && slot.amount > 1) {
      textContext.save(); textContext.font = `bold 8px ${FONT_STACK}`; textContext.textAlign = "right"; textContext.textBaseline = "bottom";
      textContext.lineWidth = 2; textContext.strokeStyle = "#202020"; textContext.strokeText(String(slot.amount), preview.x + 17, preview.y + 17);
      textContext.fillStyle = "#ffffff"; textContext.fillText(String(slot.amount), preview.x + 17, preview.y + 17); textContext.restore();
    }
    if (slot.id === props.selectedSlotId && !hiddenSlots.has(slot.slotIndex)) {
      context.save(); context.strokeStyle = "#2f8cff"; context.lineWidth = 1.5; context.strokeRect(preview.x - 1, preview.y - 1, SLOT_SIZE + 2, SLOT_SIZE + 2);
      context.fillStyle = "#73b5ff"; context.fillRect(preview.x - 2, preview.y - 2, 3, 3); context.restore();
    }
  }

  // A single ordered layer stack ensures text, images, headers, buttons and
  // merged fields can move in front of or behind one another consistently.
  for (const object of props.designObjects) {
    const isDraggedObject = drag?.kind === "object" && drag.id === object.id;
    const isDraggedText = drag?.kind === "text" && drag.id === object.id;
    const isMoving = (isDraggedObject && drag.mode === "move") || isDraggedText;
    const position = isMoving ? (drag as ObjectDragState | TextDragState).preview : { x: object.x, y: object.y };
    const renderObject = isDraggedObject && drag.mode === "resize"
      ? { ...object, width: drag.preview.x, height: drag.preview.y } as GuiDesignObject
      : object;
    const selected = object.kind === "text" ? object.id === props.selectedTextId : object.id === props.selectedObjectId;
    drawDesignObject(context, textContext, renderObject, position, selected, guiImageCache, onImageReady, props.customFonts);
  }

  // Editor-only click target overlay: button art can move without changing these slot targets.
  const selectedButton = props.designObjects.find((object) => object.kind === "button" && object.id === props.selectedObjectId);
  if (selectedButton && selectedButton.kind === "button" && selectedButton.slotIndices.length > 0) {
    context.save();
    context.fillStyle = "rgba(54, 190, 220, .16)";
    context.strokeStyle = "#59d7ee";
    context.lineWidth = 1;
    context.setLineDash([2, 2]);
    for (const slotIndex of selectedButton.slotIndices) {
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= props.rows * 9) continue;
      const slotPosition = getInventorySlotPosition(slotIndex, props.rows, props.showPlayerInventory);
      context.fillRect(slotPosition.x + 1, slotPosition.y + 1, SLOT_SIZE - 2, SLOT_SIZE - 2);
      context.strokeRect(slotPosition.x + 0.5, slotPosition.y + 0.5, SLOT_SIZE - 1, SLOT_SIZE - 1);
    }
    context.restore();
  }

  if (drag?.kind === "hide-slots") {
    const indices = getCoveredSlotIndices(drag.start, drag.current, props.rows, props.showPlayerInventory);
    if (indices.length > 0) {
      const columns = indices.map((index) => index % 9);
      const rows = indices.map((index) => Math.floor(index / 9));
      const minColumn = Math.min(...columns); const maxColumn = Math.max(...columns);
      const minRow = Math.min(...rows); const maxRow = Math.max(...rows);
      const rectX = layout.gridX + minColumn * SLOT_SIZE;
      const rectY = layout.gridY + minRow * SLOT_SIZE;
      const rectW = (maxColumn - minColumn + 1) * SLOT_SIZE;
      const rectH = (maxRow - minRow + 1) * SLOT_SIZE;
      context.save(); context.fillStyle = "rgba(72, 145, 210, .16)"; context.fillRect(rectX, rectY, rectW, rectH);
      context.strokeStyle = "#8bc3f2"; context.lineWidth = 1; context.setLineDash([3, 2]);
      context.strokeRect(rectX + 0.5, rectY + 0.5, rectW - 1, rectH - 1); context.restore();
    }
  }

  if (drag?.kind === "draw-object") {
    const rect = normalizeRect(drag.start, drag.current);
    context.save(); context.fillStyle = drag.objectKind === "button" ? "rgba(213,184,117,.22)" : "rgba(95,155,206,.20)";
    context.fillRect(rect.x, rect.y, rect.width, rect.height); context.strokeStyle = drag.objectKind === "button" ? "#e0c17b" : "#83b9e7";
    context.setLineDash([3, 2]); context.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1); context.restore();
  }

  if (props.showAlignmentGuides && drag && "guides" in drag) {
    drawSnapGuides(context, drag.guides);
  }


  if (hoverSlotId) {
    const slot = props.slots.find((candidate) => candidate.id === hoverSlotId);
    if (slot) {
      const title = slot.displayName || props.itemLabels[slot.material] || slot.material.replace(/^minecraft:/, "");
      const tooltipLines = [title, ...slot.lore.slice(0, 5)];
      const tooltipWidth = 164; const tooltipHeight = Math.min(84, 8 + tooltipLines.length * 12);
      const tooltipX = clamp(slot.x + 12, 3, SIZE - tooltipWidth - 3);
      let tooltipY = slot.y - tooltipHeight - 4;
      if (tooltipY < 2) tooltipY = clamp(slot.y + SLOT_SIZE + 5, 2, SIZE - tooltipHeight - 2);
      context.save(); context.fillStyle = "rgba(16,0,16,.96)"; context.fillRect(tooltipX, tooltipY, tooltipWidth, tooltipHeight);
      context.strokeStyle = "#4b214b"; context.lineWidth = 1; context.strokeRect(tooltipX + 0.5, tooltipY + 0.5, tooltipWidth - 1, tooltipHeight - 1);
      let lineY = tooltipY + 4;
      tooltipLines.forEach((line, index) => { drawRichMinecraftText(textContext, line, { x: tooltipX + 5, y: lineY, width: tooltipWidth - 10, height: 12 }, { fontSize: 8, fontFamily: props.titleFontFamily, customFonts: props.customFonts, color: index === 0 ? "#ffffff" : "#aaaaaa", shadow: true, maxLines: 1 }); lineY += 12; });
      context.restore();
    }
  }
  if (!props.chestTexture) drawRichMinecraftText(textContext, "Minecraft GUI 텍스처를 불러오면 실제 배경이 표시됩니다.", { x: 5, y: 244, width: SIZE - 10, height: 10 }, { fontSize: 6, fontFamily: props.titleFontFamily, customFonts: props.customFonts, color: "#e3c98e", shadow: false, maxLines: 1 });
}

function normalizeRect(start: Point, end: Point) {
  // Design objects live on integer GUI pixels. Clamp the complete rectangle
  // so a pointer released just outside the canvas cannot create off-canvas data.
  const left = clamp(Math.round(Math.min(start.x, end.x)), 0, SIZE - 8);
  const top = clamp(Math.round(Math.min(start.y, end.y)), 0, SIZE - 8);
  const right = clamp(Math.round(Math.max(start.x, end.x)), left + 8, SIZE);
  const bottom = clamp(Math.round(Math.max(start.y, end.y)), top + 8, SIZE);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function getCoveredSlotIndices(start: Point, end: Point, rows: number, showPlayerInventory: boolean) {
  const startIndex = findInventoryIndex(start, rows, showPlayerInventory);
  const endIndex = findInventoryIndex(end, rows, showPlayerInventory);
  if (startIndex < 0 || endIndex < 0) return [];
  const startRow = Math.floor(startIndex / 9); const endRow = Math.floor(endIndex / 9);
  const startCol = startIndex % 9; const endCol = endIndex % 9;
  const minRow = Math.min(startRow, endRow); const maxRow = Math.max(startRow, endRow);
  const minCol = Math.min(startCol, endCol); const maxCol = Math.max(startCol, endCol);
  const indices: number[] = [];
  for (let row = minRow; row <= maxRow; row += 1) for (let col = minCol; col <= maxCol; col += 1) indices.push(row * 9 + col);
  return indices;
}

function getSnapTargets(
  axis: "x" | "y",
  props: CanvasStageProps,
  excludeObjectId: string | null,
  includeSlotGrid: boolean
): number[] {
  const targets = new Set<number>([0, SIZE / 2, SIZE]);
  const layout = getInventoryLayout(props.rows, props.showPlayerInventory);
  if (axis === "x") {
    targets.add(layout.frameX);
    targets.add(layout.frameX + layout.frameWidth);
    if (includeSlotGrid) {
      for (let column = 0; column <= 9; column += 1) targets.add(layout.gridX + column * SLOT_SIZE);
    }
  } else {
    targets.add(layout.frameY);
    targets.add(layout.frameY + layout.frameHeight);
    if (includeSlotGrid) {
      for (let row = 0; row <= props.rows; row += 1) targets.add(layout.gridY + row * SLOT_SIZE);
    }
  }
  for (const object of props.designObjects) {
    if (!object.visible || object.id === excludeObjectId) continue;
    if (axis === "x") {
      targets.add(object.x);
      targets.add(object.x + object.width / 2);
      targets.add(object.x + object.width);
    } else {
      targets.add(object.y);
      targets.add(object.y + object.height / 2);
      targets.add(object.y + object.height);
    }
  }
  return [...targets].map((value) => Math.round(value));
}

function snapRectAxis(
  position: number,
  extent: number,
  axis: "x" | "y",
  targets: number[],
  tolerance = 4
): { position: number; guide: SnapGuide | null } {
  const anchors = [position, position + extent / 2, position + extent];
  let bestDistance = tolerance + 0.001;
  let bestDelta = 0;
  let bestGuide: SnapGuide | null = null;
  for (const anchor of anchors) {
    for (const target of targets) {
      const delta = target - anchor;
      const distance = Math.abs(delta);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestDelta = delta;
        bestGuide = { axis, value: target };
      }
    }
  }
  return bestGuide
    ? { position: Math.round(position + bestDelta), guide: bestGuide }
    : { position: Math.round(position), guide: null };
}

function snapEdge(
  edge: number,
  axis: "x" | "y",
  targets: number[],
  tolerance = 4
): { edge: number; guide: SnapGuide | null } {
  let bestDistance = tolerance + 0.001;
  let bestEdge = edge;
  let guide: SnapGuide | null = null;
  for (const target of targets) {
    const distance = Math.abs(target - edge);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestEdge = target;
      guide = { axis, value: target };
    }
  }
  return { edge: Math.round(bestEdge), guide };
}

function snapRectPosition(
  proposed: Point,
  width: number,
  height: number,
  objectId: string,
  props: CanvasStageProps,
  includeSlotGrid: boolean
): { position: Point; guides: SnapGuide[] } {
  const maxX = Math.max(0, SIZE - width);
  const maxY = Math.max(0, SIZE - height);
  const x = snapRectAxis(
    clamp(Math.round(proposed.x), 0, maxX), width, "x",
    getSnapTargets("x", props, objectId, includeSlotGrid)
  );
  const y = snapRectAxis(
    clamp(Math.round(proposed.y), 0, maxY), height, "y",
    getSnapTargets("y", props, objectId, includeSlotGrid)
  );
  return {
    position: { x: clamp(x.position, 0, maxX), y: clamp(y.position, 0, maxY) },
    guides: [x.guide, y.guide].filter((guide): guide is SnapGuide => guide !== null)
  };
}

function drawSnapGuides(context: CanvasRenderingContext2D, guides: SnapGuide[]): void {
  if (guides.length === 0) return;
  context.save();
  context.strokeStyle = "rgba(77, 220, 255, .95)";
  context.lineWidth = 1;
  context.setLineDash([3, 2]);
  context.shadowColor = "rgba(23, 119, 160, .75)";
  context.shadowBlur = 2;
  for (const guide of guides) {
    context.beginPath();
    if (guide.axis === "x") {
      context.moveTo(guide.value + 0.5, 0);
      context.lineTo(guide.value + 0.5, SIZE);
    } else {
      context.moveTo(0, guide.value + 0.5);
      context.lineTo(SIZE, guide.value + 0.5);
    }
    context.stroke();
  }
  context.restore();
}

function CanvasStageComponent(props: CanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const frameRef = useRef<number | null>(null);
  const hoverSlotIdRef = useRef<string | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const tintedImageCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const guiImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const renderRef = useRef<() => void>(() => undefined);
  const propsRef = useRef(props); propsRef.current = props;
  const scheduleRender = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => { frameRef.current = null; renderRef.current(); });
  }, []);
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const textCanvas = textCanvasRef.current;
    if (!canvas || !textCanvas) return;
    drawCanvas(canvas, textCanvas, propsRef.current, dragRef.current, hoverSlotIdRef.current, imageCacheRef.current, tintedImageCacheRef.current, guiImageCacheRef.current, scheduleRender);
  }, [scheduleRender]);
  renderRef.current = render;

  useEffect(() => { render(); }, [props.slots, props.designObjects, props.rows, props.title, props.selectedSlotId, props.selectedTextId, props.selectedObjectId, props.showPixelGrid, props.snapEnabled, props.showAlignmentGuides, props.showSlotNumbers, props.hiddenSlotIndices, props.showHiddenSlotGuides, props.showPlayerInventory, props.background, props.activeTool, props.activeMaterial, props.itemTextures, props.chestTexture, props.itemLabels, props.customFonts, render]);
  useEffect(() => () => {
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    imageCacheRef.current.clear(); tintedImageCacheRef.current.clear(); guiImageCacheRef.current.clear();
  }, []);

  const handleCanvasDragOver = (event: ReactDragEvent<HTMLCanvasElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("application/x-mgui-material")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleCanvasDrop = (event: ReactDragEvent<HTMLCanvasElement>) => {
    const material = event.dataTransfer.getData("application/x-mgui-material").trim();
    if (!material) return;
    event.preventDefault();
    const point = getCanvasPoint(event);
    const slotIndex = findInventoryIndex(point, props.rows, props.showPlayerInventory);
    if (slotIndex < 0) return;
    if (props.hiddenSlotIndices.includes(slotIndex)) props.onToggleHiddenSlots([slotIndex]);
    props.onPlaceItem(slotIndex, material);
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    const point = getCanvasPoint(event);
    if (props.activeTool === "hide-slots") {
      const index = findInventoryIndex(point, props.rows, props.showPlayerInventory);
      if (index >= 0) {
        props.onSelectText(null); props.onSelectSlot(null); props.onSelectObject(null);
        dragRef.current = { kind: "hide-slots", pointerId: event.pointerId, start: point, current: point };
        event.currentTarget.setPointerCapture(event.pointerId);
        scheduleRender();
      }
      return;
    }
    if (props.activeTool === "text") { props.onSelectSlot(null); props.onSelectObject(null); props.onCreateText(point.x, point.y); return; }
    if (props.activeTool === "merge" || props.activeTool === "button") {
      props.onSelectSlot(null); props.onSelectText(null); props.onSelectObject(null);
      const startsInsideInventory = findInventoryIndex(point, props.rows, props.showPlayerInventory) >= 0;
      const startPoint = { ...point };
      const startGuides: SnapGuide[] = [];
      if (props.snapEnabled && !startsInsideInventory) {
        const x = snapEdge(startPoint.x, "x", getSnapTargets("x", props, null, false));
        const y = snapEdge(startPoint.y, "y", getSnapTargets("y", props, null, false));
        if (x.guide) { startPoint.x = x.edge; startGuides.push(x.guide); }
        if (y.guide) { startPoint.y = y.edge; startGuides.push(y.guide); }
      }
      dragRef.current = { kind: "draw-object", pointerId: event.pointerId, objectKind: props.activeTool === "merge" ? "merged-field" : "button", start: startPoint, current: { ...startPoint }, guides: startGuides };
      event.currentTarget.setPointerCapture(event.pointerId); scheduleRender(); return;
    }

    const hitObject = findObjectAt(props.designObjects, point);
    if (hitObject) {
      props.onSelectSlot(null);
      if (hitObject.kind === "text") {
        props.onSelectObject(null); props.onSelectText(hitObject.id);
        if (!hitObject.locked) {
          dragRef.current = { kind: "text", pointerId: event.pointerId, id: hitObject.id, start: point, origin: { x: hitObject.x, y: hitObject.y }, preview: { x: hitObject.x, y: hitObject.y }, width: hitObject.width, height: hitObject.height, guides: [] };
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      } else {
        props.onSelectText(null); props.onSelectObject(hitObject.id);
        if (!hitObject.locked) {
          const resizeHandle = point.x >= hitObject.x + hitObject.width - 7 && point.y >= hitObject.y + hitObject.height - 7;
          dragRef.current = { kind: "object", pointerId: event.pointerId, id: hitObject.id, start: point, origin: { x: hitObject.x, y: hitObject.y }, preview: { x: hitObject.x, y: hitObject.y }, width: hitObject.width, height: hitObject.height, mode: resizeHandle ? "resize" : "move", guides: [] };
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }
      return;
    }
    const hitSlot = findSlotAt(props.slots, point, props.hiddenSlotIndices);
    if (hitSlot) {
      props.onSelectText(null); props.onSelectObject(null); props.onSelectSlot(hitSlot.id);
      dragRef.current = { kind: "slot", pointerId: event.pointerId, id: hitSlot.id, start: point, origin: { x: hitSlot.x, y: hitSlot.y }, originIndex: hitSlot.slotIndex, preview: { x: hitSlot.x, y: hitSlot.y }, targetIndex: hitSlot.slotIndex };
      event.currentTarget.setPointerCapture(event.pointerId); return;
    }
    const gridIndex = findInventoryIndex(point, props.rows, props.showPlayerInventory);
    if (gridIndex >= 0) {
      props.onSelectText(null); props.onSelectObject(null); props.onSelectSlot(null);
      if (props.hiddenSlotIndices.includes(gridIndex)) {
        props.onToggleHiddenSlots([gridIndex]);
        return;
      }
      const existing = props.slots.find((slot) => slot.slotIndex === gridIndex);
      if (existing) props.onSelectSlot(existing.id);
    } else { props.onSelectText(null); props.onSelectSlot(null); props.onSelectObject(null); }
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current; const point = getCanvasPoint(event);
    if (!drag) {
      const hovered = findSlotAt(props.slots, point, props.hiddenSlotIndices)?.id ?? null;
      if (hovered !== hoverSlotIdRef.current) { hoverSlotIdRef.current = hovered; scheduleRender(); }
      return;
    }
    if (drag.pointerId !== event.pointerId) return;
    const deltaX = point.x - drag.start.x; const deltaY = point.y - drag.start.y;
    if (drag.kind === "slot") {
      const targetIndex = findInventoryIndex(point, props.rows, props.showPlayerInventory);
      if (targetIndex >= 0) { drag.targetIndex = targetIndex; drag.preview = getInventorySlotPosition(targetIndex, props.rows, props.showPlayerInventory); }
      else { drag.targetIndex = null; drag.preview = drag.origin; }
    } else if (drag.kind === "text") {
      const proposed = { x: drag.origin.x + deltaX, y: drag.origin.y + deltaY };
      const snapped = props.snapEnabled
        ? snapRectPosition(proposed, drag.width, drag.height, drag.id, props, false)
        : { position: { x: clamp(Math.round(proposed.x), 0, SIZE - drag.width), y: clamp(Math.round(proposed.y), 0, SIZE - drag.height) }, guides: [] };
      drag.preview = snapped.position;
      drag.guides = snapped.guides;
    } else if (drag.kind === "object") {
      const movingObject = props.designObjects.find((object) => object.id === drag.id);
      const includeSlotGrid = movingObject?.kind === "button" || movingObject?.kind === "merged-field";
      if (drag.mode === "move") {
        const proposed = { x: drag.origin.x + deltaX, y: drag.origin.y + deltaY };
        const snapped = props.snapEnabled
          ? snapRectPosition(proposed, drag.width, drag.height, drag.id, props, includeSlotGrid)
          : { position: { x: clamp(Math.round(proposed.x), 0, SIZE - drag.width), y: clamp(Math.round(proposed.y), 0, SIZE - drag.height) }, guides: [] };
        drag.preview = snapped.position;
        drag.guides = snapped.guides;
      } else {
        let width = clamp(Math.round(drag.width + deltaX), 8, SIZE - drag.origin.x);
        let height = clamp(Math.round(drag.height + deltaY), 8, SIZE - drag.origin.y);
        const guides: SnapGuide[] = [];
        if (props.snapEnabled) {
          const right = snapEdge(drag.origin.x + width, "x", getSnapTargets("x", props, drag.id, includeSlotGrid));
          const bottom = snapEdge(drag.origin.y + height, "y", getSnapTargets("y", props, drag.id, includeSlotGrid));
          width = clamp(right.edge - drag.origin.x, 8, SIZE - drag.origin.x);
          height = clamp(bottom.edge - drag.origin.y, 8, SIZE - drag.origin.y);
          if (right.guide) guides.push(right.guide);
          if (bottom.guide) guides.push(bottom.guide);
        }
        drag.preview = { x: width, y: height };
        drag.guides = guides;
      }
    } else if (drag.kind === "draw-object") {
      // Inside the inventory grid, the final rectangle is computed from slot
      // indices. Keep the pointer's raw cell position so an exact grid line
      // cannot accidentally shift the first/last selected slot. We still show
      // a guide when the pointer is close to a real slot boundary.
      drag.current = point;
      drag.guides = [];
      if (props.snapEnabled) {
        const inInventory = findInventoryIndex(point, props.rows, props.showPlayerInventory) >= 0;
        const xTargets = getSnapTargets("x", props, null, inInventory);
        const yTargets = getSnapTargets("y", props, null, inInventory);
        const x = snapEdge(point.x, "x", xTargets);
        const y = snapEdge(point.y, "y", yTargets);
        if (x.guide) {
          drag.guides.push(x.guide);
          if (!inInventory) drag.current.x = x.edge;
        }
        if (y.guide) {
          drag.guides.push(y.guide);
          if (!inInventory) drag.current.y = y.edge;
        }
      }
    } else if (drag.kind === "hide-slots") drag.current = point;
    scheduleRender();
  };

  const finishDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current; if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.kind === "slot") {
      if (drag.targetIndex !== null && drag.targetIndex !== drag.originIndex) props.onMoveSlot(drag.id, drag.targetIndex);
    } else if (drag.kind === "text") {
      if (drag.preview.x !== drag.origin.x || drag.preview.y !== drag.origin.y) props.onMoveText(drag.id, drag.preview.x, drag.preview.y);
    } else if (drag.kind === "object") {
      if (drag.mode === "move") props.onMoveObject(drag.id, { x: drag.preview.x, y: drag.preview.y });
      else props.onMoveObject(drag.id, { width: drag.preview.x, height: drag.preview.y });
    } else if (drag.kind === "hide-slots") {
      const indices = getCoveredSlotIndices(drag.start, drag.current, props.rows, props.showPlayerInventory);
      props.onToggleHiddenSlots(indices);
    } else if (drag.kind === "draw-object") {
      let rect = normalizeRect(drag.start, drag.current);
      const slotIndices = getCoveredSlotIndices(drag.start, drag.current, props.rows, props.showPlayerInventory);
      if (slotIndices.length > 0) {
        const columns = slotIndices.map((index) => index % 9);
        const rows = slotIndices.map((index) => Math.floor(index / 9));
        const minColumn = Math.min(...columns); const maxColumn = Math.max(...columns);
        const minRow = Math.min(...rows); const maxRow = Math.max(...rows);
        const layout = getInventoryLayout(props.rows, props.showPlayerInventory);
        rect = { x: layout.gridX + minColumn * SLOT_SIZE, y: layout.gridY + minRow * SLOT_SIZE, width: (maxColumn - minColumn + 1) * SLOT_SIZE, height: (maxRow - minRow + 1) * SLOT_SIZE };
      }
      props.onCreateDesignObject(drag.objectKind, rect, slotIndices);
    }
    scheduleRender();
  };

  const displayedSize = Math.round(SIZE * props.zoom);
  return (
    <section className="canvas-stage">
      <div className="canvas-stage-heading">
        <div><strong>실제 Minecraft GUI 작업 캔버스</strong><span>256 × 256px · 슬롯과 장식 객체는 분리 관리 · 플레이어 인벤토리 {props.showPlayerInventory ? "포함" : "제외"}</span></div>
        <span className="canvas-zoom-label">{Math.round(props.zoom * 100)}% · 아이템 텍스처 {Object.keys(props.itemTextures).length}개</span>
      </div>
      <div className="canvas-viewport">
        <div className="canvas-layer-stack" style={{ width: displayedSize, height: displayedSize }}>
          <canvas ref={canvasRef} className="canvas-base" width={SIZE} height={SIZE}
            onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={finishDrag} onPointerCancel={finishDrag}
            onDragOver={handleCanvasDragOver} onDrop={handleCanvasDrop}
            onPointerLeave={() => { if (!dragRef.current && hoverSlotIdRef.current) { hoverSlotIdRef.current = null; scheduleRender(); } }}
            aria-label="Minecraft GUI design canvas" />
          <canvas ref={textCanvasRef} className="canvas-text" width={SIZE * TEXT_RENDER_SCALE} height={SIZE * TEXT_RENDER_SCALE} aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}

export const CanvasStage = memo(CanvasStageComponent);
