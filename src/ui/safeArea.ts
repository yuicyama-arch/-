/** 画面左右の切り欠き(Dynamic Island など)の幅(px)。index.html の CSS 変数から読む */
export function safeArea(): { left: number; right: number } {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
  return { left: read('--safe-left'), right: read('--safe-right') };
}
