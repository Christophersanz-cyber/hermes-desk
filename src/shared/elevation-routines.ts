export type ElevationRoutineTemplate = {
  id: string;
  name: string;
  match: string;
  prompt: string;
  description: string;
};

export const ELEVATION_ROUTINE_TEMPLATES: ElevationRoutineTemplate[] = [
  {
    id: "elevation-morning-digest",
    name: "Morning Deal & Checklist Digest",
    match: "elevation morning digest",
    description: "Weekday summary of open engagements, upcoming closing dates, and missing checklist items.",
    prompt:
      "When the user message includes \"elevation morning digest\", summarize all open Elevation HFC engagements: stage, closing date, and checklist items still requested or uploaded. Keep it brief and actionable for a weekday morning review.",
  },
  {
    id: "elevation-stale-upload-watch",
    name: "Stale Client Upload Watch",
    match: "elevation stale upload watch",
    description: "Flags engagements with requested checklist items older than five days.",
    prompt:
      "When the user message includes \"elevation stale upload watch\", list Elevation HFC engagements where checklist items have been in requested status for more than five days. Include business name, item title, and suggested follow-up.",
  },
];