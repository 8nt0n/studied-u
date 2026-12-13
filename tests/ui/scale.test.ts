import { describe, expect, it } from "vitest";
import { CANVAS_HEIGHT, CANVAS_WIDTH, computeFit, computePhoneFit, isKeyboardSqueeze, isPhoneContainer, keyboardFit, PHONE_WIDTH, toCanvasPoint } from "../../src/ui/scale";

describe("computeFit", () => {
  it("is 1:1 at the design size", () => {
    expect(computeFit(1920, 1080)).toEqual({
      scale: 1,
      width: 1920,
      height: 1080,
      offsetX: 0,
      offsetY: 0,
      portrait: false,
    });
  });

  it("fits the emulator view (1280x744 after Obsidian chrome is hidden) by width", () => {
    const fit = computeFit(1280, 744);
    expect(fit.scale).toBeCloseTo(2 / 3, 10);
    expect(fit.width).toBeCloseTo(1280, 10);
    expect(fit.height).toBeCloseTo(720, 10);
    expect(fit.offsetX).toBe(0);
    expect(fit.offsetY).toBe(12); // (744 - 720) / 2: letterbox top and bottom
    expect(fit.portrait).toBe(false);
  });

  it("letterboxes left/right when the container is wider than 16:9", () => {
    const fit = computeFit(2560, 1080);
    expect(fit.scale).toBe(1);
    expect(fit.offsetX).toBe(320);
    expect(fit.offsetY).toBe(0);
  });

  it("letterboxes top/bottom for a 16:10 window (1280x800)", () => {
    const fit = computeFit(1280, 800);
    expect(fit.scale).toBeCloseTo(0.6667, 4);
    expect(fit.offsetY).toBe(40);
  });

  it("scales up on large screens", () => {
    expect(computeFit(3840, 2160).scale).toBe(2);
  });

  it("flags portrait containers", () => {
    const fit = computeFit(800, 1280);
    expect(fit.portrait).toBe(true);
    expect(fit.scale).toBeCloseTo(800 / CANVAS_WIDTH, 10);
  });

  it("square containers are not portrait", () => {
    expect(computeFit(1000, 1000).portrait).toBe(false);
  });

  it("returns a zero fit for empty or invalid containers", () => {
    for (const [w, h] of [
      [0, 0],
      [100, 0],
      [-5, 300],
      [Number.NaN, 400],
    ]) {
      expect(computeFit(w, h)).toEqual({ scale: 0, width: 0, height: 0, offsetX: 0, offsetY: 0, portrait: false });
    }
  });

  it("supports other canvas sizes (e.g. the 1000x1000 task square)", () => {
    const fit = computeFit(500, 800, 1000, 1000);
    expect(fit.scale).toBe(0.5);
    expect(fit.offsetY).toBe(150);
  });

  it("uses the 1920x1080 design size", () => {
    expect([CANVAS_WIDTH, CANVAS_HEIGHT]).toEqual([1920, 1080]);
  });
});

describe("toCanvasPoint", () => {
  it("maps client pixels back to canvas pixels", () => {
    const fit = computeFit(1280, 800);
    const p = toCanvasPoint(fit, 640, 400);
    expect(p.x).toBeCloseTo(960, 6);
    expect(p.y).toBeCloseTo(540, 6);
  });

  it("is safe before the first measurement", () => {
    expect(toCanvasPoint(computeFit(0, 0), 10, 10)).toEqual({ x: 0, y: 0 });
  });
});

describe("keyboard", () => {
  const stable = computeFit(1280, 744); // emulator: scale 2/3, offsetY 12

  it("detects a same-width squeeze only", () => {
    expect(isKeyboardSqueeze(stable, 1280, 408)).toBe(true);
    expect(isKeyboardSqueeze(stable, 1280, 700)).toBe(false);
    expect(isKeyboardSqueeze(stable, 800, 408)).toBe(false);
    expect(isKeyboardSqueeze({ width: 0, height: 0 }, 1280, 408)).toBe(false);
  });

  it("keeps the scale and lifts the prompt box above the keyboard", () => {
    // Home prompt box: canvas y 885..1042; visible 408 px above the keyboard.
    const fit = keyboardFit(stable, 408, { top: 885, bottom: 1042 });
    expect(fit.scale).toBe(stable.scale);
    expect(fit.offsetX).toBe(stable.offsetX);
    expect(fit.offsetY).toBe(Math.round(408 - 16 - 1042 * stable.scale));
    expect(fit.offsetY + 1042 * fit.scale).toBeLessThanOrEqual(408 - 16 + 0.5);
  });

  it("never moves the stage down and keeps the field top visible", () => {
    expect(keyboardFit(stable, 700, { top: 100, bottom: 200 }).offsetY).toBe(stable.offsetY);
    const tall = keyboardFit(stable, 300, { top: 400, bottom: 1000 });
    expect(tall.offsetY).toBe(Math.round(16 - 400 * stable.scale));
  });
});

describe("phone stage (beta.7)", () => {
  it("a portrait phone is a phone; a tablet in portrait, a square and landscape are not", () => {
    expect(isPhoneContainer(390, 844)).toBe(true);
    expect(isPhoneContainer(360, 740)).toBe(true);
    expect(isPhoneContainer(800, 1280)).toBe(false);
    expect(isPhoneContainer(500, 500)).toBe(false);
    expect(isPhoneContainer(844, 390)).toBe(false);
    expect(isPhoneContainer(0, 0)).toBe(false);
  });
  it("is 600 design px wide, scaled to the width, as tall as the screen, without letterbox", () => {
    const fit = computePhoneFit(390, 844);
    expect(fit).toMatchObject({ scale: 390 / PHONE_WIDTH, offsetX: 0, offsetY: 0, phone: true, portrait: true, stageWidth: PHONE_WIDTH });
    expect(fit.stageHeight! * fit.scale).toBeCloseTo(844);
    expect(computePhoneFit(0, 844).scale).toBe(0);
  });
  it("the keyboard lift works on it as on the big stage", () => {
    const stable = computePhoneFit(390, 844);
    // A field at design y 1100..1160 (container 715..754) with the keyboard leaving 500 px visible.
    const k = keyboardFit(stable, 500, { top: 1100, bottom: 1160 });
    expect(k.scale).toBe(stable.scale);
    expect(k.offsetY).toBe(Math.round(500 - 16 - 1160 * stable.scale));
  });
});
