import { GUI_BANNER_DYE_COLORS, GUI_ITEM_FLAGS, type ActionType, type GuiButtonObject, type GuiClickRequirement, type GuiClickRequirementSide, type GuiCustomModelDataComponent, type GuiDocument, type GuiSlot } from "../types/gui";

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

function appendCustomModelDataComponent(
  lines: string[],
  component: GuiCustomModelDataComponent | undefined,
  label: string,
  warnings: string[]
): void {
  if (!component) return;

  const strings = (component.strings ?? [])
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .slice(0, 20);
  const rawFloats = (component.floats ?? []).filter((entry): entry is string => typeof entry === "string");
  const floats = rawFloats
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && Number.isFinite(Number(entry)))
    .slice(0, 20);
  const rawFlags = (component.flags ?? []).filter((entry): entry is string => typeof entry === "string");
  const flags = rawFlags
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry === "true" || entry === "false")
    .slice(0, 20);
  const rawColors = (component.colors ?? []).filter((entry): entry is string => typeof entry === "string");
  const colors = rawColors
    .map((entry) => {
      const channels = entry.split(",").map((part) => part.trim());
      if (channels.length !== 3 || channels.some((part) => part.length === 0)) return null;
      const numbers = channels.map(Number);
      return numbers.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)
        ? numbers.join(", ")
        : null;
    })
    .filter((entry): entry is string => entry !== null)
    .slice(0, 20);

  if (rawFloats.length !== floats.length) warnings.push(`${label}: CustomModelData 소수 값은 숫자로 입력해야 합니다. 잘못된 값은 제외했습니다.`);
  if (rawFlags.length !== flags.length) warnings.push(`${label}: CustomModelData 참/거짓 값은 true 또는 false만 입력할 수 있습니다. 잘못된 값은 제외했습니다.`);
  if (rawColors.length !== colors.length) warnings.push(`${label}: CustomModelData 색상은 R, G, B 형식의 0~255 숫자 세 개로 입력해야 합니다. 잘못된 값은 제외했습니다.`);

  if (strings.length + floats.length + flags.length + colors.length === 0) return;

  lines.push("    model_data_component:");
  if (strings.length > 0) {
    lines.push("      strings:");
    for (const entry of strings) lines.push(`        - ${quoteYaml(entry)}`);
  }
  if (floats.length > 0) {
    lines.push("      floats:");
    for (const entry of floats) lines.push(`        - ${quoteYaml(entry)}`);
  }
  if (flags.length > 0) {
    lines.push("      flags:");
    for (const entry of flags) lines.push(`        - ${quoteYaml(entry)}`);
  }
  if (colors.length > 0) {
    lines.push("      colors:");
    for (const entry of colors) lines.push(`        - ${quoteYaml(entry)}`);
  }
}

function appendCustomNbtTags(
  lines: string[],
  item: Pick<GuiSlot, "nbtStrings" | "nbtInts" | "nbtShorts" | "nbtBytes">,
  label: string,
  warnings: string[]
): void {
  const definitions = [
    { field: "nbtStrings" as const, yamlKey: "nbt_strings", kind: "string" as const },
    { field: "nbtInts" as const, yamlKey: "nbt_ints", kind: "int" as const },
    { field: "nbtShorts" as const, yamlKey: "nbt_shorts", kind: "short" as const },
    { field: "nbtBytes" as const, yamlKey: "nbt_bytes", kind: "byte" as const }
  ];
  for (const definition of definitions) {
    const rawEntries = Array.isArray(item[definition.field]) ? item[definition.field]!.slice(0, 20) : [];
    const validEntries: string[] = [];
    for (const raw of rawEntries) {
      if (typeof raw !== "string") continue;
      const entry = raw.trim();
      const separator = entry.indexOf(":");
      if (separator <= 0 || separator === entry.length - 1) {
        warnings.push(`${label}: NBT 태그는 키:값 형식이어야 합니다. 잘못된 항목 '${entry}'은(는) 제외했습니다.`);
        continue;
      }
      const key = entry.slice(0, separator).trim();
      const value = entry.slice(separator + 1).trim();
      if (!key || key.length > 128 || /[\r\n\t]/.test(key) || value.length > 512 || /[\r\n]/.test(value)) {
        warnings.push(`${label}: NBT 태그 키는 1~128자, 값은 512자 이내 한 줄이어야 합니다. 잘못된 항목을 제외했습니다.`);
        continue;
      }
      if (definition.kind !== "string") {
        if (!/^-?\d+$/.test(value)) {
          warnings.push(`${label}: ${definition.yamlKey} 값은 정수여야 합니다. '${entry}'을(를) 제외했습니다.`);
          continue;
        }
        const numeric = Number(value);
        const bounds = definition.kind === "int" ? [-2147483648, 2147483647]
          : definition.kind === "short" ? [-32768, 32767]
          : [-128, 127];
        if (!Number.isSafeInteger(numeric) || numeric < bounds[0] || numeric > bounds[1]) {
          warnings.push(`${label}: ${definition.yamlKey} 값이 허용 범위를 벗어났습니다. '${entry}'을(를) 제외했습니다.`);
          continue;
        }
      }
      validEntries.push(`${key}:${value}`);
    }
    if (validEntries.length > 0) {
      lines.push(`    ${definition.yamlKey}:`);
      for (const entry of validEntries) lines.push(`      - ${quoteYaml(entry)}`);
    }
  }
}

function normalizeBannerMetaEntries(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const validColors = new Set<string>(GUI_BANNER_DYE_COLORS);
  const normalized: string[] = [];
  for (const rawEntry of value) {
    if (typeof rawEntry !== "string") continue;
    const entry = rawEntry.trim();
    const separator = entry.indexOf(";");
    if (separator <= 0 || separator === entry.length - 1) continue;
    const color = entry.slice(0, separator).trim().toUpperCase();
    const pattern = entry.slice(separator + 1).trim();
    const validPattern = /^[A-Z0-9_.-]+$/.test(pattern) || /^[a-z0-9._-]+:[a-z0-9/._-]+$/i.test(pattern);
    if (!validColors.has(color) || !validPattern) continue;
    const normalizedPattern = pattern.includes(":") ? pattern.toLowerCase() : pattern.toUpperCase();
    const normalizedEntry = `${color};${normalizedPattern}`;
    if (!normalized.includes(normalizedEntry)) normalized.push(normalizedEntry);
    if (normalized.length >= 20) break;
  }
  return normalized;
}

function normalizeOpenCommand(value: string): string {
  const first = value.trim().replace(/^\/+/, "").split(/\s+/)[0] ?? "";
  const safe = first.replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase();
  return safe || "mgui_menu";
}

function toMinecraftTitleComponent(input: string): string {
  const colorNames: Record<string, string> = {
    "0": "black",
    "1": "dark_blue",
    "2": "dark_green",
    "3": "dark_aqua",
    "4": "dark_red",
    "5": "dark_purple",
    "6": "gold",
    "7": "gray",
    "8": "dark_gray",
    "9": "blue",
    a: "green",
    b: "aqua",
    c: "red",
    d: "light_purple",
    e: "yellow",
    f: "white"
  };
  type TextStyle = {
    color?: string;
    bold?: boolean;
    italic?: boolean;
    underlined?: boolean;
    strikethrough?: boolean;
    obfuscated?: boolean;
  };
  const segments: Array<{ text: string } & TextStyle> = [];
  let style: TextStyle = {};
  let buffer = "";

  const flush = () => {
    if (!buffer) return;
    segments.push({ text: buffer, ...style });
    buffer = "";
  };

  for (let index = 0; index < input.length; index += 1) {
    const current = input[index];
    const next = input[index + 1];
    if ((current === "&" || current === "§") && next) {
      const code = next.toLowerCase();
      const color = colorNames[code];
      if (color) {
        flush();
        style = { color };
        index += 1;
        continue;
      }
      if (code === "k" || code === "l" || code === "m" || code === "n" || code === "o" || code === "r") {
        flush();
        if (code === "r") {
          style = {};
        } else if (code === "k") {
          style = { ...style, obfuscated: true };
        } else if (code === "l") {
          style = { ...style, bold: true };
        } else if (code === "m") {
          style = { ...style, strikethrough: true };
        } else if (code === "n") {
          style = { ...style, underlined: true };
        } else if (code === "o") {
          style = { ...style, italic: true };
        }
        index += 1;
        continue;
      }
    }
    buffer += current;
  }
  flush();

  return JSON.stringify({ text: "", extra: segments });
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
    case "custom_actions": {
      if (lines.length === 0) {
        return { commands: [], reason: "직접 지정 액션을 한 줄 이상 입력해 주세요." };
      }
      if (lines.length > 32) {
        return { commands: [], reason: "직접 지정 액션은 한 클릭 방식에 최대 32줄까지 입력할 수 있습니다." };
      }
      const invalidLine = lines.find((line) =>
        line.length > 512 || !/^\\[[a-zA-Z0-9_:-]{1,64}\\](?:\\s|$)/.test(line)
      );
      if (invalidLine) {
        return {
          commands: [],
          reason: "직접 지정 액션은 각 줄을 [console] 명령어처럼 입력해야 하며 한 줄 512자 이내여야 합니다. 잘못된 줄이 있어 전체 액션을 내보내지 않았습니다."
        };
      }
      return { commands: lines.map((line) => quoteYaml(line)) };
    }
    case "open_gui":
      return trimmed
        ? { commands: [quoteCommand("[openguimenu]", trimmed)] }
        : { commands: [], reason: "열 GUI 이름이 비어 있습니다." };
    case "next_page":
    case "previous_page": {
      const pageLabel = type === "next_page" ? "다음" : "이전";
      return trimmed
        ? { commands: [quoteCommand("[openguimenu]", trimmed)] }
        : { commands: [], reason: `${pageLabel} 페이지로 이동할 DeluxeMenus 메뉴 이름을 입력해 주세요.` };
    }
    case "close_gui":
      return { commands: [quoteYaml("[close]")] };
    case "refresh_gui":
      return { commands: [quoteYaml("[refresh]")] };
    case "broadcast_message":
      return trimmed
        ? { commands: [quoteYaml("[broadcast] " + trimmed)] }
        : { commands: [], reason: "전체 공지 내용이 비어 있습니다." };
    case "give_money":
    case "take_money": {
      const amount = Number(trimmed);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { commands: [], reason: "지급/차감 금액은 0보다 큰 숫자로 입력해 주세요." };
      }
      const subcommand = type === "give_money" ? "give" : "take";
      return { commands: [quoteCommand("[console]", `eco ${subcommand} %player_name% ${amount}`)] };
    }
    case "play_sound":
      return trimmed
        ? { commands: [quoteYaml(`[sound] ${trimmed} 1 1`)] }
        : { commands: [], reason: "재생할 사운드 키가 비어 있습니다." };
    case "broadcast_world_sound": {
      const parts = trimmed.split(/\s+/).filter(Boolean);
      if (parts.length < 1 || parts.length > 3) {
        return { commands: [], reason: "사운드는 'ENTITY_WITHER_SPAWN 1 1' 형식으로 입력해 주세요." };
      }
      const sound = parts[0];
      const isValidSound = [...sound].every((char) =>
        (char >= "a" && char <= "z") ||
        (char >= "A" && char <= "Z") ||
        (char >= "0" && char <= "9") ||
        char === "_" || char === ":" || char === "." || char === "/" || char === "-"
      );
      if (!isValidSound) {
        return { commands: [], reason: "사운드 키 형식이 올바르지 않습니다." };
      }
      const volume = parts[1] ?? "1";
      const pitch = parts[2] ?? "1";
      const isNonNegativeNumber = (value: string) =>
        value.length > 0 && Number.isFinite(Number(value)) && Number(value) >= 0;
      if (!isNonNegativeNumber(volume) || !isNonNegativeNumber(pitch)) {
        return { commands: [], reason: "음량과 음높이는 0 이상의 숫자로 입력해 주세요." };
      }
      return { commands: [quoteYaml(`[broadcastsoundworld] ${sound} ${volume} ${pitch}`)] };
    }
    case "set_ephemeral_cooldown": {
      const parts = trimmed.split(/\s+/).filter(Boolean);
      if (parts.length !== 2) {
        return { commands: [], reason: "쿨타임은 'daily_reward 24h' 형식으로 ID와 지속시간을 입력해 주세요." };
      }
      const [cooldownId, duration] = parts;
      const validId = /^[a-zA-Z0-9_.:-]{1,64}$/.test(cooldownId);
      const validDuration = /^\d+(?:s|m|h)?$/i.test(duration);
      if (!validId || !validDuration || Number.parseInt(duration, 10) <= 0) {
        return { commands: [], reason: "쿨타임 ID는 영문·숫자·_ . : - 조합, 지속시간은 1s / 10m / 24h 형식으로 입력해 주세요." };
      }
      return { commands: [quoteYaml(`[ephemeralcooldown] ${cooldownId} ${duration}`)] };
    }
    case "clear_potion_effect": {
      if (!trimmed) {
        return { commands: [quoteCommand("[player]", "minecraft:effect clear @s")] };
      }
      const effectParts = trimmed.split(":");
      if (effectParts.length > 2 || effectParts.some((part) => part.length === 0)) {
        return { commands: [], reason: "효과 ID 형식이 올바르지 않습니다. 예: poison 또는 minecraft:poison" };
      }
      const isValidPart = (part: string, allowSlash: boolean) =>
        [...part].every((char) =>
          (char >= "a" && char <= "z") ||
          (char >= "0" && char <= "9") ||
          char === "_" || char === "-" || char === "." ||
          (allowSlash && char === "/")
        );
      if (
        (effectParts.length === 1 && !isValidPart(effectParts[0], true)) ||
        (effectParts.length === 2 && (!isValidPart(effectParts[0], false) || !isValidPart(effectParts[1], true)))
      ) {
        return { commands: [], reason: "효과 ID는 소문자 영문, 숫자, _, -, ., / 및 선택적인 namespace: 형식으로 입력해 주세요." };
      }
      const effectId = effectParts.length === 1 ? "minecraft:" + trimmed : trimmed;
      return { commands: [quoteCommand("[player]", "minecraft:effect clear @s " + effectId)] };
    }
    case "give_item": {
      const match = trimmed.match(/^([a-zA-Z0-9_:-]+)(?:\s+(\d+))?$/);
      if (!match) {
        return { commands: [], reason: "아이템은 'DIAMOND 3' 형식으로 Material과 수량을 입력해 주세요." };
      }
      const material = match[1].toLowerCase().startsWith("minecraft:")
        ? match[1].slice("minecraft:".length).toUpperCase()
        : match[1].includes(":") ? match[1] : match[1].toUpperCase();
      const amount = Number(match[2] ?? "1");
      if (!/^[A-Z0-9_]+$/.test(material) && !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(match[1])) {
        return { commands: [], reason: "Material 형식이 올바르지 않습니다." };
      }
      if (!Number.isInteger(amount) || amount < 1 || amount > 64) {
        return { commands: [], reason: "아이템 수량은 1~64 사이의 정수로 입력해 주세요." };
      }
      return { commands: [quoteCommand("[console]", `minecraft:give %player_name% ${material} ${amount}`)] };
    }
    case "give_experience": {
      const match = trimmed.match(/^(\d+)\s+(points|levels)$/i);
      if (!match) {
        return { commands: [], reason: "경험치는 '100 points' 또는 '5 levels' 형식으로 입력해 주세요." };
      }
      const amount = Number(match[1]);
      const unit = match[2].toLowerCase();
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000) {
        return { commands: [], reason: "경험치 양은 1~1,000,000 사이의 정수로 입력해 주세요." };
      }
      return { commands: [quoteCommand("[console]", `minecraft:experience add %player_name% ${amount} ${unit}`)] };
    }
    case "give_potion_effect": {
      const parts = trimmed.split(" ").filter((part) => part.length > 0);
      if (parts.length !== 3) {
        return { commands: [], reason: "포션 효과는 'speed 30 2' 형식으로 효과 ID, 지속시간(초), 레벨을 입력해 주세요." };
      }
      const [rawEffectId, rawDuration, rawLevel] = parts;
      const effectParts = rawEffectId.split(":");
      const isIdentifierPart = (part: string) =>
        part.length > 0 &&
        [...part.toLowerCase()].every((char) =>
          (char >= "a" && char <= "z") ||
          (char >= "0" && char <= "9") ||
          char === "_" || char === "." || char === "-"
        );
      if (
        effectParts.length > 2 ||
        !effectParts.every(isIdentifierPart)
      ) {
        return { commands: [], reason: "효과 ID가 올바르지 않습니다. 예: speed 또는 minecraft:speed" };
      }
      const isPositiveIntegerText = (value: string) =>
        value.length > 0 && [...value].every((char) => char >= "0" && char <= "9");
      if (!isPositiveIntegerText(rawDuration) || !isPositiveIntegerText(rawLevel)) {
        return { commands: [], reason: "지속시간과 레벨은 숫자로 입력해 주세요. 예: speed 30 2" };
      }
      const duration = Number(rawDuration);
      const level = Number(rawLevel);
      if (!Number.isSafeInteger(duration) || duration < 1 || duration > 1000000) {
        return { commands: [], reason: "지속시간은 1~1,000,000초 사이의 정수로 입력해 주세요." };
      }
      if (!Number.isSafeInteger(level) || level < 1 || level > 256) {
        return { commands: [], reason: "효과 레벨은 1~256 사이의 정수로 입력해 주세요." };
      }
      const effectId = effectParts.length === 2
        ? rawEffectId.toLowerCase()
        : "minecraft:" + rawEffectId.toLowerCase();
      const amplifier = level - 1;
      return { commands: [quoteCommand("[console]", "minecraft:effect give %player_name% " + effectId + " " + duration + " " + amplifier)] };
    }
    case "teleport_player": {
      const parts = trimmed.split(/\s+/).filter(Boolean);
      if (parts.length !== 3 && parts.length !== 4) {
        return { commands: [], reason: "이동 좌표는 '100 64 -20' 또는 'minecraft:the_nether 10 70 10' 형식으로 입력해 주세요." };
      }

      const hasDimension = parts.length === 4;
      const rawDimension = hasDimension ? parts[0].toLowerCase() : "";
      const coordinates = hasDimension ? parts.slice(1) : parts;

      const isDigits = (value: string) =>
        value.length > 0 && [...value].every((char) => char >= "0" && char <= "9");
      const isCoordinate = (value: string) => {
        let unsigned = value;
        if (unsigned.startsWith("-") || unsigned.startsWith("+")) unsigned = unsigned.slice(1);
        const decimalParts = unsigned.split(".");
        if (decimalParts.length > 2 || !isDigits(decimalParts[0])) return false;
        return decimalParts.length === 1 || isDigits(decimalParts[1]);
      };

      if (!coordinates.every(isCoordinate)) {
        return { commands: [], reason: "X, Y, Z 좌표는 숫자로 입력해 주세요. 예: 100 64 -20" };
      }

      let dimension = "";
      if (hasDimension) {
        const dimensionAliases: Record<string, string> = {
          overworld: "minecraft:overworld",
          nether: "minecraft:the_nether",
          the_nether: "minecraft:the_nether",
          end: "minecraft:the_end",
          the_end: "minecraft:the_end"
        };
        const dimensionParts = rawDimension.split(":");
        const isDimensionPartValid = (part: string) =>
          part.length > 0 &&
          [...part].every((char) =>
            (char >= "a" && char <= "z") ||
            (char >= "0" && char <= "9") ||
            char === "_" || char === "." || char === "-" || char === "/"
          );
        if (dimensionParts.length > 2 || !dimensionParts.every(isDimensionPartValid)) {
          return { commands: [], reason: "차원 ID가 올바르지 않습니다. 예: minecraft:the_nether" };
        }
        dimension = dimensionAliases[rawDimension] ??
          (dimensionParts.length === 1 ? "minecraft:" + rawDimension : rawDimension);
      }

      const coordinateText = coordinates.map((coordinate) => String(Number(coordinate))).join(" ");
      const command = hasDimension
        ? "minecraft:execute in " + dimension + " run minecraft:tp @s " + coordinateText
        : "minecraft:tp @s " + coordinateText;
      return { commands: [quoteCommand("[player]", command)] };
    }
    case "actionbar_message":
      return trimmed
        ? { commands: [quoteYaml("[actionbar] " + trimmed)] }
        : { commands: [], reason: "액션바 메시지 내용이 비어 있습니다." };
    case "clear_title":
      return { commands: [quoteCommand("[player]", "minecraft:title @s clear")] };
    case "play_particle": {
      const parts = trimmed.split(" ").filter(Boolean);
      if (parts.length < 1 || parts.length > 4) {
        return { commands: [], reason: "파티클은 'minecraft:happy_villager 20 0.4 0.05' 형식으로 입력해 주세요." };
      }
      const particle = parts[0];
      const isValidParticle = [...particle].every((char) =>
        (char >= "a" && char <= "z") ||
        (char >= "A" && char <= "Z") ||
        (char >= "0" && char <= "9") ||
        char === "_" || char === ":" || char === "." || char === "/" || char === "-"
      );
      if (!isValidParticle) {
        return { commands: [], reason: "파티클 ID 형식이 올바르지 않습니다." };
      }
      const countText = parts[1] ?? "20";
      const spreadText = parts[2] ?? "0.4";
      const speedText = parts[3] ?? "0.05";
      const isNumber = (value: string) =>
        value.length > 0 && [...value].every((char) =>
          (char >= "0" && char <= "9") || char === "." || char === "-"
        ) && Number.isFinite(Number(value));
      if (!isNumber(countText) || !Number.isInteger(Number(countText)) || Number(countText) < 1 || Number(countText) > 200) {
        return { commands: [], reason: "파티클 개수는 1~200 사이의 정수로 입력해 주세요." };
      }
      if (!isNumber(spreadText) || Number(spreadText) < 0 || Number(spreadText) > 10) {
        return { commands: [], reason: "퍼짐 범위는 0~10 사이의 숫자로 입력해 주세요." };
      }
      if (!isNumber(speedText) || Number(speedText) < 0 || Number(speedText) > 10) {
        return { commands: [], reason: "파티클 속도는 0~10 사이의 숫자로 입력해 주세요." };
      }
      const spread = String(Number(spreadText));
      const speed = String(Number(speedText));
      const command = `minecraft:execute at %player_name% run minecraft:particle ${particle} ~ ~1 ~ ${spread} ${spread} ${spread} ${speed} ${Number(countText)} normal %player_name%`;
      return { commands: [quoteCommand("[console]", command)] };
    }
    case "show_title": {
      const fields = value.split(/\r?\n/).map((line) => line.trim());
      while (fields.length > 0 && fields[fields.length - 1] === "") fields.pop();
      if (fields.length > 5) {
        return { commands: [], reason: "타이틀 설정은 최대 5줄까지 입력할 수 있습니다." };
      }
      const title = fields[0] ?? "";
      const subtitle = fields[1] ?? "";
      if (!title) {
        return { commands: [], reason: "첫 번째 줄에 타이틀 내용을 입력해 주세요." };
      }
      const parseTicks = (raw: string | undefined, fallback: number): number | null => {
        if (raw === undefined || raw === "") return fallback;
        if (![...raw].every((char) => char >= "0" && char <= "9")) return null;
        const parsed = Number(raw);
        return Number.isSafeInteger(parsed) && parsed <= 72000 ? parsed : null;
      };
      const fadeIn = parseTicks(fields[2], 10);
      const stay = parseTicks(fields[3], 70);
      const fadeOut = parseTicks(fields[4], 20);
      if (fadeIn === null || stay === null || fadeOut === null) {
        return { commands: [], reason: "표시 시간은 0~72000 사이의 정수 틱으로 입력해 주세요. 20틱은 1초입니다." };
      }
      const commands = [
        quoteCommand("[player]", `minecraft:title @s times ${fadeIn} ${stay} ${fadeOut}`),
        quoteCommand("[player]", `minecraft:title @s title ${toMinecraftTitleComponent(title)}`)
      ];
      if (subtitle) {
        commands.push(quoteCommand("[player]", `minecraft:title @s subtitle ${toMinecraftTitleComponent(subtitle)}`));
      }
      return { commands };
    }
    case "send_message":
      return trimmed
        ? { commands: [quoteYaml("[message] " + trimmed)] }
        : { commands: [], reason: "메시지 내용이 비어 있습니다." };
    case "craft":
    case "claim_reward":
    case "upgrade": {
      const actionLabel = type === "craft" ? "제작" : type === "claim_reward" ? "보상 수령" : "강화";
      return {
        commands: [],
        reason: `${actionLabel} 로직은 DeluxeMenus 기본 클릭 명령어에 포함되어 있지 않습니다. 해당 기능 플러그인의 실제 명령어를 '플레이어 명령어' 또는 '콘솔 명령어' 액션으로 설정해 주세요.`
      };
    }
    case "buy":
    case "sell":
      return {
        commands: [],
        reason: "구매/판매는 상점 아이템 슬롯에서 가격·재화 조건과 함께 설정해야 합니다."
      };
    default: {
      const unknownType: never = type;
      return {
        commands: [],
        reason: `알 수 없는 액션 값('${String(unknownType)}')입니다. 액션 타입과 YAML 변환 코드를 함께 확인해 주세요.`
      };
    }
  }
}

