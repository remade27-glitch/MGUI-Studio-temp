import type { ActionType, GuiButtonObject, GuiDocument, GuiSlot } from "../types/gui";

export interface DeluxeMenusExportResult {
  yaml: string;
  warnings: string[];
  errors: string[];
  exportedItemCount: number;
  openCommand: string;
}

function quoteYaml(value: string): string {
  // JSON string scalars are valid YAML double-quoted scalars and correctly
  // escape quotes, backslashes, and line breaks.
  return JSON.stringify(value);
}

function normalizeOpenCommand(value: string): string {
  const first = value.trim().replace(/^\/+/, "").split(/\s+/)[0] ?? "";
  const safe = first.replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase();
  return safe || "mgui_menu";
}

function commandLines(type: ActionType, value: string): { commands: string[]; reason?: string } {
  const trimmed = value.trim();
  const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const removeSlash = (line: string) => line.replace(/^\/+/, "");

  switch (type) {
    case "none":
      return { commands: [] };
    case "player_command":
      return lines.length
        ? { commands: lines.map((line) => quoteCommand("[player]", removeSlash(line))) }
        : { commands: [], reason: "플레이어 명령어 값이 비어 있습니다." };
    case "console_command":
      return lines.length
        ? { commands: lines.map((line) => quoteCommand("[console]", removeSlash(line))) }
        : { commands: [], reason: "콘솔 명령어 값이 비어 있습니다." };
    case "open_gui":
      return trimmed
        ? { commands: [quoteCommand("[openguimenu]", trimmed)] }
        : { commands: [], reason: "열 GUI 이름이 비어 있습니다." };
    case "close_gui":
      return { commands: [quoteYaml("[close]")] };
    case "send_message":
      return trimmed
        ? { commands: [quoteYaml("[message] " + trimmed)] }
        : { commands: [], reason: "메시지 내용이 비어 있습니다." };
    default:
      return {
        commands: [],
        reason: `'${type}' 액션은 DeluxeMenus 기본 클릭 명령어로 직접 변환할 수 없습니다. 서버 플러그인 명령어로 바꿔 주세요.`
      };
  }
}

function quoteCommand(prefix: string, value: string): string {
  return quoteYaml(prefix + " " + value);
}

function materialForDeluxeMenus(material: string): { value: string; customNamespace: boolean } {
  const normalized = material.trim();
  if (normalized.toLowerCase().startsWith("minecraft:")) {
    return { value: normalized.slice("minecraft:".length).toUpperCase(), customNamespace: false };
  }
  if (normalized.includes(":")) return { value: normalized, customNamespace: true };
  return { value: normalized.toUpperCase(), customNamespace: false };
}

function getActionForSide(
  target: GuiSlot | GuiButtonObject,
  side: "left" | "right" | "shiftLeft" | "shiftRight" | "middle"
): { type: ActionType; value: string; legacy: boolean } {
  const explicitType = side === "left" ? target.leftClickActionType
    : side === "right" ? target.rightClickActionType
    : side === "shiftLeft" ? target.shiftLeftClickActionType
    : side === "shiftRight" ? target.shiftRightClickActionType : target.middleClickActionType;
  const explicitValue = side === "left" ? target.leftClickActionValue
    : side === "right" ? target.rightClickActionValue
    : side === "shiftLeft" ? target.shiftLeftClickActionValue
    : side === "shiftRight" ? target.shiftRightClickActionValue : target.middleClickActionValue;
  if (explicitType !== undefined) return { type: explicitType, value: explicitValue ?? "", legacy: false };
  // Older schema-v4 projects stored a single action. Preserve it as left-click
  // only so the exporter never silently duplicates it onto right-click.
  if (side === "left" && target.actionType !== "none") {
    return { type: target.actionType, value: target.actionValue, legacy: true };
  }
  return { type: "none", value: "", legacy: false };
}

