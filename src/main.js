import './style.css';
import { jsPDF } from 'jspdf';
import autoTableMod from 'jspdf-autotable';
import { db, entrarEmail, sairConta, trocarSenha, observarAuth, emailDoPerfil, perfilDoEmail } from './firebase.js';
import { LOGO } from './logo.js';

// jspdf-autotable chega como função ou como objeto { default } conforme o empacotador.
const autoTable = typeof autoTableMod === 'function' ? autoTableMod : (autoTableMod.default || autoTableMod.autoTable);

(function(){
  var ROLES={portaria:'Portaria (vigilante)',sesmt:'SESMT',industrial:'Supervisão industrial',comercial:'Supervisão comercial',logistica:'Supervisão de logística'};
  var EXIGE_INTEG=['Terceirizado eventual','Fornecedor','Cliente'];
  var MESES_VALIDADE=6, AVISO_DIAS=30;
  var regs=[],regsRel=[],alerts=[],firstAlerts=true,loadedAt=Date.now(),fotoData=null,busy=false,integRec=null,prefilled=false,session=null,unsubs=[];
  var $=function(i){return document.getElementById(i)};
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]})}
  function lsGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function lsSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  var TZ='America/Belem';
  var fmtH=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:TZ});
  var fmtISO=new Intl.DateTimeFormat('en-CA',{timeZone:TZ});
  var fmtDia=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',timeZone:TZ});
  function hora(t){return fmtH.format(new Date(t))}
  function dkey(t){return fmtISO.format(new Date(t))}
  function hoje(){return dkey(Date.now())}
  function ms(s){var p=s.split('-').map(Number);return Date.UTC(p[0],p[1]-1,p[2])}
  function br(s){if(!s)return '';var p=s.split('-');return p[2]+'/'+p[1]+'/'+p[0]}
  function addDias(s,n){return new Date(ms(s)+n*864e5).toISOString().slice(0,10)}
  function addMeses(s,n){var p=s.split('-').map(Number),m=p[1]-1+n,y=p[0]+Math.floor(m/12),mm=((m%12)+12)%12,last=new Date(Date.UTC(y,mm+1,0)).getUTCDate();return y+'-'+String(mm+1).padStart(2,'0')+'-'+String(Math.min(p[2],last)).padStart(2,'0')}
  function tsDe(s){return new Date(s+'T00:00:00-03:00').getTime()}
  function fmtMin(m){m=Math.max(0,Math.round(m));return m<60?m+' min':Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' min'}
  function dur(a,b){return fmtMin(((b||Date.now())-a)/60000)}
  function role(){return session?session.perfil:''}
  function isP(){return role()==='portaria'}
  function applyRole(){
    $('fs').disabled=!isP();
    var n=$('ro-note');n.hidden=isP();
    if(!isP())n.textContent='Somente o vigilante (perfil Portaria) preenche este formulário. Você está como '+ROLES[role()]+': consulta apenas.';
    $('limpa').hidden=role()!=='sesmt';
    updInteg();
  }
  var toastT;function toast(m){var t=$('toast');t.textContent=m;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(function(){t.hidden=true},5500)}

  /* abas */
  var TABS=['portaria','dentro','alertas','hist','rel','conta'];
  function show(tab){
    TABS.forEach(function(n){$('v-'+n).hidden=n!==tab;var t=$('t-'+n);if(t)t.setAttribute('aria-selected',n===tab)});
    if(tab==='alertas'&&role()!=='portaria'){lsSet('seen:'+role(),String(Date.now()));renderBadge()}
  }
  document.querySelector('nav').addEventListener('click',function(e){var b=e.target.closest('[data-tab]');if(b)show(b.dataset.tab)});
  $('placa').addEventListener('input',function(){this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'')});

  /* formulário: veículo, documento, integração */
  function updVeic(){
    var t=$('tipo').value,semVeic=t==='N/A',semPlaca=semVeic||t==='Bicicleta',pl=$('placa');
    pl.disabled=semPlaca;if(semPlaca)pl.value='';
    pl.required=!semPlaca&&t!=='';pl.placeholder=semPlaca?'Não se aplica':'ABC1D23';pl.classList.toggle('neutral',semPlaca);
    var cnh=$('doctipo').querySelector('option[value="CNH"]');cnh.disabled=semVeic;
    if(semVeic&&$('doctipo').value==='CNH')$('doctipo').value='RG';
    $('doctipo').classList.toggle('neutral',false);
  }
  function docKey(){var n=$('docnum').value.toUpperCase().replace(/[^A-Z0-9]/g,'');return n?$('doctipo').value+'-'+n:''}
  function evalInteg(){
    var rel=$('relacao').value,r={exigida:EXIGE_INTEG.indexOf(rel)>=0,ok:true,msg:'',cls:'',data:null,validade:null,aviso:''};
    if(!r.exigida)return r;
    var d=$('integ-data').value,h=hoje();
    r.ok=false;r.cls='bad';
    if(!$('integ-ok').checked||!d){
      r.msg=integRec&&integRec.validade<h?'Integração SSMA vencida em '+br(integRec.validade)+'. Solicite nova integração antes de liberar a entrada.':'Integração SSMA não confirmada. Informe a data da realização ou solicite a integração antes de liberar a entrada.';
      return r;
    }
    if(d>h){r.msg='A data da integração não pode ser futura.';return r}
    var v=addMeses(d,MESES_VALIDADE);r.data=d;r.validade=v;
    if(v<h){r.msg='Integração SSMA de '+br(d)+' venceu em '+br(v)+' (validade de '+MESES_VALIDADE+' meses). Solicite nova integração antes de liberar a entrada.';return r}
    var dias=Math.round((ms(v)-ms(h))/864e5);
    r.ok=true;r.cls=dias<=AVISO_DIAS?'warn':'good';
    r.msg='Integração SSMA válida até '+br(v)+(dias<=AVISO_DIAS?' ('+dias+' dia'+(dias===1?'':'s')+' restante'+(dias===1?'':'s')+')':'');
    if(dias<=AVISO_DIAS)r.aviso='Integração SSMA vence em '+br(v);
    return r;
  }
  function updInteg(){
    var e=evalInteg();$('integ-box').hidden=!e.exigida;
    var m=$('integ-msg');m.textContent=e.exigida?e.msg:'';m.className='integ-msg '+(e.exigida?e.cls:'');
    var bloq=isP()&&e.exigida&&!e.ok,b=$('send');
    b.disabled=!isP()||bloq||!db||busy;b.classList.toggle('blocked',bloq);
    b.textContent=!isP()?'Somente o vigilante registra entradas':bloq?'Entrada bloqueada: integração SSMA pendente':'Registrar entrada e avisar lideranças';
    return e;
  }
  $('integ-data').max=hoje();
  var lkT;
  function lookup(){
    clearTimeout(lkT);
    lkT=setTimeout(async function(){
      var k=docKey();
      if(prefilled){$('integ-ok').checked=false;$('integ-data').value='';prefilled=false}
      integRec=null;
      if(k&&db){
        try{
          var s=await db.doc('integracoes/'+k).get();
          if(docKey()===k&&s.exists){integRec=s.data();$('integ-ok').checked=true;$('integ-data').value=integRec.data;prefilled=true}
        }catch(e){}
      }
      updInteg();
    },350);
  }
  ['tipo'].forEach(function(i){$(i).addEventListener('change',updVeic)});
  ['relacao','integ-ok','integ-data'].forEach(function(i){$(i).addEventListener('change',updInteg)});
  $('docnum').addEventListener('input',lookup);
  $('doctipo').addEventListener('change',lookup);

  function comprimir(file){
    return new Promise(function(res,rej){
      var url=URL.createObjectURL(file),img=new Image();
      img.onload=function(){
        URL.revokeObjectURL(url);
        var s=Math.min(1,1000/Math.max(img.width,img.height)),q=.72,d='',c=document.createElement('canvas');
        for(var i=0;i<10;i++){
          c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s));
          c.getContext('2d').drawImage(img,0,0,c.width,c.height);
          d=c.toDataURL('image/jpeg',q);
          if(d.length<=230000)break;
          if(q>.45)q-=.1;else s*=.8;
        }
        d.length<=230000?res(d):rej(new Error('grande'));
      };
      img.onerror=function(){URL.revokeObjectURL(url);rej(new Error('img'))};
      img.src=url;
    });
  }
  $('foto').addEventListener('change',async function(){
    var f=this.files&&this.files[0];fotoData=null;$('foto-prev').hidden=true;
    if(!f){$('foto-st').textContent='Tire uma foto legível do documento.';return}
    $('foto-st').textContent='Processando foto...';
    try{fotoData=await comprimir(f);$('foto-prev').src=fotoData;$('foto-prev').hidden=false;$('foto-st').textContent='Foto pronta ('+Math.round(fotoData.length*.75/1024)+' KB).'}
    catch(e){$('foto-st').textContent='Não foi possível ler a foto. Tire outra.'}
  });

  /* desenho */
  function card(r,mode){
    var out=!!r.saidaTs,rel=r.relacao||r.vinculo||'';
    var pill=mode==='hist'?'<span class="pill '+(out?'out':'in')+'">entrada '+hora(r.entradaTs)+' - '+(out?'saída '+hora(r.saidaTs):'na empresa')+'</span>':
      '<span class="pill '+(out?'out':'in')+'">'+(out?'Saiu '+hora(r.saidaTs):'Dentro desde '+hora(r.entradaTs))+'</span>';
    var veic=r.tipo&&r.tipo!=='N/A'?esc(r.tipo)+(r.placa?' <span class="plate">'+esc(r.placa)+'</span>':''):'Sem veículo';
    return '<div class="item '+(out?'out':'in')+(r.aviso&&!out?' alert-warn':'')+'"><div class="top"><strong>'+esc(r.nome)+'</strong>'+pill+'</div>'+
      '<div class="meta">'+esc(rel)+' · '+esc(r.empresa)+' · '+veic+'</div>'+
      '<div class="meta">'+esc(r.motivo)+' → '+esc(r.destino)+' · permanência '+dur(r.entradaTs,r.saidaTs)+'</div>'+
      '<div class="meta">'+esc(r.docTipo||'')+' '+esc(r.docNum||'')+(r.temFoto?' · <button class="link" type="button" data-foto="'+esc(r.id)+'">Ver foto do documento</button>':'')+
        (r.integValidade?' · SSMA válida até '+br(r.integValidade):'')+'</div>'+
      (r.aviso?'<div style="margin-top:6px"><span class="pill warn">'+esc(r.aviso)+'</span></div>':'')+
      (r.obs?'<div class="meta" style="margin-top:4px">Obs.: '+esc(r.obs)+'</div>':'')+
      (mode==='out'&&!out&&isP()?'<div class="act"><button class="btn small" data-out="'+esc(r.id)+'">Dar baixa na saída</button></div>':'')+'</div>';
  }
  function empty(msg){return '<div class="empty">'+msg+'</div>'}
  function renderBadge(){
    if(!$('v-alertas').hidden&&!isP())lsSet('seen:'+role(),String(Date.now()));
    var seen=Number(lsGet('seen:'+role())||0),n=role()==='portaria'?0:alerts.filter(function(a){return a.ts>seen}).length;
    $('badge').hidden=!n;$('badge').textContent=n;
  }
  function renderHist(){
    var q=($('q').value||'').trim().toLowerCase();
    var list=regs.filter(function(r){return !q||[r.nome,r.empresa,r.placa,r.docNum].join(' ').toLowerCase().indexOf(q)>=0});
    if(!list.length){$('hist-list').innerHTML=empty(regs.length?'Nenhum registro encontrado para essa busca.':'O histórico começa a ser preenchido a partir da primeira entrada.');return}
    var html='',cur='';
    list.forEach(function(r){
      var k=dkey(r.entradaTs);
      if(k!==cur){cur=k;var n=list.filter(function(x){return dkey(x.entradaTs)===k}).length;html+='<h3 class="day">'+esc(fmtDia.format(new Date(r.entradaTs)))+' · '+n+' registro'+(n===1?'':'s')+'</h3>'}
      html+=card(r,'hist');
    });
    $('hist-list').innerHTML=html;
  }
  function render(){
    applyRole();
    var inside=regs.filter(function(r){return !r.saidaTs});
    $('out-list').innerHTML=inside.length?inside.map(function(r){return card(r,'out')}).join(''):empty('Ninguém aguardando saída. Cada entrada registrada aparece aqui para você dar baixa.');
    $('in-list').innerHTML=inside.length?inside.map(function(r){return card(r,'in')}).join(''):empty('Nenhuma pessoa ou veículo dentro da empresa neste momento.');
    var c={};inside.forEach(function(r){var k=r.tipo==='N/A'?'sem veículo':(r.tipo||'').toLowerCase();c[k]=(c[k]||0)+1});
    $('stats').innerHTML='<span><b>'+inside.length+'</b>no total</span>'+Object.keys(c).map(function(k){return '<span><b>'+c[k]+'</b>'+esc(k)+'</span>'}).join('');
    $('alert-h').textContent=isP()?'Alertas enviados às lideranças':'Alertas para '+ROLES[role()];
    $('alert-list').innerHTML=
      alerts.length?alerts.map(function(a){
        var s=a.tipo==='saida',rel=a.relacao||a.vinculo||'';
        var veic=a.tipoVeic&&a.tipoVeic!=='N/A'?esc(a.tipoVeic)+(a.placa?' <span class="plate">'+esc(a.placa)+'</span>':''):'Sem veículo';
        return '<div class="item '+(a.aviso&&!s?'alert-warn':s?'out':'in')+'"><div class="top"><strong>'+esc(a.nome)+' · '+esc(a.empresa)+'</strong><span class="pill '+(s?'out':'in')+'">'+(s?'Saída':'Entrada')+' '+hora(a.ts)+'</span></div>'+
        '<div class="meta">'+esc(rel)+' · '+veic+' · '+esc(a.motivo)+' → '+esc(a.destino)+'</div>'+
        '<div class="meta">'+(s?'Atividade concluída. Permanência: '+esc(a.permanencia):'Entrou em '+br(dkey(a.ts))+' às '+hora(a.ts))+'</div>'+
        (a.aviso&&!s?'<div style="margin-top:6px"><span class="pill warn">'+esc(a.aviso)+'</span></div>':'')+'</div>'}).join(''):empty('Nenhum alerta ainda. Quando a portaria registrar uma entrada ou saída, ela aparece aqui.');
    renderHist();renderRel();renderBadge();
  }

  /* foto do documento */
  document.addEventListener('click',async function(e){
    var b=e.target.closest('[data-foto]');if(!b||!db)return;
    try{
      var s=await db.doc('fotos/'+b.dataset.foto).get();
      if(!s.exists){toast('Foto não encontrada.');return}
      $('ov-img').src=s.data().img;$('ov').hidden=false;
    }catch(err){toast('Não foi possível abrir a foto.')}
  });
  $('ov').addEventListener('click',function(e){if(e.target===this||e.target.id==='ov-x')this.hidden=true});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')$('ov').hidden=true});
  $('q').addEventListener('input',renderHist);

  /* ações */
  function limpaForm(){
    $('form').reset();fotoData=null;integRec=null;prefilled=false;
    $('foto-prev').hidden=true;$('foto-st').textContent='Tire uma foto legível do documento.';
    updVeic();updInteg();
  }
  $('form').addEventListener('submit',async function(e){
    e.preventDefault();if(!db||busy||!isP())return;
    var ev=updInteg();
    if(ev.exigida&&!ev.ok){toast(ev.msg);return}
    if(!fotoData){toast('Tire a foto do documento antes de registrar a entrada.');$('foto').focus();return}
    busy=true;updInteg();
    var now=Date.now(),ref=db.collection('registros').doc(),key=docKey();
    var r={nome:$('nome').value.trim(),empresa:$('empresa').value.trim(),relacao:$('relacao').value,tipo:$('tipo').value,placa:$('placa').value,
      motivo:$('motivo').value,destino:$('destino').value,docTipo:$('doctipo').value,docNum:$('docnum').value.trim(),temFoto:true,
      integData:ev.exigida?ev.data:null,integValidade:ev.exigida?ev.validade:null,integValidadeNum:ev.exigida?Number(ev.validade.replace(/-/g,'')):null,aviso:ev.aviso||'',obs:$('obs').value.trim(),entradaTs:now,saidaTs:null};
    try{
      await db.doc('fotos/'+ref.id).set({img:fotoData,ts:now});
      await ref.set(r);
      await db.collection('alertas').add({tipo:'entrada',regId:ref.id,ts:now,nome:r.nome,empresa:r.empresa,relacao:r.relacao,tipoVeic:r.tipo,placa:r.placa,motivo:r.motivo,destino:r.destino,aviso:r.aviso});
      if(ev.exigida)await db.doc('integracoes/'+key).set({nome:r.nome,empresa:r.empresa,relacao:r.relacao,docTipo:r.docTipo,docNum:r.docNum,data:ev.data,validade:ev.validade,atualizadoTs:now});
      limpaForm();
      toast('Entrada registrada às '+hora(now)+'. Lideranças avisadas.');
    }catch(err){toast('Não foi possível registrar. Verifique a conexão e tente de novo.')}
    busy=false;updInteg();
  });
  $('out-list').addEventListener('click',async function(e){
    var b=e.target.closest('[data-out]');if(!b||!db||!isP())return;
    var r=regs.find(function(x){return x.id===b.dataset.out});if(!r)return;
    b.disabled=true;var now=Date.now();
    try{
      await db.doc('registros/'+r.id).update({saidaTs:now});
      await db.collection('alertas').add({tipo:'saida',regId:r.id,ts:now,nome:r.nome,empresa:r.empresa,relacao:r.relacao||r.vinculo||'',tipoVeic:r.tipo,placa:r.placa||'',motivo:r.motivo,destino:r.destino,aviso:'',permanencia:dur(r.entradaTs,now)});
      toast('Saída de '+r.nome+' registrada às '+hora(now)+'. Lideranças avisadas.');
    }catch(err){b.disabled=false;toast('Não foi possível dar baixa. Tente de novo.')}
  });

  /* relatórios */
  var PNOME={diario:'diário',semanal:'semanal',mensal:'mensal'};
  function periodo(p,ref){
    var s,e,label;
    if(p==='diario'){s=ref;e=addDias(ref,1);label=br(ref)}
    else if(p==='semanal'){var dow=new Date(ms(ref)).getUTCDay();s=addDias(ref,-((dow+6)%7));e=addDias(s,7);label='semana de '+br(s)+' a '+br(addDias(s,6))}
    else{var pr=ref.split('-');s=pr[0]+'-'+pr[1]+'-01';e=addMeses(s,1);label=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(ms(s)))}
    return {s:s,e:e,label:label};
  }
  function contar(list,f){var c={};list.forEach(function(r){var k=f(r)||'-';c[k]=(c[k]||0)+1});return Object.keys(c).map(function(k){return [k,c[k]]}).sort(function(a,b){return b[1]-a[1]})}
  function dados(){
    var p=$('rp').value,ref=$('rd').value||hoje(),pr=periodo(p,ref),a=tsDe(pr.s),z=tsDe(pr.e);
    var mm={};regsRel.concat(regs).forEach(function(r){if(r.entradaTs>=a&&r.entradaTs<z)mm[r.id]=r});var list=Object.keys(mm).map(function(k){return mm[k]}).sort(function(x,y){return x.entradaTs-y.entradaTs});
    var fin=list.filter(function(r){return r.saidaTs}),perm=fin.length?fin.reduce(function(s,r){return s+(r.saidaTs-r.entradaTs)},0)/fin.length/60000:0;
    return {p:p,ref:ref,label:pr.label,list:list,total:list.length,saidas:fin.length,dentro:list.length-fin.length,perm:perm};
  }
  async function atualizaRel(){
    var p=$('rp').value,ref=$('rd').value||hoje(),pr=periodo(p,ref);
    try{
      var sn=await db.collection('registros').where('entradaTs','>=',tsDe(pr.s)).where('entradaTs','<',tsDe(pr.e)).orderBy('entradaTs','asc').get();
      regsRel=sn.docs.map(function(d){var x=Object.assign({},d.data());x.id=d.id;return x});
    }catch(e){regsRel=[]}
    renderRel();
  }
  function renderRel(){
    if(!$('rd').value)$('rd').value=hoje();
    var d=dados();
    $('rel-range').textContent='Período: '+d.label;
    $('rel-tiles').innerHTML=[[d.total,'entradas'],[d.saidas,'saídas'],[d.dentro,'ainda na empresa'],[d.saidas?fmtMin(d.perm):'-','permanência média']].map(function(t){return '<div class="tile"><b>'+esc(t[0])+'</b><span>'+t[1]+'</span></div>'}).join('');
  }
  /* limpar registros de teste (somente SESMT; as regras do Firestore também exigem) */
  function limpaFecha(){$('limpa-box').hidden=true;$('limpa-abrir').hidden=false;$('limpa-txt').value='';$('limpa-ok').disabled=true;$('limpa-msg').textContent='';$('limpa-msg').className='integ-msg'}
  $('limpa-abrir').addEventListener('click',function(){if(role()!=='sesmt')return;this.hidden=true;$('limpa-box').hidden=false;$('limpa-txt').focus()});
  $('limpa-x').addEventListener('click',limpaFecha);
  $('limpa-txt').addEventListener('input',function(){$('limpa-ok').disabled=this.value.trim().toUpperCase()!=='LIMPAR'});
  $('limpa-ok').addEventListener('click',async function(){
    if(role()!=='sesmt')return;
    var btn=this,msg=$('limpa-msg'),total=0;
    btn.disabled=true;$('limpa-x').disabled=true;msg.className='integ-msg';msg.textContent='Apagando...';
    try{
      var cols=['registros','alertas','fotos','integracoes'];
      for(var i=0;i<cols.length;i++){
        var sn=await db.collection(cols[i]).get(),ids=sn.docs.map(function(d){return d.id});
        for(var j=0;j<ids.length;j+=20){
          await Promise.all(ids.slice(j,j+20).map(function(id){return db.doc(cols[i]+'/'+id).delete()}));
          total+=Math.min(20,ids.length-j);
          msg.textContent='Apagando... '+total+' itens';
        }
      }
      limpaFecha();await atualizaRel();toast('Registros apagados ('+total+' itens).');
    }catch(err){
      console.error(err);msg.className='integ-msg bad';
      msg.textContent='Não foi possível apagar tudo (apagados até aqui: '+total+'). Confira se as novas regras do Firestore foram publicadas.';
    }
    $('limpa-x').disabled=false;btn.disabled=$('limpa-txt').value.trim().toUpperCase()!=='LIMPAR';
  });
  $('rp').addEventListener('change',atualizaRel);$('rd').addEventListener('change',atualizaRel);
  $('rel-pdf').addEventListener('click',async function(){
    var btn=this;btn.disabled=true;
    try{
    await atualizaRel();
    var d=dados(),doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4'}),M=10,blue=[43,58,143];
    var lg=$('logo'),lh=15,lw=lg.naturalWidth?lh*lg.naturalWidth/lg.naturalHeight:36,tx=M;
    try{doc.addImage(lg.src,'PNG',M,7,lw,lh);tx=M+lw+6}catch(e){}
    doc.setFont('helvetica','bold');doc.setFontSize(11);doc.text('Minalba - Filial Belém',tx,13);
    doc.setFontSize(17);doc.text('Relatório '+PNOME[d.p]+' de portaria',tx,21);
    doc.setFont('helvetica','normal');doc.setFontSize(10);
    doc.text('Período: '+d.label,M,29);
    doc.text('Gerado em '+br(hoje())+' às '+hora(Date.now())+' - perfil: '+ROLES[role()],M,34);
    function tabela(head,body,extra){
      autoTable(doc,Object.assign({startY:(doc.lastAutoTable?doc.lastAutoTable.finalY+7:40),head:[head],body:body,theme:'grid',styles:{fontSize:8.5,cellPadding:1.8},headStyles:{fillColor:blue},margin:{left:M,right:M},tableWidth:'wrap'},extra||{}));
    }
    tabela(['Indicador','Valor'],[['Entradas no período',String(d.total)],['Saídas registradas',String(d.saidas)],['Ainda na empresa',String(d.dentro)],['Permanência média (quem saiu)',d.saidas?fmtMin(d.perm):'-']]);
    var cats=[['Relação de serviço',function(r){return r.relacao||r.vinculo}],['Veículo',function(r){return r.tipo==='N/A'?'Sem veículo':r.tipo}],['Destino',function(r){return r.destino}],['Motivo',function(r){return r.motivo}]],linhas=[];
    cats.forEach(function(c){contar(d.list,c[1]).forEach(function(x){linhas.push([c[0],x[0],String(x[1])])})});
    if(linhas.length)tabela(['Categoria','Item','Qtd.'],linhas);
    if(d.p!=='diario'){
      var dias={};d.list.forEach(function(r){var k=dkey(r.entradaTs);(dias[k]=dias[k]||[]).push(r)});
      var pd=Object.keys(dias).sort().map(function(k){var l=dias[k],f=l.filter(function(r){return r.saidaTs}),m=f.length?f.reduce(function(s,r){return s+(r.saidaTs-r.entradaTs)},0)/f.length/60000:0;return [br(k),String(l.length),String(f.length),f.length?fmtMin(m):'-']});
      if(pd.length)tabela(['Data','Entradas','Saídas','Permanência média'],pd);
    }
    doc.setFont('helvetica','bold');doc.setFontSize(12);
    var y=(doc.lastAutoTable?doc.lastAutoTable.finalY+10:36);
    if(y>180){doc.addPage();y=16}
    doc.text('Registros do período',M,y);
    if(!d.list.length){doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text('Nenhum registro no período.',M,y+7)}
    else autoTable(doc,{startY:y+3,head:[['Data','Nome','Empresa','Relação','Veículo / placa','Documento','Motivo','Destino','Entrada','Saída','Perm.','Integração SSMA']],
      body:d.list.map(function(r){return [br(dkey(r.entradaTs)),String(r.nome||'').toUpperCase(),r.empresa||'',r.relacao||r.vinculo||'',(r.tipo==='N/A'?'Sem veículo':(r.tipo||'')+(r.placa?' '+r.placa:'')),(r.docTipo||'')+' '+(r.docNum||''),r.motivo||'',r.destino||'',hora(r.entradaTs),r.saidaTs?hora(r.saidaTs):'na empresa',dur(r.entradaTs,r.saidaTs),r.integValidade?'até '+br(r.integValidade):'-']}),
      theme:'grid',styles:{fontSize:7.5,cellPadding:1.4,overflow:'linebreak'},headStyles:{fillColor:blue},margin:{left:M,right:M}});
    var n=doc.internal.getNumberOfPages();
    for(var i=1;i<=n;i++){doc.setPage(i);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text('Minalba - Filial Belém · Portaria integrada - página '+i+' de '+n,M,205)}
    var fn='Relatorio-portaria-'+d.p+'-'+(d.p==='mensal'?d.ref.slice(0,7):d.ref)+'.pdf';
    doc.save(fn);toast('Relatório salvo.');
    }catch(err){console.error(err);toast('Não foi possível gerar o PDF.')}
    btn.disabled=false;
  });

  /* acesso por perfil (Firebase Authentication) */
  var PERFIS=['portaria','sesmt','industrial','comercial','logistica'],started=false;
  function lmsg(t,c){var m=$('lmsg');m.textContent=t||'';m.className='integ-msg '+(c||'')}
  function lreset(){$('lperfil').value='';$('lsenha').value='';$('lbtn').disabled=true;lmsg('')}
  function showLogin(){$('boot').hidden=true;$('app').hidden=true;$('login').hidden=false;lreset()}
  function entrar(){
    $('boot').hidden=true;$('login').hidden=true;$('app').hidden=false;
    $('who-label').textContent='Perfil: '+ROLES[role()];
    if(!$('rd').value)$('rd').value=hoje();
    applyRole();render();show(isP()?'portaria':'alertas');
    startData();atualizaRel();
  }
  $('lperfil').addEventListener('change',function(){$('lbtn').disabled=!this.value;lmsg('')});
  $('lform').addEventListener('submit',async function(e){
    e.preventDefault();
    var p=$('lperfil').value,pw=$('lsenha').value;if(!p||!pw)return;
    $('lbtn').disabled=true;lmsg('Entrando...','warn');
    try{await entrarEmail(emailDoPerfil(p),pw);lmsg('')}
    catch(err){
      var c=err&&err.code;
      lmsg(c==='auth/too-many-requests'?'Muitas tentativas. Aguarde alguns minutos e tente de novo.':c==='auth/network-request-failed'?'Sem conexão com a internet.':'Perfil ou senha incorretos.','bad');
      $('lbtn').disabled=false;
    }
  });
  $('sair').addEventListener('click',function(){sairConta()});
  $('conta-btn').addEventListener('click',function(){show('conta')});
  $('cform').addEventListener('submit',async function(e){
    e.preventDefault();
    var a=$('csenha0').value,n=$('csenha1').value,n2=$('csenha2').value,m=$('cmsg');
    function msg(t,c){m.textContent=t;m.className='integ-msg '+c}
    if(n.length<6){msg('A nova senha precisa ter pelo menos 6 caracteres.','bad');return}
    if(n!==n2){msg('As senhas não são iguais.','bad');return}
    try{await trocarSenha(a,n);$('cform').reset();msg('Senha alterada.','good')}
    catch(err){msg(err&&err.code==='auth/network-request-failed'?'Sem conexão com a internet.':'Senha atual incorreta ou sessão expirada. Saia e entre de novo.','bad')}
  });

  /* dados */
  function stopData(){unsubs.forEach(function(u){try{u()}catch(e){}});unsubs=[];started=false;regs=[];regsRel=[];alerts=[];firstAlerts=true}
  function startData(){
    if(started)return;started=true;loadedAt=Date.now();
    function falha(){toast('Não foi possível carregar os dados. Verifique a conexão.')}
    unsubs.push(db.collection('registros').orderBy('entradaTs','desc').limit(300).onSnapshot(function(s){
      regs=s.docs.map(function(d){var x=Object.assign({},d.data());x.id=d.id;return x});render();
    },falha));
    unsubs.push(db.collection('alertas').orderBy('ts','desc').limit(100).onSnapshot(function(s){
      alerts=s.docs.map(function(d){return d.data()});
      if(!firstAlerts&&role()!=='portaria'){
        s.docChanges().forEach(function(c){
          if(c.type==='added'&&c.doc.data().ts>loadedAt){var a=c.doc.data();toast((a.tipo==='saida'?'Saiu: ':'Entrou: ')+a.nome+' ('+a.empresa+') às '+hora(a.ts))}
        });
      }
      firstAlerts=false;render();
    },falha));
  }
  $('logo').src=LOGO;$('logo2').src=LOGO;
  updVeic();updInteg();render();
  observarAuth(function(user){
    var p=user?perfilDoEmail(user.email):'';
    if(user&&p){session={perfil:p};entrar()}
    else{if(user)sairConta();stopData();session=null;render();showLogin()}
  });
})();