function quoteCommand(prefix: string, value: string): string {
  return quoteYaml(prefix + " " + value);
}

function materialForDeluxeMenus(material: string): { value: string; customNamespace: boolean } {
  const normalized = material.trim();

  // Keep dynamic PlaceholderAPI and menu argument material tokens unchanged.
  if (/^%[^%\s]+%$/.test(normalized) || /^\{[A-Za-z0-9_.-]+\}$/.test(normalized)) {
    return { value: normalized, customNamespace: false };
  }

  const lower = normalized.toLowerCase();

  // DeluxeMenus dynamic player equipment/material identifiers must remain lowercase.
  const dynamicPlayerMaterials = new Set([
    "main_hand", "off_hand", "armor_helmet", "armor_chestplate", "armor_leggings", "armor_boots"
  ]);
  if (dynamicPlayerMaterials.has(lower)) return { value: lower, customNamespace: true };

  // These identifiers use a lowercase DeluxeMenus prefix followed by a case-sensitive payload.
  const specialPrefixes = [
    "head-", "basehead-", "hdb-", "texture-", "oraxen-", "nexo-",
    "executableitems-", "executableblocks-", "simpleitemgenerator-", "placeholder-"
  ];
  const matchedPrefix = specialPrefixes.find((prefix) => lower.startsWith(prefix));
  if (matchedPrefix) {
    return {
      value: matchedPrefix + normalized.slice(matchedPrefix.length),
      customNamespace: !["head-", "basehead-", "hdb-"].includes(matchedPrefix)
    };
  }

  if (lower.startsWith("minecraft:")) {
    return { value: normalized.slice("minecraft:".length).toUpperCase(), customNamespace: false };
  }
  if (normalized.includes(":")) {
    const colonIndex = normalized.indexOf(":");
    const prefix = normalized.slice(0, colonIndex);
    const payload = normalized.slice(colonIndex + 1);
    const canonicalPrefix = /^(itemsadder-|mmoitems-)/i.test(prefix)
      ? prefix.toLowerCase()
      : prefix;
    return { value: canonicalPrefix + ":" + payload, customNamespace: true };
  }
  return { value: normalized.toUpperCase(), customNamespace: false };
}

function isValidDeluxeMenusMaterial(value: string): boolean {
  if (/^%[^%\s]+%$/.test(value) || /^\{[A-Za-z0-9_.-]+\}$/.test(value)) return true;
  if (/^head-(?:[A-Za-z0-9_.-]+|%[^%\\s]+%|\\{[A-Za-z0-9_.-]+\\})$/.test(value)) return true;
  if (/^basehead-[A-Za-z0-9+/=_-]+$/.test(value)) return true;
  if (/^hdb-\\d+$/.test(value)) return true;
  if (/^texture-[A-Za-z0-9_./-]+$/.test(value)) return true;
  if (/^(?:oraxen|nexo|executableitems|executableblocks|simpleitemgenerator)-[A-Za-z0-9_.-]+$/.test(value)) return true;
  if (/^placeholder-%[^%\\s]+%$/.test(value)) return true;
  if (/^(?:main_hand|off_hand|armor_helmet|armor_chestplate|armor_leggings|armor_boots)$/.test(value)) return true;
  return /^[A-Z0-9_]+$/.test(value) || /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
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

type ClickSide = "left" | "right" | "shiftLeft" | "shiftRight" | "middle";
interface SlotClickExport {
  commands: string[];
  requirementLines: string[];
  /** True when this click direction must be suppressed instead of exporting partially. */
  blocked?: boolean;
  /** The design button that supplied the exported click action, when applicable. */
  sourceButton?: GuiButtonObject;
}

function emptyClickExport(): SlotClickExport {
  return { commands: [], requirementLines: [] };
}

function warnMiddleClickCompatibility(slotIndex: number, warnings: string[]): void {
  const message = `슬롯 ${slotIndex}: 가운데 클릭은 Minecraft 1.18 이상에서 게임 조작 방식에서 제거되어 최신 버전에서는 동작하지 않을 수 있습니다.`;
  if (!warnings.includes(message)) warnings.push(message);
}

function applyClickPermissionRequirement(
  result: SlotClickExport,
  side: ClickSide,
  slot: GuiSlot,
  rawPermission: string | undefined,
  warnings: string[],
  permissionSource: "slot" | "button" = "slot"
): SlotClickExport {
  if (result.blocked) return result;
  const permission = typeof rawPermission === "string" ? rawPermission.trim() : "";
  if (!permission) return result;
  if (side === "middle") warnMiddleClickCompatibility(slot.slotIndex, warnings);
  const sideSettings = {
    left: { yamlKey: "left_click_requirement", permissionKey: "left_click", label: "좌클릭" },
    right: { yamlKey: "right_click_requirement", permissionKey: "right_click", label: "우클릭" },
    shiftLeft: { yamlKey: "shift_left_click_requirement", permissionKey: "shift_left_click", label: "쉬프트+좌클릭" },
    shiftRight: { yamlKey: "shift_right_click_requirement", permissionKey: "shift_right_click", label: "쉬프트+우클릭" },
    middle: { yamlKey: "middle_click_requirement", permissionKey: "middle_click", label: "가운데 클릭" }
  }[side];

  const hasWhitespace = [...permission].some((character) =>
    character === " " ||
    character.charCodeAt(0) === 9 ||
    character.charCodeAt(0) === 10 ||
    character.charCodeAt(0) === 13
  );
  if (hasWhitespace || permission.length > 128) {
    const sourceLabel = permissionSource === "button" ? "버튼 클릭 권한" : "클릭 권한";
    warnings.push(
      `슬롯 ${slot.slotIndex}: ${sideSettings.label} ${sourceLabel}은 공백 없이 128자 이내로 입력해야 하므로 해당 클릭 동작을 내보내지 않았습니다.`
    );
    return { ...result, commands: [], requirementLines: [], blocked: true };
  }
  if (result.commands.length === 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한이 입력됐지만 변환할 클릭 명령이 없어 권한 조건을 내보내지 않았습니다.`);
    return result;
  }

  const requirementName = permissionSource === "button"
    ? `mgui_${sideSettings.permissionKey}_button_permission_${slot.slotIndex}`
    : `mgui_${sideSettings.permissionKey}_permission_${slot.slotIndex}`;
  const permissionLines = [
    `        ${requirementName}:`,
    '          type: "has permission"',
    `          permission: ${quoteYaml(permission)}`
  ];

  if (result.requirementLines.length === 0) {
    return {
      ...result,
      requirementLines: [
        `    ${sideSettings.yamlKey}:`,
        "      requirements:",
        ...permissionLines,
        "      deny_commands:",
        `        - ${quoteYaml("[message] &c이 기능을 사용할 권한이 없습니다.")}`
      ]
    };
  }

  // Automatic shop buy/sell already contributes a money/item requirement.
  // Merge the permission into that same requirement map to avoid duplicate YAML keys.
  const denyIndex = result.requirementLines.findIndex((line) => line.trim() === "deny_commands:");
  if (denyIndex < 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: 기존 클릭 조건과 권한 조건을 안전하게 합치지 못해 권한 조건을 내보내지 않았습니다.`);
    return result;
  }
  return {
    ...result,
    requirementLines: [
      ...result.requirementLines.slice(0, denyIndex),
      ...permissionLines,
      "      deny_commands:",
      `        - ${quoteYaml("[message] &c클릭 조건 또는 권한을 충족하지 않았습니다.")}`
    ]
  };
}

function applySingleConfiguredClickRequirement(
  result: SlotClickExport,
  side: GuiClickRequirementSide,
  slot: GuiSlot,
  requirement: GuiClickRequirement | undefined,
  warnings: string[],
  requirementIndex = 0
): SlotClickExport {
  if (!requirement) return result;
  const sideSettings = {
    left: { yamlKey: "left_click_requirement", label: "좌클릭" },
    right: { yamlKey: "right_click_requirement", label: "우클릭" },
    shiftLeft: { yamlKey: "shift_left_click_requirement", label: "쉬프트+좌클릭" },
    shiftRight: { yamlKey: "shift_right_click_requirement", label: "쉬프트+우클릭" },
    middle: { yamlKey: "middle_click_requirement", label: "가운데 클릭" }
  }[side];

  if (result.commands.length === 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 조건은 YAML에 포함했지만 실행할 클릭 동작이 없습니다. 실제 사용하려면 클릭 동작도 설정해 주세요.`);
  }

  const input = typeof requirement.input === "string" ? requirement.input.trim() : "";
  const output = typeof requirement.output === "string" ? requirement.output.trim() : "";
  let requirementBlock: string[] = [];
  const requirementName = `mgui_${side}_condition_${slot.slotIndex}_${requirementIndex + 1}`;

  switch (requirement.type) {
    case "has_ephemeral_cooldown":
    case "does_not_have_ephemeral_cooldown": {
      const hasWhitespace = [...input].some((character) => character === " " || character === "\t" || character === "\r" || character === "\n");
      if (!input || hasWhitespace || !/^[a-zA-Z0-9_.:-]{1,64}$/.test(input)) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 쿨타임 ID는 공백 없이 64자 이내로 입력해 주세요.`);
        return result;
      }
      const cooldownRequirementType = requirement.type === "has_ephemeral_cooldown"
        ? "has ephemeral cooldown"
        : "does not have ephemeral cooldown";
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(cooldownRequirementType)}`,
        `          id: ${quoteYaml(input)}`
      ];
      break;
    }
    case "has_permission":
    case "does_not_have_permission": {
      const hasWhitespace = [...input].some((character) => character === " " || character === "\t" || character === "\r" || character === "\n");
      if (!input || hasWhitespace || input.length > 128) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 조건의 권한 노드는 공백 없이 128자 이내로 입력해 주세요.`);
        return result;
      }
      const permissionType = requirement.type === "has_permission" ? "has permission" : "!has permission";
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(permissionType)}`,
        `          permission: ${quoteYaml(input)}`
      ];
      break;
    }
    case "has_exp":
    case "does_not_have_exp": {
      const amount = Number(requirement.amount);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 경험치 양은 1~1,000,000,000 사이의 정수로 입력해 주세요.`);
        return result;
      }
      const expType = requirement.type === "has_exp" ? "has exp" : "!has exp";
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(expType)}`,
        `          amount: ${amount}`
      ];
      if (requirement.level === true) requirementBlock.push("          level: true");
      break;
    }
    case "has_money":
    case "does_not_have_money": {
      const amount = Number(requirement.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 조건의 최소 금액은 0보다 크고 1,000,000,000 이하로 입력해 주세요.`);
        return result;
      }
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(requirement.type === "has_money" ? "has money" : "!has money")}`,
        `          amount: ${Number(amount.toFixed(2))}`
      ];
      break;
    }
    case "has_item":
    case "does_not_have_item": {
      const material = materialForDeluxeMenus(input);
      const amount = Number(requirement.amount);
      if (!material.value || !isValidDeluxeMenusMaterial(material.value)) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 조건의 아이템 Material 형식이 올바르지 않습니다.`);
        return result;
      }
      if (!Number.isInteger(amount) || amount < 1 || amount > 2304) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 조건의 아이템 수량은 1~2304 사이의 정수여야 합니다.`);
        return result;
      }
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(requirement.type === "has_item" ? "has item" : "does not have item")}`,
        `          material: ${quoteYaml(material.value)}`,
        `          amount: ${amount}`
      ];
      const itemName = typeof requirement.itemName === "string" ? requirement.itemName.trim() : "";
      const itemLore = Array.isArray(requirement.itemLore) ? requirement.itemLore.filter((line): line is string => typeof line === "string" && line.trim().length > 0) : [];
      if (itemName.length > 256) warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 아이템 이름은 256자 이내로 입력해 주세요.`);
      else if (itemName) requirementBlock.push(`          name: ${quoteYaml(itemName)}`);
      if (itemLore.some((line) => line.length > 256)) warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 아이템 Lore는 각 줄을 256자 이내로 입력해 주세요.`);
      else if (itemLore.length > 0) {
        requirementBlock.push("          lore:");
        for (const line of itemLore.slice(0, 32)) requirementBlock.push(`            - ${quoteYaml(line)}`);
      }
      if (requirement.itemNameContains === true) requirementBlock.push("          name_contains: true");
      if (requirement.itemNameIgnoreCase === true) requirementBlock.push("          name_ignorecase: true");
      if (requirement.itemLoreContains === true) requirementBlock.push("          lore_contains: true");
      if (requirement.itemStrict === true) requirementBlock.push("          strict: true");
      break;
    }
    case "string_equals":
    case "string_equals_ignorecase":
    case "string_contains": {
      if (!input || input.length > 256 || output.length > 256) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 플레이스홀더와 비교 문자열을 각각 256자 이내로 입력해 주세요.`);
        return result;
      }
      const typeName = requirement.type === "string_equals"
        ? "string equals"
        : requirement.type === "string_equals_ignorecase"
          ? "string equals ignorecase"
          : "string contains";
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(typeName)}`,
        `          input: ${quoteYaml(input)}`,
        `          output: ${quoteYaml(output)}`
      ];
      break;
    }
    case "regex_matches": {
      const regex = typeof requirement.regex === "string" ? requirement.regex : "";
      if (!input || input.length > 256 || !regex || regex.length > 256) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 정규식 조건은 플레이스홀더와 정규식 패턴을 각각 256자 이내로 입력해 주세요.`);
        return result;
      }
      try {
        new RegExp(regex);
      } catch {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 정규식 패턴 문법이 올바르지 않습니다.`);
        return result;
      }
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml("regex matches")}`,
        `          input: ${quoteYaml(input)}`,
        `          regex: ${quoteYaml(regex)}`
      ];
      break;
    }
    case "compare": {
      const comparator = requirement.comparator;
      const validComparators = ["==", "!=", ">", ">=", "<", "<="];
      const expectedNumber = Number(output);
      if (!input || input.length > 256 || !validComparators.includes(comparator) || output.length === 0 || !Number.isFinite(expectedNumber)) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 숫자 비교는 Placeholder, 비교 방식, 기준 숫자를 올바르게 입력해 주세요.`);
        return result;
      }
      requirementBlock = [
        `        ${requirementName}:`,
        `          type: ${quoteYaml(comparator)}`,
        `          input: ${quoteYaml(input)}`,
        `          output: ${expectedNumber}`
      ];
      break;
    }
    default:
      warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 조건 종류를 인식하지 못해 내보내지 않았습니다.`);
      return result;
  }

  const customDenyMessage = typeof requirement.denyMessage === "string" ? requirement.denyMessage.trim() : "";
  if (customDenyMessage) {
    requirementBlock.push(
      "          deny_commands:",
      `            - ${quoteYaml("[message] " + customDenyMessage)}`
    );
  }

  if (result.requirementLines.length === 0) {
    return {
      ...result,
      requirementLines: [
        `    ${sideSettings.yamlKey}:`,
        "      requirements:",
        ...requirementBlock,
        "      deny_commands:",
        `        - ${quoteYaml("[message] &c클릭 조건을 충족하지 못했습니다.")}`
      ]
    };
  }

  const requirementsIndex = result.requirementLines.findIndex((line) => line === "      requirements:");
  // A requirement can itself contain an indented deny_commands block.
  // Insert sibling requirements before the click-level deny_commands block only.
  const denyIndex = result.requirementLines.findIndex((line) => line === "      deny_commands:");
  if (requirementsIndex < 0 || denyIndex <= requirementsIndex) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label}의 기존 조건과 추가 조건을 안전하게 합치지 못해 추가 조건을 내보내지 않았습니다.`);
    return result;
  }
  return {
    ...result,
    requirementLines: [
      ...result.requirementLines.slice(0, denyIndex),
      ...requirementBlock,
      ...result.requirementLines.slice(denyIndex)
    ]
  };
}