function getSlotClickCommands(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: "left" | "right" | "shiftLeft" | "shiftRight" | "middle",
  warnings: string[]
): string[] {
  const slotAction = getActionForSide(slot, side);
  if (slotAction.type !== "none") {
    if (slotAction.legacy) warnings.push(`슬롯 ${slot.slotIndex}: 기존 단일 액션을 좌클릭 액션으로 유지했습니다. 우클릭은 비워 두었습니다.`);
    if (buttonLinks.some((button) => getActionForSide(button, side).type !== "none")) {
      warnings.push(`슬롯 ${slot.slotIndex}: 아이템 슬롯 액션과 버튼 액션이 함께 설정되어 있어 아이템 슬롯 액션을 우선했습니다.`);
    }
    const mapped = commandLines(slotAction.type, slotAction.value);
    if (mapped.reason) warnings.push(`슬롯 ${slot.slotIndex} ${({ left: "좌클릭", right: "우클릭", shiftLeft: "쉬프트+좌클릭", shiftRight: "쉬프트+우클릭", middle: "중간 클릭" }[side])}: ${mapped.reason}`);
    return mapped.commands;
  }

  const activeButtons = buttonLinks
    .map((button) => ({ button, action: getActionForSide(button, side) }))
    .filter((entry) => entry.action.type !== "none");
  if (activeButtons.length > 1) {
    warnings.push(`슬롯 ${slot.slotIndex}: 여러 버튼이 같은 ${({ left: "좌클릭", right: "우클릭", shiftLeft: "쉬프트+좌클릭", shiftRight: "쉬프트+우클릭", middle: "중간 클릭" }[side])} 슬롯에 연결되어 버튼 액션을 내보내지 않았습니다.`);
    return [];
  }
  if (activeButtons.length === 1) {
    const { button, action } = activeButtons[0];
    if (action.legacy) warnings.push(`버튼 '${button.name}': 기존 단일 액션을 좌클릭으로 유지했습니다. 다른 클릭 종류는 비워 두었습니다.`);
    const mapped = commandLines(action.type, action.value);
    if (button.visualState === "disabled") {
      warnings.push(`버튼 '${button.name}': 비활성 표시는 편집기 미리보기 전용이며 DeluxeMenus의 클릭 차단 설정으로 변환되지 않습니다.`);
    }
    if (mapped.reason) warnings.push(`버튼 '${button.name}' · 슬롯 ${slot.slotIndex}: ${mapped.reason}`);
    return mapped.commands;
  }
  return [];
}

