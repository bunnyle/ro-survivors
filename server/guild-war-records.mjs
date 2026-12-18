import {readFileSync} from "node:fs";

const assets=new Map([["/guild-war/records",{
  url:new URL("./guild-war-records.html",import.meta.url),type:"text/html",
}]]);
for(const name of ["standalone-guild-war-history.css","standalone-guild-war-history.js","standalone-guild-war-emblem.js"]){
  assets.set("/guild-war/"+name,{
    url:new URL("../ro-survivors-frontend-2026-12-02/"+name,import.meta.url),
    type:name.endsWith(".css")?"text/css":"text/javascript",
  });
}

// The reverse proxy strips the deployment prefix, so all page URLs are relative.
export function serveGuildWarRecords(path,params,response,war,json,log) {
  try {
    const asset=assets.get(path);
    if(asset){
      asset.body??=readFileSync(asset.url);
      response.writeHead(200,{
        "Content-Type":asset.type+"; charset=utf-8","X-Content-Type-Options":"nosniff",
        "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      });
      response.end(asset.body);
      return;
    }
    const match=/^\/guild-war\/history(?:\/(0|[1-9]\d{0,15}))?$/.exec(path);
    if(!match)return json(404,{error:"missing"});
    const start=match[1]===undefined ? null : Number(match[1]);
    const limit=Number(params.get("limit")??(start===null?24:50));
    const offset=Number(params.get("offset")??0);
    if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0||
       (start!==null&&!Number.isSafeInteger(start)))return json(400,{error:"bad_request"});
    war.status(); // A request can reach the hour boundary before the socket tick.
    const result=start===null?war.history.list(limit,offset):war.history.detail(start,limit,offset);
    if(!result)return json(404,{error:"missing"});
    json(200,result);
  } catch(error) {
    log("Could not load guild war records: "+error.message);
    json(503,{error:"unavailable"});
  }
}
