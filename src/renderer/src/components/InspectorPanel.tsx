import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { createId, GUI_BANNER_DYE_COLORS, GUI_ITEM_FLAGS, getCustomFontFamilyName, getGuiFontOptions, type ActionType, type GuiClickRequirement, type GuiClickRequirementComparator, type GuiClickRequirementSide, type GuiClickRequirementType, type GuiCustomFont, type GuiDocument, type GuiDesignObject, type GuiItemFlag, type GuiSlot, type GuiSlotVariant, type GuiTextElement, type SlotExtra, type GuiFontFamily, type GuiVerticalAlign } from "../types/gui";

interface InspectorPanelProps {
  document: GuiDocument;
  slot: GuiSlot | null;
  textElement: GuiTextElement | null;
  designObject: GuiDesignObject | null;
  itemTextures: Record<string, string[]>;
  itemRenderNotes: Record<string, string>;
  itemLabels: Record<string, string>;
  onDocumentChange: (patch: Partial<GuiDocument>) => void;
  onPlayerInventoryToggle: (enabled: boolean) => void;
  onSlotChange: (patch: Partial<GuiSlot>) => void;
  onSlotDuplicate: () => void;
  onSlotIndexChange: (nextIndex: number) => void;
  onTextChange: (patch: Partial<GuiTextElement>) => void;
  onTextDelete: () => void;
  onDesignObjectChange: (patch: Partial<GuiDesignObject>) => void;
  onDesignObjectDelete: () => void;
  onFontImport: (file: File | undefined) => void;
  onFontRemove: (fontId: string) => void;
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`inspector-field ${className}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function InspectorGuide({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="inspector-guide">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

function PlaceholderUpdateIntervalSettings({
  value,
  onChange
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="inspector-section">
      <h3>플레이스홀더 갱신</h3>
      <Field label="플레이스홀더 자동 갱신 간격 (초)">
        <input
          type="number"
          min={1}
          max={3600}
          step={1}
          value={value}
          onChange={(event) => onChange(Math.max(1, Math.min(3600, Math.round(Number(event.target.value) || 1))))}
        />
      </Field>
      <div className="inspector-tip">이 GUI에서 자동 갱신을 켠 아이템 슬롯의 표시 이름과 Lore를 갱신하는 간격입니다. 1~3600초 설정이며 기본값은 10초입니다.</div>
    </div>
  );
}


function fontStackForPreview(family: GuiFontFamily, customFonts: GuiCustomFont[] = []): string {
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
    default: return '"Minecraft", "Minecraftia", "Mojangles", "Courier New", "Malgun Gothic", monospace';
  }
}

function FontLivePreview({ family, color = "#ffffff", bold = false, shadow = false, customFonts = [] }: { family: GuiFontFamily; color?: string; bold?: boolean; shadow?: boolean; customFonts?: GuiCustomFont[] }) {
  return (
    <div className="font-live-preview" style={{ fontFamily: fontStackForPreview(family, customFonts), color, fontWeight: bold ? 700 : 400, textShadow: shadow ? "1px 1px 0 rgba(0,0,0,.8)" : "none" }}>
      <span>한글 메뉴 · 다이아몬드 곡괭이</span>
      <span>Diamond Pickaxe · 10,000원 · 75%</span>
    </div>
  );
}

function ExtraField({
  label,
  value,
  type = "text",
  onChange
}: {
  label: string;
  value: string | number | undefined;
  type?: "text" | "number";
  onChange: (value: string | number) => void;
}) {
  return (
    <Field label={label}>
      <input
        type={type}
        value={value ?? (type === "number" ? 0 : "")}
        min={type === "number" ? 0 : undefined}
        onChange={(event) => onChange(type === "number" ? Number(event.target.value) : event.target.value)}
      />
    </Field>
  );
}


function ClickRequirementEditor({
  side,
  requirements,
  minimumRequirements,
  onChange,
  onMinimumRequirementsChange,
  context = "click"
}: {
  side: GuiClickRequirementSide;
  requirements: GuiClickRequirement[];
  minimumRequirements: number;
  onChange: (next: GuiClickRequirement[]) => void;
  onMinimumRequirementsChange: (value: number) => void;
  context?: "click" | "view";
}) {
  const sideLabel = side === "left" ? "좌클릭" : side === "right" ? "우클릭" : side === "shiftLeft" ? "쉬프트+좌클릭" : side === "shiftRight" ? "쉬프트+우클릭" : "가운데 클릭";
  const updateAt = (index: number, next: GuiClickRequirement | null) => {
    const updated = [...requirements];
    if (next) updated[index] = next;
    else updated.splice(index, 1);
    onChange(updated);
  };
  return (
    <div className="click-requirement-list">
      <div className="inspector-tip">{context === "view" ? "플레이어가 슬롯 아이템을 볼 수 있는 조건입니다. 기본은 모든 조건 충족이며, 아래에서 지정한 개수만큼만 만족해도 표시되도록 설정할 수 있습니다." : `${sideLabel} 실행 조건입니다. 기본은 모든 조건 충족이며, 일부 조건만 통과해도 실행되도록 설정할 수 있습니다.`} 최대 10개까지 추가할 수 있습니다.</div>
      <Field label="조건 충족 방식">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <button
            type="button"
            className={requirements.length <= 1 || minimumRequirements >= requirements.length ? "toolbar-button toggle-on" : "toolbar-button"}
            onClick={() => onMinimumRequirementsChange(requirements.length)}
          >
            모든 조건 만족
          </button>
          {requirements.length > 1 && requirements.map((_, index) => index + 1)
            .filter((count) => count < requirements.length)
            .map((count) => (
              <button
                key={count}
                type="button"
                className={minimumRequirements === count ? "toolbar-button toggle-on" : "toolbar-button"}
                onClick={() => onMinimumRequirementsChange(count)}
              >
                {count}개 이상 만족
              </button>
            ))}
        </div>
      </Field>
      {requirements.length < 2 && (
        <div className="inspector-tip">조건을 2개 이상 추가하면 '1개 이상 만족' 또는 '2개 이상 만족'처럼 필요한 통과 개수를 선택할 수 있습니다.</div>
      )}
      {requirements.map((requirement, index) => (
        <ClickRequirementCard key={index} side={side} requirement={requirement} context={context} onChange={(next) => updateAt(index, next)} />
      ))}
      {requirements.length < 10 && (
        <button type="button" className="secondary-button" onClick={() => onChange([...requirements, {
          type: "has_money", input: "", output: "", amount: 1, comparator: ">=", denyMessage: ""
        }])}>+ 조건 추가</button>
      )}
    </div>
  );
}

function ClickRequirementCard({
  side,
  requirement,
  onChange,
  context = "click"
}: {
  side: GuiClickRequirementSide;
  requirement: GuiClickRequirement;
  onChange: (next: GuiClickRequirement | null) => void;
  context?: "click" | "view";
}) {
  const requirementOptions: Array<{ value: GuiClickRequirementType; label: string }> = [
    { value: "does_not_have_ephemeral_cooldown", label: "쿨타임이 끝났는지 확인 (사용 가능)" },
    { value: "has_ephemeral_cooldown", label: "쿨타임 진행 중인지 확인" },
    { value: "has_money", label: "최소 금액 보유" },
    { value: "does_not_have_money", label: "금액 부족 (최소 금액 미보유)" },
    { value: "has_permission", label: "권한 보유" },
    { value: "does_not_have_permission", label: "권한 미보유" },
    { value: "has_item", label: "아이템 보유" },
    { value: "does_not_have_item", label: "아이템 미보유" },
    { value: "has_exp", label: "경험치 보유" },
    { value: "does_not_have_exp", label: "경험치 부족" },
    { value: "string_equals", label: "플레이스홀더 값과 일치" },
    { value: "string_equals_ignorecase", label: "플레이스홀더 값과 일치 (대소문자 무시)" },
    { value: "string_contains", label: "플레이스홀더에 특정 문자열 포함" },
    { value: "regex_matches", label: "플레이스홀더 정규식 패턴 일치" },
    { value: "compare", label: "플레이스홀더 숫자 비교" }
  ];
  const update = (patch: Partial<GuiClickRequirement>) => {
    if (!requirement) return;
    onChange({ ...requirement, ...patch });
  };
  const sideLabel = side === "left" ? "좌클릭" : side === "right" ? "우클릭" : side === "shiftLeft" ? "쉬프트+좌클릭" : side === "shiftRight" ? "쉬프트+우클릭" : "가운데 클릭";
  const availableRequirementOptions = context === "view"
    ? requirementOptions.filter((option) => option.value !== "has_ephemeral_cooldown" && option.value !== "does_not_have_ephemeral_cooldown")
    : requirementOptions;

  return (
    <div className="click-requirement-editor">
      <Field label={context === "view" ? "표시 조건 종류" : sideLabel + " 추가 실행 조건 (선택)"}>
        <select
          value={requirement.type}
          onChange={(event) => {
            const selected = event.target.value;
            if (selected === "none") {
              onChange(null);
              return;
            }
            const type = selected as GuiClickRequirementType;
            onChange(requirement
              ? { ...requirement, type }
              : { type, input: "", output: "", amount: 1, comparator: ">=", denyMessage: "" });
          }}
        >
          <option value="none">조건 없음</option>
          {availableRequirementOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </Field>
      {(requirement.type === "has_ephemeral_cooldown" || requirement.type === "does_not_have_ephemeral_cooldown") && (
        <>
          <Field label="쿨타임 ID">
            <input value={requirement.input} onChange={(event) => update({ input: event.target.value })} placeholder="예: daily_reward" spellCheck={false} />
          </Field>
          <div className="inspector-tip">같은 ID로 시작한 임시 쿨타임을 확인합니다. "쿨타임 진행 중인지 확인"은 쿨타임이 돌고 있을 때 통과하고, "쿨타임이 끝났는지 확인"은 쿨타임이 없거나 끝났을 때 통과합니다. 서버 재시작 시 임시 쿨타임은 초기화됩니다.</div>
        </>
      )}
      {(requirement.type === "has_exp" || requirement.type === "does_not_have_exp") && (
        <>
          <Field label={requirement.level ? "필요한 최소 레벨" : "필요한 총 경험치 포인트"}>
            <input type="number" min={1} max={1000000000} step={1} value={requirement.amount} onChange={(event) => update({ amount: Number(event.target.value) })} placeholder={requirement.level ? "예: 30" : "예: 500"} />
          </Field>
          <label className="inspector-checkbox">
            <input type="checkbox" checked={requirement.level === true} onChange={(event) => update({ level: event.target.checked })} />
            포인트 대신 플레이어 레벨로 확인
          </label>
          <div className="inspector-tip">{requirement.type === "has_exp" ? "설정한 경험치 포인트 또는 레벨 이상 보유해야 조건을 통과합니다." : "설정한 경험치 포인트 또는 레벨보다 적게 보유해야 조건을 통과합니다."} 포인트 기준은 경험치 바의 진행량이 아니라 누적 총 경험치를 확인합니다.</div>
        </>
      )}
      {(requirement.type === "has_money" || requirement.type === "does_not_have_money") && (
        <>
          <Field label={requirement.type === "does_not_have_money" ? "잔액 부족 기준 금액" : "필요한 최소 금액"}>
            <input type="number" min={0.01} step={0.01} value={requirement.amount} onChange={(event) => update({ amount: Number(event.target.value) })} placeholder="예: 500" />
          </Field>
          <div className="inspector-tip">{requirement.type === "has_money" ? "플레이어 잔액이 설정한 금액 이상이어야 조건을 통과합니다." : "플레이어 잔액이 설정한 금액보다 적을 때 조건을 통과합니다."} Vault와 Vault 호환 경제 플러그인이 필요합니다.</div>
        </>
      )}
      {(requirement.type === "has_permission" || requirement.type === "does_not_have_permission") && (
        <>
          <Field label={requirement.type === "does_not_have_permission" ? "확인할 권한 노드 (미보유)" : "필요한 권한 노드"}>
            <input value={requirement.input} onChange={(event) => update({ input: event.target.value })} placeholder="예: myserver.shop.vip" spellCheck={false} />
          </Field>
          <div className="inspector-tip">{requirement.type === "has_permission" ? "플레이어가 이 권한을 가지고 있어야 조건을 통과합니다." : "플레이어가 이 권한을 가지고 있지 않을 때 조건을 통과합니다."}</div>
        </>
      )}
      {(requirement.type === "has_item" || requirement.type === "does_not_have_item") && (
        <>
          <Field label={requirement.type === "does_not_have_item" ? "미보유 확인 아이템 Material" : "필요 아이템 Material"}>
            <input value={requirement.input} onChange={(event) => update({ input: event.target.value })} placeholder="예: minecraft:diamond" spellCheck={false} />
          </Field>
          <Field label={requirement.type === "does_not_have_item" ? "미보유 확인 수량" : "필요 아이템 수량"}>
            <input type="number" min={1} max={2304} step={1} value={requirement.amount} onChange={(event) => update({ amount: Number(event.target.value) })} />
          </Field>
          <Field label="아이템 이름 검사 (선택)">
            <input value={requirement.itemName ?? ""} onChange={(event) => update({ itemName: event.target.value })} placeholder="예: &b도감 열쇠" />
          </Field>
          <label className="inspector-checkbox">
            <input type="checkbox" checked={requirement.itemNameContains === true} onChange={(event) => update({ itemNameContains: event.target.checked })} />
            이름 전체 일치 대신 포함 여부 검사
          </label>
          <label className="inspector-checkbox">
            <input type="checkbox" checked={requirement.itemNameIgnoreCase === true} onChange={(event) => update({ itemNameIgnoreCase: event.target.checked })} />
            아이템 이름 대소문자 무시
          </label>
          <Field label="아이템 Lore 검사 (한 줄에 하나씩, 선택)">
            <textarea rows={3} value={(requirement.itemLore ?? []).join("\n")} onChange={(event) => update({ itemLore: event.target.value.split(/\r?\n/).slice(0, 32) })} placeholder={"예: &7도감 전용 열쇠\n&e우클릭하여 사용"} />
          </Field>
          <label className="inspector-checkbox">
            <input type="checkbox" checked={requirement.itemLoreContains === true} onChange={(event) => update({ itemLoreContains: event.target.checked })} />
            Lore 전체 일치 대신 포함 여부 검사
          </label>
          <label className="inspector-checkbox">
            <input type="checkbox" checked={requirement.itemStrict === true} onChange={(event) => update({ itemStrict: event.target.checked })} />
            아이템 세부 정보 엄격하게 검사 (strict)
          </label>
        </>
      )}
      {(requirement.type === "string_equals" || requirement.type === "string_equals_ignorecase" || requirement.type === "string_contains") && (
        <>
          <Field label="플레이스홀더">
            <input value={requirement.input} onChange={(event) => update({ input: event.target.value })} placeholder="예: %vault_rank%" spellCheck={false} />
          </Field>
          <Field label="비교할 문자열">
            <input value={requirement.output} onChange={(event) => update({ output: event.target.value })} placeholder="예: vip" />
          </Field>
        </>
      )}
      {requirement.type === "regex_matches" && (
        <>
          <Field label="플레이스홀더">
            <input value={requirement.input} onChange={(event) => update({ input: event.target.value })} placeholder="예: %vault_rank%" spellCheck={false} />
          </Field>
          <Field label="정규식 패턴">
            <input value={requirement.regex ?? ""} onChange={(event) => update({ regex: event.target.value })} placeholder="예: ^(VIP|MVP)$" spellCheck={false} />
          </Field>
          <div className="inspector-tip">플레이스홀더 값이 정규식 패턴과 일치하는지 검사합니다. ^와 $를 사용하면 전체 문자열을 검사할 수 있습니다.</div>
        </>
      )}
      {requirement.type === "compare" && (
        <>
          <Field label="숫자 플레이스홀더">
            <input value={requirement.input} onChange={(event) => update({ input: event.target.value })} placeholder="예: %vault_eco_balance%" spellCheck={false} />
          </Field>
          <div className="field-grid two-columns">
            <Field label="비교 방식">
              <select value={requirement.comparator} onChange={(event) => update({ comparator: event.target.value as GuiClickRequirementComparator })}>
                <option value=">=">이상 (≥)</option>
                <option value=">">초과 (＞)</option>
                <option value="<=">이하 (≤)</option>
                <option value="<">미만 (＜)</option>
                <option value="==">같음 (=)</option>
                <option value="!=">다름 (≠)</option>
              </select>
            </Field>
            <Field label="기준 숫자">
              <input type="number" step="any" value={requirement.output} onChange={(event) => update({ output: event.target.value })} placeholder="예: 1000" />
            </Field>
          </div>
        </>
      )}
      {context === "click" ? (
        <>
          <Field label="조건 실패 안내 메시지 (선택)">
            <input value={requirement.denyMessage} onChange={(event) => update({ denyMessage: event.target.value })} placeholder="예: &c조건을 충족하지 못했습니다." />
          </Field>
          <div className="inspector-tip">조건을 통과해야 {sideLabel} 동작이 실행됩니다. 클릭 조건에는 대응하는 클릭 동작도 필요합니다. Vault 조건에는 Vault 호환 경제 플러그인이 필요하며, Placeholder 조건에는 PlaceholderAPI와 해당 확장 플러그인이 필요합니다.</div>
        </>
      ) : (
        <div className="inspector-tip">이 조건이 충족되는 플레이어에게 아이템이 표시됩니다. 금액 조건은 Vault 호환 경제 플러그인, 플레이스홀더 조건은 PlaceholderAPI와 해당 확장 플러그인이 필요합니다.</div>
      )}
    </div>
  );
}


function AlternateItemEditor({
  slot,
  onChange
}: {
  slot: GuiSlot;
  onChange: (items: GuiSlotVariant[]) => void;
}) {
  const variants = Array.isArray(slot.alternateItems) ? slot.alternateItems : [];
  const updateVariant = (index: number, patch: Partial<GuiSlotVariant>) => {
    onChange(variants.map((variant, variantIndex) => variantIndex === index ? { ...variant, ...patch } : variant));
  };
  const removeVariant = (index: number) => onChange(variants.filter((_, variantIndex) => variantIndex !== index));
  const resetVariantActions = (index: number) => {
    onChange(variants.map((variant, variantIndex) => {
      if (variantIndex !== index) return variant;
      const next = { ...variant };
      delete next.leftClickActionType;
      delete next.leftClickActionValue;
      delete next.rightClickActionType;
      delete next.rightClickActionValue;
      delete next.shiftLeftClickActionType;
      delete next.shiftLeftClickActionValue;
      delete next.shiftRightClickActionType;
      delete next.shiftRightClickActionValue;
      delete next.middleClickActionType;
      delete next.middleClickActionValue;
      delete next.leftClickPermission;
      delete next.rightClickPermission;
      delete next.shiftLeftClickPermission;
      delete next.shiftRightClickPermission;
      delete next.middleClickPermission;
      delete next.clickRequirements;
      delete next.clickRequirementMinimums;
      return next;
    }));
  };
  const moveVariant = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= variants.length) return;
    const next = [...variants];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const addVariant = () => {
    if (variants.length >= 10) return;
    onChange([...variants, {
      id: createId("alternate-item"),
      material: "minecraft:diamond",
      amount: 1,
      displayName: "",
      lore: [],
      viewRequirements: [{
        type: "has_permission",
        input: "",
        output: "",
        amount: 1,
        comparator: ">=",
        denyMessage: ""
      }],
      viewRequirementMinimums: 1
    }]);
  };

  return (
    <div className="alternate-items-section">
      <h3>조건부 대체 아이템</h3>
      <div className="inspector-tip">
        현재 슬롯 아이템은 기본 아이템으로 남고, 아래 대체 아이템은 표시 조건을 만족할 때 우선 표시됩니다.
        목록 첫 번째가 가장 높은 우선순위(priority 0)이며, 조건을 만족하는 대체 아이템이 없으면 기본 아이템이 표시됩니다.
        기본 아이템 자체에 설정한 표시 권한이나 표시 조건은 기본 아이템에도 계속 적용됩니다.
        대체 아이템의 클릭 동작·권한·추가 조건은 기본 슬롯 설정을 상속하며, 카드에서 변경한 방향만 별도로 적용됩니다. 캔버스 미리보기에는 기본 아이템이 표시됩니다.
      </div>
      {variants.map((variant, index) => {
        const requirements = Array.isArray(variant.viewRequirements) ? variant.viewRequirements : [];
        return (
          <div className="alternate-item-card" key={variant.id}>
            <div className="alternate-item-actions">
              <strong>{index + 1}. 대체 아이템 · 우선순위 {index}</strong>
              <button type="button" className="toolbar-button" disabled={index === 0} onClick={() => moveVariant(index, -1)}>위로</button>
              <button type="button" className="toolbar-button" disabled={index === variants.length - 1} onClick={() => moveVariant(index, 1)}>아래로</button>
              <button type="button" className="toolbar-button" onClick={() => removeVariant(index)}>삭제</button>
            </div>
            <Field label="대체 아이템 Material">
              <input value={variant.material} onChange={(event) => updateVariant(index, { material: event.target.value })} placeholder="예: DIAMOND" spellCheck={false} />
            </Field>
            <div className="inspector-item-enchantments">
              <h4>대체 아이템 광원 밝기 설정</h4>
              <Field label="광원 밝기 (0~15 · LIGHT 전용)">
                <input type="number" min={0} max={15} step={1} value={variant.lightLevel ?? ""} onChange={(event) => {
                  const raw = event.target.value;
                  updateVariant(index, { lightLevel: raw === "" ? undefined : Math.max(0, Math.min(15, Math.round(Number(raw)))) });
                }} />
              </Field>
              <div className="inspector-tip">대체 아이템 Material을 LIGHT로 설정했을 때 사용됩니다. 0은 빛이 꺼진 상태, 15는 가장 밝은 상태입니다. 다른 Material에서는 이 값이 무시됩니다.</div>
            </div>
            <Field label="대체 아이템 RGB 색상 (선택)">
              <input type="color" value={variant.rgb ?? "#FFFFFF"} onChange={(event) => updateVariant(index, { rgb: event.target.value.toUpperCase() })} />
            </Field>
            <div className="inspector-tip">물약, 효과 화살, 가죽 장비, 폭죽 별 등의 색상을 지정합니다. 기본값은 아이템 종류의 기본 색상입니다.</div>
            <div className="inspector-item-enchantments">
              <h4>대체 아이템 포션 효과</h4>
              <Field label="효과 목록 (한 줄에 하나씩 · 효과명;지속시간;증폭값)">
                <textarea rows={3} value={(variant.potionEffects ?? []).join("\n")} onChange={(event) => updateVariant(index, { potionEffects: event.target.value.split("\n").map((line) => line.trim().toUpperCase()).filter(Boolean).slice(0, 10) })} placeholder={"SPEED;1200;1\nREGENERATION;600;0"} />
              </Field>
              <div className="inspector-tip">물약·투척용 물약·잔류형 물약·효과 화살에 적용됩니다. 지속시간은 틱(20틱 = 1초), 증폭값은 0부터 시작합니다.</div>
            </div>
            <div className="inspector-item-enchantments">
              <h4>대체 아이템 방어구 장식</h4>
              <Field label="장식 재료 (선택)">
                <input value={variant.trimMaterial ?? ""} maxLength={128} spellCheck={false} onChange={(event) => updateVariant(index, { trimMaterial: event.target.value.toLowerCase() })} placeholder="예: minecraft:quartz" />
              </Field>
              <Field label="장식 문양 (선택)">
                <input value={variant.trimPattern ?? ""} maxLength={128} spellCheck={false} onChange={(event) => updateVariant(index, { trimPattern: event.target.value.toLowerCase() })} placeholder="예: minecraft:silence" />
              </Field>
              <div className="inspector-tip">두 값을 모두 입력해야 적용됩니다. 예: 재료 minecraft:quartz + 문양 minecraft:silence. Minecraft 1.19.4 이상에서 지원되며, 데이터팩의 사용자 정의 키도 입력할 수 있습니다.</div>
            </div>
            <div className="inspector-item-enchantments">
              <h4>대체 아이템 배너·방패 외형</h4>
              <Field label="바탕색 (선택 · base_color)">
                <select value={variant.bannerBaseColor ?? ""} onChange={(event) => updateVariant(index, { bannerBaseColor: event.target.value ? event.target.value as GuiSlotVariant["bannerBaseColor"] : undefined })}>
                  <option value="">기본값 사용</option>
                  {GUI_BANNER_DYE_COLORS.map((color) => <option key={color} value={color}>{color}</option>)}
                </select>
              </Field>
              <Field label="문양 목록 (한 줄에 하나씩 · 색상;문양)">
                <textarea rows={3} value={(variant.bannerMeta ?? []).join("\n")} onChange={(event) => updateVariant(index, { bannerMeta: event.target.value.split(/\r?\n/).map((line) => line.trim().toUpperCase()).filter(Boolean).slice(0, 20) })} placeholder={"WHITE;CREEPER\nBLACK;BORDER"} />
              </Field>
              <div className="inspector-tip">배너와 방패에 문양을 추가합니다. 예: WHITE;CREEPER. 바탕색을 선택하면 RED;BASE처럼 banner_meta 목록에 함께 출력됩니다. 최대 20개까지 입력할 수 있습니다.</div>
            </div>
            <Field label="대체 아이템 희귀도 (선택)">
              <select value={variant.rarity ?? ""} onChange={(event) => updateVariant(index, { rarity: event.target.value ? event.target.value as GuiSlotVariant["rarity"] : undefined })}>
                <option value="">기본값 사용</option>
                <option value="COMMON">일반 (COMMON)</option>
                <option value="UNCOMMON">고급 (UNCOMMON)</option>
                <option value="RARE">희귀 (RARE)</option>
                <option value="EPIC">에픽 (EPIC)</option>
              </select>
            </Field>
            <div className="inspector-tip">아이템 이름의 기본 희귀도 색상을 지정합니다. 공격력·방어력 등 실제 능력치는 변경하지 않습니다.</div>
            <Field label="대체 아이템 모델 키 (1.21.2+, 선택)">
              <input
                value={variant.itemModel ?? ""}
                maxLength={128}
                spellCheck={false}
                onChange={(event) => updateVariant(index, { itemModel: event.target.value })}
                placeholder="예: mypack:diamond_icon"
              />
            </Field>
            <div className="inspector-tip">리소스팩에 정의된 아이템 모델의 네임스페이스 키를 지정합니다. Minecraft 1.21.2 이상과 이를 지원하는 DeluxeMenus 버전에서 사용할 수 있습니다.</div>
            <Field label="대체 아이템 툴팁 스타일 키 (1.21.2+, 선택)">
              <input value={variant.tooltipStyle ?? ""} maxLength={128} spellCheck={false} onChange={(event) => updateVariant(index, { tooltipStyle: event.target.value })} placeholder="예: mypack:custom_tooltip" />
            </Field>
            <div className="inspector-tip">리소스팩에 정의된 툴팁 스타일의 네임스페이스 키를 입력합니다. Minecraft 1.21.2 이상에서 사용할 수 있습니다.</div>
            <Field label="기존 CustomModelData 숫자 ID (선택)">
              <input
                type="number"
                min={0}
                max={2147483647}
                step={1}
                value={variant.customModelData ?? ""}
                onChange={(event) => updateVariant(index, {
                  customModelData: event.target.value === ""
                    ? undefined
                    : Math.max(0, Math.min(2147483647, Math.round(Number(event.target.value) || 0)))
                })}
                placeholder="예: 1001"
              />
            </Field>
            <div className="inspector-tip">기존 숫자형 CustomModelData 모델을 사용하는 리소스팩용입니다. Minecraft 1.21.4 이상에서 새로 제작하는 리소스팩은 새 구성요소 방식을 권장합니다.</div>
            <div className="inspector-item-enchantments">
              <h4>최신 CustomModelData 구성요소 (1.21.4+)</h4>
              <Field label="문자열 (strings · 한 줄에 하나씩)">
                <textarea rows={2} value={(variant.modelDataComponent?.strings ?? []).join("\n")} onChange={(event) => updateVariant(index, { modelDataComponent: { ...variant.modelDataComponent, strings: event.target.value.split(/\r?\n/).filter((line) => line.trim()).slice(0, 20) } })} placeholder={"variant_a\nvariant_b"} />
              </Field>
              <Field label="소수 값 (floats · 한 줄에 하나씩)">
                <textarea rows={2} value={(variant.modelDataComponent?.floats ?? []).join("\n")} onChange={(event) => updateVariant(index, { modelDataComponent: { ...variant.modelDataComponent, floats: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 20) } })} placeholder={"0.25\n1.0"} />
              </Field>
              <Field label="참/거짓 값 (flags · true 또는 false)">
                <textarea rows={2} value={(variant.modelDataComponent?.flags ?? []).join("\n")} onChange={(event) => updateVariant(index, { modelDataComponent: { ...variant.modelDataComponent, flags: event.target.value.split(/\r?\n/).map((line) => line.trim().toLowerCase()).filter(Boolean).slice(0, 20) } })} placeholder={"true\nfalse"} />
              </Field>
              <Field label="색상 값 (colors · R, G, B)">
                <textarea rows={2} value={(variant.modelDataComponent?.colors ?? []).join("\n")} onChange={(event) => updateVariant(index, { modelDataComponent: { ...variant.modelDataComponent, colors: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 20) } })} placeholder={"255, 255, 255\n0, 0, 0"} />
              </Field>
              <div className="inspector-tip">문자열·소수·참/거짓·RGB 색상값을 순서대로 저장합니다. 각 항목은 최대 20개까지 입력할 수 있습니다. Minecraft 1.21.4 이상에서 사용하세요.</div>
            </div>
            <Field label="대체 아이템 손상도 (Damage)">
              <input
                type="number"
                min={0}
                max={2147483647}
                step={1}
                value={variant.damage ?? ""}
                onChange={(event) => updateVariant(index, {
                  damage: event.target.value === ""
                    ? undefined
                    : Math.max(0, Math.min(2147483647, Math.round(Number(event.target.value) || 0)))
                })}
                placeholder="예: 100"
              />
            </Field>
            <div className="inspector-tip">0은 새 아이템 상태이며 숫자가 클수록 내구도 손상이 커집니다. 검·도구·갑옷처럼 내구도가 있는 아이템에만 적용됩니다.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={variant.unbreakable === true}
                onChange={(event) => updateVariant(index, { unbreakable: event.target.checked })}
              />
              대체 아이템 파괴 불가
            </label>
            <div className="inspector-tip">체크하면 이 대체 아이템은 파괴 불가 속성이 적용되어 내구도 손상이 표시되지 않습니다. 툴팁 문구를 숨기려면 HIDE_UNBREAKABLE도 별도로 선택하세요.</div>
            <label className="inspector-checkbox">
              <input type="checkbox" checked={variant.hideTooltip === true} onChange={(event) => updateVariant(index, { hideTooltip: event.target.checked })} />
              대체 아이템 툴팁 전체 숨기기 (1.20.5+)
            </label>
            <div className="inspector-tip">활성화하면 마우스를 올려도 이름·설명·속성 등 툴팁 전체가 표시되지 않습니다.</div>
            <Field label="대체 아이템 수량">
              <input type="number" min={1} max={64} step={1} value={variant.amount} onChange={(event) => updateVariant(index, { amount: Math.max(1, Math.min(64, Math.round(Number(event.target.value) || 1))) })} />
            </Field>
            <Field label="대체 아이템 표시 이름 (선택)">
              <input value={variant.displayName} onChange={(event) => updateVariant(index, { displayName: event.target.value })} placeholder="예: &bVIP 전용 보상" />
            </Field>
            <Field label="대체 아이템 설명 Lore (한 줄에 하나, 선택)">
              <textarea rows={3} value={variant.lore.join("\n")} onChange={(event) => updateVariant(index, { lore: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder="예: &7VIP 플레이어에게 표시됩니다." />
            </Field>
            <Field label="대체 아이템 Lore 표시 방식">
              <select value={variant.loreAppendMode ?? ""} onChange={(event) => updateVariant(index, { loreAppendMode: event.target.value ? event.target.value as GuiSlotVariant["loreAppendMode"] : undefined })}>
                <option value="">기본값 사용 (미설정)</option>
                <option value="IGNORE">기존 Lore만 사용 (IGNORE)</option>
                <option value="OVERRIDE">입력한 Lore로 덮어쓰기 (OVERRIDE)</option>
                <option value="BOTTOM">기존 Lore 아래에 추가 (BOTTOM)</option>
                <option value="TOP">기존 Lore 위에 추가 (TOP)</option>
              </select>
            </Field>
            <div className="inspector-tip">ItemsAdder·MMOItems 등 자체 Lore가 있는 커스텀 아이템의 설명을 어떻게 합칠지 정합니다. 기본 선택값은 BOTTOM입니다.</div>
            <div className="inspector-item-enchantments">
              <h4>대체 아이템 인챈트 설정</h4>
              <Field label="인챈트 목록 (한 줄에 하나씩 · ENCHANTMENT;LEVEL)">
                <textarea
                  rows={3}
                  value={(variant.enchantments ?? []).join("\n")}
                  onChange={(event) => updateVariant(index, {
                    enchantments: event.target.value.split("\n")
                      .map((line) => line.trim().toUpperCase())
                      .filter((line) => /^[A-Z0-9_]+;[1-9][0-9]{0,2}$/.test(line))
                      .slice(0, 16)
                  })}
                  placeholder={"SHARPNESS;5\nUNBREAKING;3"}
                />
              </Field>
              <label className="inspector-checkbox">
                <input
                  type="checkbox"
                  checked={variant.enchantmentGlintOverride === true}
                  onChange={(event) => updateVariant(index, { enchantmentGlintOverride: event.target.checked })}
                />
                인챈트가 없어도 반짝임 표시
              </label>
              <div className="inspector-tip">실제 인챈트와 반짝임을 이 대체 아이템에만 적용합니다. 반짝임 강제 옵션은 Minecraft 1.20.5+ 환경에서 지원됩니다.</div>
            </div>
            <div className="inspector-item-enchantments alternate-item-nbt">
              <h4>대체 아이템 사용자 지정 NBT 태그</h4>
              <Field label="문자열 태그 (한 줄에 하나 · 키:값)">
                <textarea rows={2} value={(variant.nbtStrings ?? []).join("\n")} onChange={(event) => updateVariant(index, { nbtStrings: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomName:Legendary"} />
              </Field>
              <Field label="정수 태그 (32비트 · 키:값)">
                <textarea rows={2} value={(variant.nbtInts ?? []).join("\n")} onChange={(event) => updateVariant(index, { nbtInts: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomNumber:100"} />
              </Field>
              <Field label="짧은 정수 태그 (키:값)">
                <textarea rows={2} value={(variant.nbtShorts ?? []).join("\n")} onChange={(event) => updateVariant(index, { nbtShorts: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomLevel:5"} />
              </Field>
              <Field label="바이트 태그 (키:값)">
                <textarea rows={2} value={(variant.nbtBytes ?? []).join("\n")} onChange={(event) => updateVariant(index, { nbtBytes: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomEnabled:1"} />
              </Field>
              <div className="inspector-tip">대체 아이템에만 적용됩니다. 각 줄은 키:값 형식이며, 문자열은 임의 텍스트, 정수는 32비트, 짧은 정수는 -32768~32767, 바이트는 -128~127 범위입니다. CustomModelData 용도로 NBT를 사용하지 말고 Minecraft 1.21.4 이상에서는 model_data_component를 사용하세요.</div>
            </div>
            <div className="inspector-item-enchantments alternate-item-flags">
              <h4>대체 아이템 툴팁 정보 숨기기</h4>
              {GUI_ITEM_FLAGS.map((flag: GuiItemFlag) => {
                const selected = (variant.itemFlags ?? []).includes(flag);
                return (
                  <label key={flag} className="inspector-checkbox">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(event) => {
                        const current = variant.itemFlags ?? [];
                        const next = event.target.checked
                          ? [...current, flag]
                          : current.filter((entry) => entry !== flag);
                        updateVariant(index, { itemFlags: [...new Set(next)] });
                      }}
                    />
                    {{
                      HIDE_ATTRIBUTES: "공격력·방어력 등 속성 정보",
                      HIDE_ENCHANTS: "마법 부여 목록",
                      HIDE_UNBREAKABLE: "파괴 불가 정보",
                      HIDE_DESTROYS: "파괴 가능한 블록 정보",
                      HIDE_PLACED_ON: "설치 가능한 블록 정보",
                      HIDE_POTION_EFFECTS: "물약 효과 정보",
                      HIDE_DYE: "가죽 장비 염색 색상 정보",
                      HIDE_ARMOR_TRIM: "방어구 장식(Armor Trim) 정보",
                      HIDE_STORED_ENCHANTS: "보관된 인챈트 정보 (인챈트된 책)",
                      HIDE_ITEM_NAME: "아이템 이름 정보 (Minecraft 26.3+)"
                    }[flag]}
                  </label>
                );
              })}
              <div className="inspector-tip">선택한 툴팁 정보만 이 대체 아이템에서 숨깁니다. 직접 작성한 Lore 문구는 숨겨지지 않습니다.</div>
            </div>
            <ClickRequirementEditor
              side="left"
              context="view"
              requirements={requirements}
              minimumRequirements={variant.viewRequirementMinimums ?? requirements.length}
              onChange={(nextRequirements) => {
                const previousCount = requirements.length;
                const previousMinimum = variant.viewRequirementMinimums ?? previousCount;
                const wasAllRequired = previousCount === 0 || previousMinimum >= previousCount;
                const safeMinimum = nextRequirements.length === 0 ? undefined : wasAllRequired ? nextRequirements.length : Math.max(1, Math.min(previousMinimum, nextRequirements.length));
                updateVariant(index, { viewRequirements: nextRequirements, viewRequirementMinimums: safeMinimum });
              }}
              onMinimumRequirementsChange={(minimum) => updateVariant(index, { viewRequirementMinimums: minimum })}
            />
            {requirements.length === 0 && <div className="inspector-tip">대체 아이템을 표시하려면 표시 조건을 하나 이상 추가해 주세요. 조건이 비어 있으면 내보내지 않습니다.</div>}
            <div className="alternate-item-action-editor">
              <h4>대체 아이템 전용 클릭 동작</h4>
              <div className="inspector-tip">각 방향의 클릭 동작·권한·추가 조건은 기본 슬롯 설정을 상속합니다. 여기서 변경하면 해당 방향만 대체 아이템 전용 설정으로 바뀝니다. '기본 슬롯 설정 상속'을 누르면 전부 되돌립니다.</div>
              <button
                type="button"
                className="toolbar-button"
                onClick={() => resetVariantActions(index)}
              >기본 슬롯 설정 상속</button>
              <ClickActionFields
                leftType={variant.leftClickActionType ?? slot.leftClickActionType ?? slot.actionType}
                leftValue={variant.leftClickActionValue ?? slot.leftClickActionValue ?? slot.actionValue}
                rightType={variant.rightClickActionType ?? slot.rightClickActionType ?? "none"}
                rightValue={variant.rightClickActionValue ?? slot.rightClickActionValue ?? ""}
                shiftLeftType={variant.shiftLeftClickActionType ?? slot.shiftLeftClickActionType ?? "none"}
                shiftLeftValue={variant.shiftLeftClickActionValue ?? slot.shiftLeftClickActionValue ?? ""}
                shiftRightType={variant.shiftRightClickActionType ?? slot.shiftRightClickActionType ?? "none"}
                shiftRightValue={variant.shiftRightClickActionValue ?? slot.shiftRightClickActionValue ?? ""}
                middleType={variant.middleClickActionType ?? slot.middleClickActionType ?? "none"}
                middleValue={variant.middleClickActionValue ?? slot.middleClickActionValue ?? ""}
                showClickPermission
                leftPermission={variant.leftClickPermission ?? slot.leftClickPermission ?? ""}
                rightPermission={variant.rightClickPermission ?? slot.rightClickPermission ?? ""}
                shiftLeftPermission={variant.shiftLeftClickPermission ?? slot.shiftLeftClickPermission ?? ""}
                shiftRightPermission={variant.shiftRightClickPermission ?? slot.shiftRightClickPermission ?? ""}
                middlePermission={variant.middleClickPermission ?? slot.middleClickPermission ?? ""}
                clickRequirements={{ ...(slot.clickRequirements ?? {}), ...(variant.clickRequirements ?? {}) }}
                clickRequirementMinimums={{ ...(slot.clickRequirementMinimums ?? {}), ...(variant.clickRequirementMinimums ?? {}) }}
                onPermissionChange={(side, value) => updateVariant(index,
                  side === "left" ? { leftClickPermission: value }
                    : side === "right" ? { rightClickPermission: value }
                    : side === "shiftLeft" ? { shiftLeftClickPermission: value }
                    : side === "shiftRight" ? { shiftRightClickPermission: value }
                    : { middleClickPermission: value }
                )}
                onRequirementChange={(side, requirements) => updateVariant(index, {
                  clickRequirements: { ...(variant.clickRequirements ?? {}), [side]: requirements }
                })}
                onRequirementMinimumChange={(side, minimum) => updateVariant(index, {
                  clickRequirementMinimums: { ...(variant.clickRequirementMinimums ?? {}), [side]: minimum }
                })}
                onChange={(side, patch) => updateVariant(index,
                  side === "left"
                    ? { leftClickActionType: patch.type, leftClickActionValue: patch.value }
                    : side === "right"
                      ? { rightClickActionType: patch.type, rightClickActionValue: patch.value }
                      : side === "shiftLeft"
                        ? { shiftLeftClickActionType: patch.type, shiftLeftClickActionValue: patch.value }
                        : side === "shiftRight"
                          ? { shiftRightClickActionType: patch.type, shiftRightClickActionValue: patch.value }
                          : { middleClickActionType: patch.type, middleClickActionValue: patch.value }
                )}
              />
            </div>
          </div>
        );
      })}
      {variants.length < 10
        ? <button type="button" className="toolbar-button" onClick={addVariant}>+ 대체 아이템 추가</button>
        : <div className="inspector-tip">대체 아이템은 슬롯마다 최대 10개까지 추가할 수 있습니다.</div>}
    </div>
  );
}

function ClickActionFields({
  leftType,
  leftValue,
  rightType,
  rightValue,
  shiftLeftType,
  shiftLeftValue,
  shiftRightType,
  shiftRightValue,
  middleType,
  middleValue,
  showClickPermission = false,
  leftPermission = "",
  rightPermission = "",
  shiftLeftPermission = "",
  shiftRightPermission = "",
  middlePermission = "",
  clickRequirements = {},
  clickRequirementMinimums = {},
  onRequirementChange,
  onRequirementMinimumChange,
  onPermissionChange,
  onChange
}: {
  leftType: ActionType;
  leftValue: string;
  rightType: ActionType;
  rightValue: string;
  shiftLeftType: ActionType;
  shiftLeftValue: string;
  shiftRightType: ActionType;
  shiftRightValue: string;
  middleType: ActionType;
  middleValue: string;
  showClickPermission?: boolean;
  leftPermission?: string;
  rightPermission?: string;
  shiftLeftPermission?: string;
  shiftRightPermission?: string;
  middlePermission?: string;
  clickRequirements?: Partial<Record<GuiClickRequirementSide, GuiClickRequirement[]>>;
  clickRequirementMinimums?: Partial<Record<GuiClickRequirementSide, number>>;
  onRequirementChange?: (side: GuiClickRequirementSide, requirements: GuiClickRequirement[]) => void;
  onRequirementMinimumChange?: (side: GuiClickRequirementSide, minimum: number) => void;
  onPermissionChange?: (side: "left" | "right" | "shiftLeft" | "shiftRight" | "middle", value: string) => void;
  onChange: (side: "left" | "right" | "shiftLeft" | "shiftRight" | "middle", patch: { type: ActionType; value: string }) => void;
}) {
  const actionOptions: Array<{ value: ActionType; label: string }> = [
    { value: "none", label: "동작 없음" },
    { value: "player_command", label: "플레이어 명령어" },
    { value: "console_command", label: "콘솔 명령어" },
    { value: "custom_actions", label: "직접 지정 액션 여러 개" },
    { value: "open_gui", label: "GUI 열기" },
    { value: "close_gui", label: "GUI 닫기" },
    { value: "refresh_gui", label: "현재 GUI 새로고침" },
    { value: "broadcast_message", label: "전체 채팅 공지" },
    { value: "give_money", label: "돈 지급 (EssentialsX)" },
    { value: "take_money", label: "돈 차감 (EssentialsX)" },
    { value: "play_sound", label: "플레이어에게 효과음 재생" },
    { value: "broadcast_world_sound", label: "현재 월드 전체에 효과음 재생" },
    { value: "give_item", label: "플레이어에게 아이템 지급" },
    { value: "give_potion_effect", label: "플레이어에게 포션 효과 적용" },
    { value: "clear_potion_effect", label: "플레이어 포션 효과 제거" },
    { value: "set_ephemeral_cooldown", label: "쿨타임 시작 (임시)" },
    { value: "teleport_player", label: "플레이어 좌표 이동" },
    { value: "actionbar_message", label: "화면 하단 액션바 메시지" },
    { value: "show_title", label: "화면 중앙 타이틀·서브타이틀 표시" },
    { value: "clear_title", label: "화면 중앙 타이틀 즉시 지우기" },
    { value: "play_particle", label: "플레이어 주변 파티클 효과" },
    { value: "give_experience", label: "플레이어에게 경험치 지급" },
    { value: "next_page", label: "다음 페이지 (대상 GUI 지정)" },
    { value: "previous_page", label: "이전 페이지 (대상 GUI 지정)" },
    { value: "send_message", label: "메시지" },
    { value: "buy", label: "구매" },
    { value: "sell", label: "판매" },
    { value: "craft", label: "제작 (서버 플러그인 필요)" },
    { value: "claim_reward", label: "보상 수령 (서버 플러그인 필요)" },
    { value: "upgrade", label: "강화 (서버 플러그인 필요)" }
  ];
  const actionGroups: Array<{ label: string; values: ActionType[] }> = [
    { label: "기본 동작", values: ["none", "player_command", "console_command", "open_gui", "close_gui", "refresh_gui", "next_page", "previous_page"] },
    { label: "고급 직접 액션", values: ["custom_actions"] },
    { label: "메시지 및 화면 연출", values: ["send_message", "broadcast_message", "actionbar_message", "show_title", "clear_title", "play_sound", "broadcast_world_sound", "play_particle"] },
    { label: "아이템·경제·경험치", values: ["buy", "sell", "give_money", "take_money", "give_item", "give_experience", "give_potion_effect", "clear_potion_effect"] },
    { label: "이동·쿨타임·플러그인 기능", values: ["teleport_player", "set_ephemeral_cooldown", "craft", "claim_reward", "upgrade"] }
  ];
  const sideLabels: Record<"left" | "right" | "shiftLeft" | "shiftRight" | "middle", string> = {
    left: "1. 좌클릭",
    right: "2. 우클릭",
    shiftLeft: "3. 쉬프트 + 좌클릭",
    shiftRight: "4. 쉬프트 + 우클릭",
    middle: "5. 가운데 클릭 (휠 클릭)"
  };
  const sideDescriptions: Record<"left" | "right" | "shiftLeft" | "shiftRight" | "middle", string> = {
    left: "아이템을 기본 클릭했을 때 실행할 동작입니다. 가장 먼저 설정해 보세요.",
    right: "마우스 오른쪽 버튼을 눌렀을 때만 실행할 별도 동작입니다.",
    shiftLeft: "Shift 키를 누른 채 왼쪽 버튼으로 클릭했을 때 실행합니다.",
    shiftRight: "Shift 키를 누른 채 오른쪽 버튼으로 클릭했을 때 실행합니다.",
    middle: "마우스 휠 버튼 클릭 동작입니다. 서버·Minecraft 버전에 따라 제한될 수 있습니다."
  };
  const sideEditor = (side: "left" | "right" | "shiftLeft" | "shiftRight" | "middle", type: ActionType, value: string) => (
    <details className="click-action-card" data-inspector-search-group="actions" data-search-keywords="클릭 권한 조건 동작 명령어 메시지 money item give sound open gui permission command action" open={side === "left"}>
      <summary className="click-action-card-summary">
        <div className="click-action-summary-copy">
          <strong>{sideLabels[side]}</strong>
          <span>{sideDescriptions[side]}</span>
        </div>
        <span className="click-action-current">{actionOptions.find((option) => option.value === type)?.label ?? "동작 없음"}</span>
      </summary>
      <div className="click-action-card-body">
        <div className="click-action-main">
          <div className="click-action-step">
            <b>1</b>
            <div><strong>실행할 동작 선택</strong><span>명령어, GUI 열기, 메시지 표시 등 클릭했을 때 할 일을 고릅니다.</span></div>
          </div>
          <Field label="실행할 동작 종류">
            <select value={type} onChange={(event) => onChange(side, { type: event.target.value as ActionType, value })}>
              {actionGroups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.values.map((optionValue) => {
                    const option = actionOptions.find((entry) => entry.value === optionValue);
                    return option ? <option key={option.value} value={option.value}>{option.label}</option> : null;
                  })}
                </optgroup>
              ))}
            </select>
          </Field>
      {type === "buy" ? (
        <div className="inspector-tip">구매 가격과 통화는 상점 GUI의 슬롯 '고급' 설정에서 지정합니다. 구매할 아이템은 현재 슬롯의 Material과 수량을 사용합니다.</div>
      ) : type === "sell" ? (
        <div className="inspector-tip">판매 가격은 상점 GUI의 슬롯 '고급' 설정에서 지정합니다. 플레이어가 현재 슬롯과 같은 Material을 필요한 수량만큼 가지고 있어야 판매할 수 있습니다.</div>
      ) : type === "next_page" || type === "previous_page" ? (
        <>
          <Field label={type === "next_page" ? "다음 페이지 GUI 이름" : "이전 페이지 GUI 이름"}>
            <input
              value={value}
              onChange={(event) => onChange(side, { type, value: event.target.value })}
              placeholder={type === "next_page" ? "예: shop_page_2" : "예: shop_page_1"}
            />
          </Field>
          <div className="inspector-tip">각 페이지를 별도의 DeluxeMenus 메뉴로 만든 뒤 이동할 메뉴 이름을 입력합니다. YAML에는 DeluxeMenus의 [openguimenu] 명령으로 내보냅니다.</div>
        </>
      ) : type === "craft" || type === "claim_reward" || type === "upgrade" ? (
        <div className="inspector-tip">제작·보상 수령·강화의 재료 확인, 조건 검사, 보상 지급은 DeluxeMenus 기본 기능이 아닙니다. 실제 기능을 제공하는 서버 플러그인의 명령어를 사용하려면 동작 종류를 '플레이어 명령어' 또는 '콘솔 명령어'로 바꾸고 해당 명령어를 입력하세요.</div>
      ) : type === "refresh_gui" ? (
        <div className="inspector-tip">현재 열려 있는 GUI를 새로고침합니다. 구매 후 잔액, 수량, PlaceholderAPI 값 등을 다시 표시할 때 사용하세요.</div>
      ) : type === "close_gui" ? (
        <div className="inspector-tip">현재 열려 있는 GUI를 닫습니다.</div>
      ) : type === "broadcast_message" ? (
        <Field label="전체 공지 내용">
          <textarea rows={3} value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: &a상점이 업데이트되었습니다!" />
        </Field>
      ) : type === "give_money" || type === "take_money" ? (
        <>
          <Field label="금액">
            <input type="number" min="0.01" step="0.01" value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: 100" />
          </Field>
          <div className="inspector-tip">EssentialsX 경제 명령어(eco give / eco take)를 콘솔에서 실행합니다. Vault 호환 경제 플러그인과 EssentialsX가 필요하며, 플레이어 이름 변수에는 PlaceholderAPI와 Player 확장이 필요합니다.</div>
        </>
      ) : type === "play_sound" ? (
        <>
          <Field label="Minecraft 사운드 키">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: ENTITY_PLAYER_LEVELUP" />
          </Field>
          <div className="inspector-tip">클릭한 플레이어에게만 효과음을 재생합니다. 기본 음량 1, 음높이 1로 내보냅니다. 사운드 키는 서버 Minecraft 버전에 맞춰 입력하세요.</div>
        </>
      ) : type === "broadcast_world_sound" ? (
        <>
          <Field label="사운드 키 · 음량 · 음높이">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: ENTITY_WITHER_SPAWN 1 1" />
          </Field>
          <div className="inspector-tip">클릭한 플레이어가 있는 월드의 모든 플레이어에게 효과음을 재생합니다. 입력 순서는 사운드 키, 음량, 음높이입니다. 예: ENTITY_WITHER_SPAWN 1 1. 음량과 음높이를 생략하면 각각 1로 설정됩니다.</div>
        </>
      ) : type === "give_item" ? (
        <>
          <Field label="아이템 Material 및 수량">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: DIAMOND 3" />
          </Field>
          <div className="inspector-tip">아이템 Material과 수량을 공백으로 구분해 입력합니다. 예: DIAMOND 3 또는 minecraft:gold_ingot 16. 기본 아이템 지급은 서버 콘솔에서 실행됩니다.</div>
        </>
      ) : type === "give_experience" ? (
        <>
          <Field label="경험치 양과 단위">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: 100 points 또는 5 levels" />
          </Field>
          <div className="inspector-tip">points는 경험치 포인트, levels는 경험치 레벨을 지급합니다. 예: 100 points 또는 5 levels.</div>
        </>
      ) : type === "clear_potion_effect" ? (
        <>
          <Field label="제거할 포션 효과 ID (선택)">
            <input
              value={value}
              onChange={(event) => onChange(side, { type, value: event.target.value })}
              placeholder="예: minecraft:poison"
            />
          </Field>
          <div className="inspector-tip">효과 ID를 입력하면 해당 효과만 제거합니다. 비워 두면 클릭한 플레이어의 모든 포션 효과를 제거합니다. 예: poison 또는 minecraft:poison. Minecraft 기본 명령어를 사용하며 별도 플러그인은 필요하지 않습니다.</div>
        </>
      ) : type === "give_potion_effect" ? (
        <>
          <Field label="효과 ID · 지속시간(초) · 레벨">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: speed 30 2" />
          </Field>
          <div className="inspector-tip">순서대로 입력합니다. 예: speed 30 2는 신속 II를 30초간 부여합니다. 레벨은 1~256입니다. 효과 ID는 speed, strength, regeneration 등 Minecraft 효과 ID를 사용하세요.</div>
        </>
      ) : type === "teleport_player" ? (
        <>
          <Field label="이동 좌표 또는 차원 + 좌표">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: 100 64 -20 또는 minecraft:the_nether 10 70 10" />
          </Field>
          <div className="inspector-tip">클릭한 플레이어가 직접 이동 명령어를 실행하므로 PlaceholderAPI가 필요하지 않습니다. 현재 월드는 X Y Z를 입력하세요. 다른 차원은 minecraft:the_nether 10 70 10 또는 minecraft:the_end 0 80 0을 입력합니다. nether, end처럼 짧은 차원 이름도 지원합니다.</div>
        </>
      ) : type === "actionbar_message" ? (
        <>
          <Field label="액션바 메시지 내용">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: &a퀘스트 보상을 획득했습니다!" />
          </Field>
          <div className="inspector-tip">채팅창이 아닌 화면 하단 액션바에 메시지를 표시합니다. 색상 코드는 &a, &c처럼 입력할 수 있습니다.</div>
        </>
      ) : type === "clear_title" ? (
        <div className="inspector-tip">플레이어 화면에 표시 중인 타이틀과 서브타이틀을 즉시 지웁니다. 입력값은 필요하지 않습니다.</div>
      ) : type === "set_ephemeral_cooldown" ? (
        <>
          <Field label="쿨타임 ID · 지속시간">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: daily_reward 24h" spellCheck={false} />
          </Field>
          <div className="inspector-tip">형식은 ID와 지속시간입니다. 지속시간은 초(s 생략 가능), 분(m), 시간(h) 단위로 입력할 수 있습니다. 예: daily_reward 24h. 이 쿨타임은 메모리에만 저장되어 서버 재시작 시 초기화됩니다.</div>
        </>
      ) : type === "play_particle" ? (
        <>
          <Field label="파티클 ID · 개수 · 퍼짐 범위 · 속도">
            <input
              value={value}
              onChange={(event) => onChange(side, { type, value: event.target.value })}
              placeholder="예: minecraft:happy_villager 20 0.4 0.05"
            />
          </Field>
          <div className="inspector-tip">입력 순서는 파티클 ID, 개수(1~200), 퍼짐 범위(0~10), 속도(0~10)입니다. 예: minecraft:happy_villager 20 0.4 0.05. 파티클은 클릭한 플레이어 주변에만 표시됩니다. PlaceholderAPI의 Player 확장(%player_name%)이 필요합니다.</div>
        </>
      ) : type === "show_title" ? (
        <>
          <Field label="타이틀 / 서브타이틀 / 표시 시간">
            <textarea
              rows={5}
              value={value}
              onChange={(event) => onChange(side, { type, value: event.target.value })}
              placeholder={"퀘스트 완료!\n보상을 획득했습니다.\n10\n70\n20"}
            />
          </Field>
          <div className="inspector-tip">한 줄씩 입력합니다: 1줄 타이틀(필수), 2줄 서브타이틀(선택), 3줄 페이드 인, 4줄 표시 시간, 5줄 페이드 아웃. 시간 단위는 틱이며 20틱은 1초입니다. 시간은 생략하면 10 / 70 / 20이 적용됩니다. &a, &c 같은 색상 코드도 지원합니다.</div>
        </>
      ) : type === "player_command" ? (
        <>
          <Field label="플레이어가 실행할 명령어">
            <textarea rows={3} value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: warp spawn" />
          </Field>
          <div className="inspector-tip">클릭한 플레이어의 권한으로 명령어를 실행합니다. 앞에 /를 붙이지 말고 명령어만 입력하세요. 플레이어가 해당 명령어를 사용할 권한이 있어야 합니다.</div>
        </>
      ) : type === "console_command" ? (
        <>
          <Field label="서버 콘솔에서 실행할 명령어">
            <textarea rows={3} value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: give %player_name% diamond 1" />
          </Field>
          <div className="inspector-tip">서버 콘솔 권한으로 실행하므로 플레이어 권한이 필요하지 않습니다. 플레이어 이름이나 상태를 명령어에 넣을 때는 설치된 PlaceholderAPI 확장에 맞는 플레이스홀더를 사용하세요.</div>
        </>
      ) : type === "custom_actions" ? (
        <>
          <Field label="직접 실행할 DeluxeMenus 액션 (한 줄에 하나씩)">
            <textarea
              rows={6}
              maxLength={16384}
              spellCheck={false}
              value={value}
              onChange={(event) => onChange(side, { type, value: event.target.value })}
              placeholder={"[message] &a구매를 시작합니다!\n[sound] ENTITY_PLAYER_LEVELUP 1 1\n[console] eco give %player_name% 100\n[close]"}
            />
          </Field>
          <div className="inspector-tip">각 줄에 DeluxeMenus 액션을 하나씩 입력합니다. 입력한 순서대로 실행됩니다. 예: [message] 안내 문구, [sound] ENTITY_PLAYER_LEVELUP 1 1, [console] give %player_name% diamond 1, [close]. 각 줄은 [액션] 형식으로 시작해야 하며 최대 32줄, 한 줄 512자까지 지원합니다. DeluxeMenus 또는 설치된 확장 플러그인이 지원하는 액션만 실제 서버에서 실행됩니다.</div>
        </>
      ) : type === "open_gui" ? (
        <>
          <Field label="열 GUI 메뉴 이름">
            <input value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: shop_main" />
          </Field>
          <div className="inspector-tip">열려는 DeluxeMenus 메뉴의 파일명 또는 메뉴 ID를 입력합니다. 대상 GUI도 서버에 등록되어 있어야 합니다.</div>
        </>
      ) : type === "send_message" ? (
        <>
          <Field label="플레이어에게 보낼 메시지">
            <textarea rows={3} value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="예: &a상점에 오신 것을 환영합니다!" />
          </Field>
          <div className="inspector-tip">클릭한 플레이어에게만 채팅 메시지를 보냅니다. &a, &c 등의 색상 코드를 사용할 수 있습니다.</div>
        </>
      ) : type !== "none" ? (
        <Field label="동작 입력값">
          <textarea rows={3} value={value} onChange={(event) => onChange(side, { type, value: event.target.value })} placeholder="이 동작에 필요한 값을 입력하세요." />
        </Field>
      ) : null}
        </div>
        {showClickPermission && (
          <details className="click-action-conditions">
            <summary>
              <strong>2. 권한 및 실행 조건 (선택)</strong>
              <span>특정 권한이 있거나 조건을 만족할 때만 이 동작을 실행하도록 설정합니다.</span>
            </summary>
            <div className="click-action-conditions-body">
              <Field label="클릭 권한 (선택)">
                <input
                  value={
                    side === "left" ? leftPermission
                      : side === "right" ? rightPermission
                        : side === "shiftLeft" ? shiftLeftPermission
                          : side === "shiftRight" ? shiftRightPermission
                            : middlePermission
                  }
                  onChange={(event) => onPermissionChange?.(side, event.target.value)}
                  placeholder={`예: myserver.shop.${side === "left" ? "use" : side === "right" ? "sell" : side === "shiftLeft" ? "shift_left" : side === "shiftRight" ? "shift_right" : "middle"}`}
                  spellCheck={false}
                />
              </Field>
              <div className="inspector-tip">이 권한이 있는 플레이어만 이 클릭 동작을 실행할 수 있습니다. 예: myserver.shop.use. 비워 두면 권한 제한이 없습니다.</div>
              {side === "middle" && <div className="inspector-tip">가운데 클릭은 Minecraft 조작 방식이나 서버 버전에 따라 동작이 제한될 수 있습니다.</div>}
              <ClickRequirementEditor
                side={side}
                requirements={clickRequirements[side] ?? []}
                minimumRequirements={clickRequirementMinimums[side] ?? (clickRequirements[side]?.length ?? 0)}
                onChange={(requirements) => onRequirementChange?.(side, requirements)}
                onMinimumRequirementsChange={(minimum) => onRequirementMinimumChange?.(side, minimum)}
              />
            </div>
          </details>
        )}
      </div>
    </details>
  );
  return (
    <div className="click-actions-editor">
      {sideEditor("left", leftType, leftValue)}
      {sideEditor("right", rightType, rightValue)}
      {sideEditor("shiftLeft", shiftLeftType, shiftLeftValue)}
      {sideEditor("shiftRight", shiftRightType, shiftRightValue)}
      {sideEditor("middle", middleType, middleValue)}
      <div className="click-actions-help">
        <strong>처음 설정한다면</strong>
        <span>① 좌클릭을 펼칩니다. ② 동작 종류를 고릅니다. ③ 나타나는 입력칸을 채웁니다. ④ 필요할 때만 권한 및 실행 조건을 추가합니다.</span>
      </div>
    </div>
  );
}

function ItemTextStyleEditor({ displayName, lore, onChange }: { displayName: string; lore: string[]; onChange: (patch: { displayName?: string; lore?: string[] }) => void }) {
  const [target, setTarget] = useState<"name" | "lore">("name");
  const [color, setColor] = useState("#55ffff");
  const applyCode = (code: string) => {
    const prefix = code;
    if (target === "name") {
      if (!displayName.trim()) return;
      onChange({ displayName: prefix + displayName });
      return;
    }
    onChange({ lore: lore.map((line) => line.trim() ? prefix + line : line) });
  };
  const applyColor = () => applyCode(`&#${color.replace("#", "").toUpperCase()}`);
  return (
    <div className="item-text-style-editor">
      <h4>이름 · Lore 색상 및 서식</h4>
      <Field label="적용 대상">
        <select value={target} onChange={(event) => setTarget(event.target.value as "name" | "lore")}>
          <option value="name">표시 이름</option>
          <option value="lore">모든 Lore 줄</option>
        </select>
      </Field>
      <div className="item-text-color-row">
        <label><span>HEX 색상</span><input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
        <button type="button" onClick={applyColor}>색상 적용</button>
      </div>
      <div className="item-text-format-row">
        <button type="button" onClick={() => applyCode("&l")}><strong>B</strong> 굵게</button>
        <button type="button" onClick={() => applyCode("&o")}><em>I</em> 기울임</button>
        <button type="button" onClick={() => applyCode("&n")}><u>U</u> 밑줄</button>
        <button type="button" onClick={() => applyCode("&m")}><s>S</s> 취소선</button>
        <button type="button" onClick={() => applyCode("&r")}>초기화</button>
      </div>
      <div className="inspector-tip">선택한 대상의 앞에 색상·서식 코드를 적용합니다. HEX 색상은 Minecraft 1.16+ 및 이를 지원하는 DeluxeMenus 환경에서 사용하세요.</div>
    </div>
  );
}

