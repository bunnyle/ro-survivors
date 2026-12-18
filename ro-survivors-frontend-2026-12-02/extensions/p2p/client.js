import { PARTY_LIMIT, PARTY_TO_HOST, partyText, validatePartyProfile, validateSharedPartyLoot } from "../../standalone-party-protocol.js";
import { MAX_PLAYERS, number, position, stats, expedition, battleData } from "./room.js";

const id = value => number(value, 1e9, 1);
const name = value => typeof value === "string" && /^[\p{L}\p{N} _-]{2,16}$/u.test(value);
const player = p => {
  const profile = validatePartyProfile(p), pos = position(p);
  return profile && pos && id(p.id) ? { ...profile, ...pos, id: p.id } : null;
};

// Map only supported game actions to the wire. In particular, never forward
// the native hello, full character profile, links, or account-level actions.
export function command(m) {
  const t = m?.t;
  switch (t) {
    case "enter": {
      const profile = validatePartyProfile(m), pos = position(m);
      return profile && pos && { t, ...profile, ...pos };
    }
    case "profile": return { t, ...stats(m.p) };
    case "move": {
      const pos = position(m);
      return pos && { t, ...pos };
    }
    case "look": {
      const profile = validatePartyProfile({ name: "OK", look: m.look });
      return profile && { t, look: profile.look };
    }
    case "chat": return ["local", "party"].includes(m.ch) && { t, ch: m.ch, text: partyText(m.text, 160) };
    case "emote": return number(m.e, 200) && { t, e: m.e };
    case "partyInvite": return id(m.id) && { t, id: m.id };
    case "partyLead": case "partyKick": return id(m.mid) && { t, mid: m.mid };
    case "partyReply": case "partyReady": return { t, ok: m.ok === true };
    case "partyLeave": return { t };
    case "partyGo": {
      const trip = expedition(m.trip);
      return trip && { t, trip };
    }
    default: return null;
  }
}

function partyView(m, me) {
  if (!Array.isArray(m.members) || m.members.length < 2 || m.members.length > PARTY_LIMIT) return null;
  const members = [];
  for (const row of m.members) {
    const profile = validatePartyProfile(row);
    if (!profile || !id(row.id) || members.some(p => p.id === row.id)) return null;
    const { job, promotion, gender } = profile.look;
    members.push({ ...profile, job, promotion, gender, id: row.id, mid: row.id,
      ...stats(row), online: row.online === true, inRun: row.inRun === true, channel: 1 });
  }
  if (![me, m.leader].every(key => members.some(p => p.id === key))) return null;
  return { members, me, leader: m.leader };
}

function battleClient(room, me, send, release) {
  const mates = new Map(room.members.filter(p => p.id !== me).map(p => [p.id, p]));
  let handlers, online = false, closed = false, host = room.leader;
  const write = data => !closed && send({ ...data, run: room.run });
  function close() {
    if (closed) return;
    closed = true;
    online = false;
    release();
    send({ t: "return", run: room.run });
  }
  return {
    me, close, get closed() { return closed; },
    backToLobby: () => false,
    disconnected() {
      close();
      handlers?.fatal("私人房間連線已中斷。");
    },
    createRunLink(callbacks) {
      handlers = callbacks;
      if (closed) queueMicrotask(() => handlers.fatal("私人房間已關閉。"));
      else write({ t: "loaded" });
      return {
        get online() { return online; },
        send: d => online && write({ t: "packet", d }),
        shareLoot: d => online && write({ t: "loot", d }),
        say: text => online && write({ t: "chat", text: partyText(text, 160) }),
        close,
      };
    },
    receive(m) {
      if (closed || !handlers || room.run !== m.run) return;
      const mate = mates.get(m.from);
      switch (m.t) {
        case "welcomeRun":
          if (online || m.host !== host || !Array.isArray(m.ids) || m.ids.length >= PARTY_LIMIT) return;
          online = true;
          handlers.welcome(me, host, [...new Set(m.ids)].map(i => mates.get(i)).filter(Boolean));
          handlers.status("online");
          break;
        case "joined": if (online && mate) handlers.join(mate); break;
        case "left":
          if (!mate) return;
          mates.delete(m.from);
          if (online) handlers.leave(m.from);
          if (host === m.from && (m.host === me || mates.has(m.host))) {
            host = m.host;
            if (online) handlers.host(host, "left");
          }
          break;
        case "packet":
          if (online && mate && battleData(m.d, host === m.from) && (!PARTY_TO_HOST.has(m.d.k) || host === me))
            handlers.data(m.from, m.d);
          break;
        case "loot": {
          const loot = validateSharedPartyLoot(m.d);
          if (online && loot) handlers.loot?.(loot);
          break;
        }
        case "chat": {
          const member = room.members.find(p => p.id === m.id);
          if (online && member) handlers.chat({ name: member.name, text: partyText(m.text, 160) });
        }
      }
    },
  };
}

