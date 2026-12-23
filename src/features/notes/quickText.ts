const KEY = 'so-tay-quick-note';

/** Chữ đang viết dở trong ô ghi nhanh, giữ lại để điện thoại đóng app giữa chừng cũng không mất. */
export const loadQuickText = (): string => localStorage.getItem(KEY) ?? '';
export const saveQuickText = (text: string): void => localStorage.setItem(KEY, text);
export const clearQuickText = (): void => localStorage.removeItem(KEY);