function specificFields(kind: GuiDocument["kind"], extra: SlotExtra, onChange: (patch: SlotExtra) => void) {
  const set = (key: string, value: string | number) => onChange({ ...extra, [key]: value });
  switch (kind) {
    case "shop":
      return <>
        <ExtraField label="구매 가격" type="number" value={extra.price} onChange={(value) => set("price", Math.max(0, Number(value)))} />
        <ExtraField label="판매 가격" type="number" value={extra.sellPrice} onChange={(value) => set("sellPrice", Math.max(0, Number(value)))} />
        <ExtraField label="통화 종류" value={extra.currency} onChange={(value) => set("currency", value)} />
        <div className="inspector-tip">구매/판매 액션은 슬롯의 가격 설정을 사용합니다. 판매는 플레이어가 해당 Material을 지정 수량 이상 가지고 있어야 하며, 판매 후 아이템을 회수하고 Vault 경제로 돈을 지급합니다. 서버에는 Vault와 Vault 호환 경제 플러그인이 필요합니다. 자동 거래는 기본 Minecraft 아이템만 지원합니다.</div>
      </>;
    case "crafting":
      return <>
        <ExtraField label="필요 재료" value={extra.recipe} onChange={(value) => set("recipe", value)} />
        <ExtraField label="결과 수량" type="number" value={extra.resultAmount} onChange={(value) => set("resultAmount", value)} />
      </>;
    case "collection":
      return <>
        <ExtraField label="도감 항목 ID" value={extra.collectionKey} onChange={(value) => set("collectionKey", value)} />
        <ExtraField label="도감 카테고리" value={extra.collectionCategory} onChange={(value) => set("collectionCategory", value)} />
      </>;
    case "quest":
      return <>
        <ExtraField label="퀘스트 ID" value={extra.questId} onChange={(value) => set("questId", value)} />
        <ExtraField label="진행도 표시" value={extra.progressText} onChange={(value) => set("progressText", value)} />
        <ExtraField label="보상" value={extra.reward} onChange={(value) => set("reward", value)} />
      </>;
    case "achievement":
      return <>
        <ExtraField label="목표 수치" type="number" value={extra.targetCount} onChange={(value) => set("targetCount", value)} />
        <ExtraField label="보상" value={extra.reward} onChange={(value) => set("reward", value)} />
      </>;
    case "upgrade":
      return <>
        <ExtraField label="강화 비용" type="number" value={extra.price} onChange={(value) => set("price", value)} />
        <ExtraField label="통화 종류" value={extra.currency} onChange={(value) => set("currency", value)} />
        <ExtraField label="성공 확률 (%)" type="number" value={extra.successRate} onChange={(value) => set("successRate", Math.max(0, Math.min(100, Number(value))))} />
        <ExtraField label="강화 단계" type="number" value={extra.upgradeLevel} onChange={(value) => set("upgradeLevel", value)} />
      </>;
    case "menu":
      return <ExtraField label="연결 페이지 ID" value={extra.destinationPage} onChange={(value) => set("destinationPage", value)} />;
    case "storage":
      return <ExtraField label="저장 페이지" value={extra.storagePage} onChange={(value) => set("storagePage", value)} />;
    default:
      return null;
  }
}

