// This sidecar contains only public, completed results. Keep the order and
// winner declared at settlement even when a later release changes the rules.
import {createRequire} from "node:module";
import {warStanding} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-ranking.js";
import {HOUR} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const count = value => Number.isSafeInteger(value) && value >= 0;

function publicRound(row) {
  return {
    start:row.start, end:row.ends, guilds:row.guilds,
    winner:row.winnerName===null ? null : {name:row.winnerName,emblem:row.winnerEmblem},
  };
}

export function createGuildWarHistory(file) {
  // Only require SQLite on nodes that actually run guild wars.
  const {DatabaseSync}=createRequire(import.meta.url)("node:sqlite");
  const db=new DatabaseSync(file ? file+".history.sqlite" : ":memory:");
  db.exec(`
    CREATE TABLE IF NOT EXISTS rounds (
      start INTEGER PRIMARY KEY, ends INTEGER NOT NULL, guilds INTEGER NOT NULL,
      winnerName TEXT, winnerEmblem INTEGER
    );
    CREATE TABLE IF NOT EXISTS standings (
      start INTEGER NOT NULL REFERENCES rounds(start), place INTEGER NOT NULL,
      name TEXT NOT NULL, emblem INTEGER NOT NULL, captures INTEGER NOT NULL, kills INTEGER NOT NULL,
      openingOwner INTEGER NOT NULL, winner INTEGER NOT NULL, holdBonus INTEGER, PRIMARY KEY(start,place)
    );
  `);
  // NULL distinguishes pre-bonus rounds from guilds that received zero.
  if(!db.prepare("PRAGMA table_info(standings)").all().some(col=>col.name==="holdBonus")){
    db.exec("ALTER TABLE standings ADD COLUMN holdBonus INTEGER");
  }
  const saveRound=db.prepare("INSERT INTO rounds VALUES(?,?,?,?,?) ON CONFLICT(start) DO NOTHING");
  const saveGuild=db.prepare("INSERT INTO standings VALUES(?,?,?,?,?,?,?,?,?)");
  const total=db.prepare("SELECT count(*) AS n FROM rounds");
  const list=db.prepare("SELECT * FROM rounds ORDER BY start DESC LIMIT ? OFFSET ?");
  const find=db.prepare("SELECT * FROM rounds WHERE start=?");
  const ranking=db.prepare("SELECT * FROM standings WHERE start=? ORDER BY place LIMIT ? OFFSET ?");

  function archive(result) {
    const {start,end,winner,rows}=result;
    if(!count(start)||start%HOUR!==0||end!==start+HOUR||!Array.isArray(rows)||
        (winner!==null && (!winner?.id||!rows.some(row=>row.id===winner.id)))) {
      throw Error("Invalid completed guild war");
    }
    db.exec("BEGIN");
    try {
      const {changes}=saveRound.run(start,end,rows.length,winner?.name??null,winner?.emblem??null);
      if(changes) rows.forEach((row,index)=>{
        const {captures,openingOwner}=warStanding(row);
        if(!row.id||typeof row.name!=="string"||!row.name.trim()||row.name.length>64||
           !count(row.emblem)||row.emblem>=20||!count(captures)||!count(row.kills)||
           (row.holdBonus!=null && (!count(row.holdBonus)||row.score!==captures+row.holdBonus))) {
          throw Error("Invalid guild standing");
        }
        saveGuild.run(start,index+1,row.name,row.emblem,captures,row.kills,
          Number(openingOwner),Number(row.id===winner?.id),row.holdBonus??null);
      });
      db.exec("COMMIT");
      return changes>0;
    } catch(error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    archive,
    list(limit=24,offset=0) {
      return {total:total.get().n,offset,rounds:list.all(limit,offset).map(publicRound)};
    },
    detail(start,limit=50,offset=0) {
      const round=find.get(start);
      if(!round)return null;
      const rows=ranking.all(start,limit,offset).map(row=>({
        place:row.place,name:row.name,emblem:row.emblem,captures:row.captures,kills:row.kills,
        ...(row.holdBonus===null?{}:{holdBonus:row.holdBonus,score:row.captures+row.holdBonus}),
        openingOwner:!!row.openingOwner,winner:!!row.winner,
      }));
      return {...publicRound(round),offset,rows};
    },
    close(){db.close();},
  };
}
