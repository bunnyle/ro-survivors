// The cloud-save store interface.
//
// The Worker only talks to the store through openStore(env), and only uses the
// methods listed below. Today they run in the GameStore Durable Object
// (./store-do.mjs) on Cloudflare. To move accounts and saves to a NAS later,
// write a class with the same methods that calls the NAS over HTTPS, return it
// here when env.STORE_BACKEND === "nas", and copy the data across with
// GET /gm/api/export. Nothing else in the Worker or the game has to change.
//
//   createPlayer({name, nameKey, passHash, salt, country, recovery, recoveryHash, recoverySalt}) -> {id} | {error: "taken"}
//   findPlayer(nameKey)                      -> {id, name, passHash, salt, banned, banReason, recovery, recoveryHash, recoverySalt} | null
//   createTicket(ticketHash, playerId, ttlMs), useTicket(ticketHash) -> playerId | null (one use)
//   touchPlayer(id, {country, login})
//   createSession(tokenHash, playerId, ttlMs)
//   getSession(tokenHash)                    -> {id, name, banned, banReason, gm} | null
//   deleteSession(tokenHash)
//   getSave(playerId)                        -> {rev, data (JSON text) | null, updated, updatedBy}
//   putSave(playerId, {baseRev, data, summary, by, force}) -> {rev} | {conflict, rev, data, updatedBy}
//   recordVisit(day, [[kind, value], ...])
//   allow(key, limit, windowMs)              -> boolean (rate limit)
//   countLimit(key) -> number, underLimit(key, limit) -> boolean
//   getSetting(key) / setSetting(key, value)
//   stats(), visitsReport(fromDay), listPlayers({q, limit, offset, sort}), getPlayer(id) (both include recovery: ''|'set'|'declined'),
//   getSaveVersion(id, rev), setBanned(id, banned, reason), setPassword(id, passHash, salt),
//   renamePlayer(id, name, nameKey), deletePlayer(id), log(action, playerId, detail),
//   setGm(id, gm), findPlayers(q, limit) -> [{id, name, characters: [name]}], findPlayerById(id) -> {id, name, banned, gm} | null,
//   listLog(limit), exportAll(),
//   addFlag(playerId, rev, reasons) -> {id, repeat}, listFlags({open, limit, playerId}), clearFlags(playerId) -> count
//     (stats() also returns flagged and feedbackUnread; listPlayers rows have flags, getPlayer has flags: [...]),
//   addFeedback({playerId, name, category, text, country, lang, device, version}) -> {id},
//   listFeedback({unread, limit, offset}) -> {total, rows}, setFeedbackRead(id, read), deleteFeedback(id)
export function openStore(env) {
  const backend = String(env.STORE_BACKEND ?? "cloudflare");
  if (backend !== "cloudflare") throw new Error(`Unknown STORE_BACKEND ${backend}`);
  return env.STORE.get(env.STORE.idFromName("game-store-v1"));
}
