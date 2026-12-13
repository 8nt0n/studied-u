// What the Home screen shows (mockups Homepage-sidebar-extended.png / -retracted.png, plan §8.1).
// Owned by the Home screen agent: refine freely, but keep the shared types in ./common.ts stable.
import type { EmojiFile, IsoDate, MonthVM, QuoteVM, SessionKind } from "./common";

export interface HomeVM {
  /** The app's "today" (fake data: 2026-10-23, a Friday). */
  today: IsoDate;
  sidebar: SidebarVM;
  /** "Studied.u?" under the feather logo. */
  title: string;
  /** Quote of the day under the title (same all day, from quotes.json later). */
  quote: QuoteVM;
  /** Stats / Plan / Focus cards; clicking one fills the prompt box (plan §8.1). */
  templates: PromptTemplateVM[];
  /** Grey text in the empty prompt box. */
  promptPlaceholder: string;
  /** New users only: the next setup step (button under the templates). */
  start?: { number: number; of: number; label: string; route: string; params: Record<string, string> } | null;
}

export interface SidebarVM {
  /** Section titles as drawn ("Stats", "Calendar", "Achievements", "TO-DO’s", "Upcoming"). */
  labels: {
    stats: string;
    calendar: string;
    achievements: string;
    todos: string;
    upcoming: string;
  };
  /** Mini calendar = the current month only, drawn like the Calendar page (vision note). */
  miniCalendar: MonthVM;
  streak: StreakVM;
  trophies: TrophiesLinkVM;
  /** "Today" and "Tomorrow" groups. */
  todos: TodoDayVM[];
  upcoming: UpcomingVM[];
}

export interface StreakVM {
  days: number;
  /** "37 Days" / "Streak" */
  valueLabel: string;
  caption: string;
  icon: EmojiFile;
}

export interface TrophiesLinkVM {
  title: string;
  /** Blue "View" button -> trophies route. */
  actionLabel: string;
  icon: EmojiFile;
}

export interface TodoDayVM {
  /** "Today" / "Tomorrow" */
  label: string;
  date: IsoDate;
  /** "23.10.2026" */
  dateLabel: string;
  items: TodoItemVM[];
}

export interface TodoItemVM {
  id: string;
  kind: SessionKind;
  /** "Daily", "Test Prep - Computer Science", "Wrap - Up" */
  title: string;
  minutes: number;
  /** "Friday" */
  weekday: string;
  icon: EmojiFile;
  /** Finished sessions are drawn faded (Wrap - Up in the mockup). */
  done: boolean;
  /** Tap = start this session (route "session", param id). */
  sessionId: string;
}

export interface UpcomingVM {
  id: string;
  /** Opens the calendar with this event selected (route "calendar", params event + day). */
  eventId: string;
  /** "Test - Informatik Systeme" */
  title: string;
  /** Number in the purple square. */
  daysLeft: number;
  /** "Monday" */
  weekday: string;
  date: IsoDate;
  /** "26.10.2026" */
  dateLabel: string;
  /** The exam has a quiz pack ("Practise pack" on its page, plan §15.4). */
  pack?: boolean;
}

export type PromptTemplateIcon =
  | { type: "emoji"; file: EmojiFile }
  /** The green progress ring used by the Stats card (same ring as the month circle), value 0..1. */
  | { type: "ring"; value: number };

export interface PromptTemplateVM {
  id: "stats" | "plan" | "focus";
  title: string;
  icon: PromptTemplateIcon;
  /** Text put into the prompt box; [brackets] become fields to fill in. */
  text: string;
}
