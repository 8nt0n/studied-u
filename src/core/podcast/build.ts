// Turns a script into a finished podcast task: speech → samples → word timing → MP3 in the data folder. The task only
// exists once its audio is saved, so a session never meets a podcast without sound on this device.

import type { AIResult, SpeechTurn } from "../ai/types";
import type { Task } from "../model/task";
import { PODCAST_SPEAKERS } from "../prompts/podcast-script";
import { hashText } from "../scan/hash";
import type { PodcastScript } from "../tasks/ai";
import { validatePayload } from "../tasks/validate";
import { encodeMp3 } from "./mp3";
import { alignWords } from "./timing";
import { decodeBase64, parseSpeech } from "./wav";

export const PODCAST_AUDIO_DIR = "audio";

const VOICES: Readonly<Record<(typeof PODCAST_SPEAKERS)[number], string>> = { Lina: "Kore", Tom: "Puck" };
/** On top of the audio: finding the point blocks, pausing, moving on. */
const EXTRA_SECONDS = 25;

export interface PodcastStudio {
  /** False without a Gemini key. */
  available(): boolean;
  speak(turns: readonly SpeechTurn[], voices: Readonly<Record<string, string>>): Promise<AIResult<{ data: string; mimeType: string }>>;
  saveAudio(path: string, bytes: Uint8Array): Promise<void>;
}

const failed = (detail: string, retryable: boolean): Error => Object.assign(new Error(`[studied-u] podcast failed: ${detail}`), { retryable });

export async function recordPodcast(studio: PodcastStudio, statId: string, script: PodcastScript, created: string): Promise<Task & { type: "podcast" }> {
  const speech = await studio.speak(script.turns.map((t) => ({ speaker: PODCAST_SPEAKERS[t.speaker], text: t.text })), VOICES);
  if (!speech.ok) throw failed(`${speech.reason}: ${speech.detail}`, speech.reason === "http");
  const pcm = parseSpeech(decodeBase64(speech.value.data), speech.value.mimeType);
  if (!pcm) throw failed(`unreadable audio (${speech.value.mimeType})`, false);

  const id = `podcast-${statId}-${hashText(JSON.stringify(script.turns)).slice(0, 6)}`;
  const durationMs = Math.round((pcm.samples.length / pcm.rate) * 1000);
  const payload = { ...script, audio: `${PODCAST_AUDIO_DIR}/${id}.mp3`, durationMs, timing: alignWords(pcm.samples, pcm.rate, script.turns.map((t) => t.text)) };
  const problems = validatePayload("podcast", payload);
  if (problems.length) throw failed(problems.join("; "), false);

  await studio.saveAudio(payload.audio, await encodeMp3(pcm));
  return { id, type: "podcast", statIds: [statId], level: 0, estSeconds: Math.ceil(durationMs / 1000) + EXTRA_SECONDS, payload, source: "ai", created };
}
