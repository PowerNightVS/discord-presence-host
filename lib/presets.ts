import type { ActivityInput, Status } from "./schemas";

/**
 * A preset fills the presence form. `activity.name` must be the game's exact title as
 * Discord's application registry returns it; `label` is only the chip text.
 *
 * Application IDs verified 2026-12-16 against GET https://discord.com/api/v9/applications/<id>/rpc.
 * Spotify uses 207646673902501888 ("StreamKit Overlay"), the app Discord's own Spotify card is built on.
 */
export interface Preset {
  id: string;
  label: string;
  status: Status;
  activity: ActivityInput | null;
}

const play = (name: string, applicationId?: string): ActivityInput => ({ kind: "playing", name, applicationId, elapsed: true });

export const PRESETS: readonly Preset[] = [
  { id: "valorant", label: "Valorant", status: "online", activity: play("VALORANT", "700136079562375258") },
  { id: "minecraft", label: "Minecraft", status: "online", activity: play("Minecraft", "1402418491272986635") },
  { id: "cs2", label: "Counter-Strike 2", status: "online", activity: play("Counter-Strike 2", "1158877933042143272") },
  { id: "lol", label: "League of Legends", status: "online", activity: play("League of Legends", "1402418696126992445") },
  { id: "gtav", label: "GTA V", status: "online", activity: play("Grand Theft Auto V Enhanced", "1421192030440263791") },
  { id: "spotify", label: "Spotify", status: "online", activity: { kind: "listening", name: "Spotify", applicationId: "207646673902501888", elapsed: false } },
  { id: "working", label: "Working", status: "online", activity: { kind: "custom", name: "Working", state: "💼 Working", elapsed: false } },
  { id: "dnd", label: "Do Not Disturb", status: "dnd", activity: { kind: "custom", name: "Do Not Disturb", state: "⛔ Do not disturb", elapsed: false } },
];
