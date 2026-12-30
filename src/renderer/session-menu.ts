import type { MenuEntry, SessionSettings } from "@shared/types";
import { SESSION_COMMANDS, SESSION_OPTIONS } from "../shared/session-commands";
import { formatReminder, PRESETS } from "./reminder-time";
import { TAGS } from "./themes";

/** What the menu needs to know about a session. */
export interface SessionMenuInput {
  /** The tab of an open session. A closed session has none. */
  tab?: { temporary?: boolean };
  detached: boolean;
  /** The model and the effort that the session uses now. */
  settings?: SessionSettings;
  /** The id of the color tag. */
  tag?: string;
  /** The time of a reminder that did not fire yet. */
  reminderAt?: number;
}

const SEPARATOR: MenuEntry = { separator: true };
const RENAME: MenuEntry = { label: "Rename…", action: "rename" };

/** The right-click menu of a session. The main process shows it as a menu of the system. */
export function sessionMenu(input: SessionMenuInput, now: number): MenuEntry[] {
  const { tab, detached, tag, reminderAt, settings } = input;
  return [
    ...(tab
      ? [
          { label: "Go to tab", action: "go" },
          detached
            ? { label: "Dock into the main window", action: "dock" }
            : { label: "Undock into its own window", action: "undock" },
          SEPARATOR,
        ]
      : // An open session has it under "Claude commands".
        [RENAME]),
    { label: "Color", items: colorEntries(tag) },
    {
      label:
        reminderAt === undefined
          ? "Set reminder"
          : `Reminder at ${formatReminder(reminderAt, now)}`,
      items: [
        ...PRESETS.map((preset) => ({
          label: preset.label,
          action: `reminder:${preset.id}`,
        })),
        { label: "Pick a time…", action: "reminder:custom" },
        ...(reminderAt === undefined
          ? []
          : [SEPARATOR, { label: "Cancel reminder", action: "reminder:none" }]),
      ],
    },
    ...(tab
      ? [
          { label: "Claude commands", items: commandEntries(settings) },
          SEPARATOR,
          {
            label: tab.temporary ? "Keep this session" : "Make temporary",
            action: "temporary",
          },
          { label: "Close tab", action: "close" },
        ]
      : [SEPARATOR, { label: "Delete session…", action: "delete" }]),
  ];
}

function colorEntries(current: string | undefined): MenuEntry[] {
  return [
    ...TAGS.map((tag) => ({
      label: tag.title,
      action: `color:${tag.id}`,
      color: tag.color,
      marked: tag.id === current,
    })),
    SEPARATOR,
    { label: "No color", action: "color:none" },
  ];
}

/** A model comes as an id or a name with a version, so one of its words must match. */
function isCurrent(id: string, current = ""): boolean {
  return current
    .toLowerCase()
    .split(/[^a-z]+/)
    .includes(id);
}

function commandEntries(settings: SessionSettings = {}): MenuEntry[] {
  return [
    RENAME,
    { label: "Branch session", action: "branch" },
    SEPARATOR,
    ...SESSION_OPTIONS.map((option) => ({
      label: option.label,
      items: [
        { label: "Also the default for new sessions" },
        SEPARATOR,
        ...option.values.map((value) => ({
          label: value.label,
          action: `command:${option.id}:${value.id}`,
          checked: isCurrent(value.id, settings[option.id]),
        })),
      ],
    })),
    SEPARATOR,
    ...SESSION_COMMANDS.map((command) => ({
      label: command.label,
      action: `command:${command.id}`,
      hint: command.hint,
    })),
  ];
}
