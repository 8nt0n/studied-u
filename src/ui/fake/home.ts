// Fake data for the Home screen, reproducing Homepage-sidebar-extended.png / -retracted.png.
// Icons are the closest Fluent Emoji 3D files to the mockup's pictures (memo = Test Prep, sports medal = Trophies).
// "Upcoming" is spelled correctly on purpose (the mockup says "Upcomming").
import type { HomeVM } from "../vm/home";
import { fakeOctober } from "./common";
import { tr, trk } from "../../core/i18n";

export const fakeHome: HomeVM = {
  today: "2026-10-23",
  title: "Studied.u?",
  quote: {
    text: "let it offend you, that someone could be handed your days and turn them into something greater",
    author: "Seneca",
  },
  templates: [
    { id: "stats", title: trk("Stats"), icon: { type: "ring", value: 0.85 }, text: trk("show me where im standing in [subject]") },
    {
      id: "plan",
      title: trk("Plan"),
      icon: { type: "emoji", file: "spiral_calendar_3d.png" },
      text: trk("add [event] to my calendar at [time]"),
    },
    {
      id: "focus",
      title: "Focus",
      icon: { type: "emoji", file: "bullseye_3d.png" },
      text: trk("prepare more exercises for [topic]"),
    },
  ],
  promptPlaceholder: trk("Ask me anything about any subject"),
  sidebar: {
    labels: {
      stats: trk("Stats"),
      calendar: trk("Calendar"),
      achievements: trk("Achievements"),
      todos: trk("TO-DO’s"),
      upcoming: trk("Upcoming"),
    },
    miniCalendar: fakeOctober,
    streak: { days: 37, valueLabel: "37 Days", caption: trk("Streak"), icon: "fire_3d.png" },
    trophies: { title: trk("Trophies"), actionLabel: trk("View"), icon: "sports_medal_3d.png" },
    todos: [
      {
        label: "Today",
        date: "2026-10-23",
        dateLabel: "23.10.2026",
        items: [
          {
            id: "todo-daily-1023",
            kind: "daily",
            title: "Daily",
            minutes: 15,
            weekday: "Friday",
            icon: "desktop_computer_3d.png",
            done: false,
            sessionId: "daily-2026-10-23",
          },
          {
            id: "todo-testprep-1023",
            kind: "testprep",
            title: "Test Prep - Computer Science",
            minutes: 14,
            weekday: "Friday",
            icon: "memo_3d.png",
            done: false,
            sessionId: "testprep-informatik-2026-10-23",
          },
        ],
      },
      {
        label: "Tomorrow",
        date: "2026-10-24",
        dateLabel: "24.10.2026",
        items: [
          {
            id: "todo-daily-1024",
            kind: "daily",
            title: "Daily",
            minutes: 12,
            weekday: "Saturday",
            icon: "desktop_computer_3d.png",
            done: false,
            sessionId: "daily-2026-10-24",
          },
          {
            id: "todo-testprep-1024",
            kind: "testprep",
            title: "Test Prep - Computer Science",
            minutes: 17,
            weekday: "Saturday",
            icon: "memo_3d.png",
            done: false,
            sessionId: "testprep-informatik-2026-10-24",
          },
          {
            id: "todo-wrapup-1024",
            kind: "wrapup",
            title: "Wrap - Up",
            minutes: 5,
            weekday: "Saturday",
            icon: "check_mark_button_3d.png",
            done: true,
            sessionId: "wrapup-2026-W43",
          },
        ],
      },
    ],
    upcoming: [
      {
        id: "upcoming-informatik-systeme",
        eventId: "exam-informatik-systeme",
        title: "Test - Informatik Systeme",
        daysLeft: 3,
        weekday: "Monday",
        date: "2026-10-26",
        dateLabel: "26.10.2026",
      },
    ],
  },
};

/** The fixed Home texts (the trk() keys above) in the current language; the real Home uses them too. */
export function localizeHome(h: HomeVM): HomeVM {
  const { sidebar } = h;
  return {
    ...h,
    templates: h.templates.map((t) => ({ ...t, title: tr(t.title), text: tr(t.text) })),
    promptPlaceholder: tr(h.promptPlaceholder),
    sidebar: {
      ...sidebar,
      labels: Object.fromEntries(Object.entries(sidebar.labels).map(([k, v]) => [k, tr(v)])) as HomeVM["sidebar"]["labels"],
      streak: { ...sidebar.streak, caption: tr(sidebar.streak.caption) },
      trophies: { ...sidebar.trophies, title: tr(sidebar.trophies.title), actionLabel: tr(sidebar.trophies.actionLabel) },
    },
  };
}