function sideSettingsLabel(side: GuiClickRequirementSide): string {
  return ({
    left: "좌클릭",
    right: "우클릭",
    shiftLeft: "쉬프트+좌클릭",
    shiftRight: "쉬프트+우클릭",
    middle: "가운데 클릭"
  } as const)[side];
}

function applyConfiguredClickRequirements(
  result: SlotClickExport,
  side: GuiClickRequirementSide,
  slot: GuiSlot,
  requirements: GuiClickRequirement[] | undefined,
  warnings: string[],
  minimumRequirements?: number,
  actionTarget?: GuiSlot | GuiButtonObject
): SlotClickExport {
  if (result.blocked) return result;
  const configured = Array.isArray(requirements) ? requirements.slice(0, 10) : [];
  if (configured.length === 0) {
    // A cooldown-start action must never be exported without its matching gate.
    // This fallback also protects projects where the inspector condition was not
    // persisted for any reason.
    const clickAction = getActionForSide(actionTarget ?? slot, side);
    if (clickAction.type === "set_ephemeral_cooldown") {
      const cooldownId = clickAction.value.trim().split(/\s+/)[0] ?? "";
      if (/^[a-zA-Z0-9_.:-]{1,64}$/.test(cooldownId)) {
        const automaticCooldownRequirement: GuiClickRequirement = {
          type: "does_not_have_ephemeral_cooldown",
          input: cooldownId,
          output: "",
          amount: 1,
          comparator: ">=",
          denyMessage: ""
        };
        return applySingleConfiguredClickRequirement(
          result,
          side,
          slot,
          automaticCooldownRequirement,
          warnings,
          0
        );
      }
    }
    return result;
  }
  let current = result;
  configured.forEach((requirement, index) => {
    current = applySingleConfiguredClickRequirement(current, side, slot, requirement, warnings, index);
  });

  // Invalid configured requirements are skipped above. Only count requirement
  // blocks that were actually emitted when calculating the optional threshold.
  const emittedRequirementIndices = configured
    .map((_, index) => index)
    .filter((index) =>
      current.requirementLines.includes(
        `        mgui_${side}_condition_${slot.slotIndex}_${index + 1}:`
      )
    );
  const emittedCount = emittedRequirementIndices.length;
  if (emittedCount === 0) {
    warnings.push(
      `슬롯 ${slot.slotIndex}: ${sideSettingsLabel(side)}에 설정한 조건을 유효한 형태로 내보낼 수 없어 해당 클릭 동작을 내보내지 않았습니다.`
    );
    return { ...current, commands: [], requirementLines: [] };
  }

  const minimum = Number(minimumRequirements);
  if (!Number.isInteger(minimum) || minimum < 1) return current;

  if (minimum > emittedCount) {
    warnings.push(
      `슬롯 ${slot.slotIndex}: ${sideSettingsLabel(side)} 최소 통과 조건은 ${minimum}개이지만 유효한 조건은 ${emittedCount}개뿐이어서 해당 클릭 동작을 내보내지 않았습니다.`
    );
    return { ...current, commands: [], requirementLines: [] };
  }
  if (minimum >= emittedCount) return current;

  const sideKey = side === "shiftLeft" ? "shift_left_click_requirement" : side === "shiftRight" ? "shift_right_click_requirement" : side + "_click_requirement";
  const sectionIndex = current.requirementLines.findIndex((line) => line.trim() === sideKey + ":");
  if (sectionIndex < 0) return current;

  const lines = [...current.requirementLines];
  lines.splice(sectionIndex + 1, 0, `      minimum_requirements: ${minimum}`);
  for (const requirementIndex of [...emittedRequirementIndices].reverse()) {
    const key = `        mgui_${side}_condition_${slot.slotIndex}_${requirementIndex + 1}:`;
    const start = lines.indexOf(key);
    if (start < 0) continue;
    let end = start + 1;
    while (end < lines.length && lines[end].startsWith("          ")) end += 1;
    lines.splice(end, 0, "          optional: true");
  }
  current = { ...current, requirementLines: lines };
  return current;
}

function clickPermissionForButton(
  button: GuiButtonObject,
  side: ClickSide
): string | undefined {
  if (side === "left") return button.leftClickPermission;
  if (side === "right") return button.rightClickPermission;
  if (side === "shiftLeft") return button.shiftLeftClickPermission;
  if (side === "shiftRight") return button.shiftRightClickPermission;
  return button.middleClickPermission;
}

function clickRequirementsForButton(
  button: GuiButtonObject | undefined,
  side: ClickSide
): GuiClickRequirement[] {
  if (!button) return [];
  return Array.isArray(button.clickRequirements?.[side])
    ? button.clickRequirements![side]!.slice(0, 10)
    : [];
}

function minimumForRequirementGroup(
  requirements: GuiClickRequirement[],
  configuredMinimum: number | undefined
): number {
  if (requirements.length === 0) return 0;
  const minimum = Number(configuredMinimum);
  return Number.isInteger(minimum) && minimum >= 1 && minimum <= requirements.length
    ? minimum
    : requirements.length;
}

function applyClickRestrictions(
  result: SlotClickExport,
  side: ClickSide,
  slot: GuiSlot,
  slotPermission: string | undefined,
  slotRequirements: GuiClickRequirement[] | undefined,
  slotMinimum: number | undefined,
  warnings: string[]
): SlotClickExport {
  let current = applyClickPermissionRequirement(
    result,
    side,
    slot,
    slotPermission,
    warnings,
    "slot"
  );
  if (result.sourceButton) {
    current = applyClickPermissionRequirement(
      current,
      side,
      slot,
      clickPermissionForButton(result.sourceButton, side),
      warnings,
      "button"
    );
  }

  const normalizedSlotRequirements = Array.isArray(slotRequirements)
    ? slotRequirements.slice(0, 10)
    : [];
  const buttonRequirements = clickRequirementsForButton(result.sourceButton, side);
  const combinedRequirements = [...normalizedSlotRequirements, ...buttonRequirements];
  if (combinedRequirements.length === 0) {
    return applyConfiguredClickRequirements(
      current,
      side,
      slot,
      combinedRequirements,
      warnings,
      undefined,
      result.sourceButton ?? slot
    );
  }

  const slotMinimumCount = minimumForRequirementGroup(
    normalizedSlotRequirements,
    slotMinimum
  );
  const buttonMinimumCount = minimumForRequirementGroup(
    buttonRequirements,
    result.sourceButton?.clickRequirementMinimums?.[side]
  );
  const slotUsesPartialMinimum =
    normalizedSlotRequirements.length > 0 &&
    slotMinimumCount < normalizedSlotRequirements.length;
  const buttonUsesPartialMinimum =
    buttonRequirements.length > 0 &&
    buttonMinimumCount < buttonRequirements.length;

  // DeluxeMenus exposes one minimum_requirements value per click direction.
  // Two independently configured partial groups cannot be represented as a
  // single threshold without changing their meaning, so fail closed.
  if (
    normalizedSlotRequirements.length > 0 &&
    buttonRequirements.length > 0 &&
    (slotUsesPartialMinimum || buttonUsesPartialMinimum)
  ) {
    warnings.push(
      `슬롯 ${slot.slotIndex}: 슬롯 자체 조건과 디자인 버튼 조건에서 각각 일부 통과 방식을 사용하고 있어 DeluxeMenus의 단일 최소 통과 설정으로 정확히 표현할 수 없습니다. 두 조건 그룹을 모두 '모든 조건 만족'으로 바꾸거나 한쪽 조건 그룹만 사용해 주세요. 해당 클릭 동작은 내보내지 않았습니다.`
    );
    return { ...current, commands: [], requirementLines: [] };
  }

  const combinedMinimum = slotMinimumCount + buttonMinimumCount;
  return applyConfiguredClickRequirements(
    current,
    side,
    slot,
    combinedRequirements,
    warnings,
    combinedMinimum,
    result.sourceButton ?? slot
  );
}


function purchaseClickExport(
  slot: GuiSlot,
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const sideLabel = ({ left: "좌클릭", right: "우클릭", shiftLeft: "쉬프트+좌클릭", shiftRight: "쉬프트+우클릭", middle: "중간 클릭" } as const)[side];
  if (!isShop) {
    warnings.push(`슬롯 ${slot.slotIndex} ${sideLabel}: 구매 액션은 상점 GUI에서만 자동 변환됩니다.`);
    return emptyClickExport();
  }
  if (side !== "left" && side !== "right") {
    warnings.push(`슬롯 ${slot.slotIndex} ${sideLabel}: DeluxeMenus의 구매 조건 자동 생성은 일반 좌·우클릭만 지원합니다.`);
    return emptyClickExport();
  }

  const price = Number(slot.extra?.price);
  if (!Number.isFinite(price) || price <= 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: 구매 가격은 0보다 큰 숫자여야 합니다.`);
    return emptyClickExport();
  }
  const currency = typeof slot.extra?.currency === "string" ? slot.extra.currency.trim().toLowerCase() : "money";
  if (currency !== "money" && currency !== "vault") {
    warnings.push(`슬롯 ${slot.slotIndex}: 통화 '${slot.extra?.currency ?? ""}'는 자동 구매에 지원되지 않습니다. Vault money로 설정하거나 직접 명령어 액션을 사용하세요.`);
    return emptyClickExport();
  }

  const material = materialForDeluxeMenus(slot.material);
  if (material.customNamespace || !material.value || !/^[A-Z0-9_]+$/.test(material.value)) {
    warnings.push(`슬롯 ${slot.slotIndex}: 사용자 아이템 또는 잘못된 Material은 기본 구매 명령어로 지급할 수 없어 구매 액션을 내보내지 않았습니다.`);
    return emptyClickExport();
  }

  const normalizedPrice = Number(price.toFixed(2));
  const amount = Math.max(1, Math.min(64, Math.round(Number(slot.amount) || 1)));
  if (slot.displayName.trim() || slot.lore.length > 0 || (slot.enchantments?.length ?? 0) > 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: 자동 구매는 Material과 수량만 지급합니다. 설정한 표시 이름·Lore·인챈트까지 지급하려면 별도 아이템 플러그인 명령어가 필요합니다.`);
  }

  warnings.push("자동 구매는 Vault와 Vault 호환 경제 플러그인이 필요합니다. 아이템 지급 명령어의 %player_name% 변수에는 PlaceholderAPI와 Player 확장이 필요합니다.");
  const requirementKey = `mgui_shop_balance_${slot.slotIndex}`;
  const requirementLines = [
    `    ${side}_click_requirement:`,
    "      requirements:",
    `        ${requirementKey}:`,
    '          type: "has money"',
    `          amount: ${normalizedPrice}`,
    "      deny_commands:",
    `        - ${quoteYaml("[message] &c돈이 부족합니다.")}`
  ];
  const commands = [
    quoteYaml(`[takemoney] ${normalizedPrice}`),
    quoteYaml(`[console] minecraft:give %player_name% ${material.value} ${amount}`),
    quoteYaml("[message] &a구매 완료!")
  ];
  return { commands, requirementLines };
}

function sellClickExport(
  slot: GuiSlot,
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const sideLabel = ({ left: "좌클릭", right: "우클릭", shiftLeft: "쉬프트+좌클릭", shiftRight: "쉬프트+우클릭", middle: "중간 클릭" } as const)[side];
  if (!isShop) {
    warnings.push(`슬롯 ${slot.slotIndex} ${sideLabel}: 판매 액션은 상점 GUI에서만 자동 변환됩니다.`);
    return emptyClickExport();
  }
  if (side !== "left" && side !== "right") {
    warnings.push(`슬롯 ${slot.slotIndex} ${sideLabel}: DeluxeMenus의 자동 판매 조건은 일반 좌·우클릭만 지원합니다.`);
    return emptyClickExport();
  }

  const price = Number(slot.extra?.sellPrice);
  if (!Number.isFinite(price) || price <= 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: 판매 가격은 0보다 큰 숫자로 설정해야 합니다.`);
    return emptyClickExport();
  }
  const currency = typeof slot.extra?.currency === "string" ? slot.extra.currency.trim().toLowerCase() : "money";
  if (currency !== "money" && currency !== "vault") {
    warnings.push(`슬롯 ${slot.slotIndex}: 통화 '${slot.extra?.currency ?? ""}'는 자동 판매에 지원되지 않습니다. Vault money를 사용하거나 직접 명령어 액션을 설정하세요.`);
    return emptyClickExport();
  }

  const material = materialForDeluxeMenus(slot.material);
  if (material.customNamespace || !material.value || !/^[A-Z0-9_]+$/.test(material.value)) {
    warnings.push(`슬롯 ${slot.slotIndex}: 사용자 네임스페이스 또는 잘못된 Material은 기본 판매 검사/회수로 처리할 수 없습니다.`);
    return emptyClickExport();
  }

  const amount = Math.max(1, Math.min(64, Math.round(Number(slot.amount) || 1)));
  if (slot.displayName.trim() || slot.lore.length > 0 || (slot.enchantments?.length ?? 0) > 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: 자동 판매는 Material과 수량만 확인하고 회수합니다. 이름·Lore·인챈트가 다른 같은 Material 아이템도 판매 대상이 될 수 있으니 주의하세요.`);
  }

  warnings.push("자동 판매는 Vault와 Vault 호환 경제 플러그인이 필요합니다. 아이템 회수 명령어의 %player_name% 변수에는 PlaceholderAPI와 Player 확장이 필요합니다.");
  const requirementKey = `mgui_shop_item_${slot.slotIndex}`;
  const requirementLines = [
    `    ${side}_click_requirement:`,
    "      requirements:",
    `        ${requirementKey}:`,
    '          type: "has item"',
    `          material: ${quoteYaml(material.value)}`,
    `          amount: ${amount}`,
    "          strict: true",
    "      deny_commands:",
    `        - ${quoteYaml("[message] &c판매할 아이템이 부족합니다.")}`
  ];
  const commands = [
    quoteYaml(`[console] minecraft:clear %player_name% ${material.value} ${amount}`),
    quoteYaml(`[givemoney] ${Number(price.toFixed(2))}`),
    quoteYaml("[message] &a판매 완료!")
  ];
  return { commands, requirementLines };
}

function disabledButtonClickExport(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: ClickSide,
  warnings: string[]
): SlotClickExport | null {
  const disabledButtons = buttonLinks.filter((button) =>
    button.visualState === "disabled" && getActionForSide(button, side).type !== "none"
  );
  if (disabledButtons.length === 0) return null;

  const sideLabel = ({
    left: "좌클릭",
    right: "우클릭",
    shiftLeft: "쉬프트+좌클릭",
    shiftRight: "쉬프트+우클릭",
    middle: "가운데 클릭"
  } as const)[side];
  const buttonNames = disabledButtons.map((button) => `'${button.name}'`).join(", ");
  warnings.push(
    `디자인 버튼 ${buttonNames}: 비활성 상태이므로 연결된 슬롯 ${slot.slotIndex}의 ${sideLabel} 버튼 동작을 내보내지 않았습니다. 슬롯 자체에 지정한 클릭 동작은 기존 우선순위에 따라 유지됩니다.`
  );
  return { ...emptyClickExport(), blocked: true };
}

function getSlotClickExport(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const slotAction = getActionForSide(slot, side);
  // A real item-slot action retains its established precedence over linked
  // design-button actions. Only suppress the design button when the slot has
  // no action for this click direction.
  if (slotAction.type === "none") {
    const disabledExport = disabledButtonClickExport(slot, buttonLinks, side, warnings);
    if (disabledExport) return disabledExport;
  }
  if (side === "middle" && slotAction.type !== "none") {
    warnMiddleClickCompatibility(slot.slotIndex, warnings);
  }
  if (slotAction.type !== "none") {
    if (slotAction.legacy) warnings.push(`슬롯 ${slot.slotIndex}: 기존 단일 액션을 좌클릭 액션으로 유지했습니다. 우클릭은 비워 두었습니다.`);
    if (buttonLinks.some((button) => getActionForSide(button, side).type !== "none")) {
      warnings.push(`슬롯 ${slot.slotIndex}: 아이템 슬롯 액션과 버튼 액션이 함께 설정되어 있어 아이템 슬롯 액션을 우선했습니다.`);
    }
    if (slotAction.type === "buy") return purchaseClickExport(slot, side, warnings, isShop);
    if (slotAction.type === "sell") return sellClickExport(slot, side, warnings, isShop);
    const mapped = commandLines(slotAction.type, slotAction.value);
    if (mapped.reason) warnings.push(`슬롯 ${slot.slotIndex} ${({ left: "좌클릭", right: "우클릭", shiftLeft: "쉬프트+좌클릭", shiftRight: "쉬프트+우클릭", middle: "중간 클릭" } as const)[side]}: ${mapped.reason}`);
    return { commands: mapped.commands, requirementLines: [] };
  }

  const activeButtons = buttonLinks
    .map((button) => ({ button, action: getActionForSide(button, side) }))
    .filter((entry) => entry.action.type !== "none");
  if (side === "middle" && activeButtons.length > 0) {
    warnMiddleClickCompatibility(slot.slotIndex, warnings);
  }
  if (activeButtons.length > 1) {
    warnings.push(`슬롯 ${slot.slotIndex}: 여러 버튼이 같은 ${({ left: "좌클릭", right: "우클릭", shiftLeft: "쉬프트+좌클릭", shiftRight: "쉬프트+우클릭", middle: "중간 클릭" } as const)[side]} 슬롯에 연결되어 버튼 액션을 내보내지 않았습니다.`);
    return emptyClickExport();
  }
  if (activeButtons.length === 1) {
    const { button, action } = activeButtons[0];
    if (action.legacy) warnings.push(`버튼 '${button.name}': 기존 단일 액션을 좌클릭으로 유지했습니다. 다른 클릭 종류는 비워 두었습니다.`);
    if (action.type === "buy" || action.type === "sell") {
      const actionLabel = action.type === "buy" ? "구매" : "판매";
      warnings.push(`버튼 '${button.name}': ${actionLabel} 액션은 버튼 오브젝트가 아니라 가격이 설정된 상점 아이템 슬롯에 직접 지정해야 합니다.`);
      return emptyClickExport();
    }
    const mapped = commandLines(action.type, action.value);
    if (mapped.reason) warnings.push(`버튼 '${button.name}' · 슬롯 ${slot.slotIndex}: ${mapped.reason}`);
    return { commands: mapped.commands, requirementLines: [], sourceButton: button };
  }
  return emptyClickExport();
}

