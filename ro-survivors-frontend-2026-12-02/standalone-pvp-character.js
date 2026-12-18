export const PVP_CHARACTER_SNAPSHOT_KEY = "ro-survivors.pvp-character-match.v1";
const copy = value => JSON.parse(JSON.stringify(value));
const record = value => value!==null&&typeof value==="object"&&!Array.isArray(value);
const identity = (room,mid,characterId) => JSON.stringify([room.id,room.run,mid,characterId]);

// Keep the native character intact, including future equipment and talent fields.
// Account pets and enabled combat perks live outside the character save.
export function createPvpCharacterSnapshots({storage=globalThis.sessionStorage}={}) {
  return Object.freeze({
    capture(room,mid,character,{pets={pets:{}},perks={}}={}) {
      if(!room?.id||!room.run||!Number.isInteger(mid)||!character?.id)throw Error("無法辨認這場角色裝備戰。");
      const fighter=copy(character);
      delete fighter.pvpWeapon;delete fighter.pvpShield;
      fighter.pvpPets=copy(pets);fighter.pvpPerks=copy(perks);
      const value={v:1,identity:identity(room,mid,character.id),character:fighter};
      try{storage.setItem(PVP_CHARACTER_SNAPSHOT_KEY,JSON.stringify(value));}
      catch{throw Error("無法保存本場角色配置，請確認瀏覽器儲存空間後重試。");}
      return copy(fighter);
    },
    restore(room,mid,characterId) {
      try{
        const value=JSON.parse(storage.getItem(PVP_CHARACTER_SNAPSHOT_KEY)??"null"),c=value?.character;
        if(value?.v!==1||value.identity!==identity(room,mid,characterId)||c?.id!==characterId||!record(c.stats)||!record(c.talents)||!Array.isArray(c.inventory)||!record(c.equipped)||!record(c.pvpPets?.pets)||!record(c.pvpPerks))return null;
        return copy(c);
      }catch{return null;}
    },
  });
}
