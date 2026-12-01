import { useMemo, useState } from "react";
import type { GuiDocument } from "../types/gui";
import { generateDeluxeMenusYaml } from "../exporters/deluxemenus";

interface DeluxeMenusExportDialogProps {
  document: GuiDocument;
  onClose: () => void;
}

function safeFileName(value: string): string {
  const normalized = value.trim().replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_");
  return normalized || "mgui_menu";
}

export function DeluxeMenusExportDialog({ document, onClose }: DeluxeMenusExportDialogProps) {
  const [openCommand, setOpenCommand] = useState(safeFileName(document.name).toLowerCase());
  const result = useMemo(() => generateDeluxeMenusYaml(document, openCommand), [document, openCommand]);

  const downloadYaml = () => {
    const blob = new Blob([result.yaml], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = safeFileName(document.name) + ".yml";
    window.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const copyYaml = async () => {
    try {
      await navigator.clipboard.writeText(result.yaml);
    } catch {
      const preview = window.document.querySelector<HTMLTextAreaElement>(".deluxemenus-yaml-preview");
      preview?.focus();
      preview?.select();
    }
  };

  return (
    <div className="export-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="deluxemenus-export-title">
        <header className="export-dialog-header">
          <div>
            <strong id="deluxemenus-export-title">DeluxeMenus YAML 내보내기</strong>
            <span>서버의 plugins/DeluxeMenus/gui_menus 폴더에 저장할 메뉴 설정</span>
          </div>
          <button type="button" className="toolbar-button" onClick={onClose}>닫기</button>
        </header>
        <div className="export-dialog-body">
          <div className="export-dialog-settings">
            <label className="export-field">
              <span>메뉴 열기 명령어</span>
              <input value={openCommand} onChange={(event) => setOpenCommand(event.target.value)} placeholder="예: shop" />
            </label>
            <div className="export-stat">
              <span>내보낼 아이템</span>
              <strong>{result.exportedItemCount}개</strong>
            </div>
          </div>
          {result.errors.length > 0 && (
            <div className="export-message error">
              <strong>내보내기 불가</strong>
              {result.errors.map((message, index) => <p key={index}>{message}</p>)}
            </div>
          )}
          {result.warnings.length > 0 && (
            <div className="export-message warning">
              <strong>확인이 필요한 항목 {result.warnings.length}개</strong>
              <ul>{result.warnings.map((message, index) => <li key={index}>{message}</li>)}</ul>
            </div>
          )}
          <label className="export-preview-label">
            YAML 미리보기
            <textarea className="deluxemenus-yaml-preview" value={result.yaml} readOnly spellCheck={false} />
          </label>
        </div>
        <footer className="export-dialog-footer">
          <button type="button" className="toolbar-button" onClick={() => void copyYaml()}>YAML 복사</button>
          <button type="button" className="toolbar-button primary" onClick={downloadYaml} disabled={result.errors.length > 0}>.yml 다운로드</button>
        </footer>
      </section>
    </div>
  );
}
