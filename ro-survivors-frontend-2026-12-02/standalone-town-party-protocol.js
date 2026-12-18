import {validPeerId} from "./standalone-town-protocol.js";
import {validRoomCode} from "./standalone-party-protocol.js";
import {quickPartyKey} from "./standalone-town-quick-party.js";
import {validPvpChallenge} from "./standalone-town-pvp-protocol.js";

export const TOWN_INVITE_LIFETIME = 60000;

// Identity and recipient are authenticated by the encrypted inbox envelope.
// No profile, credentials, executable text or server address crosses this channel.
export function validTownPartyMessage(value) {
  if (!value || !validPeerId(value.inviteId)) return null;
  if (typeof value.type === "string" && value.type.startsWith("pvp-")) return validPvpChallenge(value);
  if (value.type === "invite" && validRoomCode(value.code) && Number.isSafeInteger(value.expiresAt)) {
    // A quick-party invitation names the matched trip; older clients drop it
    // and show an ordinary invitation.
    let quick = null;
    if (typeof value.quick === "string" && value.quick.length <= 1024) {
      try { quick = quickPartyKey(JSON.parse(value.quick)) === value.quick ? value.quick : null; } catch { quick = null; }
    }
    return {type:"invite", inviteId:value.inviteId, code:value.code, expiresAt:value.expiresAt, ...(quick ? {quick} : {})};
  }
  if (value.type === "reply" && ["accepted","declined","busy","expired","unavailable"].includes(value.status)) {
    return {type:"reply", inviteId:value.inviteId, status:value.status};
  }
  return null;
}
