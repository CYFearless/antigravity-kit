// Optional Independent Speed Card (#speed-card) & Bottom-Bar Metrics Helper (Channel 13)
(function(R,F){const A=F(R);if(R)R.__agCsTelemetrySpeedCard=A;if(typeof window!=="undefined"&&window&&window!==R)window.__agCsTelemetrySpeedCard=A;if(typeof module==="object"&&module.exports)module.exports=A})(typeof globalThis!=="undefined"?globalThis:typeof window!=="undefined"?window:this,function(G){"use strict";
const SPEED_CARD_ATTR="data-ag-cs-telemetry-speed-card",METRIC_KEYS=Object.freeze(["auto","five","week","speed","ttft","cache","tokens","context"]),MS=new Set(METRIC_KEYS),EX=[["winTps","speed-win-tps"],["sessTps","speed-sess-tps"],["cacheHit","speed-cache"]];
const LOCALES_TABLE=Object.freeze(Object.fromEntries([["zh-CN","吞吐速率|首字延迟|最近速率|5 步滑窗速率|全程速率|缓存命中"],["zh-TW","吞吐速率|首字延遲|最近速率|5 步滑窗速率|全程速率|快取命中"],["en","Throughput|TTFT|Latest Rate|5-Step Window|Session TPS|Cache Hit"],["ja","スループット|初回応答|最新速度|5ステップ速度|セッション平均|キャッシュ命中"],["ko","처리 속도|첫 토큰 지연|최근 속도|5단계 이동 속도|세션 평균 속도|캐시 적중률"],["es","Rendimiento|TTFT|Velocidad rec.|Ventana 5 pasos|TPS sesión|Aciertos caché"],["fr","Débit|TTFT|Dernier débit|Fenêtre 5 étapes|Débit session|Taux de cache"],["de","Durchsatz|TTFT|Akt. Rate|5-Schritt-Rate|Sitzungsrate|Cache-Treffer"],["tr","Verim|TTFT|Son Hız|5 Adım Hızı|Oturum Hızı|Önbellek İsabeti"]].map(([l,r])=>{const[speedHeading,ttft,latestRate,winTps,sessTps,cacheHit]=r.split("|");return[l,Object.freeze({speedHeading,ttft,latestRate,winTps,sessTps,cacheHit})]})));
const iN=v=>typeof v==="number"&&Number.isFinite(v),st=(e,v)=>{const s=""+v;if(e&&e.textContent!==s)e.textContent=s},tq=(n,t)=>String(n?.tagName||"").toUpperCase()===t;
const fI=(r,id)=>!r||!id?null:r.getElementById?.(id)||r.querySelector?.("#"+id)||[...(r.children||r.childNodes||[])].reduce((a,c)=>a||(c?.nodeType===1&&(c.id===id||c.getAttribute?.("id")===id)?c:c?.nodeType===1?fI(c,id):null),null);
const fD=(dl,dd,k)=>dl?.querySelector?.(`dt[data-sc-i18n="${k}"]`)||(tq(dd?.previousElementSibling,"DT")?dd.previousElementSibling:null)||(()=>{const ks=dl?.children||dl?.childNodes||[];for(let i=1;i<ks.length;i++)if(ks[i]===dd&&tq(ks[i-1],"DT"))return ks[i-1];return null})();
const nL=(r,w)=>{let s=(""+(r||"")).trim().toLowerCase().replace(/_/g,"-");if(!s||s==="auto")s=(""+((w||G)?.navigator?.languages?.[0]||(w||G)?.navigator?.language||"")).trim().toLowerCase().replace(/_/g,"-");return/^(?:yue(?:-|$)|zh-yue|.*cantonese)/.test(s)?"zh-CN":/^(?:zh-(?:tw|hant|hk|mo)|tw$|hant$)/.test(s)?"zh-TW":/^zh/.test(s)?"zh-CN":({ja:"ja",jp:"ja",japanese:"ja",ko:"ko",kr:"ko",korean:"ko",es:"es",spanish:"es",fr:"fr",french:"fr",de:"de",german:"de",tr:"tr",turkish:"tr","türkçe":"tr",turkce:"tr"})[s.split("-")[0]]||"en"};
const gL=(x,w)=>x&&typeof x==="object"?{...(LOCALES_TABLE[nL(x.lang||x.language,w)]||LOCALES_TABLE.en),...x}:LOCALES_TABLE[nL(x,w)]||LOCALES_TABLE.en;
function ensR(doc,sc,lb){
  if(!doc||!sc)return null;
  const t=gL(lb),dl=sc.querySelector?.("dl")||[...(sc.children||sc.childNodes||[])].find(n=>tq(n,"DL"))||sc.appendChild(doc.createElement("dl"));
  const ttft=fI(sc,"ttft"),latestRate=fI(sc,"latest-rate"),rows={ttft,latestRate};
  t.ttft&&st(fD(dl,ttft,"ttft"),t.ttft);t.latestRate&&st(fD(dl,latestRate,"latestRate"),t.latestRate);
  for(const[k,id]of EX){let dd=fI(sc,id),dt=dd?fD(dl,dd,k):null;if(!dd){dt=doc.createElement("dt");dt.setAttribute("data-sc-i18n",k);st(dt,t[k]);dd=doc.createElement("dd");dd.setAttribute("id",id);dd.id=id;st(dd,"—");dl.appendChild(dt);dl.appendChild(dd)}else dt&&t[k]&&(dt.setAttribute("data-sc-i18n",k),st(dt,t[k]));rows[k]=dd}
  return{dl,rows};
}
const brk=r=>!r?0:r===2||r==="2"||/^(?:critical|severe|high)$/.test(r)?2:r===1||r==="1"||r===!0||/^(?:warn|warning|mild)$/.test(r)?1:typeof r==="object"?(r.broken===!1||r.level===0?0:(r.level===2||/^(?:critical|severe)$/.test(r.severity)||r.severe===!0||(iN(r.drop)&&r.drop>=.35))?2:1):0;
function syncSC(sr,sn,lb,h){
  if(!sr)return null;
  const sc=fI(sr,"speed-card"),doc=h?.doc||sc?.ownerDocument||sr.ownerDocument||(typeof document!=="undefined"?document:null);
  doc&&sc&&ensR(doc,sc,lb);
  const sp=sn?.speed&&typeof sn.speed==="object"?sn.speed:{},fn=k=>typeof h?.[k]==="function"&&h[k],fS=fn("fmtSec")||(v=>`${v.toFixed(2)}s`),fT=fn("fmtTps")||(v=>`${v.toFixed(1)} tok/s`),fP=fn("fmtPct")||(v=>`${(v>1&&v<=100?v:v*100).toFixed(1)}%`);
  const wT=sp.windowTps??sp.tps,sT=sp.sessionTps,lT=sp.latestTps,tf=iN(sp.ttftSeconds)&&sp.ttftSeconds>=0?sp.ttftSeconds:null,co=sp.cache&&typeof sp.cache==="object"?sp.cache:null,hr=co?.latestHitRate??co?.hitRate??sp.cacheHitRate;
  const sf=(id,v)=>{const e=fI(sc||sr,id);e&&st(e,v);return e};
  sf("ttft",tf!=null?fS(tf):"—");sf("latest-rate",iN(lT)&&lT>0?fT(lT):"—");sf("speed-win-tps",iN(wT)&&wT>0?fT(wT):"—");sf("speed-sess-tps",iN(sT)&&sT>0?fT(sT):"—");
  const ce=sf("speed-cache",iN(hr)&&hr>=0?fP(hr):"—");if(ce){const w=brk(co?.latestBreak??sp.cacheBreak);w===1||w===2?ce.setAttribute?.("data-warn",w):ce.removeAttribute?.("data-warn")}
  return{sCard:sc,ttftSec:tf,latestTps:iN(lT)?lT:null,winTps:iN(wT)?wT:null,sessTps:iN(sT)?sT:null,hitRate:iN(hr)?hr:null};
}
const pM=r=>{if(r==null)return null;const ps=typeof r==="string"?(r.trim()?r.split(","):null):Array.isArray(r)?r:r instanceof Set?[...r]:null;if(!ps)return null;const o=new Set();for(const x of ps){const k=(""+(x||"")).trim().toLowerCase();MS.has(k)&&o.add(k)}return o.size?o:null};
return{SPEED_CARD_ATTR,METRIC_KEYS,LOCALES_TABLE,normalizeLang:nL,getLabels:gL,isSpeedCardEnabled:(c,d)=>!!(c?.telemetrySpeedCard===true||(d||(typeof document!=="undefined"?document:null))?.documentElement?.getAttribute?.(SPEED_CARD_ATTR)==="1"),resolveChipTargetCard:(k,on,s,x)=>(k==="speed"||k==="ttft")&&on&&s?s:x,ensureSpeedCardRows:ensR,syncSpeedCard:syncSC,parseMetrics:pM,resolveEffectiveMetrics:(r,q)=>pM(r)||new Set(q==="both"?["five","week","speed","cache","context"]:["auto","speed","cache","context"])};
});
