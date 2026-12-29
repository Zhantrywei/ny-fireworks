import { TEXT_COLOR_THEMES } from '../../../config/show.js';
import { makeTextPattern, makeSheepPattern } from '../../stage/render/patterns.js';
import { pickThemeIndex } from '../domain/themePicker.js';

// 预生成文字 / 小羊粒子图案（随横竖屏布局重建；文字与小羊按配色主题惰性缓存）
export function createShowPatterns({ stage }) {
  let patterns = {};
  let sheepPatterns = [];
  let themePatterns = [];
  let themeSheepPatterns = [];
  let currentTheme = null;
  let themeIndex = -1;

  function buildTextPatterns(theme) {
    const layout = stage.layout;
    const ts = layout.textStyle;
    const fontStack = ts.fontStack;
    return {
      3: makeTextPattern('3', { ...ts.countdown, colors: [theme.countdown[0]], fontStack }),
      2: makeTextPattern('2', { ...ts.countdown, colors: [theme.countdown[1]], fontStack }),
      1: makeTextPattern('1', { ...ts.countdown, colors: [theme.countdown[2]], fontStack }),
      line1: makeTextPattern('2027', { ...ts.line1, colors: theme.line1, fontStack }),
      line2: makeTextPattern('新年快乐', { ...ts.line2, colors: theme.line2, fontStack }),
      thanks1: makeTextPattern('2027', { ...ts.line1, colors: theme.thanks[0], fontStack }),
      thanks2: makeTextPattern('皆得所愿', { ...ts.line2, colors: theme.thanks[1], fontStack }),
    };
  }

  function buildSheepPatterns(theme) {
    const sheep = stage.layout.sheep;
    return sheep.variants.map((v, i) =>
      makeSheepPattern({ ...sheep.pattern, ...v, colors: theme.sheep?.[i] ?? v.colors }),
    );
  }

  function rebuild() {
    const layout = stage.layout;
    themePatterns = TEXT_COLOR_THEMES.map(() => null);
    themeSheepPatterns = TEXT_COLOR_THEMES.map(() => null);
    sheepPatterns = layout.sheep.variants.map((v) => makeSheepPattern({ ...layout.sheep.pattern, ...v }));
  }

  function pickThemePatterns(rng = Math.random) {
    const idx = pickThemeIndex(TEXT_COLOR_THEMES.length, themeIndex, rng);
    if (idx < 0) return;
    themeIndex = idx;
    currentTheme = TEXT_COLOR_THEMES[idx];
    if (!themePatterns[idx]) themePatterns[idx] = buildTextPatterns(currentTheme);
    if (!themeSheepPatterns[idx]) themeSheepPatterns[idx] = buildSheepPatterns(currentTheme);
    patterns = themePatterns[idx];
    sheepPatterns = themeSheepPatterns[idx];
  }

  stage.onLayoutChange(rebuild);

  return {
    rebuild,
    pickThemePatterns,
    getPatterns: () => patterns,
    getSheepPatterns: () => sheepPatterns,
    getCurrentTheme: () => currentTheme,
    getThemeIndex: () => themeIndex,
  };
}
