// Fake data for the Home screen, reproducing Homepage-sidebar-extended.png / -retracted.png.
// Icons are the closest Fluent Emoji 3D files to the mockup's pictures (memo = Test Prep, sports medal = Trophies).
// "Upcoming" is spelled correctly on purpose (the mockup says "Upcomming").
import type { HomeVM } from "../vm/home";
import { fakeOctober } from "./common";

export const fakeHome: HomeVM = {
  today: "2026-10-23",
  title: "Studied.u?",
  quote: {
    text: "let it offend you, that someone could be handed your days and turn them into something greater",
    author: "Seneca",
  },
  templates: [
    { id: "stats", title: "Stats", icon: { type: "ring", value: 0.85 }, text: "show me where im standing in [subject]" },
    {
      id: "plan",
      title: "Plan",
      icon: { type: "emoji", file: "spiral_calendar_3d.png" },
      text: "add [event] to my calendar at [time]",
    },
    {
      id: "focus",
      title: "Focus",
      icon: { type: "emoji", file: "bullseye_3d.png" },
      text: "prepare more exercises for [topic]",
    },
  ],
  promptPlaceholder: "Ask me anything about any subject",
  sidebar: {
    labels: {
      stats: "Stats",
      calendar: "Calendar",
      achievements: "Achievements",
      todos: "TO-DO’s",
      upcoming: "Upcoming",
    },
    miniCalendar: fakeOctober,
    streak: { days: 37, valueLabel: "37 Days", caption: "Streak", icon: "fire_3d.png" },
    trophies: { title: "Trophies", actionLabel: "View", icon: "sports_medal_3d.png" },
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
