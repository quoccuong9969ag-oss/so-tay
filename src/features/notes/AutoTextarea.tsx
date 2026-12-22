import { type Ref, type TextareaHTMLAttributes, useLayoutEffect, useRef } from 'react';

export interface InputInfo {
  separate: boolean;
  composing: boolean;
}

interface Props extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  value: string;
  onText: (value: string, info: InputInfo, el: HTMLTextAreaElement) => void;
  inputRef?: Ref<HTMLTextAreaElement>;
}

/** Ô nhập nhiều dòng tự cao theo nội dung. */
export function AutoTextarea({ value, onText, inputRef, ...rest }: Props) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current!.querySelector('textarea')!;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value]);

  return (
    <div ref={box} className="auto-textarea">
      <textarea
        rows={1}
        {...rest}
        ref={inputRef}
        value={value}
        onChange={(e) => {
          const { inputType = '', isComposing = false } = e.nativeEvent as Partial<InputEvent>;
          const separate = /^(insertFrom(Paste|Drop)|deleteBy(Cut|Drag))/.test(inputType);
          onText(e.target.value, { separate, composing: isComposing }, e.target);
        }}
      />
    </div>
  );
}