export function generateDeluxeMenusYaml(document: GuiDocument, requestedOpenCommand: string): DeluxeMenusExportResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const openCommand = normalizeOpenCommand(requestedOpenCommand);
  if (openCommand !== requestedOpenCommand.trim().replace(/^\/+/, "").split(/\s+/)[0]?.replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase()) {
    warnings.push(`열기 명령어는 '${openCommand}'로 정리했습니다. 공백과 특수문자는 제거됩니다.`);
  }

  if (document.slots.length === 0) {
    errors.push("내보낼 아이템 슬롯이 없습니다. 먼저 실제 아이템 슬롯을 하나 이상 배치해 주세요.");
  }

  const buttonLinks = new Map<number, GuiButtonObject[]>();
  for (const object of document.designObjects) {
    if (object.kind !== "button") continue;
    if (object.actionType !== "none" && object.slotIndices.length === 0) {
      warnings.push(`버튼 '${object.name}': 연결된 인벤토리 슬롯이 없어 DeluxeMenus 아이템으로 내보낼 수 없습니다.`);
    }
    for (const index of object.slotIndices) {
      const current = buttonLinks.get(index) ?? [];
      current.push(object);
      buttonLinks.set(index, current);
    }
  }

  const validSlots = [...document.slots]
    .filter((slot) => Number.isInteger(slot.slotIndex) && slot.slotIndex >= 0 && slot.slotIndex < document.rows * 9)
    .sort((a, b) => a.slotIndex - b.slotIndex);

  for (const slot of document.slots) {
    if (slot.slotIndex >= document.rows * 9) warnings.push(`슬롯 ${slot.slotIndex}: 현재 ${document.rows}행 GUI 범위 밖이라 제외했습니다.`);
  }

  const lines: string[] = [
    `# Generated by MGUI Studio · ${document.name.replace(/[\r\n]/g, " ")}`,
    `menu_title: ${quoteYaml(document.title || document.name)}`,
    `open_command: ${quoteYaml(openCommand)}`,
    `size: ${Math.max(1, Math.min(6, document.rows)) * 9}`,
    "items:"
  ];

  let exportedItemCount = 0;
  for (const slot of validSlots) {
    const material = materialForDeluxeMenus(slot.material);
    if (!material.value || !/^[a-zA-Z0-9_:-]+$/.test(material.value)) {
      warnings.push(`슬롯 ${slot.slotIndex}: Material '${slot.material}' 형식이 올바르지 않아 제외했습니다.`);
      continue;
    }
    if (material.customNamespace) {
      warnings.push(`슬롯 ${slot.slotIndex}: 사용자 네임스페이스 Material '${material.value}'은 서버의 해당 아이템 플러그인 형식과 일치하는지 확인해야 합니다.`);
    }

    const linkedButtons = buttonLinks.get(slot.slotIndex) ?? [];
    const leftCommands = getSlotClickCommands(slot, linkedButtons, "left", warnings);
    const rightCommands = getSlotClickCommands(slot, linkedButtons, "right", warnings);
    const shiftLeftCommands = getSlotClickCommands(slot, linkedButtons, "shiftLeft", warnings);
    const shiftRightCommands = getSlotClickCommands(slot, linkedButtons, "shiftRight", warnings);
    const middleCommands = getSlotClickCommands(slot, linkedButtons, "middle", warnings);
    const linkedButton = linkedButtons.length === 1 ? linkedButtons[0] : null;
    const displayName = slot.displayName.trim() || (linkedButton?.actionType !== "none" ? linkedButton?.label : "") || "";

    lines.push(`  ${quoteYaml("slot_" + slot.slotIndex)}:`);
    lines.push(`    material: ${quoteYaml(material.value)}`);
    lines.push(`    slot: ${slot.slotIndex}`);
    if (slot.amount > 1) lines.push(`    amount: ${Math.max(1, Math.min(64, Math.round(slot.amount)))}`);
    if (displayName) lines.push(`    display_name: ${quoteYaml(displayName)}`);
    if (slot.lore.length > 0) {
      lines.push("    lore:");
      for (const loreLine of slot.lore) lines.push(`      - ${quoteYaml(loreLine)}`);
    }
    const enchantments = [...new Set((slot.enchantments ?? []).filter((entry) => /^[A-Z0-9_]+;[1-9][0-9]{0,2}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()))];
    if (enchantments.length > 0) {
      lines.push("    enchantments:");
      for (const enchantment of enchantments) lines.push(`      - ${quoteYaml(enchantment)}`);
    }
    if (slot.enchantmentGlintOverride === true) lines.push("    enchantment_glint_override: true");
    const itemFlags = [...new Set(slot.itemFlags ?? [])];
    if (itemFlags.length > 0) {
      lines.push("    item_flags:");
      for (const flag of itemFlags) lines.push(`      - ${flag}`);
    }
    if (leftCommands.length > 0) {
      lines.push("    left_click_commands:");
      for (const command of leftCommands) lines.push(`      - ${command}`);
    }
    if (rightCommands.length > 0) {
      lines.push("    right_click_commands:");
      for (const command of rightCommands) lines.push(`      - ${command}`);
    }
    if (shiftLeftCommands.length > 0) {
      lines.push("    shift_left_click_commands:");
      for (const command of shiftLeftCommands) lines.push(`      - ${command}`);
    }
    if (shiftRightCommands.length > 0) {
      lines.push("    shift_right_click_commands:");
      for (const command of shiftRightCommands) lines.push(`      - ${command}`);
    }
    if (middleCommands.length > 0) {
      lines.push("    middle_click_commands:");
      for (const command of middleCommands) lines.push(`      - ${command}`);
    }
    exportedItemCount += 1;
  }

  if (exportedItemCount === 0) lines.push("  {}");
  lines.push("");
  return {
    yaml: lines.join("\n"),
    warnings: [...new Set(warnings)],
    errors,
    exportedItemCount,
    openCommand
  };
}
