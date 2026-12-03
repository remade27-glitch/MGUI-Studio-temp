import { GUI_BANNER_DYE_COLORS, type ActionType, type GuiButtonObject, type GuiClickRequirement, type GuiClickRequirementSide, type GuiCustomModelDataComponent, type GuiDocument, type GuiSlot } from "../types/gui";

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
}

function emptyClickExport(): SlotClickExport {
  return { commands: [], requirementLines: [] };
}

function applyClickPermissionRequirement(
  result: SlotClickExport,
  side: ClickSide,
  slot: GuiSlot,
  rawPermission: string | undefined,
  warnings: string[]
): SlotClickExport {
  const permission = typeof rawPermission === "string" ? rawPermission.trim() : "";
  if (!permission) return result;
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
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한은 공백 없이 128자 이내로 입력해 주세요.`);
    return result;
  }
  if (result.commands.length === 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한이 입력됐지만 변환할 클릭 명령이 없어 권한 조건을 내보내지 않았습니다.`);
    return result;
  }

  const requirementName = `mgui_${sideSettings.permissionKey}_permission_${slot.slotIndex}`;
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
    shiftRight: { yamlKey: "shift_right_click_requirement", label: "쉬프트+우클릭" }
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

function applyConfiguredClickRequirements(
  result: SlotClickExport,
  side: GuiClickRequirementSide,
  slot: GuiSlot,
  requirements: GuiClickRequirement[] | undefined,
  warnings: string[],
  minimumRequirements?: number
): SlotClickExport {
  const configured = Array.isArray(requirements) ? requirements.slice(0, 10) : [];
  if (configured.length === 0) {
    // A cooldown-start action must never be exported without its matching gate.
    // This fallback also protects projects where the inspector condition was not
    // persisted for any reason.
    const clickAction = getActionForSide(slot, side);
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

  const minimum = Number(minimumRequirements);
  if (Number.isInteger(minimum) && minimum >= 1 && minimum < configured.length) {
    const sideKey = side === "shiftLeft" ? "shift_left_click_requirement" : side === "shiftRight" ? "shift_right_click_requirement" : side + "_click_requirement";
    const sectionIndex = current.requirementLines.findIndex((line) => line.trim() === sideKey + ":");
    if (sectionIndex >= 0) {
      const lines = [...current.requirementLines];
      lines.splice(sectionIndex + 1, 0, `      minimum_requirements: ${minimum}`);
      for (let requirementIndex = configured.length - 1; requirementIndex >= 0; requirementIndex -= 1) {
        const key = `        mgui_${side}_condition_${slot.slotIndex}_${requirementIndex + 1}:`;
        const start = lines.indexOf(key);
        if (start < 0) continue;
        let end = start + 1;
        while (end < lines.length && lines[end].startsWith("          ")) end += 1;
        lines.splice(end, 0, "          optional: true");
      }
      current = { ...current, requirementLines: lines };
    }
  }
  return current;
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

function getSlotClickExport(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const slotAction = getActionForSide(slot, side);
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
    if (button.visualState === "disabled") {
      warnings.push(`버튼 '${button.name}': 비활성 표시는 편집기 미리보기 전용이며 DeluxeMenus의 클릭 차단 설정으로 변환되지 않습니다.`);
    }
    if (mapped.reason) warnings.push(`버튼 '${button.name}' · 슬롯 ${slot.slotIndex}: ${mapped.reason}`);
    return { commands: mapped.commands, requirementLines: [] };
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
  const argumentAllowedValues = new Map<string, string[]>();
  if (Object.keys(rawArgumentAllowedValues).length > 16) {
    warnings.push("명령어 인수 허용 값 목록은 최대 16개 인수까지 지원합니다. 나머지는 제외합니다.");
  }
  for (const [argumentName, rawValues] of Object.entries(rawArgumentAllowedValues).slice(0, 16)) {
    if (!seenArguments.has(argumentName)) {
      warnings.push(`명령어 인수 허용 값 목록 '${argumentName}'은(는) args에 등록되지 않아 제외했습니다.`);
      continue;
    }
    if (!Array.isArray(rawValues)) continue;
    const values = [...new Set(rawValues
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter(Boolean))];
    if (values.length > 32) {
      warnings.push(`명령어 인수 '${argumentName}' 허용 값은 최대 32개까지만 내보냅니다.`);
    }
    const validValues = values.filter((entry) => entry.length <= 64).slice(0, 32);
    if (validValues.length !== values.length) {
      warnings.push(`명령어 인수 '${argumentName}' 허용 값 중 64자를 초과하거나 최대 개수를 넘긴 항목은 제외했습니다.`);
    }
    if (validValues.length === 0) continue;
    const escapedValues = validValues.map((entry) => entry.replace(/[.*+?^${}()|[\]\\]/g, "\\    argumentRegexes.set(argumentName, pattern);
  }
  const rawArgumentLengthRules = document.argumentLengthRules && typeof document.argumentLengthRules === "object"
"));
    const allowPattern = `^(?:${escapedValues.join("|")})import { GUI_BANNER_DYE_COLORS, type ActionType, type GuiButtonObject, type GuiClickRequirement, type GuiClickRequirementSide, type GuiCustomModelDataComponent, type GuiDocument, type GuiSlot } from "../types/gui";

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
}

function emptyClickExport(): SlotClickExport {
  return { commands: [], requirementLines: [] };
}

function applyClickPermissionRequirement(
  result: SlotClickExport,
  side: ClickSide,
  slot: GuiSlot,
  rawPermission: string | undefined,
  warnings: string[]
): SlotClickExport {
  const permission = typeof rawPermission === "string" ? rawPermission.trim() : "";
  if (!permission) return result;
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
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한은 공백 없이 128자 이내로 입력해 주세요.`);
    return result;
  }
  if (result.commands.length === 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한이 입력됐지만 변환할 클릭 명령이 없어 권한 조건을 내보내지 않았습니다.`);
    return result;
  }

  const requirementName = `mgui_${sideSettings.permissionKey}_permission_${slot.slotIndex}`;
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
    shiftRight: { yamlKey: "shift_right_click_requirement", label: "쉬프트+우클릭" }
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

function applyConfiguredClickRequirements(
  result: SlotClickExport,
  side: GuiClickRequirementSide,
  slot: GuiSlot,
  requirements: GuiClickRequirement[] | undefined,
  warnings: string[],
  minimumRequirements?: number
): SlotClickExport {
  const configured = Array.isArray(requirements) ? requirements.slice(0, 10) : [];
  if (configured.length === 0) {
    // A cooldown-start action must never be exported without its matching gate.
    // This fallback also protects projects where the inspector condition was not
    // persisted for any reason.
    const clickAction = getActionForSide(slot, side);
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

  const minimum = Number(minimumRequirements);
  if (Number.isInteger(minimum) && minimum >= 1 && minimum < configured.length) {
    const sideKey = side === "shiftLeft" ? "shift_left_click_requirement" : side === "shiftRight" ? "shift_right_click_requirement" : side + "_click_requirement";
    const sectionIndex = current.requirementLines.findIndex((line) => line.trim() === sideKey + ":");
    if (sectionIndex >= 0) {
      const lines = [...current.requirementLines];
      lines.splice(sectionIndex + 1, 0, `      minimum_requirements: ${minimum}`);
      for (let requirementIndex = configured.length - 1; requirementIndex >= 0; requirementIndex -= 1) {
        const key = `        mgui_${side}_condition_${slot.slotIndex}_${requirementIndex + 1}:`;
        const start = lines.indexOf(key);
        if (start < 0) continue;
        let end = start + 1;
        while (end < lines.length && lines[end].startsWith("          ")) end += 1;
        lines.splice(end, 0, "          optional: true");
      }
      current = { ...current, requirementLines: lines };
    }
  }
  return current;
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

function getSlotClickExport(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const slotAction = getActionForSide(slot, side);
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
    if (button.visualState === "disabled") {
      warnings.push(`버튼 '${button.name}': 비활성 표시는 편집기 미리보기 전용이며 DeluxeMenus의 클릭 차단 설정으로 변환되지 않습니다.`);
    }
    if (mapped.reason) warnings.push(`버튼 '${button.name}' · 슬롯 ${slot.slotIndex}: ${mapped.reason}`);
    return { commands: mapped.commands, requirementLines: [] };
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
;
    if (allowPattern.length > 2048) {
      warnings.push(`명령어 인수 '${argumentName}' 허용 값 목록이 너무 길어 제외했습니다.`);
      continue;
    }
    argumentAllowedValues.set(argumentName, validValues);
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
  const hasArgumentAllowedValues = argumentAllowedValues.size > 0;
  if (hasCommandArguments) {
    lines.push("args:");
    for (const argument of commandArguments) {
      const pattern = argumentRegexes.get(argument);
      const lengthRule = argumentLengthRules.get(argument);
      const numberRule = argumentNumberRules.get(argument);
      const allowedValues = argumentAllowedValues.get(argument);
      if (!hasArgumentRegexes && !hasArgumentLengthRules && !hasArgumentNumberRules && !hasArgumentAllowedValues) {
        lines.push("  - " + quoteYaml(argument));
        continue;
      }
      if (!pattern && !lengthRule && !numberRule && !allowedValues) {
        lines.push("  " + quoteYaml(argument) + ": {}");
        continue;
      }
      lines.push("  " + quoteYaml(argument) + ":");
      if (pattern || lengthRule || numberRule || allowedValues) lines.push("    requirements:");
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
      if (allowedValues) {
        lines.push("      mgui_argument_allowed_values:");
        lines.push('        type: "regex matches"');
        lines.push("        input: " + quoteYaml(`{${argument}}`));
        const escapedValues = allowedValues.map((entry) => entry.replace(/[.*+?^${}()|[\]\\]/g, "\\      if (numberRule) {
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
"));
        lines.push("        regex: " + quoteYaml(`^(?:${escapedValues.join("|")})import { GUI_BANNER_DYE_COLORS, type ActionType, type GuiButtonObject, type GuiClickRequirement, type GuiClickRequirementSide, type GuiCustomModelDataComponent, type GuiDocument, type GuiSlot } from "../types/gui";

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
}

function emptyClickExport(): SlotClickExport {
  return { commands: [], requirementLines: [] };
}

function applyClickPermissionRequirement(
  result: SlotClickExport,
  side: ClickSide,
  slot: GuiSlot,
  rawPermission: string | undefined,
  warnings: string[]
): SlotClickExport {
  const permission = typeof rawPermission === "string" ? rawPermission.trim() : "";
  if (!permission) return result;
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
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한은 공백 없이 128자 이내로 입력해 주세요.`);
    return result;
  }
  if (result.commands.length === 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한이 입력됐지만 변환할 클릭 명령이 없어 권한 조건을 내보내지 않았습니다.`);
    return result;
  }

  const requirementName = `mgui_${sideSettings.permissionKey}_permission_${slot.slotIndex}`;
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
    shiftRight: { yamlKey: "shift_right_click_requirement", label: "쉬프트+우클릭" }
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

function applyConfiguredClickRequirements(
  result: SlotClickExport,
  side: GuiClickRequirementSide,
  slot: GuiSlot,
  requirements: GuiClickRequirement[] | undefined,
  warnings: string[],
  minimumRequirements?: number
): SlotClickExport {
  const configured = Array.isArray(requirements) ? requirements.slice(0, 10) : [];
  if (configured.length === 0) {
    // A cooldown-start action must never be exported without its matching gate.
    // This fallback also protects projects where the inspector condition was not
    // persisted for any reason.
    const clickAction = getActionForSide(slot, side);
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

  const minimum = Number(minimumRequirements);
  if (Number.isInteger(minimum) && minimum >= 1 && minimum < configured.length) {
    const sideKey = side === "shiftLeft" ? "shift_left_click_requirement" : side === "shiftRight" ? "shift_right_click_requirement" : side + "_click_requirement";
    const sectionIndex = current.requirementLines.findIndex((line) => line.trim() === sideKey + ":");
    if (sectionIndex >= 0) {
      const lines = [...current.requirementLines];
      lines.splice(sectionIndex + 1, 0, `      minimum_requirements: ${minimum}`);
      for (let requirementIndex = configured.length - 1; requirementIndex >= 0; requirementIndex -= 1) {
        const key = `        mgui_${side}_condition_${slot.slotIndex}_${requirementIndex + 1}:`;
        const start = lines.indexOf(key);
        if (start < 0) continue;
        let end = start + 1;
        while (end < lines.length && lines[end].startsWith("          ")) end += 1;
        lines.splice(end, 0, "          optional: true");
      }
      current = { ...current, requirementLines: lines };
    }
  }
  return current;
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

function getSlotClickExport(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const slotAction = getActionForSide(slot, side);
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
    if (button.visualState === "disabled") {
      warnings.push(`버튼 '${button.name}': 비활성 표시는 편집기 미리보기 전용이며 DeluxeMenus의 클릭 차단 설정으로 변환되지 않습니다.`);
    }
    if (mapped.reason) warnings.push(`버튼 '${button.name}' · 슬롯 ${slot.slotIndex}: ${mapped.reason}`);
    return { commands: mapped.commands, requirementLines: [] };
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
  const argumentAllowedValues = new Map<string, string[]>();
  if (Object.keys(rawArgumentAllowedValues).length > 16) {
    warnings.push("명령어 인수 허용 값 목록은 최대 16개 인수까지 지원합니다. 나머지는 제외합니다.");
  }
  for (const [argumentName, rawValues] of Object.entries(rawArgumentAllowedValues).slice(0, 16)) {
    if (!seenArguments.has(argumentName)) {
      warnings.push(`명령어 인수 허용 값 목록 '${argumentName}'은(는) args에 등록되지 않아 제외했습니다.`);
      continue;
    }
    if (!Array.isArray(rawValues)) continue;
    const values = [...new Set(rawValues
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter(Boolean))];
    if (values.length > 32) {
      warnings.push(`명령어 인수 '${argumentName}' 허용 값은 최대 32개까지만 내보냅니다.`);
    }
    const validValues = values.filter((entry) => entry.length <= 64).slice(0, 32);
    if (validValues.length !== values.length) {
      warnings.push(`명령어 인수 '${argumentName}' 허용 값 중 64자를 초과하거나 최대 개수를 넘긴 항목은 제외했습니다.`);
    }
    if (validValues.length === 0) continue;
    const escapedValues = validValues.map((entry) => entry.replace(/[.*+?^${}()|[\]\\]/g, "\\    argumentRegexes.set(argumentName, pattern);
  }
  const rawArgumentLengthRules = document.argumentLengthRules && typeof document.argumentLengthRules === "object"
"));
    const allowPattern = `^(?:${escapedValues.join("|")})import { GUI_BANNER_DYE_COLORS, type ActionType, type GuiButtonObject, type GuiClickRequirement, type GuiClickRequirementSide, type GuiCustomModelDataComponent, type GuiDocument, type GuiSlot } from "../types/gui";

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
}

function emptyClickExport(): SlotClickExport {
  return { commands: [], requirementLines: [] };
}

function applyClickPermissionRequirement(
  result: SlotClickExport,
  side: ClickSide,
  slot: GuiSlot,
  rawPermission: string | undefined,
  warnings: string[]
): SlotClickExport {
  const permission = typeof rawPermission === "string" ? rawPermission.trim() : "";
  if (!permission) return result;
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
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한은 공백 없이 128자 이내로 입력해 주세요.`);
    return result;
  }
  if (result.commands.length === 0) {
    warnings.push(`슬롯 ${slot.slotIndex}: ${sideSettings.label} 권한이 입력됐지만 변환할 클릭 명령이 없어 권한 조건을 내보내지 않았습니다.`);
    return result;
  }

  const requirementName = `mgui_${sideSettings.permissionKey}_permission_${slot.slotIndex}`;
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
    shiftRight: { yamlKey: "shift_right_click_requirement", label: "쉬프트+우클릭" }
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

function applyConfiguredClickRequirements(
  result: SlotClickExport,
  side: GuiClickRequirementSide,
  slot: GuiSlot,
  requirements: GuiClickRequirement[] | undefined,
  warnings: string[],
  minimumRequirements?: number
): SlotClickExport {
  const configured = Array.isArray(requirements) ? requirements.slice(0, 10) : [];
  if (configured.length === 0) {
    // A cooldown-start action must never be exported without its matching gate.
    // This fallback also protects projects where the inspector condition was not
    // persisted for any reason.
    const clickAction = getActionForSide(slot, side);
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

  const minimum = Number(minimumRequirements);
  if (Number.isInteger(minimum) && minimum >= 1 && minimum < configured.length) {
    const sideKey = side === "shiftLeft" ? "shift_left_click_requirement" : side === "shiftRight" ? "shift_right_click_requirement" : side + "_click_requirement";
    const sectionIndex = current.requirementLines.findIndex((line) => line.trim() === sideKey + ":");
    if (sectionIndex >= 0) {
      const lines = [...current.requirementLines];
      lines.splice(sectionIndex + 1, 0, `      minimum_requirements: ${minimum}`);
      for (let requirementIndex = configured.length - 1; requirementIndex >= 0; requirementIndex -= 1) {
        const key = `        mgui_${side}_condition_${slot.slotIndex}_${requirementIndex + 1}:`;
        const start = lines.indexOf(key);
        if (start < 0) continue;
        let end = start + 1;
        while (end < lines.length && lines[end].startsWith("          ")) end += 1;
        lines.splice(end, 0, "          optional: true");
      }
      current = { ...current, requirementLines: lines };
    }
  }
  return current;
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

function getSlotClickExport(
  slot: GuiSlot,
  buttonLinks: GuiButtonObject[],
  side: ClickSide,
  warnings: string[],
  isShop: boolean
): SlotClickExport {
  const slotAction = getActionForSide(slot, side);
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
    if (button.visualState === "disabled") {
      warnings.push(`버튼 '${button.name}': 비활성 표시는 편집기 미리보기 전용이며 DeluxeMenus의 클릭 차단 설정으로 변환되지 않습니다.`);
    }
    if (mapped.reason) warnings.push(`버튼 '${button.name}' · 슬롯 ${slot.slotIndex}: ${mapped.reason}`);
    return { commands: mapped.commands, requirementLines: [] };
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
;
    if (allowPattern.length > 2048) {
      warnings.push(`명령어 인수 '${argumentName}' 허용 값 목록이 너무 길어 제외했습니다.`);
      continue;
    }
    argumentAllowedValues.set(argumentName, validValues);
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
  const hasArgumentAllowedValues = argumentAllowedValues.size > 0;
  if (hasCommandArguments) {
    lines.push("args:");
    for (const argument of commandArguments) {
      const pattern = argumentRegexes.get(argument);
      const lengthRule = argumentLengthRules.get(argument);
      const numberRule = argumentNumberRules.get(argument);
      const allowedValues = argumentAllowedValues.get(argument);
      if (!hasArgumentRegexes && !hasArgumentLengthRules && !hasArgumentNumberRules && !hasArgumentAllowedValues) {
        lines.push("  - " + quoteYaml(argument));
        continue;
      }
      if (!pattern && !lengthRule && !numberRule && !allowedValues) {
        lines.push("  " + quoteYaml(argument) + ": {}");
        continue;
      }
      lines.push("  " + quoteYaml(argument) + ":");
      if (pattern || lengthRule || numberRule || allowedValues) lines.push("    requirements:");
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
));
        const customAllowedValuesDenyMessage = typeof document.argumentAllowedValuesDenyMessage === "string"
          ? document.argumentAllowedValuesDenyMessage.trim()
          : "";
        const allowedValuesDenyMessage = customAllowedValuesDenyMessage || "&c선택할 수 없는 값입니다.";
        if (allowedValuesDenyMessage.length > 256) {
          warnings.push("허용 값 목록 실패 메시지는 256자 이내여야 하므로 기본 메시지를 사용했습니다.");
          lines.push('        deny_commands:');
          lines.push("          - " + quoteYaml("[message] &c선택할 수 없는 값입니다."));
        } else {
          lines.push("        deny_commands:");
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
    if (Object.keys(rawArgumentAllowedValues).length > 0) {
      warnings.push("명령어 인수 허용 값 목록은 GUI 명령어 인수(args)를 등록했을 때만 내보냅니다.");
    }
    if (typeof document.argumentAllowedValuesDenyMessage === "string" && document.argumentAllowedValuesDenyMessage.trim()) {
      warnings.push("허용 값 목록 실패 메시지는 명령어 인수 허용 값 목록을 등록했을 때만 내보냅니다.");
    }
    if (typeof document.argumentNumberDenyMessage === "string" && document.argumentNumberDenyMessage.trim()) {
      warnings.push("명령어 인수 숫자 범위 실패 메시지는 숫자 범위 규칙을 등록했을 때만 내보냅니다.");
    }
  }
  if (document.parsePlaceholdersAfterArguments === true) lines.push("parse_placeholders_after_arguments: true");
  if (document.bypassOpenRequirements === true) lines.push("enable_open_requirements_bypass_permissions: true");
  lines.push(`size: ${Math.max(1, Math.min(6, document.rows)) * 9}`);

  const rawOpenPermission = typeof document.openPermission === "string"
    ? document.openPermission.trim()
    : "";
  if (rawOpenPermission) {
    const hasWhitespace = [...rawOpenPermission].some((character) =>
      character === " " || character === "\t" || character === "\r" || character === "\n"
    );
    if (hasWhitespace || rawOpenPermission.length > 128) {
      warnings.push("GUI 열기 권한은 공백 없이 128자 이내로 입력해 주세요. 잘못된 권한은 내보내지 않았습니다.");
    } else {
      lines.push("open_requirement:");
      lines.push("  requirements:");
      lines.push("    mgui_open_permission:");
      lines.push('      type: "has permission"');
      lines.push("      permission: " + quoteYaml(rawOpenPermission));
      lines.push("  deny_commands:");
      lines.push("    - " + quoteYaml("[message] &c이 GUI를 열 권한이 없습니다."));
    }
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

    const linkedButtons = buttonLinks.get(slot.slotIndex) ?? [];
    const leftClick = applyClickPermissionRequirement(
      getSlotClickExport(slot, linkedButtons, "left", warnings, document.kind === "shop"),
      "left",
      slot,
      slot.leftClickPermission,
      warnings
    );
    const leftClickWithCondition = applyConfiguredClickRequirements(
      leftClick,
      "left",
      slot,
      slot.clickRequirements?.left,
      warnings,
      slot.clickRequirementMinimums?.left
    );
    const rightClick = applyClickPermissionRequirement(
      getSlotClickExport(slot, linkedButtons, "right", warnings, document.kind === "shop"),
      "right",
      slot,
      slot.rightClickPermission,
      warnings
    );
    const rightClickWithCondition = applyConfiguredClickRequirements(
      rightClick,
      "right",
      slot,
      slot.clickRequirements?.right,
      warnings,
      slot.clickRequirementMinimums?.right
    );
    const shiftLeftClick = applyClickPermissionRequirement(
      getSlotClickExport(slot, linkedButtons, "shiftLeft", warnings, document.kind === "shop"),
      "shiftLeft",
      slot,
      slot.shiftLeftClickPermission,
      warnings
    );
    const shiftLeftClickWithCondition = applyConfiguredClickRequirements(
      shiftLeftClick,
      "shiftLeft",
      slot,
      slot.clickRequirements?.shiftLeft,
      warnings,
      slot.clickRequirementMinimums?.shiftLeft
    );
    const shiftRightClick = applyClickPermissionRequirement(
      getSlotClickExport(slot, linkedButtons, "shiftRight", warnings, document.kind === "shop"),
      "shiftRight",
      slot,
      slot.shiftRightClickPermission,
      warnings
    );
    const shiftRightClickWithCondition = applyConfiguredClickRequirements(
      shiftRightClick,
      "shiftRight",
      slot,
      slot.clickRequirements?.shiftRight,
      warnings,
      slot.clickRequirementMinimums?.shiftRight
    );
    const middleClick = applyClickPermissionRequirement(
      getSlotClickExport(slot, linkedButtons, "middle", warnings, document.kind === "shop"),
      "middle",
      slot,
      slot.middleClickPermission,
      warnings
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
      if (Number.isInteger(priority) && priority >= 0 && priority <= 2147483647) {
        lines.push(`    priority: ${priority}`);
      } else {
        warnings.push(`슬롯 ${slot.slotIndex}: 표시 우선순위는 0~2,147,483,647 사이의 정수여야 하므로 제외했습니다.`);
      }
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
    const itemFlags = [...new Set(slot.itemFlags ?? [])];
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
      const alternateItemFlags = [...new Set(variant.itemFlags ?? [])]
        .filter((flag) => ["HIDE_ATTRIBUTES", "HIDE_ENCHANTS", "HIDE_UNBREAKABLE", "HIDE_DESTROYS", "HIDE_PLACED_ON", "HIDE_POTION_EFFECTS"].includes(flag));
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
        const requirementSide: GuiClickRequirementSide | null = side === "middle" ? null : side;
        const effectiveRequirements = requirementSide
          ? variant.clickRequirements?.[requirementSide] ?? baseRequirements
          : undefined;
        const effectiveMinimum = requirementSide
          ? variant.clickRequirementMinimums?.[requirementSide] ?? baseMinimum
          : undefined;
        const hasOverride =
          (side === "left" && variant.leftClickActionType !== undefined) ||
          (side === "right" && variant.rightClickActionType !== undefined) ||
          (side === "shiftLeft" && variant.shiftLeftClickActionType !== undefined) ||
          (side === "shiftRight" && variant.shiftRightClickActionType !== undefined) ||
          (side === "middle" && variant.middleClickActionType !== undefined);
        const clickButtons = hasOverride ? [] : linkedButtons;
        let result = getSlotClickExport(variantSlot, clickButtons, side, warnings, document.kind === "shop");
        result = applyClickPermissionRequirement(result, side, slot, effectivePermission, warnings);
        if (requirementSide) {
          result = applyConfiguredClickRequirements(
            result,
            requirementSide,
            variantSlot,
            effectiveRequirements,
            warnings,
            effectiveMinimum
          );
        }
        return result;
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
          result: getVariantClick("middle", slot.middleClickPermission)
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