export function createClient(send, notify) {
  let view, battle, closed = false;
  return {
    attach(usePlaza) {
      if (closed) return;
      const api = usePlaza(class {
        constructor(presence, on) {
          let me, team, offered, approved, disposed = false;
          const proposal = trip => JSON.stringify([team?.leader, team?.members.map(p => p.id), trip]);
          this.lobby = 1;
          this.online = false;
          this.close = () => {
            disposed = true;
            this.online = false;
            if (!battle && !closed) send({ t: "exit" });
            if (view === this) view = null;
          };
          this.disconnected = () => {
            this.online = false;
            on.party(null);
            on.partyCheckEnd("cancel");
            on.status("offline");
          };
          this.send = action => {
            if (!this.online || disposed || closed) return false;
            const packet = command(action);
            if (action.t === "partyGo") {
              const reason = packet ? api.blocked(packet.trip) : "這個地圖或難度不支援私人組隊。";
              if (team?.members.some(p => !p.online)) { notify("請等所有隊員返回廣場。"); return true; }
              if (reason || team?.leader !== me) { notify(reason || "請由隊長選擇遠征。"); return true; }
              approved = proposal(packet.trip);
            }
            if (action.t === "partyReady") approved = packet.ok ? offered : null;
            return !!packet && send(packet);
          };
          this.receive = m => {
            if (disposed) return;
            switch (m.t) {
              case "duplicate": return notify("私人廣場已有同名角色，請更換角色。");
              case "invalid": return notify("角色名稱或外觀不符組隊規則，請更換角色。");
              case "welcome":
                if (this.online || !id(m.id) || !Array.isArray(m.players) || m.players.length >= MAX_PLAYERS) return;
                me = m.id;
                this.online = true;
                on.welcome(me, m.players.map(player).filter(Boolean), false);
                on.status("online", 1);
                return;
            }
            if (!this.online) return;
            switch (m.t) {
              case "join": {
                const p = player(m.player);
                if (p && p.id !== me) on.join(p);
                break;
              }
              case "leave": if (id(m.id)) on.leave(m.id); break;
              case "move": if (id(m.id) && position(m)) on.moves([[m.id, m.x, m.y, m.f]]); break;
              case "look": {
                const profile = validatePartyProfile(m);
                if (id(m.id) && profile) on.look(m.id, profile.look);
                break;
              }
              case "chat":
                if (id(m.id) && name(m.name) && ["local", "party"].includes(m.ch))
                  on.chat({ id: m.id, name: m.name, ch: m.ch, text: partyText(m.text, 160) });
                break;
              case "emote": if (id(m.id) && number(m.e, 200)) on.emote(m.id, m.e); break;
              case "ask": if (!team && id(m.id) && name(m.name)) on.partyAsk(m.id, m.name); break;
              case "party":
                team = partyView(m, me);
                if (!team) approved = offered = null;
                on.party(team);
                break;
              case "check": {
                const trip = expedition(m.trip);
                if (!team || !trip || !Array.isArray(m.ready) || m.ready.length > PARTY_LIMIT || !m.ready.every(id)) return;
                const next = proposal(trip);
                if (offered && next !== offered) return;
                offered = next;
                on.partyCheck(trip, m.ready);
                break;
              }
              case "cancel":
                approved = offered = null;
                on.partyCheckEnd("cancel");
                break;
              case "begin": {
                const trip = expedition(m.trip);
                if (battle || !team || !trip || approved !== proposal(trip) ||
                    typeof m.run !== "string" || !/^[a-f0-9-]{36}$/.test(m.run) || api.blocked(trip)) return;
                approved = offered = null;
                const room = { ...team, mode: "coop", trip, run: m.run, phase: "running" };
                battle = battleClient(room, me, send, () => { battle = null; });
                api.start(battle, room);
              }
            }
          };
          view = this;
          const packet = command({ ...presence(), t: "enter" });
          if (!packet) notify("私人廣場需要符合組隊規則的角色名稱和外觀。");
          else send(packet);
        }
      });
    },
    receive(m) {
      if (closed || !m) return;
      if (battle) battle.receive(m);
      else view?.receive(m);
    },
    close() {
      if (closed) return;
      closed = true;
      view?.disconnected();
      battle?.disconnected();
    },
  };
}
