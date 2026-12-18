// Import only the signed-off previous round of a saved journal or public
// /guild-war response. Never infer results from a still-running round.
import {readFileSync} from "node:fs";
import {createGuildWarHistory} from "../server/guild-war-history.mjs";

const [journal,...sources]=process.argv.slice(2);
if(!journal || !sources.length)throw Error("Usage: node scripts/import-guild-war-history.mjs <journal-path> <snapshot> [...]");
const history=createGuildWarHistory(journal);
try {
  for(const source of sources) {
    const data=JSON.parse(readFileSync(source,"utf8"));
    const previous=data.round?.previous??data.previous;
    if(!previous)continue;
    if(previous.end>Date.now())throw Error("Round not yet over");
    const added=history.archive(previous);
    console.log(new Date(previous.start).toISOString(),added?"imported":"already archived");
  }
} finally {history.close();}
