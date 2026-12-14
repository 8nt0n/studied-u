import { trk } from "../../core/i18n";
// Wrap-Up screen constants (the icons come from the journal module, the note stores 1–5).
export { MOOD_ICONS } from "../../core/reflection/journal";

export const MOOD_LABELS = [trk("Very bad"), trk("Bad"), trk("Okay"), trk("Good"), trk("Very good")];
export const SCALE_POINTS = [1, 2, 3, 4, 5] as const;
