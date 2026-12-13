// Fake data for the Session screen: fakeSession reproduces TODO.png, fakeSessionWarning reproduces
// TODO-notification.png (5 s left, toast showing, Spiralmodell at 0:05min, green line a bit longer).
// Labels show the time LEFT (see src/ui/session/format.ts). Kept from the mockup on purpose: the
// Informatik header reads 1:19 min in both PNGs although the task ran 31 s further in the second one.
import type { AIRouter, RoutedResult } from "../../core/ai/router";
import { gradeCalc } from "../../core/calc/grade";
import { wrapQuiz } from "../../core/html/kit";
import type { LogEvent, LogEventInput } from "../../core/model/log";
import type { GradeCalcResponse } from "../../core/prompts/grade-calc";
import type { PlanSubject, SessionPlan, SessionPlanItem } from "../../core/model/session";
import type { Task } from "../../core/model/task";
import { spokenWords } from "../../core/podcast/words";
import { dailySessionId } from "../../core/session/planner";
import { hash32 } from "../../core/session/random";
import { sessionResults } from "../../core/session/results";
import { resumeSession, skip, startSession, submit, tick, type RunnerState, type Step } from "../../core/session/runner";
import type { LabelTermVM, LiveSessionVM, ResultStatVM, SessionService, SessionVM } from "../vm/session";

/** A short talk with invented word times, about 150 words a minute. */
function demoPodcast(): Task {
  const turns: { speaker: 0 | 1; text: string }[] = [
    { speaker: 0, text: "Tom, was genau ist eigentlich eine Definitionslücke?" },
    { speaker: 1, text: "Das ist eine Stelle, an der die Funktion gar keinen Wert hat, weil der Nenner dort null wird." },
    { speaker: 0, text: "Also darf ich da einfach nicht einsetzen?" },
    { speaker: 1, text: "Genau. Durch null teilen geht nicht, deshalb nimmst du diese Stelle aus der Definitionsmenge heraus." },
    { speaker: 0, text: "Und wie finde ich sie?" },
    { speaker: 1, text: "Du setzt den Nenner gleich null und löst nach x auf. Bei x plus eins im Nenner fehlt also minus eins." },
  ];
  let t = 300;
  const timing = turns.map((turn) => {
    const starts = spokenWords(turn.text).map((w) => {
      const at = t;
      t += 120 + w.length * 45;
      return at;
    });
    t += 350;
    return starts;
  });
  return {
    id: "demo-podcast",
    type: "podcast",
    statIds: ["su-def001"],
    level: 0,
    estSeconds: Math.ceil(t / 1000) + 25,
    source: "ai",
    payload: {
      title: "Definitionslücken finden",
      points: [
        { text: "Definitionslücke: Stelle, an der der Nenner null wird", turn: 1 },
        { text: "Diese Stellen fehlen in der Definitionsmenge", turn: 3 },
        { text: "Nenner gleich null setzen und nach x auflösen", turn: 5 },
      ],
      turns,
      audio: "audio/demo-podcast.mp3",
      durationMs: t,
      timing,
    },
  };
}

