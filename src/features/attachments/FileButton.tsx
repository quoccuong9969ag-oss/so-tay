import { useRef } from 'react';

/** Nút chọn ảnh hoặc file. Trên iPhone mở bảng chọn Thư viện ảnh, Chụp ảnh, Chọn tệp. */
export function FileButton({ onFiles, busy }: { onFiles: (files: File[]) => void; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-label="Chèn ảnh hoặc file"
        title="Chèn ảnh hoặc file"
        disabled={busy}
        onClick={() => input.current!.click()}
      >
        <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM7 17l3.5-4.5 2.5 3 2-2.5 2.5 4z" />
        </svg>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ''; // để chọn lại đúng file này vẫn được
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
