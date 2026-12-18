import {PVP_TIMED_CHEST_LIMIT,PVP_TIMED_CHEST_VALUE} from "./standalone-pvp-protocol.js";

// A delivery and its receipt travel in the same team snapshot. The new host
// can acknowledge a replay without creating another pickup or opening a card.
export function createPvpTimedChests({game,coop,client,publish}){
  const applied=new Set(),pending=new Map(),opened=new Set();
  return {
    receipts:()=>[...applied],
    opened:()=>[...opened],
    consume(nid){
      if(!Number.isSafeInteger(nid)||nid<1)return;
      opened.add(nid);const pickup=game.pickups.find(p=>p.nid===nid&&p.kind==="chest"&&p.value===PVP_TIMED_CHEST_VALUE);if(pickup)pickup.dead=true;
    },
    restoreOpened(ids){for(const nid of ids??[])this.consume(nid);},
    permitsPickup:nid=>!opened.has(nid),
    restore(ids){for(const id of ids??[])applied.add(id);},
    receive(id){if(Number.isSafeInteger(id)&&id>0&&id<=PVP_TIMED_CHEST_LIMIT&&!pending.has(id))pending.set(id,{pickup:null});},
    update(){
      if(!coop.isHost||!coop.started||!client.online||!coop.link.online)return;
      let budget=4;
      for(const [id,delivery]of pending){
        if(!applied.has(id)){
          if(!delivery.pickup){
            if(budget--<=0)break;
            const anchor=!game.player.dead?game.player:[...coop.mates.values()].find(m=>!m.down&&m.hp>0&&m.avatar.player)?.avatar;
            if(!anchor)continue;
            // Keep the native pickup clear of the battle panel on the right.
            const offset=id%2?-80:-112,before=game.pickups.length;
            const [x,y]=game.walk?game.walk.nearestWalkable(anchor.x+offset,anchor.y+80):[anchor.x+offset,anchor.y+80];
            game.dropPickup("chest",x,y,PVP_TIMED_CHEST_VALUE);
            delivery.pickup=game.pickups.slice(before).find(p=>p.kind==="chest");
            if(!delivery.pickup)continue;
          }
          applied.add(id);
          if(!publish()||!coop.knownPk.has(delivery.pickup.nid)){applied.delete(id);coop.knownPk.delete(delivery.pickup.nid);continue;}
        }
        if(client.sendPvp({t:"pvpChestAck",id}))pending.delete(id);
      }
    },
  };
}
