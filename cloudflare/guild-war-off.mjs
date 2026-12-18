// Stand-in for server/guild-war.mjs inside the Cloudflare Worker.
// The original guild war server reads its map and saves its rounds as files
// (node:fs), which a Worker cannot do, and it also needs the original author's
// guild accounts. This site runs the party server without guild wars, so only
// the names other modules import are provided here.
export const allowedPoint = () => false;
export const standings = () => [];
export const newRound = () => null;
export const creditCapture = () => false;
export function createGuildWar() {
  throw new Error("Guild wars are not available on this server");
}
