/* ai.js — 빌드 투게더 앱 AI 헬퍼 (팀 T04)
 * askAI(질문, {system, image, maxTokens, key}) → 문자열 Promise
 * 우선순위: ① 내 노트북의 로컬 브리지(본인 Claude) ② 플랫폼 통로(열린 경우) ③ 예시 답변(<script id="ai-mock">)
 */
(function(){
  var TEAM='T04', ORIGIN='https://idea.hackathon.ai.kr', PORTS=[8765,8766,8767,8768,8769,8770];   /* 10-29 브리지 포트 후보 — 브리지(ai-bridge)가 여는 순서와 같다 */
  var BRIDGE='http://127.0.0.1:'+PORTS[0], bridgeWhy='';
  var onDeploy=/^\/(s|app)\/[A-Za-z0-9_-]+\//.test(location.pathname)&&location.origin===ORIGIN;
  var platformUrl=onDeploy?'ai':(ORIGIN+'/s/'+TEAM+'/ai');
  var bridgeOk=null;
  var isFile=location.protocol==='file:';   /* 10-29 파일로 연 앱은 브리지가 받지 않는다 — 브리지 창의 http://127.0.0.1:포트/app/ 로 열어야 한다 */
  function mockData(){ try{ var el=document.getElementById('ai-mock'); return el?JSON.parse(el.textContent||'{}'):{}; }catch(e){ return {}; } }
  function pickMock(key,text){
    var m=mockData(); var arr=m[key]||m['default']||[];
    if(!arr.length) return '(예시 답변) '+String(text||'').slice(0,60)+' — 행사 당일부터 실제 AI가 연결돼요.';
    var i=Math.floor(Math.random()*arr.length); var v=arr[i];
    return typeof v==='string'?v:JSON.stringify(v);
  }
  function badge(msg){
    try{
      var el=document.getElementById('ai-badge');
      if(!el){ el=document.createElement('div'); el.id='ai-badge'; el.setAttribute('role','status');
        el.style.cssText='position:fixed;left:50%;bottom:14px;transform:translateX(-50%);max-width:92vw;background:rgba(20,24,40,.92);color:#fff;font:12px/1.4 system-ui,sans-serif;padding:8px 12px;border-radius:999px;z-index:99999;box-shadow:0 6px 24px rgba(0,0,0,.25);pointer-events:none;opacity:0;transition:opacity .2s';
        document.body.appendChild(el); }
      el.textContent=msg; el.style.opacity='1'; clearTimeout(el._t); el._t=setTimeout(function(){ el.style.opacity='0'; },3200);
    }catch(e){}
  }
  function withTimeout(p,ms){ return new Promise(function(res,rej){ var t=setTimeout(function(){ rej(new Error('timeout')); },ms); p.then(function(v){ clearTimeout(t); res(v); },function(e){ clearTimeout(t); rej(e); }); }); }
  /* 10-29 후보 포트를 동시에 확인하고 /health 의 bridge==="claude-code" 서명이 있을 때만 브리지로 인정 — 같은 포트의 다른 프로그램을 브리지로 착각하지 않게 */
  function probeOne(p){
    var u='http://127.0.0.1:'+p;
    return withTimeout(fetch(u+'/health',{mode:'cors',cache:'no-store'}).then(function(r){ return r.json().then(function(j){ return {p:p,u:u,ok:!!(j&&j.bridge==='claude-code'),other:!(j&&j.bridge==='claude-code')}; },function(){ return {p:p,u:u,ok:false,other:true}; }); }),1500)
      .catch(function(e){ if(e&&e.message==='timeout') return {p:p,u:u,ok:false,slow:true};
        return withTimeout(fetch(u+'/health',{mode:'no-cors',cache:'no-store'}).then(function(){ return {p:p,u:u,ok:false,other:true}; }),1200).catch(function(){ return {p:p,u:u,ok:false}; }); });   /* CORS 없이 답하는 다른 프로그램 = other */
  }
  function probeBridge(){
    if(bridgeOk!==null) return Promise.resolve(bridgeOk);
    if(isFile){ bridgeWhy='파일로 열면 AI가 연결되지 않아요. 브리지 창의 「내 앱 미리보기」 주소로 여세요'; bridgeOk=false; return Promise.resolve(false); }
    return Promise.all(PORTS.map(probeOne)).then(function(rs){
      var hit=null; for(var i=0;i<rs.length;i++){ if(rs[i].ok){ hit=rs[i]; break; } }
      if(hit){ BRIDGE=hit.u; askAI.bridge=BRIDGE; bridgeWhy=''; bridgeOk=true; return true; }
      var oth=rs.filter(function(r){ return r.other; }).map(function(r){ return r.p; });
      bridgeWhy=oth.length?('브리지 대신 다른 프로그램이 포트 '+oth.join(',')+'를 쓰고 있어요(브리지 창에 뜬 포트 확인)'):'';
      if(!rs.some(function(r){ return r.slow; })) bridgeOk=false;   /* 연결 거부만 캐시, 느린 응답(권한 창 등)은 다음에 다시 시도 */
      return false;
    });
  }
  function toBody(text,opt){
    opt=opt||{};
    var content;
    if(opt.image){ content=[{type:'image',source:{type:'base64',media_type:opt.image.media_type||'image/jpeg',data:opt.image.data}},{type:'text',text:String(text||'')}]; }
    else content=String(text||'');
    var b={model:'claude-haiku-4-5',max_tokens:Math.min(Math.max(parseInt(opt.maxTokens,10)||1000,1),4000),messages:[{role:'user',content:content}]};
    if(opt.system) b.system=String(opt.system);
    return b;
  }
  function textOf(d){ try{ return (d&&d.content&&d.content[0]&&d.content[0].text)||''; }catch(e){ return ''; } }
  function askAI(text,opt){
    opt=opt||{}; var key=opt.key||'default'; var body=toBody(text,opt);
    askAI.last={source:'',error:''};
    if(askAI.mock){ askAI.last.source='mock'; badge('예시 답변이에요'); return Promise.resolve(pickMock(key,text)); }
    function viaPlatform(bErr){   /* 10-30 브리지를 찾았지만 실패(로그아웃·한도 등)해도 플랫폼 통로를 한 번 거친다 */
      return fetch(platformUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
        .then(function(r){ return r.json().then(function(d){ d._status=r.status; return d; }); })
        .then(function(d){
          if(d&&d.mock){ askAI.last.source='mock'; if(bErr) askAI.last.error=bErr; badge(bErr?('내 Claude 답을 못 받았어요('+bErr.slice(0,60)+') — 예시 답변이에요'):(bridgeWhy?('예시 답변이에요 — '+bridgeWhy):'예시 답변이에요 — 행사 당일부터 실제 AI가 연결돼요')); return pickMock(key,text); }
          if(d&&d.error){ askAI.last.source='mock'; askAI.last.error=d.error.message||''; badge((d.error.message||'AI 연결이 막혔어요')+' — 예시 답변으로 보여드려요'); return pickMock(key,text); }
          askAI.last.source='platform'; return textOf(d);
        });
    }
    return probeBridge().then(function(ok){
      if(!ok) return viaPlatform('');
      return fetch(BRIDGE+'/v1/messages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
        .then(function(r){ return r.json(); }).then(function(d){
          if(d&&d.error) throw new Error(d.error.message||'bridge error');
          askAI.last.source='bridge'; return textOf(d);
        }).catch(function(e){ return viaPlatform(String(e&&e.message||e)); });
    }).catch(function(e){ askAI.last.source='mock'; askAI.last.error=String(e&&e.message||e); badge(bridgeWhy?('예시 답변이에요 — '+bridgeWhy):'AI 연결이 안 돼요 — 예시 답변으로 보여드려요'); return pickMock(key,text); });
  }
  askAI.mock=false; askAI.last={source:'',error:''}; askAI.team=TEAM; askAI.bridge=BRIDGE;
  askAI.recheckBridge=function(){ bridgeOk=null; return probeBridge(); };
  askAI.bridgeWhy=function(){ return bridgeWhy; };
  window.askAI=askAI;
})();
