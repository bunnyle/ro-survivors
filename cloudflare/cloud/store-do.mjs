// GameStore: the Cloudflare implementation of the cloud-save store.
// One SQLite-backed Durable Object holds accounts, sessions, saves, visit
// counts, the GM announcement, the GM audit log, save-check flags and
// player feedback. Every public method here is
// part of the store interface described in ./store.mjs; a NAS backend later only
// has to answer the same calls with the same JSON shapes.
import { DurableObject } from "cloudflare:workers";

const KEEP_VERSIONS = 10;
const now = () => Date.now();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  banned INTEGER NOT NULL DEFAULT 0,
  ban_reason TEXT NOT NULL DEFAULT '',
  logins INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_player ON sessions(player_id);
CREATE TABLE IF NOT EXISTS saves (
  player_id INTEGER PRIMARY KEY,
  rev INTEGER NOT NULL,
  data TEXT NOT NULL,
  size INTEGER NOT NULL,
  summary TEXT NOT NULL DEFAULT '[]',
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'player'
);
CREATE TABLE IF NOT EXISTS save_versions (
  player_id INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (player_id, rev)
);
CREATE TABLE IF NOT EXISTS visits (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, value)
);
CREATE TABLE IF NOT EXISTS limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gm_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  player_id INTEGER,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS save_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  first INTEGER NOT NULL,
  last INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  times INTEGER NOT NULL DEFAULT 1,
  reasons TEXT NOT NULL,
  cleared INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS save_flags_player ON save_flags(player_id, cleared);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  player_id INTEGER,
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  text TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0
);
`;
const KEEP_FLAGS = 2000;
const KEEP_FEEDBACK = 5000;

export class GameStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const statement of SCHEMA.split(";").map(part => part.trim()).filter(Boolean)) this.sql.exec(statement);
    // Added after launch: in-game GM rights per account (set only from /gm).
    try { this.sql.exec("SELECT gm FROM players LIMIT 0"); }
    catch { this.sql.exec("ALTER TABLE players ADD COLUMN gm INTEGER NOT NULL DEFAULT 0"); }
    // Added later: hashed security-question answers for password recovery.
    // recovery is '' (account made before this, or from the in-game panel), 'set' or 'declined'.
    try { this.sql.exec("SELECT recovery FROM players LIMIT 0"); }
    catch {
      this.sql.exec("ALTER TABLE players ADD COLUMN recovery TEXT NOT NULL DEFAULT ''");
      this.sql.exec("ALTER TABLE players ADD COLUMN recovery_hash TEXT NOT NULL DEFAULT ''");
      this.sql.exec("ALTER TABLE players ADD COLUMN recovery_salt TEXT NOT NULL DEFAULT ''");
    }
  }

  one(query, ...args) { return this.sql.exec(query, ...args).toArray()[0] ?? null; }
  all(query, ...args) { return this.sql.exec(query, ...args).toArray(); }

  // ---- accounts ----
  createPlayer({ name, nameKey, passHash, salt, country = "", recovery = "", recoveryHash = "", recoverySalt = "" }) {
    if (this.one("SELECT id FROM players WHERE name_key = ?", nameKey)) return { error: "taken" };
    const t = now();
    this.sql.exec(`INSERT INTO players (name, name_key, pass_hash, salt, created, last_seen, country, logins, recovery, recovery_hash, recovery_salt)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`, name, nameKey, passHash, salt, t, t, country, recovery, recoveryHash, recoverySalt);
    return { id: this.one("SELECT last_insert_rowid() AS id").id };
  }

  findPlayer(nameKey) {
    return this.one(`SELECT id, name, pass_hash AS passHash, salt, banned, ban_reason AS banReason,
      recovery, recovery_hash AS recoveryHash, recovery_salt AS recoverySalt FROM players WHERE name_key = ?`, nameKey);
  }

  // One-time password-reset tickets after correct security answers (hashed, short-lived).
  createTicket(ticketHash, playerId, ttlMs) {
    const t = now();
    this.sql.exec("DELETE FROM settings WHERE key LIKE 'ticket:%' AND json_extract(value, '$.expires') < ?", t);
    this.sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", `ticket:${ticketHash}`, JSON.stringify({ playerId, expires: t + ttlMs }));
  }

  // Returns the player id once, then the ticket is gone.
  useTicket(ticketHash) {
    const row = this.one("SELECT value FROM settings WHERE key = ?", `ticket:${ticketHash}`);
    if (!row) return null;
    this.sql.exec("DELETE FROM settings WHERE key = ?", `ticket:${ticketHash}`);
    const ticket = JSON.parse(row.value);
    return ticket.expires > now() ? ticket.playerId : null;
  }

  touchPlayer(id, { country = "", login = false } = {}) {
    this.sql.exec("UPDATE players SET last_seen = ?, country = CASE WHEN ? = '' THEN country ELSE ? END, logins = logins + ? WHERE id = ?",
      now(), country, country, login ? 1 : 0, id);
  }

  createSession(tokenHash, playerId, ttlMs) {
    const t = now();
    this.sql.exec("DELETE FROM sessions WHERE expires < ?", t);
    this.sql.exec("INSERT INTO sessions (token_hash, player_id, created, expires) VALUES (?, ?, ?, ?)", tokenHash, playerId, t, t + ttlMs);
  }

  getSession(tokenHash) {
    return this.one(`SELECT p.id, p.name, p.banned, p.ban_reason AS banReason, p.gm FROM sessions s JOIN players p ON p.id = s.player_id
      WHERE s.token_hash = ? AND s.expires > ?`, tokenHash, now());
  }

  deleteSession(tokenHash) { this.sql.exec("DELETE FROM sessions WHERE token_hash = ?", tokenHash); }

  // ---- saves ----
  getSave(playerId) {
    const row = this.one("SELECT rev, data, updated, updated_by AS updatedBy FROM saves WHERE player_id = ?", playerId);
    return row ? { rev: row.rev, data: row.data, updated: row.updated, updatedBy: row.updatedBy } : { rev: 0, data: null };
  }

  // baseRev must match the stored rev (0 for none) unless force is set (GM edits).
  putSave(playerId, { baseRev, data, summary = "[]", by = "player", force = false }) {
    const current = this.one("SELECT rev, data, updated_by AS updatedBy FROM saves WHERE player_id = ?", playerId);
    const rev = current?.rev ?? 0;
    if (!force && baseRev !== rev) return { conflict: true, rev, data: current?.data ?? null, updatedBy: current?.updatedBy ?? null };
    const next = rev + 1, t = now();
    this.sql.exec(`INSERT INTO saves (player_id, rev, data, size, summary, updated, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(player_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, size = excluded.size,
      summary = excluded.summary, updated = excluded.updated, updated_by = excluded.updated_by`,
      playerId, next, data, data.length, summary, t, by);
    this.sql.exec("INSERT INTO save_versions (player_id, rev, data, updated, updated_by) VALUES (?, ?, ?, ?, ?)", playerId, next, data, t, by);
    this.sql.exec("DELETE FROM save_versions WHERE player_id = ? AND rev <= ?", playerId, next - KEEP_VERSIONS);
    return { rev: next };
  }

  // ---- save checks (./save-check.mjs) ----
  // The same reasons as the player's newest open flag only bump its count,
  // so a value that stays too high does not add a row on every sync.
  addFlag(playerId, rev, reasons) {
    const text = JSON.stringify(reasons), t = now();
    const last = this.one("SELECT id, reasons FROM save_flags WHERE player_id = ? AND cleared = 0 ORDER BY id DESC LIMIT 1", playerId);
    if (last && last.reasons === text) {
      this.sql.exec("UPDATE save_flags SET last = ?, rev = ?, times = times + 1 WHERE id = ?", t, rev, last.id);
      return { id: last.id, repeat: true };
    }
    this.sql.exec("INSERT INTO save_flags (player_id, first, last, rev, reasons) VALUES (?, ?, ?, ?, ?)", playerId, t, t, rev, text);
    this.sql.exec("DELETE FROM save_flags WHERE id <= (SELECT MAX(id) FROM save_flags) - ?", KEEP_FLAGS);
    return { id: this.one("SELECT last_insert_rowid() AS id").id, repeat: false };
  }

  listFlags({ open = true, limit = 100, playerId = null } = {}) {
    const rows = this.all(`SELECT f.id, f.player_id AS playerId, p.name, f.first, f.last, f.rev, f.times, f.reasons, f.cleared
      FROM save_flags f LEFT JOIN players p ON p.id = f.player_id
      WHERE (? = 0 OR f.cleared = 0) AND (? IS NULL OR f.player_id = ?) ORDER BY f.last DESC LIMIT ?`,
      open ? 1 : 0, playerId, playerId, Math.min(500, limit));
    return rows.map(row => ({ ...row, reasons: JSON.parse(row.reasons) }));
  }

  clearFlags(playerId) {
    const n = this.one("SELECT COUNT(*) AS n FROM save_flags WHERE player_id = ? AND cleared = 0", playerId).n;
    this.sql.exec("UPDATE save_flags SET cleared = 1 WHERE player_id = ? AND cleared = 0", playerId);
    return n;
  }

  // ---- feedback ----
  addFeedback({ playerId = null, name = "", category = "other", text, country = "", lang = "", device = "", version = "" }) {
    this.sql.exec(`INSERT INTO feedback (at, player_id, name, category, text, country, lang, device, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      now(), playerId, name, category, text, country, lang, device, version);
    this.sql.exec("DELETE FROM feedback WHERE id <= (SELECT MAX(id) FROM feedback) - ?", KEEP_FEEDBACK);
    return { id: this.one("SELECT last_insert_rowid() AS id").id };
  }

  listFeedback({ unread = false, limit = 100, offset = 0 } = {}) {
    const rows = this.all(`SELECT id, at, player_id AS playerId, name, category, text, country, lang, device, version, read FROM feedback
      WHERE (? = 0 OR read = 0) ORDER BY id DESC LIMIT ? OFFSET ?`, unread ? 1 : 0, Math.min(200, limit), offset);
    const total = this.one("SELECT COUNT(*) AS n FROM feedback WHERE (? = 0 OR read = 0)", unread ? 1 : 0).n;
    return { total, rows };
  }

  setFeedbackRead(id, read) { this.sql.exec("UPDATE feedback SET read = ? WHERE id = ?", read ? 1 : 0, id); }
  deleteFeedback(id) { this.sql.exec("DELETE FROM feedback WHERE id = ?", id); }

  // ---- traffic ----
  recordVisit(day, entries) {
    for (const [kind, value] of entries) {
      this.sql.exec(`INSERT INTO visits (day, kind, value, count) VALUES (?, ?, ?, 1)
        ON CONFLICT(day, kind, value) DO UPDATE SET count = count + 1`, day, kind, String(value).slice(0, 120));
    }
  }

  // Fixed-window counter: true while under the limit.
  allow(key, limit, windowMs) {
    const t = now();
    const row = this.one("SELECT count, reset FROM limits WHERE key = ?", key);
    if (!row || row.reset <= t) {
      this.sql.exec("INSERT OR REPLACE INTO limits (key, count, reset) VALUES (?, 1, ?)", key, t + windowMs);
      if (Math.random() < 0.02) this.sql.exec("DELETE FROM limits WHERE reset < ?", t);
      return true;
    }
    if (row.count >= limit) return false;
    this.sql.exec("UPDATE limits SET count = count + 1 WHERE key = ?", key);
    return true;
  }

  // Uses so far in the current window of a counter (0 once it has reset).
  countLimit(key) {
    const row = this.one("SELECT count, reset FROM limits WHERE key = ?", key);
    return row && row.reset > now() ? row.count : 0;
  }
  underLimit(key, limit) { return this.countLimit(key) < limit; }

  // ---- settings ----
  getSetting(key) {
    const row = this.one("SELECT value FROM settings WHERE key = ?", key);
    return row ? JSON.parse(row.value) : null;
  }
  setSetting(key, value) {
    if (value === null) this.sql.exec("DELETE FROM settings WHERE key = ?", key);
    else this.sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, JSON.stringify(value));
  }

  // ---- GM ----
  stats() {
    const t = now(), day = 864e5;
    const count = (q, ...a) => this.one(q, ...a).n;
    return {
      players: count("SELECT COUNT(*) AS n FROM players"),
      banned: count("SELECT COUNT(*) AS n FROM players WHERE banned = 1"),
      activeDay: count("SELECT COUNT(*) AS n FROM players WHERE last_seen > ?", t - day),
      activeWeek: count("SELECT COUNT(*) AS n FROM players WHERE last_seen > ?", t - 7 * day),
      newWeek: count("SELECT COUNT(*) AS n FROM players WHERE created > ?", t - 7 * day),
      saves: count("SELECT COUNT(*) AS n FROM saves"),
      saveBytes: this.one("SELECT COALESCE(SUM(size), 0) AS n FROM saves").n,
      flagged: count("SELECT COUNT(DISTINCT player_id) AS n FROM save_flags WHERE cleared = 0"),
      feedbackUnread: count("SELECT COUNT(*) AS n FROM feedback WHERE read = 0"),
    };
  }

  visitsReport(fromDay) {
    return this.all("SELECT day, kind, value, count FROM visits WHERE day >= ? ORDER BY day", fromDay);
  }

  listPlayers({ q = "", limit = 50, offset = 0, sort = "last_seen" } = {}) {
    const order = { last_seen: "p.last_seen DESC", created: "p.created DESC", name: "p.name_key ASC" }[sort] ?? "p.last_seen DESC";
    const like = `%${String(q).toLowerCase().replace(/[%_]/g, "")}%`;
    const rows = this.all(`SELECT p.id, p.name, p.created, p.last_seen AS lastSeen, p.country, p.banned, p.logins, p.gm, p.recovery,
      s.rev, s.size, s.summary, s.updated AS saveUpdated,
      (SELECT COUNT(*) FROM save_flags f WHERE f.player_id = p.id AND f.cleared = 0) AS flags
      FROM players p LEFT JOIN saves s ON s.player_id = p.id
      WHERE p.name_key LIKE ? ORDER BY ${order} LIMIT ? OFFSET ?`, like, Math.min(200, limit), offset);
    const total = this.one("SELECT COUNT(*) AS n FROM players WHERE name_key LIKE ?", like).n;
    return { total, rows: rows.map(row => ({ ...row, summary: JSON.parse(row.summary ?? "[]") })) };
  }

  getPlayer(id) {
    const player = this.one(`SELECT p.id, p.name, p.created, p.last_seen AS lastSeen, p.country, p.banned, p.ban_reason AS banReason, p.logins, p.gm, p.recovery,
      s.rev, s.size, s.summary, s.updated AS saveUpdated, s.updated_by AS updatedBy FROM players p LEFT JOIN saves s ON s.player_id = p.id WHERE p.id = ?`, id);
    if (!player) return null;
    player.summary = JSON.parse(player.summary ?? "[]");
    player.versions = this.all("SELECT rev, updated, updated_by AS updatedBy, LENGTH(data) AS size FROM save_versions WHERE player_id = ? ORDER BY rev DESC", id);
    player.flags = this.listFlags({ open: false, limit: 20, playerId: id });
    player.sessions = this.one("SELECT COUNT(*) AS n FROM sessions WHERE player_id = ? AND expires > ?", id, now()).n;
    return player;
  }

  getSaveVersion(id, rev) {
    return this.one("SELECT rev, data, updated, updated_by AS updatedBy FROM save_versions WHERE player_id = ? AND rev = ?", id, rev);
  }

  setBanned(id, banned, reason = "") {
    this.sql.exec("UPDATE players SET banned = ?, ban_reason = ? WHERE id = ?", banned ? 1 : 0, banned ? reason : "", id);
    if (banned) this.sql.exec("DELETE FROM sessions WHERE player_id = ?", id);
  }

  setGm(id, gm) {
    this.sql.exec("UPDATE players SET gm = ? WHERE id = ?", gm ? 1 : 0, id);
    if (!gm) this.sql.exec("DELETE FROM settings WHERE key = ?", `gm-flags:${id}`);
  }

  // Account and character names only, for the in-game GM panel's player picker.
  findPlayers(q, limit = 10) {
    const like = `%${String(q).toLowerCase().replace(/[%_]/g, "")}%`;
    return this.all(`SELECT p.id, p.name, s.summary FROM players p LEFT JOIN saves s ON s.player_id = p.id
      WHERE p.name_key LIKE ? ORDER BY p.last_seen DESC LIMIT ?`, like, Math.min(20, limit))
      .map(row => ({ id: row.id, name: row.name, characters: JSON.parse(row.summary ?? "[]").map(c => c.name) }));
  }

  findPlayerById(id) {
    return this.one("SELECT id, name, banned, gm FROM players WHERE id = ?", id);
  }

  setPassword(id, passHash, salt) {
    this.sql.exec("UPDATE players SET pass_hash = ?, salt = ? WHERE id = ?", passHash, salt, id);
    this.sql.exec("DELETE FROM sessions WHERE player_id = ?", id);
  }

  renamePlayer(id, name, nameKey) {
    if (this.one("SELECT id FROM players WHERE name_key = ? AND id != ?", nameKey, id)) return { error: "taken" };
    this.sql.exec("UPDATE players SET name = ?, name_key = ? WHERE id = ?", name, nameKey, id);
    return { ok: true };
  }

  deletePlayer(id) {
    for (const table of ["sessions", "saves", "save_versions", "save_flags"]) this.sql.exec(`DELETE FROM ${table} WHERE player_id = ?`, id);
    this.sql.exec("DELETE FROM settings WHERE key = ?", `gm-flags:${id}`);
    this.sql.exec("DELETE FROM players WHERE id = ?", id);
  }

  log(action, playerId = null, detail = "") {
    this.sql.exec("INSERT INTO gm_log (at, action, player_id, detail) VALUES (?, ?, ?, ?)", now(), action, playerId, String(detail).slice(0, 500));
    this.sql.exec("DELETE FROM gm_log WHERE id <= (SELECT MAX(id) FROM gm_log) - 1000");
  }

  listLog(limit = 100) {
    return this.all(`SELECT g.id, g.at, g.action, g.player_id AS playerId, p.name, g.detail FROM gm_log g
      LEFT JOIN players p ON p.id = g.player_id ORDER BY g.id DESC LIMIT ?`, Math.min(500, limit));
  }

  // Everything, for moving to another backend (e.g. the NAS).
  exportAll() {
    return {
      format: "ro-survivors-cloud-store", version: 1, exportedAt: new Date().toISOString(),
      players: this.all("SELECT * FROM players"),  // password and answer hashes only, never plain text
      saves: this.all("SELECT player_id, rev, data, summary, updated, updated_by FROM saves"),
      settings: this.all("SELECT * FROM settings"),
      gmLog: this.all("SELECT * FROM gm_log"),
      saveFlags: this.all("SELECT * FROM save_flags"),
      feedback: this.all("SELECT * FROM feedback"),
    };
  }
}
