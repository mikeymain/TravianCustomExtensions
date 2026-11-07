// Offline browser preview of the actual popup. Output is ignored by Git.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../extensions/NextSettlementCalc");
const shim = `<script>
(() => {
  const now=Date.now(), url='https://ts12.x1.international.travian.com', other='https://ts1.x3.europe.travian.com';
  const sample={totalCp:991,actualDailyCp:159,lastUpdate:now,speed:1,accountStart:now-2*86400000+11640000,worldStart:now-2*86400000,passiveAccel:35/(86400*86400),villages:[
    {id:'65756',name:'v1',cpProduction:159,townHall:1,smallCel:true,largeCel:false,cooldownEndsAt:now+17046000}
  ]};
  const many={totalCp:22840,actualDailyCp:3590,lastUpdate:now,speed:3,villages:Array.from({length:12},(_,i)=>({
    id:String(i+1),name:i===2?'West & <North>':'Village '+(i+1),cpProduction:150+i*27,townHall:i%3===0?9:10+i%10,
    smallCel:i%3===0,largeCel:i%3===1,cooldownEndsAt:i%4===0?0:now+(i+1)*1200000
  }))};
  const data={tsp_servers:[url,other],tsp_last_viewed:url,['tsp_data_'+url]:sample,['tsp_data_'+other]:many,
    tsp_eta_history_open:true,
    ['tsp_log_'+url]:Array.from({length:40},(_,i)=>({t:now-(39-i)*3600000,target:2000,eta:{parties:now+276240000+Math.round((39-i)*2400000*Math.cos(i/5))}})),
    ['tsp_target_cp_'+url]:2000,['tsp_target_cp_'+other]:32900};
  const listeners=[];
  const local={async get(keys){return structuredClone(Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>k in data).map(k=>[k,data[k]])));},
    async set(items){const changes={};for(const [key,value]of Object.entries(items)){changes[key]={oldValue:data[key],newValue:structuredClone(value)};data[key]=structuredClone(value);}listeners.forEach(fn=>fn(changes,'local'));}};
  window.chrome={storage:{local,onChanged:{addListener:fn=>listeners.push(fn)}},tabs:{query:async()=>[{id:1,url}]},runtime:{async sendMessage(msg){
    if(msg.action==='SELECT_SERVER') await local.set({tsp_last_viewed:msg.url});
    if(msg.action==='SET_TARGET') await local.set({['tsp_target_cp_'+msg.url]:msg.target});
    if(msg.action==='SET_MUTED') await local.set({tsp_is_muted:msg.muted});
    if(msg.action==='UPDATE_VILLAGE') await local.set({['tsp_data_'+msg.url]:TSP.updateVillage(data['tsp_data_'+msg.url],msg.id,msg.updates)});
    return {success:true};
  }}};
})();
</script>`;
const html = fs.readFileSync(path.join(root, "popup.html"), "utf8");
fs.writeFileSync(
	path.join(root, "dev.html"),
	html.replace(
		'<script src="shared.js"></script>',
		shim + '\n<script src="shared.js"></script>',
	),
);
console.log("Created extensions/NextSettlementCalc/dev.html");
