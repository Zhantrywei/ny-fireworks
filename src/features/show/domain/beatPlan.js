import { AMBIENT_PALETTE } from '../../../config/show.js';

// 按当前 beats（内置或用户上传）生成节拍烟花排程：每拍都打、强拍加大；发射提前 launchDur 秒，让炸开时刻落在拍点上
export function buildBeatPlan({
  beats,
  beatCfg,
  burstXScale = 1,
  showEnd,
  closingAt,
  thanksAt = Infinity,
  rng = Math.random,
  palette = AMBIENT_PALETTE,
}) {
  const plan = [];
  if (!beatCfg || !beatCfg.enabled) return plan;
  if (!beats || !Array.isArray(beats.beats_sec)) return plan;
  const strongBeats = Array.isArray(beats.strong_beats_sec) ? beats.strong_beats_sec : [];
  const { strong, normal, openingQuietUntil, closingAvoidBefore, closingAvoidAfter, thanksQuietBefore, endMargin } = beatCfg;
  const avoidFrom = closingAt - closingAvoidBefore;
  const avoidTo = closingAt + closingAvoidAfter;
  const quietFrom = thanksAt - thanksQuietBefore;
  const randIn = ([a, b]) => a + rng() * (b - a);
  const pickPalette = () => palette[(rng() * palette.length) | 0];
  let strongIdx = 0;

  beats.beats_sec.forEach((time, i) => {
    if (time < openingQuietUntil) return;
    if (time > showEnd - endMargin) return;
    if (time >= avoidFrom && time <= avoidTo) return;
    if (time >= quietFrom) return;
    const isStrong = strongBeats.some((s) => Math.abs(s - time) < 0.02);
    const side = i % 2 === 0 ? -1 : 1;
    let cfg;
    let type;
    let pal;
    if (isStrong) {
      cfg = strong;
      type = strong.types[strongIdx % strong.types.length];
      pal = strong.palettes[strongIdx % strong.palettes.length];
      strongIdx++;
    } else {
      cfg = normal;
      type = normal.types[(rng() * normal.types.length) | 0];
      pal = pickPalette();
    }
    plan.push({
      launchAt: time - cfg.launchDur,
      type,
      pos: [side * randIn(cfg.x) * burstXScale, randIn(cfg.y), randIn(cfg.z)],
      opts: { palette: pal, launchDur: cfg.launchDur, power: cfg.power, scale: cfg.scale },
    });
  });
  return plan;
}
