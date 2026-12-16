import type { ActivityInput, Status } from "./schemas";

export interface Preset {
  id: string;
  label: string;
  status: Status;
  activity: ActivityInput | null;
}

const play = (name: string, details?: string): ActivityInput => ({ kind: "playing", name, details, elapsed: true });

export const PRESETS: readonly Preset[] = [
  { id: "valorant", label: "Valorant", status: "online", activity: play("VALORANT") },
  { id: "minecraft", label: "Minecraft", status: "online", activity: play("Minecraft") },
  { id: "cs2", label: "Counter-Strike 2", status: "online", activity: play("Counter-Strike 2") },
  { id: "lol", label: "League of Legends", status: "online", activity: play("League of Legends") },
  { id: "gtav", label: "GTA V", status: "online", activity: play("Grand Theft Auto V") },
  { id: "spotify", label: "Spotify", status: "online", activity: { kind: "listening", name: "Spotify", elapsed: false } },
  { id: "working", label: "Working", status: "online", activity: { kind: "custom", name: "Working", state: "💼 Working", elapsed: false } },
  { id: "dnd", label: "Do Not Disturb", status: "dnd", activity: { kind: "custom", name: "Do Not Disturb", state: "⛔ Do not disturb", elapsed: false } },
];