function InspectorPanelComponent({
  document,
  slot,
  textElement,
  designObject,
  itemTextures,
  itemLabels,
  itemRenderNotes,
  onDocumentChange,
  onPlayerInventoryToggle,
  onSlotChange,
  onSlotDuplicate,
  onSlotIndexChange,
  onTextChange,
  onTextDelete,
  onDesignObjectChange,
  onDesignObjectDelete,
  onFontImport,
  onFontRemove
}: InspectorPanelProps) {
  const fontInputRef = useRef<HTMLInputElement>(null);
  const fontOptions = getGuiFontOptions(document.customFonts ?? []);
  const [activeTab, setActiveTab] = useState<"basic" | "actions" | "advanced">("basic");
  const [settingsSearch, setSettingsSearch] = useState("");

  // Deterministic search index: results and visibility are both derived from this list.
  const normalizedSettingsSearch = settingsSearch.trim().toLocaleLowerCase();
  const slotSearchDefinitions = [
    { id: "slot-placement", tab: "basic", keywords: "슬롯 위치 수량 아이템 개수 추가 배치 슬롯 우선순위 x 좌표 y 좌표 slot position amount quantity priority" },
    { id: "item-identity", tab: "basic", keywords: "아이템 종류 material 이름 표시 이름 설명 lore item material name display name description nbt 태그 광원 방어구 장식 배너 방패 rgb 모델 희귀도 custommodeldata" },
    { id: "special-attributes", tab: "basic", keywords: "특수 아이템 속성 nbt 태그 광원 밝기 armor trim 방어구 장식 banner shield 배너 방패 rgb 색상 item model rarity custom model data" },
    { id: "durability", tab: "basic", keywords: "내구도 손상도 damage 파괴 불가 unbreakable durability" },
    { id: "tooltip-info", tab: "basic", keywords: "마우스를 올렸을 때 보이는 정보 툴팁 lore 설명 표시 이름 lore 표시 방식 동적 아이템 수량 플레이스홀더 자동 갱신 tooltip description lore append mode" },
    { id: "effects", tab: "basic", keywords: "효과 인챈트 물약 포션 반짝임 enchantment potion effect glint" },
    { id: "tooltip-flags", tab: "basic", keywords: "툴팁에서 숨길 정보 아이템 툴팁 정보 hide tooltip flags hide attributes enchants dye armor trim" },
    { id: "click-actions", tab: "actions", keywords: "클릭했을 때 클릭 방식 동작 좌클릭 우클릭 쉬프트 가운데 클릭 권한 실행 조건 명령어 메시지 player console command open gui permission requirement action" },
    { id: "visibility", tab: "advanced", keywords: "권한 표시 조건 누구에게 보여줄까요 permission view requirement placeholder money item experience exp 아이템 보유 권한 플레이어 상태" },
    { id: "alternate-items", tab: "advanced", keywords: "조건에 따라 다른 아이템 대체 아이템 alternate items variant 아이템 모양 동작" },
    {
      id: "project-specific",
      tab: "advanced",
      keywords: document.kind === "shop"
        ? "상점 구매 가격 판매 가격 통화 종류 price buy sell currency"
        : document.kind === "upgrade"
          ? "강화 비용 가격 통화 성공 확률 강화 단계 price upgrade cost currency success rate level"
          : document.kind === "collection"
            ? "도감 항목 id 도감 카테고리 collection key category"
            : document.kind === "quest"
              ? "퀘스트 id 진행도 표시 보상 quest progress reward"
              : document.kind === "crafting"
                ? "제작 필요 재료 결과 수량 recipe result amount"
                : document.kind === "storage"
                  ? "저장 페이지 storage page"
                  : document.kind === "menu"
                    ? "연결 페이지 destination page"
                    : "목표 수치 보상 achievement target reward"
    },
    { id: "tooltip-style", tab: "advanced", keywords: "리소스팩 툴팁 외형 툴팁 스타일 resource pack tooltip style" }
  ] as const;
  const documentSearchDefinitions = [
    { id: "document-basic", tab: "basic", keywords: "GUI 전체 설정 메뉴 이름 프로젝트 이름 제목 창 제목 기본 정보 열기 권한 title menu name project permission" },
    { id: "document-open-requirements", tab: "basic", keywords: "GUI 열기 조건 메뉴 열기 아이템 보유 아이템 수량 필요 아이템 재료 돈 금액 경험치 레벨 권한 플레이스홀더 위치 world item has item money amount exp level permission placeholder requirement" },
    { id: "document-outcomes", tab: "basic", keywords: "조건 통과 실패 성공 실패 안내 메시지 실행 명령어 success deny commands minimum requirements" },
    { id: "document-arguments", tab: "basic", keywords: "메뉴 명령어 입력값 인수 별칭 arguments argument regex 정규식 길이 숫자 허용 값 자료형" },
    { id: "document-layout", tab: "basic", keywords: "화면 모양 제목 글꼴 인벤토리 크기 행 수 열기 닫기 사운드 open close font size rows layout" }
  ] as const;
  const inspectorSearchDefinitions = slot
    ? slotSearchDefinitions
    : !designObject && !textElement
      ? documentSearchDefinitions
      : [];
  const matchedSearchGroupIds = new Set<string>(
    normalizedSettingsSearch
      ? inspectorSearchDefinitions
          .filter((entry) => `${entry.id} ${entry.keywords}`.toLocaleLowerCase().includes(normalizedSettingsSearch))
          .map((entry) => entry.id)
      : []
  );
  const settingsSearchTabCounts = {
    basic: inspectorSearchDefinitions.filter((entry) => entry.tab === "basic" && matchedSearchGroupIds.has(entry.id)).length,
    actions: inspectorSearchDefinitions.filter((entry) => entry.tab === "actions" && matchedSearchGroupIds.has(entry.id)).length,
    advanced: inspectorSearchDefinitions.filter((entry) => entry.tab === "advanced" && matchedSearchGroupIds.has(entry.id)).length
  };
  const settingsSearchCount = normalizedSettingsSearch ? matchedSearchGroupIds.size : null;
  const isSearchGroupVisible = (id: string) => !normalizedSettingsSearch || [...matchedSearchGroupIds].some((matchedId) => matchedId === id);

  // When the user selects another item, always open its Basic Info tab first.
  useEffect(() => {
    if (slot) setActiveTab("basic");
  }, [slot?.id]);

  useEffect(() => {
    if (!slot || !normalizedSettingsSearch) return;
    if (settingsSearchTabCounts[activeTab] > 0) return;
    const nextTab = (["basic", "actions", "advanced"] as const).find((tab) => settingsSearchTabCounts[tab] > 0);
    if (nextTab) setActiveTab(nextTab);
  }, [normalizedSettingsSearch, activeTab, slot?.id, document.kind, settingsSearchTabCounts.basic, settingsSearchTabCounts.actions, settingsSearchTabCounts.advanced]);
  const updateExtra = (extra: SlotExtra) => onSlotChange({ extra });
  const otherButtonSlotIndices = new Set<number>(document.designObjects.flatMap((object) =>
    object.kind === "button" && object.id !== designObject?.id ? object.slotIndices : []
  ));
  const occupiedItemSlotIndices = new Set(document.slots.map((item) => item.slotIndex));

  return (
    <aside className="inspector-panel">
      <div className="panel-title-row">
        <strong>속성 편집</strong>
        <span>{slot ? `슬롯 ${slot.slotIndex}` : textElement ? "텍스트 객체" : designObject ? designObject.name : "GUI 문서"}</span>
      </div>
      <details className="inspector-font-library">
        <summary>글꼴 라이브러리 · {document.customFonts.length}개</summary>
        <div className="font-library-body">
          <input
            ref={fontInputRef}
            className="hidden-file-input"
            type="file"
            accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
            onChange={(event) => { onFontImport(event.target.files?.[0]); event.currentTarget.value = ""; }}
          />
          <button type="button" className="toolbar-button block" onClick={() => fontInputRef.current?.click()}>
            ＋ 다운로드한 글꼴 추가
          </button>
          {document.customFonts.length > 0 ? (
            <div className="font-library-list">
              {document.customFonts.map((font) => (
                <div className="font-library-item" key={font.id}>
                  <div className="font-library-copy">
                    <strong style={{ fontFamily: `"${getCustomFontFamilyName(font.id)}", sans-serif` }}>{font.name}</strong>
                    <span>{font.fileName} · {(font.sizeBytes / 1024).toFixed(0)} KB</span>
                  </div>
                  <button type="button" title={`${font.name} 삭제`} onClick={() => onFontRemove(font.id)}>삭제</button>
                </div>
              ))}
            </div>
          ) : <p className="font-library-empty">TTF / OTF / WOFF / WOFF2 파일을 추가하면 이 프로젝트에서 사용할 수 있습니다.</p>}
          <p className="font-library-note">글꼴 파일은 JSON 프로젝트에 포함되므로 다른 PC에서 열어도 글꼴 데이터가 유지됩니다. 글꼴의 재배포·포함 허용 여부는 해당 글꼴 라이선스를 확인하세요.</p>
        </div>
      </details>

      <div className="inspector-search">
        <label htmlFor="inspector-settings-search">속성 설정 검색</label>
        <div className="inspector-search-control">
          <input
            id="inspector-settings-search"
            type="search"
            value={settingsSearch}
            onChange={(event) => setSettingsSearch(event.target.value)}
            placeholder="예: 가격, Lore, 권한, CustomModelData"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            disabled={!settingsSearch}
            onClick={() => setSettingsSearch("")}
            aria-label="검색어 지우기"
          >
            지우기
          </button>
        </div>
        {settingsSearch.trim() ? (
          <div className="inspector-search-results">
            <p>
              {settingsSearchCount === 0
                ? slot && document.kind === "collection" && /가격|price|구매|판매/i.test(settingsSearch)
                  ? "아이템 도감 유형에는 가격 설정이 없습니다. 가격은 상점 또는 강화 GUI에서 사용할 수 있습니다."
                  : "일치하는 설정을 찾지 못했습니다. 현재 GUI 종류에서 지원하지 않는 설정일 수 있습니다."
                : `전체 ${settingsSearchCount ?? 0}곳에서 검색 결과를 찾았습니다.`}
            </p>
            {slot && settingsSearchCount !== 0 && (
              <div className="inspector-search-tab-links">
                {([
                  ["basic", "아이템 설정"],
                  ["actions", "클릭 동작"],
                  ["advanced", "표시 조건"]
                ] as const).map(([tab, label]) => settingsSearchTabCounts[tab] > 0 ? (
                  <button
                    key={tab}
                    type="button"
                    className={activeTab === tab ? "active" : ""}
                    onClick={() => setActiveTab(tab)}
                  >
                    {label} · {settingsSearchTabCounts[tab]}
                  </button>
                ) : null)}
              </div>
            )}
          </div>
        ) : (
          <p>설정 이름, 설명, 영문 키워드로 모든 탭을 검색할 수 있습니다.</p>
        )}
      </div>

      {designObject && !slot && !textElement ? (
        <div className="inspector-scroll">
            <PlaceholderUpdateIntervalSettings
              value={document.updateInterval ?? 10}
              onChange={(value) => onDocumentChange({ updateInterval: value })}
            />
          <div className="inspector-object-heading">
            <div className="inspector-object-icon">{designObject.kind === "header" ? "H" : designObject.kind === "merged-field" ? "MF" : designObject.kind === "button" ? "B" : "IMG"}</div>
            <div className="inspector-object-copy"><strong>{designObject.name}</strong><span>{designObject.kind} · {Math.round(designObject.width)} × {Math.round(designObject.height)}px</span></div>
          </div>
          <div className="inspector-section">
            <h3>객체 기본 정보</h3>
            <Field label="객체 이름"><input value={designObject.name} onChange={(event) => onDesignObjectChange({ name: event.target.value } as Partial<GuiDesignObject>)} /></Field>
            <div className="field-grid two-columns">
              <Field label="X 좌표(px)"><input type="number" min={0} max={256} value={designObject.x} onChange={(event) => onDesignObjectChange({ x: Math.max(0, Math.min(256 - designObject.width, Number(event.target.value) || 0)) } as Partial<GuiDesignObject>)} /></Field>
              <Field label="Y 좌표(px)"><input type="number" min={0} max={256} value={designObject.y} onChange={(event) => onDesignObjectChange({ y: Math.max(0, Math.min(256 - designObject.height, Number(event.target.value) || 0)) } as Partial<GuiDesignObject>)} /></Field>
              <Field label="너비(px)"><input type="number" min={8} max={256} value={designObject.width} onChange={(event) => onDesignObjectChange({ width: Math.max(8, Math.min(256 - designObject.x, Number(event.target.value) || 8)) } as Partial<GuiDesignObject>)} /></Field>
              <Field label="높이(px)"><input type="number" min={8} max={256} value={designObject.height} onChange={(event) => onDesignObjectChange({ height: Math.max(8, Math.min(256 - designObject.y, Number(event.target.value) || 8)) } as Partial<GuiDesignObject>)} /></Field>
            </div>
            <label className="inspector-checkbox"><input type="checkbox" checked={designObject.visible} onChange={(event) => onDesignObjectChange({ visible: event.target.checked } as Partial<GuiDesignObject>)} /> 캔버스에 표시</label>
            <label className="inspector-checkbox"><input type="checkbox" checked={designObject.locked} onChange={(event) => onDesignObjectChange({ locked: event.target.checked } as Partial<GuiDesignObject>)} /> 위치 잠금</label>
            <div className="read-only-size">캔버스 객체는 오른쪽 아래 모서리를 드래그해 크기를 조절하거나 숫자로 정확히 입력할 수 있습니다.</div>
          </div>
          {designObject.kind === "header" && (
            <div className="inspector-section">
              <h3>헤더 디자인</h3>
              <Field label="제목 텍스트"><input value={designObject.text} onChange={(event) => onDesignObjectChange({ text: event.target.value })} /></Field>
              <div className="field-grid two-columns">
                <Field label="배경색"><input type="color" value={designObject.backgroundColor} onChange={(event) => onDesignObjectChange({ backgroundColor: event.target.value })} /></Field>
                <Field label="테두리 색상"><input type="color" value={designObject.borderColor} onChange={(event) => onDesignObjectChange({ borderColor: event.target.value })} /></Field>
                <Field label="글자 색상"><input type="color" value={designObject.textColor} onChange={(event) => onDesignObjectChange({ textColor: event.target.value })} /></Field>
                <Field label="글자 크기"><input type="number" min={6} max={32} value={designObject.fontSize} onChange={(event) => onDesignObjectChange({ fontSize: Math.max(6, Math.min(32, Number(event.target.value) || 9)) })} /></Field>
              </div>
              <Field label="글꼴"><select value={designObject.fontFamily} onChange={(event) => onDesignObjectChange({ fontFamily: event.target.value as GuiFontFamily })}>{fontOptions.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}</select></Field>
              <FontLivePreview family={designObject.fontFamily} color={designObject.textColor} bold={designObject.bold} shadow={designObject.shadow} customFonts={document.customFonts} />
              <Field label="가로 정렬"><select value={designObject.align} onChange={(event) => onDesignObjectChange({ align: event.target.value as typeof designObject.align })}><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option></select></Field>
              <Field label="세로 정렬"><select value={designObject.verticalAlign} onChange={(event) => onDesignObjectChange({ verticalAlign: event.target.value as GuiVerticalAlign })}><option value="top">위쪽</option><option value="middle">가운데</option><option value="bottom">아래쪽</option></select></Field>
              <label className="inspector-checkbox"><input type="checkbox" checked={designObject.bold} onChange={(event) => onDesignObjectChange({ bold: event.target.checked })} /> 굵게</label>
              <label className="inspector-checkbox"><input type="checkbox" checked={designObject.shadow} onChange={(event) => onDesignObjectChange({ shadow: event.target.checked })} /> 그림자</label>
            </div>
          )}
          {designObject.kind === "merged-field" && (
            <div className="inspector-section">
              <h3>병합 영역 디자인</h3>
              <Field label="영역 이름"><input value={designObject.label} onChange={(event) => onDesignObjectChange({ label: event.target.value })} /></Field>
              <div className="field-grid two-columns">
                <Field label="배경색"><input type="color" value={designObject.backgroundColor} onChange={(event) => onDesignObjectChange({ backgroundColor: event.target.value })} /></Field>
                <Field label="테두리 색상"><input type="color" value={designObject.borderColor} onChange={(event) => onDesignObjectChange({ borderColor: event.target.value })} /></Field>
                <Field label="글자 색상"><input type="color" value={designObject.textColor} onChange={(event) => onDesignObjectChange({ textColor: event.target.value })} /></Field>
                <Field label="글자 크기"><input type="number" min={6} max={32} value={designObject.fontSize} onChange={(event) => onDesignObjectChange({ fontSize: Math.max(6, Math.min(32, Number(event.target.value) || 8)) })} /></Field>
              </div>
              <Field label="글꼴"><select value={designObject.fontFamily} onChange={(event) => onDesignObjectChange({ fontFamily: event.target.value as GuiFontFamily })}>{fontOptions.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}</select></Field>
              <FontLivePreview family={designObject.fontFamily} color={designObject.textColor} bold={designObject.bold} shadow={designObject.shadow} customFonts={document.customFonts} />
              <Field label="세로 정렬"><select value={designObject.verticalAlign} onChange={(event) => onDesignObjectChange({ verticalAlign: event.target.value as GuiVerticalAlign })}><option value="top">위쪽</option><option value="middle">가운데</option><option value="bottom">아래쪽</option></select></Field>
              <label className="inspector-checkbox"><input type="checkbox" checked={designObject.bold} onChange={(event) => onDesignObjectChange({ bold: event.target.checked })} /> 굵게</label>
              <label className="inspector-checkbox"><input type="checkbox" checked={designObject.shadow} onChange={(event) => onDesignObjectChange({ shadow: event.target.checked })} /> 그림자</label>
              <Field label={`영역 불투명도 ${Math.round(designObject.opacity * 100)}%`}><input type="range" min={5} max={100} value={Math.round(designObject.opacity * 100)} onChange={(event) => onDesignObjectChange({ opacity: Number(event.target.value) / 100 })} /></Field>
              <div className="inspector-tip">연결된 인벤토리 슬롯: {designObject.slotIndices.length ? designObject.slotIndices.join(", ") : "없음"}. 병합 영역은 시각 객체이며 슬롯 번호 자체를 합치거나 제거하지 않습니다.</div>
            </div>
          )}
          {designObject.kind === "button" && (
            <>
              <div className="inspector-section">
                <h3>버튼 디자인</h3>
                <Field label="버튼 외형"><select value={designObject.buttonStyle} onChange={(event) => onDesignObjectChange({ buttonStyle: event.target.value as typeof designObject.buttonStyle })}><option value="minecraft">Minecraft 기본 입체형</option><option value="flat">평면형</option><option value="outline">테두리형</option></select></Field>
                <Field label="미리보기 상태"><select value={designObject.visualState} onChange={(event) => onDesignObjectChange({ visualState: event.target.value as typeof designObject.visualState })}><option value="normal">일반</option><option value="disabled">비활성 표시</option></select></Field>
                <div className="inspector-tip">비활성 상태로 설정하면 DeluxeMenus YAML 내보내기에서 이 버튼의 클릭 동작을 차단합니다. 연결된 슬롯 자체에 별도 클릭 동작이 있으면 슬롯 동작이 우선 유지됩니다. 버튼 외형은 별도 리소스팩 작업이 필요합니다.</div>
                <Field label="버튼 텍스트"><input value={designObject.label} onChange={(event) => onDesignObjectChange({ label: event.target.value })} /></Field>
                <div className="field-grid two-columns">
                  <Field label="배경색"><input type="color" value={designObject.backgroundColor} onChange={(event) => onDesignObjectChange({ backgroundColor: event.target.value })} /></Field>
                  <Field label="테두리 색상"><input type="color" value={designObject.borderColor} onChange={(event) => onDesignObjectChange({ borderColor: event.target.value })} /></Field>
                  <Field label="글자 색상"><input type="color" value={designObject.textColor} onChange={(event) => onDesignObjectChange({ textColor: event.target.value })} /></Field>
                  <Field label="글자 크기"><input type="number" min={6} max={32} value={designObject.fontSize} onChange={(event) => onDesignObjectChange({ fontSize: Math.max(6, Math.min(32, Number(event.target.value) || 9)) })} /></Field>
                </div>
                <Field label="글꼴"><select value={designObject.fontFamily} onChange={(event) => onDesignObjectChange({ fontFamily: event.target.value as GuiFontFamily })}>{fontOptions.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}</select></Field>
              <FontLivePreview family={designObject.fontFamily} color={designObject.textColor} bold={designObject.bold} shadow={designObject.shadow} customFonts={document.customFonts} />
                <Field label="가로 정렬"><select value={designObject.align} onChange={(event) => onDesignObjectChange({ align: event.target.value as typeof designObject.align })}><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option></select></Field>
                <Field label="세로 정렬"><select value={designObject.verticalAlign} onChange={(event) => onDesignObjectChange({ verticalAlign: event.target.value as GuiVerticalAlign })}><option value="top">위쪽</option><option value="middle">가운데</option><option value="bottom">아래쪽</option></select></Field>
                <label className="inspector-checkbox"><input type="checkbox" checked={designObject.bold} onChange={(event) => onDesignObjectChange({ bold: event.target.checked })} /> 굵게</label>
                <label className="inspector-checkbox"><input type="checkbox" checked={designObject.shadow} onChange={(event) => onDesignObjectChange({ shadow: event.target.checked })} /> 그림자</label>
                <div className="inspector-tip">연결된 슬롯: {designObject.slotIndices.length ? designObject.slotIndices.join(", ") : "슬롯 위에서 생성되지 않음"}</div>
              </div>
              <div className="inspector-section">
                <h3>클릭 슬롯 연결</h3>
                <div className="inspector-tip">아래 슬롯 선택은 버튼의 시각 디자인 위치·크기와 독립적으로 저장됩니다. 버튼 그림을 옮기거나 크기를 바꿔도 클릭 연결은 자동으로 이동하지 않습니다.</div>
                <div className="button-slot-map" role="group" aria-label="버튼 클릭 슬롯 선택">
                  {Array.from({ length: Math.max(1, Math.min(6, document.rows)) * 9 }, (_, slotIndex) => {
                    const linked = designObject.slotIndices.includes(slotIndex);
                    const assignedToOtherButton = otherButtonSlotIndices.has(slotIndex);
                    return (
                      <button key={slotIndex} type="button" className={`button-slot-cell${linked ? " is-linked" : ""}${assignedToOtherButton ? " is-owned" : ""}`} aria-pressed={linked} disabled={assignedToOtherButton && !linked}
                        title={assignedToOtherButton ? "다른 버튼에 이미 연결된 슬롯입니다." : occupiedItemSlotIndices.has(slotIndex) ? "슬롯 " + slotIndex + " · 아이템 슬롯과 겹칩니다." : "슬롯 " + slotIndex + " 연결"}
                        onClick={() => {
                          const next = linked ? designObject.slotIndices.filter((index) => index !== slotIndex) : [...designObject.slotIndices, slotIndex].sort((a, b) => a - b);
                          onDesignObjectChange({ slotIndices: next });
                        }}>
                        {slotIndex}
                      </button>
                    );
                  })}
                </div>
                <div className="button-slot-summary"><span>연결된 클릭 슬롯: <strong>{designObject.slotIndices.length}개</strong></span><button type="button" disabled={designObject.slotIndices.length === 0} onClick={() => onDesignObjectChange({ slotIndices: [] })}>전체 해제</button></div>
                {designObject.slotIndices.some((index) => index >= document.rows * 9) && <div className="inspector-warning">현재 GUI 행 수 밖의 슬롯 연결이 있습니다. <button type="button" onClick={() => onDesignObjectChange({ slotIndices: designObject.slotIndices.filter((index) => index < document.rows * 9) })}>범위 밖 연결 정리</button></div>}
                {designObject.slotIndices.some((index) => occupiedItemSlotIndices.has(index)) && <div className="inspector-warning">아이템 슬롯과 버튼 클릭 연결이 겹칩니다. 두 객체에 서로 다른 액션을 설정하면 실제 플러그인에서 충돌할 수 있습니다.</div>}
                {designObject.slotIndices.some((index) => otherButtonSlotIndices.has(index)) && <div className="inspector-warning">다른 버튼과 중복 연결된 슬롯이 있습니다. 중복 연결 중 하나를 해제해 주세요.</div>}
              </div>
              <div className="inspector-section">
                <h3>버튼 클릭 액션</h3>
                <p className="inspector-section-description">버튼 자체의 클릭 동작과 권한·실행 조건을 설정합니다. 이 설정은 버튼에 연결한 슬롯으로 함께 내보냅니다. 슬롯 조건과 버튼 조건을 모두 사용하는 경우 두 그룹 모두 '모든 조건 만족'으로 설정해야 하며, 일부 통과 설정이 섞이면 정확한 변환이 불가능해 해당 클릭 동작을 제외하고 경고합니다.</p>
                <ClickActionFields
                  leftType={designObject.leftClickActionType ?? designObject.actionType}
                  leftValue={designObject.leftClickActionValue ?? designObject.actionValue}
                  rightType={designObject.rightClickActionType ?? "none"}
                  rightValue={designObject.rightClickActionValue ?? ""}
                  shiftLeftType={designObject.shiftLeftClickActionType ?? "none"}
                  shiftLeftValue={designObject.shiftLeftClickActionValue ?? ""}
                  shiftRightType={designObject.shiftRightClickActionType ?? "none"}
                  shiftRightValue={designObject.shiftRightClickActionValue ?? ""}
                  middleType={designObject.middleClickActionType ?? "none"}
                  middleValue={designObject.middleClickActionValue ?? ""}
                  showClickPermission
                  leftPermission={designObject.leftClickPermission ?? ""}
                  rightPermission={designObject.rightClickPermission ?? ""}
                  shiftLeftPermission={designObject.shiftLeftClickPermission ?? ""}
                  shiftRightPermission={designObject.shiftRightClickPermission ?? ""}
                  middlePermission={designObject.middleClickPermission ?? ""}
                  clickRequirements={designObject.clickRequirements ?? {}}
                  clickRequirementMinimums={designObject.clickRequirementMinimums ?? {}}
                  onPermissionChange={(side, value) => onDesignObjectChange(
                    side === "left"
                      ? { leftClickPermission: value }
                      : side === "right"
                        ? { rightClickPermission: value }
                        : side === "shiftLeft"
                          ? { shiftLeftClickPermission: value }
                          : side === "shiftRight"
                            ? { shiftRightClickPermission: value }
                            : { middleClickPermission: value }
                  )}
                  onRequirementChange={(side, requirements) => {
                    const next = { ...(designObject.clickRequirements ?? {}) };
                    if (requirements.length > 0) next[side] = requirements;
                    else delete next[side];
                    onDesignObjectChange({ clickRequirements: next });
                  }}
                  onRequirementMinimumChange={(side, minimum) => {
                    const next = { ...(designObject.clickRequirementMinimums ?? {}) };
                    if (minimum > 0) next[side] = minimum;
                    else delete next[side];
                    onDesignObjectChange({ clickRequirementMinimums: next });
                  }}
                  onChange={(side, patch) => onDesignObjectChange(side === "left"
                    ? { leftClickActionType: patch.type, leftClickActionValue: patch.value }
                    : side === "right"
                      ? { rightClickActionType: patch.type, rightClickActionValue: patch.value }
                      : side === "shiftLeft"
                        ? { shiftLeftClickActionType: patch.type, shiftLeftClickActionValue: patch.value }
                        : side === "shiftRight"
                          ? { shiftRightClickActionType: patch.type, shiftRightClickActionValue: patch.value }
                          : { middleClickActionType: patch.type, middleClickActionValue: patch.value })}
                />
                {(designObject.leftClickActionType ?? designObject.actionType) !== "none" && designObject.slotIndices.length === 0 && <div className="inspector-warning">액션이 설정되어 있지만 연결된 클릭 슬롯이 없습니다. 위의 클릭 슬롯 연결에서 하나 이상 선택해 주세요.</div>}
              </div>
            </>
          )}
          {designObject.kind === "image" && (
            <div className="inspector-section">
              <h3>이미지 에셋</h3>
              <Field label="파일 이름"><input value={designObject.fileName} readOnly /></Field>
              <Field label={`불투명도 ${Math.round(designObject.opacity * 100)}%`}><input type="range" min={0} max={100} value={Math.round(designObject.opacity * 100)} onChange={(event) => onDesignObjectChange({ opacity: Number(event.target.value) / 100 })} /></Field>
              <div className="inspector-tip">이미지 데이터는 프로젝트 JSON에 함께 포함됩니다. 투명 PNG는 투명도를 유지하며 확대할 때 픽셀 보간을 사용하지 않습니다.</div>
            </div>
          )}
          <div className="inspector-section"><button className="toolbar-button danger block" onClick={onDesignObjectDelete}>디자인 객체 삭제</button></div>
        </div>
      ) : textElement && !slot ? (
        <div className="inspector-scroll">
            <PlaceholderUpdateIntervalSettings
              value={document.updateInterval ?? 10}
              onChange={(value) => onDocumentChange({ updateInterval: value })}
            />
          <div className="inspector-section">
            <h3>텍스트 내용</h3>
            <Field label="표시할 텍스트 (한글 / English)">
              <textarea rows={5} value={textElement.text} onChange={(event) => onTextChange({ text: event.target.value })} placeholder="예: 강화 성공률 75%" />
            </Field>
            <div className="inspector-tip">한글 글리프를 지원하는 Windows 글꼴 fallback을 사용하고 Minecraft 색상 코드(&amp;a, &amp;f 등)를 미리보기에서 해석합니다. 줄바꿈은 선택한 글꼴의 실제 글자 폭을 측정해 처리하며, 텍스트가 영역을 넘으면 캔버스에 빨간 경고 표시가 나옵니다. 실제 게임의 한글 표시에는 대상 클라이언트에서 지원되는 리소스팩 글꼴도 필요할 수 있습니다.</div>
          </div>
          <div className="inspector-section">
            <h3>텍스트 레이어</h3>
            <Field label="레이어 이름"><input value={textElement.name} onChange={(event) => onTextChange({ name: event.target.value })} /></Field>
            <label className="inspector-checkbox"><input type="checkbox" checked={textElement.visible} onChange={(event) => onTextChange({ visible: event.target.checked })} /> 캔버스에 표시</label>
            <label className="inspector-checkbox"><input type="checkbox" checked={textElement.locked} onChange={(event) => onTextChange({ locked: event.target.checked })} /> 위치 잠금</label>
          </div>
          <div className="inspector-section">
            <h3>텍스트 배치</h3>
            <div className="field-grid two-columns">
              <Field label="X 좌표(px)"><input type="number" min={0} max={256} value={textElement.x} onChange={(event) => onTextChange({ x: Math.max(0, Math.min(256, Number(event.target.value) || 0)) })} /></Field>
              <Field label="Y 좌표(px)"><input type="number" min={0} max={256} value={textElement.y} onChange={(event) => onTextChange({ y: Math.max(0, Math.min(256, Number(event.target.value) || 0)) })} /></Field>
              <Field label="너비(px)">
                <input
                  type="number"
                  min={textElement.fontSize}
                  max={256}
                  value={textElement.width}
                  onChange={(event) => {
                    const minimum = textElement.fontSize;
                    const value = Number(event.target.value) || minimum;
                    onTextChange({ width: Math.max(minimum, Math.min(256, value)) });
                  }}
                />
              </Field>
              <Field label="높이(px)">
                <input
                  type="number"
                  min={Math.ceil(textElement.fontSize * 1.35)}
                  max={256}
                  value={textElement.height}
                  onChange={(event) => {
                    const minimum = Math.ceil(textElement.fontSize * 1.35);
                    const value = Number(event.target.value) || minimum;
                    onTextChange({ height: Math.max(minimum, Math.min(256, value)) });
                  }}
                />
              </Field>
            </div>
          </div>
          <div className="inspector-section">
            <h3>글꼴 및 표시</h3>
            <div className="field-grid two-columns">
              <Field label="글자 크기(px)"><input type="number" min={6} max={32} value={textElement.fontSize} onChange={(event) => onTextChange({ fontSize: Math.max(6, Math.min(32, Number(event.target.value) || 9)) })} /></Field>
              <Field label="글자 색상"><input type="color" value={textElement.color} onChange={(event) => onTextChange({ color: event.target.value })} /></Field>
            </div>
            <Field label="글꼴">
              <select value={textElement.fontFamily} onChange={(event) => onTextChange({ fontFamily: event.target.value as GuiFontFamily })}>
                {fontOptions.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}
              </select>
            </Field>
            <div className="field-grid two-columns">
              <Field label="가로 정렬">
                <select value={textElement.align} onChange={(event) => onTextChange({ align: event.target.value as GuiTextElement["align"] })}>
                  <option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option>
                </select>
              </Field>
              <Field label="세로 정렬">
                <select value={textElement.verticalAlign} onChange={(event) => onTextChange({ verticalAlign: event.target.value as GuiVerticalAlign })}>
                  <option value="top">위쪽</option><option value="middle">가운데</option><option value="bottom">아래쪽</option>
                </select>
              </Field>
            </div>
            <label className="inspector-checkbox"><input type="checkbox" checked={textElement.bold} onChange={(event) => onTextChange({ bold: event.target.checked })} /> 굵게</label>
            <label className="inspector-checkbox"><input type="checkbox" checked={textElement.shadow} onChange={(event) => onTextChange({ shadow: event.target.checked })} /> 그림자</label>
            <FontLivePreview family={textElement.fontFamily} color={textElement.color} bold={textElement.bold} shadow={textElement.shadow} customFonts={document.customFonts} />
            <div className="font-fallback-note">글자는 아이템 픽셀 캔버스와 분리된 4배 해상도 레이어에서 부드럽게 렌더링합니다. 맑은 고딕을 기본 추천합니다. 'Minecraft 스타일'은 시스템에 해당 글꼴이 없으면 대체 글꼴을 사용하며, 실제 게임과 동일한 기본 비트맵 폰트 및 한글 글리프 출력은 추후 리소스팩 폰트 내보내기 단계에서 검증합니다.</div>
          </div>
          <div className="inspector-section"><button className="toolbar-button danger block" onClick={onTextDelete}>텍스트 삭제</button></div>
        </div>
      ) : slot ? (
        <>
          <div className="inspector-object-heading">
            <div className="inspector-object-icon">
              {itemTextures[slot.material]?.length
                ? itemTextures[slot.material].map((layer, index) => <img key={`${slot.material}-${index}`} src={layer} alt={index === 0 ? slot.material : ""} />)
                : <span>?</span>}
            </div>
            <div className="inspector-object-copy">
              <strong>{slot.displayName || itemLabels[slot.material] || slot.material.replace("minecraft:", "")}</strong>
              <span>{slot.material} · 인벤토리 슬롯 {slot.slotIndex}</span>
            </div>
          </div>
          <div className="inspector-slot-quick-actions">
            <button type="button" className="toolbar-button" onClick={onSlotDuplicate}>이 슬롯 복제</button>
            <span>아이템 속성과 클릭 설정을 복사해 빈 슬롯에 추가합니다.</span>
          </div>
          {itemRenderNotes[slot.material] && <div className="inspector-item-note">{itemRenderNotes[slot.material]}</div>}
          <div className="inspector-tabs" role="tablist" aria-label="슬롯 속성">
            <button className={activeTab === "basic" ? "active" : ""} onClick={() => setActiveTab("basic")}>아이템 설정</button>
            <button className={activeTab === "actions" ? "active" : ""} onClick={() => setActiveTab("actions")}>클릭했을 때</button>
            <button className={activeTab === "advanced" ? "active" : ""} onClick={() => setActiveTab("advanced")}>표시 조건·추가 설정</button>
          </div>
          <div className={`inspector-scroll inspector-slot-tab inspector-slot-tab-${activeTab}`}>
            {!normalizedSettingsSearch && (
              <>
                {activeTab === "basic" ? (
                  <InspectorGuide title="아이템을 슬롯에 배치하고 모양을 정하는 곳입니다.">
                    먼저 슬롯 번호와 아이템 종류(Material)를 정하세요. 그다음 이름과 설명을 꾸미면 기본 설정은 끝납니다. 나머지 항목은 특별한 아이템을 만들 때만 사용해도 됩니다.
                  </InspectorGuide>
                ) : activeTab === "actions" ? (
                  <InspectorGuide title="클릭했을 때 실행할 일을 설정합니다.">
                    기본은 좌클릭 하나만 설정해도 됩니다. 우클릭이나 Shift 클릭은 별도의 동작이 필요할 때만 펼치세요. 각 클릭 방식 안에서 실행할 동작을 고르고 필요한 값과 조건을 입력합니다.
                  </InspectorGuide>
                ) : (
                  <InspectorGuide title="아이템을 보여줄 대상과 특별한 표시 방식을 정합니다.">
                    먼저 표시 권한과 세부 조건을 정하고, 필요하면 조건별 다른 아이템이나 현재 GUI 종류의 추가 설정을 펼치세요. 특별한 조건이 없다면 기본 설정 그대로 두면 됩니다.
                  </InspectorGuide>
                )}
                <PlaceholderUpdateIntervalSettings
                  value={document.updateInterval ?? 10}
                  onChange={(value) => onDocumentChange({ updateInterval: value })}
                />
              </>
            )}
            <div className="inspector-search-tab" data-inspector-search-tab="basic" hidden={activeTab !== "basic"}>
              <>
                <details className="inspector-accordion slot-accordion" open data-inspector-search-group="basic" data-search-keywords="슬롯 위치 수량 아이템 개수 우선순위 slot position amount quantity priority" data-search-id="slot-placement" data-search-visible={isSearchGroupVisible("slot-placement")} hidden={!isSearchGroupVisible("slot-placement")}>
                  <summary><div className="inspector-accordion-heading"><strong>1. 슬롯 위치와 수량</strong><span>아이템이 표시될 칸과 개수를 정합니다.</span></div></summary>
                  <div className="inspector-accordion-body">
                <div className="inspector-section">
                  <h3>슬롯 위치와 수량</h3>
                  <p className="inspector-section-description">게임 인벤토리의 몇 번 칸에 아이템을 놓을지 정합니다. 캔버스에서 슬롯을 드래그해도 위치를 바꿀 수 있습니다.</p>
                  <div className="field-grid two-columns">
                    <Field label="인벤토리 슬롯 번호">
                      <input type="number" min={0} max={53} value={slot.slotIndex} onChange={(event) => onSlotIndexChange(Number(event.target.value))} />
                    </Field>
                    <Field label="아이템 수량">
                      <input type="number" min={1} max={64} value={slot.amount} onChange={(event) => onSlotChange({ amount: Math.max(1, Math.min(64, Number(event.target.value) || 1)) })} />
                    </Field>
                    <Field label="X 좌표(px) · 자동">
                      <input type="number" value={slot.x} readOnly aria-readonly="true" />
                    </Field>
                    <Field label="Y 좌표(px) · 자동">
                      <input type="number" value={slot.y} readOnly aria-readonly="true" />
                    </Field>
                  </div>
                  <div className="read-only-size">표시 크기 18 × 18px · 실제 Minecraft 인벤토리 규칙에 따라 X/Y는 슬롯 번호에서 자동 계산됩니다. 캔버스에서 다른 칸으로 드래그하거나 슬롯 번호를 바꾸세요.</div>
                  <Field label="추가 배치 슬롯 (선택)">
                    <input
                      value={slot.additionalSlots ?? ""}
                      onChange={(event) => onSlotChange({ additionalSlots: event.target.value })}
                      placeholder="예: 0-8, 17"
                    />
                  </Field>
                  <div className="inspector-tip">아이템 하나를 여러 칸에 표시합니다. 현재 슬롯 번호를 기준으로 추가할 슬롯 번호나 범위를 쉼표로 구분해 입력하세요. 예: 0-8, 17. YAML 내보내기 시 GUI 크기 밖의 번호와 잘못된 형식은 제외됩니다.</div>
                  <Field label="아이템 표시 우선순위 (선택)">
                    <input
                      type="number"
                      min={0}
                      max={2147483647}
                      step={1}
                      value={slot.priority ?? ""}
                      onChange={(event) => {
                        const raw = event.target.value;
                        onSlotChange({
                          priority: raw === ""
                            ? undefined
                            : Math.max(0, Math.min(2147483647, Math.round(Number(raw) || 0)))
                        });
                      }}
                    />
                  </Field>
                  <div className="inspector-tip">같은 인벤토리 슬롯에 여러 아이템이 겹칠 때 표시 순서를 정합니다. 숫자가 작을수록 먼저 확인하며 0이 가장 높은 우선순위입니다. 값을 비워 두면 DeluxeMenus 기본 동작을 사용합니다.</div>
                </div>
                  </div>
                </details>
                <details className="inspector-accordion slot-accordion" open data-inspector-search-group="basic" data-search-keywords="아이템 이름 설명 lore item material name display name description custom model data" data-search-id="item-identity" data-search-visible={isSearchGroupVisible("item-identity")} hidden={!isSearchGroupVisible("item-identity")}>
                  <summary><div className="inspector-accordion-heading"><strong>2. 아이템 종류와 이름</strong><span>무슨 아이템인지 선택하고 게임에 표시될 이름과 설명을 꾸밉니다.</span></div></summary>
                  <div className="inspector-accordion-body">
                <div className="inspector-section">
                  <h3>아이템 종류</h3>
                  <p className="inspector-section-description">Material은 게임 아이템 종류입니다. 예를 들어 DIAMOND를 입력하면 다이아몬드가 표시됩니다. 아래의 이름과 설명으로 메뉴에서 보일 문구를 꾸밀 수 있습니다.</p>
                  <Field label="아이템 Material">
                    <input value={slot.material} placeholder="minecraft:diamond 또는 head-%player_name%" onChange={(event) => onSlotChange({ material: event.target.value })} />
                  </Field>
                  <div className="inspector-tip">바닐라 Material 외에도 DeluxeMenus 커스텀 형식을 사용할 수 있습니다. 예: head-%player_name%, head-플레이어이름, texture-텍스처ID, hdb-12345, itemsadder-namespace:name, oraxen-item_id, nexo-item_id, mmoitems-type:item_id, executableitems-item_id, placeholder-%player_item_in_hand%, main_hand, off_hand, armor_helmet, armor_chestplate, armor_leggings, armor_boots. 해당 아이템 플러그인과 DeluxeMenus 버전이 형식을 지원해야 합니다.</div>
                  <details className="inspector-accordion slot-accordion" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("special-attributes")} data-search-id="special-attributes" data-search-visible={isSearchGroupVisible("special-attributes")} hidden={!isSearchGroupVisible("special-attributes")}>
                    <summary><div className="inspector-accordion-heading"><strong>3. 특수 아이템 속성</strong><span>NBT, 광원, 방어구 장식, 배너·방패처럼 특정 아이템에만 필요한 설정입니다.</span></div></summary>
                    <div className="inspector-accordion-body">
                  <div className="inspector-section">
                    <h3>사용자 지정 NBT 태그</h3>
                    <Field label="문자열 태그 (한 줄에 하나 · 키:값)">
                      <textarea rows={2} value={(slot.nbtStrings ?? []).join("\n")} onChange={(event) => onSlotChange({ nbtStrings: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomName:Legendary"} />
                    </Field>
                    <Field label="정수 태그 (32비트 · 키:값)">
                      <textarea rows={2} value={(slot.nbtInts ?? []).join("\n")} onChange={(event) => onSlotChange({ nbtInts: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomNumber:100"} />
                    </Field>
                    <Field label="짧은 정수 태그 (키:값)">
                      <textarea rows={2} value={(slot.nbtShorts ?? []).join("\n")} onChange={(event) => onSlotChange({ nbtShorts: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomLevel:5"} />
                    </Field>
                    <Field label="바이트 태그 (키:값)">
                      <textarea rows={2} value={(slot.nbtBytes ?? []).join("\n")} onChange={(event) => onSlotChange({ nbtBytes: event.target.value.split(/\r?\n/).slice(0, 20) })} placeholder={"CustomEnabled:1"} />
                    </Field>
                    <div className="inspector-tip">각 줄에 키:값을 입력합니다. 정수는 32비트, 짧은 정수는 -32768~32767, 바이트는 -128~127 범위입니다. 항목별 최대 20개까지 설정할 수 있습니다. DeluxeMenus NBT는 Minecraft 1.21.4 이상에서 지원되지 않습니다.</div>
                  </div>
                  <div className="inspector-section">
                    <h3>광원 밝기 설정</h3>
                    <Field label="광원 밝기 (0~15 · LIGHT 전용)">
                      <input type="number" min={0} max={15} step={1} value={slot.lightLevel ?? ""} onChange={(event) => {
                        const raw = event.target.value;
                        onSlotChange({ lightLevel: raw === "" ? undefined : Math.max(0, Math.min(15, Math.round(Number(raw)))) });
                      }} />
                    </Field>
                    <div className="inspector-tip">아이템 Material을 LIGHT로 설정했을 때 사용됩니다. 0은 빛이 꺼진 상태, 15는 가장 밝은 상태입니다. 다른 Material에서는 이 값이 무시됩니다.</div>
                  </div>
                  <div className="inspector-section">
                    <h3>방어구 장식 (Armor Trim)</h3>
                    <Field label="장식 재료 (선택)">
                      <input value={slot.trimMaterial ?? ""} maxLength={128} spellCheck={false} onChange={(event) => onSlotChange({ trimMaterial: event.target.value.toLowerCase() })} placeholder="예: minecraft:quartz" />
                    </Field>
                    <Field label="장식 문양 (선택)">
                      <input value={slot.trimPattern ?? ""} maxLength={128} spellCheck={false} onChange={(event) => onSlotChange({ trimPattern: event.target.value.toLowerCase() })} placeholder="예: minecraft:silence" />
                    </Field>
                    <div className="inspector-tip">갑옷 아이템에 장식 문양을 입힙니다. 재료와 문양을 모두 입력해야 적용됩니다. 예: minecraft:quartz + minecraft:silence. Minecraft 1.19.4 이상에서 지원됩니다.</div>
                  </div>
                  <div className="inspector-section">
                    <h3>배너·방패 외형</h3>
                    <Field label="바탕색 (선택 · base_color)">
                      <select value={slot.bannerBaseColor ?? ""} onChange={(event) => onSlotChange({ bannerBaseColor: event.target.value ? event.target.value as GuiSlot["bannerBaseColor"] : undefined })}>
                        <option value="">기본값 사용</option>
                        {GUI_BANNER_DYE_COLORS.map((color) => <option key={color} value={color}>{color}</option>)}
                      </select>
                    </Field>
                    <Field label="문양 목록 (한 줄에 하나씩 · 색상;문양)">
                      <textarea rows={4} value={(slot.bannerMeta ?? []).join("\n")} onChange={(event) => onSlotChange({ bannerMeta: event.target.value.split(/\r?\n/).map((line) => line.trim().toUpperCase()).filter(Boolean).slice(0, 20) })} placeholder={"WHITE;CREEPER\nBLACK;BORDER"} />
                    </Field>
                    <div className="inspector-tip">배너와 방패에 문양을 추가합니다. 예: WHITE;CREEPER. 바탕색을 선택하면 RED;BASE처럼 banner_meta 목록에 함께 출력됩니다. 최대 20개까지 입력할 수 있습니다.</div>
                  </div>
                    </div>
                  </details>
                  <Field label="아이템 RGB 색상 (선택)">
                    <input type="color" value={slot.rgb ?? "#FFFFFF"} onChange={(event) => onSlotChange({ rgb: event.target.value.toUpperCase() })} />
                  </Field>
                  <div className="inspector-tip">물약, 효과 화살, 가죽 장비, 폭죽 별 등의 색상을 지정합니다. 기본값은 아이템 종류의 기본 색상입니다.</div>

                  <Field label="아이템 모델 키 (1.21.2+, 선택)">
                    <input
                      value={slot.itemModel ?? ""}
                      maxLength={128}
                      spellCheck={false}
                      onChange={(event) => onSlotChange({ itemModel: event.target.value })}
                      placeholder="예: mypack:diamond_icon"
                    />
                  </Field>
                  <div className="inspector-tip">리소스팩에 정의된 아이템 모델의 네임스페이스 키를 지정합니다. Minecraft 1.21.2 이상과 이를 지원하는 DeluxeMenus 버전에서 사용할 수 있습니다.</div>
                  <Field label="아이템 희귀도 (선택)">
                    <select value={slot.rarity ?? ""} onChange={(event) => onSlotChange({ rarity: event.target.value ? event.target.value as GuiSlot["rarity"] : undefined })}>
                      <option value="">기본값 사용</option>
                      <option value="COMMON">일반 (COMMON)</option>
                      <option value="UNCOMMON">고급 (UNCOMMON)</option>
                      <option value="RARE">희귀 (RARE)</option>
                      <option value="EPIC">에픽 (EPIC)</option>
                    </select>
                  </Field>
                  <div className="inspector-tip">아이템 이름의 기본 희귀도 색상을 지정합니다. 공격력·방어력 등 실제 능력치는 변경하지 않습니다.</div>
                  <Field label="기존 CustomModelData 숫자 ID (선택)">
                    <input
                      type="number"
                      min={0}
                      max={2147483647}
                      step={1}
                      value={slot.customModelData ?? ""}
                      onChange={(event) => onSlotChange({
                        customModelData: event.target.value === ""
                          ? undefined
                          : Math.max(0, Math.min(2147483647, Math.round(Number(event.target.value) || 0)))
                      })}
                      placeholder="예: 1001"
                    />
                  </Field>
                  <div className="inspector-tip">기존 숫자형 CustomModelData 모델을 사용하는 리소스팩용입니다. Minecraft 1.21.4 이상에서 새로 제작하는 리소스팩은 새 구성요소 방식을 권장합니다.</div>
                  <div className="inspector-item-enchantments">
                    <h4>최신 CustomModelData 구성요소 (1.21.4+)</h4>
                    <Field label="문자열 (strings · 한 줄에 하나씩)">
                      <textarea rows={2} value={(slot.modelDataComponent?.strings ?? []).join("\n")} onChange={(event) => onSlotChange({ modelDataComponent: { ...slot.modelDataComponent, strings: event.target.value.split(/\r?\n/).filter((line) => line.trim()).slice(0, 20) } })} placeholder={"variant_a\nvariant_b"} />
                    </Field>
                    <Field label="소수 값 (floats · 한 줄에 하나씩)">
                      <textarea rows={2} value={(slot.modelDataComponent?.floats ?? []).join("\n")} onChange={(event) => onSlotChange({ modelDataComponent: { ...slot.modelDataComponent, floats: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 20) } })} placeholder={"0.25\n1.0"} />
                    </Field>
                    <Field label="참/거짓 값 (flags · true 또는 false)">
                      <textarea rows={2} value={(slot.modelDataComponent?.flags ?? []).join("\n")} onChange={(event) => onSlotChange({ modelDataComponent: { ...slot.modelDataComponent, flags: event.target.value.split(/\r?\n/).map((line) => line.trim().toLowerCase()).filter(Boolean).slice(0, 20) } })} placeholder={"true\nfalse"} />
                    </Field>
                    <Field label="색상 값 (colors · R, G, B)">
                      <textarea rows={2} value={(slot.modelDataComponent?.colors ?? []).join("\n")} onChange={(event) => onSlotChange({ modelDataComponent: { ...slot.modelDataComponent, colors: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 20) } })} placeholder={"255, 255, 255\n0, 0, 0"} />
                    </Field>
                    <div className="inspector-tip">문자열·소수·참/거짓·RGB 색상값을 순서대로 저장합니다. 각 항목은 최대 20개까지 입력할 수 있습니다. Minecraft 1.21.4 이상에서 사용하세요.</div>
                  </div>
                    </div>
                  </div>
                  </details>
                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="basic" data-search-keywords="내구도 손상도 파괴 불가 damage durability unbreakable" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("durability")} data-search-id="durability" data-search-visible={isSearchGroupVisible("durability")} hidden={!isSearchGroupVisible("durability")}>
                    <summary><div className="inspector-accordion-heading"><strong>4. 내구도와 파괴 설정</strong><span>손상도와 파괴 불가 여부를 지정합니다.</span></div></summary>
                    <div className="inspector-accordion-body">
                  <Field label="아이템 손상도 (Damage)">
                    <input
                      type="number"
                      min={0}
                      max={2147483647}
                      step={1}
                      value={slot.damage ?? ""}
                      onChange={(event) => onSlotChange({
                        damage: event.target.value === ""
                          ? undefined
                          : Math.max(0, Math.min(2147483647, Math.round(Number(event.target.value) || 0)))
                      })}
                      placeholder="예: 100"
                    />
                  </Field>
                  <div className="inspector-tip">0은 새 아이템 상태이며 숫자가 클수록 내구도 손상이 커집니다. 검·도구·갑옷처럼 내구도가 있는 아이템에만 적용됩니다.</div>
                  <label className="inspector-checkbox">
                    <input
                      type="checkbox"
                      checked={slot.unbreakable === true}
                      onChange={(event) => onSlotChange({ unbreakable: event.target.checked })}
                    />
                    아이템 파괴 불가
                  </label>
                  <div className="inspector-tip">체크하면 아이템에 파괴 불가 속성이 적용되어 내구도 손상이 표시되지 않습니다. 툴팁 문구를 숨기려면 HIDE_UNBREAKABLE도 별도로 선택하세요.</div>
                    </div>
                  </details>
                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="basic" data-search-keywords="이름 lore 설명 툴팁 tooltip name description placeholder 자동 갱신" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("tooltip-info")} data-search-id="tooltip-info" data-search-visible={isSearchGroupVisible("tooltip-info")} hidden={!isSearchGroupVisible("tooltip-info")}>
                    <summary><div className="inspector-accordion-heading"><strong>5. 마우스를 올렸을 때 보이는 정보</strong><span>아이템 이름·설명과 툴팁 표시 여부를 정합니다.</span></div></summary>
                    <div className="inspector-accordion-body">
                  <label className="inspector-checkbox">
                    <input type="checkbox" checked={slot.hideTooltip === true} onChange={(event) => onSlotChange({ hideTooltip: event.target.checked })} />
                    아이템 툴팁 전체 숨기기 (1.20.5+)
                  </label>
                  <div className="inspector-tip">활성화하면 마우스를 올려도 이름·설명·속성 등 툴팁 전체가 표시되지 않습니다.</div>
                  <div className="inspector-section">
                    <h3>개별 툴팁 정보 숨기기 (DeluxeMenus)</h3>
                    <label className="inspector-checkbox">
                      <input type="checkbox" checked={slot.hideAttributes === true} onChange={(event) => onSlotChange({ hideAttributes: event.target.checked })} />
                      공격력·방어력 등 아이템 속성 숨기기
                    </label>
                    <label className="inspector-checkbox">
                      <input type="checkbox" checked={slot.hideEnchantments === true} onChange={(event) => onSlotChange({ hideEnchantments: event.target.checked })} />
                      인챈트 이름·레벨 숨기기
                    </label>
                    <label className="inspector-checkbox">
                      <input type="checkbox" checked={slot.hideEffects === true} onChange={(event) => onSlotChange({ hideEffects: event.target.checked })} />
                      물약·효과 정보 숨기기
                    </label>
                    <label className="inspector-checkbox">
                      <input type="checkbox" checked={slot.hideUnbreakable === true} onChange={(event) => onSlotChange({ hideUnbreakable: event.target.checked })} />
                      파괴 불가 문구 숨기기
                    </label>
                    <div className="inspector-tip">아이템 툴팁 전체를 숨기지 않고 선택한 정보만 감춥니다. 아이템 자체의 능력이나 효과는 변경하지 않습니다.</div>
                  </div>
                  <Field label="표시 이름">
                    <input value={slot.displayName} placeholder="&b다이아몬드" onChange={(event) => onSlotChange({ displayName: event.target.value })} />
                  </Field>
                  <Field label="설명 Lore (한 줄에 하나씩)">
                    <textarea rows={5} value={slot.lore.join("\n")} onChange={(event) => onSlotChange({ lore: event.target.value.split("\n") })} placeholder="&7아이템 설명을 입력하세요." />
                  </Field>
                  <Field label="Lore 표시 방식">
                    <select value={slot.loreAppendMode ?? ""} onChange={(event) => onSlotChange({ loreAppendMode: event.target.value ? event.target.value as GuiSlot["loreAppendMode"] : undefined })}>
                      <option value="">기본값 사용 (미설정)</option>
                      <option value="IGNORE">기존 Lore만 사용 (IGNORE)</option>
                      <option value="OVERRIDE">입력한 Lore로 덮어쓰기 (OVERRIDE)</option>
                      <option value="BOTTOM">기존 Lore 아래에 추가 (BOTTOM)</option>
                      <option value="TOP">기존 Lore 위에 추가 (TOP)</option>
                    </select>
                  </Field>
                  <div className="inspector-tip">ItemsAdder·MMOItems 등 자체 Lore가 있는 커스텀 아이템의 설명을 어떻게 합칠지 정합니다. 기본 선택값은 BOTTOM입니다.</div>
                  <Field label="동적 아이템 수량 Placeholder (선택)">
                    <input
                      value={slot.dynamicAmount ?? ""}
                      maxLength={256}
                      spellCheck={false}
                      onChange={(event) => onSlotChange({ dynamicAmount: event.target.value })}
                      placeholder="%player_level%"
                    />
                  </Field>
                  <div className="inspector-tip">PlaceholderAPI 플레이스홀더가 숫자로 반환될 때 아이템 개수를 동적으로 설정합니다. 예: %player_level%. 동적 수량을 입력하면 자동 갱신 옵션(update: true)과 GUI 갱신 간격이 YAML에 자동 반영됩니다. PlaceholderAPI와 해당 확장 플러그인이 필요합니다.</div>
                  <ItemTextStyleEditor displayName={slot.displayName} lore={slot.lore} onChange={onSlotChange} />
                  <label className="inspector-checkbox">
                    <input type="checkbox" checked={slot.updatePlaceholders === true} onChange={(event) => onSlotChange({ updatePlaceholders: event.target.checked, extra: { ...slot.extra, updatePlaceholders: event.target.checked } })} />
                    플레이스홀더 자동 갱신
                  </label>
                  <div className="inspector-tip">표시 이름과 Lore에 입력한 플레이스홀더 값을 메뉴 갱신 주기에 맞춰 다시 계산합니다. GUI 기본 정보에서 갱신 간격을 설정하세요. PlaceholderAPI 플레이스홀더를 사용한다면 PlaceholderAPI와 해당 확장 플러그인이 필요합니다.</div>
                    </div>
                  </details>
                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="basic" data-search-keywords="효과 인챈트 물약 포션 반짝임 enchantment potion effect glint" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("effects")} data-search-id="effects" data-search-visible={isSearchGroupVisible("effects")} hidden={!isSearchGroupVisible("effects")}>
                    <summary><div className="inspector-accordion-heading"><strong>6. 효과와 인챈트</strong><span>포션 효과, 인챈트, 반짝임을 설정합니다.</span></div></summary>
                    <div className="inspector-accordion-body">
                  <div className="inspector-item-enchantments">
                    <h4>포션 효과 설정</h4>
                    <Field label="효과 목록 (한 줄에 하나씩 · 효과명;지속시간;증폭값)">
                      <textarea rows={3} value={(slot.potionEffects ?? []).join("\n")} onChange={(event) => onSlotChange({ potionEffects: event.target.value.split("\n").map((line) => line.trim().toUpperCase()).filter(Boolean).slice(0, 10) })} placeholder={"SPEED;1200;1\nREGENERATION;600;0"} />
                    </Field>
                    <div className="inspector-tip">물약·투척용 물약·잔류형 물약·효과 화살에 적용됩니다. 지속시간은 틱(20틱 = 1초), 증폭값은 0부터 시작합니다. RGB 색상과 함께 사용하면 물약 색상도 지정할 수 있습니다.</div>
                  </div>
                  <div className="inspector-item-enchantments">
                    <h4>인챈트 설정</h4>
                    <Field label="인챈트 목록 (한 줄에 하나씩 · ENCHANTMENT;LEVEL)">
                      <textarea
                        rows={4}
                        value={(slot.enchantments ?? []).join("\n")}
                        onChange={(event) => onSlotChange({ enchantments: event.target.value.split("\n").map((line) => line.trim().toUpperCase()).filter((line) => /^[A-Z0-9_]+;[1-9][0-9]{0,2}$/.test(line)).slice(0, 16) })}
                        placeholder={"SHARPNESS;5\nUNBREAKING;3"}
                      />
                    </Field>
                    <label className="inspector-checkbox">
                      <input type="checkbox" checked={slot.enchantmentGlintOverride === true} onChange={(event) => onSlotChange({ enchantmentGlintOverride: event.target.checked })} />
                      인챈트가 없어도 반짝임 표시
                    </label>
                    <div className="inspector-tip">인챈트는 실제 아이템에 적용됩니다. 반짝임만 켜면 인챈트 효과 없이 빛나는 외형을 표시합니다. 반짝임 강제 옵션은 Minecraft 1.20.5+ 환경에서 지원됩니다.</div>
                  </div>
                    </div>
                  </details>
                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="basic" data-search-keywords="툴팁 숨기기 정보 item flags hide tooltip hide attributes enchants" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("tooltip-flags")} data-search-id="tooltip-flags" data-search-visible={isSearchGroupVisible("tooltip-flags")} hidden={!isSearchGroupVisible("tooltip-flags")}>
                    <summary><div className="inspector-accordion-heading"><strong>7. 툴팁에서 숨길 정보</strong><span>공격력, 인챈트 등 마우스를 올렸을 때 표시되는 세부 정보를 숨깁니다.</span></div></summary>
                    <div className="inspector-accordion-body">
                  <div className="inspector-item-flags">
                    <h4>아이템 툴팁 정보 숨기기</h4>
                    {GUI_ITEM_FLAGS.map((flag: GuiItemFlag) => {
                      const selected = (slot.itemFlags ?? []).includes(flag);
                      const flagLabels: Record<string, string> = {
                        HIDE_ATTRIBUTES: "공격력·방어력 등 속성 정보",
                        HIDE_ENCHANTS: "마법 부여 목록",
                        HIDE_UNBREAKABLE: "파괴 불가 정보",
                        HIDE_DESTROYS: "파괴 가능한 블록 정보",
                        HIDE_PLACED_ON: "설치 가능한 블록 정보",
                        HIDE_POTION_EFFECTS: "물약 효과 정보",
                        HIDE_DYE: "가죽 장비 염색 색상 정보",
                        HIDE_ARMOR_TRIM: "방어구 장식(Armor Trim) 정보",
                        HIDE_STORED_ENCHANTS: "보관된 인챈트 정보 (인챈트된 책)",
                        HIDE_ITEM_NAME: "아이템 이름 정보 (Minecraft 26.3+)"
                      };
                      return (
                        <label key={flag} className="inspector-checkbox">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={(event) => {
                              const current = slot.itemFlags ?? [];
                              const next = event.target.checked
                                ? [...current, flag]
                                : current.filter((entry) => entry !== flag);
                              onSlotChange({ itemFlags: [...new Set(next)] });
                            }}
                          />
                          {flagLabels[flag] ?? flag}
                        </label>
                      );
                    })}
                    <div className="inspector-tip">선택한 정보만 게임 내 아이템 툴팁에서 숨깁니다. 직접 작성한 Lore 문구는 숨겨지지 않습니다.</div>
                  </div>
                    </div>
                  </details>
              </>
            </div>

            <div className="inspector-search-tab" data-inspector-search-tab="actions" hidden={activeTab !== "actions"}>
              <div className="inspector-section" data-search-id="click-actions" data-search-visible={isSearchGroupVisible("click-actions")} hidden={!isSearchGroupVisible("click-actions")}>
                <h3>클릭 방식별 동작 설정</h3>
                <p className="inspector-section-description">아래에서 원하는 클릭 방식을 펼친 다음 동작 종류를 선택하세요. 선택한 동작에 따라 명령어·금액·메시지 등을 입력하는 칸이 나타납니다. 권한이나 추가 조건은 해당 클릭 방식 안에서 설정할 수 있습니다. 사용하지 않는 클릭 방식은 비워 두어도 됩니다.</p>
                <ClickActionFields
                  leftType={slot.leftClickActionType ?? slot.actionType}
                  leftValue={slot.leftClickActionValue ?? slot.actionValue}
                  rightType={slot.rightClickActionType ?? "none"}
                  rightValue={slot.rightClickActionValue ?? ""}
                  shiftLeftType={slot.shiftLeftClickActionType ?? "none"}
                  shiftLeftValue={slot.shiftLeftClickActionValue ?? ""}
                  shiftRightType={slot.shiftRightClickActionType ?? "none"}
                  shiftRightValue={slot.shiftRightClickActionValue ?? ""}
                  middleType={slot.middleClickActionType ?? "none"}
                  middleValue={slot.middleClickActionValue ?? ""}
                  showClickPermission
                  leftPermission={slot.leftClickPermission ?? ""}
                  rightPermission={slot.rightClickPermission ?? ""}
                  shiftLeftPermission={slot.shiftLeftClickPermission ?? ""}
                  shiftRightPermission={slot.shiftRightClickPermission ?? ""}
                  middlePermission={slot.middleClickPermission ?? ""}
                  clickRequirements={slot.clickRequirements ?? {}}
                  clickRequirementMinimums={slot.clickRequirementMinimums ?? {}}
                  onRequirementChange={(side, requirements) => {
                    const next = { ...(slot.clickRequirements ?? {}) };
                    if (requirements.length > 0) next[side] = requirements;
                    else delete next[side];
                    onSlotChange({ clickRequirements: next });
                  }}
                  onRequirementMinimumChange={(side, minimum) => {
                    const next = { ...(slot.clickRequirementMinimums ?? {}) };
                    if (minimum > 0) next[side] = minimum;
                    else delete next[side];
                    onSlotChange({ clickRequirementMinimums: next });
                  }}
                  onPermissionChange={(side, value) => onSlotChange(
                    side === "left"
                      ? { leftClickPermission: value }
                      : side === "right"
                        ? { rightClickPermission: value }
                        : side === "shiftLeft"
                          ? { shiftLeftClickPermission: value }
                          : side === "shiftRight"
                            ? { shiftRightClickPermission: value }
                            : { middleClickPermission: value }
                  )}
                  onChange={(side, patch) => onSlotChange(side === "left"
                    ? { leftClickActionType: patch.type, leftClickActionValue: patch.value }
                    : side === "right"
                      ? { rightClickActionType: patch.type, rightClickActionValue: patch.value }
                      : side === "shiftLeft"
                        ? { shiftLeftClickActionType: patch.type, shiftLeftClickActionValue: patch.value }
                        : side === "shiftRight"
                          ? { shiftRightClickActionType: patch.type, shiftRightClickActionValue: patch.value }
                          : { middleClickActionType: patch.type, middleClickActionValue: patch.value })}
                />
              </div>
            </div>

            <div className="inspector-search-tab" data-inspector-search-tab="advanced" hidden={activeTab !== "advanced"}>
                <div className="inspector-section slot-visibility-settings">
                  <h3>아이템 표시 조건과 추가 설정</h3>
                  <p className="inspector-section-description">아이템을 누구에게 보여줄지 먼저 정하고, 필요할 때만 조건별 대체 아이템이나 GUI 종류별 설정을 추가하세요. 기본 표시 상태로 충분하다면 아래 설정은 비워 두어도 됩니다.</p>

                  <details className="inspector-accordion slot-accordion" open data-inspector-search-group="advanced" data-search-keywords="권한 표시 조건 플레이스홀더 돈 아이템 경험치 permission view requirement placeholder money item exp" data-search-id="visibility" data-search-visible={isSearchGroupVisible("visibility")} hidden={!isSearchGroupVisible("visibility")}>
                    <summary>
                      <div className="inspector-accordion-heading">
                        <strong>1. 누구에게 이 아이템을 보여줄까요?</strong>
                        <span>권한 또는 플레이어 상태를 확인해 이 슬롯을 표시하거나 숨깁니다.</span>
                      </div>
                    </summary>
                    <div className="inspector-accordion-body">
                      <div className="inspector-subsection">
                        <h4>기본 권한으로 표시 제한</h4>
                        <p className="inspector-section-description">특정 권한을 가진 사람만 보이게 하거나, 반대로 권한이 없는 사람에게만 보이게 할 수 있습니다.</p>
                        <Field label="권한 확인 방식">
                          <select
                            value={slot.viewPermissionMode ?? "has"}
                            onChange={(event) => onSlotChange({ viewPermissionMode: event.target.value === "not" ? "not" : "has" })}
                          >
                            <option value="has">권한을 가진 플레이어에게 표시</option>
                            <option value="not">권한이 없는 플레이어에게 표시</option>
                          </select>
                        </Field>
                        <ExtraField
                          label="권한 노드 (선택)"
                          value={slot.viewPermission ?? slot.extra?.viewPermission}
                          onChange={(value) => {
                            const permission = String(value).trim();
                            onSlotChange({
                              viewPermission: permission,
                              extra: { ...(slot.extra ?? {}), viewPermission: permission }
                            });
                          }}
                        />
                        <div className="inspector-tip">{(slot.viewPermissionMode ?? "has") === "not" ? "입력한 권한이 없는 플레이어에게만 이 아이템을 표시합니다." : "입력한 권한을 가진 플레이어에게만 이 아이템을 표시합니다."} 예: myserver.shop.vip. 권한을 비워 두면 기본 권한 제한은 적용되지 않습니다.</div>
                      </div>

                      <div className="inspector-subsection">
                        <h4>세부 표시 조건</h4>
                        <p className="inspector-section-description">권한 외에도 돈, 아이템 보유 여부, PlaceholderAPI 값, 레벨 등 여러 조건을 조합할 수 있습니다.</p>
                        <ClickRequirementEditor
                          side="left"
                          context="view"
                          requirements={slot.viewRequirements ?? []}
                          minimumRequirements={slot.viewRequirementMinimums ?? (slot.viewRequirements?.length ?? 0)}
                          onChange={(requirements) => {
                            const previousCount = slot.viewRequirements?.length ?? 0;
                            const previousMinimum = slot.viewRequirementMinimums ?? previousCount;
                            const wasAllRequired = previousCount === 0 || previousMinimum >= previousCount;
                            const safeMinimum = requirements.length === 0
                              ? undefined
                              : wasAllRequired
                                ? requirements.length
                                : Math.max(1, Math.min(previousMinimum, requirements.length));
                            onSlotChange({ viewRequirements: requirements, viewRequirementMinimums: safeMinimum });
                          }}
                          onMinimumRequirementsChange={(minimum) => onSlotChange({ viewRequirementMinimums: minimum })}
                        />
                        <div className="inspector-tip">기본 권한 제한을 설정했다면 그 조건도 반드시 만족해야 합니다. 세부 조건 여러 개는 모두 만족하거나, 지정한 개수 이상 만족하도록 구성할 수 있습니다. DeluxeMenus의 view_requirement로 내보냅니다.</div>
                      </div>
                    </div>
                  </details>

                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="advanced" data-search-keywords="대체 아이템 다른 아이템 alternate item variant 조건별 표시" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("alternate-items")} data-search-id="alternate-items" data-search-visible={isSearchGroupVisible("alternate-items")} hidden={!isSearchGroupVisible("alternate-items")}>
                    <summary>
                      <div className="inspector-accordion-heading">
                        <strong>2. 조건에 따라 다른 아이템 보여주기</strong>
                        <span>같은 슬롯에서 플레이어 상태에 따라 아이템 모양이나 동작을 바꿉니다.</span>
                      </div>
                    </summary>
                    <div className="inspector-accordion-body">
                      <p className="inspector-section-description">예를 들어 아직 보상을 받지 않은 플레이어에게는 보상 아이콘을, 이미 받은 플레이어에게는 완료 아이콘을 표시할 때 사용합니다.</p>
                      <AlternateItemEditor
                        slot={slot}
                        onChange={(alternateItems) => onSlotChange({ alternateItems })}
                      />
                    </div>
                  </details>

                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="advanced" data-search-keywords={document.kind === "shop" ? "가격 구매 판매 통화 price buy sell currency" : document.kind === "upgrade" ? "가격 강화 비용 통화 성공 확률 price upgrade cost currency success rate" : document.kind === "collection" ? "도감 항목 도감 카테고리 collection key category" : document.kind === "quest" ? "퀘스트 진행도 보상 quest progress reward" : document.kind === "crafting" ? "제작 재료 결과 수량 recipe result amount" : document.kind === "storage" ? "저장 페이지 storage page" : document.kind === "menu" ? "연결 페이지 destination page" : "목표 수치 보상 achievement target reward"} open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("project-specific")} data-search-id="project-specific" data-search-visible={isSearchGroupVisible("project-specific")} hidden={!isSearchGroupVisible("project-specific")}>
                    <summary>
                      <div className="inspector-accordion-heading">
                        <strong>3. 이 GUI 종류에서만 쓰는 설정</strong>
                        <span>{document.kind === "shop" ? "구매·판매 가격과 통화 종류를 설정합니다." : document.kind === "upgrade" ? "강화 비용, 통화와 성공 확률을 설정합니다." : document.kind === "collection" ? "도감 항목 ID와 카테고리를 설정합니다." : document.kind === "quest" ? "퀘스트 ID, 진행도와 보상을 설정합니다." : document.kind === "crafting" ? "필요 재료와 결과 수량을 설정합니다." : document.kind === "storage" ? "저장 페이지를 설정합니다." : document.kind === "menu" ? "연결할 페이지를 설정합니다." : "현재 GUI 유형의 전용 속성을 설정합니다."}</span>
                      </div>
                    </summary>
                    <div className="inspector-accordion-body">
                      {specificFields(document.kind, slot.extra, updateExtra) ?? (
                        <p className="muted-copy">현재 GUI 종류에는 별도의 추가 속성이 없습니다.</p>
                      )}
                    </div>
                  </details>

                  <details className="inspector-accordion slot-accordion" data-inspector-search-group="advanced" data-search-keywords="리소스팩 툴팁 스타일 tooltip resource pack tooltip style" open={Boolean(normalizedSettingsSearch) && isSearchGroupVisible("tooltip-style")} data-search-id="tooltip-style" data-search-visible={isSearchGroupVisible("tooltip-style")} hidden={!isSearchGroupVisible("tooltip-style")}>
                    <summary>
                      <div className="inspector-accordion-heading">
                        <strong>4. 리소스팩 툴팁 외형 (선택)</strong>
                        <span>기본 툴팁 대신 리소스팩에 만든 사용자 지정 스타일을 연결합니다.</span>
                      </div>
                    </summary>
                    <div className="inspector-accordion-body">
                      <Field label="툴팁 스타일 키 (Minecraft 1.21.2+)">
                        <input
                          value={slot.tooltipStyle ?? ""}
                          maxLength={128}
                          spellCheck={false}
                          onChange={(event) => onSlotChange({ tooltipStyle: event.target.value })}
                          placeholder="예: mypack:custom_tooltip"
                        />
                      </Field>
                      <div className="inspector-tip">리소스팩에 미리 정의한 툴팁 스타일의 네임스페이스 키를 입력합니다. 예: mypack:custom_tooltip. 해당 스타일이 리소스팩에 없으면 적용되지 않습니다. 빈칸이면 Minecraft 기본 툴팁을 사용합니다.</div>
                    </div>
                  </details>
                </div>
            </div>
          </div>
        </>
      ) : (
        <div className="inspector-scroll">
            <PlaceholderUpdateIntervalSettings
              value={document.updateInterval ?? 10}
              onChange={(value) => onDocumentChange({ updateInterval: value })}
            />
          <div className="inspector-section document-refresh-settings">
            <h3>GUI 자동 새로고침</h3>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.refresh === true}
                onChange={(event) => onDocumentChange({ refresh: event.target.checked })}
              />
              GUI 자동 새로고침 사용 (refresh)
            </label>
            <div className="inspector-tip">켜면 열려 있는 GUI를 주기적으로 다시 계산해 슬롯의 표시 조건(view_requirement)과 우선순위를 재확인합니다. 플레이어의 권한·상태가 바뀌었을 때 표시 아이템을 갱신하는 용도입니다. 기존 '플레이스홀더 갱신'과는 별도 기능입니다.</div>
            {document.refresh === true && (
              <Field label="GUI 자동 새로고침 간격 (초) (refresh_interval)">
                <input
                  type="number"
                  min={1}
                  max={3600}
                  step={1}
                  value={document.refreshInterval ?? 10}
                  onChange={(event) => onDocumentChange({ refreshInterval: Math.max(1, Math.min(3600, Math.round(Number(event.target.value) || 1))) })}
                />
              </Field>
            )}
            {document.refresh === true && <div className="inspector-tip">서버에서 지정한 초마다 GUI의 표시 조건을 다시 확인합니다. 너무 짧은 간격은 서버 부담을 높일 수 있으므로 기본 10초부터 조정하세요.</div>}
          </div>
          <div className="inspector-section document-settings">
            <h3>GUI 전체 설정</h3>
            <InspectorGuide title="현재 편집 중인 GUI 전체에 적용되는 설정입니다.">
              아래 항목은 슬롯 하나가 아니라 메뉴 전체에 적용됩니다. 처음에는 프로젝트 이름과 게임 안에 보일 제목만 정하고, 접근 제한이나 명령어가 필요할 때 해당 구역을 펼쳐 설정하세요.
            </InspectorGuide>
            <details className="inspector-accordion" open data-search-id="document-basic" data-search-visible={isSearchGroupVisible("document-basic")} hidden={!isSearchGroupVisible("document-basic")}>
              <summary><div className="inspector-accordion-heading"><strong>1. 메뉴 이름과 기본 정보</strong><span>프로젝트 이름, 게임 안에 표시될 제목, 기본 열기 권한을 정합니다.</span></div></summary>
              <div className="inspector-accordion-body">
            <Field label="프로젝트 이름">
              <input value={document.name} onChange={(event) => onDocumentChange({ name: event.target.value })} />
            </Field>
            <Field label="게임 내 창 제목 (한글 지원)">
              <input value={document.title} onChange={(event) => onDocumentChange({ title: event.target.value })} />
            </Field>
            <Field label="GUI 열기 권한 (선택)">
              <input
                value={document.openPermission ?? ""}
                maxLength={128}
                spellCheck={false}
                placeholder="예: myserver.gui.open"
                onChange={(event) => onDocumentChange({ openPermission: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">이 권한을 가진 플레이어만 이 GUI를 열 수 있습니다. 비워 두면 누구나 열 수 있습니다. 아이템 표시 권한 및 클릭 권한과는 별도로 적용되며 DeluxeMenus open_requirement로 내보냅니다.</div>
              </div>
            </details>
            <details className="inspector-accordion" data-search-id="document-open-requirements" data-search-visible={isSearchGroupVisible("document-open-requirements")} hidden={!isSearchGroupVisible("document-open-requirements")}>
              <summary><div className="inspector-accordion-heading"><strong>2. 누가 이 메뉴를 열 수 있나요?</strong><span>아이템·돈·경험치·권한·위치 등을 검사합니다. 제한이 필요 없으면 비워 두세요.</span></div></summary>
              <div className="inspector-accordion-body">
            <Field label="GUI 열기 복수 권한 목록 (선택)">
              <textarea
                rows={4}
                value={(document.openRequirementPermissions ?? []).join("\n")}
                maxLength={4096}
                spellCheck={false}
                placeholder={"myserver.vip\nmyserver.shop\nmyserver.event"}
                onChange={(event) => {
                  const permissions = [...new Set(event.target.value.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean))].slice(0, 32);
                  onDocumentChange({ openRequirementPermissions: permissions });
                }}
              />
            </Field>
            <Field label="복수 권한 중 필요한 개수 (선택)">
              <input
                type="number"
                min={1}
                max={32}
                step={1}
                value={document.openRequirementPermissionMinimum ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  onDocumentChange({
                    openRequirementPermissionMinimum: value === ""
                      ? undefined
                      : Math.max(1, Math.min(32, Math.floor(Number(value) || 1)))
                  });
                }}
              />
            </Field>
            <div className="inspector-tip">권한을 한 줄에 하나씩 입력합니다. 필요한 개수를 비워 두면 목록의 모든 권한을 보유해야 통과합니다. 예를 들어 2를 입력하면 목록 중 2개 이상의 권한이 필요합니다. 단일 GUI 열기 권한도 함께 설정하면 두 조건을 모두 만족해야 합니다. 최대 32개까지 입력할 수 있습니다.</div>
            <Field label="GUI 열기 차단 권한 목록 (선택)">
              <textarea
                rows={3}
                value={(document.openRequirementDeniedPermissions ?? []).join("\n")}
                maxLength={4096}
                spellCheck={false}
                placeholder={"myserver.banned\nmyserver.suspended"}
                onChange={(event) => {
                  const permissions = [...new Set(event.target.value.split(/[\r\n]+/).map((entry) => entry.trim()).filter(Boolean))].slice(0, 32);
                  onDocumentChange({ openRequirementDeniedPermissions: permissions });
                }}
              />
            </Field>
            <div className="inspector-tip">여기에 입력한 권한을 하나라도 가진 플레이어는 GUI를 열 수 없습니다. 한 줄에 권한 하나씩 입력하며, 최대 32개까지 설정할 수 있습니다. 허용 권한 목록과 함께 사용하면 허용 조건과 차단 조건을 모두 만족해야 합니다.</div>
            <Field label="GUI 열기 필요 아이템 (선택)">
              <input
                value={document.openRequirementItemMaterial ?? ""}
                maxLength={128}
                spellCheck={false}
                placeholder="예: DIAMOND, %myserver_key_material%, {required_item}"
                onChange={(event) => onDocumentChange({ openRequirementItemMaterial: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">{"고정 Material 이름뿐 아니라 PlaceholderAPI 값(예: %myserver_key_material%) 또는 GUI 명령어 인수(예: {required_item})도 입력할 수 있습니다. 동적 값은 서버에서 유효한 Material 이름으로 해석되어야 합니다."}</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemNot === true}
                onChange={(event) => onDocumentChange({ openRequirementItemNot: event.target.checked })}
              />
              이 아이템을 가지고 있지 않아야 GUI 열기 허용
            </label>
            <div className="inspector-tip">체크하면 위에 입력한 재료·수량·이름·설명 조건의 아이템이 인벤토리에 없을 때만 GUI를 열 수 있습니다.</div>
            <Field label="필요 아이템 수량">
              <input
                type="number"
                min={1}
                max={64}
                step={1}
                value={document.openRequirementItemAmount ?? 1}
                onChange={(event) => onDocumentChange({ openRequirementItemAmount: Math.max(1, Math.min(64, Math.round(Number(event.target.value) || 1))) })}
              />
            </Field>
            <Field label="필요 아이템 데이터 값 (선택)">
              <input
                type="number"
                min={0}
                max={32767}
                step={1}
                value={document.openRequirementItemData ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  onDocumentChange({ openRequirementItemData: value === "" ? undefined : Math.max(0, Math.min(32767, Math.floor(Number(value) || 0))) });
                }}
              />
            </Field>
            <Field label="필요 아이템 CustomModelData (선택)">
              <input
                type="number"
                min={0}
                max={2147483647}
                step={1}
                value={document.openRequirementItemModelData ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  onDocumentChange({ openRequirementItemModelData: value === "" ? undefined : Math.max(0, Math.min(2147483647, Math.floor(Number(value) || 0))) });
                }}
              />
            </Field>
            <Field label="필요 아이템 이름 (선택)">
              <input
                value={document.openRequirementItemName ?? ""}
                maxLength={256}
                placeholder="예: &b도감 열쇠"
                onChange={(event) => onDocumentChange({ openRequirementItemName: event.target.value })}
              />
            </Field>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemNameContains === true}
                onChange={(event) => onDocumentChange({ openRequirementItemNameContains: event.target.checked })}
              />
              아이템 이름에 입력한 문구가 포함되어 있으면 통과
            </label>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemNameIgnoreCase === true}
                onChange={(event) => onDocumentChange({ openRequirementItemNameIgnoreCase: event.target.checked })}
              />
              아이템 이름 대소문자 무시
            </label>
            <Field label="필요 아이템 설명 (선택, 한 줄에 한 항목)">
              <textarea
                rows={3}
                value={(document.openRequirementItemLore ?? []).join("\n")}
                maxLength={4096}
                placeholder={"&7도감 전용 열쇠\n&e우클릭하여 사용"}
                onChange={(event) => {
                  const lore = event.target.value.split(/[\r\n]+/).map((line) => line.slice(0, 256)).slice(0, 20);
                  onDocumentChange({ openRequirementItemLore: lore.length > 0 && lore.some((line) => line.trim()) ? lore : undefined });
                }}
              />
            </Field>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemLoreContains === true}
                onChange={(event) => onDocumentChange({ openRequirementItemLoreContains: event.target.checked })}
              />
              설명에 입력한 문구가 포함되어 있으면 통과
            </label>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemStrict === true}
                onChange={(event) => onDocumentChange({ openRequirementItemStrict: event.target.checked })}
              />
              커스텀 모델 데이터·이름·설명이 없는 아이템만 허용
            </label>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemArmor === true}
                onChange={(event) => onDocumentChange({ openRequirementItemArmor: event.target.checked })}
              />
              방어구 슬롯도 검사
            </label>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementItemOffhand === true}
                onChange={(event) => onDocumentChange({ openRequirementItemOffhand: event.target.checked })}
              />
              보조 손 슬롯도 검사
            </label>
            <div className="inspector-tip">아이템 세부 조건은 위의 재료·수량과 함께 검사합니다. 이름·설명은 입력하지 않으면 검사하지 않습니다. 이름 포함 검사는 부분 일치, 대소문자 무시는 이름 비교에만 적용됩니다.</div>
            <Field label="GUI 열기 필요 금액 (Vault, 선택)">
              <input
                type="number"
                min={0.01}
                max={1000000000}
                step="0.01"
                value={document.openRequirementMoneyAmount ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  onDocumentChange({
                    openRequirementMoneyAmount: value === ""
                      ? undefined
                      : Math.max(0.01, Math.min(1000000000, Number(value) || 0.01)),
                    openRequirementMoneyPlaceholder: undefined
                  });
                }}
              />
            </Field>
            <Field label="GUI 열기 금액 기준 플레이스홀더 (선택)">
              <input
                value={document.openRequirementMoneyPlaceholder ?? ""}
                maxLength={256}
                spellCheck={false}
                placeholder="%myserver_required_balance%"
                onChange={(event) => onDocumentChange({
                  openRequirementMoneyPlaceholder: event.target.value,
                  openRequirementMoneyAmount: event.target.value.trim() ? undefined : document.openRequirementMoneyAmount
                })}
              />
            </Field>
            <div className="inspector-tip">입력하면 위의 고정 금액 대신 이 플레이스홀더가 반환하는 숫자를 필요한 잔액 기준으로 사용합니다. 예: %myserver_required_balance%. 해당 플레이스홀더 확장 기능이 서버에 설치되어 있어야 합니다. 입력값은 DeluxeMenus의 placeholder:로 내보냅니다.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementMoneyNot === true}
                onChange={(event) => onDocumentChange({ openRequirementMoneyNot: event.target.checked })}
              />
              보유 금액이 설정 금액 미만일 때만 GUI 열기 허용
            </label>
            <div className="inspector-tip">기본은 설정 금액 이상 보유해야 통과합니다. 체크하면 반대로 설정 금액보다 잔액이 적을 때 통과합니다. 잔액을 차감하지 않으며 Vault와 Vault 호환 경제 플러그인이 필요합니다.</div>
            <Field label="GUI 열기 필요 경험치 (선택)">
              <input
                type="number"
                min={1}
                max={2147483647}
                step={1}
                value={document.openRequirementExpAmount ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  onDocumentChange({
                    openRequirementExpAmount: value === ""
                      ? undefined
                      : Math.max(1, Math.min(2147483647, Math.floor(Number(value) || 1)))
                  });
                }}
              />
            </Field>
            <div className="inspector-tip">경험치 조건을 아래에서 선택하세요. 두 체크박스는 서로 다른 기능이며 함께 사용할 수도 있습니다.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementExpNot === true}
                onChange={(event) => onDocumentChange({ openRequirementExpNot: event.target.checked })}
              />
              경험치 부족 조건 사용 (설정 수치 미만일 때만 GUI 열기 허용)
            </label>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementExpLevel === true}
                onChange={(event) => onDocumentChange({ openRequirementExpLevel: event.target.checked })}
              />
              경험치 포인트 대신 레벨로 검사
            </label>
            <div className="inspector-tip">첫 번째를 체크하면 YAML의 type이 "!has exp"로 바뀝니다. 두 번째를 체크하면 level이 true로 바뀝니다. 두 체크박스를 모두 켜면 설정한 레벨보다 낮은 플레이어만 통과합니다.</div>
            <Field label="GUI 열기 필요 메타데이터 키 (선택)">
              <input
                value={document.openRequirementMetaKey ?? ""}
                maxLength={128}
                spellCheck={false}
                placeholder="예: mgui:vip"
                onChange={(event) => onDocumentChange({ openRequirementMetaKey: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">메타데이터 조건 반대로 검사</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementMetaNot === true}
                onChange={(event) => onDocumentChange({ openRequirementMetaNot: event.target.checked })}
              />
              메타데이터 조건 반대로 검사 (값이 일치하지 않을 때만 GUI 열기 허용)
            </label>
            <div className="inspector-tip">체크하면 지정한 메타데이터 값과 일치하지 않을 때 통과합니다. 숫자 자료형은 기존처럼 설정값 이상인지 비교한 결과를 반대로 적용합니다.</div>
            <Field label="메타데이터 자료형">
              <select
                value={document.openRequirementMetaType ?? "STRING"}
                onChange={(event) => onDocumentChange({
                  openRequirementMetaType: event.target.value as "STRING" | "DOUBLE" | "LONG" | "INTEGER"
                })}
              >
                <option value="STRING">STRING (문자열)</option>
                <option value="DOUBLE">DOUBLE (실수)</option>
                <option value="LONG">LONG (큰 정수)</option>
                <option value="INTEGER">INTEGER (정수)</option>
              </select>
            </Field>
            <Field label="필요 메타데이터 값">
              <input
                value={document.openRequirementMetaValue ?? ""}
                maxLength={256}
                spellCheck={false}
                placeholder="예: premium"
                onChange={(event) => onDocumentChange({ openRequirementMetaValue: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">플레이어의 Persistent Data Container(PDC)에 지정한 키와 값이 있어야 GUI를 열 수 있습니다. 숫자 자료형은 설정값 이상인지 검사합니다. 서버 1.14 이상에서 사용할 수 있으며, 플러그인이나 스크립트가 해당 메타데이터를 먼저 저장해야 합니다.</div>
            <Field label="GUI 열기 기준 월드 (선택)">
              <input
                value={document.openRequirementNearWorld ?? ""}
                maxLength={128}
                spellCheck={false}
                placeholder="예: world"
                onChange={(event) => onDocumentChange({ openRequirementNearWorld: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">거리 조건: 기본은 설정 위치의 일정 거리 안에서 GUI 열기를 허용합니다.</div>
            <div className="inspector-grid">
              <Field label="기준 X 좌표">
                <input
                  type="number"
                  step="any"
                  value={document.openRequirementNearX ?? ""}
                  onChange={(event) => onDocumentChange({ openRequirementNearX: event.target.value === "" ? undefined : Number(event.target.value) })}
                />
              </Field>
              <Field label="기준 Y 좌표">
                <input
                  type="number"
                  step="any"
                  value={document.openRequirementNearY ?? ""}
                  onChange={(event) => onDocumentChange({ openRequirementNearY: event.target.value === "" ? undefined : Number(event.target.value) })}
                />
              </Field>
              <Field label="기준 Z 좌표">
                <input
                  type="number"
                  step="any"
                  value={document.openRequirementNearZ ?? ""}
                  onChange={(event) => onDocumentChange({ openRequirementNearZ: event.target.value === "" ? undefined : Number(event.target.value) })}
                />
              </Field>
            </div>
            <Field label="허용 거리 (블록)">
              <input
                type="number"
                min={0}
                max={1000000}
                step="any"
                value={document.openRequirementNearDistance ?? ""}
                onChange={(event) => onDocumentChange({ openRequirementNearDistance: event.target.value === "" ? undefined : Math.max(0, Math.min(1000000, Number(event.target.value) || 0)) })}
              />
            </Field>
            <div className="inspector-section-title">거리 조건 반전 설정</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementNearNot === true}
                onChange={(event) => onDocumentChange({ openRequirementNearNot: event.target.checked })}
              />
              [반대 조건] 기준 위치에서 허용 거리 밖에 있을 때만 GUI 열기
            </label>
            <div className="inspector-tip">체크하면 기준 좌표에서 설정한 거리보다 멀리 떨어져 있을 때만 통과합니다. 월드, X·Y·Z 좌표와 허용 거리를 모두 입력해야 적용됩니다.</div>
            <Field label="GUI 열기 JavaScript 조건 (선택)">
              <textarea
                rows={3}
                value={document.openRequirementJavascriptExpression ?? ""}
                maxLength={1024}
                spellCheck={false}
                placeholder="예: BukkitPlayer.getLevel() >= 10"
                onChange={(event) => onDocumentChange({ openRequirementJavascriptExpression: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">JavaScript 식이 true를 반환해야 GUI를 열 수 있습니다. BukkitPlayer로 플레이어 객체에 접근할 수 있고, PlaceholderAPI 플레이스홀더와 명령어 인수도 사용할 수 있습니다. 예: BukkitPlayer.getLevel() &gt;= 10. 서버에서 JavaScript 실행을 지원하는 DeluxeMenus 환경이 필요하며, 신뢰할 수 있는 식만 입력하세요.</div>
            <Field label="GUI 열기 플레이스홀더 조건 (선택)">
              <input
                value={document.openRequirementPlaceholderInput ?? ""}
                maxLength={256}
                spellCheck={false}
                placeholder="예: %player_world%"
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderInput: event.target.value })}
              />
            </Field>
            <Field label="플레이스홀더 일치 값">
              <input
                value={document.openRequirementPlaceholderOutput ?? ""}
                maxLength={256}
                spellCheck={false}
                placeholder="예: world"
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderOutput: event.target.value })}
              />
            </Field>
            <Field label="플레이스홀더 숫자 비교 (선택)">
              <select
                value={document.openRequirementPlaceholderComparator ?? ""}
                onChange={(event) => onDocumentChange({
                  openRequirementPlaceholderComparator: event.target.value
                    ? event.target.value as ">" | ">=" | "==" | "!=" | "<=" | "<"
                    : undefined
                })}
              >
                <option value="">사용 안 함</option>
                <option value=">">&gt; (초과)</option>
                <option value=">=">&gt;= (이상)</option>
                <option value="==">== (같음)</option>
                <option value="!=">!= (같지 않음)</option>
                <option value="<=">&lt;= (이하)</option>
                <option value="<">&lt; (미만)</option>
              </select>
            </Field>
            <div className="inspector-tip">선택하면 플레이스홀더 결과를 숫자로 변환해 위의 일치 값과 비교합니다. 예: 입력 %player_level%, 비교 &gt;=, 일치 값 10. 숫자 비교를 사용하면 문자열·정규식·길이·자료형 검사보다 우선 적용됩니다.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementPlaceholderIgnoreCase === true}
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderIgnoreCase: event.target.checked })}
              />
              플레이스홀더 비교 시 대소문자 무시
            </label>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementPlaceholderContains === true}
                onChange={(event) => onDocumentChange({
                  openRequirementPlaceholderContains: event.target.checked,
                  openRequirementPlaceholderNotContains: event.target.checked ? false : document.openRequirementPlaceholderNotContains
                })}
              />
              <strong>포함 검사 사용: 결과에 일치 값이 들어 있는지 확인</strong>
            </label>
            <div className="inspector-tip">체크하면 전체 결과가 일치할 필요 없이, 플레이스홀더 결과 문자열 안에 위의 일치 값이 포함되기만 해도 통과합니다. 예: 결과 survival_world, 일치 값 world.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementPlaceholderNotContains === true}
                onChange={(event) => onDocumentChange({
                  openRequirementPlaceholderNotContains: event.target.checked,
                  openRequirementPlaceholderContains: event.target.checked ? false : document.openRequirementPlaceholderContains
                })}
              />
              <strong>포함하지 않음 검사: 결과에 일치 값이 없을 때 통과</strong>
            </label>
            <div className="inspector-tip">체크하면 플레이스홀더 결과 문자열에 위의 일치 값이 포함되지 않을 때 조건을 통과합니다. 예: 결과 survival_world, 일치 값 nether.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementPlaceholderNotEquals === true}
                onChange={(event) => onDocumentChange({
                  openRequirementPlaceholderNotEquals: event.target.checked,
                  openRequirementPlaceholderContains: event.target.checked ? false : document.openRequirementPlaceholderContains,
                  openRequirementPlaceholderNotContains: event.target.checked ? false : document.openRequirementPlaceholderNotContains
                })}
              />
              <strong>일치하지 않음 검사: 결과가 일치 값과 다를 때 통과</strong>
            </label>
            <div className="inspector-tip">체크하면 플레이스홀더 결과가 위의 일치 값과 정확히 같지 않을 때 조건을 통과합니다. 대소문자 무시 옵션과 함께 사용할 수 있습니다.</div>
            <Field label="플레이스홀더 정규식 패턴 (선택)">
              <input
                value={document.openRequirementPlaceholderRegex ?? ""}
                maxLength={256}
                spellCheck={false}
                placeholder={"예: ^[A-Za-z0-9_]{3,16}$"}
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderRegex: event.target.value })}
              />
            </Field>
            <div className="inspector-tip">입력하면 위의 일치 값·포함·대소문자 비교 옵션보다 정규식 검사가 우선 적용됩니다. 예시 패턴은 영문·숫자·밑줄로 된 3~16자 값을 검사합니다. 전체 문자열 형식을 검사하려면 ^와 $를 함께 사용하세요. Java 정규식 문법을 사용하며 최대 256자입니다.</div>
            <label className="inspector-checkbox">
              <input
                type="checkbox"
                checked={document.openRequirementPlaceholderRegexNotMatches === true}
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderRegexNotMatches: event.target.checked })}
              />
              <strong>정규식 불일치 검사: 패턴과 일치하지 않을 때 통과</strong>
            </label>
            <div className="inspector-tip">체크하면 위에 입력한 정규식과 플레이스홀더 결과가 일치하지 않을 때 조건을 통과합니다. 정규식 패턴을 입력해야 적용됩니다.</div>
            <Field label="플레이스홀더 최소 글자 수 (선택)">
              <input
                type="number"
                min={0}
                max={1024}
                step={1}
                value={document.openRequirementPlaceholderMinLength ?? ""}
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderMinLength: event.target.value === "" ? undefined : Math.max(0, Math.min(1024, Math.round(Number(event.target.value) || 0))) })}
                placeholder="예: 3"
              />
            </Field>
            <Field label="플레이스홀더 최대 글자 수 (선택)">
              <input
                type="number"
                min={0}
                max={1024}
                step={1}
                value={document.openRequirementPlaceholderMaxLength ?? ""}
                onChange={(event) => onDocumentChange({ openRequirementPlaceholderMaxLength: event.target.value === "" ? undefined : Math.max(0, Math.min(1024, Math.round(Number(event.target.value) || 0))) })}
                placeholder="예: 16"
              />
            </Field>
            <div className="inspector-tip">두 값을 모두 입력하면 플레이스홀더 결과 문자열의 길이가 최소~최대 범위에 들어야 통과합니다. 이 검사를 사용하면 위의 일치 값·포함·대소문자·정규식 검사보다 문자열 길이 검사가 우선 적용됩니다. 최대 1024자까지 설정할 수 있습니다.</div>
            <Field label="플레이스홀더 자료형 검사 (선택)">
              <select
                value={document.openRequirementPlaceholderObjectType ?? ""}
                onChange={(event) => onDocumentChange({
                  openRequirementPlaceholderObjectType: event.target.value
                    ? event.target.value as "INT" | "DOUBLE" | "PLAYER" | "UUID"
                    : undefined
                })}
              >
                <option value="">사용 안 함</option>
                <option value="INT">INT (정수)</option>
                <option value="DOUBLE">DOUBLE (실수)</option>
                <option value="PLAYER">PLAYER (플레이어 이름/UUID)</option>
                <option value="UUID">UUID</option>
              </select>
            </Field>
            <div className="inspector-tip">플레이스홀더 결과가 선택한 자료형으로 변환 가능한지 검사합니다. 예: INT는 정수, DOUBLE은 실수, PLAYER는 플레이어 이름 또는 UUID, UUID는 UUID 형식인지 확인합니다. 자료형 검사를 사용하면 같은 플레이스홀더 입력값으로 is object 조건을 추가합니다.</div>
            <div className="inspector-tip">기본은 정확히 일치 비교입니다. 대소문자 무시는 완전 일치 비교에 적용됩니다. 포함 검사를 켜면 플레이스홀더 결과 안에 일치 값이 들어 있는지 확인하며, 이 검사는 대소문자를 구분합니다. PlaceholderAPI와 해당 플레이스홀더 확장 기능이 필요합니다.</div>
              </div>
            </details>
            <details className="inspector-accordion" data-search-id="document-outcomes" data-search-visible={isSearchGroupVisible("document-outcomes")} hidden={!isSearchGroupVisible("document-outcomes")}>
              <summary><div className="inspector-accordion-heading"><strong>3. 조건을 통과했을 때와 실패했을 때</strong><span>필요한 통과 개수와 플레이어에게 보여줄 안내, 실행할 동작을 정합니다.</span></div></summary>
              <div className="inspector-accordion-body">
            <div className="inspector-section-title">복수 GUI 열기 조건 통과 설정</div>
            <Field label="여러 조건 중 최소 통과 개수 (선택)">
              <input
                type="number"
                min={1}
                max={32}
                step={1}
                value={document.openRequirementMinimum ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  onDocumentChange({
                    openRequirementMinimum: value === ""
                      ? undefined
                      : Math.max(1, Math.min(32, Math.floor(Number(value) || 1))),
                    openRequirementStopAtSuccess: value === "" ? false : document.openRequirementStopAtSuccess
                  });
                }}
                placeholder="예: 2"
              />
            </Field>
            {document.openRequirementMinimum !== undefined && (
              <label className="inspector-checkbox">
                <input
                  type="checkbox"
                  checked={document.openRequirementStopAtSuccess === true}
                  onChange={(event) => onDocumentChange({ openRequirementStopAtSuccess: event.target.checked })}
                />
                필요한 개수를 충족하면 나머지 조건 검사 중단 (stop_at_success)
              </label>
            )}
            <div className="inspector-tip">비워 두면 기존처럼 등록한 GUI 열기 조건을 모두 만족해야 합니다. 숫자를 입력하면 등록된 개별 조건을 선택 조건으로 바꾸고, 그중 입력한 개수 이상을 만족하면 GUI를 열 수 있습니다. 예: 3개 조건 중 2개 통과. 체크하면 필요한 개수를 채운 즉시 나머지 조건 검사를 중단합니다. 복수 권한 목록 안의 '필요한 개수' 설정과는 별개입니다.</div>
            <Field label="GUI 열기 조건 실패 안내 메시지 (선택)">
              <input
                value={document.openRequirementDenyMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ openRequirementDenyMessage: event.target.value })}
                placeholder="GUI를 열기 위한 아이템이 부족합니다."
              />
            </Field>
            <Field label="GUI 열기 조건 실패 추가 명령어 (deny_commands, 선택)">
              <textarea
                rows={3}
                value={(document.openRequirementDenyCommands ?? []).join("\n")}
                maxLength={16384}
                spellCheck={false}
                placeholder={"[sound] BLOCK_NOTE_BLOCK_BASS 1 0.7\n[console] say %player_name% failed to open the menu"}
                onChange={(event) => onDocumentChange({
                  openRequirementDenyCommands: event.target.value.split(/\r?\n/).slice(0, 32)
                })}
              />
            </Field>
            <div className="inspector-tip">기본 실패 안내 메시지 뒤에 추가로 실행할 DeluxeMenus 액션을 한 줄에 하나씩 입력합니다. 예: [sound] BLOCK_NOTE_BLOCK_BASS 1 0.7, [console] say %player_name% failed. 기존 실패 안내 메시지는 그대로 유지됩니다. 최대 32줄, 각 줄 512자까지 지원합니다.</div>
            <Field label="GUI 열기 조건 성공 명령어 (success_commands, 선택)">
              <textarea
                rows={3}
                value={(document.openRequirementSuccessCommands ?? []).join("\n")}
                maxLength={16384}
                spellCheck={false}
                placeholder={"[message] &aGUI 열기 조건을 통과했습니다.\n[console] say %player_name% opened the menu"}
                onChange={(event) => onDocumentChange({
                  openRequirementSuccessCommands: event.target.value.split(/\r?\n/).slice(0, 32)
                })}
              />
            </Field>
            <div className="inspector-tip">GUI 열기 조건 목록을 통과했을 때 실행할 DeluxeMenus 액션을 한 줄에 하나씩 입력합니다. 예: [message] &a통과했습니다. 기존 open_commands는 메뉴가 실제 열릴 때 실행되며, success_commands는 열기 조건을 통과했을 때 실행됩니다. 최대 32줄, 각 줄 512자까지 지원합니다.</div>
            <Field label="개별 조건 실패 명령어 (조건키|액션, 선택)">
              <textarea
                rows={3}
                value={(document.openRequirementPerRuleDenyCommands ?? []).join("\n")}
                maxLength={16384}
                spellCheck={false}
                placeholder={"mgui_open_item|[message] &c도감 열쇠가 필요합니다.\nmgui_open_exp|[message] &c경험치가 부족합니다."}
                onChange={(event) => onDocumentChange({
                  openRequirementPerRuleDenyCommands: event.target.value.split(/\r?\n/).slice(0, 64)
                })}
              />
            </Field>
            <div className="inspector-tip">특정 조건이 실패했을 때만 실행할 액션입니다. 한 줄에 '조건키|[액션] 내용' 형식으로 입력하고, 같은 조건키를 여러 줄 사용하면 여러 액션을 실행합니다. 예: mgui_open_item, mgui_open_exp, mgui_open_near, mgui_open_money, mgui_open_meta, mgui_open_permission, mgui_open_permissions, mgui_open_denied_permissions, mgui_open_javascript, mgui_open_placeholder, mgui_open_placeholder_number, mgui_open_placeholder_length, mgui_open_placeholder_object. 조건키는 YAML에 생성되는 이름과 정확히 같아야 합니다.</div>
            <Field label="개별 조건 성공 명령어 (조건키|액션, 선택)">
              <textarea
                rows={3}
                value={(document.openRequirementPerRuleSuccessCommands ?? []).join("\n")}
                maxLength={16384}
                spellCheck={false}
                placeholder={"mgui_open_item|[message] &a열쇠 아이템 확인 완료!\nmgui_open_exp|[message] &a경험치 조건 통과!"}
                onChange={(event) => onDocumentChange({
                  openRequirementPerRuleSuccessCommands: event.target.value.split(/\r?\n/).slice(0, 64)
                })}
              />
            </Field>
            <div className="inspector-tip">특정 조건이 성공했을 때만 실행할 액션입니다. 실패 명령어와 마찬가지로 조건키|[액션] 형식이며, 전체 성공 명령어와 별개로 실행됩니다. 각 입력은 최대 64줄, 액션 한 줄은 512자까지 지원합니다.</div>
            <div className="inspector-tip">지정한 아이템 수량이 인벤토리에 있어야 합니다. GUI 열기 권한·필요 금액과 함께 설정하면 모든 조건을 만족해야 합니다. 아이템은 차감되지 않습니다.</div>
              </div>
            </details>
            <details className="inspector-accordion" data-search-id="document-arguments" data-search-visible={isSearchGroupVisible("document-arguments")} hidden={!isSearchGroupVisible("document-arguments")}>
              <summary><div className="inspector-accordion-heading"><strong>4. 메뉴 명령어와 입력값</strong><span>추가 명령어와 /shop player page처럼 명령어 뒤에 받는 값을 설정합니다.</span></div></summary>
              <div className="inspector-accordion-body">
            <Field label="추가 GUI 열기 명령어 별칭 (선택)">
              <textarea
                rows={3}
                value={(document.openCommandAliases ?? []).join("\n")}
                onChange={(event) => onDocumentChange({ openCommandAliases: event.target.value.split("\n") })}
                placeholder={"store\n상점\nshopmenu"}
              />
            </Field>
            <div className="inspector-tip">기본 열기 명령어 외에 같은 GUI를 여는 명령어를 한 줄에 하나씩 입력합니다. 앞의 /는 생략하세요. 기본 명령어와 별칭은 서버에서 서로 겹치지 않게 설정해야 합니다.</div>
            <Field label="GUI 명령어 인수 (args)">
              <textarea
                rows={3}
                value={(document.args ?? []).join("\n")}
                onChange={(event) => {
                  const args = event.target.value.split("\n");
                  onDocumentChange({ args, registerCommand: args.some((entry) => entry.trim().length > 0) ? true : document.registerCommand === true });
                }}
                placeholder={"player\npage\ncategory"}
              />
            </Field>
            <div className="inspector-tip">명령어 뒤에 전달할 값을 한 줄에 하나씩 이름으로 등록합니다. 예: /shop Steve 2 에서 player와 page를 등록하면 메뉴 설정과 아이템 텍스트·명령어 등에서 {"{player}"} 및 {"{page}"}로 사용할 수 있습니다. 인수를 입력하면 필수 옵션인 register_command가 자동으로 켜집니다.</div>
            <Field label="명령어 인수 형식 검사 (정규식)">
              <textarea
                rows={3}
                value={Object.entries(document.argumentRegexes ?? {}).map(([name, pattern]) => `${name}=${pattern}`).join("\n")}
                onChange={(event) => {
                  const next: Record<string, string> = {};
                  for (const line of event.target.value.split("\n")) {
                    const separator = line.indexOf("=");
                    if (separator <= 0) continue;
                    const name = line.slice(0, separator).trim();
                    const pattern = line.slice(separator + 1).trim();
                    if (name && pattern) next[name] = pattern;
                  }
                  onDocumentChange({ argumentRegexes: next });
                }}
                placeholder={"player=^[A-Za-z0-9_]{3,16}$\npage=^[1-9][0-9]*$"}
                spellCheck={false}
              />
            </Field>
            <div className="inspector-tip">{"등록한 인수 이름과 일치하는 줄만 검사합니다. 한 줄에 인수이름=정규식 형식으로 입력하세요. 예: player=^[A-Za-z0-9_]{3,16}$ 또는 page=^[1-9][0-9]*$. 비워 두면 해당 인수는 형식 검사를 하지 않습니다."}</div>
            <Field label="인수 형식이 잘못됐을 때 안내 메시지 (선택)">
              <input
                value={document.argumentRegexDenyMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ argumentRegexDenyMessage: event.target.value })}
                placeholder="입력 형식이 올바르지 않습니다."
              />
            </Field>
            <div className="inspector-tip">정규식 검사가 실패했을 때 [message] 액션으로 보여줄 공통 안내 문구입니다. 비워 두면 기본 안내 메시지를 사용합니다.</div>
            <Field label="명령어 인수 허용 값 목록 (쉼표 구분)">
              <textarea
                rows={3}
                value={Object.entries(document.argumentAllowedValues ?? {}).map(([name, values]) => `${name}=${values.join(",")}`).join("\n")}
                onChange={(event) => {
                  const next: Record<string, string[]> = {};
                  for (const line of event.target.value.split("\n")) {
                    const separator = line.indexOf("=");
                    if (separator <= 0) continue;
                    const name = line.slice(0, separator).trim();
                    const values = [...new Set(line.slice(separator + 1).split(",").map((entry) => entry.trim()).filter(Boolean))].slice(0, 32);
                    if (/^[A-Za-z0-9_-]{1,32}$/.test(name) && values.length > 0 && values.every((entry) => entry.length <= 64)) {
                      next[name] = values;
                    }
                  }
                  onDocumentChange({ argumentAllowedValues: next });
                }}
                placeholder={"page=1,2,3\ncategory=weapon,armor,block"}
                spellCheck={false}
              />
            </Field>
            <div className="inspector-tip">인수이름=허용값1,허용값2 형식으로 입력합니다. 예: page=1,2,3이면 1·2·3만 허용됩니다. 값 비교는 대소문자를 구분하며, 쉼표가 포함된 값은 사용할 수 없습니다. 기존 정규식·글자 수·숫자 범위 검사와 함께 적용됩니다.</div>
            <Field label="허용 값 목록과 일치하지 않을 때 안내 메시지 (선택)">
              <input
                value={document.argumentAllowedValuesDenyMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ argumentAllowedValuesDenyMessage: event.target.value })}
                placeholder="선택할 수 없는 값입니다."
              />
            </Field>
            <div className="inspector-tip">허용 목록에 없는 값을 입력했을 때 보여줄 메시지입니다. 비워 두면 기본 안내 메시지를 사용합니다.</div>
            <Field label="명령어 인수 객체 유형 검사">
              <textarea
                rows={3}
                value={Object.entries(document.argumentObjectTypes ?? {}).map(([name, objectType]) => `${name}=${objectType}`).join("\n")}
                onChange={(event) => {
                  const next: Record<string, "int" | "double" | "uuid" | "player"> = {};
                  for (const line of event.target.value.split("\n")) {
                    const separator = line.indexOf("=");
                    if (separator <= 0) continue;
                    const name = line.slice(0, separator).trim();
                    const objectType = line.slice(separator + 1).trim().toLowerCase();
                    if (/^[A-Za-z0-9_-]{1,32}$/.test(name) && ["int", "double", "uuid", "player"].includes(objectType)) {
                      next[name] = objectType as "int" | "double" | "uuid" | "player";
                    }
                  }
                  onDocumentChange({ argumentObjectTypes: next });
                }}
                placeholder={"player=player\ncount=int\namount=double\nid=uuid"}
                spellCheck={false}
              />
            </Field>
            <div className="inspector-tip">인수이름=유형 형식으로 입력합니다. int는 정수, double은 소수 포함 숫자, uuid는 UUID, player는 플레이어 이름 또는 UUID인지 검사합니다. 기존 정규식·허용 값·글자 수·숫자 범위 검사와 함께 적용됩니다.</div>
            <Field label="객체 유형 검사 실패 안내 메시지 (선택)">
              <input
                value={document.argumentObjectDenyMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ argumentObjectDenyMessage: event.target.value })}
                placeholder="입력한 값의 유형이 올바르지 않습니다."
              />
            </Field>
            <div className="inspector-tip">객체 유형 검사에 실패했을 때 보여줄 메시지입니다. 비워 두면 기본 안내 메시지를 사용합니다.</div>
            <Field label="명령어 인수 글자 수 검사 (최소,최대)">
              <textarea
                rows={3}
                value={Object.entries(document.argumentLengthRules ?? {}).map(([name, rule]) => `${name}=${rule.min ?? ""},${rule.max ?? ""}`).join("\n")}
                onChange={(event) => {
                  const next: Record<string, { min?: number; max?: number }> = {};
                  for (const line of event.target.value.split("\n")) {
                    const separator = line.indexOf("=");
                    if (separator <= 0) continue;
                    const name = line.slice(0, separator).trim();
                    const [minimumText = "", maximumText = ""] = line.slice(separator + 1).split(",");
                    const min = minimumText.trim() === "" ? undefined : Number(minimumText.trim());
                    const max = maximumText.trim() === "" ? undefined : Number(maximumText.trim());
                    const validMin = min === undefined || (Number.isInteger(min) && min >= 0 && min <= 256);
                    const validMax = max === undefined || (Number.isInteger(max) && max >= 0 && max <= 256);
                    if (/^[A-Za-z0-9_-]{1,32}$/.test(name) && validMin && validMax && (min !== undefined || max !== undefined)) {
                      next[name] = { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
                    }
                  }
                  onDocumentChange({ argumentLengthRules: next });
                }}
                placeholder={"player=3,16\npage=1,"}
                spellCheck={false}
              />
            </Field>
            <div className="inspector-tip">인수이름=최소길이,최대길이 형식으로 입력하세요. 예: player=3,16은 3~16자, page=1,은 최소 1자입니다. 최소 또는 최대 한쪽만 지정할 수 있고 범위는 0~256자입니다. 정규식 검사와 함께 사용할 수 있습니다.</div>
            <Field label="명령어 인수 숫자 범위 검사 (최소,최대)">
              <textarea
                rows={3}
                value={Object.entries(document.argumentNumberRules ?? {}).map(([name, rule]) => `${name}=${rule.min ?? ""},${rule.max ?? ""}`).join("\n")}
                onChange={(event) => {
                  const next: Record<string, { min?: number; max?: number }> = {};
                  for (const line of event.target.value.split("\n")) {
                    const separator = line.indexOf("=");
                    if (separator <= 0) continue;
                    const name = line.slice(0, separator).trim();
                    const [minimumText = "", maximumText = ""] = line.slice(separator + 1).split(",");
                    const min = minimumText.trim() === "" ? undefined : Number(minimumText.trim());
                    const max = maximumText.trim() === "" ? undefined : Number(maximumText.trim());
                    const validMin = min === undefined || (Number.isFinite(min) && Math.abs(min) <= 1000000000000);
                    const validMax = max === undefined || (Number.isFinite(max) && Math.abs(max) <= 1000000000000);
                    if (/^[A-Za-z0-9_-]{1,32}$/.test(name) && validMin && validMax && (min !== undefined || max !== undefined) && (min === undefined || max === undefined || min <= max)) {
                      next[name] = { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
                    }
                  }
                  onDocumentChange({ argumentNumberRules: next });
                }}
                placeholder={"page=1,100\namount=0.5,64"}
                spellCheck={false}
              />
            </Field>
            <div className="inspector-tip">인수이름=최소값,최대값 형식으로 숫자 범위를 제한합니다. 예: page=1,100은 1~100, amount=0.5,64는 0.5~64입니다. 최소 또는 최대 한쪽만 지정할 수 있으며 정규식·글자 수 검사와 함께 적용할 수 있습니다. 숫자가 아닌 값은 통과하지 못합니다.</div>
            <Field label="인수 숫자 범위가 조건에 맞지 않을 때 안내 메시지 (선택)">
              <input
                value={document.argumentNumberDenyMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ argumentNumberDenyMessage: event.target.value })}
                placeholder="입력한 숫자가 허용 범위를 벗어났습니다."
              />
            </Field>
            <div className="inspector-tip">숫자 최소·최대 범위 검사 실패 시 보여줄 메시지입니다. 비워 두면 기본 안내 메시지를 사용합니다.</div>
            <Field label="인수 글자 수가 조건에 맞지 않을 때 안내 메시지 (선택)">
              <input
                value={document.argumentLengthDenyMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ argumentLengthDenyMessage: event.target.value })}
                placeholder="입력한 글자 수가 올바르지 않습니다."
              />
            </Field>
            <div className="inspector-tip">글자 수 검사 실패 시 실행할 메시지입니다. 비워 두면 기본 안내 메시지를 사용합니다.</div>
            <Field label="명령어 인수 안의 PlaceholderAPI 플레이스홀더 (arguments_support_placeholders)">
              <select
                value={document.argumentsSupportPlaceholders === true ? "true" : "false"}
                onChange={(event) => onDocumentChange({ argumentsSupportPlaceholders: event.target.value === "true" })}
              >
                <option value="false">사용 안 함 (기본값 · 권장)</option>
                <option value="true">허용</option>
              </select>
            </Field>
            <div className="inspector-tip">%player_name% 같은 PlaceholderAPI 플레이스홀더를 명령어 인수 안에서 먼저 해석하려면 '허용'을 선택하세요. 사용자 입력을 통해 위험한 플레이스홀더가 실행될 수 있으므로 신뢰할 수 있는 사용자에게만 명령어를 공개하고 필요한 경우에만 켜세요. GUI 명령어 인수(args)를 등록했을 때만 YAML에 출력됩니다.</div>
            <div className="inspector-subsection">
              <h4>명령어 인수 고급 설정</h4>
              <label className="inspector-checkbox">
                <input
                  type="checkbox"
                  checked={document.parsePlaceholdersAfterArguments === true}
                  onChange={(event) => onDocumentChange({ parsePlaceholdersAfterArguments: event.target.checked })}
                />
                플레이스홀더 처리 순서를 구 방식으로 변경 (parse_placeholders_after_arguments)
              </label>
              <div className="inspector-tip">DeluxeMenus 1.14.1에서 보안을 위해 변경된 처리 순서를 이전 방식으로 되돌립니다. 사용자 입력이 플레이스홀더로 다시 해석될 수 있으므로, 신뢰할 수 있는 사용자만 명령어를 사용할 때만 켜세요. 기본값은 꺼짐입니다.</div>
            </div>
            <Field label="인수 누락 시 안내 메시지 (args_usage_message)">
              <input
                value={document.argsUsageMessage ?? ""}
                maxLength={256}
                onChange={(event) => onDocumentChange({ argsUsageMessage: event.target.value })}
                placeholder="사용법: /shop <플레이어> <페이지>"
              />
            </Field>
            <div className="inspector-tip">등록한 인수가 전달되지 않았을 때 플레이어에게 보여줄 사용법 안내 문구입니다. args를 하나 이상 등록했을 때만 YAML로 내보냅니다.</div>
            <label className="inspector-checkbox">
              <input type="checkbox" checked={document.registerCommand === true} onChange={(event) => onDocumentChange({ registerCommand: event.target.checked })} />
              DeluxeMenus 명령어 자동 등록 (register_command)
            </label>
            <div className="inspector-tip">켜면 서버 시작 시 DeluxeMenus가 명령어 등록을 시도해 탭 자동완성을 지원합니다. 설정 적용 후 서버를 재시작하세요. 다른 플러그인과 명령어가 겹치지 않는지 확인하세요.</div>
              </div>
            </details>
            <details className="inspector-accordion" data-search-id="document-layout" data-search-visible={isSearchGroupVisible("document-layout")} hidden={!isSearchGroupVisible("document-layout")}>
              <summary><div className="inspector-accordion-heading"><strong>5. 화면 모양과 열기·닫기 동작</strong><span>메뉴를 열거나 닫을 때 할 일, 제목 글꼴, 인벤토리 크기를 정합니다.</span></div></summary>
              <div className="inspector-accordion-body">
            <Field label="GUI 열릴 때 실행 명령어 (선택)">
              <textarea
                rows={3}
                value={(document.openCommands ?? []).join("\n")}
                onChange={(event) => onDocumentChange({ openCommands: event.target.value.split("\n") })}
                placeholder={"[message] &a상점에 오신 것을 환영합니다!\n[sound] BLOCK_BEACON_ACTIVATE"}
              />
            </Field>
            <div className="inspector-tip">GUI가 열릴 때 실행할 DeluxeMenus 액션을 한 줄에 하나씩 입력합니다. 예: [message] 환영합니다!, [sound] BLOCK_BEACON_ACTIVATE, [console] say 메뉴가 열렸습니다.</div>
            <Field label="GUI 닫힐 때 실행 명령어 (선택)">
              <textarea
                rows={3}
                value={(document.closeCommands ?? []).join("\n")}
                onChange={(event) => onDocumentChange({ closeCommands: event.target.value.split("\n") })}
                placeholder={"[message] &7메뉴를 닫았습니다.\n[sound] BLOCK_CHEST_CLOSE"}
              />
            </Field>
            <div className="inspector-tip">GUI가 닫힐 때 실행할 액션입니다. DeluxeMenus에서는 아이템 클릭의 [close] 액션으로 닫을 때만 실행됩니다. ESC 키나 다른 방법으로 닫으면 실행되지 않습니다.</div>
            <label className="inspector-checkbox">
              <input type="checkbox" checked={document.bypassOpenRequirements === true} onChange={(event) => onDocumentChange({ bypassOpenRequirements: event.target.checked })} />
              DeluxeMenus GUI 열기 조건 우회 허용
            </label>
            <div className="inspector-tip">활성화하면 DeluxeMenus의 우회 권한을 가진 플레이어가 이 GUI의 open_requirement 조건을 우회할 수 있습니다. 일반 플레이어의 접근 조건을 무조건 해제하는 옵션은 아닙니다.</div>
            <Field label="GUI 기본 글꼴">
              <select value={document.canvas.titleFontFamily} onChange={(event) => onDocumentChange({ canvas: { ...document.canvas, titleFontFamily: event.target.value as GuiFontFamily } })}>
                {fontOptions.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}
              </select>
            </Field>
            <FontLivePreview family={document.canvas.titleFontFamily} color="#404040" bold={document.canvas.titleBold} shadow={document.canvas.titleShadow} customFonts={document.customFonts} />
            <label className="inspector-checkbox"><input type="checkbox" checked={document.canvas.titleBold} onChange={(event) => onDocumentChange({ canvas: { ...document.canvas, titleBold: event.target.checked } })} /> GUI 제목 굵게</label>
            <label className="inspector-checkbox"><input type="checkbox" checked={document.canvas.titleShadow} onChange={(event) => onDocumentChange({ canvas: { ...document.canvas, titleShadow: event.target.checked } })} /> GUI 제목 그림자</label>
            <div className="font-fallback-note">기본 추천은 맑은 고딕입니다. 이 설정은 GUI 제목·인벤토리 제목·슬롯 툴팁의 편집기 표시 글꼴입니다. 실제 게임에서 같은 글꼴을 쓰려면 대상 플러그인과 리소스팩에 해당 폰트 및 한글 글리프가 포함되어야 합니다.</div>
            <Field label="인벤토리 행 수">
              <select value={document.rows} onChange={(event) => onDocumentChange({ rows: Number(event.target.value) })}>
                {[1, 2, 3, 4, 5, 6].map((rows) => <option key={rows} value={rows}>{rows}행 · {rows * 9}칸</option>)}
              </select>
            </Field>
            <label className="inspector-checkbox player-inventory-setting">
              <input type="checkbox" checked={document.canvas.showPlayerInventory} onChange={(event) => onPlayerInventoryToggle(event.target.checked)} />
              플레이어 인벤토리 포함
            </label>
            <div className="inspector-tip">켜면 체스트 아래에 플레이어 메인 인벤토리 27칸과 핫바 9칸이 표시됩니다. 끄면 슬롯과 제목은 숨기고 하단 프레임 7px만 남깁니다.</div>
              </div>
            </details>
          </div>
          <div className="inspector-section help-section">
            <h3>작업 안내</h3>
            <p>왼쪽 아이템 탭에서 재료를 선택한 뒤 아이템 배치 도구로 슬롯에 놓으세요.</p>
            <p>선택 / 이동 도구에서는 이미 배치한 슬롯을 드래그해 캔버스 좌표를 조정할 수 있습니다.</p>
            <p>게임 인벤토리 슬롯 번호와 픽셀 X/Y 위치는 서로 독립적으로 관리됩니다.</p>
          </div>
        </div>
      )}
    </aside>
  );
}
export const InspectorPanel = memo(InspectorPanelComponent);