/** Silence as a playable file, for the preview without any audio in the vault. */
function silentWav(ms: number): Blob {
  const rate = 8000;
  const bytes = Math.round((rate * ms) / 1000) * 2;
  const head = new DataView(new ArrayBuffer(44));
  const put = (at: number, text: string) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF");
  head.setUint32(4, 36 + bytes, true);
  put(8, "WAVEfmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  put(36, "data");
  head.setUint32(40, bytes, true);
  return new Blob([head.buffer, new ArrayBuffer(bytes)], { type: "audio/wav" });
}

const SPIRAL_DIR = "Fächer/\u{1F468}‍\u{1F4BB} Informatik Systeme LK/quizzes/Spiralmodell";

/** The terms array of quizzes/Spiralmodell/index.html, 1:1 (positions in % of main.png). */
const SPIRAL_TERMS: LabelTermVM[] = [
  { name: "Festlegen der Ziele", top: 2.2, left: 2.3, width: 33.9, height: 12.6 },
  { name: "Beurteilen von Alternativen, Risikoanalyse", top: 2.2, left: 67.7, width: 29.6, height: 19.4 },
  { name: "Entwicklung und Test", top: 83.3, left: 67.7, width: 26.3, height: 12.8 },
  { name: "Planung des nächsten Zyklus", top: 83.3, left: 2.3, width: 30.5, height: 12.8 },
  { name: "Kosten", top: 1.9, left: 50.6, width: 5.9, height: 3.3 },
  { name: "Fortschritte", top: 8.1, left: 52.7, width: 9.6, height: 3.3 },
  { name: "Zustimmung durch Überprüfung", top: 41.3, left: 12.9, width: 10.5, height: 10.0 },
  { name: "Prototyp 1", top: 49.1, left: 58.0, width: 6.9, height: 3.0 },
  { name: "Prototyp 2", top: 49.1, left: 65.6, width: 7.0, height: 3.0 },
  { name: "betriebsfähiger Prototyp", top: 44.8, left: 73.4, width: 6.2, height: 7.2 },
  { name: "Anforderungen", top: 52.6, left: 57.9, width: 5.9, height: 10.2 },
  { name: "Grobentwurf", top: 54.4, left: 65.9, width: 5.2, height: 9.3 },
  { name: "Feinentwurf", top: 55.6, left: 74.1, width: 4.7, height: 9.4 },
  { name: "Code", top: 69.1, left: 70.6, width: 4.7, height: 3.5 },
  { name: "Integration", top: 75.2, left: 63.5, width: 9.2, height: 3.9 },
  { name: "Test", top: 80.7, left: 60.4, width: 4.0, height: 3.3 },
  { name: "Implementierung", top: 82.2, left: 50.0, width: 9.2, height: 7.0 },
  { name: "Abnahme", top: 84.3, left: 40.9, width: 8.1, height: 3.3 },
  { name: "Entwicklungsplan", top: 62.6, left: 41.3, width: 8.1, height: 5.6 },
  { name: "Testplanung", top: 73.5, left: 41.8, width: 7.5, height: 3.3 },
];

export const fakeSession: SessionVM = {
  id: "daily-2026-10-23",
  kind: "daily",
  title: "Daily",
  quote: { text: "Excellence, then, is not an act, but a habit.", author: "ARISTOTLE" },
  subjects: [
    {
      id: "informatik",
      name: "Informatik Systeme",
      budgetSeconds: 480,
      remainingSeconds: 79,
      state: "active",
      topics: [
        { id: "wasserfallmodell", name: "Wasserfallmodell", budgetSeconds: 120, remainingSeconds: 0, state: "done" },
        { id: "v-modell", name: "V-Modell", budgetSeconds: 120, remainingSeconds: 0, state: "done" },
        { id: "spiralmodell", name: "Spiralmodell", budgetSeconds: 50, remainingSeconds: 36, state: "active" },
      ],
    },
    {
      id: "geschichte",
      name: "Geschichte",
      budgetSeconds: 180,
      remainingSeconds: 180,
      state: "pending",
      topics: [
        { id: "staatstheorie-hobbes", name: "Staatstheorie Hobbes", budgetSeconds: 60, remainingSeconds: 60, state: "pending" },
        { id: "demokratieformen", name: "Demokratieformen", budgetSeconds: 120, remainingSeconds: 120, state: "pending" },
      ],
    },
    {
      id: "mathe",
      name: "Mathe",
      budgetSeconds: 240,
      remainingSeconds: 240,
      state: "pending",
      topics: [
        {
          id: "nst-gebrochenrational",
          name: "NST. von Gebrochenrationale Fkt.",
          budgetSeconds: 120,
          remainingSeconds: 120,
          state: "pending",
        },
        {
          id: "def-luecken",
          name: "Def-Lücken Gebrochenrationale Fkt.",
          budgetSeconds: 120,
          remainingSeconds: 120,
          state: "pending",
        },
      ],
    },
  ],
  task: {
    taskId: "quiz-spiralmodell",
    subjectName: "Informatik Systeme",
    type: "label",
    label: {
      title: "Interaktives Spiralmodell Quiz",
      prompt: "Finde und klicke auf den gesuchten Begriff:",
      imagePath: `${SPIRAL_DIR}/main.png`,
      imageWidth: 866,
      imageHeight: 540,
      terms: SPIRAL_TERMS,
      target: SPIRAL_TERMS.findIndex((term) => term.name === "Grobentwurf"),
      found: 0,
    },
    html: { vaultPath: `${SPIRAL_DIR}/index.html` },
    estSeconds: 50,
    secondsLeft: 36,
    extended: false,
  },
  toast: null,
};

export const fakeSessionWarning: SessionVM = {
  ...fakeSession,
  subjects: fakeSession.subjects.map((subject) =>
    subject.id !== "informatik"
      ? subject
      : {
          ...subject,
          topics: subject.topics.map((topic) =>
            topic.id === "spiralmodell" ? { ...topic, remainingSeconds: 5 } : topic,
          ),
        },
  ),
  task: { ...fakeSession.task, secondsLeft: 5 },
  toast: { secondsLeft: 5 },
};

// ---- live session demo (Phase 2 preview): one task of each type, driven by the real core runner -----------------

/** Fake "today" of the preview (the same day Home shows). */
export const DEMO_DAY = "2026-10-23";

/** Stat id → text and where it lives, for the Results screen. */
const DEMO_STATS: Record<string, { name: string; where: string }> = {
  "su-spi001": { name: "Spiralmodell: die vier Quadranten eines Zyklus", where: "Informatik Systeme · Spiralmodell" },
  "su-spi002": { name: "Spiralmodell: Prototypen entstehen je Zyklus", where: "Informatik Systeme · Spiralmodell" },
  "su-wfm001": { name: "Wasserfallmodell: Reihenfolge der Phasen", where: "Informatik Systeme · Wasserfallmodell" },
  "su-vmo001": { name: "V-Modell: jede Entwurfsphase hat ihre Testphase", where: "Informatik Systeme · V-Modell" },
  "su-hob001": { name: "Hobbes: Naturzustand als Krieg aller gegen alle", where: "Geschichte · Staatstheorie Hobbes" },
  "su-hob002": { name: "Hobbes: Gesellschaftsvertrag und Leviathan", where: "Geschichte · Staatstheorie Hobbes" },
  "su-dem001": { name: "Direkte vs. repräsentative Demokratie", where: "Geschichte · Demokratieformen" },
  "su-dem002": { name: "Präsidentielles vs. parlamentarisches System", where: "Geschichte · Demokratieformen" },
  "su-nst001": { name: "Nullstellen über die p-q-Formel", where: "Mathe · NST. von Gebrochenrationale Fkt." },
  "su-def001": { name: "Definitionslücken: Nenner gleich null", where: "Mathe · Def-Lücken Gebrochenrationale Fkt." },
};

const DEMO_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font-family:Arial,sans-serif;background:#f4f6f8;color:#2c3e50;display:flex;align-items:center;justify-content:center;height:100vh}
.box{background:#fff;border-radius:14px;box-shadow:0 4px 15px rgba(0,0,0,.08);padding:32px 40px;width:640px;text-align:center}
h2{margin:0 0 8px;font-size:26px}p{font-size:22px;margin:16px 0}
button{font-size:22px;margin:8px;padding:14px 26px;border-radius:10px;border:2px solid #007bff;background:#e6f2ff;color:#007bff;cursor:pointer}
.s{color:#7f8c8d;font-weight:700}
</style></head><body><div class="box"><h2>Spiralmodell Blitz-Quiz</h2><p id="q"></p><div id="a"></div><p class="s" id="s"></p></div>
<script>
var Q=[["Wie viele Quadranten hat ein Zyklus?",["4","3","6"],0],["Was entsteht in jedem Zyklus?",["Ein Prototyp","Nur Doku","Nichts"],0],["Wer hat das Modell 1986 beschrieben?",["Boehm","Royce","Beck"],0]];
var i=0,c=0;function show(){if(i>=Q.length){document.getElementById('q').textContent='Fertig!';document.getElementById('a').innerHTML='';return}
document.getElementById('q').textContent=Q[i][0];var a=document.getElementById('a');a.innerHTML='';Q[i][1].forEach(function(t,k){var b=document.createElement('button');b.textContent=t;b.onclick=function(){if(k===Q[i][2])c++;i++;document.getElementById('s').textContent=c+' / '+Q.length+' richtig';parent.postMessage({type:'studiedu:result',correct:c,total:Q.length,done:i>=Q.length},'*');show()};a.appendChild(b)})}
show();</script></body></html>`;

const spiralBox = (name: string, statId: string) => {
  const t = SPIRAL_TERMS.find((x) => x.name === name)!;
  return { x: t.left / 100, y: t.top / 100, w: t.width / 100, h: t.height / 100, answer: t.name, statId };
};

/** One task of each type (plan §4.1); all pass validateTask. */
export const DEMO_TASKS: Task[] = [
  {
    id: "demo-label",
    type: "label",
    statIds: ["su-spi001", "su-spi002"],
    level: 1,
    estSeconds: 90,
    source: "quiz",
    payload: {
      image: `${SPIRAL_DIR}/main.png`,
      boxes: [
        spiralBox("Festlegen der Ziele", "su-spi001"),
        spiralBox("Beurteilen von Alternativen, Risikoanalyse", "su-spi001"),
        spiralBox("Entwicklung und Test", "su-spi001"),
        spiralBox("Planung des nächsten Zyklus", "su-spi001"),
        spiralBox("Prototyp 1", "su-spi002"),
        spiralBox("betriebsfähiger Prototyp", "su-spi002"),
      ],
    },
  },
  {
    id: "demo-html",
    type: "html",
    statIds: ["su-spi002"],
    level: 1,
    estSeconds: 60,
    source: "you",
    payload: { html: DEMO_HTML },
  },
  {
    id: "demo-order",
    type: "order",
    statIds: ["su-wfm001"],
    level: 1,
    estSeconds: 45,
    source: "ai",
    payload: { prompt: "Bring die Phasen des Wasserfallmodells in die richtige Reihenfolge.", steps: ["Anforderungsanalyse", "Entwurf", "Implementierung", "Test", "Betrieb und Wartung"] },
  },
  {
    id: "demo-mc",
    type: "mc",
    statIds: ["su-vmo001"],
    level: 0,
    estSeconds: 30,
    source: "ai",
    payload: {
      question: "Welche Testphase gehört im V-Modell zum Grobentwurf?",
      options: ["Integrationstest", "Abnahmetest", "Modultest", "Systemtest"],
      correct: [0],
      explanation: "Der Grobentwurf legt die Komponenten fest; der Integrationstest prüft ihr Zusammenspiel.",
    },
  },
  {
    id: "demo-flashcard",
    type: "flashcard",
    statIds: ["su-hob001"],
    level: 1,
    estSeconds: 25,
    source: "card",
    payload: { front: "Wie beschreibt Hobbes den Naturzustand?", back: "Als **Krieg aller gegen alle** (*bellum omnium contra omnes*): ohne Staat ist das Leben „einsam, armselig, ekelhaft, tierisch und kurz“." },
  },
  {
    id: "demo-cloze",
    type: "cloze",
    statIds: ["su-hob002"],
    level: 1,
    estSeconds: 40,
    source: "ai",
    payload: {
      text: "Im Gesellschaftsvertrag übertragen die Menschen ihre Rechte auf einen Souverän, den Hobbes {{0}} nennt. Dafür garantiert er ihnen {{1}}.",
      gaps: [{ answer: "Leviathan" }, { answer: "Sicherheit", variants: ["Frieden", "Schutz"] }],
    },
  },
  {
    id: "demo-match",
    type: "match",
    statIds: ["su-dem001", "su-dem002"],
    level: 1,
    estSeconds: 60,
    source: "ai",
    payload: {
      prompt: "Ordne jedem Begriff die passende Beschreibung zu.",
      pairs: [
        { left: "Direkte Demokratie", right: "Das Volk entscheidet Sachfragen selbst", statId: "su-dem001" },
        { left: "Repräsentative Demokratie", right: "Gewählte Abgeordnete entscheiden", statId: "su-dem001" },
        { left: "Präsidentielles System", right: "Regierungschef wird direkt gewählt", statId: "su-dem002" },
        { left: "Parlamentarisches System", right: "Regierung hängt vom Vertrauen des Parlaments ab", statId: "su-dem002" },
      ],
    },
  },
  {
    id: "demo-short",
    type: "short",
    statIds: ["su-dem002"],
    level: 2,
    estSeconds: 120,
    source: "ai",
    payload: {
      question: "Erkläre, warum im parlamentarischen System Regierung und Parlamentsmehrheit eng zusammenarbeiten.",
      rubric: ["Regierung wird vom Parlament gewählt", "Parlament kann die Regierung abberufen (Misstrauensvotum)", "Mehrheit stützt die Regierung bei Gesetzen"],
      modelAnswer: "Die Regierung wird von der Parlamentsmehrheit gewählt und kann von ihr per Misstrauensvotum abberufen werden. Deshalb ist sie auf diese Mehrheit angewiesen, die ihre Gesetzesvorhaben trägt.",
    },
  },
  {
    id: "demo-numeric",
    type: "numeric",
    statIds: ["su-nst001"],
    level: 1,
    estSeconds: 60,
    source: "ai",
    payload: { question: "Bestimme alle Nullstellen von $f(x) = \\frac{x^2 - x - 6}{x + 1}$.", answers: [3, -2], set: true },
  },
  {
    id: "demo-calc",
    type: "calc",
    statIds: ["su-nst001", "su-def001"],
    level: 2,
    estSeconds: 240,
    source: "quiz",
    payload: {
      question: "Berechne die Nullstellen von $f(x) = \\frac{x^2 + 2x - 8}{x + 1}$.",
      steps: [
        { text: "Zähler gleich null setzen, Nenner merken: $x^2 + 2x - 8 = 0$, $x \\neq -1$", statIds: ["su-def001"] },
        { text: "p-q-Formel mit $p = 2$, $q = -8$: $x_{1,2} = -1 \\pm \\sqrt{1 + 8} = -1 \\pm 3$", points: 2, statIds: ["su-nst001"] },
        { text: "$x_1 = 2$, $x_2 = -4$", statIds: ["su-nst001"] },
        { text: "Nenner bei $2$ und $-4$ ungleich null, also beides Nullstellen", statIds: ["su-def001"] },
      ],
      final: [
        { label: "x_1", value: 2, set: "x" },
        { label: "x_2", value: -4, set: "x" },
      ],
      traps: ["$-\\frac{p}{2}$ mit falschem Vorzeichen ($+1$ statt $-1$)", "$q = -8$ unter der Wurzel als $-8$ statt $+8$"],
      hints: ["Ein Bruch ist null, wenn der Zähler null ist und der Nenner nicht.", "p-q-Formel: $x_{1,2} = -\\frac{p}{2} \\pm \\sqrt{\\left(\\frac{p}{2}\\right)^2 - q}$"],
      checks: [{ kind: "root", f: "(x^2 + 2x - 8)/(x + 1)", final: [0, 1] }],
    },
  },
  {
    id: "demo-explain",
    type: "explain",
    statIds: ["su-def001"],
    level: 0,
    estSeconds: 45,
    source: "ai",
    payload: {
      title: "Definitionslücken",
      markdown:
        "Eine gebrochenrationale Funktion $f(x) = \\frac{p(x)}{q(x)}$ ist überall dort **nicht definiert**, wo der Nenner null wird.\n\nSo findest du sie:\n\n1. Nenner gleich null setzen: $q(x) = 0$\n2. Gleichung lösen\n3. Jede Lösung ist eine Definitionslücke\n\nBeispiel: Bei $\\frac{x^2-4}{x-2}$ ist $x = 2$ eine Lücke (sogar eine hebbare).",
    },
  },
  demoPodcast(),
];

const TOPIC: Record<string, [subject: string, topic: string]> = {
  "demo-label": ["informatik", "spiralmodell"],
  "demo-html": ["informatik", "spiralmodell"],
  "demo-order": ["informatik", "wasserfallmodell"],
  "demo-mc": ["informatik", "v-modell"],
  "demo-flashcard": ["geschichte", "staatstheorie-hobbes"],
  "demo-cloze": ["geschichte", "staatstheorie-hobbes"],
  "demo-match": ["geschichte", "demokratieformen"],
  "demo-short": ["geschichte", "demokratieformen"],
  "demo-numeric": ["mathe", "nst-gebrochenrational"],
  "demo-calc": ["mathe", "nst-gebrochenrational"],
  "demo-explain": ["mathe", "def-luecken"],
  "demo-podcast": ["mathe", "def-luecken"],
};

/** A Daily plan over the demo tasks, grouped like TODO.png (subject → topics), 30 s spare per subject. */
export function demoPlan(day = DEMO_DAY): SessionPlan {
  const items: SessionPlanItem[] = DEMO_TASKS.map((t) => ({
    task: t.id,
    statIds: [...t.statIds],
    subject: TOPIC[t.id]![0],
    topic: TOPIC[t.id]![1],
    estSeconds: t.estSeconds,
    type: t.type,
    level: t.level,
  }));
  const subjects: PlanSubject[] = fakeSession.subjects.map((s) => {
    const its = items.filter((i) => i.subject === s.id);
    const topics = s.topics
      .map((t) => ({ id: t.id, name: t.name, budgetSeconds: its.filter((i) => i.topic === t.id).reduce((a, i) => a + i.estSeconds, 0) }))
      .filter((t) => t.budgetSeconds > 0)
      // Timeline rows in the order the tasks come.
      .sort((a, b) => its.findIndex((i) => i.topic === a.id) - its.findIndex((i) => i.topic === b.id));
    return { id: s.id, name: s.name, budgetSeconds: topics.reduce((a, t) => a + t.budgetSeconds, 0) + 30, topics };
  });
  const minutes = Math.round(subjects.reduce((a, s) => a + s.budgetSeconds, 0) / 60);
  return { kind: "daily", day, items, minutes, subjects };
}

/** Scripted answers of the preview (`--state task=<type>` / `results=1`): mostly right, one skip, one time-out. */
function scriptedAnswer(state: RunnerState, task: Task): Step {
  switch (task.id) {
    case "demo-mc":
      return submit(state, { score: 0 });
    case "demo-cloze":
      return skip(state);
    case "demo-short":
      return tick(state, (task.estSeconds + 1) * 1000);
    case "demo-flashcard":
      return submit(state, { score: 0.9, button: 3 });
    case "demo-explain":
      return submit(state, { score: 1, ratings: {} });
    default:
      return submit(state, { score: task.id === "demo-match" ? 0.75 : 1 });
  }
}

/**
 * Stand-in for the grade_calc job in the preview: all steps right when the result fields are right, else the first
 * mistake is the line where the working first goes wrong (a line with "+1 ±" or the last line). `off` = no AI.
 */
function fakeCalcGrader(off: boolean): Pick<AIRouter, "generateJSON"> {
  return {
    async generateJSON<T>(_job: string, req: { prompt: string }): Promise<RoutedResult<T>> {
      if (off) return { ok: false, reason: "network", detail: "offline (preview)", attempts: [] } as unknown as RoutedResult<T>;
      const steps = [...req.prompt.matchAll(/^\[s(\d+)\]/gm)].map((m) => `s${m[1]}`);
      const working = /<<<\n([\s\S]*)\n>>>/.exec(req.prompt)?.[1] ?? "";
      const right = !/→ wrong/.test(req.prompt) && /→ ok/.test(req.prompt);
      const lines = working.split("\n").filter((l) => l.trim());
      const bad = lines.find((l) => /(^|[^-\d.,])\s*1\s*(\\pm|±)/.test(l)) ?? lines[lines.length - 1] ?? "";
      const value: GradeCalcResponse = right
        ? { steps: steps.map((id) => ({ id, verdict: "ok" })), finalCorrect: true, firstError: null, feedback: "Sauber gerechnet: Ansatz, p-q-Formel und Probe stimmen." }
        : {
            steps: steps.map((id, i) => ({ id, verdict: i === 0 ? "ok" : i === 1 ? "wrong" : "ok" })),
            finalCorrect: false,
            firstError: { excerpt: bad.trim(), category: "Vorzeichen", explanation: "Hier ist das Vorzeichen gekippt: $-\\frac{p}{2}$ ist $-1$, nicht $+1$." },
            feedback: "Der Ansatz mit dem Zähler stimmt. In der p-q-Formel ist dir das Vorzeichen von $\\frac{p}{2}$ verrutscht, danach hast du richtig weitergerechnet.",
          };
      return { ok: true, value, provider: "deepseek", attempts: [] } as unknown as RoutedResult<T>;
    },
  };
}

function stamp(events: LogEventInput[], at: number): LogEvent[] {
  return events.map((e, i) => ({ ...e, t: new Date(at + i).toISOString() }) as LogEvent);
}

export interface FakeSessionOptions {
  now?: () => number;
}

export function createFakeSessionService(options: FakeSessionOptions = {}): SessionService {
  const now = options.now ?? (() => Date.now());
  /** The fake log; it lives as long as the services object, so leaving and coming back resumes. */
  let events: LogEvent[] = [];
  let aiOff = false;
  let finished: RunnerState | null = null;
  const byId = new Map(DEMO_TASKS.map((t) => [t.id, t]));
  const tasks = Object.fromEntries(DEMO_TASKS.map((t) => [t.id, structuredClone(t)]));

  /** Runs the demo plan up to (not including) the first task of `type`, or to the end. */
  function script(until: string | null): void {
    let step = startSession(demoPlan(), dailySessionId(DEMO_DAY));
    const out = [...step.events];
    const t = now() - 3_600_000;
    while (step.state.cursor !== null) {
      const item = step.state.plan.items[step.state.cursor]!;
      if (until && item.type === until) break;
      step = scriptedAnswer(tick(step.state, 8_000).state, byId.get(item.task)!);
      out.push(...step.events);
    }
    events = stamp(out, t);
    finished = step.state.ended ? step.state : null;
  }

  const vm = (step: Step, elapsedMs?: number): LiveSessionVM => ({
    kind: "daily",
    title: "Daily",
    quote: structuredClone(fakeSession.quote),
    step,
    tasks,
    elapsedMs,
  });

  return {
    async open(params) {
      aiOff = params.ai === "off";
      if (params.results === "1") script(null);
      else if (params.task) script(params.task);
      else if (params.fresh === "1") events = [];
      // A finished demo (results=1) opens on the Results screen.
      if (params.results === "1" && finished) return vm({ state: finished, events: [] });
      const resumed = resumeSession(events, { day: DEMO_DAY });
      const left = Number(params.left ?? (params.toast === "1" ? 5 : NaN));
      const step = resumed ?? startSession(demoPlan(), dailySessionId(DEMO_DAY, 1 + events.filter((e) => e.ev === "session_start").length));
      const est = step.state.timer ? step.state.timer.budgetMs : 0;
      return vm(step, Number.isFinite(left) && est ? Math.max(0, est - left * 1000) : undefined);
    },
    log(evs) {
      events.push(...stamp(evs, now()));
    },
    async gradeShort(payload, answer) {
      if (aiOff) return { ok: false, selfRating: true, modelAnswer: payload.modelAnswer, rubric: [...payload.rubric], reason: "offline (preview)" };
      const text = answer.toLowerCase();
      const keys = [["gewählt", "wählt"], ["misstrauen", "abberuf", "abwähl"], ["mehrheit", "gesetz"]];
      const points = payload.rubric.map((rubric, i) => ({
        rubric,
        verdict: (keys[i] ?? []).some((k) => text.includes(k)) ? ("met" as const) : ("missing" as const),
      }));
      const met = points.filter((p) => p.verdict === "met").length;
      const score = Math.round((met / Math.max(1, points.length)) * 100) / 100;
      const feedback = met === points.length ? "Alle Kernpunkte genannt." : `Es fehlt noch: ${points.filter((p) => p.verdict !== "met").map((p) => p.rubric).join("; ")}.`;
      return { ok: true, score, feedback, points };
    },
    async gradeCalc(payload, statIds, input) {
      return gradeCalc(fakeCalcGrader(aiOff), payload, statIds, input);
    },
    async podcastAudio(payload) {
      return URL.createObjectURL(silentWav(payload.durationMs));
    },
    async htmlSource(payload, seed) {
      return wrapQuiz(payload.html ?? `<p style="padding:24px">Quiz file ${payload.file ?? ""} (preview: inline HTML only)</p>`, { seed });
    },
    async results(state) {
      const before = (id: string) => 0.2 + (hash32(id) % 45) / 100;
      const delta = new Map<string, number>();
      state.outcomes.forEach((o, i) => {
        if (!o || o.status === "unreached") return;
        for (const id of state.plan.items[i]!.statIds) {
          const r = o.ratings?.[id];
          const d = o.status !== "answer" ? -0.08 : r === undefined ? 0 : r >= 3 ? 0.14 : r === 2 ? 0.04 : -0.12;
          delta.set(id, (delta.get(id) ?? 0) + d);
        }
      });
      const res = sessionResults(state, before, (id) => Math.max(0, Math.min(1, before(id) + (delta.get(id) ?? 0))));
      const toVm = (s: (typeof res.stats)[number]): ResultStatVM => ({ ...s, name: DEMO_STATS[s.id]?.name ?? s.id, where: DEMO_STATS[s.id]?.where ?? "" });
      return {
        session: res.session,
        title: "Daily",
        up: res.up.map(toVm),
        down: res.down.map(toVm),
        again: res.again.map(toVm),
        same: res.stats.length - res.up.length - res.down.length - res.again.length,
        totals: res.totals,
        repeatly: res.repeatly,
      };
    },
    async offerRepeatly(offer, choice) {
      if (choice === "no") return "No Repeatly this time.";
      return `Repeatly with ${offer.tasks.length} task${offer.tasks.length === 1 ? "" : "s"} noted for ${choice} (built in Phase 4).`;
    },
  };
}