function buildViewRequirementBlock(
  slot: GuiSlot,
  requirement: GuiClickRequirement,
  requirementIndex: number,
  warnings: string[],
  nameSuffix = ""
): string[] | null {
  const input = typeof requirement.input === "string" ? requirement.input.trim() : "";
  const output = typeof requirement.output === "string" ? requirement.output.trim() : "";
  const requirementName = `mgui_view_condition_${slot.slotIndex}${nameSuffix}_${requirementIndex + 1}`;
  const block = [`        ${requirementName}:`];
  const invalid = (message: string) => {
    warnings.push(`슬롯 ${slot.slotIndex}: 아이템 표시 조건 ${requirementIndex + 1}번 ${message}`);
    return null;
  };

  switch (requirement.type) {
    case "has_permission":
    case "does_not_have_permission": {
      const hasWhitespace = [...input].some((character) => character === " " || character === "\t" || character === "\r" || character === "\n");
      if (!input || hasWhitespace || input.length > 128) return invalid("권한 노드는 공백 없이 128자 이내로 입력해 주세요.");
      block.push(
        `          type: ${quoteYaml(requirement.type === "has_permission" ? "has permission" : "!has permission")}`,
        `          permission: ${quoteYaml(input)}`
      );
      break;
    }
    case "has_money":
    case "does_not_have_money": {
      const amount = Number(requirement.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return invalid("금액은 0보다 크고 1,000,000,000 이하로 입력해 주세요.");
      block.push(
        `          type: ${quoteYaml(requirement.type === "has_money" ? "has money" : "!has money")}`,
        `          amount: ${Number(amount.toFixed(2))}`
      );
      break;
    }
    case "has_item":
    case "does_not_have_item": {
      const material = materialForDeluxeMenus(input);
      const amount = Number(requirement.amount);
      if (!material.value || !isValidDeluxeMenusMaterial(material.value)) return invalid("아이템 Material 형식이 올바르지 않습니다.");
      if (!Number.isInteger(amount) || amount < 1 || amount > 2304) return invalid("아이템 수량은 1~2304 사이의 정수여야 합니다.");
      block.push(
        `          type: ${quoteYaml(requirement.type === "has_item" ? "has item" : "!has item")}`,
        `          material: ${quoteYaml(material.value)}`,
        `          amount: ${amount}`
      );
      const itemName = typeof requirement.itemName === "string" ? requirement.itemName.trim() : "";
      const itemLore = Array.isArray(requirement.itemLore) ? requirement.itemLore.filter((line): line is string => typeof line === "string" && line.trim().length > 0) : [];
      if (itemName.length > 256) return invalid("아이템 이름은 256자 이내로 입력해 주세요.");
      if (itemName) block.push(`          name: ${quoteYaml(itemName)}`);
      if (itemLore.some((line) => line.length > 256)) return invalid("아이템 Lore는 각 줄을 256자 이내로 입력해 주세요.");
      if (itemLore.length > 0) {
        block.push("          lore:");
        for (const line of itemLore.slice(0, 32)) block.push(`            - ${quoteYaml(line)}`);
      }
      if (requirement.itemNameContains === true) block.push("          name_contains: true");
      if (requirement.itemNameIgnoreCase === true) block.push("          name_ignorecase: true");
      if (requirement.itemLoreContains === true) block.push("          lore_contains: true");
      if (requirement.itemStrict === true) block.push("          strict: true");
      break;
    }
    case "has_exp":
    case "does_not_have_exp": {
      const amount = Number(requirement.amount);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000) return invalid("경험치 양은 1~1,000,000,000 사이의 정수로 입력해 주세요.");
      block.push(
        `          type: ${quoteYaml(requirement.type === "has_exp" ? "has exp" : "!has exp")}`,
        `          amount: ${amount}`
      );
      if (requirement.level === true) block.push("          level: true");
      break;
    }
    case "string_equals":
    case "string_equals_ignorecase":
    case "string_contains": {
      if (!input || input.length > 256 || output.length > 256) return invalid("플레이스홀더와 비교 문자열을 각각 256자 이내로 입력해 주세요.");
      const typeName = requirement.type === "string_equals"
        ? "string equals"
        : requirement.type === "string_equals_ignorecase"
          ? "string equals ignorecase"
          : "string contains";
      block.push(
        `          type: ${quoteYaml(typeName)}`,
        `          input: ${quoteYaml(input)}`,
        `          output: ${quoteYaml(output)}`
      );
      break;
    }
    case "regex_matches": {
      const regex = typeof requirement.regex === "string" ? requirement.regex : "";
      if (!input || input.length > 256 || !regex || regex.length > 256) return invalid("플레이스홀더와 정규식 패턴을 각각 256자 이내로 입력해 주세요.");
      try {
        new RegExp(regex);
      } catch {
        return invalid("정규식 패턴 문법이 올바르지 않습니다.");
      }
      block.push(
        `          type: ${quoteYaml("regex matches")}`,
        `          input: ${quoteYaml(input)}`,
        `          regex: ${quoteYaml(regex)}`
      );
      break;
    }
    case "compare": {
      const comparator = requirement.comparator;
      const validComparators = ["==", "!=", ">", ">=", "<", "<="];
      const expectedNumber = Number(output);
      if (!input || input.length > 256 || !validComparators.includes(comparator) || output.length === 0 || !Number.isFinite(expectedNumber)) {
        return invalid("숫자 비교는 플레이스홀더, 비교 방식, 기준 숫자를 올바르게 입력해 주세요.");
      }
      block.push(
        `          type: ${quoteYaml(comparator)}`,
        `          input: ${quoteYaml(input)}`,
        `          output: ${expectedNumber}`
      );
      break;
    }
    default:
      return invalid("지원하지 않는 조건 종류이므로 내보내지 않았습니다.");
  }
  return block;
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
  const buttonObjects = document.designObjects.filter((object): object is GuiButtonObject => object.kind === "button");
  const visualObjects = document.designObjects.filter((object) => object.kind !== "button");
  if (visualObjects.length > 0) {
    warnings.push(`헤더·텍스트·이미지·병합 영역 등 디자인 객체 ${visualObjects.length}개는 DeluxeMenus YAML에 포함되지 않습니다. 이 요소의 실제 게임 표시에는 별도 리소스팩/외형 작업이 필요합니다.`);
  }
  if (buttonObjects.length > 0) {
    warnings.push(`디자인 버튼 ${buttonObjects.length}개는 연결 슬롯에 지정한 클릭 동작만 YAML로 변환합니다. 버튼 라벨·색상·테두리 등의 외형은 YAML에 포함되지 않습니다.`);
  }
  for (const object of buttonObjects) {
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

  const configuredItems = validSlots.flatMap((slot) => [slot, ...(slot.alternateItems ?? [])]);
  if (configuredItems.some((item) => Boolean(item.itemModel?.trim() || item.tooltipStyle?.trim()))) {
    warnings.push("item_model과 tooltip_style은 Minecraft 1.21.2 이상에서만 지원됩니다. 프로젝트에 대상 Minecraft 버전이 지정되어 있지 않아 서버 버전과 직접 대조해야 합니다.");
  }
  if (configuredItems.some((item) => Object.values(item.modelDataComponent ?? {}).some((entries) => Array.isArray(entries) && entries.length > 0))) {
    warnings.push("model_data_component는 Minecraft 1.21.4 이상에서 사용하는 형식입니다. 이전 버전 서버에서는 표시되지 않을 수 있습니다.");
  }
  if (configuredItems.some((item) => item.hideTooltip === true || item.enchantmentGlintOverride === true || Boolean(item.rarity))) {
    warnings.push("hide_tooltip, enchantment_glint_override, rarity 설정은 Minecraft 1.20.5 이상을 기준으로 합니다. 이전 버전 서버에서는 적용되지 않을 수 있습니다.");
  }

  const lines: string[] = [
    `# Generated by MGUI Studio · ${document.name.replace(/[\r\n]/g, " ")}`,
    `menu_title: ${quoteYaml(document.title || document.name)}`,
  ];

  const rawAliases = Array.isArray(document.openCommandAliases) ? document.openCommandAliases : [];
  const openCommands = [openCommand];
  const seenOpenCommands = new Set<string>([openCommand]);
  if (rawAliases.length > 31) warnings.push("GUI 열기 명령어 별칭은 최대 31개까지 추가할 수 있습니다. 나머지는 제외합니다.");
  for (const rawAlias of rawAliases.slice(0, 31)) {
    const raw = typeof rawAlias === "string" ? rawAlias.trim() : "";
    if (!raw) continue;
    let firstToken = raw.split(" ")[0];
    while (firstToken.startsWith("/")) firstToken = firstToken.slice(1);
    const alias = [...firstToken].filter((character) =>
      (character >= "a" && character <= "z") ||
      (character >= "A" && character <= "Z") ||
      (character >= "0" && character <= "9") ||
      character === "_" || character === "-"
    ).join("").toLowerCase();
    if (!alias) {
      warnings.push("GUI 열기 명령어 별칭은 영문, 숫자, 밑줄(_) 및 하이픈(-)으로 입력해 주세요. 잘못된 별칭은 제외했습니다.");
      continue;
    }
    if (alias !== firstToken.toLowerCase()) warnings.push("GUI 열기 별칭 '" + raw + "'을(를) '" + alias + "'로 정리했습니다.");
    if (seenOpenCommands.has(alias)) {
      warnings.push("GUI 열기 별칭 '" + alias + "'은(는) 이미 등록된 명령어와 중복되어 제외했습니다.");
      continue;
    }
    seenOpenCommands.add(alias);
    openCommands.push(alias);
  }
  if (openCommands.length === 1) {
    lines.push(`open_command: ${quoteYaml(openCommand)}`);
  } else {
    lines.push("open_command:");
    for (const command of openCommands) lines.push(`  - ${quoteYaml(command)}`);
  }
  const commandArguments: string[] = [];
  const seenArguments = new Set<string>();
  const rawArguments = Array.isArray(document.args) ? document.args : [];
  if (rawArguments.length > 16) warnings.push("GUI 명령어 인수는 최대 16개까지 지원합니다. 나머지는 제외합니다.");
  for (const rawArgument of rawArguments.slice(0, 16)) {
    const argument = typeof rawArgument === "string" ? rawArgument.trim() : "";
    if (!argument) continue;
    if (argument.length > 32 || !/^[A-Za-z0-9_-]+$/.test(argument)) {
      warnings.push(`GUI 명령어 인수 '${argument}'는 영문, 숫자, 밑줄(_) 및 하이픈(-)으로 된 32자 이내 이름이어야 하므로 제외했습니다.`);
      continue;
    }
    if (seenArguments.has(argument)) {
      warnings.push(`GUI 명령어 인수 '${argument}'가 중복되어 뒤의 항목은 제외했습니다.`);
      continue;
    }
    seenArguments.add(argument);
    commandArguments.push(argument);
  }
  const hasCommandArguments = commandArguments.length > 0;
  if (document.registerCommand === true || hasCommandArguments) {
    lines.push("register_command: true");
    if (hasCommandArguments && document.registerCommand !== true) {
      warnings.push("GUI 명령어 인수(args)를 사용하므로 필요한 register_command: true를 자동으로 출력했습니다.");
    }
  }
  const argumentRegexes = new Map<string, string>();
  const rawArgumentRegexes = document.argumentRegexes && typeof document.argumentRegexes === "object"
    ? document.argumentRegexes
    : {};
  const rawArgumentAllowedValues = document.argumentAllowedValues && typeof document.argumentAllowedValues === "object"
    ? document.argumentAllowedValues
    : {};
  for (const [argumentName, rawPattern] of Object.entries(rawArgumentRegexes)) {
    const pattern = typeof rawPattern === "string" ? rawPattern.trim() : "";
    if (!pattern) continue;
    if (!seenArguments.has(argumentName)) {
      warnings.push(`명령어 인수 정규식 '${argumentName}'은(는) args에 등록되지 않아 제외했습니다.`);
      continue;
    }
    if (pattern.length > 256) {
      warnings.push(`명령어 인수 '${argumentName}'의 정규식은 256자 이내여야 하므로 제외했습니다.`);
      continue;
    }
    argumentRegexes.set(argumentName, pattern);
  }
  const argumentAllowedValuePatterns = new Map<string, string>();
  const regexSpecialCharacters = new Set(["\\", ".", "^", "$", "|", "?", "*", "+", "(", ")", "[", "]", "{", "}"]);
  if (Object.keys(rawArgumentAllowedValues).length > 16) {
    warnings.push("명령어 인수 허용 값 목록은 최대 16개 인수까지 지원합니다. 나머지는 제외합니다.");
  }
  for (const [argumentName, rawValues] of Object.entries(rawArgumentAllowedValues).slice(0, 16)) {
    if (!seenArguments.has(argumentName)) {
      warnings.push("명령어 인수 허용 값 목록 '" + argumentName + "'은(는) args에 등록되지 않아 제외했습니다.");
      continue;
    }
    if (!Array.isArray(rawValues)) continue;
    const values = [...new Set(rawValues
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter(Boolean))];
    if (values.length > 32) {
      warnings.push("명령어 인수 '" + argumentName + "' 허용 값은 최대 32개까지만 내보냅니다.");
    }
    const validValues = values.filter((entry) => entry.length <= 64).slice(0, 32);
    if (validValues.length !== values.length) {
      warnings.push("명령어 인수 '" + argumentName + "' 허용 값 중 64자를 초과하거나 최대 개수를 넘긴 항목은 제외했습니다.");
    }
    if (validValues.length === 0) continue;
    const escapedValues = validValues.map((value) => Array.from(value).map((character) =>
      regexSpecialCharacters.has(character) ? "\\" + character : character
    ).join(""));
    const allowPattern = "^(?:" + escapedValues.join("|") + ")$";
    if (allowPattern.length > 2048) {
      warnings.push("명령어 인수 '" + argumentName + "' 허용 값 목록이 너무 길어 제외했습니다.");
      continue;
    }
    argumentAllowedValuePatterns.set(argumentName, allowPattern);
  }
  const rawArgumentObjectTypes = document.argumentObjectTypes && typeof document.argumentObjectTypes === "object"
    ? document.argumentObjectTypes
    : {};
  const argumentObjectTypes = new Map<string, "int" | "double" | "uuid" | "player">();
  for (const [argumentName, rawObjectType] of Object.entries(rawArgumentObjectTypes).slice(0, 16)) {
    if (!seenArguments.has(argumentName)) {
      warnings.push(`명령어 인수 객체 유형 규칙 '${argumentName}'은(는) args에 등록되지 않아 제외했습니다.`);
      continue;
    }
    if (rawObjectType === "int" || rawObjectType === "double" || rawObjectType === "uuid" || rawObjectType === "player") {
      argumentObjectTypes.set(argumentName, rawObjectType);
    } else {
      warnings.push(`명령어 인수 '${argumentName}'의 객체 유형이 올바르지 않아 제외했습니다.`);
    }
  }
  const rawArgumentLengthRules = document.argumentLengthRules && typeof document.argumentLengthRules === "object"
    ? document.argumentLengthRules
    : {};
  const argumentLengthRules = new Map<string, { min?: number; max?: number }>();
  for (const [argumentName, rawRule] of Object.entries(rawArgumentLengthRules)) {
    if (!seenArguments.has(argumentName)) {
      warnings.push(`명령어 인수 글자 수 규칙 '${argumentName}'은(는) args에 등록되지 않아 제외했습니다.`);
      continue;
    }
    if (!rawRule || typeof rawRule !== "object") continue;
    const min = typeof rawRule.min === "number" && Number.isInteger(rawRule.min) && rawRule.min >= 0 && rawRule.min <= 256
      ? rawRule.min
      : undefined;
    const max = typeof rawRule.max === "number" && Number.isInteger(rawRule.max) && rawRule.max >= 0 && rawRule.max <= 256
      ? rawRule.max
      : undefined;
    if (min === undefined && max === undefined) {
      warnings.push(`명령어 인수 '${argumentName}'의 글자 수 규칙에 0~256 사이의 최소 또는 최대 길이를 입력해야 합니다.`);
      continue;
    }
    if (min !== undefined && max !== undefined && min > max) {
      warnings.push(`명령어 인수 '${argumentName}'의 최소 글자 수가 최대 글자 수보다 커서 글자 수 규칙을 제외했습니다.`);
      continue;
    }
    argumentLengthRules.set(argumentName, {
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {})
    });
  }
  const rawArgumentNumberRules = document.argumentNumberRules && typeof document.argumentNumberRules === "object"
    ? document.argumentNumberRules
    : {};
  const argumentNumberRules = new Map<string, { min?: number; max?: number }>();
  for (const [argumentName, rawRule] of Object.entries(rawArgumentNumberRules)) {
    if (!seenArguments.has(argumentName)) {
      warnings.push(`명령어 인수 숫자 범위 규칙 '${argumentName}'은(는) args에 등록되지 않아 제외했습니다.`);
      continue;
    }
    if (!rawRule || typeof rawRule !== "object") continue;
    const min = typeof rawRule.min === "number" && Number.isFinite(rawRule.min) && Math.abs(rawRule.min) <= 1_000_000_000_000
      ? rawRule.min
      : undefined;
    const max = typeof rawRule.max === "number" && Number.isFinite(rawRule.max) && Math.abs(rawRule.max) <= 1_000_000_000_000
      ? rawRule.max
      : undefined;
    if (min === undefined && max === undefined) {
      warnings.push(`명령어 인수 '${argumentName}'의 숫자 범위에 유효한 최소 또는 최대값을 입력해야 합니다.`);
      continue;
    }
    if (min !== undefined && max !== undefined && min > max) {
      warnings.push(`명령어 인수 '${argumentName}'의 최소 숫자값이 최대값보다 커서 숫자 범위 규칙을 제외했습니다.`);
      continue;
    }
    argumentNumberRules.set(argumentName, {
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {})
    });
  }
  const hasArgumentRegexes = argumentRegexes.size > 0;
  const hasArgumentLengthRules = argumentLengthRules.size > 0;
  const hasArgumentNumberRules = argumentNumberRules.size > 0;
  const hasArgumentAllowedValues = argumentAllowedValuePatterns.size > 0;
  const hasArgumentObjectTypes = argumentObjectTypes.size > 0;
  if (hasCommandArguments) {
    lines.push("args:");
    for (const argument of commandArguments) {
      const pattern = argumentRegexes.get(argument);
      const lengthRule = argumentLengthRules.get(argument);
      const numberRule = argumentNumberRules.get(argument);
      const allowedValuesPattern = argumentAllowedValuePatterns.get(argument);
      const objectType = argumentObjectTypes.get(argument);
      if (!hasArgumentRegexes && !hasArgumentLengthRules && !hasArgumentNumberRules && !hasArgumentAllowedValues && !hasArgumentObjectTypes) {
        lines.push("  - " + quoteYaml(argument));
        continue;
      }
      if (!pattern && !lengthRule && !numberRule && !allowedValuesPattern && !objectType) {
        lines.push("  " + quoteYaml(argument) + ": {}");
        continue;
      }
      lines.push("  " + quoteYaml(argument) + ":");
      if (pattern || lengthRule || numberRule || allowedValuesPattern || objectType) lines.push("    requirements:");
      if (pattern) {
        lines.push("      mgui_argument_regex:");
        lines.push('        type: "regex matches"');
        lines.push("        input: " + quoteYaml(`{${argument}}`));
        lines.push("        regex: " + quoteYaml(pattern));
        const customDenyMessage = typeof document.argumentRegexDenyMessage === "string"
          ? document.argumentRegexDenyMessage.trim()
          : "";
        const denyMessage = customDenyMessage || "&c입력값 형식이 올바르지 않습니다.";
        if (denyMessage.length > 256) {
          warnings.push("명령어 인수 검증 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
          lines.push('        deny_commands:');
          lines.push("          - " + quoteYaml("[message] &c입력값 형식이 올바르지 않습니다."));
        } else {
          lines.push("        deny_commands:");
          lines.push("          - " + quoteYaml("[message] " + denyMessage));
        }
      }
      if (lengthRule) {
        lines.push("      mgui_argument_length:");
        lines.push('        type: "string length"');
        lines.push("        input: " + quoteYaml(`{${argument}}`));
        if (lengthRule.min !== undefined) lines.push(`        min: ${lengthRule.min}`);
        if (lengthRule.max !== undefined) lines.push(`        max: ${lengthRule.max}`);
        const customLengthDenyMessage = typeof document.argumentLengthDenyMessage === "string"
          ? document.argumentLengthDenyMessage.trim()
          : "";
        const lengthDenyMessage = customLengthDenyMessage || "&c입력한 글자 수가 올바르지 않습니다.";
        if (lengthDenyMessage.length > 256) {
          warnings.push("인수 글자 수 검사 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
          lines.push('        deny_commands:');
          lines.push("          - " + quoteYaml("[message] &c입력한 글자 수가 올바르지 않습니다."));
        } else {
          lines.push("        deny_commands:");
          lines.push("          - " + quoteYaml("[message] " + lengthDenyMessage));
        }
      }
      if (numberRule) {
        const customNumberDenyMessage = typeof document.argumentNumberDenyMessage === "string"
          ? document.argumentNumberDenyMessage.trim()
          : "";
        const numberDenyMessage = customNumberDenyMessage || "&c입력한 숫자가 허용 범위를 벗어났습니다.";
        const appendNumericDeny = () => {
          if (numberDenyMessage.length > 256) {
            warnings.push("인수 숫자 범위 검사 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
            lines.push('        deny_commands:');
            lines.push("          - " + quoteYaml("[message] &c입력한 숫자가 허용 범위를 벗어났습니다."));
          } else {
            lines.push("        deny_commands:");
            lines.push("          - " + quoteYaml("[message] " + numberDenyMessage));
          }
        };
        if (numberRule.min !== undefined) {
          lines.push("      mgui_argument_number_min:");
          lines.push('        type: "greater than or equal to"');
          lines.push("        input: " + quoteYaml(`{${argument}}`));
          lines.push("        output: " + quoteYaml(String(numberRule.min)));
          appendNumericDeny();
        }
        if (numberRule.max !== undefined) {
          lines.push("      mgui_argument_number_max:");
          lines.push('        type: "less than or equal to"');
          lines.push("        input: " + quoteYaml(`{${argument}}`));
          lines.push("        output: " + quoteYaml(String(numberRule.max)));
          appendNumericDeny();
        }
      }
      if (objectType) {
        lines.push("      mgui_argument_object_type:");
        lines.push('        type: "is object"');
        lines.push("        input: " + quoteYaml(`{${argument}}`));
        lines.push("        object: " + quoteYaml(objectType));
        const customObjectDenyMessage = typeof document.argumentObjectDenyMessage === "string"
          ? document.argumentObjectDenyMessage.trim()
          : "";
        const objectDenyMessage = customObjectDenyMessage || "&c입력한 값의 유형이 올바르지 않습니다.";
        if (objectDenyMessage.length > 256) {
          warnings.push("객체 유형 검사 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
          lines.push("        deny_commands:");
          lines.push("          - " + quoteYaml("[message] &c입력한 값의 유형이 올바르지 않습니다."));
        } else {
          lines.push("        deny_commands:");
          lines.push("          - " + quoteYaml("[message] " + objectDenyMessage));
        }
      }
      if (allowedValuesPattern) {
        lines.push("      mgui_argument_allowed_values:");
        lines.push('        type: "regex matches"');
        lines.push("        input: " + quoteYaml("{" + argument + "}"));
        lines.push("        regex: " + quoteYaml(allowedValuesPattern));
        const customAllowedValuesDenyMessage = typeof document.argumentAllowedValuesDenyMessage === "string"
          ? document.argumentAllowedValuesDenyMessage.trim()
          : "";
        const allowedValuesDenyMessage = customAllowedValuesDenyMessage || "&c선택할 수 없는 값입니다.";
        if (allowedValuesDenyMessage.length > 256) {
          warnings.push("허용 값 목록 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
          lines.push('        deny_commands:');
          lines.push("          - " + quoteYaml("[message] &c선택할 수 없는 값입니다."));
        } else {
          lines.push('        deny_commands:');
          lines.push("          - " + quoteYaml("[message] " + allowedValuesDenyMessage));
        }
      }
    }
    if (document.argumentsSupportPlaceholders === true) {
      lines.push("arguments_support_placeholders: true");
    }
    const argsUsageMessage = typeof document.argsUsageMessage === "string" ? document.argsUsageMessage.trim() : "";
    if (argsUsageMessage) {
      if (argsUsageMessage.length > 256) {
        warnings.push("인수 누락 안내 메시지는 256자 이내여야 하므로 제외했습니다.");
      } else {
        lines.push("args_usage_message: " + quoteYaml(argsUsageMessage));
      }
    }
  } else {
    if (typeof document.argsUsageMessage === "string" && document.argsUsageMessage.trim()) {
      warnings.push("인수 누락 안내 메시지는 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (document.argumentsSupportPlaceholders === true) {
      warnings.push("arguments_support_placeholders는 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (Object.keys(rawArgumentRegexes).length > 0) {
      warnings.push("명령어 인수 정규식은 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (typeof document.argumentRegexDenyMessage === "string" && document.argumentRegexDenyMessage.trim()) {
      warnings.push("명령어 인수 정규식 실패 메시지는 정규식을 등록했을 때만 내보냅니다.");
    }
    if (Object.keys(rawArgumentLengthRules).length > 0) {
      warnings.push("명령어 인수 글자 수 규칙은 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (typeof document.argumentLengthDenyMessage === "string" && document.argumentLengthDenyMessage.trim()) {
      warnings.push("명령어 인수 글자 수 실패 메시지는 글자 수 규칙을 등록했을 때만 내보냅니다.");
    }
    if (Object.keys(rawArgumentNumberRules).length > 0) {
      warnings.push("명령어 인수 숫자 범위 규칙은 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (typeof document.argumentNumberDenyMessage === "string" && document.argumentNumberDenyMessage.trim()) {
      warnings.push("명령어 인수 숫자 범위 실패 메시지는 숫자 범위 규칙을 등록했을 때만 내보냅니다.");
    }
    if (Object.keys(rawArgumentAllowedValues).length > 0) {
      warnings.push("명령어 인수 허용 값 목록은 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (typeof document.argumentAllowedValuesDenyMessage === "string" && document.argumentAllowedValuesDenyMessage.trim()) {
      warnings.push("허용 값 목록 실패 메시지는 허용 값 목록을 등록했을 때만 내보냅니다.");
    }
  }
  if (document.parsePlaceholdersAfterArguments === true) lines.push("parse_placeholders_after_arguments: true");
  if (document.bypassOpenRequirements === true) lines.push("enable_open_requirements_bypass_permissions: true");
  lines.push(`size: ${Math.max(1, Math.min(6, document.rows)) * 9}`);

  const rawOpenPermission = typeof document.openPermission === "string"
    ? document.openPermission.trim()
    : "";
  const rawOpenItemMaterial = typeof document.openRequirementItemMaterial === "string"
    ? document.openRequirementItemMaterial.trim()
    : "";
  const rawOpenItemAmount = typeof document.openRequirementItemAmount === "number" &&
    Number.isInteger(document.openRequirementItemAmount) &&
    document.openRequirementItemAmount >= 1 &&
    document.openRequirementItemAmount <= 64
    ? document.openRequirementItemAmount
    : 1;
  const rawOpenItemData = document.openRequirementItemData;
  const rawOpenItemModelData = document.openRequirementItemModelData;
  const rawOpenItemName = typeof document.openRequirementItemName === "string" ? document.openRequirementItemName.trim() : "";
  const rawOpenItemLore = Array.isArray(document.openRequirementItemLore)
    ? document.openRequirementItemLore.filter((line): line is string => typeof line === "string").map((line) => line.trim()).filter(Boolean).slice(0, 20)
    : [];
  const rawOpenMoneyAmount = typeof document.openRequirementMoneyAmount === "number" &&
    Number.isFinite(document.openRequirementMoneyAmount) &&
    document.openRequirementMoneyAmount > 0 &&
    document.openRequirementMoneyAmount <= 1000000000
    ? document.openRequirementMoneyAmount
    : undefined;
  const rawOpenMoneyPlaceholder = typeof document.openRequirementMoneyPlaceholder === "string"
    ? document.openRequirementMoneyPlaceholder.trim()
    : "";
  const hasOpenMoneyPlaceholder = rawOpenMoneyPlaceholder.length > 0;
  const validOpenMoneyPlaceholder = hasOpenMoneyPlaceholder && rawOpenMoneyPlaceholder.length <= 256;
  const hasValidOpenMoneyThreshold = hasOpenMoneyPlaceholder
    ? validOpenMoneyPlaceholder
    : rawOpenMoneyAmount !== undefined;
  if (document.openRequirementMoneyAmount !== undefined && rawOpenMoneyAmount === undefined) {
    warnings.push("GUI 열기 필요 금액은 0보다 크고 1,000,000,000 이하의 숫자로 입력해 주세요. 잘못된 금액은 내보내지 않았습니다.");
  }
  if (hasOpenMoneyPlaceholder && !validOpenMoneyPlaceholder) {
    warnings.push("GUI 열기 금액 기준 플레이스홀더는 256자 이내로 입력해 주세요. 금액 조건은 내보내지 않았습니다.");
  }
  if (document.openRequirementMoneyNot === true && !hasValidOpenMoneyThreshold) {
    warnings.push("GUI 열기 금액 반대 조건을 사용하려면 올바른 필요 금액 또는 금액 기준 플레이스홀더를 입력해 주세요. 금액 조건은 내보내지 않았습니다.");
  }
  const openRequirementLines: string[] = [];
  if (rawOpenPermission) {
    const hasWhitespace = [...rawOpenPermission].some((character) =>
      character === " " || character === "\t" || character === "\r" || character === "\n"
    );
    if (hasWhitespace || rawOpenPermission.length > 128) {
      warnings.push("GUI 열기 권한은 공백 없이 128자 이내로 입력해 주세요. 잘못된 권한은 내보내지 않았습니다.");
    } else {
      openRequirementLines.push(
        "    mgui_open_permission:",
        '      type: "has permission"',
        "      permission: " + quoteYaml(rawOpenPermission)
      );
    }
  }
  const rawOpenPermissions = Array.isArray(document.openRequirementPermissions)
    ? [...new Set(document.openRequirementPermissions
        .filter((permission): permission is string => typeof permission === "string")
        .map((permission) => permission.trim())
        .filter(Boolean))]
    : [];
  const rawOpenPermissionMinimum = document.openRequirementPermissionMinimum;
  if (rawOpenPermissions.length > 0) {
    const invalidPermission = rawOpenPermissions.some((permission) => permission.length > 128 || /\s/.test(permission));
    const invalidMinimum = rawOpenPermissionMinimum !== undefined &&
      (!Number.isInteger(rawOpenPermissionMinimum) || rawOpenPermissionMinimum < 1 || rawOpenPermissionMinimum > rawOpenPermissions.length);
    if (rawOpenPermissions.length > 32 || invalidPermission) {
      warnings.push("GUI 열기 복수 권한은 공백 없이 각각 128자 이내, 최대 32개까지 입력해 주세요. 잘못된 권한 목록은 내보내지 않았습니다.");
    } else if (invalidMinimum) {
      warnings.push("복수 권한 중 필요한 개수는 1 이상이며 입력한 권한 개수 이하여야 합니다. 복수 권한 조건은 내보내지 않았습니다.");
    } else {
      openRequirementLines.push(
        "    mgui_open_permissions:",
        '      type: "has permissions"'
      );
      if (rawOpenPermissionMinimum !== undefined) {
        openRequirementLines.push("      minimum: " + String(rawOpenPermissionMinimum));
      }
      openRequirementLines.push("      permissions:");
      for (const permission of rawOpenPermissions) {
        openRequirementLines.push("        - " + quoteYaml(permission));
      }
    }
  } else if (rawOpenPermissionMinimum !== undefined) {
    warnings.push("복수 권한 중 필요한 개수를 설정하려면 먼저 권한 목록을 입력해 주세요.");
  }
  const rawOpenDeniedPermissions = Array.isArray(document.openRequirementDeniedPermissions)
    ? [...new Set(document.openRequirementDeniedPermissions
        .filter((permission): permission is string => typeof permission === "string")
        .flatMap((permission) => permission.split(/[\r\n]+|\\[rn]/g))
        .map((permission) => permission.trim())
        .filter(Boolean))]
    : [];
  if (rawOpenDeniedPermissions.length > 0) {
    const invalidDeniedPermission = rawOpenDeniedPermissions.some((permission) => permission.length > 128 || /\s/.test(permission));
    if (rawOpenDeniedPermissions.length > 32 || invalidDeniedPermission) {
      warnings.push("GUI 열기 차단 권한은 공백 없이 각각 128자 이내, 최대 32개까지 입력해 주세요. 잘못된 차단 권한 목록은 내보내지 않았습니다.");
    } else {
      openRequirementLines.push(
        "    mgui_open_denied_permissions:",
        '      type: "!has permissions"',
        "      permissions:"
      );
      for (const permission of rawOpenDeniedPermissions) {
        openRequirementLines.push("        - " + quoteYaml(permission));
      }
    }
  }
  if (rawOpenItemMaterial) {
    const normalized = materialForDeluxeMenus(rawOpenItemMaterial);
    if (!isValidDeluxeMenusMaterial(normalized.value)) {
      warnings.push("GUI 열기 필요 아이템 재료가 올바르지 않아 아이템 조건을 내보내지 않았습니다.");
    } else {
      const validItemData = rawOpenItemData === undefined || (Number.isInteger(rawOpenItemData) && rawOpenItemData >= 0 && rawOpenItemData <= 32767);
      const validItemModelData = rawOpenItemModelData === undefined || (Number.isInteger(rawOpenItemModelData) && rawOpenItemModelData >= 0 && rawOpenItemModelData <= 2147483647);
      if (!validItemData) warnings.push("GUI 열기 필요 아이템 데이터 값은 0~32,767 사이의 정수여야 합니다. 데이터 값은 제외했습니다.");
      if (!validItemModelData) warnings.push("GUI 열기 필요 아이템 CustomModelData는 0~2,147,483,647 사이의 정수여야 합니다. CustomModelData는 제외했습니다.");
      if (rawOpenItemName.length > 256) warnings.push("GUI 열기 필요 아이템 이름은 256자 이내로 입력해 주세요. 이름은 제외했습니다.");
      if (rawOpenItemLore.some((line) => line.length > 256)) warnings.push("GUI 열기 필요 아이템 설명은 각 줄을 256자 이내로 입력해 주세요. 설명은 제외했습니다.");
      openRequirementLines.push(
        "    mgui_open_item:",
        '      type: ' + quoteYaml(document.openRequirementItemNot === true ? "!has item" : "has item"),
        "      material: " + quoteYaml(normalized.value),
        "      amount: " + rawOpenItemAmount
      );
      if (validItemData && rawOpenItemData !== undefined) openRequirementLines.push("      data: " + rawOpenItemData);
      if (validItemModelData && rawOpenItemModelData !== undefined) openRequirementLines.push("      modeldata: " + rawOpenItemModelData);
      if (rawOpenItemName && rawOpenItemName.length <= 256) {
        openRequirementLines.push("      name: " + quoteYaml(rawOpenItemName));
      }
      if (rawOpenItemLore.length > 0 && !rawOpenItemLore.some((line) => line.length > 256)) {
        openRequirementLines.push("      lore:");
        for (const loreLine of rawOpenItemLore) openRequirementLines.push("        - " + quoteYaml(loreLine));
      }
      if (document.openRequirementItemNameContains === true) openRequirementLines.push("      name_contains: true");
      if (document.openRequirementItemNameIgnoreCase === true) openRequirementLines.push("      name_ignorecase: true");
      if (document.openRequirementItemLoreContains === true) openRequirementLines.push("      lore_contains: true");
      if (document.openRequirementItemStrict === true) openRequirementLines.push("      strict: true");
      if (document.openRequirementItemArmor === true) openRequirementLines.push("      armor: true");
      if (document.openRequirementItemOffhand === true) openRequirementLines.push("      offhand: true");
    }
  }
  if (validOpenMoneyPlaceholder) {
    openRequirementLines.push(
      "    mgui_open_money:",
      "      type: " + quoteYaml(document.openRequirementMoneyNot === true ? "!has money" : "has money"),
      "      placeholder: " + quoteYaml(rawOpenMoneyPlaceholder)
    );
  } else if (!hasOpenMoneyPlaceholder && rawOpenMoneyAmount !== undefined) {
    openRequirementLines.push(
      "    mgui_open_money:",
      "      type: " + quoteYaml(document.openRequirementMoneyNot === true ? "!has money" : "has money"),
      "      amount: " + String(rawOpenMoneyAmount)
    );
  }
  const rawOpenExpAmount = typeof document.openRequirementExpAmount === "number" &&
    Number.isInteger(document.openRequirementExpAmount) &&
    document.openRequirementExpAmount >= 1 &&
    document.openRequirementExpAmount <= 2147483647
    ? document.openRequirementExpAmount
    : undefined;
  if (document.openRequirementExpAmount !== undefined && rawOpenExpAmount === undefined) {
    warnings.push("GUI 열기 필요 경험치는 1 이상 2,147,483,647 이하의 정수로 입력해 주세요. 잘못된 경험치 조건은 내보내지 않았습니다.");
  }
  if (document.openRequirementExpNot === true && rawOpenExpAmount === undefined) {
    warnings.push("GUI 열기 경험치 반대 조건을 사용하려면 먼저 올바른 필요 경험치를 입력해 주세요. 경험치 조건은 내보내지 않았습니다.");
  }
  if (rawOpenExpAmount !== undefined) {
    openRequirementLines.push(
      "    mgui_open_exp:",
      "      type: " + quoteYaml(document.openRequirementExpNot === true ? "!has exp" : "has exp"),
      "      amount: " + String(rawOpenExpAmount),
      "      level: " + (document.openRequirementExpLevel === true ? "true" : "false")
    );
  }
  const rawOpenMetaKey = typeof document.openRequirementMetaKey === "string"
    ? document.openRequirementMetaKey.trim()
    : "";
  const rawOpenMetaValue = typeof document.openRequirementMetaValue === "string"
    ? document.openRequirementMetaValue.trim()
    : "";
  const rawOpenMetaType = typeof document.openRequirementMetaType === "string"
    ? document.openRequirementMetaType.trim().toUpperCase()
    : "STRING";
  if (rawOpenMetaKey || rawOpenMetaValue) {
    if (!rawOpenMetaKey || rawOpenMetaKey.length > 128 || !/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(rawOpenMetaKey)) {
      warnings.push("GUI 열기 메타데이터 키는 mgui:vip와 같은 네임스페이스 키 형식이어야 하며 128자 이내여야 합니다.");
    } else if (!rawOpenMetaValue || rawOpenMetaValue.length > 256) {
      warnings.push("GUI 열기 메타데이터 값은 1~256자로 입력해 주세요.");
    } else if (!["STRING", "DOUBLE", "LONG", "INTEGER"].includes(rawOpenMetaType)) {
      warnings.push("GUI 열기 메타데이터 자료형은 STRING, DOUBLE, LONG, INTEGER 중 하나여야 합니다.");
    } else if (["DOUBLE", "LONG", "INTEGER"].includes(rawOpenMetaType) && !Number.isFinite(Number(rawOpenMetaValue))) {
      warnings.push("숫자 메타데이터 값은 유효한 숫자로 입력해 주세요.");
    } else {
      openRequirementLines.push(
        "    mgui_open_meta:",
        "      type: " + quoteYaml(document.openRequirementMetaNot === true ? "!has meta" : "has meta"),
        "      key: " + quoteYaml(rawOpenMetaKey),
        "      meta_type: " + rawOpenMetaType,
        "      value: " + quoteYaml(rawOpenMetaValue)
      );
    }
  }
  const rawNearWorld = typeof document.openRequirementNearWorld === "string"
    ? document.openRequirementNearWorld.trim()
    : "";
  const nearValues = [
    document.openRequirementNearX,
    document.openRequirementNearY,
    document.openRequirementNearZ,
    document.openRequirementNearDistance
  ];
  const hasAnyNearValue = rawNearWorld.length > 0 || nearValues.some((value) => value !== undefined) || document.openRequirementNearNot === true;
  if (hasAnyNearValue) {
    const [nearX, nearY, nearZ, nearDistance] = nearValues.map(Number);
    const validNearCoordinates = nearValues.every((value) => value !== undefined && Number.isFinite(Number(value))) &&
      Number.isFinite(nearX) && Number.isFinite(nearY) && Number.isFinite(nearZ) &&
      Number.isFinite(nearDistance) && nearDistance >= 0 && nearDistance <= 1000000;
    if (!rawNearWorld || rawNearWorld.length > 128 || /[,\\s]/.test(rawNearWorld)) {
      warnings.push("GUI 열기 기준 월드는 공백이나 쉼표 없이 128자 이내로 입력해 주세요.");
    } else if (!validNearCoordinates) {
      warnings.push("GUI 열기 위치 제한은 X, Y, Z 좌표와 허용 거리를 모두 유효한 숫자로 입력해야 합니다. 거리는 0~1,000,000 블록이어야 합니다.");
    } else {
      openRequirementLines.push(
        "    mgui_open_near:",
        "      type: " + quoteYaml(document.openRequirementNearNot === true ? "!is near" : "is near"),
        "      location: " + quoteYaml([rawNearWorld, nearX, nearY, nearZ].join(",")),
        "      distance: " + String(nearDistance)
      );
    }
  }
  const rawOpenJavascriptExpression = typeof document.openRequirementJavascriptExpression === "string"
    ? document.openRequirementJavascriptExpression.trim()
    : "";
  if (rawOpenJavascriptExpression) {
    if (rawOpenJavascriptExpression.length > 1024) {
      warnings.push("GUI 열기 JavaScript 조건은 1,024자 이내로 입력해 주세요. 초과한 조건은 내보내지 않았습니다.");
    } else {
      openRequirementLines.push(
        "    mgui_open_javascript:",
        '      type: "javascript"',
        "      expression: " + quoteYaml(rawOpenJavascriptExpression)
      );
    }
  }
  const rawOpenPlaceholderInput = typeof document.openRequirementPlaceholderInput === "string"
    ? document.openRequirementPlaceholderInput.trim()
    : "";
  const rawOpenPlaceholderOutput = typeof document.openRequirementPlaceholderOutput === "string"
    ? document.openRequirementPlaceholderOutput.trim()
    : "";
  const rawOpenPlaceholderRegex = typeof document.openRequirementPlaceholderRegex === "string"
    ? document.openRequirementPlaceholderRegex.trim()
    : "";
  const rawOpenPlaceholderMinLength = document.openRequirementPlaceholderMinLength;
  const rawOpenPlaceholderMaxLength = document.openRequirementPlaceholderMaxLength;
  const rawOpenPlaceholderObjectType = typeof document.openRequirementPlaceholderObjectType === "string"
    ? document.openRequirementPlaceholderObjectType.trim().toUpperCase()
    : "";
  const rawOpenPlaceholderComparator = document.openRequirementPlaceholderComparator;
  const hasOpenPlaceholderLengthRule = rawOpenPlaceholderMinLength !== undefined || rawOpenPlaceholderMaxLength !== undefined;
  if (rawOpenPlaceholderInput || rawOpenPlaceholderOutput || rawOpenPlaceholderRegex || hasOpenPlaceholderLengthRule || rawOpenPlaceholderObjectType || rawOpenPlaceholderComparator) {
    if (!rawOpenPlaceholderInput) {
      warnings.push("GUI 열기 플레이스홀더 조건에는 플레이스홀더 입력이 필요합니다.");
    } else if (rawOpenPlaceholderInput.length > 256 || rawOpenPlaceholderOutput.length > 256 || rawOpenPlaceholderRegex.length > 256) {
      warnings.push("GUI 열기 플레이스홀더 입력·일치 값·정규식은 각각 256자 이내여야 합니다.");
    } else if (rawOpenPlaceholderComparator) {
      const validComparator = [">", ">=", "==", "!=", "<=", "<"].includes(rawOpenPlaceholderComparator);
      const numericOutput = rawOpenPlaceholderOutput === "" ? Number.NaN : Number(rawOpenPlaceholderOutput);
      if (!validComparator) {
        warnings.push("GUI 열기 플레이스홀더 숫자 비교 연산자는 >, >=, ==, !=, <=, < 중 하나여야 합니다.");
      } else if (!Number.isFinite(numericOutput)) {
        warnings.push("GUI 열기 플레이스홀더 숫자 비교의 일치 값은 유효한 숫자로 입력해 주세요.");
      } else {
        openRequirementLines.push(
          "    mgui_open_placeholder_number:",
          '      type: "' + rawOpenPlaceholderComparator + '"',
          "      input: " + quoteYaml(rawOpenPlaceholderInput),
          "      output: " + quoteYaml(rawOpenPlaceholderOutput)
        );
      }
    } else if (hasOpenPlaceholderLengthRule) {
      const validLengthRange = Number.isInteger(rawOpenPlaceholderMinLength) && Number.isInteger(rawOpenPlaceholderMaxLength)
        && Number(rawOpenPlaceholderMinLength) >= 0 && Number(rawOpenPlaceholderMaxLength) <= 1024
        && Number(rawOpenPlaceholderMinLength) <= Number(rawOpenPlaceholderMaxLength);
      if (!validLengthRange) {
        warnings.push("GUI 열기 플레이스홀더 문자열 길이는 최소·최대 글자 수를 모두 0~1024 범위의 정수로 입력하고, 최소값은 최대값 이하여야 합니다.");
      } else {
        openRequirementLines.push(
          "    mgui_open_placeholder_length:",
          '      type: "string length"',
          "      input: " + quoteYaml(rawOpenPlaceholderInput),
          "      min: " + String(rawOpenPlaceholderMinLength),
          "      max: " + String(rawOpenPlaceholderMaxLength)
        );
      }
    } else if (rawOpenPlaceholderObjectType) {
      if (!["INT", "DOUBLE", "PLAYER", "UUID"].includes(rawOpenPlaceholderObjectType)) {
        warnings.push("GUI 열기 플레이스홀더 자료형은 INT, DOUBLE, PLAYER, UUID 중 하나를 선택해 주세요.");
      } else {
        openRequirementLines.push(
          "    mgui_open_placeholder_object:",
          '      type: "is object"',
          "      input: " + quoteYaml(rawOpenPlaceholderInput),
          "      object: " + rawOpenPlaceholderObjectType
        );
      }
    } else if (rawOpenPlaceholderRegex) {
      openRequirementLines.push(
        "    mgui_open_placeholder:",
        '      type: "' + (document.openRequirementPlaceholderRegexNotMatches === true ? "!regex matches" : "regex matches") + '"',
        "      input: " + quoteYaml(rawOpenPlaceholderInput),
        "      regex: " + quoteYaml(rawOpenPlaceholderRegex)
      );
    } else if (!rawOpenPlaceholderOutput) {
      warnings.push("GUI 열기 플레이스홀더 조건은 정규식 또는 일치 값을 입력해야 합니다.");
    } else {
      openRequirementLines.push(
        "    mgui_open_placeholder:",
        '      type: "' + (document.openRequirementPlaceholderNotContains === true
          ? "!string contains"
          : document.openRequirementPlaceholderContains === true
            ? "string contains"
            : document.openRequirementPlaceholderNotEquals === true
              ? (document.openRequirementPlaceholderIgnoreCase === true ? "!string equals ignorecase" : "!string equals")
              : document.openRequirementPlaceholderIgnoreCase === true
                ? "string equals ignorecase"
                : "string equals") + '"',
        "      input: " + quoteYaml(rawOpenPlaceholderInput),
        "      output: " + quoteYaml(rawOpenPlaceholderOutput)
      );
    }
  }
  const parsePerRequirementOpenCommands = (
    rawCommands: string[] | undefined,
    label: string
  ): Map<string, string[]> => {
    const grouped = new Map<string, string[]>();
    const source = Array.isArray(rawCommands) ? rawCommands : [];
    let acceptedCount = 0;
    for (const rawLine of source) {
      const line = typeof rawLine === "string" ? rawLine.trim() : "";
      if (!line) continue;
      const separator = line.indexOf("|");
      if (separator <= 0) {
        warnings.push(label + " 명령어는 '조건키|[message] 내용' 형식으로 입력해 주세요. 잘못된 줄은 제외했습니다.");
        continue;
      }
      const requirementKey = line.slice(0, separator).trim();
      const command = line.slice(separator + 1).trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(requirementKey)) {
        warnings.push(label + " 명령어의 조건키는 영문·숫자·밑줄·하이픈으로 64자 이내로 입력해 주세요.");
        continue;
      }
      const closingBracket = command.indexOf("]");
      if (!command.startsWith("[") || closingBracket < 2) {
        warnings.push(label + " 명령어는 [message] 내용처럼 DeluxeMenus 액션 형식으로 입력해 주세요. 잘못된 줄은 제외했습니다.");
        continue;
      }
      if (command.length > 512) {
        warnings.push(label + " 액션은 한 줄 512자 이내로 입력해 주세요. 긴 줄은 제외했습니다.");
        continue;
      }
      if (acceptedCount >= 64) {
        warnings.push(label + " 명령어는 최대 64줄까지만 내보냅니다.");
        break;
      }
      const commands = grouped.get(requirementKey) ?? [];
      commands.push(command);
      grouped.set(requirementKey, commands);
      acceptedCount += 1;
    }
    return grouped;
  };

  const perRequirementDenyCommands = parsePerRequirementOpenCommands(
    document.openRequirementPerRuleDenyCommands,
    "개별 조건 실패"
  );
  const perRequirementSuccessCommands = parsePerRequirementOpenCommands(
    document.openRequirementPerRuleSuccessCommands,
    "개별 조건 성공"
  );
  const existingOpenRequirementKeys = new Set(
    openRequirementLines
      .map((line) => line.match(/^    ([A-Za-z0-9_-]+):$/)?.[1])
      .filter((key): key is string => typeof key === "string")
  );
  for (const key of perRequirementDenyCommands.keys()) {
    if (!existingOpenRequirementKeys.has(key)) {
      warnings.push("개별 조건 실패 명령어의 조건키 '" + key + "'에 해당하는 GUI 열기 조건이 없어 제외했습니다.");
    }
  }
  for (const key of perRequirementSuccessCommands.keys()) {
    if (!existingOpenRequirementKeys.has(key)) {
      warnings.push("개별 조건 성공 명령어의 조건키 '" + key + "'에 해당하는 GUI 열기 조건이 없어 제외했습니다.");
    }
  }

  if (perRequirementDenyCommands.size > 0 || perRequirementSuccessCommands.size > 0) {
    const linesWithPerRequirementCommands: string[] = [];
    let index = 0;
    while (index < openRequirementLines.length) {
      const header = openRequirementLines[index];
      const match = header.match(/^    ([A-Za-z0-9_-]+):$/);
      if (!match) {
        linesWithPerRequirementCommands.push(header);
        index += 1;
        continue;
      }
      const requirementKey = match[1];
      linesWithPerRequirementCommands.push(header);
      index += 1;
      while (
        index < openRequirementLines.length &&
        !/^    [A-Za-z0-9_-]+:$/.test(openRequirementLines[index])
      ) {
        linesWithPerRequirementCommands.push(openRequirementLines[index]);
        index += 1;
      }

      const successCommands = perRequirementSuccessCommands.get(requirementKey) ?? [];
      if (successCommands.length > 0) {
        linesWithPerRequirementCommands.push("      success_commands:");
        for (const command of successCommands) {
          linesWithPerRequirementCommands.push("        - " + quoteYaml(command));
        }
      }
      const denyCommands = perRequirementDenyCommands.get(requirementKey) ?? [];
      if (denyCommands.length > 0) {
        linesWithPerRequirementCommands.push("      deny_commands:");
        for (const command of denyCommands) {
          linesWithPerRequirementCommands.push("        - " + quoteYaml(command));
        }
      }
    }
    openRequirementLines.splice(0, openRequirementLines.length, ...linesWithPerRequirementCommands);
  }

  const rawOpenRequirementMinimum = document.openRequirementMinimum;
  const openRequirementBlockCount = openRequirementLines.filter((line) => /^    [A-Za-z0-9_-]+:$/.test(line)).length;
  const validOpenRequirementMinimum = rawOpenRequirementMinimum !== undefined &&
    Number.isInteger(rawOpenRequirementMinimum) &&
    rawOpenRequirementMinimum >= 1 &&
    rawOpenRequirementMinimum <= openRequirementBlockCount;
  if (rawOpenRequirementMinimum !== undefined && !validOpenRequirementMinimum) {
    warnings.push(openRequirementBlockCount === 0
      ? "GUI 열기 최소 통과 개수를 설정하려면 먼저 GUI 열기 조건을 하나 이상 입력해 주세요."
      : `GUI 열기 최소 통과 개수는 1~${openRequirementBlockCount} 사이의 정수여야 합니다. 기존처럼 모든 조건을 필수로 내보냈습니다.`);
  }
  if (document.openRequirementStopAtSuccess === true && !validOpenRequirementMinimum) {
    warnings.push("GUI 열기 조건 조기 중단을 사용하려면 유효한 최소 통과 개수를 먼저 설정해 주세요.");
  }
  if (openRequirementLines.length > 0) {
    const exportedOpenRequirementLines = validOpenRequirementMinimum
      ? openRequirementLines.flatMap((line) =>
          /^    [A-Za-z0-9_-]+:$/.test(line) ? [line, "      optional: true"] : [line]
        )
      : openRequirementLines;
    lines.push("open_requirement:");
    if (validOpenRequirementMinimum) {
      lines.push("  minimum_requirements: " + String(rawOpenRequirementMinimum));
      if (document.openRequirementStopAtSuccess === true) lines.push("  stop_at_success: true");
    }
    lines.push("  requirements:");
    lines.push(...exportedOpenRequirementLines);
    lines.push("  deny_commands:");
    const rawOpenDenyMessage = typeof document.openRequirementDenyMessage === "string"
      ? document.openRequirementDenyMessage.trim()
      : "";
    const openDenyMessage = rawOpenDenyMessage || "&c이 GUI를 열기 위한 조건을 만족하지 못했습니다.";
    if (openDenyMessage.length > 256) {
      warnings.push("GUI 열기 조건 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
      lines.push("    - " + quoteYaml("[message] &c이 GUI를 열기 위한 조건을 만족하지 못했습니다."));
    } else {
      lines.push("    - " + quoteYaml("[message] " + openDenyMessage));
    }

    const rawOpenDenyCommands = Array.isArray(document.openRequirementDenyCommands)
      ? document.openRequirementDenyCommands
      : [];
    const validOpenDenyCommands: string[] = [];
    for (const rawCommand of rawOpenDenyCommands) {
      const command = typeof rawCommand === "string" ? rawCommand.trim() : "";
      if (!command) continue;
      const closingBracket = command.indexOf("]");
      if (!command.startsWith("[") || closingBracket < 2) {
        warnings.push("GUI 열기 실패 추가 명령어는 [message] 내용처럼 DeluxeMenus 액션 형식으로 입력해 주세요. 잘못된 줄은 제외했습니다.");
        continue;
      }
      if (command.length > 512) {
        warnings.push("GUI 열기 실패 추가 명령어는 한 줄 512자 이내로 입력해 주세요. 긴 줄은 제외했습니다.");
        continue;
      }
      if (validOpenDenyCommands.length >= 32) {
        warnings.push("GUI 열기 실패 추가 명령어는 최대 32줄까지만 내보냅니다.");
        break;
      }
      validOpenDenyCommands.push(command);
    }
    for (const command of validOpenDenyCommands) {
      lines.push("    - " + quoteYaml(command));
    }

    const rawOpenSuccessCommands = Array.isArray(document.openRequirementSuccessCommands)
      ? document.openRequirementSuccessCommands
      : [];
    const validOpenSuccessCommands: string[] = [];
    for (const rawCommand of rawOpenSuccessCommands) {
      const command = typeof rawCommand === "string" ? rawCommand.trim() : "";
      if (!command) continue;
      const closingBracket = command.indexOf("]");
      if (!command.startsWith("[") || closingBracket < 2) {
        warnings.push("GUI 열기 성공 명령어는 [message] 내용처럼 DeluxeMenus 액션 형식으로 입력해 주세요. 잘못된 줄은 제외했습니다.");
        continue;
      }
      if (command.length > 512) {
        warnings.push("GUI 열기 성공 명령어는 한 줄 512자 이내로 입력해 주세요. 긴 줄은 제외했습니다.");
        continue;
      }
      if (validOpenSuccessCommands.length >= 32) {
        warnings.push("GUI 열기 성공 명령어는 최대 32줄까지만 내보냅니다.");
        break;
      }
      validOpenSuccessCommands.push(command);
    }
    if (validOpenSuccessCommands.length > 0) {
      lines.push("  success_commands:");
      for (const command of validOpenSuccessCommands) {
        lines.push("    - " + quoteYaml(command));
      }
    }
  } else if (
    (typeof document.openRequirementDenyMessage === "string" && document.openRequirementDenyMessage.trim()) ||
    (Array.isArray(document.openRequirementDenyCommands) && document.openRequirementDenyCommands.some((command) => typeof command === "string" && command.trim())) ||
    (Array.isArray(document.openRequirementSuccessCommands) && document.openRequirementSuccessCommands.some((command) => typeof command === "string" && command.trim()))
  ) {
    warnings.push("GUI 열기 조건 실패·성공 명령어는 GUI 열기 조건을 하나 이상 설정했을 때만 내보냅니다.");
  }


  const normalizeMenuEventCommands = (raw: string[] | undefined, label: string): string[] => {
    if (!Array.isArray(raw)) return [];
    const commands: string[] = [];
    for (const rawCommand of raw) {
      const command = typeof rawCommand === "string" ? rawCommand.trim() : "";
      if (!command) continue;
      const closingBracket = command.indexOf("]");
      if (!command.startsWith("[") || closingBracket < 2) {
        warnings.push(label + " 명령어는 [message] 내용처럼 DeluxeMenus 액션 형식으로 입력해 주세요. 잘못된 줄은 제외했습니다.");
        continue;
      }
      if (command.length > 512) {
        warnings.push(label + " 명령어는 한 줄 512자 이내로 입력해 주세요. 긴 줄은 제외했습니다.");
        continue;
      }
      if (commands.length >= 32) {
        warnings.push(label + " 명령어는 최대 32개까지 내보냅니다.");
        break;
      }
      commands.push(command);
    }
    return commands;
  };

  const openEventCommands = normalizeMenuEventCommands(document.openCommands, "GUI 열기");
  if (openEventCommands.length > 0) {
    lines.push("open_commands:");
    for (const command of openEventCommands) lines.push("  - " + quoteYaml(command));
  }

  const closeEventCommands = normalizeMenuEventCommands(document.closeCommands, "GUI 닫기");
  if (closeEventCommands.length > 0) {
    lines.push("close_commands:");
    for (const command of closeEventCommands) lines.push("  - " + quoteYaml(command));
  }

  const dynamicAmounts = new Map<string, string>();
  const itemModels = new Map<string, string>();
  const tooltipStyles = new Map<string, string>();
  for (const slot of validSlots) {
    const rawDynamicAmount = typeof slot.dynamicAmount === "string" ? slot.dynamicAmount.trim() : "";
    if (rawDynamicAmount) {
      if (rawDynamicAmount.length > 128 || /\s/.test(rawDynamicAmount) || !/^%[^%]+%$/.test(rawDynamicAmount)) {
        warnings.push(`슬롯 ${slot.slotIndex}: 동적 수량은 공백 없는 단일 Placeholder 형식(예: %player_level%)으로 입력해야 하므로 제외했습니다.`);
      } else {
        dynamicAmounts.set(slot.id, rawDynamicAmount);
      }
    }

    const rawItemModel = typeof slot.itemModel === "string" ? slot.itemModel.trim() : "";
    if (rawItemModel) {
      if (rawItemModel.length > 128 || !/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(rawItemModel)) {
        warnings.push(`슬롯 ${slot.slotIndex}: 아이템 모델 키는 mypack:diamond_icon 형식의 네임스페이스 키여야 하므로 제외했습니다.`);
      } else {
        itemModels.set(slot.id, rawItemModel);
      }
    }
    const rawTooltipStyle = typeof slot.tooltipStyle === "string" ? slot.tooltipStyle.trim() : "";
    if (rawTooltipStyle) {
      if (rawTooltipStyle.length > 128 || !/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(rawTooltipStyle)) {
        warnings.push(`슬롯 ${slot.slotIndex}: 툴팁 스타일 키는 mypack:custom_tooltip 형식의 네임스페이스 키여야 하므로 제외했습니다.`);
      } else {
        tooltipStyles.set(slot.id, rawTooltipStyle);
      }
    }
  }
  const isPlaceholderUpdateEnabled = (slot: GuiSlot) =>
    slot.updatePlaceholders === true ||
    slot.extra?.updatePlaceholders === true ||
    dynamicAmounts.has(slot.id);
  const hasPlaceholderUpdates = validSlots.some(isPlaceholderUpdateEnabled);
  if (hasPlaceholderUpdates) {
    const rawInterval = Number(document.updateInterval ?? 10);
    const updateInterval = Number.isFinite(rawInterval) ? Math.max(1, Math.min(3600, Math.round(rawInterval))) : 10;
    lines.push(`update_interval: ${updateInterval}`);
  }
  if (document.refresh === true) {
    const rawRefreshInterval = Number(document.refreshInterval ?? 10);
    const refreshInterval = Number.isFinite(rawRefreshInterval) ? Math.max(1, Math.min(3600, Math.round(rawRefreshInterval))) : 10;
    lines.push("refresh: true");
    lines.push(`refresh_interval: ${refreshInterval}`);
  }

  lines.push("items:");

  let exportedItemCount = 0;
  for (const slot of validSlots) {
    const material = materialForDeluxeMenus(slot.material);
    if (!material.value || !isValidDeluxeMenusMaterial(material.value)) {
      warnings.push(`슬롯 ${slot.slotIndex}: Material '${slot.material}' 형식이 올바르지 않아 제외했습니다.`);
      continue;
    }
    if (material.customNamespace) {
      warnings.push(`슬롯 ${slot.slotIndex}: 사용자 네임스페이스 Material '${material.value}'은 서버의 해당 아이템 플러그인 형식과 일치하는지 확인해야 합니다.`);
    }

    const extraFieldsNotExported = [
      ["recipe", "제작 레시피"],
      ["resultAmount", "제작 결과 수량"],
      ["collectionKey", "도감 항목 ID"],
      ["collectionCategory", "도감 카테고리"],
      ["questId", "퀘스트 ID"],
      ["progressText", "퀘스트 진행 문구"],
      ["reward", "보상 정보"],
      ["targetCount", "목표 수량"],
      ["successRate", "강화 성공률"],
      ["upgradeLevel", "강화 단계"],
      ["destinationPage", "이동 페이지"],
      ["storagePage", "저장 페이지"]
    ] as const;
    const configuredExtraLabels = extraFieldsNotExported
      .filter(([key]) => {
        const value = slot.extra?.[key];
        return value !== undefined && value !== null && String(value).trim().length > 0;
      })
      .map(([, label]) => label);
    if (configuredExtraLabels.length > 0) {
      warnings.push(`슬롯 ${slot.slotIndex}: ${configuredExtraLabels.join(", ")} 설정은 MGUI 전용 데이터이며 DeluxeMenus YAML에는 자동 변환되지 않습니다.`);
    }

    const clickTypes = (["left", "right", "shiftLeft", "shiftRight", "middle"] as const)
      .map((side) => getActionForSide(slot, side).type);
    if (slot.extra?.price !== undefined && !clickTypes.includes("buy")) {
      warnings.push(`슬롯 ${slot.slotIndex}: 구매 가격은 클릭 동작을 '구매'로 설정해야 DeluxeMenus 구매 조건/명령어로 변환됩니다.`);
    }
    if (slot.extra?.sellPrice !== undefined && !clickTypes.includes("sell")) {
      warnings.push(`슬롯 ${slot.slotIndex}: 판매 가격은 클릭 동작을 '판매'로 설정해야 DeluxeMenus 판매 조건/명령어로 변환됩니다.`);
    }

    const linkedButtons = buttonLinks.get(slot.slotIndex) ?? [];
    const leftClickWithCondition = applyClickRestrictions(
      getSlotClickExport(slot, linkedButtons, "left", warnings, document.kind === "shop"),
      "left", slot, slot.leftClickPermission, slot.clickRequirements?.left,
      slot.clickRequirementMinimums?.left, warnings
    );
    const rightClickWithCondition = applyClickRestrictions(
      getSlotClickExport(slot, linkedButtons, "right", warnings, document.kind === "shop"),
      "right", slot, slot.rightClickPermission, slot.clickRequirements?.right,
      slot.clickRequirementMinimums?.right, warnings
    );
    const shiftLeftClickWithCondition = applyClickRestrictions(
      getSlotClickExport(slot, linkedButtons, "shiftLeft", warnings, document.kind === "shop"),
      "shiftLeft", slot, slot.shiftLeftClickPermission, slot.clickRequirements?.shiftLeft,
      slot.clickRequirementMinimums?.shiftLeft, warnings
    );
    const shiftRightClickWithCondition = applyClickRestrictions(
      getSlotClickExport(slot, linkedButtons, "shiftRight", warnings, document.kind === "shop"),
      "shiftRight", slot, slot.shiftRightClickPermission, slot.clickRequirements?.shiftRight,
      slot.clickRequirementMinimums?.shiftRight, warnings
    );
    const middleClick = applyClickRestrictions(
      getSlotClickExport(slot, linkedButtons, "middle", warnings, document.kind === "shop"),
      "middle", slot, slot.middleClickPermission, slot.clickRequirements?.middle,
      slot.clickRequirementMinimums?.middle, warnings
    );
    const leftCommands = leftClickWithCondition.commands;
    const rightCommands = rightClickWithCondition.commands;
    const shiftLeftCommands = shiftLeftClickWithCondition.commands;
    const shiftRightCommands = shiftRightClickWithCondition.commands;
    const middleCommands = middleClick.commands;
    const linkedButton = linkedButtons.length === 1 ? linkedButtons[0] : null;
    const displayName = slot.displayName.trim() || (linkedButton?.actionType !== "none" ? linkedButton?.label : "") || "";

    const alternateExports: Array<{
      variant: NonNullable<GuiSlot["alternateItems"]>[number];
      index: number;
      material: string;
      viewRequirementBlocks: Array<{ lines: string[]; optional: boolean }>;
      useOptionalViewRequirements: boolean;
      effectiveViewMinimum: number;
    }> = [];
    const configuredAlternates = Array.isArray(slot.alternateItems) ? slot.alternateItems.slice(0, 10) : [];
    if ((slot.alternateItems?.length ?? 0) > 10) {
      warnings.push(`슬롯 ${slot.slotIndex}: 대체 아이템은 최대 10개까지만 내보냅니다.`);
    }
    configuredAlternates.forEach((variant, variantIndex) => {
      const alternateMaterial = materialForDeluxeMenus(variant.material);
      if (!alternateMaterial.value || !isValidDeluxeMenusMaterial(alternateMaterial.value)) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${variantIndex + 1}번 대체 아이템 Material 형식이 올바르지 않아 제외했습니다.`);
        return;
      }
      if (alternateMaterial.customNamespace) {
        warnings.push(`슬롯 ${slot.slotIndex}: 대체 아이템 사용자 네임스페이스 Material '${alternateMaterial.value}'은 서버 플러그인 형식과 일치하는지 확인해야 합니다.`);
      }
      const alternateAmount = Number(variant.amount);
      if (!Number.isInteger(alternateAmount) || alternateAmount < 1 || alternateAmount > 64) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${variantIndex + 1}번 대체 아이템 수량은 1~64 사이의 정수여야 합니다.`);
        return;
      }
      const alternateRequirements = Array.isArray(variant.viewRequirements) ? variant.viewRequirements.slice(0, 10) : [];
      const alternateViewRequirementBlocks: Array<{ lines: string[]; optional: boolean }> = [];
      alternateRequirements.forEach((requirement, requirementIndex) => {
        const requirementLines = buildViewRequirementBlock(
          slot,
          requirement,
          requirementIndex,
          warnings,
          `_alt_${variantIndex + 1}`
        );
        if (requirementLines) alternateViewRequirementBlocks.push({ lines: requirementLines, optional: true });
      });
      if (alternateViewRequirementBlocks.length === 0) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${variantIndex + 1}번 대체 아이템은 유효한 표시 조건이 없어 내보내지 않았습니다.`);
        return;
      }
      const optionalCount = alternateViewRequirementBlocks.filter((entry) => entry.optional).length;
      const requestedMinimum = Number(variant.viewRequirementMinimums);
      const effectiveMinimum = Number.isInteger(requestedMinimum) && requestedMinimum >= 1 && requestedMinimum <= optionalCount
        ? requestedMinimum
        : optionalCount;
      alternateExports.push({
        variant,
        index: variantIndex,
        material: alternateMaterial.value,
        viewRequirementBlocks: alternateViewRequirementBlocks,
        useOptionalViewRequirements: optionalCount > 1 && effectiveMinimum < optionalCount,
        effectiveViewMinimum: effectiveMinimum
      });
    });

    const configuredBasePriority = slot.priority !== undefined &&
      Number.isInteger(Number(slot.priority)) &&
      Number(slot.priority) >= 0 &&
      Number(slot.priority) <= 2147483647
      ? Number(slot.priority)
      : 1;
    const lastAlternatePriority = alternateExports.reduce(
      (maximum, alternate) => Math.max(maximum, alternate.index),
      -1
    );
    const effectiveBasePriority = Math.max(configuredBasePriority, lastAlternatePriority + 1);
    if (effectiveBasePriority !== configuredBasePriority) {
      warnings.push(`슬롯 ${slot.slotIndex}: 대체 아이템과 우선순위가 겹치지 않도록 기본 아이템 우선순위를 ${effectiveBasePriority}로 조정했습니다.`);
    }

    lines.push(`  ${quoteYaml("slot_" + slot.slotIndex)}:`);
    lines.push(`    material: ${quoteYaml(material.value)}`);
    const rawAdditionalSlots = typeof slot.additionalSlots === "string" ? slot.additionalSlots.trim() : "";
    if (rawAdditionalSlots) {
      const parsedAdditionalSlots: number[] = [];
      let validAdditionalSlots = true;
      for (const part of rawAdditionalSlots.split(",")) {
        const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
        if (!match) { validAdditionalSlots = false; break; }
        const start = Number(match[1]);
        const end = match[2] === undefined ? start : Number(match[2]);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= document.rows * 9 || end - start > 53) {
          validAdditionalSlots = false;
          break;
        }
        for (let value = start; value <= end; value += 1) parsedAdditionalSlots.push(value);
      }
      const uniqueAdditionalSlots = [...new Set(parsedAdditionalSlots)].filter((value) => value !== slot.slotIndex);
      if (validAdditionalSlots && uniqueAdditionalSlots.length > 0) {
        const slotSet = [...new Set([slot.slotIndex, ...uniqueAdditionalSlots])].sort((a, b) => a - b);
        const ranges: string[] = [];
        for (let index = 0; index < slotSet.length;) {
          let rangeEnd = index;
          while (rangeEnd + 1 < slotSet.length && slotSet[rangeEnd + 1] === slotSet[rangeEnd] + 1) rangeEnd += 1;
          ranges.push(rangeEnd > index ? `${slotSet[index]}-${slotSet[rangeEnd]}` : String(slotSet[index]));
          index = rangeEnd + 1;
        }
        lines.push("    slots:");
        for (const range of ranges) lines.push(`      - ${quoteYaml(range)}`);
      } else if (!validAdditionalSlots) {
        warnings.push(`슬롯 ${slot.slotIndex}: 추가 배치 슬롯은 0~${document.rows * 9 - 1} 범위의 번호 또는 0-8 같은 범위로 입력해야 하므로 제외했습니다.`);
        lines.push(`    slot: ${slot.slotIndex}`);
      } else {
        lines.push(`    slot: ${slot.slotIndex}`);
      }
    } else {
      lines.push(`    slot: ${slot.slotIndex}`);
    }
    if (slot.priority !== undefined) {
      const priority = Number(slot.priority);
      if (!Number.isInteger(priority) || priority < 0 || priority > 2147483647) {
        warnings.push(`슬롯 ${slot.slotIndex}: 표시 우선순위는 0~2,147,483,647 사이의 정수여야 하므로 기본값 1을 사용했습니다.`);
      }
    }
    if (slot.priority !== undefined || effectiveBasePriority !== 1) {
      lines.push(`    priority: ${effectiveBasePriority}`);
    }
    if (isPlaceholderUpdateEnabled(slot)) lines.push("    update: true");
    const dynamicAmount = dynamicAmounts.get(slot.id);
    if (dynamicAmount) {
      lines.push(`    dynamic_amount: ${quoteYaml(dynamicAmount)}`);
    } else if (slot.amount > 1) {
      lines.push(`    amount: ${Math.max(1, Math.min(64, Math.round(slot.amount)))}`);
    }
    const itemModel = itemModels.get(slot.id);
    if (itemModel) lines.push(`    item_model: ${quoteYaml(itemModel)}`);
    const tooltipStyle = tooltipStyles.get(slot.id);
    if (tooltipStyle) lines.push(`    tooltip_style: ${quoteYaml(tooltipStyle)}`);
    const rgb = typeof slot.rgb === "string" ? slot.rgb.trim() : "";
    if (rgb) {
      if (/^#[0-9A-Fa-f]{6}$/.test(rgb)) {
        const channels = [1, 3, 5].map((index) => parseInt(rgb.slice(index, index + 2), 16));
        lines.push(`    rgb: ${channels.join(", ")}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: RGB 색상은 #RRGGBB 형식이어야 하므로 제외했습니다.`);
      }
    }
    const potionEffects = [...new Set((slot.potionEffects ?? []).filter((entry) => /^[A-Z0-9_]+;[1-9][0-9]{0,7};[0-9]{1,3}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()))].slice(0, 10);
    if (potionEffects.length > 0) {
      lines.push("    potion_effects:");
      for (const effect of potionEffects) lines.push(`      - ${quoteYaml(effect)}`);
    }
    if (slot.lightLevel !== undefined) {
      const lightLevel = Number(slot.lightLevel);
      if (Number.isInteger(lightLevel) && lightLevel >= 0 && lightLevel <= 15) {
        lines.push(`    light_level: ${lightLevel}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: 광원 밝기는 0~15 사이의 정수여야 하므로 제외했습니다.`);
      }
    }
    const trimMaterial = typeof slot.trimMaterial === "string" ? slot.trimMaterial.trim() : "";
    const trimPattern = typeof slot.trimPattern === "string" ? slot.trimPattern.trim() : "";
    if (trimMaterial && trimPattern) {
      if (/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(trimMaterial) && /^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(trimPattern)) {
        lines.push(`    trim_material: ${quoteYaml(trimMaterial)}`);
        lines.push(`    trim_pattern: ${quoteYaml(trimPattern)}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: 방어구 장식 값은 minecraft:quartz와 같은 소문자 네임스페이스 키 형식이어야 하므로 제외했습니다.`);
      }
    } else if (trimMaterial || trimPattern) {
      warnings.push(`슬롯 ${slot.slotIndex}: 방어구 장식은 재료와 문양을 모두 입력해야 적용되므로 제외했습니다.`);
    }
    const bannerBaseColor = typeof slot.bannerBaseColor === "string" ? slot.bannerBaseColor.trim().toUpperCase() : "";
    const bannerMeta = normalizeBannerMetaEntries(slot.bannerMeta).filter((entry) => !entry.endsWith(";BASE"));
    if (bannerBaseColor) {
      if ((GUI_BANNER_DYE_COLORS as readonly string[]).includes(bannerBaseColor)) bannerMeta.unshift(`${bannerBaseColor};BASE`);
      else warnings.push(`슬롯 ${slot.slotIndex}: 배너·방패 바탕색은 표준 DyeColor 16종 중 하나여야 하므로 제외했습니다.`);
    }
    if (bannerMeta.length > 0) {
      lines.push("    banner_meta:");
      for (const pattern of bannerMeta.slice(0, 20)) lines.push(`      - ${quoteYaml(pattern)}`);
    } else if (Array.isArray(slot.bannerMeta) && slot.bannerMeta.some((entry) => typeof entry === "string" && entry.trim())) {
      warnings.push(`슬롯 ${slot.slotIndex}: 배너 문양 형식은 WHITE;CREEPER처럼 색상;문양이어야 합니다. 유효하지 않은 항목은 제외했습니다.`);
    }
    if (bannerBaseColor && (GUI_BANNER_DYE_COLORS as readonly string[]).includes(bannerBaseColor)) {
      lines.push(`    base_color: ${bannerBaseColor}`);
    }
    const rarity = typeof slot.rarity === "string" ? slot.rarity.trim().toUpperCase() : "";
    if (rarity) {
      if (["COMMON", "UNCOMMON", "RARE", "EPIC"].includes(rarity)) {
        lines.push(`    rarity: ${rarity}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: 아이템 희귀도는 COMMON, UNCOMMON, RARE, EPIC 중 하나여야 하므로 제외했습니다.`);
      }
    }
    if (slot.customModelData !== undefined) {
      const customModelData = Number(slot.customModelData);
      if (Number.isInteger(customModelData) && customModelData >= 0 && customModelData <= 2147483647) {
        lines.push(`    model_data: ${quoteYaml(String(customModelData))}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: CustomModelData는 0~2,147,483,647 사이의 정수여야 하므로 제외했습니다.`);
      }
    }
    appendCustomModelDataComponent(lines, slot.modelDataComponent, `슬롯 ${slot.slotIndex}`, warnings);
    if (slot.damage !== undefined) {
      const damage = Number(slot.damage);
      if (Number.isInteger(damage) && damage >= 0 && damage <= 2147483647) {
        lines.push(`    damage: ${damage}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: 손상도는 0 이상의 정수여야 하므로 제외했습니다.`);
      }
    }
    if (slot.unbreakable === true) lines.push("    unbreakable: true");
    if (slot.hideTooltip === true) lines.push("    hide_tooltip: true");
    if (slot.hideAttributes === true) lines.push("    hide_attributes: true");
    if (slot.hideEnchantments === true) lines.push("    hide_enchantments: true");
    if (slot.hideEffects === true) lines.push("    hide_effects: true");
    if (slot.hideUnbreakable === true) lines.push("    hide_unbreakable: true");
    if (displayName) lines.push(`    display_name: ${quoteYaml(displayName)}`);
    if (slot.lore.length > 0) {
      lines.push("    lore:");
      for (const loreLine of slot.lore) lines.push(`      - ${quoteYaml(loreLine)}`);
    }
    const loreAppendMode = typeof slot.loreAppendMode === "string" ? slot.loreAppendMode.toUpperCase() : "";
    if (["IGNORE", "OVERRIDE", "BOTTOM", "TOP"].includes(loreAppendMode)) {
      lines.push(`    lore_append_mode: ${loreAppendMode}`);
    }
    const enchantments = [...new Set((slot.enchantments ?? []).filter((entry) => /^[A-Z0-9_]+;[1-9][0-9]{0,2}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()))];
    if (enchantments.length > 0) {
      lines.push("    enchantments:");
      for (const enchantment of enchantments) lines.push(`      - ${quoteYaml(enchantment)}`);
    }
    if (slot.enchantmentGlintOverride === true) lines.push("    enchantment_glint_override: true");
    appendCustomNbtTags(lines, slot, `슬롯 ${slot.slotIndex}`, warnings);
    const rawItemFlags = [...new Set(slot.itemFlags ?? [])];
    const itemFlags = rawItemFlags.filter((flag) => (GUI_ITEM_FLAGS as readonly string[]).includes(flag));
    if (itemFlags.length !== rawItemFlags.length) {
      warnings.push(`슬롯 ${slot.slotIndex}: 지원하지 않는 툴팁 숨김 플래그는 제외했습니다.`);
    }
    if (itemFlags.length > 0) {
      lines.push("    item_flags:");
      for (const flag of itemFlags) lines.push(`      - ${flag}`);
    }
    const configuredViewPermission = typeof slot.viewPermission === "string"
      ? slot.viewPermission
      : typeof slot.extra?.viewPermission === "string"
        ? slot.extra.viewPermission
        : "";
    const rawViewPermission = configuredViewPermission.trim();
    const viewRequirementBlocks: Array<{ lines: string[]; optional: boolean }> = [];
    if (rawViewPermission) {
      const hasWhitespace = [...rawViewPermission].some((character) =>
        character === " " || character === "\t" || character === "\r" || character === "\n"
      );
      if (hasWhitespace || rawViewPermission.length > 128) {
        warnings.push(`슬롯 ${slot.slotIndex}: 표시 권한은 공백 없이 128자 이내로 입력해야 합니다. 기본 권한 조건은 내보내지 않았습니다.`);
      } else {
        viewRequirementBlocks.push({
          optional: false,
          lines: [
            `        mgui_view_permission_${slot.slotIndex}:`,
            `          type: ${quoteYaml(slot.viewPermissionMode === "not" ? "!has permission" : "has permission")}`,
            `          permission: ${quoteYaml(rawViewPermission)}`
          ]
        });
      }
    }

    const configuredViewRequirements = Array.isArray(slot.viewRequirements) ? slot.viewRequirements.slice(0, 10) : [];
    configuredViewRequirements.forEach((requirement, index) => {
      const requirementLines = buildViewRequirementBlock(slot, requirement, index, warnings);
      if (requirementLines) viewRequirementBlocks.push({ lines: requirementLines, optional: true });
    });

    const optionalViewCount = viewRequirementBlocks.filter((entry) => entry.optional).length;
    const requestedViewMinimum = Number(slot.viewRequirementMinimums);
    const effectiveViewMinimum = Number.isInteger(requestedViewMinimum) && requestedViewMinimum >= 1 && requestedViewMinimum <= optionalViewCount
      ? requestedViewMinimum
      : optionalViewCount;
    const useOptionalViewRequirements = optionalViewCount > 1 && effectiveViewMinimum < optionalViewCount;
    if (viewRequirementBlocks.length > 0) {
      lines.push("    view_requirement:");
      if (useOptionalViewRequirements) {
        lines.push(`      minimum_requirements: ${effectiveViewMinimum}`);
        lines.push("      stop_at_success: true");
      }
      lines.push("      requirements:");
      for (const entry of viewRequirementBlocks) {
        lines.push(...entry.lines);
        if (useOptionalViewRequirements && entry.optional) lines.push("          optional: true");
      }
    }
    lines.push(...leftClickWithCondition.requirementLines);
    lines.push(...rightClickWithCondition.requirementLines);
    lines.push(...shiftLeftClickWithCondition.requirementLines);
    lines.push(...shiftRightClickWithCondition.requirementLines);
    lines.push(...middleClick.requirementLines);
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
    for (const alternate of alternateExports) {
      const variant = alternate.variant;
      const variantKey = `slot_${slot.slotIndex}_variant_${alternate.index + 1}`;
      lines.push(`  ${quoteYaml(variantKey)}:`);
      lines.push(`    material: ${quoteYaml(alternate.material)}`);
      lines.push(`    slot: ${slot.slotIndex}`);
      lines.push(`    priority: ${alternate.index}`);
      const alternateItemModel = typeof variant.itemModel === "string" ? variant.itemModel.trim() : "";
      if (alternateItemModel) {
        if (alternateItemModel.length > 128 || !/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(alternateItemModel)) {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 모델 키가 올바르지 않아 제외했습니다. mypack:diamond_icon 형식으로 입력해 주세요.`);
        } else {
          lines.push(`    item_model: ${quoteYaml(alternateItemModel)}`);
        }
      }
      const alternateTooltipStyle = typeof variant.tooltipStyle === "string" ? variant.tooltipStyle.trim() : "";
      if (alternateTooltipStyle) {
        if (alternateTooltipStyle.length > 128 || !/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(alternateTooltipStyle)) {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 툴팁 스타일 키가 올바르지 않아 제외했습니다. mypack:custom_tooltip 형식으로 입력해 주세요.`);
        } else {
          lines.push(`    tooltip_style: ${quoteYaml(alternateTooltipStyle)}`);
        }
      }
      const alternateRgb = typeof variant.rgb === "string" ? variant.rgb.trim() : "";
      if (alternateRgb) {
        if (/^#[0-9A-Fa-f]{6}$/.test(alternateRgb)) {
          const channels = [1, 3, 5].map((index) => parseInt(alternateRgb.slice(index, index + 2), 16));
          lines.push(`    rgb: ${channels.join(", ")}`);
        } else {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 RGB 색상은 #RRGGBB 형식이어야 하므로 제외했습니다.`);
        }
      }
      const alternateRarity = typeof variant.rarity === "string" ? variant.rarity.trim().toUpperCase() : "";
      if (alternateRarity) {
        if (["COMMON", "UNCOMMON", "RARE", "EPIC"].includes(alternateRarity)) {
          lines.push(`    rarity: ${alternateRarity}`);
        } else {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 희귀도는 COMMON, UNCOMMON, RARE, EPIC 중 하나여야 하므로 제외했습니다.`);
        }
      }
      if (variant.customModelData !== undefined) {
        const alternateCustomModelData = Number(variant.customModelData);
        if (Number.isInteger(alternateCustomModelData) && alternateCustomModelData >= 0 && alternateCustomModelData <= 2147483647) {
          lines.push(`    model_data: ${quoteYaml(String(alternateCustomModelData))}`);
        } else {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 CustomModelData는 0~2,147,483,647 사이의 정수여야 하므로 제외했습니다.`);
        }
      }
      appendCustomModelDataComponent(lines, variant.modelDataComponent, `슬롯 ${slot.slotIndex} ${alternate.index + 1}번 대체 아이템`, warnings);
      if (variant.damage !== undefined) {
        const alternateDamage = Number(variant.damage);
        if (Number.isInteger(alternateDamage) && alternateDamage >= 0 && alternateDamage <= 2147483647) {
          lines.push(`    damage: ${alternateDamage}`);
        } else {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 손상도는 0 이상의 정수여야 하므로 제외했습니다.`);
        }
      }
      if (variant.unbreakable === true) lines.push("    unbreakable: true");
      if (variant.hideTooltip === true) lines.push("    hide_tooltip: true");
      if (isPlaceholderUpdateEnabled(slot)) lines.push("    update: true");
      if (variant.amount > 1) lines.push(`    amount: ${Math.max(1, Math.min(64, Math.round(variant.amount)))}`);
      const alternateDisplayName = typeof variant.displayName === "string" ? variant.displayName.trim() : "";
      if (alternateDisplayName) lines.push(`    display_name: ${quoteYaml(alternateDisplayName)}`);
      const alternateLore = Array.isArray(variant.lore) ? variant.lore.slice(0, 20) : [];
      if (alternateLore.length > 0) {
        lines.push("    lore:");
        for (const loreLine of alternateLore) lines.push(`      - ${quoteYaml(String(loreLine))}`);
      }
      const alternateLoreAppendMode = typeof variant.loreAppendMode === "string" ? variant.loreAppendMode.toUpperCase() : "";
      if (["IGNORE", "OVERRIDE", "BOTTOM", "TOP"].includes(alternateLoreAppendMode)) {
        lines.push(`    lore_append_mode: ${alternateLoreAppendMode}`);
      }
      const alternatePotionEffects = [...new Set((variant.potionEffects ?? []).filter((entry) => /^[A-Z0-9_]+;[1-9][0-9]{0,7};[0-9]{1,3}$/.test(entry.trim())).map((entry) => entry.trim().toUpperCase()))].slice(0, 10);
      if (alternatePotionEffects.length > 0) {
        lines.push("    potion_effects:");
        for (const effect of alternatePotionEffects) lines.push(`      - ${quoteYaml(effect)}`);
      }
      if (variant.lightLevel !== undefined) {
        const alternateLightLevel = Number(variant.lightLevel);
        if (Number.isInteger(alternateLightLevel) && alternateLightLevel >= 0 && alternateLightLevel <= 15) {
          lines.push(`    light_level: ${alternateLightLevel}`);
        } else {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 광원 밝기는 0~15 사이의 정수여야 하므로 제외했습니다.`);
        }
      }
      const alternateTrimMaterial = typeof variant.trimMaterial === "string" ? variant.trimMaterial.trim() : "";
      const alternateTrimPattern = typeof variant.trimPattern === "string" ? variant.trimPattern.trim() : "";
      if (alternateTrimMaterial && alternateTrimPattern) {
        if (/^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(alternateTrimMaterial) && /^[a-z0-9._-]+:[a-z0-9/._-]+$/.test(alternateTrimPattern)) {
          lines.push(`    trim_material: ${quoteYaml(alternateTrimMaterial)}`);
          lines.push(`    trim_pattern: ${quoteYaml(alternateTrimPattern)}`);
        } else {
          warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 방어구 장식 값은 minecraft:quartz와 같은 소문자 네임스페이스 키 형식이어야 하므로 제외했습니다.`);
        }
      } else if (alternateTrimMaterial || alternateTrimPattern) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 방어구 장식은 재료와 문양을 모두 입력해야 적용되므로 제외했습니다.`);
      }
      const alternateBannerBaseColor = typeof variant.bannerBaseColor === "string" ? variant.bannerBaseColor.trim().toUpperCase() : "";
      const alternateBannerMeta = normalizeBannerMetaEntries(variant.bannerMeta).filter((entry) => !entry.endsWith(";BASE"));
      if (alternateBannerBaseColor) {
        if ((GUI_BANNER_DYE_COLORS as readonly string[]).includes(alternateBannerBaseColor)) alternateBannerMeta.unshift(`${alternateBannerBaseColor};BASE`);
        else warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 배너·방패 바탕색이 올바르지 않아 제외했습니다.`);
      }
      if (alternateBannerMeta.length > 0) {
        lines.push("    banner_meta:");
        for (const pattern of alternateBannerMeta.slice(0, 20)) lines.push(`      - ${quoteYaml(pattern)}`);
      } else if (Array.isArray(variant.bannerMeta) && variant.bannerMeta.some((entry) => typeof entry === "string" && entry.trim())) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템 배너 문양 형식은 WHITE;CREEPER처럼 색상;문양이어야 합니다. 유효하지 않은 항목은 제외했습니다.`);
      }
      if (alternateBannerBaseColor && (GUI_BANNER_DYE_COLORS as readonly string[]).includes(alternateBannerBaseColor)) {
        lines.push(`    base_color: ${alternateBannerBaseColor}`);
      }
      const alternateEnchantments = [...new Set(
        (variant.enchantments ?? [])
          .filter((entry) => /^[A-Z0-9_]+;[1-9][0-9]{0,2}$/.test(entry.trim()))
          .map((entry) => entry.trim().toUpperCase())
      )];
      if (alternateEnchantments.length > 0) {
        lines.push("    enchantments:");
        for (const enchantment of alternateEnchantments) lines.push(`      - ${quoteYaml(enchantment)}`);
      }
      if (variant.enchantmentGlintOverride === true) {
        lines.push("    enchantment_glint_override: true");
      }
      appendCustomNbtTags(lines, variant, `슬롯 ${slot.slotIndex} ${alternate.index + 1}번 대체 아이템`, warnings);
      const rawAlternateItemFlags = [...new Set(variant.itemFlags ?? [])];
      const alternateItemFlags = rawAlternateItemFlags
        .filter((flag) => (GUI_ITEM_FLAGS as readonly string[]).includes(flag));
      if (alternateItemFlags.length !== rawAlternateItemFlags.length) {
        warnings.push(`슬롯 ${slot.slotIndex}: ${alternate.index + 1}번 대체 아이템의 지원하지 않는 툴팁 숨김 플래그는 제외했습니다.`);
      }
      if (alternateItemFlags.length > 0) {
        lines.push("    item_flags:");
        for (const flag of alternateItemFlags) lines.push(`      - ${flag}`);
      }
      lines.push("    view_requirement:");
      if (alternate.useOptionalViewRequirements) {
        lines.push(`      minimum_requirements: ${alternate.effectiveViewMinimum}`);
        lines.push("      stop_at_success: true");
      }
      lines.push("      requirements:");
      for (const entry of alternate.viewRequirementBlocks) {
        lines.push(...entry.lines);
        if (alternate.useOptionalViewRequirements && entry.optional) lines.push("          optional: true");
      }
      // Per-variant actions override the parent slot actions; unset directions inherit them.
      const variantSlot = { ...slot, ...variant } as GuiSlot;
      const getVariantClick = (
        side: ClickSide,
        basePermission: string | undefined,
        baseRequirements?: GuiClickRequirement[],
        baseMinimum?: number
      ): SlotClickExport => {
        const variantPermission = side === "left" ? variant.leftClickPermission
          : side === "right" ? variant.rightClickPermission
          : side === "shiftLeft" ? variant.shiftLeftClickPermission
          : side === "shiftRight" ? variant.shiftRightClickPermission
          : variant.middleClickPermission;
        const effectivePermission = variantPermission ?? basePermission;
        const requirementSide: GuiClickRequirementSide = side;
        const effectiveRequirements = variant.clickRequirements?.[requirementSide] ?? baseRequirements;
        const effectiveMinimum = variant.clickRequirementMinimums?.[requirementSide] ?? baseMinimum;
        const hasOverride =
          (side === "left" && variant.leftClickActionType !== undefined) ||
          (side === "right" && variant.rightClickActionType !== undefined) ||
          (side === "shiftLeft" && variant.shiftLeftClickActionType !== undefined) ||
          (side === "shiftRight" && variant.shiftRightClickActionType !== undefined) ||
          (side === "middle" && variant.middleClickActionType !== undefined);
        const clickButtons = hasOverride ? [] : linkedButtons;
        const result = getSlotClickExport(variantSlot, clickButtons, side, warnings, document.kind === "shop");
        return applyClickRestrictions(
          result,
          side,
          slot,
          effectivePermission,
          effectiveRequirements,
          effectiveMinimum,
          warnings
        );
      };
      const variantClicks: Array<{ key: string; result: SlotClickExport }> = [
        {
          key: "left_click",
          result: getVariantClick("left", slot.leftClickPermission, slot.clickRequirements?.left, slot.clickRequirementMinimums?.left)
        },
        {
          key: "right_click",
          result: getVariantClick("right", slot.rightClickPermission, slot.clickRequirements?.right, slot.clickRequirementMinimums?.right)
        },
        {
          key: "shift_left_click",
          result: getVariantClick("shiftLeft", slot.shiftLeftClickPermission, slot.clickRequirements?.shiftLeft, slot.clickRequirementMinimums?.shiftLeft)
        },
        {
          key: "shift_right_click",
          result: getVariantClick("shiftRight", slot.shiftRightClickPermission, slot.clickRequirements?.shiftRight, slot.clickRequirementMinimums?.shiftRight)
        },
        {
          key: "middle_click",
          result: getVariantClick("middle", slot.middleClickPermission, slot.clickRequirements?.middle, slot.clickRequirementMinimums?.middle)
        }
      ];
      for (const entry of variantClicks) {
        lines.push(...entry.result.requirementLines);
        if (entry.result.commands.length > 0) {
          lines.push(`    ${entry.key}_commands:`);
          for (const command of entry.result.commands) lines.push(`      - ${command}`);
        }
      }
      exportedItemCount += 1;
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
