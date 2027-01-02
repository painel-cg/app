// Cole aqui a configuração do seu projeto Firebase (ou informe na primeira tela do portal)
// subir este número a cada novidade publicada
const VERSAO='1.161';
document.querySelector('#versao').textContent='v'+VERSAO;
const FIREBASE_CONFIG = {apiKey:"AIzaSyBE4BsMvOz-qwlNnRGCS8Hb77z-q7toGl8",authDomain:"controle-gastos-45324.firebaseapp.com",projectId:"controle-gastos-45324",storageBucket:"controle-gastos-45324.firebasestorage.app",messagingSenderId:"576106035279",appId:"1:576106035279:web:05fc01df7e6c94d617923a"};

const $=s=>document.querySelector(s), telaGeral=$('#main'), telaGuardada=$('#main-plan'), dlg=$('#dlg');
let main=telaGeral, chavePlan=null;
function usarTela(el){ if(main===el)return; main.classList.add('guardada'); main.id=main===telaGeral?'main-geral':'main-plan'; el.classList.remove('guardada'); el.id='main'; main=el }
const MES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const F_BRL=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}), F_NF=new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}), F_INT=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const brl=v=>F_BRL.format(v||0);
const money=v=>`<span class="${v<-.004?'neg':''}">${brl(v)}</span>`;
// o banco devolve os campos em outra ordem: comparar sem depender dela evita regravar sem parar
const igual=(a,b)=>{const c=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);return c(a)===c(b)};
// redesenha sem perder a rolagem das tabelas com cabeçalho fixo
const mantemRolagem=desenhar=>(...a)=>{const p=[...main.querySelectorAll('.rola.tpt')].map(e=>[e.scrollLeft,e.scrollTop]);desenhar(...a);main.querySelectorAll('.rola.tpt').forEach((e,i)=>{if(p[i]){e.scrollLeft=p[i][0];e.scrollTop=p[i][1]}})};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const norm=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const slug=s=>norm(s).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const num=s=>{s=String(s).replace(/[R$\s]/g,'');if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');return s===''?NaN:Number(s)};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const r2=v=>Math.round(v*100)/100;

let S={cfg:{contas:[{id:'bradesco',nome:'Bradesco'},{id:'nubank',nome:'Nubank'},{id:'inter',nome:'Inter'}],meios:[{id:'conta',nome:'Conta / Pix',conta:'nubank'}],categorias:[{nome:'Outros',palavras:''},{nome:'Transferência',palavras:''}],aprendido:{}},saldos:{},lanc:[]};
let db, view='plan', mes=new Date().getFullYear()==2027?new Date().getMonth()+1:1, filtro='';

// ---------- avisos na própria página ----------
function perguntar(msg,{campo,cancela,din}={}){
  return new Promise(res=>{const d=document.createElement('dialog');
    d.innerHTML=`<p></p>${campo===undefined?'':din?comSinal('<input data-din inputmode="numeric">'):'<input>'}<p><button class="pri" data-ok>OK</button> ${cancela||campo!==undefined?'<button data-no>Cancelar</button>':''}</p>`;
    d.querySelector('p').textContent=msg;document.body.append(d);ligaSinal(d);const i=d.querySelector('input');if(i)i.value=campo;
    const fim=v=>{d.close();d.remove();res(v)};
    d.querySelector('[data-ok]').onclick=e=>{e.stopPropagation();fim(i?i.value:true)};
    const no=d.querySelector('[data-no]');if(no)no.onclick=e=>{e.stopPropagation();fim(i?null:false)};
    d.oncancel=()=>fim(i?null:false);d.showModal();});
}
const avisar=m=>{perguntar(m)}, confirmar=m=>perguntar(m,{cancela:true}), pedir=(m,v='')=>perguntar(m,{campo:v}), pedirValor=(m,v=0)=>perguntar(m,{campo:nf(v),din:true});

// campos em reais: formatam enquanto se digita (os centavos entram pela direita)
const mascaraS=v=>(/^\s*-/.test(v)?'-':'')+mascara(v.replace(/\D/g,'').slice(0,11));
const ehDin=e=>e.target.matches?.('input[data-din]');
document.addEventListener('input',e=>{if(ehDin(e))e.target.value=mascaraS(e.target.value)},true);
document.addEventListener('focusin',e=>{if(!ehDin(e))return;const i=e.target;i._ini=i.value;setTimeout(()=>{if(document.activeElement===i)i.select()},0)},true);
document.addEventListener('click',e=>{if(ehDin(e))e.target.select()},true);
document.addEventListener('change',e=>{if(ehDin(e))e.target._ini=e.target.value},true);
document.addEventListener('focusout',e=>{const i=e.target;if(ehDin(e)&&i._ini!==undefined&&i.value!==i._ini){i._ini=i.value;i.dispatchEvent(new Event('change',{bubbles:true}))}},true);
// o teclado do celular não tem "menos": botão ± para saldo negativo
const comSinal=campo=>`<div class="comsinal">${campo}<button type="button" data-sinal aria-label="Trocar o sinal">±</button></div>`;
function ligaSinal(d){d.querySelectorAll('[data-sinal]').forEach(b=>b.onclick=e=>{e.stopPropagation();const i=b.previousElementSibling,v=i.value;i.value=v.startsWith('-')?v.slice(1):'-'+(v||'0,00')})}

// ---------- cálculo ----------
const meio=id=>S.cfg.meios.find(m=>m.id===id);
const nomeConta=id=>S.cfg.contas.find(c=>c.id===id)?.nome||id;
// ano aberto na planilha; os saldos seguem de um ano para o outro
let anoP=2027;
const idx=x=>((x.ano||2027)-2027)*12+x.mes;
// Reembolso automático: soma dos meios marcados como reembolsáveis no mês
function valorDe(x){
  if(!x.auto||x.pago) return x.valor;
  return r2(-S.lanc.filter(y=>idx(y)===idx(x)&&y.tipo==='mov'&&!y.auto&&meio(y.meio)?.reembolsavel).reduce((a,y)=>a+y.valor,0));
}
function efeito(x,v=valorDe(x)){ return x.tipo==='transf'?{[x.conta]:-v,[x.para]:v}:{[x.conta]:v}; }
function projecao(ate){
  const s={};S.cfg.contas.forEach(c=>s[c.id]=S.saldos[c.id]||0);
  S.lanc.filter(x=>!x.pago&&x.mes<=ate).forEach(x=>{for(const[c,v]of Object.entries(efeito(x)))s[c]=(s[c]||0)+v});
  return s;
}
const soma=o=>Object.values(o).reduce((a,b)=>a+b,0);
function categorizar(desc){
  const n=norm(desc); if(!n) return 'Outros';
  if(n.startsWith('reembolso')) return 'Reembolsos';
  if(n.startsWith('poup')) return 'Poupança';
  if(S.cfg.aprendido?.[n]) return S.cfg.aprendido[n];
  let best=['Outros',0];
  for(const c of S.cfg.categorias) for(const k of c.palavras.split(',').map(norm).filter(Boolean)){
    const re=new RegExp('(^|[^a-z0-9])'+k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+(k.length<4?'($|[^a-z0-9])':''));
    if(re.test(n)&&k.length>best[1]) best=[c.nome,k.length];
  }
  return best[0];
}

// ---------- gravação ----------
let nGravou=0; // conta as alterações feitas aqui, para saber se a planilha guardada ainda vale
const gravar=ops=>(ops.some(o=>/^(lanc\/|meta\/(saldos|config))/.test(o[1]))&&nGravou++,db.batch(ops)).catch(e=>avisar('Não gravou: '+e.message));
const incs=(d,sinal=1)=>Object.entries(d||{}).filter(([,v])=>v).map(([c,v])=>['inc','meta/saldos',c,r2(v*sinal)]);
async function alternarPago(x){
  if(!x.pago){ marcarPagas([x],`${x.desc}: ${x.tipo==='transf'?'transferido':valorDe(x)>0?'recebido':'pago'}`);
  }else{
    if(!x.aplicado&&!await confirmar('Este item veio da planilha já pago, então o saldo não muda ao reabrir. Ele passa a contar como pendente. Continuar?'))return;
    const {aplicado,...y}=x; gravar([['set','lanc/'+x.id,{...y,pago:false}],...incs(aplicado,-1)]);
  }
}

// ---------- telas ----------
const CORES={'Condomínio':'#8e44ad','Moradia':'#2f6fd6','Carro e transporte':'#d9771e','Mercado':'#7a9a01','Restaurantes e lazer':'#d6457a','Saúde e cuidados':'#0f9d9a','Viagens':'#5b5bd6','Assinaturas e serviços':'#6d7f8f','Compras e presentes':'#b5651d','Poupança':'#b58900','Impostos':'#c0392b','Salário':'#1e8e3e','Reembolsos':'#00a3d9','Transferência':'#888888','Outros':'#a0a0a0'};
const cor=c=>S.cfg.categorias.find(k=>k.nome===c)?.cor||CORES[c]||'#a0a0a0';
const PAGINAS={plan:'Planilha anual',ano:'Resumo',cat:'Categorias',prest:'Prestação de contas'};
// um grupo por ano com lançamentos; anos encerrados ficam recolhidos
const MENU_GERAL=[[null,[['pat','Patrimônio'],['invest','Investimentos'],['apos','Aposentadoria']]],['Salário',[['salario','Evolução'],['racional','Racional']]],[null,[['viagem','Viagem'],['dolar','Dólar nos cartões'],['milhas','Milhas'],['irpf','IRPF'],['fgts','FGTS']]],['Despesas Mínimas',[['mincfg','Configuração'],['minfim','Final']]],['Testamento',[['testcfg','Configuração'],['testfim','Final']]],[null,[['config','Ajustes']]]];
let antigosAbertos=false;
const anoDaTela=k=>k==='plan'?anoP:anoSel??anoPadrao();
const menuAtivo=k=>{const m=k.match(/^(\d{4})-(.+)$/);if(!m)return view===k;if(m[2]==='fechar')return view==='fechar'&&fecharDe===+m[1];return m[2]==='gerar'?view==='gerar'&&gerDe===+m[1]:view===m[2]&&anoDaTela(m[2])===+m[1]};
const botaoMenu=(k,n,sub)=>`<button data-v="${k}" class="${sub?'sub':''} ${menuAtivo(k)?'on':''}">${n}</button>`;
function htmlMenu(){
  const hoje=new Date().getFullYear(), com=[...new Set([2027,...anosDados()])].sort((a,b)=>a-b), ultimo=com[com.length-1];
  const grupo=y=>{const itens=Object.entries(PAGINAS).map(([k,n])=>[y+'-'+k,n]);
    // o último ano gera o seguinte; dá para refazer só um ano que ainda não começou
    if(y===ultimo)itens.push([y+'-gerar','⧉ Gerar '+(y+1)]); else if(y+1===ultimo&&ultimo>hoje)itens.push([y+'-gerar','↻ Refazer '+ultimo]);
    itens.push([y+'-fechar',itemFechar(y)]);
    return `<div class="sec">Controle Gastos ${y}</div>${itens.map(([k,n])=>botaoMenu(k,n,true)).join('')}`};
  // o ano corrente fica no topo; os seguintes, lá embaixo
  const velhos=com.filter(y=>y<hoje), abertos=com.filter(y=>y>=hoje), atuais=abertos.slice(0,1), proximos=abertos.slice(1);
  const pend=anosPendentes();
  const topo=pend.length?`<div class="sec">Pendente</div>${pend.map(y=>botaoMenu(y+'-fechar',`⚠ Fechar ano ${y}`,true)).join('')}`:'';
  // 2026 não tem planilha no portal: só o fechamento, guardado com os anos anteriores depois de feito
  const g2026=pend.includes(2026)?'':`<div class="sec">Controle Gastos 2026</div>${botaoMenu('2026-fechar',itemFechar(2026),true)}`;
  const geral=l=>l.map(([g,itens])=>`${g?`<div class="sec">${g}</div>`:'<hr>'}${itens.map(([k,n])=>botaoMenu(k,n,!!g)).join('')}`).join('');
  const antigos=(2026<hoje?g2026:'')+velhos.map(grupo).join('');
  return topo+(2026<hoje?'':g2026)+atuais.map(grupo).join('')+(antigos?`<details class="antigos" ${antigosAbertos?'open':''}><summary>Anos anteriores</summary>${antigos}</details>`:'')
    +geral(MENU_GERAL.slice(0,-1))+(proximos.length?'<hr>'+proximos.map(grupo).join(''):'')+geral(MENU_GERAL.slice(-1));
}
const nomePagina=v=>({...PAGINAS,pat:'Patrimônio',invest:'Investimentos',salario:'Salário evolução',racional:'Salário racional',fgts:'FGTS',viagem:'Viagem',dolar:'Dólar nos cartões',milhas:'Milhas',irpf:'IRPF',gerar:'Gerar próximo ano',testcfg:'Testamento · Configuração',testfim:'Testamento · Final',mincfg:'Despesas Mínimas · Configuração',minfim:'Despesas Mínimas · Final',apos:'Aposentadoria',fechar:'Fechar ano '+fecharDe,config:'Ajustes'})[v];
// atalhos dos meses no cabeçalho
let posicionou=false;
function mesesTopo(){
  const n=$('#mn'); if(!n.childElementCount)n.innerHTML=MES.map((x,i)=>`<button type="button" data-mh="${i+1}" aria-label="${x} de 2027">${x.slice(0,3)}</button>`).join('');
  // ponto discreto nos meses com algum saldo negativo (mesma regra do ⚠ no título do mês)
  const doAno=saldosAno();
  for(const b of n.children){const s=doAno(+b.dataset.mh), ruim=[...new Set([s.antes15,s.antes30,s.fim].flatMap(o=>negativas(junta(o))))];
    b.classList.toggle('neg-m',!!ruim.length); b.title=ruim.length?'Saldo negativo: '+ruim.join(', '):''}
  marcaMes();
}
function marcaMes(){
  const n=$('#mn'), w=view==='plan'&&$('.planw'); let atual=0;
  if(w){const topo=w.getBoundingClientRect().top+60; atual=1; for(let m=1;m<=12;m++){const t=$('#m'+m); if(t&&t.getBoundingClientRect().top<=topo)atual=m}}
  for(const b of n.children){const on=+b.dataset.mh===atual; if(on&&!b.classList.contains('on'))n.scrollLeft=b.offsetLeft-n.offsetLeft-(n.clientWidth-b.offsetWidth)/2; b.classList.toggle('on',on); b.classList.toggle('hoje',+b.dataset.mh===mesVigente())}
}
document.addEventListener('scroll',e=>{if(e.target.classList?.contains('planw'))marcaMes()},true);
// equalização automática das transferências Bradesco → Nubank, da quinzena atual até dezembro
const ehEq=x=>x.tipo==='transf'&&x.conta===DE&&x.para===PARA;
function planoEq(){
  const original=S.lanc, copia=original.map(x=>({...x})), qs=[], presas=[], antesAno=anoP;
  S.lanc=copia; // simula sobre uma cópia; nada é gravado aqui
  try{
   for(const a of [...new Set([2027,...copia.map(anoDe)])].sort()){
    anoP=a; const vig=mesVigente(), ini=vig<1?0:vig>12?24:(vig-1)*2+(new Date().getDate()>15?1:0), doAno=[];
    for(let i=ini;i<24;i++){const m=Math.floor(i/2)+1, q=i%2+1, todas=copia.filter(x=>anoDe(x)===a&&x.mes===m&&x.q===q&&ehEq(x));
      if(todas.some(x=>x.pago||x.fixo))continue;
      doAno.push({i,a,m,q,linhas:todas,antes:todas.reduce((a_,x)=>a_+x.valor,0)}); todas.forEach(x=>x.valor=0);}
    for(const k of doAno){
      const mes=saldosAno(a), s=mes(k.m), o=k.q===1?s.antes15:s.antes30, b=o[DE]||0, n=o[PARA]||0;
      let menor=b; // o que o Bradesco ainda vai precisar nas quinzenas seguintes
      for(let j=k.i+1;j<24;j++){const t=mes(Math.floor(j/2)+1);menor=Math.min(menor,(j%2?t.antes30:t.antes15)[DE]||0)}
      menor=Math.min(menor,mes(12).fim[DE]||0);
      const baixo=v=>Math.floor((v-FOLGA)/100)*100;
      // concentra na 2ª quinzena: ela leva a sobra e já cobre a 1ª do mês seguinte
      // a 1ª só recebe transferência se o Nubank fosse ficar negativo antes do salário
      const seg=k.q===2, falta=seg&&k.m<12?Math.min(n,mes(k.m+1).antes15[PARA]||0):n;
      const novo=Math.max(0,seg?baixo(menor):0,Math.min(Math.ceil(Math.max(0,-falta)/100)*100,baixo(b)));
      if(k.linhas.length)k.linhas.forEach((x,j)=>x.valor=j?0:novo);
      else if(novo){const x={id:`eq-${a}-${k.m}-${k.q}`,ano:a,mes:k.m,q:k.q,dia:'',desc:'Transferência BRA >> NUBANK',cat:'Transferência',sub:'',valor:novo,conta:DE,para:PARA,meio:'conta',parcela:'',obs:'',ord:Date.now(),tipo:'transf',pago:false};copia.push(x);k.linhas=[x]}
      k.novo=novo;
    }
    const final=saldosAno(a);
    for(let i=ini;i<24;i++){const m=Math.floor(i/2)+1, t=final(m), o=i%2?t.antes30:t.antes15, r=negativas(junta(o)).filter(n_=>n_!==nomeConta(INTER));
      if(r.length)presas.push(`${MES[m-1].slice(0,3)}${a>2027?'/'+(a%100):''} ${i%2+1}ª (${r.join(', ')})`)}
    qs.push(...doAno);
   }
  }finally{S.lanc=original;anoP=antesAno}
  const mudancas=[], ops=[], antigas=[], novas=[];
  for(const k of qs){
    for(const x of k.linhas){const y=original.find(z=>z.id===x.id);
      if(y&&r2(y.valor)===r2(x.valor))continue; if(!y&&!x.valor)continue;
      ops.push(['set','lanc/'+x.id,{...x,moeda:'BRL',valorUsd:null,cotacao:null}]); if(y)antigas.push(y); else novas.push(x.id);}
    if(r2(k.antes)!==r2(k.novo||0))mudancas.push(`${MES[k.m-1].slice(0,3)}${k.a>2027?'/'+(k.a%100):''} ${k.q}ª: ${brl(k.antes)} → ${brl(k.novo||0)}`);
  }
  return{ops,mudancas,presas,antigas,novas};
}
let tEq=0, eqFeita=null;
function agendarEq(){
  clearTimeout(tEq); if(!S.cfg.autoEq)return;
  tEq=setTimeout(async()=>{
    if(!S.cfg.autoEq||S.servidor===false||!S.lanc.length||!Object.keys(S.saldos).length)return;
    if(document.querySelector('dialog[open]'))return agendarEq(); // espera fechar a janela em uso
    const chave=[nGravou,S.lanc,S.saldos,S.cfg,new Date().toDateString()];
    if(eqFeita&&chave.every((v,i)=>v===eqFeita[i]))return;
    const p=planoEq(); eqFeita=chave; if(!p.ops.length)return;
    await gravar(p.ops);render();
    if(p.mudancas.length)aviso(`Transferências ajustadas: ${p.mudancas[0]}${p.mudancas.length>1?` (+${p.mudancas.length-1})`:''}`,async()=>{
      // desfazer trava os valores anteriores, senão seriam recalculados na hora
      await gravar([...p.antigas.map(x=>['set','lanc/'+x.id,{...x,fixo:true}]),...p.novas.map(id=>['del','lanc/'+id])]);render()});
  },500);
}
async function alternarEq(){
  if(S.cfg.autoEq){
    if(!await confirmar('A equalização automática está ligada.\n\nDesligar? Os valores das transferências ficam como estão.'))return;
    S.cfg.autoEq=false;await gravar([['set','meta/config',S.cfg]]);return render();
  }
  const p=planoEq();
  const lista=p.mudancas.length?`Vai mudar agora:\n${p.mudancas.join('\n')}`:'Nenhum valor precisa mudar agora.';
  const presas=p.presas.length?`\n\nContinuam negativas mesmo assim:\n${p.presas.join('\n')}`:'';
  if(!await confirmar(`Ligar a equalização automática das transferências Bradesco → Nubank?\n\n${lista}${presas}`))return;
  S.cfg.autoEq=true;await gravar([['set','meta/config',S.cfg],...p.ops]);render();
}
// "2028-plan", "2028-gerar"... abrem a página no ano do grupo
function abrirAno(y,k){
  if(k==='gerar'){if(gerDe!==y){gerDe=y;gerEd={}}}
  else if(k==='fechar'){if(fecharDe!==y){fecharDe=y;fechRasc={}}}
  else{anoSel=y; if(k==='plan'&&anoP!==y){anoP=y;posPlan=[0,0];const w=$('.planw');if(w)w.remove()}}
  view=k;menu(false);render();
}
function botaoVai(){
  const b=$('#vai'), d={viagem:['dolar','💵 Dólar nos cartões'],dolar:['viagem','✈️ Viagem'],invest:['apos','🎯 Aposentadoria'],apos:['invest','📈 Investimentos']}[view];
  b.hidden=!d; document.body.classList.toggle('comvai',!!d);
  if(d){b.textContent=d[1];b.onclick=e=>{e.stopPropagation();abrirPagina(d[0]);scrollTo(0,0)}}
}
function abrirPagina(v){
  const m=v.match(/^(\d{4})-(.+)$/); if(m)return abrirAno(+m[1],m[2]);
  if(PAGINAS[v])return abrirAno(anoPadrao(),v);
  if(v==='apos')aposAba='meses';
  view=v;menu(false);render();
  if(v==='testcfg'||v==='testfim')atualizaIpca();
}
let anoInicial=false;
// alerta flutuante quando a tela é de um ano que não é o corrente
function avisoAno(){
  const b=$('#fora'), y=view==='plan'||PAGINAS[view]?anoDaTela(view):null, atual=anoPadrao(), v=view;
  b.hidden=!y||y===atual; if(b.hidden)return;
  b.textContent=`⚠ Você está em ${y} · voltar a ${atual}`; b.onclick=()=>abrirAno(atual,v);
}
function montaMenu(){
  $('#menu').innerHTML=`<div class="marca">Meu <em>controle</em></div>`+htmlMenu();
  const det=$('#menu .antigos'); if(det)det.ontoggle=()=>antigosAbertos=det.open;
  $('#menu').insertAdjacentHTML('beforeend',`<div class="sec">Tema</div><div class="temas">${TEMAS.map(([k,n,c])=>`<button data-tema-op="${k}" class="${tema===k?'on':''}"><i style="background:${c}"></i>${n}</button>`).join('')}</div>`);
  $('#ham').classList.toggle('pend',anosPendentes().length>0);
}
function render(){
  if(!anoInicial&&S.lanc.length){anoInicial=true;anoP=anoPadrao()}
  if(view!=='plan')apagaDestaque();
  else if(destaque&&!destaque.visto){const y=S.lanc.find(z=>z.id===destaque.id); if(y&&anoDe(y)!==anoP){anoP=anoDe(y);posPlan=[0,0]}}
  const pw=$('.planw'); if(pw&&!pw.closest('.guardada'))posPlan=[pw.scrollLeft,pw.scrollTop];
  usarTela(view==='plan'?telaGuardada:telaGeral); if(view==='plan')telaGeral.innerHTML='';
  garantirReembolso(); garantirInter(); garantirOrdem(); garantir13(); limparRotulo13(); mover13(); subcategorias13(); garantirEspeciais(); sincFgts(); fotoPat();
  montaMenu();
  $('#titulo').textContent=nomePagina(view)+(view==='plan'?' '+anoP:''); document.title='Controle de Gastos '+anoP;
  $('#atual').innerHTML=`<button class="ed" data-aj="1"><small>Saldo atual ✎ ajustar</small>${brl(soma(S.saldos))}</button>`;
  const tela={plan:telaPlan,gerar:telaGerar,ano:telaAno,cat:telaCat,prest:telaPrest,pat:telaPat,invest:telaInvest,salario:telaSalario,racional:telaRac,fgts:telaFgts,viagem:telaViagem,dolar:telaDolar,milhas:telaMilhas,irpf:telaIrpf,testcfg:telaTestCfg,testfim:telaTestFim,mincfg:telaMinCfg,minfim:telaMinFim,apos:telaApos,fechar:telaFechar,config:telaConfig}[view]; document.body.classList.toggle('testfim',view==='testfim');
  $('#add').hidden=!['plan','ano','cat'].includes(view); botaoVai(); $('#tf').hidden=view!=='plan'; $('#vpg').hidden=view!=='plan'; if(view!=='plan')$('#vpm')?.remove(); document.body.classList.toggle('larga',view==='plan'); document.body.classList.toggle('racional',view==='racional');
  avisoAno();
  // a planilha só é refeita quando algum dado, filtro ou o dia mudou
  const chave=view==='plan'?[anoP,filtro,[...catsF].join(),[...tiposF].join(),modoPg,nGravou,S.mi,S.lanc,S.saldos,S.cfg,new Date().toDateString()]:null;
  if(chave&&chavePlan&&chave.every((v,i)=>v===chavePlan[i])&&main.querySelector('.planw')){const w=$('.planw');w.scrollLeft=posPlan[0];w.scrollTop=posPlan[1]}
  else if(tela){tela(); if(chave)chavePlan=chave} else main.innerHTML=`<div class="card"><b>${esc(nomePagina(view))}</b><p class="m">Ainda não construído. Fica reservado no menu.</p></div>`;
  // ao abrir, a planilha já vai para o mês corrente
  if(!posicionou&&view==='plan'&&S.lanc.length){posicionou=true;const m=mesVigente();if(m>=2&&m<=12){irMes(m);const w=$('.planw');posPlan=[w.scrollLeft,w.scrollTop]}}
  document.documentElement.style.setProperty('--capa-h',$('.capa').offsetHeight+'px');
  mesesTopo();
  mostraDestaque(); if(view!=='plan')saiConf(); $('#conf').hidden=view!=='plan'; pintaConf();
  const eq=$('#eqa'); eq.hidden=view!=='plan'; eq.classList.toggle('on',!!S.cfg.autoEq); eq.setAttribute('aria-pressed',!!S.cfg.autoEq); eq.title='Equalização automática '+(S.cfg.autoEq?'ligada':'desligada');
  agendarEq();
}
// tema (fica salvo no aparelho)
const TEMAS=[['auto','Automático','linear-gradient(135deg,#eef0f4 50%,#14213d 50%)'],['claro','Marinho claro','#24407a'],['escuro','Noite','#0e121a'],['esmeralda','Esmeralda','#0f6b52'],['vinho','Vinho','#7a2540'],['areia','Areia','#8a5a2b']];
let tema='auto'; try{tema=localStorage.getItem('tema')||'auto'}catch{}
const aplicaTema=()=>{document.documentElement.dataset.tema=TEMAS.some(t=>t[0]===tema)?tema:'auto'};
aplicaTema();
const menu=abrir=>{$('#menu').classList.toggle('aberto',abrir);$('#veu').classList.toggle('aberto',abrir)};
// saldos de um mês: início, atual (início + já pagos), dia 15 e fim
const zero=()=>Object.fromEntries(S.cfg.contas.map(c=>[c.id,0]));
const junta=(...l)=>{const o=zero();l.forEach(s=>{for(const[c,v]of Object.entries(s))o[c]=(o[c]||0)+v});return o};
const efeitoMes=x=>x.pago?(x.aplicado||{}):efeito(x);
const depoisSal=x=>!!x.posSal&&x.mes===12;
function saldosDoMes(m,a=anoP){
  const T=(a-2027)*12+m, antes=[S.saldos], doMes=[];
  for(const x of S.lanc){if(x.pago)continue; const i=idx(x); if(i<T)antes.push(efeito(x)); else if(i===T)doMes.push([x,efeito(x)])}
  const base=junta(...antes), ate=f=>junta(base,...doMes.filter(([x])=>f(x)).map(y=>y[1]));
  return {inicio:base,antes15:ate(x=>x.q===1&&!x.sal),apos15:ate(x=>x.q===1),antes30:ate(x=>x.q===1||(!x.sal&&!depoisSal(x))),posSal:ate(x=>!depoisSal(x)),fim:ate(()=>true)};
}
// o mesmo que saldosDoMes para um ano inteiro, lendo os lançamentos uma vez só
function saldosAno(a=anoP){
  const T0=(a-2027)*12, antes=[S.saldos], por=Array.from({length:13},()=>[]), meses=[];
  for(const x of S.lanc){if(x.pago)continue; const i=idx(x)-T0; if(i<1)antes.push(efeito(x)); else if(i<=12)por[i].push([x,efeito(x)])}
  let base=junta(...antes), feito=0;
  return m=>{
    while(feito<m){const d=por[++feito], ini=base, ate=f=>junta(ini,...d.filter(([x])=>f(x)).map(y=>y[1])), fim=ate(()=>true);
      meses[feito]={inicio:ini,antes15:ate(x=>x.q===1&&!x.sal),apos15:ate(x=>x.q===1),antes30:ate(x=>x.q===1||(!x.sal&&!depoisSal(x))),posSal:ate(x=>!depoisSal(x)),fim}; base=fim}
    return meses[m];
  };
}
// quais linhas a planilha mostra: não pagas, só pagas ou todas
let modoPg='abertos'; try{const v=localStorage.getItem('ver-pagas');modoPg=v==='1'?'todos':['todos','pagos'].includes(v)?v:'abertos'}catch{}
const ehCartao=m=>!!m&&(m.cartao??!['da','conta'].includes(m.id));
const familia=m=>m.nome.replace(/\s+(s[eé]rgio|andr[eé]a)$/i,'').trim();
const vencDe=k=>Math.min(31,Math.max(1,Number(k?.venc)||20));
const ultimoDia=(m,a=anoP)=>new Date(a,m,0).getDate();
const dd=(d,m,a=anoP)=>`${String(Math.min(d,ultimoDia(m,a))).padStart(2,'0')}/${String(m).padStart(2,'0')}`;
// data de cada linha; "est" = a planilha não trazia data
function dataLinha(x){
  const d=String(x.dia||''); if(/^\d{2}\/\d{2}\/\d{4}$/.test(d))return{t:d.slice(0,5),full:d};
  const A=anoDe(x); if(x.sal)return{t:dd(x.q===1?15:30,x.mes,A)}; if(/^\d{1,2}$/.test(d))return{t:dd(+d,x.mes,A)};
  const k=meio(x.meio); return{t:dd(x.tipo==='mov'&&ehCartao(k)?vencDe(k):x.q===1?15:30,x.mes,A),est:true};
}
// AAAA-MM-DD, para ordenar (compras antigas vêm antes)
function chaveData(x){const l=dataLinha(x);if(l.full)return l.full.split('/').reverse().join('-');const[d,m]=l.t.split('/');return `${anoDe(x)}-${m}-${d}`}
const negativas=o=>S.cfg.contas.filter(c=>(o[c.id]||0)<-.004).map(c=>c.nome);
const nf=v=>F_NF.format(v);
const cel=v=>`<td class="v ${v<-.004?'neg':v>.004?'pos':''}">${Math.abs(v)<.004?'':nf(v)}</td>`;
const nCol=()=>S.cfg.contas.length+6;
const linhaSaldo=(nome,o,cls)=>{const neg=negativas(o);return `<tr class="saldo ${cls}"><th>${neg.length?`<span class="alerta" title="Negativo: ${esc(neg.join(', '))}">⚠</span> `:''}${nome}</th><td></td>${S.cfg.contas.map(c=>`<td class="v ${o[c.id]<-.004?'ruim':''}">${nf(o[c.id]||0)}</td>`).join('')}<td class="v ${soma(o)<-.004?'ruim':''}">${nf(soma(o))}</td><td></td><td></td><td></td></tr>`};
const vazias=()=>S.cfg.contas.map(()=>'<td></td>').join('');
// recorrente: a mesma descrição aparece mais de uma vez (parcelamentos já têm o selo n/m)
let REP={l:null,n:0,m:new Map()};
function vezes(x){
  if(REP.l!==S.lanc||REP.n!==S.lanc.length){const m=new Map();for(const y of S.lanc)if(!y.parcela){const k=norm(y.desc);m.set(k,(m.get(k)||0)+1)}REP={l:S.lanc,n:S.lanc.length,m}}
  return x.parcela?0:REP.m.get(norm(x.desc))||0;
}
function ocorrencias(id){
  const x=S.lanc.find(y=>y.id===id); if(!x)return;
  const k=norm(x.desc), hoje=new Date().getFullYear(), anos_=[hoje,hoje+1];
  if(!anos_.includes(anoDe(x)))anos_.push(anoDe(x));
  // parcelado: junta todas as parcelas da mesma compra, de qualquer ano
  const n=x.parcela?.split('/')[1], mesma=l=>x.parcela?l.parcela?.split('/')[1]===n&&(x.grupo?l.grupo===x.grupo:norm(l.desc)===k):norm(l.desc)===k;
  if(x.parcela)anos_.splice(0,anos_.length,...[...new Set(S.lanc.filter(mesma).map(anoDe))].sort());
  const todas=S.lanc.filter(mesma), soma=l=>nf(l.reduce((s,o)=>s+valorDe(o),0));
  // parcelas anteriores ao portal entram no total pelo valor da primeira que existe aqui
  const num_=o=>+o.parcela.split('/')[0], prim=x.parcela?todas.slice().sort((a,b)=>num_(a)-num_(b))[0]:null, fora=prim?num_(prim)-1:0;
  const total=x.parcela?todas.reduce((s,o)=>s+valorDe(o),0)+(fora?fora*valorDe(prim):0):0;
  const resumo=x.parcela?`<div class="m">Parcelado em ${esc(n)}x · ${todas.length} no portal<br><b>Total da compra: ${fora?'≈ ':''}${nf(total)}</b>${fora?`<br>Antes do portal (${fora}x): ≈ ${nf(fora*valorDe(prim))}`:''}<br>Pago: ${soma(todas.filter(o=>o.pago))} · Falta: ${soma(todas.filter(o=>!o.pago))}</div>`:'';
  const blocos=anos_.map(y=>[y,S.lanc.filter(l=>anoDe(l)===y&&mesma(l)).sort((a,b)=>a.mes-b.mes||dataLinha(a).t.localeCompare(dataLinha(b).t))]).filter(b=>b[1].length);
  dlg.innerHTML=`<div class="topo"><h2>${esc(x.desc.trim())}</h2><button type="button" data-no>✕</button></div><div class="m">${esc(rotCat(x))}${recDe(x)?' · '+recDe(x):''}</div><p><button type="button" class="pri" id="ocm">⧉ Alteração em massa</button></p>${resumo}${blocos.map(([y,l])=>`<div class="inv"><h4>${y} · ${l.length} ${l.length>1?'lançamentos':'lançamento'}</h4>${l.map(o=>`<div class="lp"><span>${MES[o.mes-1].slice(0,3)} · ${dataLinha(o).t}${o.parcela?' · '+esc(o.parcela):''}${o.pago?' · ✓':''}</span><b class="${valorDe(o)<0?'neg':'pos'}">${nf(valorDe(o))}</b></div>`).join('')}<div class="lp"><span><b>Total</b></span><b>${nf(l.reduce((s,o)=>s+valorDe(o),0))}</b></div></div>`).join('')}`;
  dlg.querySelector('[data-no]').onclick=()=>dlg.close(); $('#ocm').onclick=e=>{e.stopPropagation();emMassa(x)}; if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// a recorrência é da subcategoria
const subsDe=c=>S.cfg.categorias.find(k=>k.nome===c)?.subs||[];
const recDe=x=>x.parcela?'':subsDe(x.cat).find(s=>s.nome===x.sub)?.rec||'';
const rotCat=x=>x.cat+(x.sub&&x.sub!==x.cat?' · '+x.sub:'');
const subDaDesc=(d,c)=>{const n=norm(d);return S.lanc.find(y=>y.cat===c&&y.sub&&norm(y.desc)===n)?.sub||''};
const opSubs=(c,sel)=>`<option value="">(sem subcategoria)</option>`+subsDe(c).map(s=>`<option ${s.nome===sel?'selected':''}>${esc(s.nome)}</option>`).join('');
async function classificar(d){
  if(!await confirmar('Aplicar as subcategorias aos lançamentos? Valores e marcas de pago não mudam.'))return;
  const cfg={...S.cfg,categorias:S.cfg.categorias.map(c=>{const atuais=c.subs||[];return{...c,subs:[...atuais,...(d.subs[c.nome]||[]).filter(s=>!atuais.some(a=>a.nome===s.nome))]}})};
  const ops=[['set','meta/config',cfg]];let q=0;
  for(const x of S.lanc){const s=d.mapa[norm(x.desc)];if(!x.sub&&s&&cfg.categorias.find(c=>c.nome===x.cat)?.subs.some(k=>k.nome===s)){ops.push(['set','lanc/'+x.id,{...x,sub:s}]);q++}}
  S.cfg=cfg;await gravar(ops);render();avisar(q+' lançamentos classificados.');
}
function garantirReembolso(){
  if(S.servidor===false)return; // espera os dados confirmados pelo servidor
  const modelo=S.lanc.find(x=>x.auto); if(!modelo||!S.cfg.meios?.some(m=>m.reembolsavel))return;
  const feitos=S.cfg.reembAnos||[], novos=[...new Set(S.lanc.map(anoDe))].filter(y=>!feitos.includes(y)); if(!novos.length)return;
  const ops=[];
  for(const ano of novos)for(let m=1;m<=12;m++){
    if(S.lanc.some(x=>x.auto&&anoDe(x)===ano&&x.mes===m))continue;
    const z={...modelo,id:`reemb-${ano}-${m}`,ano,mes:m,valor:0,pago:false,dia:'',obs:'',parcela:'',valorUsd:null,cotacao:null,moeda:'BRL'};delete z.aplicado;
    ops.push(['set','lanc/'+z.id,z]);
  }
  S.cfg.reembAnos=[...feitos,...novos];ops.push(['set','meta/config',S.cfg]);gravar(ops);
}
// acerta a transferência da quinzena: Bradesco fica com uma folga pequena e o resto vai para o Nubank
const FOLGA=100;
async function equalizar(m,q){
  const s=saldosDoMes(m), antes=q===1?s.antes15:s.antes30, extra=anoP!==2027?{ano:anoP}:{};
  const linhas=S.lanc.filter(x=>x.mes===m&&anoDe(x)===anoP&&x.q===q&&x.tipo==='transf'&&x.conta===DE&&x.para===PARA&&!x.pago), t0=linhas.reduce((a_,x)=>a_+x.valor,0);
  const bSem=r2((antes[DE]||0)+t0), nSem=r2((antes[PARA]||0)-t0), novo=Math.max(0,Math.floor((bSem-FOLGA)/100)*100);
  const bra=r2(bSem-novo), nu=r2(nSem+novo), quando=`${MES[m-1]}, ${q}ª quinzena`;
  if(novo===r2(t0))return avisar(`${quando}: não há o que mudar na transferência. Sem dinheiro suficiente, o saldo fica Bradesco ${brl(bra)} e Nubank ${brl(nu)}.`);
  const alerta=bra<0?`\n\nAtenção: o Bradesco continua negativo mesmo sem transferir. Seria preciso trazer dinheiro de outra conta.`:nu<0?`\n\nAtenção: a soma das duas contas não cobre tudo, o Nubank continua negativo.`:'';
  if(!await confirmar(`${quando}\n\nTransferência Bradesco → Nubank: ${brl(t0)} passa para ${brl(novo)}${linhas.length?'':' (será criada)'}.\n\nSaldo antes do salário: Bradesco ${brl(bra)}, Nubank ${brl(nu)}.${alerta}`))return;
  let ops, desfazer;
  if(linhas.length){ // a primeira linha recebe o valor; se houver outras, ficam zeradas
    ops=linhas.map((x,i)=>['set','lanc/'+x.id,{...x,valor:i?0:novo,fixo:false,moeda:'BRL',valorUsd:null,cotacao:null}]); desfazer=linhas.map(x=>['set','lanc/'+x.id,x]);
  }else{const id=uid();
    ops=[['set','lanc/'+id,{id,...extra,mes:m,q,dia:'',desc:'Transferência BRA >> NUBANK',cat:'Transferência',valor:novo,conta:DE,para:PARA,meio:'conta',parcela:'',obs:'',ord:Date.now(),tipo:'transf',pago:false}]]; desfazer=[['del','lanc/'+id]];
  }
  await gravar(ops);render();aviso('Transferência ajustada',async()=>{await gravar(desfazer);render()});
}
const botaoEq=(o,m,q)=>m>=mesVigente()&&((o[DE]||0)<-.004||(o[PARA]||0)<-.004)?` <button type="button" class="eq" data-eq="${m}-${q}" title="Equalizar a transferência da quinzena" aria-label="Equalizar a transferência">⇄</button>`:'';
// ordem escolhida por arrasto; vale enquanto a linha continua no mesmo grupo (mês, quinzena e meio)
const grupoDe=x=>x.sal||(x.posSal&&x.mes===12)||transfFixa(x)?'':`${anoDe(x)}-${x.mes}-${x.q}-${x.meio}`;
const ordemManual=x=>x.manG&&x.manG===grupoDe(x)?x.man:1e9;
const ordemGrupo=g=>S.lanc.filter(y=>grupoDe(y)===g).sort((a,b)=>ordemManual(a)-ordemManual(b)||ordemReemb(a)-ordemReemb(b)||chaveData(a).localeCompare(chaveData(b))||(a.ord??1e15)-(b.ord??1e15));
async function reordenar(g,visiveis){
  const todas=ordemGrupo(g), fila=visiveis.map(id=>todas.find(y=>y.id===id)), vis=new Set(visiveis);
  const nova=todas.map(y=>vis.has(y.id)?fila.shift():y); // linhas escondidas ficam onde estavam
  await gravar(nova.map((y,i)=>['set','lanc/'+y.id,{...y,man:i,manG:g}]));render();
}
async function ordenarPorData(id){
  const g=grupoDe(S.lanc.find(y=>y.id===id));
  await gravar(ordemGrupo(g).map(y=>{const z={...y};delete z.man;delete z.manG;return['set','lanc/'+y.id,z]}));render();
}
// arrasto: no computador basta puxar o nome; no toque, segurar até a linha destacar
let arr=null, engoleClique=0;
function iniciaArrasto(alvo,px,py,toque){
  const linha=alvo.closest?.('.plan tr.item[data-g]'); if(!linha||!alvo.closest('.linha')||alvo.closest('button'))return;
  arr={linha,x:px,y:py,py,toque,ativo:false,antes:ids(linha)};
  if(toque)arr.timer=setTimeout(ativaArrasto,350);
}
const irmas=linha=>[...linha.parentNode.querySelectorAll(`tr.item[data-g="${linha.dataset.g}"]`)];
const ids=linha=>irmas(linha).map(t=>t.dataset.id);
function ativaArrasto(){
  if(!arr)return; arr.ativo=true; arr.linha.classList.add('arrastando'); document.body.classList.add('arrasto'); fechaDrop(); navigator.vibrate?.(20);
  arr.rola=setInterval(()=>{const w=$('.planw');if(!w||!arr)return;const r=w.getBoundingClientRect(), passo=arr.py<r.top+90?-9:arr.py>r.bottom-60?9:0;if(passo){w.scrollTop+=passo;reposiciona()}},30);
}
function reposiciona(){
  const l=irmas(arr.linha).filter(t=>t!==arr.linha), depois=l.find(t=>{const r=t.getBoundingClientRect();return arr.py<r.top+r.height/2});
  if(depois){if(arr.linha.nextElementSibling!==depois)depois.before(arr.linha)}
  else if(l.length&&l.at(-1).nextElementSibling!==arr.linha)l.at(-1).after(arr.linha);
}
function moveArrasto(e,px,py){
  if(!arr)return; arr.py=py;
  if(!arr.ativo){const d=Math.hypot(px-arr.x,py-arr.y);
    if(arr.toque){if(d>8){clearTimeout(arr.timer);arr=null}return} // o dedo andou: é rolagem
    if(d<5)return; ativaArrasto();}
  e.preventDefault(); reposiciona();
}
function soltaArrasto(cancelou){
  if(!arr)return; const a_=arr; arr=null; clearTimeout(a_.timer); clearInterval(a_.rola);
  if(!a_.ativo)return; a_.linha.classList.remove('arrastando'); document.body.classList.remove('arrasto'); engoleClique=Date.now();
  const depois=ids(a_.linha);
  if(cancelou||depois.join()===a_.antes.join())return render();
  reordenar(a_.linha.dataset.g,depois);
}
document.addEventListener('mousedown',e=>{if(e.button===0&&!arr)iniciaArrasto(e.target,e.clientX,e.clientY,false)});
document.addEventListener('mousemove',e=>moveArrasto(e,e.clientX,e.clientY));
document.addEventListener('mouseup',()=>{if(arr&&!arr.toque)soltaArrasto()});
document.addEventListener('touchstart',e=>{if(e.touches.length===1)iniciaArrasto(e.target,e.touches[0].clientX,e.touches[0].clientY,true)},{passive:true});
document.addEventListener('touchmove',e=>moveArrasto(e,e.touches[0].clientX,e.touches[0].clientY),{passive:false});
document.addEventListener('touchend',e=>{if(arr?.ativo)e.preventDefault();soltaArrasto()},{passive:false});
document.addEventListener('touchcancel',()=>soltaArrasto(true));
document.addEventListener('contextmenu',e=>{if(arr?.toque)e.preventDefault()});
document.addEventListener('click',e=>{if(Date.now()-engoleClique<350){e.stopPropagation();e.preventDefault()}},true);
// transferências fixas da quinzena: BRA >> Nubank e, logo abaixo, BRA >> Inter
const INTER='inter';
const transfFixa=x=>x.tipo==='transf'&&x.conta===DE&&(x.para===PARA||x.para===INTER);
// toda quinzena tem as duas linhas, no mesmo padrão (roda uma vez por ano)
function garantirInter(){
  if(S.servidor===false||!S.lanc.length||!S.cfg.contas.some(c=>c.id===INTER))return;
  const feitos=S.cfg.transfAnos||[], novos=[...new Set(S.lanc.map(anoDe))].filter(y=>!feitos.includes(y)); if(!novos.length)return;
  const sub=S.lanc.find(x=>transfFixa(x)&&x.sub)?.sub||S.cfg.categorias.find(c=>c.nome==='Transferência')?.subs?.[0]?.nome||'';
  const ops=[];
  for(const ano of novos)for(let m=1;m<=12;m++)for(const q of[1,2])for(const[para,pref,nome]of[[PARA,'tnu','NUBANK'],[INTER,'tinter','INTER']]){
    const tem=S.lanc.filter(x=>anoDe(x)===ano&&x.mes===m&&x.q===q&&transfFixa(x)&&x.para===para);
    if(tem.length){for(const x of tem)if(!x.sub&&sub)ops.push(['set','lanc/'+x.id,{...x,sub}]);continue}
    const id=`${pref}-${ano}-${m}-${q}`;
    ops.push(['set','lanc/'+id,{id,ano,mes:m,q,dia:'',desc:'Transferência BRA >> '+nome,cat:'Transferência',sub,valor:0,conta:DE,para,meio:'conta',parcela:'',obs:'',ord:Date.now(),tipo:'transf',pago:false}]);
  }
  S.cfg.transfAnos=[...feitos,...novos];ops.push(['set','meta/config',S.cfg]);gravar(ops);
}
const PARC1_13={dia:'fim do mês',sal:true,q:2};
// parcelas do 13º (30/11, junto do salário, e 20/12): criadas zeradas uma única vez, para preencher o valor
function garantir13(){
  if(S.servidor===false||(S.cfg.decimoAnos||[]).includes(2027)||!S.lanc.some(x=>anoDe(x)===2027))return;
  const ops=[];
  for(const[m,n]of[[11,1],[12,2]]){
    if(S.lanc.some(x=>anoDe(x)===2027&&x.mes===m&&/13\s*[º°o]|d[eé]cimo/i.test(x.desc)))continue;
    const id=`d13-2027-${m}`;
    ops.push(['set','lanc/'+id,{id,ano:2027,mes:m,q:2,dia:`20/${m}/2027`,desc:`13º salário - ${n}ª parcela`,cat:'Salário',sub:'',valor:0,ent:true,conta:DE,para:'',meio:'conta',parcela:'',obs:'',ord:Date.now()+n,tipo:'mov',pago:false,...(m===11?PARC1_13:{})}]);
  }
  S.cfg.decimoAnos=[...(S.cfg.decimoAnos||[]),2027];ops.push(['set','meta/config',S.cfg]);gravar(ops);
}
// a 1ª parcela entra no dia 30/11, no bloco do salário (ajusta a linha criada antes em 20/11, sem mexer no valor)
function mover13(){
  if(S.servidor===false)return;
  const x=S.lanc.find(y=>y.id==='d13-2027-11'&&y.dia==='20/11/2027');
  if(x)gravar([['set','lanc/'+x.id,{...x,...PARC1_13}]]);
}
// subcategorias das parcelas do 13º, com recorrência anual (aplica uma vez)
function subcategorias13(){
  if(S.servidor===false||S.cfg.sub13)return;
  const linhas=[[11,'1ª parcela 13'],[12,'2ª parcela 13']].map(([m,sub])=>({sub,x:S.lanc.find(y=>y.id===`d13-2027-${m}`)}));
  const cat=S.cfg.categorias.find(c=>c.nome==='Salário'); if(!cat||!linhas.some(l=>l.x))return;
  const chave=s=>norm(s).replace(/[ªº]/g,'a'); cat.subs=cat.subs||[];
  const ops=[];
  for(const{sub,x}of linhas){
    let s=cat.subs.find(k=>chave(k.nome)===chave(sub)); if(s)s.rec='anual'; else cat.subs.push(s={nome:sub,rec:'anual'});
    if(x)ops.push(['set','lanc/'+x.id,{...x,cat:'Salário',sub:s.nome}]);
  }
  S.cfg.sub13=true;ops.push(['set','meta/config',S.cfg]);gravar(ops);
}
// poupanças especiais de dezembro, depois do último salário do ano (criadas zeradas uma única vez)
function garantirEspeciais(){
  if(S.servidor===false)return;
  const feitos=S.cfg.poupEspAnos||(S.cfg.poupEsp?[2027]:[]), novos=[...anosDados()].filter(y=>y>=2027&&!feitos.includes(y)); if(!novos.length)return;
  const subs=S.cfg.categorias.find(c=>c.nome==='Poupança')?.subs||[], ops=[];
  for(const y of novos)[['Poup Especial',/vida/i,'pesp'],['Poup Viagem Especial',/viag/i,'pvesp']].forEach(([desc,re,pref],n)=>{
    if(S.lanc.some(x=>anoDe(x)===y&&x.mes===12&&norm(x.desc)===norm(desc)))return;
    const id=pref+'-'+y;
    ops.push(['set','lanc/'+id,{id,ano:y,mes:12,q:2,dia:'30/12/'+y,desc,cat:'Poupança',sub:subs.find(k=>re.test(k.nome))?.nome||'',valor:0,conta:DE,para:'',meio:'conta',parcela:'',obs:'',ord:Date.now()+n,tipo:'mov',pago:false,posSal:true}])});
  S.cfg.poupEsp=true;S.cfg.poupEspAnos=[...feitos,...novos];ops.push(['set','meta/config',S.cfg]);gravar(ops);
}
// o salário do fim de dezembro trazia o rótulo "13 salario" da planilha; o 13º agora tem linhas próprias
function limparRotulo13(){
  if(S.servidor===false)return;
  const l=S.lanc.filter(x=>x.sal&&anoDe(x)===2027&&x.mes===12&&/^\s*13\s*[º°o]?\s*sal/i.test(x.parcela||''));
  if(l.length)gravar(l.map(x=>['set','lanc/'+x.id,{...x,parcela:''}]));
}
// reembolsos e descontos: ficam depois das outras linhas do grupo, na mesma ordem em todos os meses
const ehReemb=x=>x.tipo==='mov'&&(/^\s*(reembolso|desconto)/i.test(x.desc)||/^(reembolsos?|descontos?)$/i.test(x.cat||''));
function ordemReemb(x){
  if(!ehReemb(x))return 0;
  const m=S.cfg.ordemReemb||[], i=m.findIndex(r=>r.k===norm(x.desc)); if(i>=0)return 1000+i;
  const p=pessoaDe(x), u=p?m.findLastIndex(r=>r.p===p):-1; return u>=0?1000+u+.5:2000; // item novo entra junto dos da mesma pessoa
}
// guarda uma vez, como modelo, a ordem que está em janeiro
function garantirOrdem(){
  if(S.servidor===false||S.cfg.ordemReemb||!S.lanc.length)return;
  const ano=Math.min(...S.lanc.map(anoDe)), l=S.lanc.filter(x=>anoDe(x)===ano&&x.mes===1&&ehReemb(x))
    .sort((a,b)=>a.q-b.q||ordemManual(a)-ordemManual(b)||chaveData(a).localeCompare(chaveData(b))||(a.ord??1e15)-(b.ord??1e15));
  if(!l.length)return;
  S.cfg.ordemReemb=l.map(x=>({k:norm(x.desc),p:pessoaDe(x)||''}));gravar([['set','meta/config',S.cfg]]);
}
function linhaItem(x){
  const e=x.pago&&x.aplicado?x.aplicado:efeito(x), nomeM=x.tipo==='transf'?'':meio(x.meio)?.nome||'', d=dataLinha(x);
  return `<tr class="item ${x.pago?'paid':''}" data-id="${x.id}" ${grupoDe(x)?`data-g="${grupoDe(x)}"`:''}><th><div class="linha" data-e="${x.id}" title="${esc(x.desc)}"><span class="nome">${esc(x.desc)}</span>${x.fixo?'<span class="trava" title="Valor travado: a equalização automática não mexe">🔒</span>':''}${!x.parcela&&(vezes(x)>1||recDe(x))?`<button class="rec" data-oc="${x.id}" title="${recDe(x)?'Recorrente '+recDe(x):vezes(x)+' vezes'}" aria-label="Ver ocorrências">⟳</button>`:''}${x.obs?`<button class="obs" data-o="${x.id}" title="${esc(x.obs)}" aria-label="Ver observação">ⓘ</button>`:''}${x.parcela?`<button class="parc" data-oc="${x.id}" title="Ver parcelas" aria-label="Ver parcelas ${esc(x.parcela)}">${esc(x.parcela)}</button>`:''}${x.moeda==='USD'?`<b class="usd">US$</b>`:''}<button class="mais" data-menu="${x.id}" aria-label="Opções" aria-haspopup="menu">⋮</button></div></th>
  <td class="dt ${d.est?'est':''}" title="${d.est?'Data estimada':d.full||d.t}">${d.t}${miPtsDe(x)?`<small class="mi-tag" title="pontos comprados">${miPts(miPtsDe(x))}</small>`:''}</td>${x.tipo==='transf'&&Math.abs(x.valor)<.004?S.cfg.contas.map(c=>c.id===x.conta||c.id===x.para?'<td class="v">0,00</td>':cel(0)).join('')+cel(0):x.tipo!=='transf'&&Math.abs(soma(e))<.004?S.cfg.contas.map(c=>c.id===x.conta?'<td class="v">0,00</td>':cel(0)).join('')+'<td class="v">0,00</td>':S.cfg.contas.map(c=>cel(e[c.id]||0)).join('')+cel(soma(e))}
  <td class="esq"><span class="tag" style="--k:${cor(x.cat)}">${esc(rotCat(x))}</span></td><td class="esq">${nomeM?`<span class="meio">${esc(nomeM)}</span>`:''}${x.moeda==='USD'?` <span class="meio">US$ ${nf(x.valorUsd)}</span>`:''}</td>
  <td class="acao"><button class="ck ${x.pago?'on':''}" data-p="${x.id}" aria-label="Pago">✓</button></td></tr>`;
}
const DE='bradesco', PARA='nubank';
function linhaTransfVazia(m,q){
  if(!S.cfg.contas.some(c=>c.id===DE)||!S.cfg.contas.some(c=>c.id===PARA))return'';
  return `<tr class="item vazio"><th><div class="linha" data-tq="${m}-${q}"><span class="nome">Transferência ${esc(nomeConta(DE))} → ${esc(nomeConta(PARA))}</span><span class="meio">+</span></div></th><td></td>${vazias()}<td></td><td></td><td></td><td></td></tr>`;
}
// itens pendentes de um cartão (ou família de cartões) num mês/quinzena
const daFatura=(m,q,chave)=>S.lanc.filter(x=>x.mes===m&&anoDe(x)===anoP&&x.q===q&&!x.pago&&!x.sal&&x.tipo==='mov'&&(k=>k&&ehCartao(k)&&(k.id===chave||'fam:'+familia(k)===chave))(meio(x.meio)));
function corpoMes(m,f){
  const s=saldosDoMes(m), aposConta=S.cfg.meios.findIndex(k=>k.id==='conta')+.5;
  // o cartão "ainda não definido" vem sempre logo depois do Conta / Pix
  const pos=x=>/n[aã]o definido/i.test(meio(x.meio)?.nome||'')?aposConta:S.cfg.meios.findIndex(k=>k.id===x.meio);
  const doMes=S.lanc.filter(x=>x.mes===m&&anoDe(x)===anoP), passa=x=>(!catsF.size||catsF.has(x.cat))&&doTipo(x)&&(!f||norm([x.desc,x.cat,meio(x.meio)?.nome].join(' ')).includes(f)), soPg=modoPg==='pagos', filtrando=!!f||catsF.size>0||tiposF.size>0||soPg;
  const visiveis=doMes.filter(x=>x.id===destaque?.id||passa(x)&&(modoPg==='todos'||!!x.pago===soPg)).sort((a,b)=>pos(a)-pos(b)||ordemManual(a)-ordemManual(b)||ordemReemb(a)-ordemReemb(b)||chaveData(a).localeCompare(chaveData(b))||(a.ord??1e15)-(b.ord??1e15));
  const fixa=transfFixa;
  const corre={...s.inicio}, anda=l=>l.filter(x=>!x.pago).forEach(x=>{for(const[c,v]of Object.entries(efeito(x)))corre[c]=(corre[c]||0)+v});
  const linhaGrupo=(titulo,l,chave,cls)=>{const t=soPg?junta(...l.map(x=>x.aplicado||efeito(x))):junta(...l.filter(x=>!x.pago).map(x=>efeito(x))), ruins=soPg?[]:S.cfg.contas.filter(c=>(t[c.id]||0)<-.004&&corre[c.id]<-.004);
    const pend=chave&&!soPg?daFatura(m,l[0].q,chave).length:0;
    const vs=new Set(chave?l.map(x=>vencDe(meio(x.meio))):[]);
    return `<tr class="grupo ${cls}"><th><div class="linha"><span class="nome">${esc(titulo)}</span>${ruins.length?`<span class="alerta" title="Deixa ${esc(ruins.map(c=>c.nome).join(', '))} negativo">⚠</span>`:''}${pend?`<button class="pagar" data-pg="${m}|${l[0].q}|${esc(chave)}">Pagar</button>`:''}</div></th><td class="dt venc" title="Vencimento">${vs.size===1?'vence '+dd([...vs][0],m):''}</td>${S.cfg.contas.map(c=>cel(t[c.id])).join('')}${cel(soma(t))}<td></td><td></td><td></td></tr>`};
  const itens=q=>{const l=visiveis.filter(x=>x.q===q&&!x.sal&&!depoisSal(x)&&!fixa(x)); let h='', fam=null, ult=null;
    for(const x of l){const k=meio(x.meio), nomeFam=k&&ehCartao(k)?familia(k):null;
      if(nomeFam!==fam){fam=nomeFam; const g=l.filter(y=>{const z=meio(y.meio);return z&&ehCartao(z)&&familia(z)===fam});
        if(fam&&new Set(g.map(y=>y.meio)).size>1){anda(g);h+=linhaGrupo(fam+' · total',g,'fam:'+fam,'fam');g.forEach(y=>{if(!y.pago)for(const[c,v]of Object.entries(efeito(y)))corre[c]-=v})}}
      if(x.meio!==ult){ult=x.meio;const g=l.filter(y=>y.meio===x.meio);anda(g);h+=linhaGrupo(k?.nome||'Transferências',g,ehCartao(k)?x.meio:null,'')}
      h+=linhaItem(x)}
    return h};
  const sal=q=>{const l=visiveis.filter(x=>x.q===q&&x.sal);anda(l);return l.map(linhaItem).join('')};
  const tr=q=>{const temNu=doMes.some(x=>x.q===q&&fixa(x)&&x.para===PARA), l=visiveis.filter(x=>x.q===q&&fixa(x)).sort((a,b)=>(a.para===INTER)-(b.para===INTER));anda(l);return (temNu||filtrando?'':linhaTransfVazia(m,q))+l.map(linhaItem).join('')};
  const sd=(n,o,c)=>filtrando?'':linhaSaldo(n,o,c);
  // a ordem abaixo importa: o saldo corrente acompanha as linhas
  const vig=mesVigente(), lapis=n=>`<button class="ed" data-aj="1">${n} ✎</button>`;
  const antigas=m===vig&&S.lanc.some(x=>!x.pago&&idx(x)<(anoP-2027)*12+m);
  const topo=m===vig?sd(lapis('Atual'),junta(S.saldos),'ini')+(antigas?sd('Após pendências de meses anteriores',s.inicio,'antes'):'')
    :sd(m===1&&vig===0&&anoP===2027?lapis('Início do mês'):'Início do mês',s.inicio,'ini');
  const corpo=[topo,tr(1),itens(1),filtrando?'':`<tr class="faixa"><th>▼ Dia 15</th><td colspan="${nCol()-1}"><span>meio do mês</span></td></tr>`,sd('Antes do salário do dia 15'+botaoEq(s.antes15,m,1),s.antes15,'antes'),sal(1),sd('Após o salário do dia 15',s.apos15,'apos'),filtrando?'':`<tr class="faixa seg"><th>2ª quinzena</th><td colspan="${nCol()-1}"></td></tr>`,
    tr(2),itens(2),sd('Antes do salário do dia 30'+botaoEq(s.antes30,m,2),s.antes30,'antes'),sal(2),sd('Final do mês · após o salário do dia 30',m===12?s.posSal:s.fim,'final'),
    m===12?anda(visiveis.filter(depoisSal))||visiveis.filter(depoisSal).map(linhaItem).join(''):'',m===12?sd('Saldo final do ano',s.fim,'final'):''].join('');
  const ruim=negativas(junta(s.antes15)).concat(negativas(s.antes30),negativas(s.fim));
  return `<tbody id="m${m}"><tr class="mes"><th>${MES[m-1]} <em>${anoP}</em>${ruim.length?` <span class="alerta" title="Saldo negativo: ${esc([...new Set(ruim)].join(', '))}">⚠</span>`:''}</th><td class="dt">Data</td>${S.cfg.contas.map(c=>`<td>${esc(c.nome)}</td>`).join('')}<td>Total</td><td class="esq">Categoria</td><td class="esq">Meio</td><td></td></tr>${corpo}<tr class="respiro"><td colspan="${nCol()}"></td></tr></tbody>`;
}
// 0 antes de 2027; 13 depois de 2027
const mesVigente=(a=anoP)=>{const h=new Date();return h.getFullYear()<a?0:h.getFullYear()>a?13:h.getMonth()+1};
function ajustarSaldos(){
  const d=document.createElement('dialog');
  d.innerHTML=`<div class="topo"><h2>Ajustar saldos</h2></div><div class="m">Informe quanto há hoje em cada conta.</div>${S.cfg.contas.map(c=>`<label>${esc(c.nome)}</label>`+comSinal(`<input data-din inputmode="numeric" data-c="${esc(c.id)}" value="${nf(S.saldos[c.id]||0)}">`)).join('')}<div class="acoes"><button type="button" class="pri">Salvar</button><button type="button" data-no>Cancelar</button></div>`;
  document.body.append(d); const fecha=()=>{d.close();d.remove()}; ligaSinal(d);
  d.querySelector('[data-no]').onclick=e=>{e.stopPropagation();fecha()}; d.oncancel=()=>d.remove();
  d.querySelector('.pri').onclick=e=>{e.stopPropagation();const novo={...S.saldos};
    for(const i of d.querySelectorAll('[data-c]')){const v=num(i.value);if(!isFinite(v))return avisar('Valor inválido em uma das contas.');novo[i.dataset.c]=r2(v)}
    gravar([['set','meta/saldos',novo]]);fecha()};
  d.showModal();
}
async function pagarFatura(chave){
  const[m,q,k]=chave.split('|'), l=daFatura(+m,+q,k); if(!l.length)return;
  const t=junta(...l.map(x=>efeito(x))), depois=junta(S.saldos,t), neg=negativas(depois);
  const nome=k.startsWith('fam:')?k.slice(4):meio(k)?.nome;
  if(!await confirmar(`Pagar ${nome} de ${MES[m-1]}: ${l.length} lançamento(s), ${brl(-soma(t))}.${neg.length?` ⚠ O saldo de ${neg.join(', ')} ficará negativo.`:''} Confirma?`))return;
  marcarPagas(l,`${nome} pago`);
}
function marcarPagas(l,texto){
  const feitos=l.map(x=>{const v=valorDe(x);return{antes:x,depois:{...x,valor:v,pago:true,aplicado:efeito(x,v)}}});
  gravar(feitos.flatMap(({depois})=>[['set','lanc/'+depois.id,depois],...incs(depois.aplicado)]));
  aviso(texto,()=>gravar(feitos.flatMap(({antes,depois})=>[['set','lanc/'+antes.id,antes],...incs(depois.aplicado,-1)])));
}
let tAviso;
function aviso(texto,desfazer){
  $('#toast')?.remove(); clearTimeout(tAviso);
  const d=document.createElement('div');d.id='toast';d.innerHTML=`<span></span><button>Desfazer</button>`;d.firstChild.textContent=texto;
  d.querySelector('button').onclick=e=>{e.stopPropagation();desfazer();d.remove()};document.body.append(d);tAviso=setTimeout(()=>d.remove(),8000);
}
let catsF=new Set(); // categorias escolhidas nos filtros
let tiposF=new Set(); // mensal, anual, parc
const TIPOS_F=[['mensal','Mensais'],['anual','Anuais'],['parc','Parcelados']];
// mensal e anual vêm da subcategoria (um IPTU parcelado é anual e parcelado)
const doTipo=x=>!tiposF.size||(tiposF.has('parc')&&!!x.parcela)||tiposF.has(subsDe(x.cat).find(k=>k.nome===x.sub)?.rec);
let filtrosAbertos=false; // sempre abre com os filtros recolhidos
function telaPlan(){
  main.innerHTML=`<div id="filtros" ${filtrosAbertos?'':'hidden'}><input id="busca" placeholder="Buscar item, categoria ou cartão" value="${esc(filtro)}"><div class="legenda">${TIPOS_F.map(([k,n])=>`<button type="button" class="tag tipo ${tiposF.has(k)?'on':''}" aria-pressed="${tiposF.has(k)}" data-ft="${k}">${n}</button>`).join(' ')}</div><div class="legenda">${S.cfg.categorias.map(c=>`<button type="button" class="tag ${catsF.has(c.nome)?'on':''}" aria-pressed="${catsF.has(c.nome)}" data-fc="${esc(c.nome)}" style="--k:${cor(c.nome)}">${esc(c.nome)}</button>`).join(' ')}</div></div><div id="lista"></div>`;
  $('#filtros').insertAdjacentHTML('afterbegin','<button type="button" id="limpa" class="tf">✕ Limpar filtros</button>');
  $('#limpa').onclick=()=>{filtro='';catsF.clear();tiposF.clear();main.querySelectorAll('[data-fc],[data-ft]').forEach(b=>{b.classList.remove('on');b.setAttribute('aria-pressed',false)});$('#busca').value='';lista();marcaFiltro()};
  lista(); marcaFiltro();
  main.querySelectorAll('[data-fc]').forEach(b=>b.onclick=e=>{e.stopPropagation();const c=b.dataset.fc,on=!catsF.has(c);on?catsF.add(c):catsF.delete(c);b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);lista();marcaFiltro()});
  main.querySelectorAll('[data-ft]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.ft,on=!tiposF.has(k);on?tiposF.add(k):tiposF.delete(k);b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);lista();marcaFiltro()});
  $('#vpg').onclick=e=>{e.stopPropagation();menuPagas()}; marcaPagas();
  $('#busca').oninput=e=>{filtro=e.target.value;lista();marcaFiltro()};
}
function marcaFiltro(){const b=$('#tf');b.classList.toggle('ativo',filtrosAbertos);b.classList.toggle('ponto',!filtrosAbertos&&!!(filtro||catsF.size||tiposF.size));b.setAttribute('aria-expanded',filtrosAbertos);const l=$('#limpa');if(l)l.disabled=!(filtro||catsF.size||tiposF.size)}
const MODOS_PG=[['abertos','Não pagos','<circle cx="12" cy="12" r="9"/>'],['pagos','Só pagos','<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9.5"/>'],['todos','Todos','<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>']];
const iconePg=p=>`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
function marcaPagas(){const b=$('#vpg'), [,n,p]=MODOS_PG.find(m=>m[0]===modoPg);b.innerHTML=iconePg(p);b.classList.toggle('on',modoPg!=='abertos');b.title='Mostrando: '+n;b.setAttribute('aria-label','Mostrando: '+n)}
function menuPagas(){
  const ja=$('#vpm'); if(ja){ja.remove();return}
  const d=document.createElement('div'), r=$('#vpg').getBoundingClientRect(); d.id='vpm';
  d.innerHTML=MODOS_PG.map(([k,n,p])=>`<button type="button" data-pgm="${k}" class="${modoPg===k?'on':''}">${iconePg(p)}<span>${n}</span></button>`).join('');
  d.style.top=(r.bottom+6)+'px'; d.style.right=Math.max(8,innerWidth-r.right-40)+'px'; document.body.append(d);
  const fora=e=>{if(!d.isConnected||!d.contains(e.target)&&!e.target.closest('#vpg')){d.remove();document.removeEventListener('pointerdown',fora,true)}};
  document.addEventListener('pointerdown',fora,true);
  d.querySelectorAll('[data-pgm]').forEach(b=>b.onclick=e=>{e.stopPropagation();modoPg=b.dataset.pgm;try{localStorage.setItem('ver-pagas',modoPg)}catch{}d.remove();document.removeEventListener('pointerdown',fora,true);if(view==='plan'){lista();marcaPagas()}});
}
function alternarFiltros(){filtrosAbertos=!filtrosAbertos;$('#filtros').hidden=!filtrosAbertos;marcaFiltro()}
let posPlan=[0,0]; // onde a planilha estava antes de redesenhar
let destaque=null; // {id, visto}: lançamento recém-feito
// ---- modo conferência: marcar linhas para bater com a fatura
let conferindo=false, confUlt=null, confMarcas=new Set(); try{confMarcas=new Set(JSON.parse(localStorage.getItem('conferidos')||'[]'))}catch{}
const gravaMarcas=()=>{try{localStorage.setItem('conferidos',JSON.stringify([...confMarcas]))}catch{}};
function pintaConf(){
  document.querySelectorAll('.plan tr.item').forEach(t=>t.classList.toggle('conf',conferindo&&confMarcas.has(t.dataset.id)));
  document.body.classList.toggle('conferindo',conferindo);
  const b=$('#conf'), bar=$('#confbar'); b.textContent=conferindo?'✕ Sair':'✓ Conferir'; b.classList.toggle('on',conferindo); b.setAttribute('aria-pressed',conferindo);
  bar.hidden=!conferindo; if(!conferindo)return;
  const x=S.lanc.find(y=>y.id===confUlt); let txt='<b>Modo conferência</b><span>Toque na data ou no valor da linha para marcar.</span>';
  if(x){
    // a fatura é do cartão (ou da família de cartões) naquele mês
    const chaveDe=y=>{const k=meio(y.meio);return y.tipo==='transf'?'transf':k&&ehCartao(k)?'fam:'+familia(k):'m:'+y.meio};
    const c=chaveDe(x), l=S.lanc.filter(y=>y.mes===x.mes&&anoDe(y)===anoDe(x)&&chaveDe(y)===c&&!!y.sal===!!x.sal), m=l.filter(y=>confMarcas.has(y.id));
    const soma_=q=>r2(-q.reduce((a,y)=>a+valorDe(y),0))||0, tot=soma_(l), mar=soma_(m), falta=r2(tot-mar);
    const nomes=[...new Set(l.map(y=>meio(y.meio)?.nome))], nome=c==='transf'?'Transferências':c.startsWith('fam:')&&nomes.length>1?c.slice(4):nomes[0]||'—';
    txt=`<b>${esc(nome)} · ${MES[x.mes-1].slice(0,3)}</b><span>Marcado <strong>${brl(mar)}</strong> de ${brl(tot)}</span><span class="${m.length===l.length?'ok':''}">${m.length===l.length?'✓ tudo marcado':`${m.length} de ${l.length} · falta ${brl(falta)}`}</span>`;
  }
  bar.innerHTML=`<div>${txt}</div>${confMarcas.size?'<button type="button" id="conflimpa">Limpar</button>':''}`;
  const lp=$('#conflimpa'); if(lp)lp.onclick=e=>{e.stopPropagation();const antes=[...confMarcas];confMarcas.clear();confUlt=null;gravaMarcas();pintaConf();
    aviso('Marcas apagadas',()=>{confMarcas=new Set(antes);gravaMarcas();pintaConf()})};
}
function saiConf(){if(!conferindo)return;conferindo=false;confUlt=null;pintaConf()}
$('#conf').onclick=e=>{e.stopPropagation();conferindo=!conferindo;confUlt=null;pintaConf()};
document.addEventListener('click',e=>{
  if(!conferindo||view!=='plan'||Date.now()-engoleClique<350)return;
  const tr=e.target.closest('.plan tr.item'); if(!tr||e.target.closest('button,[data-e],a,input'))return; // nome e ⋮ continuam editando
  const id=tr.dataset.id; confMarcas.has(id)?confMarcas.delete(id):confMarcas.add(id); confUlt=id; gravaMarcas(); pintaConf();
},true);
function mostraDestaque(){
  if(!destaque||view!=='plan')return;
  const w=$('.planw'), tr=w?.querySelector(`tr.item[data-id="${destaque.id}"]`); if(!tr)return;
  tr.classList.add('novo'); if(destaque.visto)return; destaque.visto=true;
  const r=tr.getBoundingClientRect(), b=w.getBoundingClientRect();
  w.scrollTop+=r.top-b.top-(w.clientHeight-r.height)/2; w.scrollIntoView({block:'nearest'}); posPlan=[w.scrollLeft,w.scrollTop];
}
function apagaDestaque(){if(!destaque?.visto)return; destaque=null; document.querySelectorAll('.plan tr.novo').forEach(t=>t.classList.remove('novo'))}
document.addEventListener('click',apagaDestaque,true);
document.addEventListener('visibilitychange',()=>{if(document.hidden)apagaDestaque()});
function lista(){
  const el=$('#lista'); if(!el)return; chavePlan=null; const antigo=$('.planw'), pos=antigo?[antigo.scrollLeft,antigo.scrollTop]:posPlan, f=norm(filtro);
  el.innerHTML=`<div class="planw"><table class="plan">${MES.map((_,i)=>corpoMes(i+1,f)).join('')}</table></div>`;
  const w=$('.planw');w.scrollLeft=pos[0];w.scrollTop=pos[1];
  mostraDestaque(); pintaConf();
}
function irMes(m){const w=$('.planw'),t=$('#m'+m);if(!w||!t)return;w.scrollTop+=t.getBoundingClientRect().top-w.getBoundingClientRect().top;w.scrollIntoView({block:'nearest'})}
const curto=v=>Math.abs(v)>=1000?(v/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' mil':Math.round(v).toLocaleString('pt-BR');
const inteiro=v=>F_INT.format(Math.round(v));
const kpi=(rotulo,valor,extra='',cls='')=>`<div class="kpi"><small>${rotulo}</small><b class="${cls}">${valor}</b>${extra?`<span>${extra}</span>`:''}</div>`;
// colunas com zero no meio; rótulo em cada barra
function barras(valores,cores,rotulos,fmt=curto,W=360){
  const H=150,max=Math.max(0,...valores),min=Math.min(0,...valores),esc_=(H-34)/((max-min)||1),zeroY=14+max*esc_,l=W/valores.length;
  return `<svg viewBox="0 0 ${W} ${H}" class="graf" role="img">${valores.map((v,i)=>{const h=Math.abs(v)*esc_,y=v>=0?zeroY-h:zeroY;
    return `<g ${rotulos[i].attr||''}><rect x="${i*l+4}" y="${y}" width="${l-8}" height="${Math.max(h,1)}" rx="3" style="fill:${cores[i]}"/><text x="${i*l+l/2}" y="${v>=0?y-4:y+h+10}">${v?fmt(v):''}</text><text x="${i*l+l/2}" y="${H-3}">${rotulos[i].t}</text></g>`}).join('')}<line x1="0" x2="${W}" y1="${zeroY}" y2="${zeroY}"/></svg>`;
}
const movimento=m=>{const l=S.lanc.filter(x=>x.mes===m&&anoDe(x)===anoP&&x.tipo==='mov'&&!x.pago);return{e:l.filter(x=>valorDe(x)>0).reduce((a,x)=>a+valorDe(x),0),s:-l.filter(x=>valorDe(x)<0).reduce((a,x)=>a+valorDe(x),0)}};
let contaSel='', anoSel=null;
const anoDe=x=>x.ano||2027;
const anosDados=()=>new Set(S.lanc.map(anoDe));
// de 2027 até seis anos à frente do atual
const aFrente=()=>new Date().getFullYear()+6;
const anos=()=>{const fim=Math.max(aFrente(),...anosDados());return Array.from({length:fim-2026},(_,i)=>2027+i)};
// ano corrente quando já tem lançamentos; senão 2027
const anoPadrao=()=>{const a=new Date().getFullYear();return anosDados().has(a)?a:2027};
const pillsAno=sel=>`<div class="barra"><div class="pills seg rolar">${anos().map(a=>`<button type="button" data-anosel="${a}" class="${a===sel?'on':''}">${a}</button>`).join('')}</div></div>`;
// largura em unidades do desenho: preenche o cartão mantendo a mesma altura na tela
const largGraf=()=>{const w=main.clientWidth-48;return Math.round(360*Math.max(1,w/480))};
function telaAno(){
  const ano=anoSel??anoPadrao();
  const liga=()=>main.querySelectorAll('[data-anosel]').forEach(b=>b.onclick=e=>{e.stopPropagation();anoSel=+b.dataset.anosel;telaAno();avisoAno()});
  if(!anosDados().has(ano)){main.innerHTML=pillsAno(ano)+`<div class="card"><b>${ano}</b><div class="m">Ainda não há lançamentos de ${ano} no portal.</div></div>`;liga();return}
  const ids=S.cfg.contas.map(c=>c.id); if(contaSel&&!ids.includes(contaSel))contaSel='';
  const valor=o=>contaSel?o[contaSel]||0:soma(o);
  const d=MES.map((n,i)=>{const s=saldosDoMes(i+1,ano), t={sal:0,ree:0,out:0,tra:0,gas:0,pou:0};
    S.lanc.filter(y=>y.mes===i+1&&anoDe(y)===ano&&!y.pago).forEach(y=>{const v=valor(efeito(y));
      if(y.tipo==='transf')t.tra+=v; else if(y.sal||y.cat==='Salário')t.sal+=v; else if(v>0)t[y.auto||ehReemb(y)?'ree':'out']+=v; else if(y.cat==='Poupança')t.pou-=v; else t.gas-=v});
    const olha=contaSel?[s.antes15,s.antes30,s.fim].some(o=>valor(o)<-.004):[s.antes15,s.antes30,s.fim].some(o=>negativas(o).length);
    return{n,m:i+1,ini:valor(s.inicio),a15:valor(s.antes15),q:valor(s.apos15),a30:valor(s.antes30),fim:valor(s.fim),contas:s.fim,neg:olha,...t}});
  const pior=d.reduce((a,b)=>b.fim<a.fim?b:a), alertas=d.filter(x=>x.neg);
  const porMes=MES.map((n,i)=>saldosDoMes(i+1,ano)), ruins={};
  S.cfg.contas.forEach(c=>{const l=porMes.map((s,i)=>({mes:MES[i].slice(0,3),v:Math.min(...[s.antes15,s.apos15,s.antes30,s.fim].map(o=>o[c.id]||0))})).filter(x=>x.v<-.004);if(l.length)ruins[c.id]=l});
  const aviso=Object.entries(ruins).map(([id,l])=>`<button class="aviso" data-conta="${esc(id)}">⚠ <span><b>${esc(nomeConta(id))}</b> fica negativo em ${l.map(x=>x.mes+' (−'+inteiro(-x.v)+')').join(', ')}</span></button>`).join('');
  main.innerHTML=`${pillsAno(ano)}<div class="kpis contas">${S.cfg.contas.map(c=>`<button class="kpi" data-s="${esc(c.id)}"><small>${esc(c.nome)} ✎</small><b class="${S.saldos[c.id]<0?'neg':''}">${nf(S.saldos[c.id]||0)}</b></button>`).join('')}</div>
  ${aviso}<div class="barra"><div class="pills seg">${[['','Todas'],...S.cfg.contas.map(c=>[c.id,c.nome])].map(([k,n])=>`<button data-conta="${esc(k)}" class="${contaSel===k?'on':''} ${ruins[k]?'ruimp':''}">${ruins[k]?'⚠ ':''}${esc(n)}</button>`).join('')}</div><button id="tr">⇄ Transferir</button></div>
  <div class="kpis">${kpi(contaSel?'Saldo atual':'Saldo atual total',inteiro(valor(S.saldos)))}${kpi('Final de dezembro',inteiro(d[11].fim),'',d[11].fim<0?'neg':'pos')}${kpi('Mês mais apertado',pior.n,inteiro(pior.fim))}${kpi('Meses com alerta',alertas.length,alertas.map(x=>x.n.slice(0,3)).join(', '),alertas.length?'neg':'')}</div>
  <div class="card"><b>Saldo no final de cada mês${contaSel?' · '+esc(nomeConta(contaSel)):''}</b>${barras(d.map(x=>x.fim),d.map(x=>x.fim<0?'var(--n)':x.neg?'#e8a33d':'var(--a)'),d.map(x=>({t:x.n.slice(0,3),attr:`data-m="${x.m}"`})),curto,largGraf()).replace('class="graf"','class="graf cheio"')}<div class="m">Laranja: saldo negativo em algum momento do mês.</div></div>
  <div class="card"><b>A conta de cada mês${contaSel?' · '+esc(nomeConta(contaSel)):''}</b><div class="m">Primeiro os saldos ao longo do mês, depois o que entra e sai. Arraste para o lado.</div>${tabelaAno(d)}</div>`;
  $('#tr').onclick=e=>{e.stopPropagation();formulario(null,'transf')};liga();
}
function tabelaAno(d){
  const n=v=>Math.round(v).toLocaleString('pt-BR'), ano=k=>d.reduce((s,x)=>s+x[k],0), rn=v=>v<-.5?'neg':'';
  const saldos=[['ini','Início'],['a15','Antes sal. 15'],['q','Após sal. 15'],['a30','Antes sal. 30'],['fim','Final']];
  const cols=[['sal','+ Salários','pos'],['ree','+ Reemb.','pos'],['out','+ Outras','pos'],...(contaSel?[['tra','± Transf.','']]:[]),['gas','− Gastos','neg'],['pou','− Poupança','neg']];
  const porConta=contaSel?[]:S.cfg.contas;
  return `<div class="anow"><table class="ano"><tr><th>Mês</th>${saldos.map(c=>`<th>${c[1]}</th>`).join('')}${cols.map((c,i)=>`<th class="${i?'':'sep'}">${c[1]}</th>`).join('')}${porConta.map((c,i)=>`<th class="${i?'':'sep'}">Final ${esc(c.nome)}</th>`).join('')}</tr>${d.map(x=>`<tr data-m="${x.m}"><td>${x.neg?'<span class="alerta">⚠</span> ':''}${x.n.slice(0,3)}</td>${saldos.map(c=>`<td class="${c[0]==='fim'?'final ':''}${x[c[0]]<-.5?'ruim':''}">${n(x[c[0]])}</td>`).join('')}${cols.map((c,i)=>`<td class="${i?'':'sep '}${c[2]||rn(x[c[0]])}">${n(x[c[0]])}</td>`).join('')}${porConta.map((c,i)=>`<td class="extra ${i?'':'sep '}${rn(x.contas[c.id]||0)}">${n(x.contas[c.id]||0)}</td>`).join('')}</tr>`).join('')}
  <tr class="tot"><td>Ano</td><td>${n(d[0].ini)}</td><td></td><td></td><td></td><td class="final">${n(d[11].fim)}</td>${cols.map((c,i)=>`<td class="${i?'':'sep'}">${n(ano(c[0]))}</td>`).join('')}${porConta.map((c,i)=>`<td class="${i?'':'sep'}"></td>`).join('')}</tr></table></div>`;
}
// ---------- gerar o ano seguinte ----------
let gerDe=null, gerEd={}, gerAberto={}, gerTempo=null;
function salvaRascunho(de){
  const t=JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(gerEd).filter(([,e])=>e.t))));
  if(!Object.keys(t).length||igual(t,S.cfg.rascunho?.[de]||{}))return;
  S.cfg.rascunho={...S.cfg.rascunho,[de]:{...S.cfg.rascunho?.[de],...t}};
  clearTimeout(gerTempo); gerTempo=setTimeout(()=>gravar([['set','meta/config',S.cfg]]),500);
}
const gerNum=p=>String(p||'').match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
const ANUAL=/\b(iptu|ipva|licenciamento|seguro|anuidade)\b/;
const mesesTxt=l=>l.length===12?'o ano todo':l.map(m=>MES[m-1].slice(0,3)).join(', ');
// parcelas do ano seguinte: a partir da posição p0 no mês m0, repetindo a cada `per` meses
function ciclo(x,{m0,p0,n},per){
  const l=[];for(let t=1;t<=12;t++){const d=12+t-m0, pos=per?(p0-1+d)%per+1:p0+d;if(pos>=1&&pos<=n)l.push({mes:t,parcela:pos+'/'+n,x})}return l;
}
const assinatura=x=>/assinatura/i.test(x.desc+' '+x.cat);
// assinatura parcelada: o ciclo que termina e recomeça é uma coisa só
function renovacoes(series,de){
  const grupos={}; for(const s of series)if(s.cic&&s.motivo.indexOf('anual')!==0)(grupos[s.cic.bk]??=[]).push(s);
  for(const g of Object.values(grupos)){
    if(!assinatura(g[0].x))continue;
    const off=s=>s.cic.m0-s.cic.p0;
    g.sort((a,b)=>off(a)-off(b));
    const novo=g[g.length-1], ant=g[g.length-2], c=novo.cic;
    let per=null;
    if(ant&&ant.cic.p0===c.n){const p=off(novo)-off(ant);if(p>=c.n&&p<=c.n+3)per=p}
    if(per){
      g.slice(0,-1).forEach(v=>series.splice(series.indexOf(v),1));
      Object.assign(novo,{grupo:'auto',renova:per,motivo:`assinatura em ${c.n}x que recomeça`,linhas:ciclo(novo.x,c,per)});
    }else if(c.p0===c.n)Object.assign(novo,{grupo:'duvida',renova:c.n,motivo:`terminou na ${c.n}/${c.n} em ${MES[c.m0-1].slice(0,3)}. Recomeça?`,linhas:ciclo(novo.x,c,c.n)});
  }
  for(const s of series)if(s.cic&&s.motivo.startsWith('parcelamento encerrado'))s.motivo=`terminou na ${s.cic.n}/${s.cic.n} em ${MES[s.cic.m0-1].slice(0,3)}`;
}
// em que meses cada parcela cai no ano novo
function resumoCiclo(l,ano){
  const t=[];for(const y of l){const p=+y.parcela.split('/')[0], u=t[t.length-1];if(u&&y.mes===u.m2+1&&p===u.p2+1){u.m2=y.mes;u.p2=p}else t.push({m1:y.mes,m2:y.mes,p1:p,p2:p,n:y.parcela.split('/')[1]})}
  const m=i=>MES[i-1].slice(0,3);
  return `em ${ano}: `+t.map(u=>u.m1===u.m2?`${u.p1}/${u.n} em ${m(u.m1)}`:`${u.p1}/${u.n} a ${u.p2}/${u.n} (${m(u.m1)}–${m(u.m2)})`).join(', depois ');
}
// separa o ano em séries: parceladas, recorrentes e pontuais
function analisar(de){
  const l=S.lanc.filter(x=>anoDe(x)===de&&!x.auto).sort((a,b)=>a.mes-b.mes||a.q-b.q||(a.ord??0)-(b.ord??0)), series=[];
  const cadeias=new Map(), outros=new Map();
  for(const x of l){
    const p=gerNum(x.parcela);
    if(p){const k=['p',norm(x.desc).replace(new RegExp('\\s+0?'+p[1]+'$'),''),x.meio,p[2],x.mes-+p[1]].join('|');(cadeias.get(k)||cadeias.set(k,[]).get(k)).push({x,k:+p[1],n:+p[2]})}
    else{const k=[x.tipo,norm(x.desc),x.meio,x.conta,x.para||'',x.sal?'s':'',x.sal||x.tipo==='transf'?x.q:'',...(depoisSal(x)?['fim']:[])].join('|');(outros.get(k)||outros.set(k,[]).get(k)).push(x)}
  }
  for(const[k,c]of cadeias){
    const maior=Math.max(...c.map(i=>i.k)), n=c[0].n, ult=c.filter(i=>i.k===maior);
    ult.forEach((u,j)=>{const x=u.x, id=k+'#'+j;
      const todas=c.filter((i,q)=>c.filter((o,w)=>o.k===i.k&&w<q).length===j), src=todas.map(i=>i.x);
      if(maior<n){
        const lin=[];for(let p=maior+1;p<=n;p++){const abs=x.mes+p-maior;if(abs>12&&abs<=24)lin.push({mes:abs-12,parcela:p+'/'+n,x})}
        const buraco=x.mes+1<=12;
        if(lin.length)series.push({id,src,x,cic:{bk:k.split('|').slice(0,4).join('|')+'#'+j,m0:x.mes,p0:maior,n},tipo:'parc',grupo:buraco?'duvida':'auto',motivo:`parcelas ${lin[0].parcela} a ${lin[lin.length-1].parcela}`+(buraco?` · em ${de} parou em ${MES[x.mes-1].slice(0,3)}`:''),linhas:lin});
        else series.push({id,src,x,cic:{bk:k.split('|').slice(0,4).join('|')+'#'+j,m0:x.mes,p0:maior,n},tipo:'parc',grupo:'duvida',motivo:`parou na ${maior}/${n}`,linhas:[{mes:x.mes,parcela:'',x}]});
      }else{
        const lin=todas.map(i=>({mes:i.x.mes,parcela:i.k+'/'+n,x:i.x}));
        const imposto=ANUAL.test(norm(x.desc)), resto=!imposto&&Math.min(...todas.map(i=>i.k))>1;
        const anual=imposto||(!resto&&recDe({...x,parcela:''})==='anual');
        series.push({id:resto?id+'|resto':id,src,x,cic:{bk:k.split('|').slice(0,4).join('|')+'#'+j,m0:x.mes,p0:maior,n},tipo:'parc',grupo:anual?'auto':'fora',motivo:anual?`anual em ${n}x, repete as parcelas`:`parcelamento encerrado (${n}x)`,linhas:lin});
      }
    });
  }
  renovacoes(series,de);
  for(const[k,c]of outros){
    const porMes={};c.forEach(x=>(porMes[x.mes]??=[]).push(x));
    const vagas=Math.max(...Object.values(porMes).map(v=>v.length));
    for(let j=0;j<vagas;j++){
      const it=Object.values(porMes).map(v=>v[j]).filter(Boolean).sort((a,b)=>a.mes-b.mes), x=it[it.length-1], ms=it.map(i=>i.mes), dez=ms.includes(12), rec=recDe(x);
      const vals=it.map(i=>Math.abs(i.valor)).filter(Boolean), varia=vals.length>2&&Math.max(...vals)>Math.min(...vals)*1.25?' · variou de '+nk(Math.min(...vals))+' a '+nk(Math.max(...vals)):'';
      const ano12=MES.map((_,i)=>i+1), proprio=m=>({mes:m,parcela:'',x:it.find(i=>i.mes===m)}), ultimo=m=>({mes:m,parcela:'',x});
      let grupo,motivo,linhas;
      if(depoisSal(x)){grupo=vals.length?'duvida':'auto';motivo='anual · reserva de fim de ano, depois do salário';linhas=ms.map(proprio)}
      else if(rec==='anual'){grupo='auto';motivo='anual';linhas=ms.map(proprio)}
      else if(x.tipo==='transf'&&transfFixa(x)){grupo='auto';motivo='transferência fixa';linhas=ano12.map(ultimo)}
      else if(dez&&ms.length>=6&&vals.length>=4&&Math.abs(x.valor)&&(q=>Math.abs(x.valor)>q*1.4||Math.abs(x.valor)<q/1.4)([...vals].sort((a,b)=>a-b)[vals.length>>1])){
        const meio_=[...vals].sort((a,b)=>a-b)[vals.length>>1];grupo='duvida';motivo='o último mês fugiu do usual'+varia;linhas=ano12.map(ultimo);
        const normal=[...it].reverse().find(i=>{const v=Math.abs(i.valor);return v&&v<=meio_*1.4&&v>=meio_/1.4});
        series.push({src:it,id:k+'#'+j,x,tipo:'rec',grupo,motivo,linhas,usual:normal?Math.abs(normal.valor):meio_});continue}
      else if(!vals.length&&ms.length===1){grupo='fora';motivo='sem valor, em '+MES[ms[0]-1].slice(0,3);linhas=ms.map(ultimo)}
      else if((dez&&(ms.length>=6||(rec==='mensal'&&ms.length>=2)))||ms.length===12){grupo='auto';motivo='mensal'+varia;linhas=ano12.map(ultimo)}
      else if(ms.length>=2||rec==='mensal'){grupo='duvida';motivo=(ms.length===1?'só em '+MES[ms[0]-1].slice(0,3):'em '+ms.length+' meses: '+mesesTxt(ms))+varia;linhas=((rec==='mensal'&&!j)||(dez&&ms.length>2)?ano12:ms).map(ultimo);if(j)motivo='lançamento extra no mês · '+motivo}
      else{grupo='fora';motivo='uma vez só, em '+MES[ms[0]-1].slice(0,3);linhas=ms.map(ultimo)}
      series.push({extra:j>0,ms,src:it,id:k+'#'+j,x,tipo:'rec',grupo,motivo,linhas});
    }
  }
  // o mesmo item já vai todo mês (ex.: trocou de cartão): o lançamento solto não se repete
  for(const y of series)if(y.ms&&y.ms.length<=2&&!y.extra&&y.motivo!=='mensal'&&!y.motivo.startsWith('mensal')&&series.some(o=>o!==y&&o.tipo==='rec'&&!o.extra&&(o.motivo.startsWith('mensal')||o.ms?.length>=3)&&norm(o.x.desc)===norm(y.x.desc))){
      y.extra=true; y.linhas=y.ms.map(m=>({mes:m,parcela:'',x:y.x})); y.motivo='já há outro lançamento mensal · '+y.motivo}
  return series.sort((a,b)=>a.x.cat.localeCompare(b.x.cat)||a.x.desc.localeCompare(b.x.desc));
}
function pagoTxt(s,de){
  const p=(s.src||[]).filter(x=>x.pago); if(!p.length)return '';
  return ` <b class="pg">✓ ${p.length===s.src.length?'já pago':'pago'} em ${mesesTxt([...new Set(p.map(x=>x.mes))])}/${String(de).slice(2)}</b>`;
}
// de quanto em quanto tempo o item se repete, para o selo
function freqDe(s){
  if(s.motivo.startsWith('anual'))return['an','Anual'];
  if(s.tipo==='parc')return['pc','Parcelado'];
  const n=new Set(s.linhas.map(l=>l.mes)).size;
  if(s.motivo.startsWith('mensal')||s.motivo==='transferência fixa'||(recDe(s.x)==='mensal'&&!s.extra)||n===12)return['me','Mensal'];
  return n===1?['um','Uma vez']:['al','Alguns meses'];
}
const seloFreq=s=>{const r=escolha(s).renov, [k,n]=(r!=null?r>=0:s.renova)?['me','Renova']:freqDe(s);return `<i class="fq ${k}">${n}</i>`};
// escolha atual de cada série: o que foi mexido agora, ou o que você decidiu da última vez
function escolha(s){
  const m=S.cfg.gerar?.[s.id]||{};
  const salvo=S.cfg.rascunho?.[gerDe]?.[s.id];
  const e=gerEd[s.id]??=salvo?JSON.parse(JSON.stringify(salvo)):{inc:m.inc??(s.grupo==='auto'?true:s.grupo==='fora'?false:null),pct:s.tipo==='rec'?m.pct??0:0,novo:null,base:null,de:s.tipo==='rec'?m.de??1:1,meses:null};
  return e;
}
// recomeço escolhido: -1 não recomeça, 0 logo depois, 1 a 12 mês da 1ª parcela
function linhasRenov(s,r){
  const c=s.cic; if(r===-1)return ciclo(s.x,c,0); if(r===0)return ciclo(s.x,c,c.n);
  return [...ciclo(s.x,c,0).filter(l=>l.mes<r),...ciclo(s.x,{m0:12+r,p0:1,n:c.n},c.n).filter(l=>l.mes>=r)];
}
const linhasDe=s=>{const e=escolha(s);if(s.tipo==='parc')return e.renov==null?s.linhas:linhasRenov(s,e.renov);if(!e.meses)return s.linhas;return e.meses.map(m=>s.linhas.find(l=>l.mes===m)||{mes:m,parcela:'',x:s.x})};
function valorGer(s,l){
  const e=escolha(s), v=l.x.valor, sinal=Math.sign(v)||(l.x.sal||l.x.ent||l.x.tipo==='transf'?1:-1);
  const base=e.base&&!(l.x.sal&&l.mes===12)?r2(e.base*sinal):v;
  if(l.mes<e.de)return base;
  return r2((e.novo!==null?e.novo*sinal:base)*(1+(e.pct||0)/100))||0;
}
function linhasNovas(series,de){
  const ano=de+1, saida=[]; let n=0;
  for(const s of series){
    if(!escolha(s).inc)continue;
    for(const l of linhasDe(s)){
      const{aplicado,fixo,man,manG,obs,gerado,...x}=l.x, v=valorGer(s,l), full=String(x.dia||'').match(/^(\d{2})\/\d{2}\/\d{4}$/);
      const z={...x,id:`g${ano}-${++n}`,ano,mes:l.mes,...(x.posSal&&l.mes!==12?{posSal:false}:{}),parcela:l.parcela||(gerNum(x.parcela)?'':x.parcela||''),valor:v,pago:false,obs:'',gerado:ano,grupo:s.tipo==='parc'?x.grupo||s.id:(x.grupo||s.id).split('#')[0]+'#'+ano};
      if(full)z.dia=x.sal?brData(iso(l.mes,Math.min(+full[1],ultimoDia(l.mes,ano)),ano)):String(+full[1]);
      if(v!==l.x.valor&&z.moeda==='USD'){z.moeda='BRL';z.valorUsd=null;z.cotacao=null}
      saida.push(z);
    }
  }
  const modelo=S.lanc.find(x=>x.auto&&anoDe(x)===de)||S.lanc.find(x=>x.auto);
  if(modelo&&S.cfg.meios.some(m=>m.reembolsavel))for(let m=1;m<=12;m++){const{aplicado,...x}=modelo;saida.push({...x,id:`reemb-${ano}-${m}`,ano,mes:m,valor:0,pago:false,dia:'',obs:'',parcela:'',valorUsd:null,cotacao:null,moeda:'BRL',gerado:ano})}
  return saida;
}
// saldos e totais do ano novo, sem gravar nada
function previa(novas,de){
  const ano=de+1, original=S.lanc, total=a=>MES.map((_,i)=>{let e=0,s=0;for(const x of S.lanc)if(anoDe(x)===a&&x.mes===i+1&&x.tipo==='mov'){const v=valorDe(x);v>0?e+=v:s-=v}return{e,s,fim:soma(saldosDoMes(i+1,a).fim)}});
  try{
    S.lanc=original.concat(novas);
    if(S.cfg.autoEq){const m=new Map(S.lanc.map(x=>[x.id,x]));for(const[,p,v]of planoEq().ops){const id=p.split('/')[1];m.set(id,v)}S.lanc=[...m.values()]}
    return{ini:soma(saldosDoMes(1,ano).inicio),novo:total(ano),ant:total(de)};
  }finally{S.lanc=original}
}
function telaGerar(){
  if(!S.lanc.length){main.innerHTML='<div class="card">Carregando…</div>';return}
  gerDe??=Math.max(2027,...anosDados()); const de=gerDe, ano=de+1, ja=S.lanc.filter(x=>anoDe(x)===ano);
  const topo=`<div class="card ger"><b>Gerar ${ano} a partir de ${de}</b><div class="m">Recorrentes, anuais e parcelas em aberto de ${de} passam para ${ano}.</div></div>`;
  const liga=(q,f)=>main.querySelectorAll(q).forEach(b=>b.onclick=e=>{e.stopPropagation();f(b.dataset,b)});
  if(ja.length){
    const manuais=ja.filter(x=>!x.gerado&&!x.auto).length, pagos=ja.filter(x=>x.pago).length;
    main.innerHTML=topo+`<div class="card ger"><b>${ano} já está criado</b><div class="m">${ja.length} lançamentos. O saldo inicial de ${ano} acompanha o final de ${de}.</div><button class="pri" id="gver">Abrir planilha ${ano}</button><button id="gdel">Excluir ${ano} para gerar de novo</button></div>`;
    $('#gver').onclick=e=>{e.stopPropagation();anoP=ano;anoSel=ano;posPlan=[0,0];view='plan';render()};
    $('#gdel').onclick=async e=>{e.stopPropagation();
      if(!await confirmar(`Excluir ${ja.length-pagos} lançamentos de ${ano}${manuais?`, incluindo ${manuais} que você lançou ou criou à mão`:''}?${pagos?` Os ${pagos} já pagos ficam.`:''}`))return;
      const fora=ja.filter(x=>!x.pago); await gravar(fora.map(x=>['del','lanc/'+x.id])); render();
      aviso(`${ano} excluído`,async()=>{await gravar(fora.map(x=>['set','lanc/'+x.id,x]));render()})};
    return;
  }
  const series=analisar(de), novas=linhasNovas(series,de), p=previa(novas,de);
  const duv=series.filter(s=>s.grupo==='duvida'), auto=series.filter(s=>s.grupo==='auto'), fora=series.filter(s=>s.grupo==='fora');
  const faltam=duv.filter(s=>escolha(s).inc===null).length;
  const item=(s,controle)=>{const e=escolha(s), ls=linhasDe(s), l=ls.find(x=>x.mes>=e.de)||ls[0], v=valorGer(s,l), mudou=e.novo!==null||e.base||e.pct||e.meses;
    return `<div class="gi ${e.inc===false?'nao':''}">${controle}<span data-ged="${esc(s.id)}">${esc(s.tipo==='parc'&&s.linhas.length>1?s.x.desc.trim().replace(/\s+\d+$/,''):s.x.desc.trim())} ${seloFreq(s)}<small>${esc([s.x.sal?s.x.q+'ª quinzena':meio(s.x.meio)?.nome,s.motivo].filter(Boolean).join(' · '))}${freqDe(s)[0]!=='me'&&!(s.tipo==='parc'&&ls[0]?.parcela)?` <b class="qd">· em ${mesesTxt([...new Set(ls.map(y=>y.mes))].sort((a,b)=>a-b))}</b>`:''}${pagoTxt(s,de)}${s.tipo==='parc'&&ls[0]?.parcela&&(s.grupo!=='fora'||e.inc)?` <span class="cic">${resumoCiclo(ls,ano)}</span>`:''}${mudou?` <em>· ${e.pct?(e.pct>0?'+':'')+e.pct.toLocaleString('pt-BR')+'% ':''}${e.de>1&&(e.pct||e.novo!==null)?'a partir de '+MES[e.de-1].slice(0,3)+' ':''}${e.meses?(freqDe(s)[0]==='me'?mesesTxt(e.meses):'mês alterado'):e.novo!==null?'valor novo':e.base?'valor usual':''}</em>`:''}</small></span><button data-ged="${esc(s.id)}" class="gv ${v<0?'neg':'pos'}">${nf(v)} ✎</button></div>`};
  const sn=s=>{const e=escolha(s);if(s.usual){const u=e.inc===true, q=e.base===s.usual;return `<div class="pills seg gsn gus">${[['u','Último '+nk(Math.abs(s.x.valor)),u&&!q],['m','Usual '+nk(s.usual)+(s.x.sal&&s.x.mes===12?' · Dez '+nk(Math.abs(s.x.valor)):''),u&&q],['n','Não',e.inc===false]].map(([v,n,on])=>`<button data-gus="${esc(s.id)}" data-v_="${v}" class="${on?'on':''}">${n}</button>`).join('')}</div>`}return `<div class="pills seg gsn">${[[1,'Sim'],[0,'Não']].map(([v,n])=>`<button data-gsn="${esc(s.id)}" data-v_="${v}" class="${e.inc===!!v&&e.inc!==null?'on':''}">${n}</button>`).join('')}</div>`};
  const chk=s=>`<input type="checkbox" data-gck="${esc(s.id)}" ${escolha(s).inc?'checked':''} aria-label="Incluir">`;
  const porCat=(l,ctl)=>[...new Set(l.map(s=>s.x.cat))].map(c=>{const g=l.filter(s=>s.x.cat===c), k=ctl+c;
    return `<details data-gk="${esc(k)}" ${gerAberto[k]?'open':''}><summary><i style="background:${cor(c)}"></i>${esc(c)} <small>${g.filter(s=>escolha(s).inc).length} de ${g.length}</small></summary>${ctl==='a'&&g.some(s=>s.tipo==='rec')?`<button class="gpc" data-gpc="${esc(c)}">% em toda a categoria</button>`:''}${g.map(s=>item(s,chk(s))).join('')}</details>`}).join('');
  const tot=(l,k)=>l.reduce((s,m)=>s+m[k],0);
  main.innerHTML=topo+`<div class="kpis">${kpi('Saldo inicial '+ano,inteiro(p.ini),'= final de '+de,p.ini<0?'neg':'')}${kpi('Lançamentos',String(novas.length),'a criar')}${kpi('Final de '+ano,inteiro(p.novo[11].fim),faltam?'sem os itens sem resposta':'',p.novo[11].fim<0?'neg':'pos')}${kpi('Perguntas',String(faltam),faltam?'sem resposta':'tudo respondido',faltam?'neg':'pos')}</div>
  <div class="card ger"><b>Na dúvida: entra em ${ano}?</b><div class="m">Toque no nome ou no valor para ajustar. Sem resposta, o item não entra.</div>${duv.map(s=>item(s,sn(s))).join('')||'<div class="m">Nenhuma dúvida.</div>'}</div>
  <div class="card ger"><b>Vai automaticamente</b><div class="m">Mensais, anuais e parcelas em aberto, pelo último valor. Abra a categoria para conferir.</div>${porCat(auto,'a')}</div>
  <div class="card ger"><b>Fica de fora</b><div class="m">Gastos pontuais e parcelamentos encerrados. Marque para forçar a entrada.</div>${porCat(fora,'f')}</div>
  <div class="card ger"><b>Prévia de ${ano}</b><div class="rola"><table class="ev pv"><tr><th>Mês</th><th>Entradas</th><th>Saídas</th><th>Saldo final</th><th>Saldo ${de}</th></tr>${p.novo.map((m,i)=>`<tr><td>${MES[i].slice(0,3)}</td><td>${nk(m.e)}</td><td>${nk(m.s)}</td><td class="${m.fim<0?'neg':''}"><b>${nk(m.fim)}</b></td><td>${nk(p.ant[i].fim)}</td></tr>`).join('')}
  <tr class="dez"><td>Ano</td><td>${nk(tot(p.novo,'e'))}<small>${de}: ${nk(tot(p.ant,'e'))}</small></td><td>${nk(tot(p.novo,'s'))}<small>${de}: ${nk(tot(p.ant,'s'))}</small></td><td></td><td></td></tr></table></div></div>
  <button class="pri" id="gok" style="width:100%">Criar ${ano}</button>`;
  const de_=id=>series.find(s=>s.id===id);
  salvaRascunho(de);
  const salvos=Object.keys(S.cfg.rascunho?.[de]||{}).length;
  if(salvos){main.querySelector('.ger').insertAdjacentHTML('beforeend',`<div class="m">✓ Rascunho salvo: ${salvos} ${salvos===1?'item ajustado':'itens ajustados'}. Pode sair e continuar depois.</div><button type="button" id="gdesc">Descartar ajustes</button>`);
    $('#gdesc').onclick=async e=>{e.stopPropagation();if(!await confirmar(`Descartar os ajustes feitos para ${ano}?`))return;clearTimeout(gerTempo);delete S.cfg.rascunho[de];gerEd={};await gravar([['set','meta/config',S.cfg]]);render()}}
  liga('[data-gus]',(d,b)=>{const s=de_(d.gus), e=escolha(s), v=b.dataset.v_;e.t=true;e.inc=v!=='n';e.base=v==='m'?s.usual:null;telaGerar()});
  liga('[data-gsn]',(d,b)=>{const e=escolha(de_(d.gsn));e.t=true;e.inc=b.dataset.v_==='1';telaGerar()});
  main.querySelectorAll('[data-gck]').forEach(c=>{c.onclick=e=>e.stopPropagation();c.onchange=()=>{const e=escolha(de_(c.dataset.gck));e.t=true;e.inc=c.checked;telaGerar()}});
  main.querySelectorAll('[data-gk]').forEach(d=>d.ontoggle=()=>gerAberto[d.dataset.gk]=d.open);
  liga('[data-ged]',d=>editarSerie(de_(d.ged)));
  liga('[data-gpc]',async d=>{const t=await pedir(`Percentual para ${d.gpc} em ${ano} (ex.: 8 ou -5)`,'');if(t===null||t===undefined||t==='')return;const v=num(String(t).replace('%',''));if(!isFinite(v))return avisar('Percentual inválido.');
    for(const s of auto)if(s.x.cat===d.gpc&&s.tipo==='rec'){const e=escolha(s);e.t=true;e.pct=v}telaGerar()});
  $('#gok').onclick=async e=>{e.stopPropagation();
    const semValor=duv.filter(s=>s.usual&&escolha(s).inc===null);
    if(semValor.length)return avisar('Antes, escolha o valor de: '+semValor.map(s=>s.x.desc.trim()).join(', ')+'.');
    if(!await confirmar(`Criar ${ano} com ${novas.length} lançamentos?${faltam?` ${faltam} dúvida(s) sem resposta ficam de fora.`:''} Você pode excluir e gerar de novo depois.`))return;
    const cfg=S.cfg; cfg.gerar={...cfg.gerar}; if(cfg.poupEspAnos)cfg.poupEspAnos=cfg.poupEspAnos.filter(a=>a!==ano); for(const s of series){const x=escolha(s);if(x.inc!==null)cfg.gerar[s.id]={inc:x.inc,pct:x.pct||0,de:x.de||1}; if(s.usual)delete cfg.gerar[s.id]}
    clearTimeout(gerTempo); if(cfg.rascunho){cfg.rascunho={...cfg.rascunho};delete cfg.rascunho[de]}
    cfg.reembAnos=[...new Set([...(cfg.reembAnos||[]),ano])]; cfg.transfAnos=[...new Set([...(cfg.transfAnos||[]),ano])]; anoInicial=true;
    await gravar([...novas.map(z=>['set','lanc/'+z.id,z]),['set','meta/config',cfg]]); gerEd={}; render(); avisar(`${ano} criado. Abra pelo menu, em Controle Gastos ${ano}.`);
  };
}
function editarSerie(s){
  const e=escolha(s), doBase=[...new Set(s.linhas.map(l=>l.mes))], meses=new Set(e.meses||(freqDe(s)[0]==='an'||(freqDe(s)[0]!=='me'&&doBase.length<=2)?doBase:MES.map((_,i)=>i+1))), base=Math.abs(s.x.valor), parc=s.tipo==='parc';
  const fr=freqDe(s)[0], pontual=!parc&&(fr==='an'||(fr!=='me'&&doBase.length<=2)), igual_=l=>l.length===doBase.length&&doBase.every(m=>l.includes(m));
  let mudar=pontual&&!igual_([...meses]);
  const grade=`<div class="pills seg gm">${MES.map((n,i)=>`<button type="button" data-gm="${i+1}" class="${meses.has(i+1)?'on':''}">${n.slice(0,3)}</button>`).join('')}</div>`;
  const c=s.cic, podeRenovar=parc&&c&&!s.motivo.startsWith('anual');
  let renov=podeRenovar?(e.renov??(s.renova?0:-1)):null;
  const logo=c?((c.p0===c.n?c.m0:c.m0+c.n-c.p0))+1:0, rotLogo=c?`Logo depois (${MES[(logo-1)%12].slice(0,3)}/${String(gerDe+(logo>12?1:0)).slice(2)})`:'';
  dlg.innerHTML=`<div class="topo"><h2>${esc(s.x.desc.trim())}</h2><button type="button" data-no>✕</button></div><div class="m">Último valor: ${brl(base)} · ${esc(s.motivo)}${freqDe(s)[0]!=='me'?' · em '+mesesTxt([...new Set(linhasDe(s).map(l=>l.mes))].sort((a,b)=>a-b)):''}</div>
  <label>Acréscimo em % <small>(negativo para reduzir)</small></label><input id="gp" inputmode="decimal" value="${e.pct?String(e.pct).replace('.',','):''}" placeholder="0">
  <label>Valor novo <small>(o percentual vale sobre ele)</small></label><input id="gn" inputmode="numeric" value="${e.novo!==null?nf(e.novo):''}" placeholder="manter">
  ${podeRenovar?`<label>Depois da parcela ${c.n}/${c.n}, recomeça?</label><div class="pills seg">${[[0,'Não'],[1,'Sim']].map(([v,n])=>`<button type="button" data-grn="${v}" class="${!!v===renov>=0?'on':''}">${n}</button>`).join('')}</div>
  <div id="gqd" ${renov>=0?'':'hidden'}><label>A 1ª parcela do novo ciclo é em</label><div class="pills seg gm">${[[0,rotLogo],...MES.map((n,i)=>[i+1,n.slice(0,3)+'/'+String(gerDe+1).slice(2)])].map(([v,n])=>`<button type="button" data-gini="${v}" class="${renov===v?'on':''}">${n}</button>`).join('')}</div></div><div class="m" id="gres"></div>`:''}
  ${pontual?`<label>${s.x.valor>0?'Essa entrada':'Esse gasto'} é em <b>${doBase.map(m=>MES[m-1]).join(' e ')}</b>. Mantém ou muda?</label><div class="pills seg">${[[0,'Manter em '+doBase.map(m=>MES[m-1]).join(' e ')],[1,'Mudar o mês']].map(([v,n])=>`<button type="button" data-gmu="${v}" class="${!!v===mudar?'on':''}">${n}</button>`).join('')}</div><div id="gnovo" ${mudar?'':'hidden'}>${grade}</div>`
  :`<label>O ajuste vale a partir de</label><div class="pills seg gm">${MES.map((n,i)=>`<button type="button" data-gd="${i+1}" class="${e.de===i+1?'on':''}">${n.slice(0,3)}</button>`).join('')}</div>
  ${parc?'':`<label>Meses em que entra</label>${grade}`}`}
  <div class="acoes"><button type="button" class="pri" id="gsalva">Aplicar e incluir</button></div>`;
  let de=e.de;
  $('#gn').oninput=x=>{x.target.value=mascara(x.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelectorAll('[data-gd]').forEach(b=>b.onclick=x=>{x.stopPropagation();de=+b.dataset.gd;dlg.querySelectorAll('[data-gd]').forEach(o=>o.classList.toggle('on',o===b))});
  const pinta=()=>dlg.querySelectorAll('[data-gm]').forEach(o=>o.classList.toggle('on',meses.has(+o.dataset.gm)));
  // gasto de um mês só: tocar em outro mês troca, não soma
  dlg.querySelectorAll('[data-gm]').forEach(b=>b.onclick=x=>{x.stopPropagation();const m=+b.dataset.gm;if(pontual&&doBase.length===1){meses.clear();meses.add(m)}else meses.has(m)?meses.delete(m):meses.add(m);pinta()});
  dlg.querySelectorAll('[data-gmu]').forEach(b=>b.onclick=x=>{x.stopPropagation();mudar=b.dataset.gmu==='1';$('#gnovo').hidden=!mudar;if(!mudar){meses.clear();doBase.forEach(m=>meses.add(m));pinta()}dlg.querySelectorAll('[data-gmu]').forEach(o=>o.classList.toggle('on',o===b))});
  if(podeRenovar){
    const mostra=()=>{const l=linhasRenov(s,renov);$('#gres').textContent=l.length?'Fica assim '+resumoCiclo(l,gerDe+1):'Nenhuma parcela em '+(gerDe+1)+'.';$('#gqd').hidden=renov<0;
      dlg.querySelectorAll('[data-grn]').forEach(o=>o.classList.toggle('on',!!+o.dataset.grn===renov>=0));dlg.querySelectorAll('[data-gini]').forEach(o=>o.classList.toggle('on',+o.dataset.gini===renov))};
    dlg.querySelectorAll('[data-grn]').forEach(b=>b.onclick=x=>{x.stopPropagation();renov=+b.dataset.grn?Math.max(renov,0):-1;mostra()});
    dlg.querySelectorAll('[data-gini]').forEach(b=>b.onclick=x=>{x.stopPropagation();renov=+b.dataset.gini;mostra()}); mostra();
  }
  $('#gsalva').onclick=x=>{x.stopPropagation();const tp=$('#gp').value.trim().replace('%',''), tn=$('#gn').value.trim();
    const pc=tp?num(tp):0, nv=tn?lerValor(tn):null; if(!isFinite(pc)||(tn&&nv===null))return avisar('Valor inválido.');
    if(!meses.size)return avisar('Escolha ao menos um mês.');
    Object.assign(e,{pct:pc,novo:nv,de:pontual?1:de,inc:true,t:true}); if(podeRenovar&&renov!==(e.renov??(s.renova?0:-1)))e.renov=renov;
    if(!parc)e.meses=igual_([...meses])?null:[...meses].sort((a,b)=>a-b); dlg.close(); telaGerar()};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}

// ---------- investimentos ----------
const INICIO='2026-10'; // o histórico de investimentos começa aqui
let invAba='pos', invMes=null, invPor='inst';
const ativos=()=>S.inv?.ativos||[];
const ymHoje=()=>new Date().toISOString().slice(0,7);
const rotMes=k=>MES[+k.slice(5,7)-1].slice(0,3)+'/'+k.slice(2,4);
const somaMes=(k,n)=>{const d=new Date(Date.UTC(+k.slice(0,4),+k.slice(5)-1+n,1));return d.toISOString().slice(0,7)};
// saldo mais recente informado até o mês
const saldoEm=(x,k)=>{const l=Object.keys(x.h||{}).filter(m=>m<=k).sort();return l.length?x.h[l[l.length-1]]:0};
const totalEm=(k,fgts=false)=>ativos().filter(x=>fgts===(x.inst==='FGTS')).reduce((s,x)=>s+saldoEm(x,k),0);
const ultimoFechado=()=>ativos().flatMap(x=>Object.keys(x.h||{})).sort().pop()||ymHoje();
const gravarInv=()=>gravar([['set','meta/invest',S.inv]]);
const pct=v=>(v>0?'+':'')+(v*100).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%';
function telaInvest(){
  if(view==='viagem')return telaViagem();
  if(!ativos().length){main.innerHTML='<div class="card"><b>Investimentos</b><div class="m">Nenhuma aplicação ainda.</div><button id="inovo">+ Aplicação</button></div>';$('#inovo').onclick=e=>{e.stopPropagation();editaAtivo()};return}
  main.innerHTML=`<div class="barra"><div class="pills seg">${[['radar','🧭 Radar'],['pos','Posição'],['evo','Evolução'],['proj','Projeção'],['venc','Vencimentos'],['mes','Fechar o mês']].map(([k,n])=>`<button data-ia="${k}" class="${invAba===k?'on':''}">${n}</button>`).join('')}</div></div><div id="iv"></div>`;
  main.querySelectorAll('[data-ia]').forEach(b=>b.onclick=e=>{e.stopPropagation();invAba=b.dataset.ia;telaInvest()});
  ({radar:telaRadar,pos:posicao,evo:evolucao,proj:telaProj,venc:vencimentos,mes:fecharMes})[invAba]();
}
// ---------- radar: leitura do mercado (dados públicos). Informa e compara, não recomenda ----------
const RD={data:'30/12/2026',selic:13.75,ipca:5.38,ipcaAno:'2027',focus:{2027:12.75,2028:11,2029:10.5},
  di:[['fim de 2027',13.36],['fim de 2028',13.19],['fim de 2030',13.36]], pre:13.35, ip:7.35, renda:7.28, dataT:'30/12/2026', sem:7.35, media:6.15, min:1.74, max:10.89, vivo:false,
  juros:{data:'30/12/2026',fonte:'DI da B3'}, div:{v:83.61,ref:'11/2026'}, divF:{v:88.05}, cam:{v:5.6768,data:'31/12/2026',d30:1.94,d365:3.17}, ipca12:{v:4.82,ref:'11/2026'}, not:{}};
let rdSc='queda', rdH=2, rdBuscou='';
// data e hora de uma busca feita fora do portal
const quando=d=>new Date(d).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).replace(', ',' às ');
const rdIso=d=>/^\d{4}-\d\d-\d\d/.test(d||'')?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):d||'';
// arquivo público gerado em dias úteis pela rotina do repositório
const MERCADO='https://raw.githubusercontent.com/painel-cg/app/dados/mercado.json';
// curva de juros, indicadores e manchetes, atualizados pela mesma rotina
const RADAR='https://raw.githubusercontent.com/painel-cg/app/dados/radar.json';
// textos de análise reescritos a cada 15 dias por uma tarefa agendada do Claude
const ANALISE='https://raw.githubusercontent.com/painel-cg/app/dados/analise.json';
const RD_SC={queda:{n:'Juros caem',e:'📉',s:[13.25,11.9,10.75,10.25,10],i:[5.4,4.1,4,3.8,3.8],pre:11,ip:6,t:'O que o mercado de economistas (Focus) espera: Selic perto de 10,5% em 2029 e inflação voltando para 4%.'},
  parado:{n:'Tudo parado',e:'⏸️',s:[13.75,13.75,13.75,13.75,13.75],i:[5.4,5,5,5,5],pre:13.35,ip:7.35,t:'Hipótese minha: Selic parada em 13,75% e inflação ao redor de 5%.'},
  estresse:{n:'Estresse',e:'⛈️',s:[15,15,13.5,13,12.5],i:[7,7.5,6.5,6,6],pre:16.5,ip:9,t:'Hipótese minha de crise fiscal: Selic volta a 15%, inflação perto de 7% e os títulos passam a pagar bem mais (o preço dos que você já tem cai).'}};
const rdP=(v,c=2)=>v.toLocaleString('pt-BR',{minimumFractionDigits:c,maximumFractionDigits:c})+'%';
// quanto viram R$ 100 mil, líquido de IR e custódia
function rdSim(tit,sc,H){
  const c=RD_SC[sc], acum=(l,de,ate)=>l.slice(de,ate).reduce((p,v)=>p*(1+v/100),1), infl=acum(c.i,0,H);
  let f;
  if(tit==='selic')f=acum(c.s,0,H);
  else if(tit==='pre'){const y=1+RD.pre/100; f=H<2?y**2/(1+c.pre/100)**(2-H):y**2*acum(c.s,2,H)}
  else{const T=5.6; f=(1+RD.ip/100)**T/(1+c.ip/100)**(T-H)*infl}
  f*=.998**H; const ir=H<2?.175:.15, liq=1+(f-1)*(f>1?1-ir:1);
  return{v:1e5*liq, real:(liq/infl)**(1/H)-1};
}
// preço do Renda+ 2030 (240 parcelas mensais a partir de jan/30) para medir o sobe e desce
const rdRendaVar=d=>{const vp=y=>{let s=0;for(let k=0;k<240;k++)s+=(1+y)**-(3+k/12);return s}; return vp(RD.renda/100+d)/vp(RD.renda/100)-1};
function rdClasse(x){
  const n=x.nome||'', t=x.tipo||'';
  if(t==='Renda+'||/renda ?(\+|mais)/i.test(n))return'renda';
  if(/^ipca/i.test(t)||/ipca/i.test(n))return'ipca';
  if(t==='FII'||/\bFII\b/.test(n))return'fii';
  if(t==='Viagem'||/viagem/i.test(n))return'viagem';
  if(/nomad/i.test(x.inst))return'dolar';
  if(/previd/i.test(x.nome+' '+x.inst))return'prev';
  if(/\b(CRI|CRA|COE|private|deb[eê]ntures?)\b/i.test(n))return'priv';
  if(/pr[eé]\b|\d{2},\d+ ?%(?! ?do)/i.test(n)&&!/p[oó]s|cdi/i.test(n))return'pre';
  return'pos';
}
const RD_CL={renda:['Inflação longa (Renda+)','#7b4fb5'],pos:['Selic / CDI','#17744b'],fii:['Fundos imobiliários','#c9862b'],pre:['Prefixado','#2d6cc0'],ipca:['IPCA+','#a8508f'],dolar:['Dólar','#3a8f9c'],viagem:['Viagem e emergência','#8a8f3a'],prev:['Previdência','#6b7280'],priv:['Crédito privado','#b0453a']};
function rdCarteira(){
  const k=ultimoFechado(), l=ativos().filter(x=>x.inst!=='FGTS').map(x=>({x,v:saldoEm(x,k),c:rdClasse(x)})).filter(o=>o.v>.5), t=l.reduce((s,o)=>s+o.v,0);
  const por={}; for(const o of l)por[o.c]=(por[o.c]||0)+o.v;
  const y=String(new Date().getFullYear()), vence=l.filter(o=>(o.x.venc||'').startsWith(y)).sort((a,b)=>a.x.venc.localeCompare(b.x.venc));
  const gov=l.filter(o=>/tesouro|^tes |^td |renda ?\+/i.test(o.x.nome)).reduce((s,o)=>s+o.v,0);
  return{t,por,vence,gov,ano:y};
}
// ponteiro de 0 a 1; verde é sempre bom para o seu dinheiro, vermelho é ruim
function rdGauge(p,val,rot,det,altoBom){
  p=Math.max(0,Math.min(1,p)); const a=Math.PI*(1-p), x=60+38*Math.cos(a), y=58-38*Math.sin(a), z=p<1/3?0:p<2/3?1:2;
  const cor=['#17744b','#d6a93b','#c0392b'], c=altoBom?[...cor].reverse():cor, selo=(altoBom?['Fraco','Razoável','Bom']:['Bom','Atenção','Ruim'])[z];
  return `<button type="button" class="rd-g" data-rad="${det}"><svg viewBox="0 0 120 66" aria-hidden="true"><path d="M12 58A48 48 0 0 1 36 16.4" stroke="${c[0]}"/><path d="M36 16.4A48 48 0 0 1 84 16.4" stroke="${c[1]}"/><path d="M84 16.4A48 48 0 0 1 108 58" stroke="${c[2]}"/><line x1="60" y1="58" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><circle cx="60" cy="58" r="4"/></svg><b>${val}</b><small>${rot}</small><span class="rd-selo" style="background:${c[z]};color:${c[z]==='#d6a93b'?'#222':'#fff'}">${selo}</span></button>`;
}
// textos e forças dos riscos saem dos números do dia; os cortes são um critério meu
const rdDivForca=()=>RD.div.v>=85?5:RD.div.v>=75?4:RD.div.v>=65?3:2;
const rdCamForca=()=>{const m=Math.max(Math.abs(RD.cam.d30),Math.abs(RD.cam.d365)/3);return m>=8?5:m>=5?4:m>=3?3:2};
const rdVar=v=>(v>=0?'+':'−')+rdP(Math.abs(v),1);
const rdDivida=()=>`A dívida bruta do governo estava em ${rdP(RD.div.v,1)} do PIB em ${RD.div.ref} (Banco Central)${RD.divF?.v?`, e os economistas do Focus esperam ${rdP(RD.divF.v,1)} no fim de 2027`:''}.`;
// os textos chegam sem formatação; {selic}, {ipca}, {pre} e {ip} viram o número do dia
const rdTx=t=>esc(String(t)).replace(/\{(selic|ipca|pre|ip)\}/g,(m,k)=>rdP(RD[k]));
const rdAn=(...c)=>{const v=c.reduce((o,k)=>o?.[k],RD.an);return typeof v==='string'&&v.trim()&&v.length<=600?v:''};
const rdAnEm=()=>{const d=rdIso(RD.an?.data);return d?d.slice(0,5):''};
function rdAnaliseCard(){
  return rdAn('resumo')?`<div class="card"><div class="rd-t"><b>🧠 Leitura de ${rdAnEm()}</b><button type="button" class="rd-q" data-rad="an">detalhes</button></div><div class="rd-res">${rdTx(rdAn('resumo'))}</div></div>`:'';
}
function rdAnaliseDet(){
  const l=(x)=>Array.isArray(x)?x.slice(0,6):[];
  return`<p>${rdTx(rdAn('resumo'))}</p>${l(RD.an.pontos).filter(t=>typeof t==='string').map(t=>`<p>• ${rdTx(t.slice(0,400))}</p>`).join('')}
    ${l(RD.an.fontes).filter(f=>/^https:\/\//.test(f?.u)).map(f=>`<a class="rd-not" href="${esc(f.u)}" target="_blank" rel="noopener noreferrer">${esc(String(f.t).slice(0,180))}</a>`).join('')}
    <p class="m">Escrita pelo Claude em ${rdIso(RD.an.data)}, sem revisão humana. Confira o que for importante. Não é recomendação de investimento.</p>`;
}
function rdCaminho(c){
  const t=k=>rdAn('caminhos',c.id,k);
  if(!t('porque')||!t('risco'))return c.h;
  return`<p><b>Por que faz sentido:</b> ${rdTx(t('porque'))}</p><p><b>Risco:</b> ${rdTx(t('risco'))}</p>${t('extra')?`<p>${rdTx(t('extra'))}</p>`:''}<p class="m">Análise escrita pelo Claude em ${rdAnEm()}.</p>`;
}
function rdNot(tema){
  const l=(RD.not?.[tema]||[]).filter(n=>/^https:\/\//.test(n.u));
  return l.length?`<p><b>📰 Notícias recentes</b></p>${l.map(n=>`<a class="rd-not" href="${esc(n.u)}" target="_blank" rel="noopener noreferrer">${esc(n.t)}<small>${esc(n.f)} · ${rdIso(n.d).slice(0,5)}</small></a>`).join('')}`:'';
}
// cada sinal puxa para um lado; os pesos são um critério meu
const rdForcas=()=>{const real=((1+RD.selic/100)/(1+RD.ipca/100)-1)*100, queda=RD.selic-RD.focus[2029];
  const premio=RD.di[1][1]-(RD.selic+RD.focus[2027]*2+RD.focus[2028]*2+RD.focus[2029])/6; // mercado x previsão
  return[['s',real>=7?3:real>=5?2:1,'💰 Selic paga muito',`A Selic (${rdP(RD.selic)}) menos a inflação esperada (${rdP(RD.ipca)}) dá cerca de ${rdP(real,1)} de ganho real, sem sobe e desce.`],
    ['s',RD.ipca>=5?2:1,'🔥 Inflação alta',`A expectativa para ${RD.ipcaAno} está em ${rdP(RD.ipca)} e vinha sendo revisada para cima. Se o Banco Central precisar subir os juros, a Selic acompanha e o prefixado fica para trás.`],
    ['s',RD.div.v>=75?2:1,'🏛️ Contas públicas',`${rdDivida()} Se a confiança piorar, as taxas sobem e o preço de IPCA+ e prefixado cai.`,'fiscal'],
    ['t',RD.ip>=7?3:RD.ip>=6?2:1,'📈 IPCA+ acima da média',`O IPCA+ paga perto de ${rdP(RD.ip)} além da inflação. A média desde 2005 é ${rdP(RD.media)} (mínima ${rdP(RD.min)}, máxima ${rdP(RD.max)}). Está acima da média, mas já esteve bem mais alto.`],
    ['t',queda>=3?3:queda>=1.5?2:1,'📉 Queda prevista',`Os economistas esperam a Selic em ${rdP(RD.focus[2027])} no fim de 2027 e ${rdP(RD.focus[2029])} em 2029, ${rdP(queda,2).replace('%',' ponto(s)')} abaixo de hoje. Quem trava a taxa agora não perde com essa queda.`],
    ['t',premio>=1?2:1,'🏦 Mercado paga prêmio',premio>0?`A curva de juros do mercado (${RD.juros.fonte}) está acima do que a previsão dos economistas indica. Quem trava recebe esse prêmio; ele existe porque há risco de a previsão errar.`:'A curva de juros do mercado não está acima da previsão dos economistas: hoje não há prêmio extra para quem trava.','juros']]};
// alternativas diante do cenário: lado bom e porém de cada uma, em ordem de prazo e sem indicar compra
function rdConta(tipo,tx,anos){
  const f=RD.focus, deg=[RD.selic,f[2027],f[2028],f[2029],f[2029]-.25];
  // média de cada ano pela previsão do Focus; depois de 2030 repete o último valor
  const media=(l,T)=>{let s=0;for(let i=0;i<T;i++)s+=l[Math.min(i,l.length-1)]*Math.min(1,T-i);return s/T};
  const selic=media([0,1,2,3].map(i=>(deg[i]+deg[i+1])/2),anos), infl=media([RD.ipca,4.1,4,3.8],anos);
  const equiv=tipo==='pre'?tx:((1+tx/100)*(1+infl/100)-1)*100, folga=equiv-selic;
  const liq=1e4+(1e4*(1+equiv/100)**anos*.998**anos-1e4)*.85, queda=((1+tx/100)/(1+(tx+1)/100))**anos-1;
  const dif=`${folga>=0?'+':'−'}${rdP(Math.abs(folga),1).replace('%','')} ponto${Math.abs(folga)>=1.95?'s':''}`;
  return{selic,infl,equiv,folga,liq,queda,dif};
}
// quanto cai, a cada 6 meses, num IPCA+ com juros semestrais (cupom de 6% ao ano)
function rdCupom(){
  const tx=1+RD.sem/100, c=1.06**.5-1, T=10.37; let pv=tx**-T; for(let t=T;t>0;t-=.5)pv+=c*tx**-t;
  return 1e5*c/pv;
}
function rdAlternativas(){
  const real=((1+RD.selic/100)/(1+RD.ipca/100)-1)*100, pre=rdConta('pre',RD.pre,2), ip=rdConta('ip',RD.ip,5.6), cup=rdCupom();
  const vender=q=>`<p><b>Se precisar vender antes:</b> uma alta de 1 ponto na taxa derruba o preço em cerca de ${rdP(Math.abs(q*100),1)}.</p>`;
  const conta=(r,tx)=>`<p><b>A conta pelo Focus:</b> Selic média de ${rdP(r.selic,1)} até o vencimento, contra ${rdP(r.equiv,1)} deste título${tx?` (IPCA + ${rdP(tx)} com inflação de ${rdP(r.infl,1)})`:''}: <b>${r.dif}</b>.</p><p><b>R$ 10 mil</b> virariam cerca de ${inteiro(r.liq)} no vencimento, já com IR e custódia.</p>`;
  return[
    {e:'🛟',n:'Tesouro Selic',v:rdP(RD.selic),u:['Dinheiro à mão'],bom:`ganho de ${rdP(real,1)} acima da inflação (antes do IR), quase sem sobe e desce`,mas:'a renda encolhe quando a Selic cair',
      d:`<p>Rende a Selic e pode ser resgatado em qualquer dia útil, quase sem oscilação.</p><p>O Focus prevê ${rdP(RD.focus[2027])} no fim de 2027 e ${rdP(RD.focus[2029])} no fim de 2029.</p>`},
    {e:'🧾',n:'LCI e LCA',v:'IR de 5%',u:['Imposto menor'],bom:'pagam menos IR que CDB e Tesouro, com FGC',mas:'costumam ter carência: o dinheiro fica preso',
      d:`<p><b>Como comparar:</b> uma LCI de 90% do CDI equivale a um CDB de ${rdP(90*.95/.85,0)} a ${rdP(90*.95/.775,0)} do CDI, conforme o prazo.</p><p>As emitidas a partir de 2027 pagam 5% de IR.</p><p><b>FGC:</b> R$ 250 mil por instituição, com teto de R$ 1 milhão a cada 4 anos.</p>`},
    {e:'📌',n:'Prefixado 2029',v:rdP(RD.pre),u:['Travar curto'],bom:'trava a taxa por 2 anos, mesmo se os juros caírem',mas:'fica para trás se os juros subirem',
      d:conta(pre)+vender(pre.queda)+'<p>O prazo fica perto de gastos previstos para 2029.</p>'},
    {e:'📈',n:'IPCA+ 2032',v:'IPCA + '+rdP(RD.ip),u:['Proteger da inflação'],bom:`taxa acima da média histórica (${rdP(RD.media)})`,mas:'o preço sobe e desce até o vencimento',
      d:conta(ip,RD.ip)+vender(ip.queda)+'<p>Depois de 2029 a previsão é suposição minha.</p>'},
    {e:'💸',n:'IPCA+ com juros semestrais 2037',v:'IPCA + '+rdP(RD.sem),u:['Renda periódica'],bom:'paga juros na conta a cada 6 meses',mas:'prazo longo, oscila e o IR morde cada pagamento',
      d:`<p><b>Fluxo de caixa:</b> R$ 100 mil renderiam cerca de <b>${inteiro(cup)}</b> a cada 6 meses, antes do IR (em maio e novembro), corrigidos pela inflação.</p><p><b>IR no pagamento:</b> começa em 22,5% e cai até 15% depois de 2 anos.</p><p>O valor é uma estimativa com a taxa de ${RD.dataT}.</p>`}];
}
function rdAltCard(){
  return `<div class="card"><div class="rd-t"><b>🔎 Alternativas no cenário de hoje</b></div>
    <div class="rd-cen"><span>Selic ${rdP(RD.selic)}</span><span>Prevista p/ 2029: ${rdP(RD.focus[2029])}</span><span>Inflação ${rdP(RD.ipca,1)}</span></div>
    ${rdAlternativas().map((a,i)=>`<button type="button" class="rd-alt" data-rad="a${i}"><span class="rd-an"><span>${a.e} <b>${a.n}</b></span><em>${a.v}</em></span><span class="rd-tag">${a.u[0]}</span><span>👍 ${a.bom}</span><span>⚠️ ${a.mas}</span></button>`).join('')}
    <div class="m">Em ordem de prazo, não de preferência. Toque para ver as contas. Taxas de ${RD.dataT}.</div></div>`;
}
function rdDetalhe(tit,html){
  dlg.innerHTML=`<div class="topo"><h2>${tit}</h2><button type="button" data-no>✕</button></div><div class="rd-det">${html}</div>`;
  dlg.querySelector('[data-no]').onclick=e=>{e.stopPropagation();dlg.close()}; if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
const RD_CAM=[
  {id:'fica',e:'🛟',n:'Ficar na Selic',d:[5,1,1,3],r:'Tudo o que entra vai para Tesouro Selic.',
    h:`<p><b>Por que faz sentido:</b> resgate em 1 dia útil, quase sem oscilação e hoje com ganho real alto. É o que melhor paga suas contas.</p><p><b>Risco:</b> se os juros caírem, o rendimento cai junto, sem aviso. Daqui a 2 ou 3 anos as taxas longas de hoje podem não existir mais.</p><p><b>Ganha quando:</b> os juros ficam altos ou sobem (cenário de estresse).</p>`},
  {id:'escada',e:'🪜',n:'Escada de prazos',d:[4,2,3,3],r:'Selic para os próximos 12 a 18 meses e um título vencendo quando cada gasto chega.',
    h:`<p><b>Como seria:</b> Selic cobre o ano em curso e o seguinte; o gasto de 2029 pode ir para o Tesouro Prefixado 2029 (cerca de ${rdP(RD.pre)} em ${RD.dataT}), ou para CDB com vencimento na data.</p><p><b>Por que faz sentido:</b> trava parte da taxa sem precisar vender antes do prazo, então o sobe e desce não vira perda.</p><p><b>Risco:</b> prefixado perde para a Selic se os juros subirem; se precisar antes, pode resgatar menos do que esperava.</p><p><b>IR:</b> LCI e LCA novas passaram a pagar 5% em 2027; Tesouro e CDB seguem de 22,5% a 15%.</p>`},
  {id:'trava',e:'🔒',n:'Travar um pedaço no IPCA+',d:[2,4,5,5],r:'Só o dinheiro que não será usado antes do vencimento (ex.: IPCA+ 2032).',
    h:`<p><b>Por que faz sentido:</b> garante cerca de ${rdP(RD.ip)} acima da inflação até o vencimento, mesmo que os juros desabem.</p><p><b>Risco:</b> o preço oscila bastante no caminho. Numa crise, vender antes pode dar prejuízo.</p><p><b>Atenção:</b> o Renda+ já é um IPCA+ longo. Quem tem bastante Renda+ e aumenta IPCA+ concentra no mesmo tipo de risco.</p>`},
  {id:'aos',e:'🐢',n:'Trocar aos poucos',d:[4,2,3,3],r:'Divide a troca em 4 partes ao longo do ano, sem tentar acertar o dia.',
    h:`<p><b>Como seria:</b> uma parte em cada trimestre, olhando o Radar depois das reuniões do Copom. A próxima é em 26 e 27 de janeiro.</p><p><b>Por que faz sentido:</b> ninguém acerta o topo das taxas. Dividindo, você não fica com tudo no pior dia.</p><p><b>Risco:</b> se as taxas só caírem, as últimas parcelas pegam condição pior que a primeira.</p>`},
  {id:'fora',e:'🌎',n:'Uma parte fora do real',d:[4,4,1,3],r:'Dólar como seguro contra crise no Brasil e para viagens.',
    h:`<p><b>Por que faz sentido:</b> numa crise local o dólar costuma subir, o que compensa parte da queda dos títulos. Também casa com gastos de viagem.</p><p><b>Risco:</b> o câmbio oscila muito e a renda fixa lá fora paga bem menos que aqui. Em anos calmos pode perder da Selic com folga.</p><p><b>IR:</b> aplicações no exterior pagam 15% na declaração anual.</p>`}];
const RD_ATR=['Dinheiro à mão','Sobe e desce','Ganha se juro cair','Protege da inflação'];
const rdPontos=(n,ruim)=>`<i class="rd-pts ${ruim?'r':''}">${[1,2,3,4,5].map(i=>`<i class="${i<=n?'on':''}"></i>`).join('')}</i>`;
function telaRadar(){
  const C=rdCarteira(), F=rdForcas(), soma=l=>F.filter(f=>f[0]===l).reduce((s,f)=>s+f[1],0), fs=soma('s'), ft=soma('t');
  const real=((1+RD.selic/100)/(1+RD.ipca/100)-1)*100;
  const rp=(C.por.renda||0)/C.t, mes=apBase().custo[2027], cobre=mes>0?Math.round((C.por.pos||0)/mes):0;
  const vv=C.vence.reduce((s,o)=>s+o.v,0), st=apStatus(apSim(apCfg(),apBase()));
  const sims=[['selic','Tesouro Selic'],['pre','Prefixado 2029'],['ip','IPCA+ 2032']].map(([k,n])=>({n,...rdSim(k,rdSc,rdH)})), maior=Math.max(...sims.map(s=>s.v)), menor=1e5;
  // média da Selic até cada data pela previsão do Focus (2030 repete a tendência)
  const deg=[RD.selic,RD.focus[2027],RD.focus[2028],RD.focus[2029],RD.focus[2029]-.25], anoM=[0,1,2,3].map(i=>(deg[i]+deg[i+1])/2), md=n=>anoM.slice(0,n).reduce((a,b)=>a+b,0)/n, prev=[md(1),md(2),md(4)];
  const alertas=[
    rp>.25&&['🎢',`Renda+ é ${Math.round(rp*100)}% da carteira`,'renda'],
    vv>0&&['⏰',`${inteiro(vv)} vencem em ${C.ano}`,'vence'],
    ['🛟',`Selic/CDI cobre ${cobre} meses de despesas mínimas`,'reserva'],
    ['🏛️',`${Math.round(C.gov/C.t*100)}% em títulos do governo`,'gov'],
    ['🎯',`Aposentadoria: ${st[1]}`,'plano']].filter(Boolean);
  const queda=RD.selic-RD.focus[2029], peso=rp+(C.por.ipca||0)/C.t;
  const RD_R=[
    ['🏛️','Contas públicas',rdDivForca(),`<p>${rdDivida()}</p><p><b>Se piorar:</b> juros e dólar sobem, e o preço de IPCA+, prefixado e Renda+ cai. A Selic acompanha a alta.</p><p class="m">Força: 5 a partir de 85% do PIB, 4 a partir de 75%.</p>`,'fiscal'],
    ['🎢','Preço dos seus títulos oscilar',peso>.5?5:peso>.25?4:peso>.1?2:1,`<p>IPCA+ e Renda+ somam ${Math.round(peso*100)}% da carteira. Eles sobem e descem todo dia.</p><p>Só vira perda se vender antes do vencimento. Veja a simulação em "Sua carteira hoje".</p>`,'precos'],
    ['📉','Juros caírem e a renda encolher',queda>=3?4:queda>=1.5?3:2,`<p>A previsão é de Selic em ${rdP(RD.focus[2029])} em 2029. Quem está só em Selic/CDI passa a receber menos, e o que vencer será reaplicado a taxas menores.</p>`,'juros'],
    ['🔥','Inflação',RD.ipca>=5?4:RD.ipca>=4?3:2,`<p>Expectativa de ${rdP(RD.ipca)} em ${RD.ipcaAno}${RD.ipca>3?', acima':''} da meta de 3%. Nos 12 meses até ${RD.ipca12.ref}: ${rdP(RD.ipca12.v)}.</p><p><b>Protege:</b> IPCA+ e Renda+. <b>Sofre:</b> prefixado.</p>`,'inflacao'],
    ['🌎','Exterior e câmbio',rdCamForca(),`<p>Dólar a ${brl(RD.cam.v)} em ${RD.cam.data}: ${rdVar(RD.cam.d30)} em 30 dias e ${rdVar(RD.cam.d365)} em 12 meses.</p><p>Guerras, juros nos EUA e crises lá fora costumam subir o dólar e as taxas daqui de uma vez.</p><p class="m">A força mede o quanto o dólar andou.</p>`,'exterior'],
    ['🧾','Mudança de imposto',2,'<p>Desde 1º/1/2027, LCI, LCA, CRI e CRA novos pagam 5% de IR. Os antigos seguem isentos até o vencimento.</p><p>Regras podem mudar de novo.</p>','imposto']];
  $('#iv').innerHTML=`<div class="rd">
  <div class="card rd-atu"><b>🕒 ${RD.em?'Atualizado em '+quando(RD.em):'Dados guardados de '+RD.data}</b><div class="m">Focus de ${rdIso(RD.focusData)||RD.data} · Tesouro de ${RD.dataT} · juros do mercado (${RD.juros.fonte}) de ${RD.juros.data} · dólar de ${RD.cam.data} · dívida de ${RD.div.ref}.<br>Toque num risco para ver as notícias. ${RD.an?'Análise escrita pelo Claude em '+rdAnEm()+'.':'Cenários e caminhos são hipóteses fixas.'}</div></div>
  ${rdAnaliseCard()}
  ${rdAltCard()}
  <div class="card"><div class="rd-t"><b>Termômetro</b><small>${RD.vivo?'Selic e Focus em dia · Tesouro de '+RD.dataT.slice(0,5):'dados de '+RD.data}</small></div><div class="rd-gs">
    ${rdGauge(real/10,rdP(real,1),'Ganho real da Selic','real',true)}${rdGauge((RD.ip-RD.min)/(RD.max-RD.min),rdP(RD.ip),'IPCA+ vs. história','hist',true)}
    ${rdGauge((RD.selic-RD.focus[2029])/6,'−'+(RD.selic-RD.focus[2029]).toLocaleString('pt-BR'),'Queda prevista da Selic','queda')}${rdGauge((RD.div.v-50)/43,RD.div.v>=75?'Alto':RD.div.v>=65?'Médio':'Baixo','Risco nas contas públicas','fiscal')}</div><div class="rd-legc"><span><i style="background:#17744b"></i>bom para o seu dinheiro</span><span><i style="background:#d6a93b"></i>no meio</span><span><i style="background:#c0392b"></i>ruim</span></div></div>
  <div class="card"><div class="rd-t"><b>Cabo de força</b><small>toque para ver o porquê</small></div>
    <div class="rd-cabo"><span>🛟 Ficar na Selic</span><span>Travar taxa 🔒</span></div>
    <button type="button" class="rd-corda" data-rad="cabo"><i style="width:${fs/(fs+ft)*100}%"></i><b style="left:${fs/(fs+ft)*100}%">🪢</b></button>
    <div class="rd-lados">${['s','t'].map(l=>`<div class="${l}">${F.map((f,i)=>f[0]===l?`<button type="button" data-rad="f${i}">${f[2]}<em>${'●'.repeat(f[1])}</em></button>`:'').join('')}</div>`).join('')}</div>
    <div class="rd-v">${Math.abs(fs-ft)<=1?'⚖️ Disputa equilibrada: os sinais não apontam um lado claro.':fs>ft?'Hoje os sinais puxam um pouco mais para a Selic.':'Hoje os sinais puxam um pouco mais para travar taxa.'}</div></div>
  <div class="card"><div class="rd-t"><b>Riscos no radar</b><small>mais vermelho = pior</small></div>
    ${RD_R.map((r,i)=>`<button type="button" class="rd-risco" data-rad="r${i}"><span>${r[0]} ${r[1]}</span><i class="rd-forca l${r[2]}">${[1,2,3,4,5].map(n=>`<i class="${n<=r[2]?'on':''}"></i>`).join('')}</i></button>`).join('')}</div>
  <div class="card"><div class="rd-t"><b>Juro médio esperado</b><button type="button" class="rd-q" data-rad="di">detalhes</button></div>
    ${RD.di.map(([r,v],i)=>`<div class="rd-par"><small>até o ${r}</small><div><i style="width:${v/15*100}%"></i><span>Mercado ${rdP(v,1)}</span></div><div class="e"><i style="width:${prev[i]/15*100}%"></i><span>Economistas ≈ ${rdP(prev[i],1)}</span></div></div>`).join('')}</div>
  <div class="card"><div class="rd-t"><b>Corrida de R$ 100 mil</b><button type="button" class="rd-q" data-rad="sim">detalhes</button></div>
    <div class="pills seg">${Object.entries(RD_SC).map(([k,c])=>`<button type="button" data-rsc="${k}" class="${rdSc===k?'on':''}">${c.e} ${c.n}</button>`).join('')}</div>
    <div class="pills seg">${[1,2,3,5].map(h=>`<button type="button" data-rh="${h}" class="${rdH===h?'on':''}">${h} ano${h>1?'s':''}</button>`).join('')}</div>
    ${sims.map(s=>`<div class="rd-bar ${s.v===maior?'top':''}"><small>${s.v===maior?'🏆 ':''}${s.n}</small><div><i style="width:${Math.max(6,(s.v-menor)/(maior-menor||1)*100)}%"></i></div><b>${inteiro(s.v)}</b><em>${s.real>=0?'+':'−'}${rdP(Math.abs(s.real*100),1)}/ano acima da inflação</em></div>`).join('')}</div>
  <div class="card"><div class="rd-t"><b>Sua carteira hoje</b></div>
    <div class="rd-pilha">${Object.entries(C.por).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<i style="width:${v/C.t*100}%;background:${RD_CL[c][1]}"></i>`).join('')}</div>
    <div class="rd-leg">${Object.entries(C.por).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<span><i style="background:${RD_CL[c][1]}"></i>${RD_CL[c][0]} <b>${v/C.t<.01?'<1':Math.round(v/C.t*100)}%</b></span>`).join('')}</div>
    ${alertas.map(([e,t,k])=>`<button type="button" class="rd-al" data-rad="${k}"><span>${e}</span>${esc(t)}<em>›</em></button>`).join('')}</div>
  <div class="card"><div class="rd-t"><b>Caminhos possíveis</b><small>toque para os detalhes</small></div>
    ${RD_CAM.map(c=>`<button type="button" class="rd-cam" data-rad="c-${c.id}"><span class="rd-e">${c.e}</span><span><b>${c.n}</b><small>${rdAn('caminhos',c.id,'resumo')?rdTx(rdAn('caminhos',c.id,'resumo')):c.r}</small></span><span class="rd-atr">${RD_ATR.map((a,i)=>`<span>${a}${rdPontos(c.d[i],i===1)}</span>`).join('')}</span></button>`).join('')}</div>
  <div class="m">Análise com dados públicos para você decidir. Não é recomendação de investimento, e cenários não são garantia. Taxas dos títulos: ${RD.dataT}; juros do mercado: ${RD.juros.data}.</div></div>`;
  const q=s=>$('#iv').querySelectorAll(s);
  q('[data-rsc]').forEach(b=>b.onclick=e=>{e.stopPropagation();rdSc=b.dataset.rsc;telaRadar()});
  q('[data-rh]').forEach(b=>b.onclick=e=>{e.stopPropagation();rdH=+b.dataset.rh;telaRadar()});
  q('[data-rad]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.rad, p=(t,h)=>rdDetalhe(t,h);
    if(/^a\d$/.test(k)){const x=rdAlternativas()[+k.slice(1)];return p(x.e+' '+x.n,x.d)}
    if(/^r\d$/.test(k)){const r=RD_R[+k.slice(1)];return p(r[0]+' '+r[1],r[3]+(rdAn('riscos',r[4])?`<p><b>Leitura de ${rdAnEm()}:</b> ${rdTx(rdAn('riscos',r[4]))}</p>`:'')+rdNot(r[4]))}
    if(k[0]==='f'&&k.length<4){const f=F[+k.slice(1)];return p(f[2],`<p>${f[3]}</p><p>Puxa para: <b>${f[0]==='s'?'ficar na Selic':'travar taxa'}</b> · força ${f[1]} de 3.</p>${f[4]?rdNot(f[4]):''}`)}
    if(k.startsWith('c-')){const c=RD_CAM.find(x=>x.id===k.slice(2));return p(c.e+' '+c.n,rdCaminho(c))}
    if(k==='an')return p('🧠 Leitura de '+rdAnEm(),rdAnaliseDet())
    const D={
      real:['Ganho real da Selic',`<p>${F[0][3]}</p><p>É antes do IR. A escala do ponteiro vai de 0 a 10%.</p>`],
      hist:['IPCA+ vs. história',`<p>${F[3][3]}</p><p>O ponteiro mostra onde a taxa de hoje está entre a mínima e a máxima.</p>`],
      queda:['Queda prevista da Selic',`<p>${F[4][3]}</p><p>Previsões de juros erram com frequência. Use como direção, não como promessa.</p><p>A cor olha para quem está na Selic, porque a renda diminui. Para quem trava a taxa antes, a queda joga a favor.</p>`],
      fiscal:['Risco nas contas públicas',`<p>${F[2][3]}</p><p>"Alto" é a partir de 75% do PIB. É um corte meu, não um índice oficial.</p>${rdNot('fiscal')}`],
      cabo:['Cabo de força',`<p>Cada sinal de mercado puxa para um lado, com força de 1 a 3. O nó mostra o resultado: ${fs} contra ${ft}.</p><p>A força muda conforme os números (ex.: ganho real da Selic, tamanho da queda prevista). Os pesos são um critério meu. O cabo olha só o mercado; o que vale para a sua carteira está nos alertas logo abaixo.</p>`],
      di:['Mercado x economistas',`<p><b>Mercado</b>: curva de juros (${RD.juros.fonte}, ${RD.juros.data}), a taxa média que investidores aceitam hoje até cada data.</p><p><b>Economistas</b>: média aproximada que calculei a partir da Selic prevista no Focus. Ele vai até 2029; para 2030 supus a continuação da queda.</p><p>Quando o mercado está acima, travar paga mais do que seria esperado. A diferença é o preço do risco.</p>`],
      sim:['Como calculei a corrida',`<p>Valor líquido de IR e custódia, para R$ 100 mil aplicados hoje. Prefixado 2029 a ${rdP(RD.pre)}, IPCA+ 2032 a IPCA + ${rdP(RD.ip)}.</p><p>Se o prazo escolhido é menor que o do título, considero a venda pelo preço de mercado daquele cenário. Por isso o IPCA+ pode perder no estresse.</p>${Object.entries(RD_SC).map(([k,c])=>`<p><b>${c.e} ${c.n}:</b> ${rdAn('cenarios',k)?rdTx(rdAn('cenarios',k)):c.t}</p>`).join('')}`],
      renda:['🎢 Peso do Renda+',`<p>Estimativa sobre o saldo atual de ${inteiro(C.por.renda||0)}, como se fosse todo Renda+ 2030:</p><p>Se a taxa <b>subir 1 ponto</b>: cerca de <b class="neg">${inteiro((C.por.renda||0)*rdRendaVar(.01))}</b></p><p>Se a taxa <b>cair 1 ponto</b>: cerca de <b class="pos">+${inteiro((C.por.renda||0)*rdRendaVar(-.01))}</b></p><p>Só vira dinheiro se você vender antes. Levando até o fim, vale a taxa contratada e a renda mensal. O risco é precisar desse valor antes de 2030.</p>`],
      vence:[`⏰ Vencem em ${C.ano}`,`${C.vence.map(o=>`<p class="rd-lp"><span>${o.x.venc.split('-').reverse().join('/')} · ${esc(o.x.nome)} <small>${esc(o.x.inst)}</small></span><b>${inteiro(o.v)}</b></p>`).join('')}<p>Cada vencimento é um momento natural para escolher um caminho sem pagar para sair de outra aplicação. Alguns podem render mais que o Tesouro Selic até lá.</p>`],
      reserva:['🛟 Dinheiro à mão',`<p>Selic/CDI: ${inteiro(C.por.pos||0)}. Despesas mínimas de 2027: cerca de ${inteiro(mes)} por mês.</p><p>Inclui aplicações com data de vencimento, que nem sempre permitem resgate antes. Confira a liquidez de cada CDB.</p>`],
      gov:['🏛️ Governo como devedor',`<p>${inteiro(C.gov)} estão em títulos do Tesouro. Ele é considerado o menor risco de crédito do país e não tem a cobertura do FGC porque é o próprio governo.</p><p>Trocar de Selic para IPCA+ muda o risco de preço, não muda quem deve.</p>`],
      plano:['🎯 Plano de aposentadoria',`<p>${esc(st[1])}, segundo as premissas que estão na tela Aposentadoria.</p><p>Antes de travar um valor, vale conferir ali se ele não faz falta antes do vencimento.</p>`]};
    p(...D[k])});
  rdAtualiza();
}
// Selic, inflação esperada e projeções vêm do Banco Central quando a aba abre; se falhar, ficam os valores guardados
async function rdAtualiza(){
  const hoje=new Date().toDateString(); if(rdBuscou===hoje)return; rdBuscou=hoje;
  let mudou=false;
  const j=async u=>{const r=await fetch(u,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw 0;return r.json()};
  const focus=async(ind,ano)=>{const d=await j(`https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?$top=1&$orderby=Data%20desc&$format=json&$select=Mediana,Data&$filter=Indicador%20eq%20'${ind}'%20and%20DataReferencia%20eq%20'${ano}'%20and%20baseCalculo%20eq%200`);const v=+d.value[0].Mediana;if(!(v>0))throw 0;if(d.value[0].Data>(RD.focusData||''))RD.focusData=d.value[0].Data;return v};
  try{
    const m=await j(MERCADO+'?d='+Date.now()), t=m.tesouro||{}, f=m.focus||{};
    for(const [k,c] of [['pre','pre2029'],['ip','ipca2032'],['sem','sem2037']])if(t[c]>0){RD[k]=t[c];mudou=true}
    if(mudou&&t.data)RD.dataT=t.data;
    if(m.selic?.v>0&&f.ipca>0){Object.assign(RD,{selic:m.selic.v,ipca:f.ipca,vivo:true});RD.focus={2027:f[2027],2028:f[2028],2029:f[2029]};RD.focusData=f.data;mudou=true}
    if(mudou&&m.gerado)RD.em=Math.max(RD.em||0,Date.parse(m.gerado)||0);
  }catch{}
  try{
    const d=await j(RADAR+'?d='+Date.now()), c=d.juros;
    if(c?.['2027']>0&&c['2028']>0&&c['2030']>0){RD.di=[['fim de 2027',c['2027']],['fim de 2028',c['2028']],['fim de 2030',c['2030']]];RD.juros={data:c.data,fonte:c.fonte};mudou=true}
    if(d.divida?.v>0){RD.div=d.divida;mudou=true}
    if(d.divida_focus?.v>0)RD.divF=d.divida_focus;
    if(d.cambio?.v>0)RD.cam=d.cambio;
    if(d.ipca12?.v!==undefined)RD.ipca12=d.ipca12;
    if(d.noticias)RD.not=d.noticias;
    if(d.gerado)RD.em=Math.max(RD.em||0,Date.parse(d.gerado)||0);
  }catch{}
  try{
    const a=await j(ANALISE+'?d='+Date.now());
    if(/^\d{4}-\d\d-\d\d$/.test(a?.data)&&typeof a.resumo==='string'){RD.an=a;mudou=true}
  }catch{}
  try{
    const y=2027; // as projeções mostradas são destes anos
    const [s,ip,a,b,c]=await Promise.all([j('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json').then(d=>+d[0].valor),focus('IPCA',y),focus('Selic',y),focus('Selic',y+1),focus('Selic',y+2)]);
    if(!(s>0))throw 0;
    Object.assign(RD,{selic:s,ipca:ip,ipcaAno:String(y),vivo:true}); RD.focus={2027:a,2028:b,2029:c}; RD.em=Date.now(); mudou=true;
  }catch{}
  if(!mudou){rdBuscou='';return}
  rdCenarios();
  if(view==='invest'&&invAba==='radar'&&!dlg.open)telaRadar();
}
// os cenários acompanham os números do dia
function rdCenarios(){
  const f=RD.focus, deg=[RD.selic,f[2027],f[2028],f[2029],f[2029]-.25], m=[0,1,2,3].map(i=>(deg[i]+deg[i+1])/2), n=v=>v.toLocaleString('pt-BR');
  RD_SC.queda.s=[...m,m[3]-.25]; RD_SC.queda.t=`O que o mercado de economistas (Focus) espera: Selic perto de ${n(f[2029])}% em 2029 e inflação voltando para 4%.`;
  Object.assign(RD_SC.parado,{s:Array(5).fill(RD.selic),pre:RD.pre,ip:RD.ip,t:`Hipótese minha: Selic parada em ${n(RD.selic)}% e inflação ao redor de 5%.`});
}
function vencimentos(){
  const k=ultimoFechado(), l=ativos().filter(x=>x.venc&&saldoEm(x,k));
  if(!l.length){$('#iv').innerHTML='<div class="card">Nenhuma aplicação com vencimento.</div>';return}
  const anos_=[...new Set(l.map(x=>x.venc.slice(0,4)))].sort();
  const de=(a_,m)=>l.filter(x=>(!a_||x.venc.startsWith(a_))&&(!m||+x.venc.slice(5,7)===m));
  const soma=v=>v.reduce((s,x)=>s+saldoEm(x,k),0);
  const cel=(a_,m,cls='')=>{const v=soma(de(a_,m));return `<td class="${cls}" ${v?`data-vc="${a_}|${m}"`:''}>${v?nk(v):'–'}</td>`};
  $('#iv').innerHTML=`<div class="card"><div class="m">Saldo atual (${rotMes(k)}) do que vence em cada mês, sem rendimento futuro. Toque em um valor para ver as aplicações.</div><div class="rola"><table class="ev mtz"><tr><th>Mês</th>${anos_.map(y=>`<th>${y}</th>`).join('')}<th>Total</th></tr>${MES.map((n,i)=>`<tr><th>${n.slice(0,3)}</th>${anos_.map(y=>cel(y,i+1)).join('')}${cel('',i+1,'tt')}</tr>`).join('')}<tr class="tt"><th>Total</th>${anos_.map(y=>cel(y,0)).join('')}${cel('',0)}</tr></table></div><div class="m">Arraste para o lado para ver os outros anos.</div></div>`;
  $('#iv').querySelectorAll('[data-vc]').forEach(c=>c.onclick=e=>{e.stopPropagation();const[y,m]=c.dataset.vc.split('|'), v=de(y,+m).sort((p,q)=>p.venc.localeCompare(q.venc));
    const tit=(+m?MES[+m-1]:'')+(+m&&y?' de ':'')+y||'Todos os vencimentos';
    dlg.innerHTML=`<div class="topo"><h2>${tit}</h2><button type="button" data-no>✕</button></div><div class="inv">${v.map(x=>`<div class="lp"><span>${esc(x.nome)}<br><small class="m">${esc(x.inst)} · ${x.venc.split('-').reverse().join('/')}</small></span><b>${inteiro(saldoEm(x,k))}</b></div>`).join('')}<div class="lp"><span><b>Total</b></span><b>${inteiro(soma(v))}</b></div></div>`;
    dlg.querySelector('[data-no]').onclick=()=>dlg.close(); if(!dlg.open)dlg.showModal(); dlg.scrollTop=0});
}
function posicao(){
  const k=ultimoFechado(), ant=somaMes(k,-1), t=totalEm(k), ta=totalEm(ant), f=totalEm(k,true);
  const serie=Array.from({length:12},(_,i)=>somaMes(k,i-11)).map(m=>[m,totalEm(m)]).filter(x=>x[0]>=INICIO&&x[1]);
  const vivos=ativos().filter(x=>saldoEm(x,k)), chave=x=>invPor==='inst'?x.inst:x.tipo;
  const grupos=Object.entries(vivos.filter(x=>x.inst!=='FGTS').reduce((o,x)=>((o[chave(x)]??=[]).push(x),o),{})).map(([n,l])=>[n,l,l.reduce((s,x)=>s+saldoEm(x,k),0)]).sort((a,b)=>b[2]-a[2]);
  const fg=vivos.filter(x=>x.inst==='FGTS'); if(fg.length)grupos.push(['FGTS (à parte)',fg,f]);
  const lim=somaMes(ymHoje(),12), venc=vivos.filter(x=>x.venc&&x.venc.slice(0,7)<=lim).sort((a,b)=>a.venc.localeCompare(b.venc));
  const linha=x=>`<div data-at="${x.id}"><span>${esc(x.nome)}<small>${esc(invPor==='inst'?x.tipo:x.inst)}${x.venc?' · vence '+rotMes(x.venc):x.liq?' · '+esc(x.liq):''}</small></span><b>${inteiro(saldoEm(x,k))}</b></div>`;
  $('#iv').innerHTML=`<div class="kpis">${kpi('Total líquido · '+rotMes(k),inteiro(t))}${kpi('No mês',(t>=ta?'+':'−')+inteiro(Math.abs(t-ta)),ta?pct(t/ta-1)+' com aportes':'',t>=ta?'pos':'neg')}${kpi('Com FGTS',inteiro(t+f))}${kpi('Vence em 12 meses',inteiro(venc.reduce((s,x)=>s+saldoEm(x,k),0)),venc.length+' aplicações')}</div>
  <div class="card"><b>Evolução do total líquido</b><div id="gtl"></div><div class="m">Em milhões de reais.</div></div>
  <div class="card inv"><div class="barra"><div class="pills seg">${[['inst','Por corretora'],['tipo','Por tipo']].map(([c,n])=>`<button data-ipor="${c}" class="${invPor===c?'on':''}">${n}</button>`).join('')}</div></div>
  ${grupos.map(([n,l,v])=>`<details><summary><span>${esc(n)}</span><b>${inteiro(v)}</b><i style="width:${Math.min(100,v/t*100)}%"></i><small>${n.startsWith('FGTS')?'':Math.round(v/t*100)+'%'}</small></summary>${l.sort((a,b)=>saldoEm(b,k)-saldoEm(a,k)).map(linha).join('')}</details>`).join('')}</div>
  <div class="card inv"><b>Vencimentos nos próximos 12 meses</b>${venc.length?venc.map(x=>`<div data-at="${x.id}"><span>${esc(x.nome)}<small>${esc(x.inst)} · ${rotMes(x.venc)}</small></span><b>${inteiro(saldoEm(x,k))}</b></div>`).join(''):'<div class="m">Nada vencendo.</div>'}</div>`;
  { // largura toda do card, mantendo a altura que o gráfico teria no limite de 480px
    const c=$('#gtl'), w=c.clientWidth||360, W=Math.round(360*w/Math.min(w,480));
    c.innerHTML=barras(serie.map(x=>x[1]),serie.map(()=>'var(--a)'),serie.map(x=>({t:rotMes(x[0]).slice(0,3)})),v=>(v/1e6).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1}),W).replace('class="graf"','class="graf cheio"'); }
  $('#iv').querySelectorAll('[data-ipor]').forEach(b=>b.onclick=e=>{e.stopPropagation();invPor=b.dataset.ipor;posicao()});
  $('#iv').querySelectorAll('[data-at]').forEach(b=>b.onclick=e=>{e.stopPropagation();detalhe(ativos().find(x=>x.id===b.dataset.at))});
}
let evoN=12, verEnc=false;
// saldo zerado encerra a aplicação; sem retirada informada, o que havia conta como retirada
function setSaldo(x,m,s){ const ant=saldoEm(x,somaMes(m,-1)); x.h[m]=s; x.ap??={}; if(s===0&&ant>0&&!x.ap[m])x.ap[m]=-ant }
const encerrada=x=>{const k=ultimoFechado();return !saldoEm(x,k)&&Object.entries(x.h||{}).some(([m,v])=>m>=INICIO&&v)};
function movimentar(x,tipo){
  const ult=ultimoFechado(), meses=[ult,somaMes(ult,1)], ini=meses.includes(ymHoje())?ymHoje():ult, ret=tipo==='ret';
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${ret?'Retirada':'Aporte'}</h2><button type="button" data-no>✕</button></div><div class="m">${esc(x.nome)} · ${esc(x.inst)}<br>Saldo atual: ${brl(saldoEm(x,ult))}</div>
  <label>Valor</label><input name="v" inputmode="numeric" placeholder="0,00">${ret?'<button type="button" class="link" data-tudo>retirar tudo e encerrar</button>':''}
  <label>Mês</label>${pills('m',meses.map(k=>[k,rotMes(k)]),ini)}<div class="m">O saldo é ajustado junto.</div>
  <div class="acoes"><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'), el=f.elements; f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if(e.target.name==='v')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  const mesSel=()=>f.querySelector('[name=m]:checked').value;
  dlg.querySelector('[data-no]').onclick=e=>{e.stopPropagation();detalhe(x)};
  const tudo=dlg.querySelector('[data-tudo]'); if(tudo)tudo.onclick=e=>{e.stopPropagation();el.v.value=nf(saldoEm(x,mesSel()))};
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const v=el.v.value?num(el.v.value):0, m=mesSel(), atual=saldoEm(x,m);
    if(!(v>0))return avisar('Informe o valor.');
    if(ret&&v>atual+.004)return avisar('A retirada é maior que o saldo ('+brl(atual)+').');
    const antes=JSON.parse(JSON.stringify({h:x.h,ap:x.ap||{},mov:x.mov||{}})), d=ret?-v:v, novo=r2(atual+d);
    // num mês ainda sem saldo, o que havia era só previsão
    const l=x.h[m]===undefined?[]:movsDe(x,m); l.push(d); x.ap??={}; x.h[m]=novo; x.ap[m]=r2(l.reduce((t,n)=>t+n,0)); setMovs(x,m,l); if(!x.ap[m])delete x.ap[m];
    dlg.close();gravarInv();telaInvest();
    aviso(novo===0?x.nome+' encerrada':(ret?'Retirada':'Aporte')+' de '+brl(v)+' registrado',()=>{x.h=antes.h;x.ap=antes.ap;x.mov=antes.mov;gravarInv();telaInvest()})};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// uma linha por mês; variação acima de 15% sem aporte informado fica fora do rendimento
function serieDe(x){
  const ms=Object.keys(x.h||{}).filter(m=>m>=INICIO).sort(), ult=ultimoFechado(), de=evoN?somaMes(ult,-(evoN-1)):'';
  return ms.map((m,i)=>{const s=x.h[m], ant=i?x.h[ms[i-1]]:null, ap=x.ap?.[m]||0; let rd=ant===null?null:r2(s-ant-ap), tx=ant>0?rd/ant:null;
    const duvida=ant!==null&&(ant>0?Math.abs(tx)>.15:Math.abs(rd)>1); if(duvida)tx=null; return{m,s,ap,rd,tx,duvida}}).filter(l=>l.m>=de);
}
const acumulado=l=>{const t=l.filter(x=>x.tx!==null);return t.length?{tx:t.reduce((p,x)=>p*(1+x.tx),1)-1,rd:t.reduce((s,x)=>s+x.rd,0),n:t.length}:null};
// linha do rendimento (sem aportes): o último trecho sobe ou desce junto com o % do mês
const indice=l=>{let v=1;return l.map(y=>({m:y.m,s:v*=1+(y.tx??0)}))};
const ultimoMes=l=>l.length&&l[l.length-1].m===ultimoFechado()?l[l.length-1]:null;
function linhaG(l,W,H,rotulos,sinal=''){
  const v=l.map(x=>x.s), max=Math.max(...v), min=Math.min(...v), px=i=>l.length<2?W/2:4+i*(W-8)/(l.length-1), py=s=>4+(max-s)*(H-(rotulos?22:8))/((max-min)||1);
  return `<svg viewBox="0 0 ${W} ${H}" class="lg ${rotulos?'grande':''} ${sinal}"><polyline points="${l.map((x,i)=>px(i)+','+py(x.s)).join(' ')}"/><circle cx="${px(l.length-1)}" cy="${py(v[v.length-1])}" r="3"/>${rotulos?`<text x="0" y="${H-3}">${rotMes(l[0].m)}</text><text x="${W}" y="${H-3}" style="text-anchor:end">${rotMes(l[l.length-1].m)}</text>`:''}</svg>`;
}
const periodos=()=>dist(INICIO,ultimoFechado())<6?'':`<div class="barra"><div class="pills seg">${[[6,'6 meses'],[12,'12 meses'],[24,'24 meses'],[0,'Tudo']].map(([k,n])=>`<button data-evn="${k}" class="${evoN===k?'on':''}">${n}</button>`).join('')}</div></div>`;
function evolucao(){
  const k=ultimoFechado(); let inst='';
  const enc=ativos().filter(encerrada).length, lista=ativos().filter(x=>saldoEm(x,k)||(verEnc&&encerrada(x))).sort((a,b)=>a.inst.localeCompare(b.inst)||saldoEm(b,k)-saldoEm(a,k));
  $('#iv').innerHTML=periodos()+`<div class="card inv"><div class="m">Rendimento de ${rotMes(k)} sobre o mês anterior, sem contar aportes e retiradas. Toque para ver mês a mês.</div>${lista.map(x=>{const l=serieDe(x), u=ultimoMes(l), tx=u?u.tx:null, cab=x.inst!==inst?`<h4>${esc(inst=x.inst)}</h4>`:'';
    return `${cab}<div class="evo" data-at="${x.id}"><span>${esc(x.nome)}<small>${inteiro(saldoEm(x,k))}${l.some(y=>y.duvida)?' · ⚠ conferir':''}</small></span>${l.length>1?linhaG(indice(l),90,34,false,tx===null?'':tx<0?'baixa':'alta'):'<i></i>'}<b class="${tx===null?'':tx<0?'neg':'pos'}">${tx===null?'—':pct(tx)}</b></div>`}).join('')}</div>${enc?`<button data-enc>${verEnc?'Ocultar':'Mostrar'} encerradas (${enc})</button>`:''}`;
  const be=$('#iv [data-enc]'); if(be)be.onclick=e=>{e.stopPropagation();verEnc=!verEnc;evolucao()};
  $('#iv').querySelectorAll('[data-evn]').forEach(b=>b.onclick=e=>{e.stopPropagation();evoN=+b.dataset.evn;evolucao()});
  $('#iv').querySelectorAll('[data-at]').forEach(b=>b.onclick=e=>{e.stopPropagation();detalhe(ativos().find(x=>x.id===b.dataset.at))});
}
function detalhe(x){
  const l=serieDe(x), u=ultimoMes(l), ac=acumulado(l), media=ac?Math.pow(1+ac.tx,1/ac.n)-1:0;
  dlg.innerHTML=`<div class="topo"><h2>${esc(x.nome)}</h2><button type="button" data-no>✕</button></div><div class="m">${esc(x.inst)} · ${esc(x.tipo)}${x.venc?' · vence '+rotMes(x.venc):''}${encerrada(x)?' · encerrada':''}</div>
  <div class="barra">${ehMulta(x)?'<button type="button" class="pri" data-salt>Alterar saldo</button>':`<button type="button" class="pri" data-mov="ap">+ Aporte</button>${saldoEm(x,ultimoFechado())?'<button type="button" data-mov="ret">− Retirada</button>':''}`}</div>${periodos()}
  <div class="inv">${l.length?`<div class="kpis">${kpi('Saldo',inteiro(l[l.length-1].s))}${u&&u.tx!==null?kpi('Rendeu em '+rotMes(u.m),inteiro(u.rd),pct(u.tx)+' sobre o mês anterior',u.rd<0?'neg':'pos'):''}${ac?kpi('Média ao mês',pct(media)):''}</div>${l.length>1?linhaG(l,340,130,true):''}
  <table class="ev"><tr><th>Mês</th><th>Saldo</th><th>Aporte</th><th>Rendeu</th><th>%</th></tr>${[...l].reverse().map(y=>`<tr data-mm="${y.m}"><td>${rotMes(y.m)}</td><td>${inteiro(y.s).replace('R$','')}</td><td>${y.ap?Math.round(y.ap).toLocaleString('pt-BR'):''}</td><td class="${y.duvida?'':y.rd<0?'neg':'pos'}">${y.duvida?'⚠':y.rd===null?'':Math.round(y.rd).toLocaleString('pt-BR')}</td><td>${y.tx===null?'':pct(y.tx)}</td></tr>`).join('')}</table>
  <div class="m">⚠ variação grande sem aporte informado: fica fora do rendimento. Toque no mês para corrigir.</div>`:'<div class="m">Sem histórico neste período.</div>'}</div>
  ${saldoEm(x,ultimoFechado())||x.apM?`<div class="inv"><h4>Projeção · ${taxaBR(x.tx)}</h4>${['2027-12','2028-12','2030-12'].map(m=>`<div class="lp"><span>${rotMes(m)}</span><b>${inteiro(fimDe(x,m))}</b></div>`).join('')}</div>`:''}
  <div class="acoes"><button type="button" data-ed>Editar aplicação</button><button type="button" data-mam>Ver mês a mês</button></div>`;
  const sa=dlg.querySelector('[data-salt]'); if(sa)sa.onclick=e=>{e.stopPropagation();editaMes(x,ultimoFechado())};
  dlg.querySelector('[data-mam]').onclick=e=>{e.stopPropagation();mesAmes(x)};
  
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('[data-ed]').onclick=e=>{e.stopPropagation();editaAtivo(x)};
  dlg.querySelectorAll('[data-mov]').forEach(b=>b.onclick=e=>{e.stopPropagation();movimentar(x,b.dataset.mov)});
  dlg.querySelectorAll('[data-evn]').forEach(b=>b.onclick=e=>{e.stopPropagation();evoN=+b.dataset.evn;detalhe(x);if(invAba==='evo')evolucao()});
  dlg.querySelectorAll('[data-mm]').forEach(b=>b.onclick=e=>{e.stopPropagation();editaMes(x,b.dataset.mm)});
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
function editaMes(x,m){
  const ap=x.ap?.[m]||0;
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${rotMes(m)}</h2><button type="button" data-no>✕</button></div><div class="m">${esc(x.nome)}</div>
  <label>Saldo no mês</label><input name="s" inputmode="numeric" value="${nf(x.h[m]??saldoEm(x,m))}">${ehMulta(x)?'':`<label>Aporte</label><input name="a" inputmode="numeric" value="${ap>0?nf(ap):''}" placeholder="0,00"><label>Resgate</label><input name="r" inputmode="numeric" value="${ap<0?nf(-ap):''}" placeholder="0,00">`}
  <div class="acoes"><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'), el=f.elements; f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=e=>{e.stopPropagation();detalhe(x)};
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const n=i=>el[i]?.value?num(el[i].value):0, v=ehMulta(x)?ap:r2(n('a')-n('r'));
    x.ap??={}; if(v)x.ap[m]=v; else delete x.ap[m]; setSaldo(x,m,n('s'));
    dlg.close();gravarInv();telaInvest();detalhe(x)};
}
let projAte='2029-12';
const ateOpcoes=()=>Array.from({length:aFrente()+3-2026},(_,i)=>(2027+i)+'-12');
const taxaBR=t=>((t||0)*100).toLocaleString('pt-BR',{maximumFractionDigits:3})+'% a.m.';
const dist=(a,b)=>(+b.slice(0,4)-a.slice(0,4))*12+(b.slice(5,7)-a.slice(5,7));
// aporte previsto do mês: o já lançado; senão o mensal + os programados
const programado=(x,m)=>(x.apM&&(!x.apAte||m<=x.apAte)?x.apM:0)+(x.prog||[]).reduce((s,p)=>s+(p.de<=m&&m<=p.ate?p.v:0),0);
const depFgts=()=>S.fgts?.dep||contaFgts()?.apM||0;
// a multa de 40% cresce com 40% de cada depósito (saques não a reduzem)
const depositoEm=m=>{const t=contaFgts();if(!t)return 0;const l=t.mov?.[m]?.filter(v=>v>0);return l?.length?l.reduce((a,v)=>a+v,0):t.ap?.[m]>=0?t.ap[m]:programado(t,m)?depFgts():0};
const planejado=(x,m)=>x.inst!=='FGTS'?programado(x,m):x===contaFgts()?depFgts():ehMulta(x)?r2(depositoEm(m)*.4):programado(x,m);
const aporteDe=(x,m)=>x.ap?.[m]??planejado(x,m);
const fgtsAuto=x=>x===contaFgts()||ehMulta(x);
const saldoAuto=(x,m,ap=aporteDe(x,m))=>r2(saldoEm(x,somaMes(m,-1))*(1+(x.tx||0))+ap);
// vários aportes e resgates no mesmo mês ficam listados; o total continua em x.ap
const movsDe=(x,m)=>{const l=x.mov?.[m], t=aporteDe(x,m);return l&&Math.abs(l.reduce((a,v)=>a+v,0)-t)<.005?[...l]:t?[t]:[]};
function setMovs(x,m,l){x.mov??={};if(l.length>1)x.mov[m]=l;else delete x.mov[m]}
// saldo(m) = saldo(m-1) × (1 + taxa) + aporte do mês
function projetar(x,fim){
  const k=ultimoFechado(); let s=saldoEm(x,k); const l=[{m:k,s,ap:0,rd:0}];
  for(let i=1;i<=dist(k,fim);i++){const m=somaMes(k,i), rd=s*(x.tx||0), ap=aporteDe(x,m); s+=rd+ap; l.push({m,s,ap,rd})}
  return l;
}
const fimDe=(x,m)=>{const l=projetar(x,m);return l[l.length-1].s};
let projVer='mes';
const naProj=()=>ativos().filter(x=>saldoEm(x,ultimoFechado())||x.apM||x.prog?.length);
const nk=v=>Math.round(v).toLocaleString('pt-BR');
const tabelaMeses=l=>`<table class="ev"><tr><th>Mês</th><th>Aporte</th><th>Rendeu</th><th>Saldo</th></tr>${l.slice(1).map(y=>`<tr class="${y.m.endsWith('-12')?'dez':''}"><td>${rotMes(y.m)}</td><td class="${y.ap<0?'neg':''}">${y.ap?nk(y.ap):''}</td><td>${nk(y.rd)}</td><td class="${y.s<-.5?'neg':''}"><b>${nk(y.s)}</b></td></tr>`).join('')}</table>`;
function telaProj(){
  const k=ultimoFechado(), lista=naProj(), liq=lista.filter(x=>x.inst!=='FGTS'), fg=lista.filter(x=>x.inst==='FGTS');
  const series=liq.map(x=>projetar(x,projAte)), meses=series[0]?.map((y,i)=>({m:y.m,s:series.reduce((t,l)=>t+l[i].s,0),ap:series.reduce((t,l)=>t+l[i].ap,0),rd:series.reduce((t,l)=>t+l[i].rd,0)}))||[];
  const soma_=(l,m)=>l.reduce((s,x)=>s+fimDe(x,m),0), hoje=totalEm(k), fim=meses.length?meses[meses.length-1].s:0, aportes=meses.reduce((s,y)=>s+y.ap,0);
  const anos_=ateOpcoes(); let inst='';
  const porApl=()=>`<div class="card inv"><div class="m">Toque em uma aplicação para ver mês a mês.</div>${[...lista].sort((a,b)=>a.inst.localeCompare(b.inst)||saldoEm(b,k)-saldoEm(a,k)).map(x=>{const cab=x.inst!==inst?`<h4>${esc(inst=x.inst)}</h4>`:'';
    return `${cab}<div data-pr="${x.id}" class="prj"><span>${esc(x.nome)}<small>${taxaBR(x.tx)}${x.apM?' · +'+inteiro(x.apM)+'/mês':''}${x.prog?.length?' · '+x.prog.length+' programado(s)':''}${x.venc&&x.venc.slice(0,7)<projAte?' · ⚠ vence '+rotMes(x.venc):''}</small></span><b>${inteiro(fimDe(x,projAte))}<small>hoje ${inteiro(saldoEm(x,k))}</small></b></div>`}).join('')}</div>`;
  $('#iv').innerHTML=`<div class="barra"><div class="pills seg">${anos_.map(m=>`<button data-pj="${m}" class="${projAte===m?'on':''}">até ${rotMes(m)}</button>`).join('')}</div></div>
  <div class="kpis">${kpi('Total em '+rotMes(projAte),inteiro(fim),fg.length?'com FGTS '+inteiro(fim+soma_(fg,projAte)):'','pos')}${kpi('Hoje',inteiro(hoje))}${kpi('Rendimento previsto',inteiro(fim-hoje-aportes))}${kpi('Aportes previstos',inteiro(aportes))}</div>
  <button type="button" class="pri" data-prog style="width:100%">+ Programar aporte</button>
  <div class="barra"><div class="pills seg">${[['mes','Total mês a mês'],['apl','Por aplicação'],['prev','Aportes previstos']].map(([c,n])=>`<button data-pv="${c}" class="${projVer===c?'on':''}">${n}</button>`).join('')}</div></div>
  ${projVer==='mes'?`<div class="card">${tabelaMeses(meses)}<div class="m">Sem FGTS. Aplicação que vence segue na mesma taxa.</div></div>`:projVer==='prev'?matrizAp(lista):porApl()}`;
  const clica=(s,f)=>$('#iv').querySelectorAll(s).forEach(b=>b.onclick=e=>{e.stopPropagation();f(b)});
  clica('[data-pj]',b=>{projAte=b.dataset.pj;telaProj()}); clica('[data-pv]',b=>{projVer=b.dataset.pv;telaProj()});
  clica('[data-pr]',b=>mesAmes(ativos().find(x=>x.id===b.dataset.pr))); clica('[data-prog]',()=>programar());
  clica('[data-apx]',b=>editaAtivo(ativos().find(x=>x.id===b.dataset.apx)));
  clica('[data-apc]',b=>{const [id,m]=b.dataset.apc.split('|');editaPrevisto(ativos().find(x=>x.id===id),m)});
}
const aceitaAporte=x=>x.aceita??!(ehMulta(x)||/\b(CDB|LCA|LCI|CRI|CRA|COE|deb[eê]ntures?|private)\b/i.test(x.nome));
// aportes e resgates previstos: uma linha por aplicação, uma coluna por mês
function matrizAp(lista){
  const k=ultimoFechado(), meses=Array.from({length:Math.max(0,dist(k,projAte))},(_,i)=>somaMes(k,i+1));
  const linhas=lista.filter(x=>aceitaAporte(x)||meses.some(m=>aporteDe(x,m)||x.ap?.[m]!==undefined)).sort((a,b)=>(a.inst==='FGTS')-(b.inst==='FGTS')||a.inst.localeCompare(b.inst)||a.nome.localeCompare(b.nome));
  if(!linhas.length)return '<div class="card m">Nenhuma aplicação recebe aportes.</div>';
  const cel=v=>v?`<span class="${v<0?'neg':''}">${nk(v)}</span>`:'<span class="m">–</span>';
  const linha=x=>`<tr><th data-apx="${x.id}">${esc(x.nome)}<small>${esc(x.inst)}</small></th><td><b>${cel(meses.reduce((t,m)=>t+aporteDe(x,m),0))}</b></td>${meses.map(m=>{const manual=x.ap?.[m]!==undefined&&Math.abs(x.ap[m]-planejado(x,m))>.004;
    return `<td ${ehMulta(x)?'':`data-apc="${x.id}|${m}"`} class="${manual?'man':''}">${cel(aporteDe(x,m))}</td>`}).join('')}</tr>`;
  const liq=linhas.filter(x=>x.inst!=='FGTS'), fg=linhas.filter(x=>x.inst==='FGTS'), somaL=m=>liq.reduce((t,x)=>t+aporteDe(x,m),0);
  return `<div class="card"><div class="m">Toque em um valor para mudar. Negativo é resgate; destacado é um valor fixado só para aquele mês. Toque no nome para dizer se a aplicação aceita novos aportes.${fg.some(ehMulta)?' A multa do FGTS é calculada (40% do depósito).':''}</div><div class="matriz apm"><table><tr><th>Aplicação</th><th>Total</th>${meses.map(m=>`<th>${rotMes(m)}</th>`).join('')}</tr>${liq.map(linha).join('')}${liq.length?`<tr class="tot"><th>Total sem FGTS</th><td>${cel(meses.reduce((t,m)=>t+somaL(m),0))}</td>${meses.map(m=>`<td>${cel(somaL(m))}</td>`).join('')}</tr>`:''}${fg.map(linha).join('')}</table></div></div>`;
}
function editaPrevisto(x,m){
  const v=aporteDe(x,m);
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${rotMes(m)}</h2><button type="button" data-no>✕</button></div><div class="m">${esc(x.nome)} · ${esc(x.inst)}</div>
  <label>Tipo</label>${pills('tp',[['ap','Aporte'],['ret','Resgate']],v<0?'ret':'ap')}<label>Valor (zero = nada neste mês)</label><input name="v" inputmode="numeric" value="${v?nf(Math.abs(v)):''}" placeholder="0,00">
  <label>Aplicar em</label>${pills('fq',[['uma','Só este mês'],['mes','Deste mês em diante']],'uma')}
  <label>Até (se for em diante)</label><input name="ate" type="month" min="${m}" value="${projAte}">
  <div class="acoes"><button type="button" data-auto>Voltar ao automático</button><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'), el=f.elements, R=n=>f.querySelector(`[name=${n}]:checked`).value; f.onsubmit=e=>e.preventDefault();
  f.oninput=e=>{if(e.target.name==='v')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=e=>{e.stopPropagation();dlg.close()};
  const aplica=valor=>{const ate=R('fq')==='mes'?el.ate.value:m; if(!ate||ate<m)return avisar('O mês final deve ser igual ou depois de '+rotMes(m)+'.');
    const antes=JSON.parse(JSON.stringify({ap:x.ap||{},mov:x.mov||{}})), q=$('#iv .matriz'), rol=[q?.scrollLeft||0,q?.scrollTop||0,scrollY];
    const volta=()=>{telaProj();const n=$('#iv .matriz');if(n){n.scrollLeft=rol[0];n.scrollTop=rol[1]}scrollTo(0,rol[2])};
    x.ap??={}; for(let k=m;k<=ate;k=somaMes(k,1)){if(valor===null)delete x.ap[k];else x.ap[k]=valor;delete x.mov?.[k]}
    dlg.close();gravarInv();volta();aviso(x.nome+': previsão alterada',()=>{x.ap=antes.ap;x.mov=antes.mov;gravarInv();volta()})};
  dlg.querySelector('[data-auto]').onclick=e=>{e.stopPropagation();aplica(null)};
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const n=el.v.value?num(el.v.value):0;aplica(R('tp')==='ret'&&n?-n:n)};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
function mesAmes(x){
  dlg.innerHTML=`<div class="topo"><h2>${esc(x.nome)}</h2><button type="button" data-no>✕</button></div><div class="m">${esc(x.inst)} · ${taxaBR(x.tx)}${x.apM?' · +'+inteiro(x.apM)+'/mês':''} · projeção até ${rotMes(projAte)}</div>
  <div class="barra"><button type="button" class="pri" data-prog>+ Programar aporte</button><button type="button" data-prem>Taxa e aporte mensal</button></div>
  <div class="inv">${(x.prog||[]).length?'<h4>Programados</h4>'+x.prog.map(p=>`<div class="lp"><span>${p.v<0?'Retirada':'Aporte'} ${brl(Math.abs(p.v))} · ${p.de===p.ate?rotMes(p.de):'todo mês, '+rotMes(p.de)+' a '+rotMes(p.ate)}</span><button type="button" class="link" data-rm="${p.id}">excluir</button></div>`).join(''):''}${tabelaMeses(projetar(x,projAte))}</div>`;
  const clica=(s,f)=>dlg.querySelectorAll(s).forEach(b=>b.onclick=e=>{e.stopPropagation();f(b)});
  clica('[data-no]',()=>dlg.close()); clica('[data-prog]',()=>programar(x)); clica('[data-prem]',()=>premissas(x));
  clica('[data-rm]',b=>{const p=x.prog.find(q=>q.id===b.dataset.rm);for(const k of Object.keys(x.ap||{}))if(k>=p.de&&k<=p.ate&&k>ultimoFechado()){x.ap[k]=r2(x.ap[k]-p.v);delete x.mov?.[k]}x.prog=x.prog.filter(p=>p.id!==b.dataset.rm);dlg.close();gravarInv();telaInvest();mesAmes(x)});
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
function programar(x0){
  const ini=somaMes(ultimoFechado(),1), lista=ativos().filter(x=>!encerrada(x)).sort((a,b)=>a.inst.localeCompare(b.inst)||a.nome.localeCompare(b.nome));
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>Programar</h2><button type="button" data-no>✕</button></div>
  <label>Aplicação</label><select name="x">${lista.map(x=>`<option value="${x.id}" ${x===x0?'selected':''}>${esc(x.inst)} · ${esc(x.nome)}</option>`).join('')}</select>
  <label>Tipo</label>${pills('tp',[['ap','Aporte'],['ret','Retirada']],'ap')}<label>Valor</label><input name="v" inputmode="numeric" placeholder="0,00">
  <label>Frequência</label>${pills('fq',[['uma','Uma vez'],['mes','Todo mês']],'uma')}
  <label>Mês (ou a partir de)</label><input name="de" type="month" min="${ini}" value="${ini}"><label>Até (se for todo mês)</label><input name="ate" type="month" min="${ini}" value="${projAte}">
  <div class="acoes"><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'), el=f.elements, R=n=>f.querySelector(`[name=${n}]:checked`).value; f.onsubmit=e=>e.preventDefault();
  f.oninput=e=>{if(e.target.name==='v')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=e=>{e.stopPropagation();x0?mesAmes(x0):dlg.close()};
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const x=ativos().find(y=>y.id===el.x.value), v=el.v.value?num(el.v.value):0, de=el.de.value, ate=R('fq')==='mes'?el.ate.value:de;
    if(!(v>0))return avisar('Informe o valor.');
    if(!de||de<ini)return avisar('Escolha um mês a partir de '+rotMes(ini)+'.');
    if(!ate||ate<de)return avisar('O mês final deve ser igual ou depois do inicial.');
    const dv=R('tp')==='ret'?-v:v; (x.prog??=[]).push({id:uid(),de,ate,v:dv});
    for(const k of Object.keys(x.ap||{}))if(k>=de&&k<=ate&&k>ultimoFechado()){x.ap[k]=r2(x.ap[k]+dv);delete x.mov?.[k]}
    if(ate>projAte)projAte=ateOpcoes().find(m=>m>=ate)||ateOpcoes().pop();
    dlg.close();gravarInv();telaInvest();mesAmes(x)};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
function premissas(x){
  const br=v=>String(v).replace('.',',');
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>Projeção</h2><button type="button" data-no>✕</button></div><div class="m">${esc(x.nome)} · ${esc(x.inst)}</div>
  <label>Taxa ao mês (%)</label><input name="tx" inputmode="decimal" value="${br(+((x.tx||0)*100).toFixed(4))}">
  <label>Aporte mensal</label><input name="ap" inputmode="numeric" value="${x.apM?nf(x.apM):''}" placeholder="0,00">
  <label>Aportar até (vazio = sem fim)</label><input name="ate" type="month" value="${esc(x.apAte||'')}">
  <div class="acoes"><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'), el=f.elements; f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if(e.target.name==='ap')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const t=num(el.tx.value);
    if(!isFinite(t)||Math.abs(t)>10)return avisar('Informe a taxa ao mês em %, por exemplo 0,9.');
    x.tx=t/100; x.apM=el.ap.value?num(el.ap.value):0; x.apAte=el.ate.value; dlg.close(); gravarInv(); telaInvest()};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
let movAberto={};
function fecharMes(rascunho){
  const ult=ultimoFechado(), meses=[...new Set([somaMes(ult,-1),ult,somaMes(ult,1)])], m=invMes&&meses.includes(invMes)?invMes:(meses.includes(ymHoje())?ymHoje():meses[meses.length-1]), ant=somaMes(m,-1);
  const lista=ativos().filter(x=>saldoEm(x,m)).sort((a,b)=>a.inst.localeCompare(b.inst)||a.nome.localeCompare(b.nome));
  const est={}; for(const x of lista){const r=rascunho?.[x.id];est[x.id]=r||{movs:movsDe(x,m),sd:x.h[m]===undefined?'':nf(x.h[m]),auto:x.h[m]!==undefined,prev:x.h[m]===undefined&&x.ap?.[m]===undefined}}
  let inst='';
  $('#iv').innerHTML=`<div class="barra"><div class="pills seg">${meses.map(k=>`<button data-imes="${k}" class="${m===k?'on':''}">${rotMes(k)}</button>`).join('')}</div></div>
  <div class="card inv"><div class="m">Digite o saldo de hoje de cada aplicação, já com os aportes. Em branco repete o anterior; zero encerra. O FGTS em branco é calculado.</div>${lista.map(x=>{const cab=x.inst!==inst?`<h4>${esc(inst=x.inst)}</h4>`:'', e=est[x.id], multa=ehMulta(x);
    return `${cab}<div class="fecha" data-f="${x.id}"><span>${esc(x.nome)}<small>antes ${nf(saldoEm(x,ant))}</small></span><input class="sd" inputmode="numeric" value="${e.sd}"><small class="rd"></small>${multa?'':`<details ${movAberto[x.id]||e.movs.length?'open':''}><summary>aporte / resgate${e.movs.length>1?' · '+e.movs.length+' lançamentos':''}</summary>${e.movs.map((v,i)=>`<div class="mv"><span>${v<0?'Resgate':'Aporte'}${e.prev&&!i?' <em>previsto</em>':''}</span><b class="${v<0?'neg':'pos'}">${nf(Math.abs(v))}</b><button type="button" data-rm="${i}" aria-label="Remover">✕</button></div>`).join('')}<div class="mvn"><input class="nv" inputmode="numeric" placeholder="0,00"><button type="button" data-add="1">+ Aporte</button><button type="button" data-add="-1">− Resgate</button></div></details>`}</div>`}).join('')}</div>
  <div class="card resumo-f"></div><button class="pri" id="isalva" style="width:100%">Salvar ${rotMes(m)}</button><button id="inovo">+ Aplicação</button>`;
  const linhas=()=>[...$('#iv').querySelectorAll('[data-f]')];
  const ler=d=>{const x=ativos().find(y=>y.id===d.dataset.f), e=est[x.id], q=d.querySelector('.sd').value, a0=saldoEm(x,ant);
    const tf=contaFgts(), dep=tf&&est[tf.id];
    let v=ehMulta(x)?(dep?r2(dep.movs.reduce((t,n)=>t+Math.max(n,0),0)*.4):planejado(x,m)):r2(e.movs.reduce((t,n)=>t+n,0)); const s=q?num(q):undefined; if(s===0&&!v)v=-a0; return{x,s,ap:v,ant:a0,movs:e.movs}};
  const conta=()=>{let rend=0,apt=0,tot=0,feitos=0;const l=linhas();
    l.forEach(d=>{const r=ler(d), auto=fgtsAuto(r.x), calc=auto?saldoAuto(r.x,m,r.ap):Math.abs(r.ap-aporteDe(r.x,m))>.004?r2(r.ant+r.ap):r.ant, at=r.s??calc, rd=r.s===undefined?0:r.s-r.ant-r.ap; if(r.s!==undefined)feitos++;
      d.querySelector('.sd').placeholder=nf(calc);
      d.querySelector('.rd').innerHTML=r.s===undefined?auto?`<span class="m">calculado${r.ap?': depósito '+nf(r.ap):''}</span>`:'':`<span class="${rd<0?'neg':'pos'}">rendeu ${nf(rd)}${r.ant?' ('+pct(rd/r.ant)+')':''}</span>`;
      if(r.x.inst!=='FGTS'){rend+=rd;if(r.s!==undefined)apt+=r.ap;tot+=at}});
    $('#iv .resumo-f').innerHTML=`<div><span>Preenchidas</span><b>${feitos} de ${l.length}</b></div><div><span>Rendimento</span><b class="${rend<0?'neg':'pos'}">${nf(rend)}</b></div><div><span>Aportes − resgates</span><b>${nf(apt)}</b></div><div class="forte"><span>Total líquido</span><b>${nf(tot)}</b></div>`};
  const redesenha=()=>{linhas().forEach(d=>est[d.dataset.f].sd=d.querySelector('.sd').value);const y=scrollY;fecharMes(est);scrollTo(0,y)};
  $('#iv').oninput=e=>{if(e.target.matches('.sd'))est[e.target.closest('[data-f]').dataset.f].auto=false;if(e.target.matches('input'))e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11));conta()};
  // saldo já salvo (não redigitado) acompanha o que se lança ou remove
  const soma=(id,delta)=>{const d=linhas().find(l=>l.dataset.f===id), e=est[id], i=d?.querySelector('.sd'); if(e?.auto&&i?.value)i.value=nf(Math.max(0,r2(num(i.value)+delta)))};
  const mudaMovs=(id,fn)=>{const e=est[id], x=ativos().find(y=>y.id===id), t=()=>e.movs.reduce((a,n)=>a+n,0), dp=()=>e.movs.reduce((a,n)=>a+Math.max(n,0),0), a=t(), b=dp(); fn(e); soma(id,t()-a); if(x===contaFgts()){const mu=contaMulta(); if(mu)soma(mu.id,(dp()-b)*.4)} movAberto[id]=true; redesenha()};
  linhas().forEach(d=>{const id=d.dataset.f, det=d.querySelector('details'); if(!det)return;
    det.ontoggle=()=>movAberto[id]=det.open;
    d.querySelectorAll('[data-rm]').forEach(b=>b.onclick=e=>{e.stopPropagation();const i=+b.dataset.rm;mudaMovs(id,n=>{n.movs.splice(i,1);if(!i)n.prev=false})});
    d.querySelectorAll('[data-add]').forEach(b=>b.onclick=e=>{e.stopPropagation();const c=d.querySelector('.nv'), v=c.value?num(c.value):0; if(!(v>0))return avisar('Informe o valor.');mudaMovs(id,n=>{if(!n.movs.length)n.prev=false;n.movs.push(r2(v*+b.dataset.add))})})});
  $('#iv').querySelectorAll('[data-imes]').forEach(b=>b.onclick=e=>{e.stopPropagation();invMes=b.dataset.imes;fecharMes()});
  $('#isalva').onclick=e=>{e.stopPropagation();
    if(linhas().some(d=>d.querySelector('.nv')?.value))return avisar('Há um valor digitado em aporte/resgate. Toque em + Aporte ou − Resgate, ou apague.');
    let n=0;
    // o FGTS total vem primeiro: a multa depende do depósito dele
    for(const d of linhas().sort((a,b)=>ehMulta(ativos().find(x=>x.id===a.dataset.f))-ehMulta(ativos().find(x=>x.id===b.dataset.f)))){const r=ler(d), x=r.x;
      x.ap??={}; const mudou=Math.abs(r.ap-aporteDe(x,m))>.004;
      if(r.s!==undefined){x.h[m]=r.s;n++} else if(fgtsAuto(x)){x.h[m]=saldoAuto(x,m,r.ap);n++} else if(mudou){x.h[m]=r2(r.ant+r.ap);n++} else {delete x.h[m];continue}
      if(r.ap||planejado(x,m))x.ap[m]=r.ap; else delete x.ap[m];
      if(!ehMulta(x))setMovs(x,m,r.movs);}
    if(n)S.inv.salvos={...S.inv.salvos,[m]:hojeIso()};
    invAba=n?'pos':'mes';movAberto={};gravarInv();telaInvest();aviso(n+' saldo(s) salvos em '+rotMes(m))};
  $('#inovo').onclick=e=>{e.stopPropagation();editaAtivo()};
  conta();
}
function editaAtivo(x){
  const k=ultimoFechado(), lista=c=>[...new Set(ativos().map(y=>y[c]))];
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${x?'Aplicação':'Nova aplicação'}</h2><button type="button" data-no>✕</button></div>
  <label>Nome</label><input name="nome" value="${esc(x?.nome||'')}">
  <label>Corretora</label><input name="inst" list="li" value="${esc(x?.inst||'')}"><datalist id="li">${lista('inst').map(v=>`<option>${esc(v)}</option>`).join('')}</datalist>
  <label>Tipo</label><input name="tipo" list="lt" value="${esc(x?.tipo||'')}"><datalist id="lt">${lista('tipo').map(v=>`<option>${esc(v)}</option>`).join('')}</datalist>
  <label>Vencimento (se houver)</label><input name="venc" type="month" value="${esc((x?.venc||'').slice(0,7))}">
  <label>Saldo em ${rotMes(k)}</label><input name="saldo" inputmode="numeric" value="${x?nf(saldoEm(x,k)):''}" placeholder="0,00">
  <label>Aceita novos aportes?</label>${pills('acp',[['s','Sim'],['n','Não']],x&&!aceitaAporte(x)?'n':'s')}
  <div class="acoes"><button type="button" class="pri">Salvar</button>${x?'<button type="button" data-del>Excluir</button>':''}</div></form>`;
  const f=$('#f'), el=f.elements; f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if(e.target.name==='saldo')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const nome=el.nome.value.trim(), inst=el.inst.value.trim();
    if(!nome||!inst)return avisar('Informe o nome e a corretora.');
    const y=x||{id:uid(),h:{},ap:{},liq:''}; Object.assign(y,{nome,inst,tipo:el.tipo.value.trim()||'Outros',venc:el.venc.value?el.venc.value+'-01':''});
    const acp=f.querySelector('[name=acp]:checked').value==='s'; if(acp!==aceitaAporte(y))y.aceita=acp;
    if(el.saldo.value){const s=num(el.saldo.value);if(s!==saldoEm(y,k))setSaldo(y,k,s)}
    S.inv??={ativos:[]}; if(!x)S.inv.ativos.push(y); dlg.close(); gravarInv(); telaInvest()};
  const del=dlg.querySelector('[data-del]'); if(del)del.onclick=async e=>{e.stopPropagation();dlg.close();
    if(!await confirmar(`Excluir "${x.nome}" e todo o histórico dela?`))return; S.inv.ativos=S.inv.ativos.filter(y=>y!==x); gravarInv(); telaInvest()};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// ---------- salário ----------
let salAno=null;
const sm=v=>Object.values(v).reduce((s,x)=>s+x,0);
const liqSal=m=>sm(m.v)-(m.v.L||0); // tudo que entrou, incluindo o adiantamento quinzenal
const brutoSal=m=>Object.entries(m.v).filter(([c,x])=>c!=='L'&&x>0).reduce((s,[,x])=>s+x,0);
const rotSal=ym=>ym.endsWith('-13')?'13º (2ª parc.)':rotMes(ym);
const gravarSal=()=>gravar([['set','meta/salario',S.sal]]);
function telaSalario(){
  const l=S.sal?.meses||[];
  if(!l.length){main.innerHTML='<div class="card"><b>Salário</b><div class="m">Sem dados.</div></div>';return}
  const anos_=[...new Set(l.map(m=>+m.ym.slice(0,4)))].sort(), opcoes=[...new Set([...anos_,...Array.from({length:aFrente()-anos_[0]+1},(_,i)=>anos_[0]+i).filter(y=>y>=new Date().getFullYear())])].sort(), ano=opcoes.includes(salAno)?salAno:anos_[anos_.length-1];
  const doAno=y=>l.filter(m=>m.ym.startsWith(y+'-')).sort((a,b)=>a.ym.localeCompare(b.ym)), tot=(y,f)=>doAno(y).reduce((s,m)=>s+f(m),0);
  const base=y=>{const v=doAno(y).filter(m=>!m.ym.endsWith('-13')).map(m=>(m.v.B||0)+(m.v.G||0)).sort((a,b)=>a-b);return v.length?v[Math.floor(v.length/2)]:0};
  const meses=doAno(ano), liq=tot(ano,liqSal), ant=tot(ano-1,liqSal), inf=S.sal.informe?.[ano];
  const lg=innerWidth>=760?Math.max(360,Math.round(((main.clientWidth-30)/2-30)*.75)):360;
  const graf=(titulo,f)=>`<div class="card"><b>${titulo}</b><div class="rola">${barras(anos_.map(f),anos_.map(y=>y===ano?'var(--a)':'color-mix(in srgb,var(--a) 45%,var(--c))'),anos_.map(y=>({t:String(y).slice(2),attr:`data-sa="${y}"`})),v=>Math.round(v/1000),lg).replace('class="graf"','class="graf cheio"')}</div><div class="m">Em milhares de reais. Toque no ano.</div></div>`;
  main.innerHTML=`<div class="barra"><select id="sano" aria-label="Ano">${[...opcoes].reverse().map(y=>`<option ${y===ano?'selected':''}>${y}</option>`).join('')}</select><button type="button" class="pri" id="snovo">+ Mês</button></div>
  <div class="kpis">${kpi('Líquido em '+ano,inteiro(liq),ant?pct(liq/ant-1)+' sobre '+(ano-1):'','pos')}${kpi('Média por mês',inteiro(liq/12),'líquido do ano ÷ 12')}${kpi('Salário base',inteiro(base(ano)),base(ano-1)?pct(base(ano)/base(ano-1)-1)+' sobre '+(ano-1):'')}${kpi('IR + INSS',inteiro(-tot(ano,m=>(m.v.I||0)+(m.v.J||0))),'','neg')}</div>
  <div class="card"><table class="ev"><tr><th>Mês</th><th>Proventos</th><th>Descontos</th><th>Líquido</th></tr>${meses.map(m=>`<tr data-sm="${m.id}"><td>${rotSal(m.ym)}</td><td>${nk(brutoSal(m))}</td><td class="neg">${nk(brutoSal(m)-liqSal(m))}</td><td><b>${nk(liqSal(m))}</b></td></tr>`).join('')}<tr class="tot"><td><b>Total</b></td><td><b>${nk(tot(ano,brutoSal))}</b></td><td><b>${nk(tot(ano,brutoSal)-liq)}</b></td><td><b>${nk(liq)}</b></td></tr></table><div class="m">Toque no mês para ver o holerite e editar.</div></div>
  <div class="duo">${graf('Líquido por ano',y=>tot(y,liqSal))}${graf('Salário base por ano',base)}</div>
  ${inf?`<div class="card inv"><b>Informe de rendimentos ${ano}</b><div class="m">Como está na planilha.</div>${[['Rendimentos tributáveis',inf.trib],['Previdência oficial',inf.inss],['IRRF',inf.irrf],['13º líquido',inf.dec]].map(([n,v])=>`<div class="lp"><span>${n}</span><b>${nf(v)}</b></div>`).join('')}</div>`:''}`;
  $('#sano').onchange=e=>{salAno=+e.target.value;telaSalario()};
  main.querySelectorAll('[data-sa]').forEach(g=>g.onclick=e=>{e.stopPropagation();salAno=+g.dataset.sa;telaSalario()});
  main.querySelectorAll('[data-sm]').forEach(g=>g.onclick=e=>{e.stopPropagation();holerite(l.find(m=>m.id===g.dataset.sm))});
  $('#snovo').onclick=e=>{e.stopPropagation();editaSal()};
}
function holerite(m){
  const linhas=Object.entries(m.v).map(([c,v])=>`<div class="lp"><span>${esc(S.sal.campos[c]||c)}</span><b class="${v<0?'neg':''}">${nf(v)}</b></div>`).join('');
  dlg.innerHTML=`<div class="topo"><h2>${rotSal(m.ym)}</h2><button type="button" data-no>✕</button></div><div class="inv">${linhas}<div class="lp"><span><b>Depósito no fim do mês</b></span><b>${nf(sm(m.v))}</b></div>${m.v.L?`<div class="lp"><span>Adiantamento quinzenal</span><b>${nf(-m.v.L)}</b></div>`:''}<div class="lp"><span><b>Líquido total</b></span><b>${nf(liqSal(m))}</b></div></div><div class="acoes"><button type="button" class="pri" data-ed>Editar</button></div>`;
  dlg.querySelector('[data-no]').onclick=()=>dlg.close(); dlg.querySelector('[data-ed]').onclick=e=>{e.stopPropagation();editaSal(m)};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// descontos são gravados com sinal negativo; o sinal vem da coluna
const DESCONTOS='IJKLMNOPQRS';
function editaSal(m){
  const ult=[...S.sal.meses].filter(x=>!x.ym.endsWith('-13')).sort((a,b)=>a.ym.localeCompare(b.ym)).pop();
  const v=m?m.v:Object.fromEntries(Object.entries(ult?.v||{}).filter(([c])=>'BIJKLP'.includes(c)));
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${m?rotSal(m.ym):'Novo mês'}</h2><button type="button" data-no>✕</button></div>
  ${m?'':`<label>Mês</label><input name="ym" type="month" value="${somaMes(ult?.ym||ymHoje(),1)}"><div class="m">Vem preenchido com o último mês.</div>`}
  ${Object.entries(S.sal.campos).map(([c,n])=>`<label>${esc(n)}${DESCONTOS.includes(c)?' (desconto)':''}</label><input data-c="${c}" inputmode="numeric" value="${v[c]?nf(Math.abs(v[c])):''}" placeholder="0,00">`).join('')}
  <div class="acoes"><button type="button" class="pri">Salvar</button>${m?'<button type="button" data-del>Excluir</button>':''}</div></form>`;
  const f=$('#f'); f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if(e.target.dataset.c)e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const ym=m?m.ym:f.elements.ym.value;
    if(!ym)return avisar('Informe o mês.');
    if(!m&&S.sal.meses.some(x=>x.ym===ym))return avisar('Esse mês já existe. Toque nele na lista para editar.');
    const novo={};f.querySelectorAll('[data-c]').forEach(i=>{const c=i.dataset.c,n=i.value?num(i.value):0;if(n)novo[c]=DESCONTOS.includes(c)?-n:(m&&m.v[c]<0?-n:n)});
    if(m)m.v=novo;else S.sal.meses.push({id:uid(),ym,v:novo}); salAno=+ym.slice(0,4); dlg.close();gravarSal();telaSalario()};
  const del=dlg.querySelector('[data-del]'); if(del)del.onclick=async e=>{e.stopPropagation();dlg.close();if(!await confirmar('Excluir '+rotSal(m.ym)+'?'))return;S.sal.meses=S.sal.meses.filter(x=>x!==m);gravarSal();telaSalario()};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// ---------- FGTS (saque-aniversário) ----------
const FAIXAS=[[500,.5,0],[1000,.4,50],[5000,.3,150],[10000,.2,650],[15000,.15,1150],[20000,.1,1900],[Infinity,.05,2900]];
const saqueFgts=s=>{if(s<=0)return 0;const[,al,p]=FAIXAS.find(f=>s<=f[0]);return Math.min(s,r2(s*al+p))};
const fgtsInvest=()=>{const x=ativos().find(a=>a.nome==='FGTS TOTAL');return x?saldoEm(x,ultimoFechado()):0};
const telaFgts=mantemRolagem(desenhaFgts);
function desenhaFgts(){
  sincFgts();
  const c=S.fgts||{taxa:4,dep:0,ini:2027,saldo:null,idade:51}, ini=c.saldo??fgtsInvest(), linhas=[];
  for(let i=0,s=ini;i<40&&s>1;i++){const sq=saqueFgts(s), rd=r2((s-sq)*c.taxa/100); linhas.push({ano:c.ini+i,idade:c.idade+i,s,sq,rd}); s=r2(s-sq+rd+c.dep*12)}
  const tot=linhas.slice(0,10).reduce((a,l)=>a+l.sq,0);
  main.innerHTML=`<div class="kpis">${kpi('Saldo FGTS',inteiro(ini),'o mesmo de Patrimônio')}${kpi('Saque em '+c.ini,inteiro(linhas[0]?.sq||0),inteiro((linhas[0]?.sq||0)/12)+' por mês','pos')}${kpi('Sacado em 10 anos',inteiro(tot))}</div>
  <div class="card"><b>Premissas do saque-aniversário</b><form id="ff" autocomplete="off"><label>Saldo atual do FGTS</label><input name="saldo" inputmode="numeric" value="${nf(ini)}"><label>Saldo para fins rescisórios (base da multa de 40%)</label><input name="base" inputmode="numeric" value="${contaMulta()?nf(r2(saldoEm(contaMulta(),ultimoFechado())/.4)):''}" placeholder="0,00"><label>Rendimento ao ano (%)</label><input name="taxa" inputmode="decimal" value="${String(c.taxa).replace('.',',')}"><label>Depósito mensal da empresa</label><input name="dep" inputmode="numeric" value="${c.dep?nf(c.dep):''}" placeholder="${nf(depFgts())} (usado no Fechar o mês)"></form></div>
  <div class="card"><div class="rola tpt"><table class="ev fx"><tr><th>Ano</th><th>Idade</th><th>Saldo</th><th>Saque</th><th>Por mês</th></tr>${linhas.map(l=>`<tr><td>${l.ano}</td><td>${l.idade}</td><td>${nk(l.s)}</td><td><b>${nk(l.sq)}</b></td><td>${nk(l.sq/12)}</td></tr>`).join('')}</table></div><div class="m">Tabela da Caixa: de 50% até 5% do saldo, mais parcela fixa. Acima de R$ 20 mil: 5% + R$ 2.900.</div></div>`;
  const f=$('#ff'); f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if(e.target.name!=='taxa')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  f.onchange=ev=>{const e=f.elements, t=num(e.taxa.value), campo=ev.target.name, v=ev.target.value?num(ev.target.value):null;
    S.fgts={...c,saldo:null,taxa:isFinite(t)?t:c.taxa,dep:e.dep.value?num(e.dep.value):0};
    if(campo==='saldo'||campo==='base')informaFgts(campo==='saldo'?v:null,campo==='base'?v:null);
    const tt=contaFgts(); if(campo==='dep'&&S.fgts.dep&&tt){tt.apM=S.fgts.dep;for(const k of Object.keys(tt.ap||{}))if(k>ultimoFechado()&&tt.ap[k]>0){delete tt.ap[k];delete tt.mov?.[k]}}
    gravar([['set','meta/invest',S.inv],['set','meta/fgts',S.fgts]]);setTimeout(telaFgts,0)};
}
const contaFgts=()=>ativos().find(a=>a.nome==='FGTS TOTAL'), contaMulta=()=>ativos().find(ehMulta);
function informaFgts(saldo,baseResc){
  const k=ultimoFechado(), c=contaFgts(), m=contaMulta();
  if(saldo!==null&&c)setSaldo(c,k,saldo);
  if(baseResc!==null&&m)setSaldo(m,k,r2(baseResc*.4));
}
// valor que tinha ficado só na aba FGTS passa para a aplicação
function sincFgts(){
  if(S.servidor===false||S.fgts?.saldo==null||!contaFgts())return;
  informaFgts(S.fgts.saldo,null); S.fgts={...S.fgts,saldo:null}; gravar([['set','meta/invest',S.inv],['set','meta/fgts',S.fgts]]);
}
// ---------- viagem ----------
const SIM={USD:'US$',EUR:'€'};
// ---------- salário: racional, férias e tabela do IR ----------
const TAB_IR={faixas:[{ate:2428.80,al:0,ded:0},{ate:2826.65,al:7.5,ded:182.16},{ate:3751.05,al:15,ded:394.16},{ate:4664.68,al:22.5,ded:675.49},{ate:0,al:27.5,ded:908.73}],
  red:{ate:5000,max:312.89,fim:7350,a:978.62,b:0.133145}}; // vigente em 2026 (Leis 15.191 e 15.270/2025)
function racional(){
  // na primeira vez, começa com o último mês de salário já lançado na evolução
  const u=[...(S.sal?.meses||[])].filter(m=>!m.ym.endsWith('-13')&&m.v.B).sort((a,b)=>a.ym.localeCompare(b.ym)).pop()?.v||{};
  const base={bruto:u.B||0,inss:u.I||0,seguro:u.K||0,refeicao:u.Q||0,oesprev:u.R||0,saude:u.N||0,adto:40,fgts:7.992182,cen:[5.13,7,15,2.5],
    acordo:{teto:6646,p1:4.06,p2:3.25},fer:{total:30,dias:18,adto:50},ir:TAB_IR};
  return{...base,...(S.rac||{})};
}
const irFaixa=(ir,b)=>ir.faixas.find(f=>!f.ate||b<=f.ate)||ir.faixas.at(-1);
function calcSal(R,bruto){
  const base=Math.max(0,r2(bruto+R.inss+R.oesprev)), f=irFaixa(R.ir,base), tabela=Math.max(0,r2(base*f.al/100-f.ded)), rd=R.ir.red;
  const red=Math.min(tabela,bruto<=rd.ate?rd.max:bruto<=rd.fim?Math.max(0,r2(rd.a-rd.b*bruto)):0), irrf=-r2(tabela-red)||0;
  const adto=-r2(bruto*R.adto/100)||0, saldo=r2(bruto+R.inss+R.seguro+R.refeicao+adto+R.oesprev+irrf+R.saude), liq=r2(saldo-adto);
  return{bruto,irrf,adto,saldo,liq,fgts:r2(bruto*R.fgts/100),base,faixa:f,tabela,red};
}
const acordoSal=(R,b)=>r2(b+Math.min(b,R.acordo.teto)*R.acordo.p1/100+Math.max(0,b-R.acordo.teto)*R.acordo.p2/100);
function telaRac(){
  const R=racional(), pctBR=v=>String(v).replace('.',',');
  const cols=[calcSal(R,R.bruto),...R.cen.map(p=>calcSal(R,r2(R.bruto*(1+p/100)))),calcSal(R,acordoSal(R,R.bruto))], at=cols[0];
  const inp=(k,v,cls='',din='inputmode="decimal"')=>`<input class="${cls}" data-k="${k}" ${din} value="${v}" aria-label="${k}">`, inpR=(k,v,cls='')=>inp(k,v,cls,'data-din inputmode="numeric"');
  const val=v=>`<td class="${v<-.004?'neg':''}">${Math.abs(v)<.004?'—':nf(v)}</td>`;
  const lin=(nome,f,cls='')=>`<tr class="${cls}"><th>${nome}</th>${cols.map(f).join('')}</tr>`;
  const fixo=(nome,k)=>lin(nome,(c,i)=>i?val(R[k]):`<td>${inpR(k,nf(R[k]))}</td>`);
  const quadro=`<div class="card sal-rac"><b>Racional do salário</b><div class="m">Os campos com borda são editáveis. INSS e demais descontos valem para todos os cenários.</div><div class="matriz calc"><table>
  <tr><th></th><th>Atual</th>${R.cen.map((p,i)=>`<th><span>+${inp('cen.'+i,pctBR(p),'pct')}%</span></th>`).join('')}<th>Acordo</th></tr>
  ${lin('Salário bruto',(c,i)=>i?`<td>${nf(c.bruto)}</td>`:`<td>${inpR('bruto',nf(R.bruto))}</td>`,'forte')}
  ${fixo('INSS','inss')}${lin('IRRF',c=>val(c.irrf))}${fixo('Seguro','seguro')}${fixo('Refeição','refeicao')}${fixo('OESPREV','oesprev')}${fixo('Seguro saúde','saude')}
  ${lin(`Adiantamento (${pctBR(R.adto)}%)`,c=>val(c.adto))}
  ${lin('Saldo no fim do mês',c=>val(c.saldo),'sub_')}
  ${lin('Salário líquido',c=>val(c.liq),'liq')}
  ${lin('Ganho líquido sobre o atual',c=>`<td class="pos">${c===at?'—':'+'+nf(c.liq-at.liq)}</td>`)}
  ${lin('Ganho bruto sobre o atual',c=>`<td>${c===at?'—':'+'+nf(c.bruto-at.bruto)}</td>`)}
  ${lin('FGTS do mês',c=>val(c.fgts))}
  ${lin('Líquido em 12 meses',c=>val(r2(c.liq*12)))}
  </table></div>
  <div class="parametros"><label>Adiantamento %${inp('adto',pctBR(R.adto))}</label><label>FGTS % do bruto${inp('fgts',pctBR(R.fgts))}</label><label>Acordo: até R$${inpR('acordo.teto',nf(R.acordo.teto))}</label><label>reajuste %${inp('acordo.p1',pctBR(R.acordo.p1))}</label><label>acima disso %${inp('acordo.p2',pctBR(R.acordo.p2))}</label></div></div>`;
  const F=R.fer, parte=(v,d)=>r2(v*d/(F.total||30)), dt=(F.total||30)-F.dias;
  const fl=(n,l,b,cls='')=>`<tr class="${cls}"><th>${n}</th><td>${l===null?'—':nf(l)}</td><td>${b===null?'—':nf(b)}</td></tr>`;
  const vl=parte(at.liq,F.dias), vb=parte(R.bruto,F.dias), tl=r2(at.liq-vl), tb=r2(R.bruto-vb), ad=r2(tb*F.adto/100);
  const ferias=`<div class="card"><b>Calculadora de férias</b><div class="parametros"><label>Dias de férias${inp('fer.dias',F.dias)}</label><label>Dias no mês${inp('fer.total',F.total)}</label><label>Adiantamento %${inp('fer.adto',pctBR(F.adto))}</label></div>
  <div class="matriz calc"><table><tr><th></th><th>Líquido</th><th>Bruto</th></tr>
  ${fl(`Férias (${F.dias} dias)`,vl,vb)}${fl('Abono de 1/3',r2(vl/3),r2(vb/3))}${fl('Férias + 1/3',r2(vl*4/3),r2(vb*4/3),'liq')}
  ${fl(`Dias trabalhados (${dt})`,tl,tb)}${fl('Adiantamento',null,ad)}${fl('Saldo no fim do mês',r2(tl-ad),null,'sub_')}
  </table></div><div class="m">Estimativa proporcional ao salário do mês, como na planilha. Não recalcula o IR sobre as férias.</div></div>`;
  let de=0;
  const ir=`<div class="card"><b>Tabela do IR mensal</b><div class="m">Base atual ${brl(at.base)} · alíquota ${pctBR(at.faixa.al)}% · IRRF ${brl(-at.irrf)} · efetiva ${at.bruto?pctBR(r2(-at.irrf/at.bruto*100)):0}% do bruto</div>
  <div class="matriz calc"><table><tr><th>Base de cálculo</th><th>Alíquota %</th><th>Deduzir</th></tr>
  ${R.ir.faixas.map((f,i)=>{const r=f.ate?(i?`${nf(de+.01)} a `:'Até ')+inpR(`ir.faixas.${i}.ate`,nf(f.ate)):`Acima de ${nf(de)}`;de=f.ate||de;return`<tr class="${f===at.faixa?'atual':''}"><th>${r}</th><td>${inp(`ir.faixas.${i}.al`,pctBR(f.al),'pct')}</td><td>${inpR(`ir.faixas.${i}.ded`,nf(f.ded))}</td></tr>`}).join('')}
  </table></div><div class="m">Redução de 2026: até R$ 5.000 de rendimento o imposto cai até R$ 312,89; de R$ 5.000,01 a R$ 7.350 a redução diminui (978,62 − 0,133145 × rendimento); acima disso não há redução.</div>
  <p><button type="button" id="irpad">Restaurar tabela de 2026</button></p></div>`;
  main.innerHTML=`<div class="kpis">${kpi('Salário bruto',inteiro(at.bruto))}${kpi('Líquido no mês',inteiro(at.liq),'adiantamento + saldo','pos')}${kpi('IRRF',inteiro(-at.irrf),'','neg')}${kpi('Adiantamento',inteiro(-at.adto))}${kpi('FGTS',inteiro(at.fgts))}</div>
  <div class="racgrid">${quadro}<div>${ferias}${ir}</div></div>`;
  const salvar=()=>{S.rac=R;gravar([['set','meta/racional',R]]);const k=document.activeElement?.dataset?.k;telaRac();if(k)main.querySelector(`[data-k="${k}"]`)?.focus()};
  main.querySelectorAll('[data-k]').forEach(e=>{e.onfocus=()=>e.select();e.onchange=()=>{const t=e.value.trim().replace(/[R$%\s]/g,''), n=Number(t.includes(',')?t.replace(/\./g,'').replace(',','.'):t);
    if(t===''||!Number.isFinite(n))return telaRac();
    const c=e.dataset.k.split('.'), ult=c.pop(); let o=R; // copia o caminho antes de alterar
    for(const p of c){o[p]=Array.isArray(o[p])?[...o[p]]:{...o[p]};o=o[p]}
    o[ult]=['inss','seguro','refeicao','oesprev','saude'].includes(ult)?-Math.abs(n)||0:n;
    setTimeout(salvar,0)}});
  $('#irpad').onclick=e=>{e.stopPropagation();R.ir=TAB_IR;salvar()};
}
const gravarViagem=()=>gravar([['set','meta/viagem',S.viagem]]);
const doViagem=x=>S.viagem.aplic?S.viagem.aplic.includes(x.id):/viagem/i.test(x.nome+' '+x.tipo);
function telaViagem(){
  const V=S.viagem;
  if(!V){main.innerHTML='<div class="card"><b>Viagem</b><div class="m">Sem dados.</div></div>';return}
  const k=ultimoFechado(), apl=S.inv?ativos().filter(x=>doViagem(x)&&saldoEm(x,k)):[];
  const emInv=apl.reduce((s,x)=>s+saldoEm(x,k),0), emBrl=m=>r2(m.saldo*V.cot[m.moeda]), emMoe=V.moedas.reduce((s,m)=>s+emBrl(m),0);
  const porMoe=c=>V.moedas.filter(m=>m.moeda===c).reduce((s,m)=>r2(s+m.saldo),0);
  const l27=S.lanc.filter(l=>(l.ano||2027)===2027&&l.tipo!=='transf'), soma=(mes,f)=>r2(-l27.filter(l=>l.mes===mes&&f(l)).reduce((s,l)=>s+valorDe(l),0))||0;
  // mês que já virou fica travado no que está na planilha; os outros aceitam uma retirada diferente da prevista
  const vig=mesVigente(); let ac=r2(emInv+emMoe);
  const meses=MES.map((n,i)=>{const m=i+1, g=soma(m,l=>l.cat==='Poupança'&&/viag/i.test(l.desc)), prev=soma(m,l=>l.cat==='Viagens'), travado=m<vig,
    mudou=!travado&&V.ret?.['2027-'+m]!=null, d=mudou?V.ret['2027-'+m]:prev;
    if(!travado)ac=r2(ac+g-d); return{n,m,g,d,prev,travado,mudou,ac:travado?null:ac}});
  const tot=f=>meses.reduce((s,m)=>s+f(m),0), tg=tot(m=>m.g), tr=tot(m=>m.d), neg=meses.find(m=>m.ac<0);
  const pill=m=>`<div class="moe ${m.moeda}"><button type="button" data-moe="${m.id}" title="Entrada, gasto e histórico">${esc(m.nome)} <i>⋯</i></button>
    <label><span>${SIM[m.moeda]}</span><input data-saldo="${m.id}" data-din inputmode="numeric" value="${nf(m.saldo)}" aria-label="Saldo de ${esc(m.nome)}"></label><small>${brl(emBrl(m))}</small></div>`;
  main.innerHTML=`<div class="kpis">${kpi('Reserva de viagem',inteiro(emInv+emMoe),'investimentos + moedas')}${kpi('Em investimentos',inteiro(emInv),apl.length+' aplicações')}${kpi('Em moedas',inteiro(emMoe),'US$ '+nf(porMoe('USD'))+' · € '+nf(porMoe('EUR')))}${kpi('Fim de 2027',inteiro(ac),'aportes '+inteiro(tg)+' · retiradas '+inteiro(tr),ac<0?'neg':'pos')}</div>
  <div class="card"><b>Saldo em moedas</b><div class="m">Edite o valor direto no quadro. Em ⋯ você lança uma entrada ou gasto e vê o histórico.</div>${['USD','EUR'].map(c=>`<h4>${c==='USD'?'Dólar':'Euro'} · ${SIM[c]} ${nf(porMoe(c))}</h4><div class="moedas">${V.moedas.filter(m=>m.moeda===c).map(pill).join('')}</div>`).join('')}
  <form id="fc" class="cot" autocomplete="off"><label>Cotação US$<input name="USD" inputmode="decimal" value="${nf(V.cot.USD)}"></label><label>Cotação €<input name="EUR" inputmode="decimal" value="${nf(V.cot.EUR)}"></label></form><button type="button" class="pri" id="vcot">Atualizar cotações</button><div class="m">${cotTexto(V,V.cotData)}</div></div>
  <div class="card"><b>Investimentos reservados para viagem</b><div class="moedas">${apl.map(x=>`<button type="button" class="aplv" data-via="${x.id}"><span>${esc(x.nome)}</span><b>${inteiro(saldoEm(x,k))}</b><small>${esc(x.inst)} · ${emInv?Math.round(saldoEm(x,k)/emInv*100):0}%</small></button>`).join('')||'<div class="m">Nenhum marcado.</div>'}</div><button type="button" id="vesc">Escolher aplicações</button></div>
  <div class="card"><b>Plano de 2027</b>${neg?`<div class="m neg">⚠ A reserva fica negativa em ${neg.n}.</div>`:''}<table class="ev plano"><tr><th>Mês</th><th>Aporte</th><th>Retirada</th><th>Reserva</th></tr>${meses.map(m=>`<tr class="${m.travado?'travado':''}"><td>${m.n.slice(0,3)}${m.travado?' 🔒':''}</td><td class="pos">${m.g?nf(m.g):'—'}</td><td>${m.travado?(m.d?nf(m.d):'—'):`<input data-ret="${m.m}" class="${m.mudou?'mudou':''}" data-din inputmode="numeric" value="${nf(m.d)}" aria-label="Retirada de ${m.n}" title="${m.mudou?'Previsto na planilha: '+nf(m.prev):'Previsto na planilha'}">`}</td><td class="${m.ac<0?'neg':''}"><b>${m.ac===null?'—':inteiro(m.ac)}</b></td></tr>`).join('')}<tr class="tot"><td>Ano</td><td class="pos">${nf(tg)}</td><td>${nf(tr)}</td><td><b>${inteiro(ac)}</b></td></tr></table>
  <div class="m">Aporte: linhas Poup VIAGEM da planilha. Retirada: gastos da categoria Viagens, que você pode alterar (campo apagado volta ao previsto). Quando o mês vira, ele trava no que está na planilha. A reserva parte do saldo de hoje e não soma rendimento.</div></div>`;
  const lido=e=>{const t=e.value.trim().replace(/[R$US€\s]/g,''), n=Number(t.includes(',')?t.replace(/\./g,'').replace(',','.'):t);return t!==''&&Number.isFinite(n)&&n>=0?r2(n):null};
  const redesenha=(grava=false)=>setTimeout(()=>{const el=document.activeElement, chave=el?.dataset?.ret?`[data-ret="${el.dataset.ret}"]`:el?.dataset?.saldo?`[data-saldo="${el.dataset.saldo}"]`:'';if(grava)gravarViagem();telaViagem();if(chave)main.querySelector(chave)?.focus()},0);
  main.querySelectorAll('[data-saldo],[data-ret]').forEach(e=>e.onfocus=()=>e.select());
  main.querySelectorAll('[data-saldo]').forEach(e=>e.onchange=()=>{const m=V.moedas.find(x=>x.id===e.dataset.saldo), v=lido(e); if(v===null||v===m.saldo)return redesenha();
    const antes=m.saldo, mov={data:new Date().toLocaleDateString('pt-BR').slice(0,5),d:'Ajuste',v:r2(v-antes)}; m.saldo=v;(m.movs??=[]).push(mov);redesenha(true);
    aviso(m.nome+': '+SIM[m.moeda]+' '+nf(v),()=>{m.saldo=antes;m.movs=m.movs.filter(x=>x!==mov);gravarViagem();telaViagem()})});
  main.querySelectorAll('[data-ret]').forEach(e=>e.onchange=()=>{const chave='2027-'+e.dataset.ret, v=lido(e), prev=meses[e.dataset.ret-1].prev, ret={...V.ret};
    if(v===null||v===prev)delete ret[chave];else ret[chave]=v; V.ret=ret;redesenha(true)});
  main.querySelectorAll('[data-moe]').forEach(b=>b.onclick=e=>{e.stopPropagation();movMoeda(V.moedas.find(m=>m.id===b.dataset.moe))});
  main.querySelectorAll('[data-via]').forEach(b=>b.onclick=e=>{e.stopPropagation();detalhe(ativos().find(x=>x.id===b.dataset.via))});
  const f=$('#fc'); f.onsubmit=e=>e.preventDefault(); f.onchange=()=>{for(const c of ['USD','EUR']){const v=num(f.elements[c].value);if(v>0&&v!==V.cot[c]){V.cot[c]=v;delete V.cotData;V.cotEm=new Date().toISOString()}} gravarViagem();telaViagem()};
  $('#vcot').onclick=e=>{e.stopPropagation();atualizarCotacoes(e.currentTarget)};
  $('#vesc').onclick=e=>{e.stopPropagation();escolherViagem()};
}
// séries do Banco Central: 1 = dólar venda, 21619 = euro venda
async function atualizarCotacoes(botao,calado){
  if(botao){botao.disabled=true;botao.textContent='Buscando...'}
  try{
    const [usd,eur]=await Promise.all([1,21619].map(async s=>{
      const r=await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${s}/dados/ultimos/1?formato=json`,{signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw 0; const [d]=await r.json(), v=+d.valor; if(!(v>0))throw 0; return{v,data:d.data}}));
    const antes={...S.viagem.cot}, antesData=S.viagem.cotData, antesPtax=S.viagem.ptax, antesEm=S.viagem.cotEm;
    const cot={USD:r2(usd.v),EUR:r2(eur.v)}, data=usd.data===eur.data?usd.data:'US$ '+usd.data+' · € '+eur.data;
    if(calado&&cot.USD===antes.USD&&cot.EUR===antes.EUR&&data===antesData&&antesPtax===usd.v){
      // mesmo valor: só anota que foi conferido hoje
      if(new Date(antesEm||0).toDateString()!==new Date().toDateString()){S.viagem.cotEm=new Date().toISOString();gravarViagem();if(view==='dolar')telaDolar()}
      return}
    S.viagem.cot=cot; S.viagem.cotData=data; S.viagem.ptax=usd.v; S.viagem.cotEm=new Date().toISOString();
    gravarViagem();if(view==='viagem')telaViagem();if(view==='dolar')telaDolar();
    if(!calado)aviso('US$ '+nf(cot.USD)+' · € '+nf(cot.EUR),()=>{S.viagem.cot=antes;S.viagem.cotData=antesData;if(antesEm)S.viagem.cotEm=antesEm;else delete S.viagem.cotEm;if(antesPtax)S.viagem.ptax=antesPtax;else delete S.viagem.ptax;gravarViagem();view==='dolar'?telaDolar():telaViagem()});
  }catch{if(calado)return; if(botao){botao.disabled=false;botao.textContent='Atualizar cotações'}avisar('Não consegui buscar as cotações agora. Você pode digitar o valor no campo.')}
}
// ---------- dólar nos cartões e pré-pagos ----------
// spread e IOF de partida: valores públicos consultados em 01/01/2027; cada linha pode ser ajustada
const DC_IOF=3.5, DC_IOF_INV=1.1;
const DC_CARTOES=[
  {k:'nubank',re:/nubank/i,s:3.5,i:0,op:[3.5,4],obs:'Considerado o Ultravioleta: spread de 3,5% e IOF devolvido. No Nubank comum é 4% e o IOF de 3,5% é cobrado: ajuste abaixo se for o seu caso.'},
  {k:'btg',re:/btg/i,s:6,i:0,op:[5.5,6],obs:'Fontes citam de 5,5% a 6% de spread. O IOF é devolvido em campanha sem data para acabar.'},
  {k:'latam',re:/latam|ita[uú]/i,s:5.5,i:3.5,op:[4.5,5.5],obs:'Itaú: 5,5% de spread na maioria das fontes (uma cita 4,5% no Black). IOF cobrado.'},
  {k:'mercado',re:/mercado/i,s:0,i:3.5,op:[0],obs:'Mercado Pago anunciou spread zero no cartão em 2025. IOF cobrado.'},
  {k:'nomadcc',re:/nomad/i,s:4,i:3.5,op:[4],obs:'Cartão de crédito Nomad: 4% de spread mais IOF.'}];
const DC_CONTAS=[
  {k:'nomad',re:/nomad/i,s:2,i:3.5,ii:1.1,op:[2,1.9,1.7,1.4,1],obs:'A taxa cai conforme o nível no Nomad Pass: 2% (nível 1) até 1% (nível 5). Escolha o seu.'},
  {k:'wise',re:/wise/i,s:0.78,i:3.5,ii:1.1,op:[0.78],obs:'Tarifa a partir de 0,78%, variando com o valor e a forma de pagamento.'},
  {k:'arq',re:/\barq\b/i,s:0.5,i:0,ii:0,op:[0.5],obs:'Custo total de 0,5% informado pela própria empresa. O saldo é dólar digital (stablecoin), não dólar em conta de banco.'}];
let dcBase=100, dcBuscou='', dcAberto=null;
const dcRate=v=>'R$ '+v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:4});
const dcPct=v=>v.toLocaleString('pt-BR',{maximumFractionDigits:2})+'%';
function dcLinhas(){
  const linhas=[], vistos={};
  for(const m of S.cfg.meios||[]){
    if(!/\bcc\b|cart[aã]o/i.test(m.nome)||/n[aã]o definido/i.test(m.nome))continue;
    const c=DC_CARTOES.find(c=>c.re.test(m.nome))||{k:'outro-'+m.id,s:5,i:3.5,op:[4,5,6],obs:'Não conheço o spread deste cartão: informe abaixo.',nome:m.nome};
    if(vistos[c.k])vistos[c.k].nomes.push(m.nome);else linhas.push(vistos[c.k]={...c,tipo:'crédito',nomes:[m.nome]});
  }
  for(const m of S.viagem.moedas||[]){
    if(m.moeda!=='USD'||/cash|esp[eé]cie|dinheiro/i.test(m.nome))continue;
    const c=DC_CONTAS.find(c=>c.re.test(m.nome));
    if(c&&!vistos['pre'+c.k])linhas.push(vistos['pre'+c.k]={...c,tipo:'pré-pago',nomes:[m.nome]});
  }
  return linhas.map(l=>({...l,...(S.viagem.taxas?.[l.k]||{})}));
}
function telaDolar(){
  const V=S.viagem;
  if(!V){main.innerHTML='<div class="card"><b>Dólar nos cartões</b><div class="m">Sem dados.</div></div>';return}
  const usd=V.ptax&&r2(V.ptax)===V.cot.USD?V.ptax:V.cot.USD;
  const custo=(s,i)=>r2(dcBase*usd*(1+s/100)*(1+i/100));
  const linhas=dcLinhas().map(l=>({...l,total:custo(l.s,l.i)})).sort((a,b)=>a.total-b.total);
  const min=linhas[0]?.total||0, max=linhas.at(-1)?.total||1, base=r2(dcBase*usd);
  const nomeDe=l=>l.nomes.length>1?l.nomes[0].replace(/\s+\S+$/,''):l.nomes[0];
  const linha=l=>`<details class="dc-l ${l.tipo==='crédito'?'':'dc-pre'}" data-dcl="${esc(l.k)}" ${dcAberto===l.k?'open':''}><summary>
    <span class="dc-n"><b>${esc(nomeDe(l))}</b><i>${l.tipo}</i></span><b class="dc-v">${brl(l.total)}</b>
    <span class="dc-bar"><u style="width:${Math.max(4,Math.round((l.total-base)/Math.max(.01,max-base)*100))}%"></u></span>
    <small>US$ 1 = ${dcRate(l.total/dcBase)} · spread ${dcPct(l.s)} · ${l.i?'IOF '+dcPct(l.i):'sem IOF'}</small>
    <small class="dc-d ${l.total===min?'pos':'neg'}">${l.total===min?'mais barato':'+ '+brl(l.total-min)}</small></summary>
    <div class="dc-ed">${l.nomes.length>1?`<div class="m">Vale para: ${l.nomes.map(esc).join(', ')}.</div>`:''}<div class="m">${esc(l.obs)}</div>
    <small>Spread</small><div class="pills seg">${l.op.map(v=>`<button type="button" data-dck="${esc(l.k)}" data-dcs="${v}" class="${v===l.s?'on':''}">${dcPct(v)}</button>`).join('')}<input data-dcv="${esc(l.k)}" inputmode="decimal" value="${String(l.s).replace('.',',')}" aria-label="Spread em %"></div>
    ${l.k==='arq'?'':`<small>IOF</small><div class="pills seg">${[[DC_IOF,'Cobrado 3,5%'],[0,'Devolvido']].map(([v,n])=>`<button type="button" data-dck="${esc(l.k)}" data-dci="${v}" class="${v===l.i?'on':''}">${n}</button>`).join('')}</div>`}</div></details>`;
  const contas=linhas.filter(l=>l.tipo==='pré-pago');
  const saldos=V.moedas.filter(m=>m.moeda==='USD'), totUS=saldos.reduce((s,m)=>r2(s+m.saldo),0);
  const outras=[100,500,1000];
  main.innerHTML=`<div class="card dc-topo"><small>Dólar de referência · PTAX venda</small><b>${dcRate(usd)}</b><div class="m">${cotTexto(V,V.cotData?.split(' · ')[0].replace('US$ ',''))}</div>
    <div class="dc-atu"><button type="button" class="pri" id="dcAtu">Atualizar</button><label>ou digite<input id="dcUsd" inputmode="decimal" value="${String(usd).replace('.',',')}"></label></div></div>
  <div class="card"><b>Quanto custa US$ ${dcBase.toLocaleString('pt-BR')}</b><div class="pills seg">${outras.map(v=>`<button type="button" data-dcb="${v}" class="${v===dcBase?'on':''}">US$ ${v.toLocaleString('pt-BR')}</button>`).join('')}<input id="dcBase" inputmode="numeric" value="${outras.includes(dcBase)?'':dcBase}" placeholder="outro" aria-label="Outro valor em dólar"></div>
    <div class="m">Sem spread nem imposto seriam ${brl(base)}. Do mais barato ao mais caro. A barra mostra quanto vai de spread + IOF; toque numa linha para ajustar. Spreads e IOF pesquisados em 01/01/2027.</div>${linhas.map(linha).join('')||'<div class="m">Nenhum cartão cadastrado.</div>'}
    ${linhas.length>1?`<div class="dc-res">Entre o mais barato e o mais caro: <b>${brl(max-min)}</b> a cada US$ ${dcBase.toLocaleString('pt-BR')}</div>`:''}</div>
  ${contas.length?`<div class="card"><b>Conta corrente × conta investimento</b><div class="m">Quanto custa mandar US$ ${dcBase.toLocaleString('pt-BR')} para cada uma. O cartão gasta o saldo da conta corrente; a de investimento paga IOF menor.</div>
    <table class="ev dc-t"><tr><th>Conta</th><th>Corrente</th><th>Investimento</th></tr>${contas.map(l=>`<tr><td>${esc(nomeDe(l))}</td><td>${nf(l.total)}<small>IOF ${dcPct(l.i)}</small></td><td>${nf(custo(l.s,l.ii))}<small>IOF ${dcPct(l.ii)}</small></td></tr>`).join('')}</table></div>`:''}
  <div class="card"><b>Seu saldo em dólar</b><div class="m">Em reais pela PTAX acima, sem spread.</div><table class="ev dc-t"><tr><th>Onde</th><th>US$</th><th>R$</th></tr>${saldos.map(m=>`<tr><td>${esc(m.nome)}</td><td>${nf(m.saldo)}</td><td>${nf(r2(m.saldo*usd))}</td></tr>`).join('')}<tr class="dc-tot"><td>Total</td><td>${nf(totUS)}</td><td>${nf(r2(totUS*usd))}</td></tr></table><button type="button" data-v="viagem">Editar saldos</button></div>
  <div class="card"><div class="m">Comparação com o mesmo dólar para todos. Na compra real cada empresa usa a cotação dela (as contas em dólar usam o dólar comercial do momento, que pode ser diferente da PTAX). Não considera pontos, milhas ou cashback. Spreads e IOF: informações públicas consultadas em 01/01/2027; confira no app de cada um.</div></div>`;
  const salva=(k,muda)=>{V.taxas={...V.taxas,[k]:{...V.taxas?.[k],...muda}};dcAberto=k;gravarViagem();telaDolar()};
  const pct=t=>{const v=num(String(t).replace('%',''));return Number.isFinite(v)&&v>=0&&v<30?v:null};
  main.querySelectorAll('[data-dcl]').forEach(d=>d.ontoggle=()=>{if(d.open)dcAberto=d.dataset.dcl;else if(dcAberto===d.dataset.dcl)dcAberto=null});
  main.querySelectorAll('[data-dcb]').forEach(b=>b.onclick=e=>{e.stopPropagation();dcBase=+b.dataset.dcb;telaDolar()});
  $('#dcBase').onchange=e=>{const v=Math.round(num(e.target.value));dcBase=v>0?v:100;telaDolar()};
  main.querySelectorAll('[data-dcs]').forEach(b=>b.onclick=e=>{e.stopPropagation();salva(b.dataset.dck,{s:+b.dataset.dcs})});
  main.querySelectorAll('[data-dci]').forEach(b=>b.onclick=e=>{e.stopPropagation();salva(b.dataset.dck,{i:+b.dataset.dci})});
  main.querySelectorAll('[data-dcv]').forEach(i=>i.onchange=()=>{const v=pct(i.value);v===null?telaDolar():salva(i.dataset.dcv,{s:v})});
  $('#dcUsd').onchange=e=>{const v=num(e.target.value);if(v>0){V.cot.USD=r2(v);V.ptax=v;delete V.cotData;V.cotEm=new Date().toISOString();gravarViagem()}telaDolar()};
  $('#dcAtu').onclick=e=>{e.stopPropagation();atualizarCotacoes(e.currentTarget)};
  if(dcBuscou!==new Date().toDateString()){dcBuscou=new Date().toDateString();atualizarCotacoes(null,true)}
}
// ---------- milhas ----------
const MI_PROG={latam:{nome:'LATAM Pass',un:'milhas',cor:'#c8134f'},livelo:{nome:'Livelo',un:'pontos',cor:'#e6007e'},smiles:{nome:'Smiles',un:'milhas',cor:'#f07c1b'}};
const MI_TIPOS=[['compra','Comprei'],['gratis','Ganhei'],['transf','Transferi'],['saida','Usei / venceu']];
let miBonus=null;
const miP=k=>S.mi?.p?.[k]||{};
const miMovs=()=>S.mi?.movs||[];
const miPts=v=>Math.round(v).toLocaleString('pt-BR');
const miInt=v=>parseInt(String(v).replace(/\D/g,''),10)||0;
const miDia=iso=>iso.slice(8,10)+'/'+iso.slice(5,7);
const miDiaAno=iso=>miDia(iso)+'/'+iso.slice(0,4);
const miChega=m=>Math.floor(m.pts*(1+(m.bonus||0)/100));
const miDepois=(m,b)=>!b||m.data>b.data||(m.data===b.data&&m.ts>b.ts);
function miCreditos(desde,ate,dia){
  const r=[];let [a,m]=desde.split('-').map(Number);
  for(let i=0;i<240;i++){
    const iso=a+'-'+String(m).padStart(2,'0')+'-'+String(Math.min(dia,new Date(a,m,0).getDate())).padStart(2,'0');
    if(iso>ate)break; if(iso>desde)r.push(iso); if(++m>12){m=1;a++}
  }
  return r;
}
function miSaldo(k){
  const p=miP(k), b=p.base, c=p.clube||{};
  if(!b)return null;
  const cred=c.pts&&c.dia?miCreditos(b.data,hojeIso(),c.dia):[];
  let s=b.saldo+cred.length*(c.pts||0), movs=0;
  for(const m of miMovs()){
    if(!miDepois(m,b))continue;
    if(m.prog===k){s+=m.tipo==='saida'||m.tipo==='transf'?-m.pts:m.pts;movs++}
    if(m.tipo==='transf'&&m.para===k){s+=miChega(m);movs++}
  }
  return {s,cred:cred.length,movs};
}
// preço do clube: o valor informado ou, se em branco, o que está lançado nas despesas
function miTaxa(k){
  const c=miP(k).clube||{};
  if(!c.pts)return null;
  if(c.valor>0)return c.per==='anual'?{mes:c.valor/12,txt:brl(c.valor)+' por ano'}:{mes:c.valor,txt:brl(c.valor)+' por mês'};
  const h=hojeIso(), a=+h.slice(0,4), mes=+h.slice(5,7), l=S.lanc.filter(x=>x.sub==='Clube de milhas'&&norm(x.desc).includes(k));
  if(!l.length)return null;
  const ano=l.some(x=>anoDe(x)===a)?a:Math.max(...l.map(anoDe)), doAno=l.filter(x=>anoDe(x)===ano), doMes=doAno.filter(x=>x.mes===mes);
  const v=(doMes.length?doMes:doAno.slice(0,1)).reduce((t,x)=>t+Math.abs(x.valor),0);
  return v?{mes:v,txt:brl(v)+' por mês, das suas despesas'}:null;
}
const miClube=k=>{const t=miTaxa(k);return t?t.mes/miP(k).clube.pts*1000:null};
// preço médio: o que entra de graça baixa a média, o que é pago puxa para o preço pago
function miMedia(k,semTransf){
  const p=miP(k), t=miTaxa(k), c=p.clube||{}, h=hojeIso();
  const entra=m=>{ // [pontos, custo] do que entrou no programa
    if(m.tipo==='transf'&&m.para===k){const o=!semTransf&&miMedia(m.prog,true);return o?[miChega(m),m.pts*o.v/1000]:null}
    if(m.prog!==k)return null;
    if(m.tipo==='compra')return m.custo>0?[m.pts,m.custo]:null;
    return m.tipo==='gratis'?[m.pts,0]:null;
  };
  if(p.preco>0){
    // o valor definido vale para o saldo daquele dia; o que entra depois recalcula
    const b=p.precoBase||p.base, ev=[];
    let pts=b?b.saldo:0, custo=pts*p.preco/1000, extras=0;
    if(b){
      if(c.pts&&c.dia&&t)for(const d of miCreditos(b.data,h,c.dia))ev.push({data:d,ts:0,e:[c.pts,t.mes]});
      for(const m of miMovs()){
        if(!miDepois(m,b))continue;
        if(m.prog===k&&(m.tipo==='saida'||m.tipo==='transf'))ev.push({data:m.data,ts:m.ts,sai:m.pts});
        else{const e=entra(m);if(e)ev.push({data:m.data,ts:m.ts,e})}
      }
    }
    for(const x of ev.sort((x,y)=>x.data.localeCompare(y.data)||x.ts-y.ts)){
      if(x.sai){const f=pts>0?Math.max(0,1-x.sai/pts):0;pts*=f;custo*=f}
      else{pts+=x.e[0];custo+=x.e[1];extras++}
    }
    return {v:pts>0?custo/pts*1000:p.preco,manual:true,extras};
  }
  // sem valor definido: tudo que entrou nos últimos 12 meses
  const corte=(+h.slice(0,4)-1)+h.slice(4);
  let custo=t?t.mes*12:0, pts=t?c.pts*12:0, extras=0;
  for(const m of miMovs()){
    if(m.data<=corte)continue;
    const e=entra(m); if(e){pts+=e[0];custo+=e[1];extras++}
  }
  return pts?{v:custo/pts*1000,extras}:null;
}
// compras de pontos que já estão no orçamento e ainda não têm a quantidade informada
// identifica a compra no orçamento: todas as parcelas dão a mesma referência
function miRef(x){
  const [i,n]=(x.parcela||'1/1').split('/').map(Number), dt=/^(\d\d)\/(\d\d)\/(\d{4})$/.exec(x.dia||'');
  let data;
  if(dt)data=dt[3]+'-'+dt[2]+'-'+dt[1];
  else{const t=anoDe(x)*12+x.mes-1-((i||1)-1);data=Math.floor(t/12)+'-'+String(t%12+1).padStart(2,'0')+'-'+String(parseInt(x.dia,10)||1).padStart(2,'0')}
  return {data,n:n||1,ref:norm(x.desc)+'|'+data+'|'+Math.abs(x.valor)+'|'+(n||1)};
}
function miPtsDe(x){
  if(x.sub!=='Compra de pontos')return 0;
  const r=miRef(x).ref; return miMovs().find(m=>m.ref===r)?.pts||0;
}
function miDasDespesas(){
  const h=hojeIso(), corte=(+h.slice(0,4)-1)+h.slice(4), g=new Map(), ja=new Set(miMovs().map(m=>m.ref));
  for(const x of S.lanc){
    if(x.sub!=='Compra de pontos'||!(x.valor<0))continue;
    const {data,n,ref}=miRef(x);
    if(data>h||data<=corte||ja.has(ref))continue;
    g.set(ref,{ref,data,desc:x.desc,n,total:r2(Math.abs(x.valor)*n),prog:Object.keys(MI_PROG).find(k=>norm(x.desc).includes(k))||''});
  }
  return [...g.values()].sort((a,b)=>b.data.localeCompare(a.data));
}
function miInformar(c){
  miDlg('Compra de pontos',`<div class="m">${esc(c.desc)} · ${miDiaAno(c.data)}</div><label>Programa</label>${pills('prog',Object.entries(MI_PROG).map(([k,p])=>[k,p.nome]),c.prog)}
    <label>Quantos pontos vieram (com o bônus)</label><input name="pts" inputmode="numeric">
    <label>Quanto custou no total${c.n>1?' ('+c.n+' parcelas)':''}</label><input name="custo" data-din inputmode="numeric" value="${nf(c.total)}">`,f=>{
    const E=f.elements, k=E.prog.value, pts=miInt(E.pts.value), custo=num(E.custo.value)||0;
    if(!k)return avisar('Escolha o programa.');
    if(!pts)return avisar('Informe quantos pontos vieram.');
    if(!(custo>0))return avisar('Informe quanto custou.');
    // ts 0: compra do mesmo dia do saldo informado já está dentro dele
    miGrava(n=>n.movs.push({id:'mi'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),ts:0,prog:k,tipo:'compra',pts,custo,data:c.data,ref:c.ref,obs:c.desc}),MI_PROG[k].nome+': compra incluída');
  });
}
const miLinhaPreco=(k,rotulo,m)=>`<button type="button" class="mi-r mi-ed" data-mia="preco" data-mik="${k}"><span>${rotulo}</span><b>${m?brl(m.v):'informar'} ✎</b></button>`;
// média dos saldos: cada programa pesa pelo que tem guardado
function miResumo(){
  let valor=0, pts=0, linhas='';
  for(const k in MI_PROG){
    const m=miMedia(k), s=miSaldo(k); if(!m)continue;
    if(s&&s.s>0){valor+=s.s*m.v/1000;pts+=s.s}
    linhas+=miLinhaPreco(k,MI_PROG[k].nome,m);
  }
  if(!linhas)return '';
  const falta=miDasDespesas().length;
  return `<div class="card mi-g">${pts?`<small>Preço médio do milheiro</small><b>${brl(valor/pts*1000)}</b><div class="m">Média dos seus saldos. Toque num programa para ajustar o valor.</div>`:''}${linhas}
    ${pts?`<div class="mi-r"><span>Seus saldos, por esse custo</span><b>≈ ${brl(valor)}</b></div>`:''}
    ${falta?`<div class="m">${falta>1?'Faltam '+falta+' compras':'Falta 1 compra'} do orçamento, logo abaixo.</div>`:''}</div>`;
}
function miPreco(k){
  const p=miP(k), v0=p.preco;
  delete p.preco; const auto=miMedia(k); if(v0)p.preco=v0;
  miDlg(MI_PROG[k].nome,`<label>Valor do milheiro (R$)</label><input name="v" data-din inputmode="numeric" placeholder="0,00" value="${p.preco?nf(p.preco):''}">
    <div class="m">Vale para o saldo de hoje. O que entrar depois recalcula a média.${auto?' Em branco, o portal calcula pelos clubes e compras: '+brl(auto.v)+'.':''}</div>`,f=>{
    const v=r2(num(f.elements.v.value)||0);
    const hoje=miSaldo(k);
    miGrava(n=>{const x=n.p[k]??={};if(v>0){x.preco=v;if(hoje)x.precoBase={saldo:hoje.s,data:hojeIso(),ts:Date.now()}}else{delete x.preco;delete x.precoBase}},MI_PROG[k].nome+(v>0?': '+brl(v)+' o milheiro':': valor calculado'));
  });
}
function miPendentes(){
  const l=miDasDespesas(); if(!l.length)return '';
  return `<div class="card"><b>Compras no orçamento</b><div class="m">Toque e diga quantos pontos vieram em cada uma.</div>${l.map((c,i)=>`<button type="button" class="mi-c1" data-mic="${i}"><span>${esc(c.desc)}<small>${miDiaAno(c.data)}${c.n>1?' · '+c.n+'x':''}</small></span><b>${brl(c.total)}</b></button>`).join('')}</div>`;
}
function miQualif(k){
  const p=miP(k), c=p.clube||{}, q=p.qualif, ano=hojeIso().slice(0,4), ini=ano+'-01-01';
  const vale=q&&q.data>=ini, desde=vale?q.data:(+ano-1)+'-12-31';
  let v=vale?q.pts:0;
  if(c.qualif&&c.dia)v+=miCreditos(desde,hojeIso(),c.dia).length*c.qualif;
  for(const m of miMovs())if(m.prog===k&&m.qualif&&m.data>=ini&&(!vale||miDepois(m,q)))v+=m.qualif;
  const fim=v+(c.qualif&&c.dia?miCreditos(hojeIso(),ano+'-12-31',c.dia).length*c.qualif:0);
  return {v,fim,meta:p.meta||0,ano};
}
const gravarMi=()=>gravar([['set','meta/milhas',JSON.parse(JSON.stringify(S.mi))]]);
function miGrava(muda,texto){
  const antes=JSON.stringify(S.mi||{p:{},movs:[]}), novo=JSON.parse(antes);
  novo.p??={};novo.movs??=[];
  for(const x of Object.values(novo.p))if(x.preco>0&&!x.precoBase&&x.base)x.precoBase={...x.base};
  muda(novo);S.mi=novo;gravarMi();dlg.open&&dlg.close();telaMilhas();
  if(texto)aviso(texto,()=>{S.mi=JSON.parse(antes);gravarMi();telaMilhas()});
}
const cotTexto=(V,data)=>(V.cotData?'Banco Central, venda de '+esc(data):'Valor informado por você')+(V.cotEm?' · '+(V.cotData?'buscado':'digitado')+' em '+quando(V.cotEm):'')+'.';
const PROMOS='https://raw.githubusercontent.com/painel-cg/app/dados/promos.json';
let promos=null, promosDia='', promoProg='', promoTipo='pontos', promoTodas=false;
const PROMO_TIPO={transf:'Transferência',compra:'Compra',clube:'Clube',resgate:'Passagem'};
async function miBuscaPromos(){
  const dia=new Date().toDateString(); if(promosDia===dia)return; promosDia=dia;
  try{const r=await fetch(PROMOS,{cache:'no-store'});if(!r.ok)throw 0;const d=await r.json();if(!Array.isArray(d.itens))throw 0;promos=d}
  catch{promos={...(promos||{itens:[]}),falhou:true}}
  if(view==='milhas'&&!dlg.open&&!main.contains(document.activeElement?.closest?.('input')))telaMilhas();
}
// compara o que a notícia anuncia com o valor de milheiro que ele usa
function miAvalia(i){
  const meu=k=>miMedia(k)?.v, linha=(v,ref,txt)=>`<em class="${v<=ref?'pos':'neg'}">${txt} · ${v<=ref?'abaixo':'acima'} do seu ${brl(ref)}</em>`;
  if(i.tipo==='transf'&&i.bonus&&i.progs.includes('livelo')&&i.progs.includes('latam')&&meu('livelo')&&meu('latam')){
    const v=meu('livelo')/(1+i.bonus/100);return linha(v,meu('latam'),'Via Livelo com '+i.bonus+'%: '+brl(v)+' o milheiro')}
  const p=/milheiro[^%]*?r\$\s*(\d+(?:,\d{1,2})?)/i.exec(i.t);
  if(p&&i.progs.length===1&&meu(i.progs[0])){const v=num(p[1]);return linha(v,meu(i.progs[0]),'Milheiro anunciado: '+brl(v))}
  return '';
}
function miPromos(){
  if(!promos)return `<div class="card"><b>Promoções</b><div class="m">Buscando...</div></div>`;
  const l=promos.itens.filter(i=>/^https:\/\//.test(i.u)&&(promoTipo==='resgate')===(i.tipo==='resgate')&&(!promoProg||i.progs.includes(promoProg)));
  const vis=promoTodas?l:l.slice(0,6), botoes=(lista,sel,attr)=>`<div class="pills seg">${lista.map(([k,n])=>`<button type="button" ${attr}="${k}" class="${k===sel?'on':''}">${n}</button>`).join('')}</div>`;
  const buscadas=promos.gerado?quando(promos.gerado):'';
  return `<div class="card"><b>Promoções</b><div class="m">Notícias de sites de milhas${buscadas?', buscadas em '+buscadas:''}. Confira as regras no link.</div>
    ${botoes([['pontos','Pontos e bônus'],['resgate','Passagens']],promoTipo,'data-pmt')}${botoes([['','Todos'],...Object.entries(MI_PROG).map(([k,p])=>[k,p.nome])],promoProg,'data-pmp')}
    ${promos.falhou?'<div class="m neg">Não consegui buscar agora.</div>':''}
    ${vis.map(i=>`<a class="mi-p" href="${esc(i.u)}" target="_blank" rel="noopener noreferrer"><span>${i.progs.filter(k=>MI_PROG[k]).map(k=>`<i style="--k:${MI_PROG[k].cor}">${MI_PROG[k].nome}</i>`).join('')}<i>${PROMO_TIPO[i.tipo]||''}${i.bonus?' até '+(+i.bonus)+'%':''}</i></span><b>${esc(i.t)}</b>${miAvalia(i)}<small>${esc(i.f)} · ${esc(new Date(i.d).toLocaleDateString('pt-BR').slice(0,5))}</small></a>`).join('')||'<div class="m">Nada nos últimos 15 dias para esse filtro.</div>'}
    ${l.length>6?`<div class="mi-b"><button type="button" data-pmm="1">${promoTodas?'Ver menos':'Ver todas ('+l.length+')'}</button></div>`:''}</div>`;
}
function miCartao(k){
  const P=MI_PROG[k], p=miP(k), c=p.clube||{}, s=miSaldo(k), t=miTaxa(k), milh=miClube(k), med=miMedia(k);
  const selo=p.status?`<i>${esc(p.status)}${p.statusAte?' até '+MES[+p.statusAte.slice(5,7)-1].slice(0,3).toLowerCase()+'/'+p.statusAte.slice(2,4):''}</i>`:'';
  const L=(a,b,cls='')=>`<div class="mi-r"><span>${a}</span><b class="${cls}">${b}</b></div>`;
  const linhas=[];
  if(c.pts&&c.dia){const prox=miCreditos(hojeIso(),(+hojeIso().slice(0,4)+1)+hojeIso().slice(4),c.dia)[0];linhas.push(L('Próximo crédito',miDia(prox)+' · +'+miPts(c.pts)))}
  if(t)linhas.push(L('Clube'+(c.nome?' '+esc(c.nome):''),esc(t.txt)));
  else if(c.pts)linhas.push(L('Clube'+(c.nome?' '+esc(c.nome):''),'informe o preço','neg'));
  linhas.push(miLinhaPreco(k,'Preço médio do milheiro',med));
  if(milh&&med&&(med.extras||med.manual&&Math.abs(milh-med.v)>=.01))linhas.push(L('Pelo preço do clube hoje',brl(milh)));
  if(med&&s&&s.s>0)linhas.push(L('Esse saldo a esse preço','≈ '+brl(s.s*med.v/1000)));
  if(c.renova)linhas.push(L('Renovação',miDiaAno(c.renova)));
  if(p.vence?.pts)linhas.push(L('Vencem'+(p.vence.data?' em '+miDiaAno(p.vence.data):''),miPts(p.vence.pts),'neg'));
  let q='';
  if(p.meta){const x=miQualif(k), pc=v=>Math.min(100,Math.round(v/x.meta*100)), falta=Math.max(0,x.meta-x.fim);
    q=`<div class="mi-q"><div class="mi-r"><span>Qualificáveis ${x.ano}</span><b>${miPts(x.v)} de ${miPts(x.meta)}</b></div><div class="mi-bar"><u class="mi-prev" style="width:${pc(x.fim)}%"></u><u style="width:${pc(x.v)}%"></u></div>
      <div class="m">${c.qualif?'Só com o clube: '+miPts(x.fim)+' até dezembro. ':''}${falta?'Faltam '+miPts(falta)+' por outros meios.':'Meta garantida.'}</div></div>`}
  const aviso_=c.renova&&c.per==='anual'&&c.valor&&!S.lanc.some(x=>anoDe(x)===+c.renova.slice(0,4)&&x.mes===+c.renova.slice(5,7)&&Math.abs(Math.abs(x.valor)-c.valor)<1)
    ?`<div class="m">A renovação de ${brl(c.valor)} não aparece nas despesas de ${MES[+c.renova.slice(5,7)-1].toLowerCase()}/${c.renova.slice(0,4)}.</div>`:'';
  return `<div class="card mi-c" style="--k:${P.cor}"><div class="mi-top"><b>${P.nome}</b>${selo}</div>
    ${s?`<div class="mi-s">${miPts(s.s)} <small>${P.un}</small></div><div class="m">${s.cred||s.movs?'Estimado: ':''}informado em ${miDia(p.base.data)}${s.cred?' + '+s.cred+(s.cred>1?' créditos':' crédito')+' do clube':''}${s.movs?' + lançamentos':''}.</div>`:'<div class="m">Saldo ainda não informado.</div>'}
    ${linhas.join('')}${aviso_}${q}
    <div class="mi-b"><button type="button" data-mia="saldo" data-mik="${k}">Saldo</button><button type="button" data-mia="mov" data-mik="${k}">Lançar</button><button type="button" data-mia="clube" data-mik="${k}">Ajustar</button></div></div>`;
}
function miComparar(){
  const meu=miP('latam').preco>0, a=meu?miMedia('latam').v:miClube('latam'), l=miMedia('livelo',true);
  if(!a||!l)return '';
  const b=miBonus??(miP('latam').clube?.bonusTransf||0), via=l.v/(1+b/100), max=Math.max(a,via), corte=Math.round((l.v/a-1)*100);
  const barra=(n,v,cor)=>`<div class="mi-r"><span>${n}</span><b class="${v<=Math.min(a,via)?'pos':''}">${brl(v)}</b></div><div class="mi-bar"><u style="width:${Math.round(v/max*100)}%;background:${cor}"></u></div>`;
  return `<div class="card"><b>Milheiro LATAM: direto ou via Livelo?</b><div class="m">Bônus da transferência (toque para testar uma promoção):</div>
    <div class="pills seg">${[0,25,80,100].map(v=>`<button type="button" data-mib="${v}" class="${v===b?'on':''}">${v}%</button>`).join('')}<input id="miB" inputmode="numeric" value="${b}" aria-label="outro bônus em %"></div>
    ${barra(meu?'LATAM (sua média)':'Clube LATAM',a,MI_PROG.latam.cor)}${barra('Livelo transferida com '+b+'%',via,MI_PROG.livelo.cor)}
    <div class="mi-res">${corte>0?`A transferência só sai mais barata com bônus acima de <b>${corte}%</b>.`:'A Livelo sai mais barata mesmo sem bônus.'}</div></div>`;
}
function telaMilhas(){
  const ks=Object.keys(MI_PROG), porAno=ks.reduce((t,k)=>t+(miTaxa(k)?.mes||0)*12,0);
  const movs=miMovs().slice().sort((a,b)=>b.data.localeCompare(a.data)||b.ts-a.ts).slice(0,10);
  const desc=m=>m.tipo==='transf'?`${MI_PROG[m.prog].nome} → ${MI_PROG[m.para].nome}${m.bonus?' (+'+m.bonus+'%)':''}`:MI_PROG[m.prog].nome+' · '+MI_TIPOS.find(x=>x[0]===m.tipo)[1].toLowerCase();
  main.innerHTML=`${!S.mi?`<div class="card"><b>Comece por aqui</b><div class="m">Importe o arquivo de milhas ou toque em Saldo e Ajustar em cada programa.</div><div class="mi-b"><button type="button" class="pri" data-mia="imp">Importar arquivo</button></div></div>`:''}
  ${miResumo()}${miPendentes()}${miPromos()}${ks.map(miCartao).join('')}${miComparar()}
  ${porAno?`<div class="card"><div class="mi-r"><span>Clubes por ano</span><b>${brl(porAno)}</b></div></div>`:''}
  ${movs.length?`<div class="card"><b>Últimos lançamentos</b>${movs.map(m=>`<div class="mi-m"><span>${m.data.slice(0,4)===hojeIso().slice(0,4)?miDia(m.data):miDiaAno(m.data)} ${esc(desc(m))}${m.obs?'<small>'+esc(m.obs)+'</small>':''}</span><b class="${m.tipo==='saida'?'neg':''}">${m.tipo==='saida'?'−':m.tipo==='transf'?'':'+'}${miPts(m.pts)}${m.custo?'<small>'+brl(m.custo)+' · '+brl(m.custo/m.pts*1000)+' o mil</small>':''}</b><button type="button" data-mix="${m.id}" aria-label="Excluir">✕</button></div>`).join('')}</div>`:''}
  <div class="card"><div class="m">O portal não entra nos programas: soma os créditos do clube ao saldo informado. Confira no app de vez em quando e toque em Saldo.</div>${S.mi?'<div class="mi-b"><button type="button" data-mia="imp">Importar arquivo</button></div>':''}</div>
  <input type="file" id="miArq" accept=".json" hidden>`;
  main.querySelectorAll('[data-mia]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.mik;({preco:miPreco,saldo:miEditaSaldo,mov:miLancar,clube:miAjustar,imp:()=>$('#miArq').click()})[b.dataset.mia](k)});
  main.querySelectorAll('[data-mib]').forEach(b=>b.onclick=e=>{e.stopPropagation();miBonus=+b.dataset.mib;telaMilhas()});
  if($('#miB'))$('#miB').onchange=e=>{miBonus=Math.min(300,miInt(e.target.value));telaMilhas()};
  $('#miArq').onchange=e=>importar(e.target.files[0]);
  const pend=miDasDespesas();
  main.querySelectorAll('[data-pmt]').forEach(b=>b.onclick=e=>{e.stopPropagation();promoTipo=b.dataset.pmt;promoTodas=false;telaMilhas()});
  main.querySelectorAll('[data-pmp]').forEach(b=>b.onclick=e=>{e.stopPropagation();promoProg=b.dataset.pmp;promoTodas=false;telaMilhas()});
  main.querySelectorAll('[data-pmm]').forEach(b=>b.onclick=e=>{e.stopPropagation();promoTodas=!promoTodas;telaMilhas()});
  main.querySelectorAll('.mi-p').forEach(q=>q.onclick=e=>e.stopPropagation());
  miBuscaPromos();
  main.querySelectorAll('[data-mic]').forEach(b=>b.onclick=e=>{e.stopPropagation();miInformar(pend[+b.dataset.mic])});
  main.querySelectorAll('[data-mix]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const id=b.dataset.mix;if(!await confirmar('Excluir este lançamento?'))return;miGrava(n=>{n.movs=n.movs.filter(x=>x.id!==id)},'Lançamento excluído')});
}
function miDlg(titulo,corpo,salvar){
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${titulo}</h2><button type="button" data-no>✕</button></div>${corpo}<div class="acoes"><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'); f.onsubmit=e=>e.preventDefault();
  dlg.querySelector('[data-no]').onclick=e=>{e.stopPropagation();dlg.close()};
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();salvar(f)};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0; return f;
}
function miEditaSaldo(k){
  const s=miSaldo(k);
  miDlg(MI_PROG[k].nome,`${s?`<div class="m">Saldo no portal: ${miPts(s.s)}</div>`:''}<label>Saldo que aparece no app hoje</label><input name="v" inputmode="numeric">`,f=>{
    if(!/\d/.test(f.elements.v.value))return avisar('Informe o saldo.');
    const v=miInt(f.elements.v.value);
    miGrava(n=>{(n.p[k]??={}).base={saldo:v,data:hojeIso(),ts:Date.now()}},MI_PROG[k].nome+': '+miPts(v));
  });
}
function miLancar(k){
  const outros=Object.keys(MI_PROG).filter(x=>x!==k).map(x=>[x,MI_PROG[x].nome]);
  const tipos=k==='latam'?[...MI_TIPOS.slice(0,2),['veio','Recebi transferência'],...MI_TIPOS.slice(2)]:MI_TIPOS;
  const bonus={livelo:miP('latam').clube?.bonusTransf??25,nubank:miP('latam').bonusNub??10};
  const f=miDlg(MI_PROG[k].nome,`<label>O que aconteceu</label>${pills('tipo',tipos,'compra')}
    ${k==='latam'?`<div data-so="veio"><label>De onde</label>${pills('de',[['livelo','Livelo'],['nubank','Nubank']],'livelo')}<label>Bônus (%)</label><input name="bonusv" inputmode="numeric" value="${bonus.livelo}"></div>`:''}
    <label>Quantidade</label><input name="pts" inputmode="numeric"><div class="m" data-so="veio" id="miChegam"></div>
    <div data-so="compra"><label>Quanto paguei (total)</label><input name="custo" data-din inputmode="numeric" placeholder="0,00"></div>
    <div data-so="transf"><label>Para onde</label>${pills('para',outros,outros[0][0])}<label>Bônus (%)</label><input name="bonus" inputmode="numeric" value="${k==='livelo'?miP('latam').clube?.bonusTransf||'':''}"></div>
    ${miP(k).meta?`<div data-so="compra gratis veio"><label>Pontos qualificáveis (se ganhou)</label><input name="qualif" inputmode="numeric"></div>`:''}
    <label>Data</label><input name="data" type="date" value="${hojeIso()}" max="${hojeIso()}">
    <label>Observação</label><input name="obs">`,f=>{
    const E=f.elements, tipo=E.tipo.value, pts=miInt(E.pts.value), data=E.data.value;
    if(!pts)return avisar('Informe a quantidade.');
    if(!data||data>hojeIso())return avisar('Informe uma data até hoje.');
    const m={id:'mi'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),ts:Date.now(),prog:k,tipo,pts,data};
    if(E.obs.value.trim())m.obs=E.obs.value.trim();
    if(tipo==='compra'){m.custo=num(E.custo.value)||0;if(!(m.custo>0))return avisar('Informe quanto pagou. Se não pagou, escolha "Ganhei".')}
    if(tipo==='transf'){m.para=E.para.value;m.bonus=miInt(E.bonus.value)}
    if(['compra','gratis','veio'].includes(tipo)&&E.qualif&&miInt(E.qualif.value))m.qualif=miInt(E.qualif.value);
    if(tipo==='veio'){
      const de=E.de.value, b=miInt(E.bonusv.value);
      if(de==='livelo'){
        const o=miSaldo('livelo');
        if(o&&miDepois(m,miP('livelo').base)&&pts>o.s)return avisar('Passa do saldo da Livelo ('+miPts(o.s)+').');
        Object.assign(m,{prog:'livelo',tipo:'transf',para:k,bonus:b});
      }else{m.tipo='gratis';m.pts=miChega({pts,bonus:b});m.obs=m.obs||'Do Nubank'+(b?' (+'+b+'%)':'')}
    }
    const s=miSaldo(k);
    if((tipo==='saida'||tipo==='transf')&&s&&miDepois(m,miP(k).base)&&pts>s.s)return avisar('Passa do saldo ('+miPts(s.s)+'). Atualize o saldo antes.');
    miGrava(n=>n.movs.push(m),MI_PROG[k].nome+': lançado');
  });
  const mostra=()=>f.querySelectorAll('[data-so]').forEach(d=>d.hidden=!d.dataset.so.split(' ').includes(f.elements.tipo.value));
  f.querySelectorAll('[name=tipo]').forEach(r=>r.onchange=()=>{mostra();conta()});
  // 1 qualificável a cada 4 milhas enviadas do Nubank (dá para corrigir)
  const conta=()=>{if(k!=='latam')return;const E=f.elements, n=miInt(E.pts.value), veio=E.tipo.value==='veio';
    $('#miChegam').textContent=veio&&n?'Chegam '+miPts(miChega({pts:n,bonus:miInt(E.bonusv.value)}))+' milhas.':'';
    if(E.qualif&&!E.qualif.dataset.meu)E.qualif.value=veio&&E.de.value==='nubank'&&n?Math.floor(n/4):''};
  f.querySelectorAll('[name=de]').forEach(r=>r.onchange=()=>{f.elements.bonusv.value=bonus[r.value];conta()});
  f.elements.pts.oninput=conta; if(f.elements.bonusv)f.elements.bonusv.oninput=conta;
  if(f.elements.qualif)f.elements.qualif.oninput=e=>e.target.dataset.meu=1;
  mostra();
}
function miAjustar(k){
  const p=miP(k), c=p.clube||{}, v=x=>x?String(x):'';
  const I=(n,r,val,extra='inputmode="numeric"')=>`<label>${r}</label><input name="${n}" value="${esc(val)}" ${extra}>`;
  miDlg(MI_PROG[k].nome,`${I('nome','Plano do clube',c.nome||'','')}${I('pts','Quanto o clube dá por mês',v(c.pts))}${I('dia','Dia do crédito',v(c.dia))}
    <label>Preço do clube</label>${pills('per',[['mensal','Por mês'],['anual','Por ano']],c.per||'mensal')}<input name="valor" data-din inputmode="numeric" value="${c.valor?nf(c.valor):''}" placeholder="em branco: usa as despesas">
    ${I('renova','Próxima renovação',c.renova||'','type="date"')}${I('bt','Bônus do clube nas transferências (%)',v(c.bonusTransf))}
    ${k==='latam'?I('bn','Bônus ao receber do Nubank (%)',String(p.bonusNub??10)):''}${I('status','Categoria',p.status||'','')}${I('ate','Categoria vale até',p.statusAte||'','type="month"')}
    ${I('qualif','Qualificáveis que o clube dá por mês',v(c.qualif))}${I('meta','Meta de qualificáveis no ano',v(p.meta))}${I('qhoje','Qualificáveis hoje (para corrigir)',p.meta||c.qualif?String(miQualif(k).v):'')}
    ${I('vpts','Pontos perto de vencer',v(p.vence?.pts))}${I('vdata','Vencem em',p.vence?.data||'','type="date"')}`,f=>{
    const E=f.elements, t=n=>E[n].value.trim(), dia=miInt(t('dia'));
    if(dia>31)return avisar('Dia do crédito de 1 a 31.');
    if(miInt(t('pts'))&&!dia)return avisar('Informe o dia do crédito.');
    const antes=p.meta||c.qualif?String(miQualif(k).v):'';
    miGrava(n=>{
      const x=n.p[k]??={}, saldo=miSaldo(k);
      // mudar o clube não pode refazer os créditos já contados
      if(saldo&&(miInt(t('pts'))!==(c.pts||0)||dia!==(c.dia||0)))x.base={saldo:saldo.s,data:hojeIso(),ts:Date.now()};
      if(t('qhoje')!==antes||(antes&&(miInt(t('qualif'))!==(c.qualif||0)||dia!==(c.dia||0))))x.qualif={pts:miInt(t('qhoje')),data:hojeIso(),ts:Date.now()};
      x.clube={nome:t('nome'),pts:miInt(t('pts')),dia,per:E.per.value,valor:num(t('valor'))||0,renova:t('renova'),bonusTransf:miInt(t('bt')),bonusAnual:c.bonusAnual||0,qualif:miInt(t('qualif'))};
      if(E.bn)x.bonusNub=miInt(t('bn'));
      x.status=t('status');x.statusAte=t('ate');x.meta=miInt(t('meta'));
      x.vence={pts:miInt(t('vpts')),data:t('vdata')};
    },MI_PROG[k].nome+': ajustado');
  });
}
async function aplicarMilhas(d){
  if(!d.p&&Array.isArray(d.movs)){
    const ja=new Set(miMovs().flatMap(m=>[m.id,m.ref]).filter(Boolean));
    const novos=d.movs.filter(m=>MI_PROG[m.prog]&&m.pts>0&&m.data&&!ja.has(m.id)&&!(m.ref&&ja.has(m.ref)));
    if(!novos.length)return avisar('Esses lançamentos já estão no portal.');
    abrirPagina('milhas');
    return miGrava(n=>n.movs.push(...novos),novos.length+' lançamentos importados');
  }
  if(!d.p)return avisar('Arquivo de milhas sem dados.');
  if(S.mi&&!await confirmar('Substituir os dados de milhas pelos do arquivo?'))return;
  const p=JSON.parse(JSON.stringify(d.p)), ts=Date.now();
  for(const x of Object.values(p)){if(x.base)x.base.ts??=ts;if(x.qualif)x.qualif.ts??=ts}
  S.mi={p,movs:d.movs||[]};gravarMi();abrirPagina('milhas');avisar('Milhas importadas.');
}
function movMoeda(m){
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${esc(m.nome)}</h2><button type="button" data-no>✕</button></div><div class="m">Saldo: ${SIM[m.moeda]} ${nf(m.saldo)}</div>
  <label>O que fazer</label><select name="t"><option value="g">Gastei / saquei</option><option value="e">Entrou (comprei moeda)</option><option value="s">Corrigir saldo</option></select>
  <label>Valor em ${SIM[m.moeda]}</label><input name="v" inputmode="numeric" placeholder="0,00"><label>Descrição</label><input name="d">
  <div class="acoes"><button type="button" class="pri">Salvar</button></div></form>
  ${m.movs?.length?`<div class="inv"><h4>Últimos lançamentos</h4>${m.movs.slice(-8).reverse().map(x=>`<div class="lp"><span>${x.data} ${esc(x.d)}</span><b class="${x.v<0?'neg':'pos'}">${nf(x.v)}</b></div>`).join('')}</div>`:''}`;
  const f=$('#f'); f.onsubmit=e=>e.preventDefault(); f.elements.v.oninput=e=>e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11));
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const t=f.elements.t.value;
    if(!f.elements.v.value)return avisar('Informe o valor.');
    const v=num(f.elements.v.value), dif=r2(t==='s'?v-m.saldo:t==='g'?-v:v), antes=m.saldo, novo=r2(m.saldo+dif);
    if(novo<0)return avisar('O saldo não pode ficar negativo.');
    const mov={data:new Date().toLocaleDateString('pt-BR').slice(0,5),d:f.elements.d.value||(t==='s'?'Ajuste':t==='g'?'Gasto':'Entrada'),v:dif};
    m.saldo=novo;(m.movs??=[]).push(mov);dlg.close();gravarViagem();telaViagem();
    aviso(m.nome+': '+SIM[m.moeda]+' '+nf(novo),()=>{m.saldo=antes;m.movs=m.movs.filter(x=>x!==mov);gravarViagem();telaViagem()})};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
function escolherViagem(){
  const k=ultimoFechado(), l=ativos().filter(x=>saldoEm(x,k)).sort((a,b)=>doViagem(b)-doViagem(a)||a.inst.localeCompare(b.inst)||a.nome.localeCompare(b.nome));
  dlg.innerHTML=`<div class="topo"><h2>Aplicações de viagem</h2><button type="button" data-no>✕</button></div>${l.map(x=>`<label class="chk"><input type="checkbox" value="${x.id}" ${doViagem(x)?'checked':''}><span>${esc(x.nome)}<small>${esc(x.inst)} · ${inteiro(saldoEm(x,k))}</small></span></label>`).join('')}<div class="acoes"><button type="button" class="pri">Salvar</button></div>`;
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();S.viagem.aplic=[...dlg.querySelectorAll('input:checked')].map(i=>i.value);dlg.close();gravarViagem();telaViagem()};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// ---------- IRPF ----------
// até maio o que interessa é a declaração do ano anterior
let irAno=new Date().getMonth()<5?new Date().getFullYear()-1:new Date().getFullYear();
const anoHoje=()=>new Date().getFullYear();
// cada ano-base guarda os próprios lançamentos
function anoIr(y=irAno){
  if(!S.irpf.anos){const v={...S.irpf};v.bens=(v.bens||[]).map(({v25,v26,...b})=>({...b,va:v25??null,vf:v26??null}));S.irpf={anos:{2026:v}}}
  return S.irpf.anos[y]??={fonte:S.irpf.anos[2026]?.fonte||'',cnpj:S.irpf.anos[2026]?.cnpj||'',plrIr:0,aj:{},rend:[],pag:[],bens:[]};
}
const COD_BEM={'01-11':'Apartamento','02-01':'Veículo','04-02':'Títulos tributáveis (CDB, Tesouro)','04-03':'Títulos isentos (LCI, LCA, CRI)','06-01':'Conta corrente ou pagamento','06-11':'Dinheiro em espécie, moeda estrangeira','03-01':'Ações','04-01':'Poupança','04-99':'Outras aplicações','06-10':'Dinheiro em espécie','06-99':'Outros depósitos','07-04':'Outros fundos','07-05':'Outros fundos','07-09':'Outros fundos','07-99':'Outros fundos','08-01':'Bitcoin','07-01':'Fundos de investimento','07-03':'Fundo imobiliário (FII)','99-06':'VGBL','99-99':'Outros bens'};
const COD_PAG={'01':'Instrução no Brasil','09':'Fonoaudiólogo','10':'Médico','11':'Dentista','12':'Psicólogo','13':'Fisioterapeuta','21':'Hospital ou clínica','26':'Plano de saúde','36':'Previdência complementar (PGBL)','62':'Honorários (advogado e outros)'};
const COD_REND={'isen|04':'Isento 04 · FGTS e rescisão','isen|09':'Isento 09 · Lucros e dividendos','isen|12':'Isento 12 · Poupança, LCI, LCA, CRI','isen|99':'Isento 99 · Outros (ex.: FII)','excl|06':'Exclusiva 06 · Aplicações financeiras','excl|10':'Exclusiva 10 · JCP','excl|11':'Exclusiva 11 · PLR','excl|12':'Exclusiva 12 · Outros'};
const gravarIr=()=>gravar([['set','meta/irpf',S.irpf]]);
function codDe(x){const n=x.nome.toUpperCase();
  if(x.tipo==='FII'||/\bFII\b/.test(n))return'07-03'; if(/LCI|LCA|\bCRI\b|\bCRA\b/.test(n))return'04-03';
  if(/PREVID/.test(n))return'99-06'; if(x.tipo==='Viagem'||/FUNDO|\bFI\b|CAPITAL|LOTUS/.test(n))return'07-01'; if(x.inst==='Nomad')return'99-99'; return'04-02'}
// bens calculados pelo portal; saldos e moedas ficam fotografados enquanto o ano está em curso
function autoBens(y){
  const l=[], A=anoIr(y);
  if(A.declarado)return l;
  if(A.fechado)return A.congelado||[];
  if(S.inv)for(const x of ativos()){if(x.inst==='FGTS')continue;const v=x.h?.[y+'-12']??0;if(!v)continue;
    l.push({id:x.id,auto:'inv',cod:codDe(x),disc:x.nome+' - '+x.inst,cnpj:'',va:null,vf:v})}
  if(y===anoHoje()){const f=[];
    for(const[k,n]of[['bradesco','Bradesco'],['nubank','Nubank'],['inter','Inter']]){const v=S.saldos?.[k];if(v>0)f.push({id:'cc-'+k,auto:'cc',cod:'06-01',disc:'Conta no '+n,cnpj:'',va:null,vf:v})}
    for(const m of S.viagem?.moedas||[]){if(!m.saldo)continue;f.push({id:'fx-'+m.id,auto:'fx',cod:/cash/i.test(m.nome)?'06-11':'06-01',disc:m.nome+': '+SIM[m.moeda]+' '+nf(m.saldo),cnpj:'',va:null,vf:r2(m.saldo*S.viagem.cot[m.moeda])})}
    if(!igual(A.foto,f)){A.foto=f;gravarIr()}}
  return[...l,...(A.foto||[])];
}
function bensIr(y=irAno){
  const A=anoIr(y), l=[...A.bens,...autoBens(y).map(b=>({...b,...(A.aj[b.id]||{})}))];
  // o fim do ano anterior vira a situação "antes" deste
  if(y>2025&&!A.declarado){const ant=anoIr(y-1);for(const p0 of bensIr(y-1)){if(ant.declarado&&!/^0[12]-/.test(p0.cod))continue;const p=/^0[12]-/.test(p0.cod)?{...p0,vf:p0.vf??p0.va}:p0;const b=l.find(x=>x.id===p.id);
    if(b){if(b.va===null||b.va===undefined)b.va=p.vf??null}
    else if(p.vf){l.push({id:p.id,auto:'ant',cod:p.cod,disc:p.disc,cnpj:p.cnpj,va:p.vf,vf:null,...(A.aj[p.id]||{})})}}}
  return l.sort((a,b)=>a.cod.localeCompare(b.cod)||a.disc.localeCompare(b.disc));
}
function salIr(){
  const D=anoIr();if(D.declarado)return{trib:0,inss:0,irrf:0,d13:0,ir13:0,plr:0,...D.pj};
  const ms=(S.sal?.meses||[]).filter(m=>m.ym.startsWith(irAno+'-')), mes=ms.filter(m=>!m.ym.endsWith('-13')), d=ms.find(m=>m.ym.endsWith('-13'))?.v||{};
  const s=c=>r2(mes.reduce((t,m)=>t+(m.v[c]||0),0)), plr=s('D'), plrIr=plr?anoIr().plrIr||0:0;
  return{trib:r2(s('B')+s('E')+s('G')+s('H')),inss:-s('I'),irrf:r2(-s('J')-plrIr),d13:r2((d.B||0)+(d.I||0)+(d.J||0)),ir13:-(d.J||0),plr:r2(plr-plrIr)};
}
function rendIr(){
  if(anoIr().declarado)return anoIr().rend.map(r=>({...r,k:r.ficha+'|'+r.cod,nome:COD_REND[r.ficha+'|'+r.cod]}));
  const s=salIr(), auto=[], fg=S.inv?ativos().filter(x=>x.inst==='FGTS').reduce((t,x)=>t-Object.entries(x.ap||{}).filter(([m,v])=>m.startsWith(irAno+'-')&&v<0).reduce((q,[,v])=>q+v,0),0):0;
  if(s.d13)auto.push({k:'excl|01',nome:'Exclusiva 01 · 13º salário',fonte:anoIr().fonte,valor:s.d13});
  if(s.plr)auto.push({k:'excl|11',nome:COD_REND['excl|11'],fonte:anoIr().fonte,valor:s.plr});
  if(fg)auto.push({k:'isen|04',nome:COD_REND['isen|04'],fonte:'Caixa (FGTS)',valor:r2(fg)});
  return[...auto,...anoIr().rend.map(r=>({...r,k:r.ficha+'|'+r.cod,nome:COD_REND[r.ficha+'|'+r.cod]}))];
}
const vIr=v=>v===null||v===undefined?'preencher':nf(v);
function textoIr(){
  const I=anoIr(),s=salIr(),t=[`IRPF ${irAno+1} - ano-base ${irAno}`,'','RENDIMENTOS TRIBUTÁVEIS DE PESSOA JURÍDICA',`Fonte: ${I.fonte} ${I.cnpj}`,`Rendimentos: ${nf(s.trib)}`,`Previdência oficial: ${nf(s.inss)}`,`Imposto retido: ${nf(s.irrf)}`,`13º salário: ${nf(s.d13)}`,`IRRF sobre 13º: ${nf(s.ir13)}`];
  for(const[f,n]of[['excl','TRIBUTAÇÃO EXCLUSIVA'],['isen','ISENTOS']]){t.push('',n);rendIr().filter(r=>r.k.startsWith(f)).forEach(r=>t.push(`${r.nome} | ${r.fonte} ${r.cnpj||''} | ${nf(r.valor)}`))}
  t.push('','PAGAMENTOS EFETUADOS');I.pag.forEach(p=>t.push(`${p.cod} ${COD_PAG[p.cod]} | ${p.nome} ${p.cnpj} | ${nf(p.valor)}`));
  t.push('',`BENS E DIREITOS (31/12/${irAno-1} | 31/12/${irAno})`);bensIr().forEach(b=>t.push(`${b.cod} | ${b.disc} ${b.cnpj} | ${vIr(b.va)} | ${vIr(b.vf)}`));
  return t.join('\n');
}
function telaIrpf(){
  if(!S.irpf){main.innerHTML='<div class="card"><b>IRPF</b><div class="m">Sem dados.</div></div>';return}
  const I=anoIr(),s=salIr(),bens=bensIr(),rend=rendIr();
  const par=(n,v)=>`<div class="lp"><span>${n}</span><b>${nf(v)}</b></div>`;
  const item=(attr,tit,sub,v)=>`<div class="ir" ${attr}><span>${esc(tit)}<small>${esc(sub)}</small></span><b>${v}</b></div>`;
  const ficha=(f,n)=>{const l=rend.filter(r=>r.k.startsWith(f));return`<div class="card inv"><b>${n}</b>${l.map(r=>item(r.id?`data-rd="${r.id}"`:'',r.nome,r.fonte,nf(r.valor))).join('')||'<div class="m">Nada lançado.</div>'}<button type="button" data-nr="${f}">+ Do informe</button></div>`};
  const tot=k=>bens.reduce((t,b)=>t+(b[k]||0),0), falta=bens.filter(b=>b.va===null).length;
  const anos_=[...new Set([irAno,...Array.from({length:aFrente()-2024},(_,i)=>2025+i),...Object.keys(S.irpf.anos).map(Number)])].sort((a,b)=>a-b);
  main.innerHTML=`<div class="barra"><select id="irsel" aria-label="Ano-base">${anos_.map(y=>`<option value="${y}" ${y===irAno?'selected':''}>Ano-base ${y}</option>`).join('')}</select></div><div class="kpis">${kpi('Declaração',irAno+1,'ano-base '+irAno)}${kpi('Rendimentos tributáveis',inteiro(s.trib))}${kpi('Imposto retido',inteiro(s.irrf+s.ir13))}${kpi('Bens em 31/12',inteiro(tot('vf')),falta?falta+' sem valor de '+(irAno-1):'')}</div>
  <div class="card"><div class="m">${I.declarado?'Importado da declaração que você entregou (arquivo da Receita).':'Rascunho para conferir. Na declaração, valem os informes da empresa, dos bancos e das corretoras. Aplicações entram pelo valor do informe, que pode diferir do saldo mostrado aqui.'}${I.fechado?` <b>Ano fechado em ${dataBr(I.fechado.em)}: a posição de 31/12 está guardada.</b>`:''}</div><button type="button" class="pri" id="ircop">Copiar relatório</button></div>
  <div class="card inv"><b>Rendimentos tributáveis de PJ</b><div class="m" data-fonte>${esc(I.fonte)} · CNPJ ${esc(I.cnpj)||'preencher'} ✎</div>${par('Rendimentos recebidos',s.trib)}${par('Contribuição previdenciária oficial',s.inss)}${par('Imposto retido na fonte',s.irrf)}${par('13º salário',s.d13)}${par('IRRF sobre 13º',s.ir13)}</div>
  ${ficha('excl','Tributação exclusiva')}${ficha('isen','Rendimentos isentos')}
  <div class="card inv"><b>Pagamentos efetuados</b>${I.pag.map(p=>item(`data-pg="${p.id}"`,p.nome,p.cod+' · '+COD_PAG[p.cod]+(p.cnpj?' · '+p.cnpj:' · sem CPF/CNPJ'),nf(p.valor))).join('')}<button type="button" id="npg">+ Pagamento</button></div>
  <div class="card inv"><b>Bens e direitos</b><div class="m">Situação em 31/12/${irAno-1} → 31/12/${irAno}. Toque para editar.</div>${Object.entries(bens.reduce((o,b)=>((o[b.cod]??=[]).push(b),o),{})).map(([c,l])=>`<h4>${c} · ${COD_BEM[c]||''}</h4>${l.map(b=>item(`data-bem="${b.id}"`,b.disc,(b.ok?'✓ conferido · ':'')+'antes: '+vIr(b.va),vIr(b.vf))+(c==='01-11'?campoMercado('imovel','Valor de mercado hoje (não vai na declaração)'):'')).join('')}`).join('')}<button type="button" id="nbem">+ Bem</button></div>`;
  $('#irsel').onchange=e=>{irAno=+e.target.value;telaIrpf()};
  ligaMercado(telaIrpf);
  const on=(q,f)=>main.querySelectorAll(q).forEach(el=>el.onclick=e=>{e.stopPropagation();f(el.dataset)});
  on('#ircop',async()=>{const t=textoIr();try{await navigator.clipboard.writeText(t);aviso('Relatório copiado')}catch{dlg.innerHTML=`<div class="topo"><h2>Relatório</h2><button type="button" data-no>✕</button></div><textarea rows="16" style="width:100%">${esc(t)}</textarea>`;dlg.querySelector('[data-no]').onclick=()=>dlg.close();dlg.showModal()}});
  on('[data-fonte]',()=>fichaIr('Fonte pagadora',[['fonte','Nome',I.fonte],['cnpj','CNPJ',I.cnpj],['plrIr','IR retido sobre a PLR',I.plrIr,'$']],v=>Object.assign(I,v,{plrIr:v.plrIr||0})));
  const campoR=(r,f)=>[['k','Código',r?r.ficha+'|'+r.cod:f+(f==='excl'?'|06':'|99'),Object.entries(COD_REND).filter(([k])=>k.startsWith(f))],['fonte','Fonte pagadora',r?.fonte],['cnpj','CNPJ',r?.cnpj],['valor','Valor',r?.valor,'$']];
  const salvaR=r=>v=>{const[ficha,cod]=v.k.split('|'),o={ficha,cod,fonte:v.fonte,cnpj:v.cnpj,valor:v.valor||0};if(r)Object.assign(r,o);else I.rend.push({id:uid(),...o})};
  on('[data-nr]',d=>fichaIr('Rendimento do informe',campoR(null,d.nr),salvaR()));
  on('[data-rd]',d=>{const r=I.rend.find(x=>x.id===d.rd);fichaIr('Rendimento',campoR(r,r.ficha),salvaR(r),()=>I.rend=I.rend.filter(x=>x!==r))});
  const pag=p=>fichaIr('Pagamento',[['cod','Código',p?.cod||'10',Object.entries(COD_PAG).map(([k,n])=>[k,k+' · '+n])],['nome','Nome de quem recebeu',p?.nome],['cnpj','CPF ou CNPJ de quem recebeu',p?.cnpj],['valor','Valor pago',p?.valor,'$']],v=>{v.valor??=0;if(p)Object.assign(p,v);else I.pag.push({id:uid(),...v})},p&&(()=>I.pag=I.pag.filter(x=>x!==p)));
  on('#npg',()=>pag()); on('[data-pg]',d=>pag(I.pag.find(x=>x.id===d.pg)));
  const bem=b=>fichaIr('Bem ou direito',[['cod','Grupo e código',b?.cod||'99-99',Object.entries(COD_BEM).map(([k,n])=>[k,k+' · '+n])],['disc','Discriminação',b?.disc],['cnpj','CNPJ',b?.cnpj],['va','Situação em 31/12/'+(irAno-1),b?.va,'$'],['vf','Situação em 31/12/'+irAno,b?.vf,'$'],['ok','Conferido com o informe',b?.ok,'?']],
    v=>{if(!b)I.bens.push({id:uid(),...v});else if(b.auto){const d={...v};if(d.vf===b.vf&&I.aj[b.id]?.vf===undefined)delete d.vf;I.aj[b.id]={...I.aj[b.id],...d}}else Object.assign(I.bens.find(x=>x.id===b.id),v)},b&&!b.auto&&(()=>I.bens=I.bens.filter(x=>x.id!==b.id)));
  on('#nbem',()=>bem()); on('[data-bem]',d=>bem(bens.find(x=>x.id===d.bem)));
}
// formulário curto: [chave, rótulo, valor, '$' dinheiro | '?' marcar | lista de opções]
function fichaIr(titulo,campos,salvar,excluir){
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${titulo}</h2><button type="button" data-no>✕</button></div>${campos.map(([k,n,v,t])=>Array.isArray(t)?`<label>${n}</label><select name="${k}">${t.map(([o,r])=>`<option value="${o}" ${o===v?'selected':''}>${esc(r)}</option>`).join('')}</select>`:t==='?'?`<label class="chk"><input type="checkbox" name="${k}" ${v?'checked':''}><span>${n}</span></label>`:`<label>${n}</label><input name="${k}" ${t==='$'?'data-din inputmode="numeric"':''} value="${esc(t==='$'?(v===null||v===undefined?'':nf(v)):v||'')}">`).join('')}<div class="acoes"><button type="button" class="pri">Salvar</button>${excluir?'<button type="button" data-del>Excluir</button>':''}</div></form>`;
  const f=$('#f'); f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if('din' in e.target.dataset)e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const v={};for(const[k,,,t]of campos){const el=f.elements[k];v[k]=t==='?'?el.checked:t==='$'?(el.value?num(el.value):null):el.value}dlg.close();salvar(v);gravarIr();telaIrpf()};
  const del=dlg.querySelector('[data-del]'); if(del)del.onclick=e=>{e.stopPropagation();dlg.close();const antes=JSON.stringify(S.irpf);excluir();gravarIr();telaIrpf();aviso('Excluído',()=>{S.irpf=JSON.parse(antes);gravarIr();telaIrpf()})};
  if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
// ---------- fechar ano ----------
let fecharDe=2026, fechRasc={};
const hojeIso=()=>new Date().toLocaleDateString('sv-SE');
const dataBr=d=>d.split('-').reverse().join('/');
const fechadoEm=y=>S.irpf?.anos?.[y]?.fechado?.em;
// pendente a partir de 31/12, enquanto não for fechado
const anosPendentes=()=>S.irpf?[...new Set([2026,2027,...anosDados()])].sort((a,b)=>a-b).filter(y=>hojeIso()>=y+'-12-31'&&!fechadoEm(y)):[];
const itemFechar=y=>`${fechadoEm(y)?'✓':hojeIso()>=y+'-12-31'?'⚠':'🔒'} Fechar ano ${y}`;
function telaFechar(){
  if(!S.irpf||!S.inv){main.innerHTML='<div class="card">Carregando os dados…</div>';return}
  const y=fecharDe, A=anoIr(y), dez=y+'-12', f=A.fechado, salvo=S.inv.salvos?.[dez], okInv=!!salvo&&salvo>=y+'-12-31';
  const total=r2(ativos().filter(x=>x.inst!=='FGTS').reduce((t,x)=>t+(x.h?.[dez]||0),0));
  const ms=(S.sal?.meses||[]).filter(m=>m.ym.startsWith(y+'-')), okSal=ms.some(m=>m.ym===dez)&&ms.some(m=>m.ym===y+'-13');
  const sm=c=>r2(ms.filter(m=>!m.ym.endsWith('-13')).reduce((t,m)=>t+(m.v[c]||0),0));
  const moedas=(S.viagem?.moedas||[]), usadas=[...new Set(moedas.map(m=>m.moeda))];
  // o que já foi informado, senão o retrato tirado no próprio ano, senão o que o portal tem hoje
  const conta=c=>f?.contas?.[c.id]??A.foto?.find(b=>b.id==='cc-'+c.id)?.vf??S.saldos[c.id]??0;
  const moeda=m=>f?.moedas?.[m.id]??m.saldo??0, cot=k=>f?.cot?.[k]??S.viagem.cot[k];
  const val=(k,v)=>fechRasc[k]??v;
  const passo=(ok,titulo,texto,botao)=>`<div class="card"><b>${ok?'✓':'⚠'} ${titulo}</b><div class="m">${texto}</div>${botao}</div>`;
  main.innerHTML=`<div class="card"><b>${f?'✓ Ano '+y+' fechado em '+dataBr(f.em):'Ano '+y+' ainda não fechado'}</b><div class="m">Fechar guarda a posição de 31/12/${y} para o IRPF. ${f?'Se algo mudou, confira abaixo e feche de novo.':'Confira os passos e toque em Fechar no fim.'}</div></div>
  ${passo(okInv,'1. Investimentos de dezembro',okInv?`Dez/${String(y).slice(2)} salvo em ${dataBr(salvo)}. Total ${nf(total)}.`:`Falta salvar Dez/${String(y).slice(2)} em Fechar mês com os saldos de 31/12. Hoje há ${nf(total)}.`,'<button type="button" id="fainv" style="margin-top:8px">Abrir Fechar mês</button>')}
  ${passo(okSal,'2. Salário e 13º',okSal?`Rendimentos ${nf(r2(sm('B')+sm('E')+sm('G')+sm('H')))} · IR retido ${nf(-sm('J'))}. Confira com o holerite.`:`Falta dezembro ou o 13º de ${y} em Salário.`,'<button type="button" id="fasal" style="margin-top:8px">Abrir Salário</button>')}
  <div class="card"><b>3. Saldos em 31/12/${y}</b><div class="m">Confira no extrato e corrija o que for preciso. Não muda os saldos da planilha.</div>
    ${S.cfg.contas.map(c=>`<label>${esc(c.nome)} (R$)</label><input data-din inputmode="numeric" data-fk="c:${esc(c.id)}" value="${val('c:'+c.id,nf(conta(c)))}">`).join('')}
    ${moedas.map(m=>`<label>${esc(m.nome)} (${SIM[m.moeda]||m.moeda})</label><input data-din inputmode="numeric" data-fk="m:${esc(m.id)}" value="${val('m:'+m.id,nf(moeda(m)))}">`).join('')}
    ${usadas.map(k=>`<label>Cotação ${SIM[k]||k} em 31/12/${y} (R$)</label><input inputmode="decimal" data-fk="k:${k}" value="${val('k:'+k,String(cot(k)).replace('.',','))}">`).join('')}</div>
  <button type="button" class="pri" id="fafecha" style="width:100%">${f?'Fechar de novo':'Fechar ano '+y}</button>
  <button type="button" id="fairpf" style="width:100%;margin-top:8px">Ver IRPF ${y}</button>`;
  main.querySelectorAll('[data-fk]').forEach(e=>e.oninput=()=>fechRasc[e.dataset.fk]=e.value);
  const liga=(id,fn)=>{$(id).onclick=e=>{e.stopPropagation();fn()}};
  liga('#fainv',()=>{invAba='mes';invMes=dez;abrirPagina('invest')});
  liga('#fasal',()=>abrirPagina('salario'));
  liga('#fairpf',()=>{irAno=y;abrirPagina('irpf')});
  liga('#fafecha',async()=>{
    const lido=k=>num(main.querySelector(`[data-fk="${k}"]`).value), contas={}, qtd={}, cots={};
    for(const c of S.cfg.contas)contas[c.id]=r2(lido('c:'+c.id)||0);
    for(const m of moedas)qtd[m.id]=r2(lido('m:'+m.id)||0);
    for(const k of usadas){const v=lido('k:'+k);if(!(v>0))return avisar('Informe a cotação de 31/12.');cots[k]=v}
    const falta=[!okInv&&'salvar os investimentos de dezembro',!okSal&&'o salário de dezembro e o 13º'].filter(Boolean);
    const aviso_=falta.length?`\n\nAtenção: ainda falta ${falta.join(' e ')}.`:'';
    if(!await confirmar(f?`O ano ${y} já foi fechado em ${dataBr(f.em)}. Fechar de novo e substituir a posição guardada?${aviso_}`:`Fechar o ano ${y}?${aviso_}`))return;
    const antes=JSON.stringify(S.irpf), bens=[];
    for(const x of ativos()){if(x.inst==='FGTS')continue;const v=x.h?.[dez]||0;if(v)bens.push({id:x.id,auto:'inv',cod:codDe(x),disc:x.nome+' - '+x.inst,cnpj:'',va:null,vf:v})}
    for(const c of S.cfg.contas)if(contas[c.id]>0)bens.push({id:'cc-'+c.id,auto:'cc',cod:'06-01',disc:'Conta no '+c.nome,cnpj:'',va:null,vf:contas[c.id]});
    for(const m of moedas)if(qtd[m.id])bens.push({id:'fx-'+m.id,auto:'fx',cod:/cash/i.test(m.nome)?'06-11':'06-01',disc:m.nome+': '+SIM[m.moeda]+' '+nf(qtd[m.id]),cnpj:'',va:null,vf:r2(qtd[m.id]*cots[m.moeda])});
    A.fechado={em:hojeIso(),contas,moedas:qtd,cot:cots}; A.congelado=bens; fechRasc={}; gravarIr();
    // o Patrimônio de dezembro passa a usar os mesmos saldos
    const h=S.pat?.hist?.[dez]; if(h){S.pat.hist={...S.pat.hist,[dez]:{...h,contas:r2(soma(contas)),moedas:r2(bens.filter(b=>b.auto==='fx').reduce((t,b)=>t+b.vf,0))}};gravarPat()}
    render(); aviso('Ano '+y+' fechado',()=>{S.irpf=JSON.parse(antes);gravarIr();render()});
  });
}
// ---------- patrimônio ----------
// os valores ficam no banco (meta/patrimonio), nunca no código
let patVer='total';
const gravarPat=()=>gravar([['set','meta/patrimonio',S.pat]]);
const BEM={imovel:['01-11','Apartamento'],carro:['02-01','Carro']};
function bemDoIr(cod){
  if(!S.irpf)return null; anoIr();
  for(const y of Object.keys(S.irpf.anos).sort().reverse()){const v=S.irpf.anos[y].bens.filter(b=>b.cod===cod).reduce((s,b)=>{const x=b.vf??b.va;return x==null?s:(s??0)+x},null);if(v!=null)return v}
  return null;
}
const mercado=k=>S.pat?.[k]??bemDoIr(BEM[k][0])??0;
const moedasHoje=()=>S.viagem?r2(S.viagem.moedas.reduce((s,m)=>s+m.saldo*S.viagem.cot[m.moeda],0)):0;
const lerValor=t=>{t=String(t).trim().replace(/[R$\s]/g,'');const n=Number(t.includes(',')?t.replace(/\./g,'').replace(',','.'):t.replace(/\.(?=\d{3}(\D|$))/g,''));return t!==''&&Number.isFinite(n)&&n>=0?r2(n):null};
const campoMercado=(k,rotulo)=>`<label class="merc"><span>${rotulo}</span><i>R$</i><input data-merc="${k}" data-din inputmode="numeric" value="${mercado(k)?nf(mercado(k)):''}" placeholder="0,00"></label>`;
function ligaMercado(redesenhar){
  main.querySelectorAll('[data-merc]').forEach(e=>{e.onclick=x=>x.stopPropagation();e.onfocus=()=>e.select();
    e.onchange=()=>{const v=lerValor(e.value), k=e.dataset.merc; S.pat??={}; if(v===null)delete S.pat[k];else S.pat[k]=v; setTimeout(()=>{gravarPat();redesenhar()},0)}});
}
// guarda, no mês corrente, o que não tem histórico próprio (contas, moedas e bens)
function fotoPat(){
  if(!S.patOk||!S.viagem||!S.irpf||S.servidor===false||!Object.keys(S.saldos||{}).length)return;
  const m=ymHoje(), f={contas:r2(soma(S.saldos)),moedas:moedasHoje(),imovel:mercado('imovel'),carro:mercado('carro')};
  if(igual(S.pat.hist?.[m],f))return;
  S.pat.hist={...S.pat.hist,[m]:f}; gravarPat();
}
const SEGURO={parcelas:5,valor:2518.65}; // teto de 2026, para quem tem 24 meses ou mais de casa
const ehMulta=x=>x.inst==='FGTS'&&/rescis/i.test(x.nome);
function admissao(){
  if(S.pat?.admissao)return S.pat.admissao;
  const l=(S.sal?.meses||[]).map(m=>m.ym).filter(y=>!y.endsWith('-13')).sort();
  return l.reduce((ini,y,i)=>i&&dist(l[i-1],y)>2?y:ini,l[0]||ymHoje());
}
function rescisao(m,multaFgts){
  const mm=+m.slice(5);
  const r=racional(), anos=Math.max(0,Math.floor(dist(admissao(),m)/12)), dias=Math.min(90,30+3*anos), aviso=r2(r.bruto*dias/30);
  // 13º ainda não recebido, contando a projeção do aviso (em novembro e dezembro a 1ª parcela ou o 13º já saiu)
  const avos=mm<=10?mm+2:mm===11?7:2, d13=r2(r.bruto*avos/12);
  const inss=Math.min(Math.abs(r.inss)||0,d13*.14), base=d13-inss, f=r.ir.faixas.find(f=>!f.ate||base<=f.ate), red=r.ir.red;
  let ir=Math.max(0,base*f.al/100-f.ded); ir=Math.max(0,ir-(d13<=red.ate?red.max:d13<=red.fim?red.a-red.b*d13:0));
  const liq13=r2(d13-inss-ir), dep=r2((aviso+d13)*.08), multa=r2(multaFgts+dep*.4), seguro=r2(SEGURO.parcelas*SEGURO.valor);
  return{bruto:r.bruto,anos,dias,avos,d13,aviso,liq13,dep,multa,seguro,total:r2(aviso+liq13+dep+multa+seguro)};
}
function seriePat(){
  const k=ultimoFechado(), hoje=ymHoje(), fim=hoje>'2027-12'?hoje:'2027-12', l=[];
  const soma_=(m,q)=>ativos().filter(q).reduce((s,x)=>s+(m<=k?saldoEm(x,m):fimDe(x,m)),0), inv=(m,fg)=>soma_(m,x=>fg===(x.inst==='FGTS')&&!ehMulta(x));
  for(let m=INICIO;m<=fim;m=somaMes(m,1)){
    const fut=m>hoje, foto=m<hoje?S.pat?.hist?.[m]:null;
    const o={m,fut,semFoto:m<hoje&&!foto,inv:r2(inv(m,false)),fgts:r2(inv(m,true)),
      contas:fut?(m.startsWith('2027')?r2(soma(saldosDoMes(+m.slice(5)).fim)):r2(soma(S.saldos))):foto?.contas??r2(soma(S.saldos)),
      moedas:foto?.moedas??moedasHoje(),imovel:foto?.imovel??mercado('imovel'),carro:foto?.carro??mercado('carro')};
    o.rd=rescisao(m,soma_(m,ehMulta)); o.resc=o.rd.total;
    o.fin=r2(o.inv+o.contas+o.moedas); o.bens=r2(o.imovel+o.carro); o.total=r2(o.fin+o.fgts+o.bens+((S.pat?.somaResc??true)?o.resc:0)); l.push(o);
  }
  return l;
}
const CORES_PAT=[['inv','Investimentos','#4c8dff'],['imovel','Apartamento','#e0a93b'],['fgts','FGTS','#2fbf8f'],['resc','Rescisão','#e07a3f'],['carro','Carro','#b06fd8'],['contas','Conta corrente','#e86a6a'],['moedas','Moedas','#4ec3d9']];
// anos antigos começam fechados; o corrente e o seguinte, abertos
let patFechados={};
const patAberto=y=>patFechados[y]!==undefined?!patFechados[y]:+y>=new Date().getFullYear();
function tabelaPat(l,atual,comResc){
  // antes do início do portal só há aplicações e FGTS, vindos da planilha
  const antes=Object.entries(S.pat.historico||{}).filter(([m])=>m<INICIO).sort().map(([m,[inv,fgts,multa]])=>({m,inv,fgts,resc:multa,hist:true,caixa:null,bens:null,total:null}));
  const linhas=[...antes,...l.map(x=>({...x,caixa:x.contas+x.moedas}))];
  linhas.forEach(x=>x.apl=r2(x.inv+x.fgts));
  const v=n=>n===null||n===undefined?'—':nk(n);
  const var_=(n,ant)=>n===null||ant===null||ant===undefined||!ant?'<td></td>':`<td class="${n<ant?'neg':'pos'}">${pct(n/ant-1)}</td>`;
  const varAno=(n,ant)=>n===null||ant===null||ant===undefined||!ant?'<td></td>':`<td class="${n<ant?'neg':'pos'}">${pct(n/ant-1)}<small>${n<ant?'−':'+'}${nk(Math.abs(n-ant))}</small></td>`;
  const anos_=[...new Set(linhas.map(x=>x.m.slice(0,4)))];
  let corpo='', ult=null, fimAnt=null;
  for(const y of anos_){
    const doAno=linhas.filter(x=>x.m.startsWith(y+'-')), fim=doAno[doAno.length-1], aberto=patAberto(y), base=fimAnt||doAno[0];
    for(const x of doAno){
      if(aberto){const obs=S.pat.obsHist?.[x.m];
        corpo+=`<tr class="${x.fut?'fut':''} ${x.m===atual?'atual':''}"><td>${rotMes(x.m)}${x.semFoto?' *':''}${obs?`<small>${esc(obs)}</small>`:''}</td><td><b>${v(x.apl)}</b></td>${var_(x.apl,ult?.apl)}<td><b>${v(x.total)}</b></td>${var_(x.total,ult?.total)}<td>${v(x.inv)}</td><td>${v(x.fgts)}</td><td>${v(x.resc)}${x.hist?' ¹':''}</td><td>${v(x.caixa)}</td><td>${v(x.bens)}</td></tr>`}
      ult=x;
    }
    corpo+=`<tr class="ano ${fim.fut?'fut':''}" data-ano="${y}"><td>${aberto?'▾':'▸'} ${y}<small>${fimAnt?'sobre '+fimAnt.m.slice(0,4):'no ano'}${fim.fut?' · previsto':''}</small></td><td>${v(fim.apl)}</td>${varAno(fim.apl,base.apl)}<td>${v(fim.total)}</td>${varAno(fim.total,base.total)}<td>${v(fim.inv)}</td><td>${v(fim.fgts)}</td><td>${v(fim.resc)}</td><td>${v(fim.caixa)}</td><td>${v(fim.bens)}</td></tr>`;
    fimAnt=fim;
  }
  return `<div class="m">Toque na linha de um ano para abrir ou fechar. A linha do ano mostra a posição no último mês e a variação sobre o ano anterior.</div><div class="rola tpt" id="tpm"><table class="ev pt"><tr><th>Mês</th><th>Aplic.+FGTS</th><th>%</th><th>Total</th><th>%</th><th>Invest.</th><th>FGTS</th><th>Rescisão${comResc?'':' †'}</th><th>Caixa</th><th>Bens</th></tr>${corpo}</table></div>
  ${antes.length?'<div class="m">De '+rotMes(antes[0].m)+' a '+rotMes(antes[antes.length-1].m)+' a planilha só tem aplicações e FGTS, por isso o total fica em branco. ¹ Só a multa de 40%.</div>':'<div class="m">Falta importar o histórico da planilha.</div>'}${comResc?'':'<div class="m">† Rescisão não entra no total.</div>'}${l.some(x=>x.semFoto)?'<div class="m">* Caixa e bens repetem o valor de hoje: não há histórico deles.</div>':''}`;
}
// evolução pelos bens declarados em cada IRPF (31/12, a custo de aquisição)
function cardDeclarado(){
  const l=Object.entries(S.irpf?.anos||{}).filter(([,A])=>A.declarado).map(([y,A])=>{const o={y,im:0,ve:0,fin:0};for(const b of A.bens)o[/^01-/.test(b.cod)?'im':/^02-/.test(b.cod)?'ve':'fin']+=b.vf||0;o.t=r2(o.im+o.ve+o.fin);return o}).sort((a,b)=>a.y-b.y);
  if(!l.length)return'';
  const corpo=l.map((x,i)=>{const p=l[i-1];return`<tr data-irano="${x.y}"><td>${x.y}</td><td><b>${nk(x.t)}</b></td>${p&&p.t?`<td class="${x.t<p.t?'neg':'pos'}">${pct(x.t/p.t-1)}</td>`:'<td></td>'}<td>${nk(x.im)}</td><td>${nk(x.ve)}</td><td>${nk(x.fin)}</td></tr>`}).join('');
  return`<div class="card"><b>Patrimônio declarado no IR</b><div class="m">Posição em 31/12 de cada ano, pelos valores das declarações (custo, não valor de mercado; sem FGTS). Toque num ano para ver a declaração.</div>
  ${barras(l.map(x=>x.t),l.map(()=>'var(--a)'),l.map(x=>({t:x.y.slice(2)})),v=>(v/1e6).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1}),largGraf()).replace('class="graf"','class="graf cheio"')}<div class="m">Em milhões de reais.</div>
  <div class="rola tpt"><table class="ev pt dec"><tr><th>Ano</th><th>Total</th><th>%</th><th>Imóveis</th><th>Veículos</th><th>Aplic. e contas</th></tr>${corpo}</table></div></div>`;
}
const telaPat=mantemRolagem(desenhaPat);
function desenhaPat(){
  if(!S.inv||!S.pat){main.innerHTML='<div class="card">Carregando…</div>';return}
  sincFgts(); fotoPat();
  const l=seriePat(), hoje=ymHoje(), i=Math.max(0,l.findIndex(x=>x.m===hoje)), a=l[i], ant=l[i-1], ult=l[l.length-1];
  const pc=v=>a.total?(v/a.total*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'';
  const dif=v=>(v>=0?'+':'−')+inteiro(Math.abs(v));
  const irImovel=bemDoIr('01-11'), ganho=irImovel&&a.imovel?a.imovel-irImovel:null;
  const sub={inv:ativos().filter(x=>x.inst!=='FGTS'&&saldoEm(x,ultimoFechado())).length+' aplicações',fgts:'saldo na conta',resc:'se for demitido sem justa causa',contas:'saldo atual',moedas:'dólar e euro em reais',imovel:ganho===null?'':'no IR '+inteiro(irImovel)+' · '+dif(ganho),carro:''};
  const comResc=S.pat.somaResc??true, rd=a.rd;
  const quadros=CORES_PAT.map(([k,n,c])=>{const bem=BEM[k];return `<div class="pq" style="--q:${c}" ${bem?'':`data-ir="${k}"`}><span>${n}</span><b>${inteiro(a[k])}</b><small>${k==='resc'&&!comResc?'fora do total':pc(a[k])}${sub[k]?' · '+sub[k]:''}</small>${bem?campoMercado(k,'Valor de mercado'):''}</div>`}).join('');
  const agrupa=chave=>{const k=ultimoFechado(),o={};ativos().filter(x=>x.inst!=='FGTS').forEach(x=>{const v=saldoEm(x,k);if(v)o[chave(x)]=(o[chave(x)]||0)+v});return Object.entries(o).sort((p,q)=>q[1]-p[1])};
  const barrasH=lista=>{const t=lista.reduce((s,x)=>s+x[1],0),mx=Math.max(1,...lista.map(x=>x[1]));return lista.map(([n,v])=>`<div class="hb"><span>${esc(n)}</span><b>${inteiro(v)} <small>${Math.round(v/(t||1)*100)}%</small></b><i style="width:${v/mx*100}%"></i></div>`).join('')};
  const campo=patVer==='fin'?'fin':'total', fmt=v=>(v/1e6).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  main.innerHTML=`<div class="kpis">${kpi('Patrimônio total',inteiro(a.total),rotMes(a.m))}${kpi('Financeiro',inteiro(a.fin),'investimentos, contas e moedas')}${kpi('No mês',ant?dif(a.total-ant.total):'—',ant&&ant.total?pct(a.total/ant.total-1):'',ant&&a.total<ant.total?'neg':'pos')}${kpi('Previsto '+rotMes(ult.m),inteiro(ult.total),dif(ult.total-a.total)+' até lá','pos')}</div>
  <div class="card"><b>Do que é feito</b><div class="pbar">${CORES_PAT.filter(([k])=>k!=='resc'||comResc).map(([k,n,c])=>`<i style="flex:${Math.max(0,a[k])};background:${c}" title="${n} ${pc(a[k])}"></i>`).join('')}</div><div class="pqs">${quadros}</div></div>
  <div class="card resc"><div class="barra"><b>Rescisão sem justa causa</b><div class="pills seg">${[[0,'Fora do total'],[1,'Somar no total']].map(([v,n])=>`<button data-sr="${v}" class="${comResc===!!v?'on':''}">${n}</button>`).join('')}</div></div>
  <label class="merc anos"><span>Admissão</span><input type="month" data-adm value="${admissao()}"><b>${rd.anos} anos de casa</b></label>
  ${[['Aviso prévio indenizado',rd.dias+' dias · sem IR e INSS',rd.aviso],['13º proporcional',rd.avos+'/12 · líquido estimado',rd.liq13],['FGTS sobre aviso e 13º','depósito de 8%',rd.dep],['Multa de 40% do FGTS','conta da multa em Investimentos, mais o novo depósito',rd.multa],['Seguro-desemprego',SEGURO.parcelas+' parcelas de '+brl(SEGURO.valor),rd.seguro]].map(([n,s,v])=>`<div class="lp"><span>${n}<small>${s}</small></span><b>${inteiro(v)}</b></div>`).join('')}
  <label class="merc anos"><span>FGTS para fins rescisórios</span><input data-base data-din inputmode="numeric" value="${contaMulta()?nf(r2(saldoEm(contaMulta(),ultimoFechado())/.4)):''}" placeholder="0,00"></label>
  <div class="lp tot"><span><b>Total dos direitos</b></span><b>${inteiro(rd.total)}</b></div>
  <div class="m">Calculada mês a mês (coluna Rescisão abaixo): a multa cresce com os depósitos e o aviso ganha 3 dias a cada ano de casa. Base: salário bruto de ${brl(rd.bruto)} (Salário → Racional). Sem férias, consideradas em dia, e sem o salário do mês. No saque-aniversário o saldo do FGTS não é liberado na demissão: só a multa.</div></div>
  <div class="card"><div class="barra"><b>Evolução mês a mês</b><div class="pills seg">${[['total','Total'],['fin','Só financeiro']].map(([k,n])=>`<button data-pt="${k}" class="${patVer===k?'on':''}">${n}</button>`).join('')}</div></div>
  ${barras(l.map(x=>x[campo]),l.map(x=>x.fut?'color-mix(in srgb,var(--a) 40%,var(--c))':'var(--a)'),l.map(x=>({t:MES[+x.m.slice(5)-1].slice(0,3)})),fmt,largGraf()).replace('class="graf"','class="graf cheio"')}
  <div class="m">${rotMes(l[0].m)} a ${rotMes(ult.m)}, em milhões de reais. Barras claras são previsão: aplicações rendem pela taxa de cada uma e recebem os aportes programados; as contas seguem a planilha.</div></div>
  <div class="duo"><div class="card"><b>Investimentos por corretora</b>${barrasH(agrupa(x=>x.inst))}</div><div class="card"><b>Investimentos por tipo</b>${barrasH(agrupa(x=>x.tipo))}</div></div>
  <div class="card"><b>Mês a mês</b>${tabelaPat(l,a.m,comResc)}</div>${cardDeclarado()}`;
  main.querySelectorAll('[data-ano]').forEach(r=>r.onclick=e=>{e.stopPropagation();const y=r.dataset.ano;patFechados[y]=patAberto(y);const r0=main.querySelector('#tpm'),x=r0.scrollLeft,t=r0.scrollTop;telaPat();const r1=main.querySelector('#tpm');r1.scrollLeft=x;r1.scrollTop=t});
  main.querySelectorAll('[data-irano]').forEach(r=>r.onclick=e=>{e.stopPropagation();irAno=+r.dataset.irano;main.ownerDocument.querySelector('#menu [data-v="irpf"]').click()});
  main.querySelectorAll('[data-pt]').forEach(b=>b.onclick=e=>{e.stopPropagation();patVer=b.dataset.pt;telaPat()});
  main.querySelectorAll('[data-ir]').forEach(q=>q.onclick=e=>{e.stopPropagation();const v={inv:'invest',fgts:'fgts',moedas:'viagem',contas:'ano'}[q.dataset.ir];abrirPagina(v)});
  ligaMercado(telaPat);
  main.querySelectorAll('[data-sr]').forEach(b=>b.onclick=e=>{e.stopPropagation();S.pat.somaResc=b.dataset.sr==='1';gravarPat();telaPat()});
  const bs=main.querySelector('[data-base]'); bs.onfocus=()=>bs.select(); bs.onchange=()=>{const v=lerValor(bs.value);setTimeout(()=>{if(v!==null&&contaMulta()){informaFgts(null,v);gravarInv()}telaPat()},0)};
  main.querySelector('[data-adm]').onchange=e=>{const v=e.target.value;setTimeout(()=>{if(/^\d{4}-\d{2}$/.test(v)&&v<=ymHoje()){S.pat.admissao=v;gravarPat()}telaPat()},0)};
}
// declarações antigas: cada ano do arquivo substitui o mesmo ano no IRPF; os demais ficam como estão
async function aplicarDeclaracoes(d){
  if(!S.irpf)return avisar('Aguarde os dados carregarem e tente de novo.');
  const ys=Object.keys(d.anos||{}).sort(); if(!ys.length)return avisar('Arquivo sem declarações.');
  if(!await confirmar(`Importar ${ys.length} declarações (${ys[0]} a ${ys[ys.length-1]}) para o IRPF? Esses anos são substituídos. Nada mais é alterado.`))return;
  anoIr();
  for(const y of ys)S.irpf.anos[y]={fonte:'',cnpj:'',plrIr:0,aj:{},...d.anos[y]};
  gravarIr(); avisar('Declarações importadas. Veja em IRPF e em Patrimônio.');
}
// arquivo parcial: atualiza só apartamento e carro, preservando o restante
async function aplicarPatrimonio(d){
  if(!S.irpf||!S.pat)return avisar('Aguarde os dados carregarem e tente de novo.');
  if(!await confirmar(d.irpf?'Atualizar apartamento e carro no IRPF e no Patrimônio? Nada mais é alterado.':'Incluir o histórico no Patrimônio? Nada mais é alterado.'))return;
  anoIr();
  for(const y of Object.keys(d.irpf||{}).sort().reverse()){const A=anoIr(+y);
    for(const n of d.irpf[y]){let b=A.bens.find(x=>x.cod===n.cod);
      if(!b){const par=Object.values(S.irpf.anos).flatMap(z=>z.bens).find(x=>x.cod===n.cod);A.bens.push(b={id:par?.id||n.id,cod:n.cod,disc:'',cnpj:''})}
      const guarda=(String(b.disc||'').match(/(placa|renavam|iptu).*$/i)||[''])[0];
      b.disc=n.disc+(guarda?' · '+guarda:''); b.va=n.va; b.vf=n.vf}}
  Object.assign(S.pat,d.pat); if(d.irpf)gravarIr(); gravarPat(); avisar(d.irpf?'Apartamento e carro atualizados.':'Histórico incluído no Patrimônio.');
}
// ---------- testamento ----------
// nomes, bens e percentuais ficam no banco (meta/testamento), nunca no código
let testTempo=null; const testDoc={rg:'',cpf:'',placa:'',nac:'',prof:'',end:'',data:''};
let testValores=0; // só para imprimir: não é salvo
const gravarTest=()=>{clearTimeout(testTempo);testTempo=setTimeout(()=>gravar([['set','meta/testamento',S.test]]),700)};
async function aplicarTestamento(d){
  const a=S.test;
  if(a?.pessoas&&!await confirmar('Atualizar o testamento com o arquivo? Percentuais e ordens voltam aos do arquivo; seus valores são mantidos.'))return;
  const n=d.cfg;
  if(a?.pessoas){
    for(const k of ['valores','saldoCorte','vivos','regime','ipca','ipcaAte','terceiro'])if(a[k]!==undefined)n[k]=a[k];
    n.bens=n.bens.map(b=>{const v=a.bens.find(o=>o.id===b.id);return v?.comum!==undefined?{...b,comum:v.comum}:b});
  }
  S.test=n; await gravar([['set','meta/testamento',S.test]]); render(); avisar('Testamento carregado.'); atualizaIpca();
}
const tvivo=id=>S.test.vivos?.[id]!==false;
const tpes=id=>S.test.pessoas.find(p=>p.id===id);
const tnome=id=>id==='parentes'?'Parentes mais próximos':tpes(id)?.nome||tpes(id)?.curto||id;
const tcurto=id=>id==='parentes'?'Parentes próximos':tpes(id)?.curto||tnome(id);
const tgrupo=id=>S.test.grupos.find(g=>g.id===id);
const gvivos=id=>{for(const c of tgrupo(id).camadas){const v=c.m.filter(tvivo);if(v.length)return v}return[]};
const tregra=()=>S.test.regras.find(r=>r.com.every(g=>gvivos(g).length)&&r.sem.every(g=>!gvivos(g).length));
// guardado só durante o desenho da tela: montar a série do patrimônio é caro e o cálculo pede o valor milhares de vezes
let vaCache=null;
function valorAuto(b){
  if(!vaCache){vaCache=new Map();setTimeout(()=>vaCache=null)}
  if(!vaCache.has(b.fonte))vaCache.set(b.fonte,calcAuto(b));
  return vaCache.get(b.fonte);
}
function calcAuto(b){
  if(b.fonte==='imovel'||b.fonte==='carro')return S.pat?mercado(b.fonte):0;
  if(b.fonte==='inv'){if(!S.inv||!S.pat)return 0;const l=seriePat(),a=l.find(x=>x.m===ymHoje())||l[0];return a.fin}
  return 0;
}
const valorBem=b=>S.test.valores?.[b.id]??valorAuto(b);
const saldoCorte=()=>S.test.saldoCorte??S.pat?.historico?.[S.test.corte.slice(0,7)]?.[0]??0;
function calcTest(){
  const c=S.test, conj=c.pessoas.find(p=>p.papel==='conjuge'), conjV=conj&&tvivo(conj.id), T={}, add=(id,v)=>{T[id]=(T[id]||0)+v};
  let meacao=0,Hp=0,Hc=0,total=0; const bens=[];
  for(const b of c.bens){
    const V=valorBem(b)||0; total+=V;
    let part=b.fonte==='inv'?Math.min(V,saldoCorte()*(1+(c.ipca||0)/100)):b.comum?0:V;
    if(c.regime==='universal')part=0; if(c.regime==='separacao')part=V;
    const com=V-part, me=conjV?com/2:0, her=V-me; meacao+=me; Hp+=part; Hc+=com-me;
    let quem=[];
    if(b.fonte==='inv'){const r=tregra(); if(r)for(const[g,p]of Object.entries(!conjV&&r.pctSem||r.pct))for(const id of gvivos(g)){const n=gvivos(g).length;quem.push([id,her*p/100/n,{p,n,g:tgrupo(g).nome}])}}
    else{const g=b.ordem.find(g=>gvivos(g).length); if(g)for(const id of gvivos(g)){const n=gvivos(g).length;quem.push([id,her/n,{p:100,n,g:tgrupo(g).nome}])}}
    if(!quem.length){const vivos_=k=>c.pessoas.filter(p=>p.papel===k&&tvivo(p.id)), f=vivos_('filho').length?vivos_('filho'):vivos_('ascendente');quem=f.length?f.map(p=>[p.id,her/f.length,{p:100,n:f.length,g:'herdeiros da lei'}]):[['parentes',her,{p:100,n:1,g:'parentes, pela lei'}]]}
    quem.forEach(([id,v])=>add(id,v)); bens.push({b,V,part,me,her,quem});
  }
  // legítima: o mínimo que a lei reserva aos herdeiros necessários
  const H=Hp+Hc, R={}, filhos=c.pessoas.filter(p=>p.papel==='filho'&&tvivo(p.id)), pais=c.pessoas.filter(p=>p.papel==='ascendente'&&tvivo(p.id));
  if(filhos.length){const conc=conjV&&c.regime!=='universal'&&Hp>0;
    filhos.forEach(f=>R[f.id]=Hc/2/filhos.length+Hp/2/(filhos.length+(conc?1:0))); if(conc)R[conj.id]=Hp/2/(filhos.length+1)}
  else if(pais.length){const q=conjV?H/2/(pais.length>1?3:2):0; if(conjV)R[conj.id]=q; pais.forEach(p=>R[p.id]=(H/2-q)/pais.length)}
  else if(conjV)R[conj.id]=H/2;
  const ids=[...new Set([...c.pessoas.map(p=>p.id),...Object.keys(T)])];
  const M={}; for(const x of bens)for(const[id,v]of x.quem){M[id]??={};M[id][x.b.id]=(M[id][x.b.id]||0)+v}
  const orig=JSON.parse(JSON.stringify(M)), inv=new Set(c.bens.filter(b=>b.fonte==='inv').map(b=>b.id));
  const falta=ids.reduce((s,id)=>s+Math.max(0,(R[id]||0)-(T[id]||0)),0), exc={}, pool={};
  ids.forEach(id=>exc[id]=Math.max(0,(T[id]||0)-(R[id]||0)));
  let resta=falta;
  // primeiro os investimentos (de quem não é herdeiro necessário, depois de quem é); só então os bens
  for(const[ehInv,nec]of[[true,false],[true,true],[false,false],[false,true]]){
    if(resta<.005)break;
    const tem=ids.filter(id=>!!R[id]===nec&&exc[id]>0).map(id=>{const bs=Object.keys(M[id]||{}).filter(b=>inv.has(b)===ehInv), soma=bs.reduce((s,b)=>s+M[id][b],0);return{id,bs,soma,d:Math.min(exc[id],soma)}}).filter(x=>x.d>0);
    const S_=tem.reduce((s,x)=>s+x.d,0), tira=Math.min(resta,S_); if(!tira)continue;
    for(const x of tem){const q=tira*x.d/S_; for(const b of x.bs){const v=q*M[x.id][b]/x.soma;M[x.id][b]-=v;pool[b]=(pool[b]||0)+v} exc[x.id]-=q}
    resta-=tira;
  }
  if(falta>0)for(const id of ids){const f=Math.max(0,(R[id]||0)-(T[id]||0)); if(f){M[id]??={};for(const[b,v]of Object.entries(pool))M[id][b]=(M[id][b]||0)+v*f/falta}}
  const linhas=ids.map(id=>{const me=conjV&&id===conj.id?meacao:0,lei=Object.values(M[id]||{}).reduce((a,v)=>a+v,0);return{id,texto:(T[id]||0)+me,lei:lei+me,me,min:R[id]||0,final:M[id]||{},orig:orig[id]||{}}}).filter(x=>x.texto>.5||x.lei>.5).sort((a,b)=>b.lei-a.lei);
  return{bens,total,meacao,H,Hp,Hc,linhas,falta,conjV,pais:pais.length,filhos:filhos.length,legitima:Object.values(R).reduce((a,b)=>a+b,0)};
}
// IPCA acumulado desde o mês do corte (Banco Central, série 433), buscado a cada entrada na tela
let ipcaFalhou=false, ipcaEm=0;
async function atualizaIpca(){
  const c=S.test; if(!c?.corte)return;
  try{
    const [a,m]=c.corte.split('-');
    const r=await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados?formato=json&dataInicial=01/${m}/${a}`,{signal:AbortSignal.timeout(10000)});
    const l=await r.json(), fator=l.reduce((f,x)=>f*(1+Number(x.valor)/100),1);
    if(!l.length||!Number.isFinite(fator))throw 0;
    const ipca=Math.round((fator-1)*10000)/100, ate=l.at(-1).data.slice(3); ipcaFalhou=false; ipcaEm=Date.now();
    if(S.test.ipca!==ipca||S.test.ipcaAte!==ate){S.test.ipca=ipca;S.test.ipcaAte=ate;gravarTest()}
  }catch{ipcaFalhou=true}
  if(!dlg.open&&!main.contains(document.activeElement?.closest?.('input'))){if(view==='testcfg')telaTestCfg();else if(view==='testfim')telaTestFim()}
}
const irTest=(v,txt)=>`<div class="tacoes"><button type="button" class="pri" data-ir-test="${v}">${txt}</button></div>`;
const ligaIrTest=()=>main.querySelectorAll('[data-ir-test]').forEach(b=>b.onclick=e=>{e.stopPropagation();abrirPagina(b.dataset.irTest);scrollTo(0,0)});
const semTest=()=>{main.innerHTML=`<div class="card"><b>Testamento</b><p class="m">Carregue o arquivo testamento.json que te enviei. Os nomes e percentuais ficam só no seu banco de dados.</p><input type="file" id="tarq" accept=".json"></div>`;$('#tarq').onchange=e=>importar(e.target.files[0])};
function resultadoTest(){
  const r=calcTest(), real=n=>inteiro(n), c=S.test;
  const semCorte=c.bens.some(b=>b.fonte==='inv')&&!saldoCorte()&&c.regime==='parcial';
  return `${semCorte?'<div class="card tavisa">⚠ Informe o saldo investido na data de corte. Sem ele, todo o investimento é tratado como bem comum.</div>':''}
  <div class="card tok"><b>${r.falta>.5?'⚖ Ajuste de '+real(r.falta)+' para respeitar a lei':'✓ Este cenário respeita a lei'}</b><div class="m">Herança: ${real(r.H)} · reservado por lei: ${real(r.legitima)} · livre para você dispor: ${real(r.H-r.legitima)}</div></div>
  <div class="card"><b>Quanto cada um recebe</b><table class="ttab"><tr><th></th><th>Seus percentuais</th><th>Como fica pela lei</th></tr>
  ${r.linhas.map(x=>`<tr><th>${esc(tcurto(x.id))}${x.me?`<small>inclui meação ${real(x.me)}</small>`:''}</th><td>${real(x.texto)}</td><td class="${Math.abs(x.lei-x.texto)>.5?'muda':''}">${real(x.lei)}</td></tr>`).join('')}
  <tr class="tt"><th>Total</th><td>${real(r.total)}</td><td>${real(r.total)}</td></tr></table>${r.meacao?`<div class="m">A meação é só de ${esc(tcurto(c.pessoas.find(p=>p.papel==='conjuge').id))}, não dos dependentes. Ela alcança os rendimentos e o que foi poupado do salário no casamento.</div>`:''}</div>`;
}
function telaTestCfg(){
  if(!S.test?.pessoas)return semTest();
  adequaTest();
  const c=S.test, y=scrollY, pill=(at,on,txt)=>`<button type="button" ${at} class="${on?'on':''}">${txt}</button>`, regra=tregra(), rot=g=>g.map(x=>tgrupo(x).nome).join(' + ');
  const conjN=esc(tcurto(c.pessoas.find(p=>p.papel==='conjuge').id));
  const faixa=(r,i,sem,duas)=>{const g=Object.keys(r.pct), v=r[chave(sem)]||r.pct;return `${duas?`<div class="tsit">${sem?`Se ${conjN} faltar`:`Com ${conjN} viva`}</div>`:''}<input type="range" min="0" max="100" step="1" value="${v[g[0]]}" data-tr="${i}" data-sem="${sem?1:0}"><div class="tpc">${g.map(x=>`<span>${esc(tgrupo(x).nome)} <b data-tl="${i}-${sem?1:0}-${x}">${v[x]}%</b></span>`).join('')}</div><div id="tlei-${i}-${sem?1:0}">${leiRegra(r,i,sem)}</div>`};
  const bem=b=>{const auto=valorAuto(b), v=c.valores?.[b.id];return `<div class="tbem"><b>${esc(b.nome)}</b><label class="merc"><span>${v==null&&auto?'do portal':'valor'}</span><i>R$</i><input data-tv="${b.id}" data-din inputmode="numeric" value="${valorBem(b)?nf(valorBem(b)):''}" placeholder="0,00"></label>
    ${b.fonte==='inv'?`<label class="merc"><span>saldo em ${c.corte.split('-').reverse().join('/')}</span><i>R$</i><input data-tc="saldoCorte" data-din inputmode="numeric" value="${saldoCorte()?nf(saldoCorte()):''}" placeholder="0,00"></label><div class="tipca">Inflação desde então (IPCA): <b>${(c.ipca||0).toLocaleString('pt-BR',{maximumFractionDigits:2})}%</b><div class="m">${ipcaFalhou?'Não consegui atualizar agora. Usando o último valor.':c.ipcaAte?`Banco Central, até ${c.ipcaAte}${ipcaEm?' · consultado em '+quando(ipcaEm):''}`:'Atualizando…'}</div></div>`
    :`<div class="pills seg">${pill(`data-tb="${b.id}" data-v="0"`,!b.comum,'Só meu')}${pill(`data-tb="${b.id}" data-v="1"`,b.comum,'Do casal')}</div><div class="m">Quem fica, por ordem (toque para pôr em 1º)</div><div class="pills seg rolar">${b.ordem.map((g,i)=>pill(`data-to="${b.id}" data-g="${g}"`,i===0,(i+1)+'º '+esc(tgrupo(g).nome))).join('')}</div>`}</div>`};
  main.innerHTML=`${irTest('testfim','Ver o texto final →')}<div class="card"><b>Os grupos</b>${c.grupos.map(g=>`<div class="tgr"><b>${esc(g.nome)}</b>${g.camadas.map((k,i)=>`<div>${i?'<small>na falta, </small>':''}${k.m.map(id=>esc(tnome(id))).join(' e ')}</div>`).join('')}${g.camadas.some(k=>k.m.length>1)?'<small>dividem em partes iguais; se faltar um, o outro fica com tudo</small>':''}</div>`).join('')}</div>
  <div id="tres">${resultadoTest()}</div>
  <div class="card"><b>Percentuais dos investimentos</b>${c.regras.map((r,i)=>{const g=Object.keys(r.pct);return `<div class="treg ${r===regra?'on':''}"><div>${esc(rot(r.com))}${r===regra?' · <b>cenário atual</b>':''}</div>${g.length>1?(usaSem(r)?[false,true]:[false]).map(sem=>faixa(r,i,sem,usaSem(r))).join(''):`<div class="m">100% ${esc(tgrupo(g[0]).nome)}</div>`}</div>`}).join('')}</div>
  <div class="card"><b>Cenário: quem está vivo</b><div class="m">Toque para simular a falta de alguém.</div><div class="pills seg tviv">${c.pessoas.map(p=>pill(`data-tp="${p.id}"`,tvivo(p.id),esc(p.curto))).join('')}</div>
    ${c.pessoas.filter(p=>p.papel==='filho').map(p=>`<label>Nome completo do filho</label><input data-tn="${p.id}" value="${esc(p.nome)}">`).join('')}</div>
  <div class="card"><b>Bens</b><div class="m">Regime do casamento (confira na certidão)</div><div class="pills seg rolar">${[['parcial','Comunhão parcial'],['universal','Comunhão universal'],['separacao','Separação total']].map(([k,n])=>pill(`data-trg="${k}"`,c.regime===k,n)).join('')}</div>${c.bens.map(bem).join('')}</div>
  ${c.alertas?.length?`<div class="card"><b>Furos encontrados no seu texto</b><ol class="tal">${c.alertas.map(a=>`<li>${esc(a)}</li>`).join('')}</ol></div>`:''}`;
  ligaIrTest();
  const ligaFix=()=>main.querySelectorAll('[data-tfix]').forEach(b=>b.onclick=e=>{e.stopPropagation();const r=c.regras[b.dataset.tfix];r[b.dataset.sem==='1'?'manualSem':'manual']=false;gravarTest();telaTestCfg()});
  const muda=()=>{gravarTest();telaTestCfg()}, q=s=>main.querySelectorAll(s);
  ligaFix();
  q('[data-tr]').forEach(e=>e.oninput=()=>{const i=e.dataset.tr,r=c.regras[i],g=Object.keys(r.pct),sem=e.dataset.sem==='1',n=sem?1:0;r.base??={...r.pct};r[sem?'manualSem':'manual']=true;const v=r[chave(sem)]={[g[0]]:+e.value,[g[1]]:100-e.value};g.forEach(x=>main.querySelector(`[data-tl="${i}-${n}-${x}"]`).textContent=v[x]+'%');$(`#tlei-${i}-${n}`).innerHTML=leiRegra(r,i,sem);ligaFix();$('#tres').innerHTML=resultadoTest();gravarTest()});
  q('[data-tp]').forEach(e=>e.onclick=x=>{x.stopPropagation();c.vivos={...c.vivos,[e.dataset.tp]:!tvivo(e.dataset.tp)};muda()});
  q('[data-trg]').forEach(e=>e.onclick=x=>{x.stopPropagation();c.regime=e.dataset.trg;muda()});
  q('[data-tb]').forEach(e=>e.onclick=x=>{x.stopPropagation();c.bens.find(b=>b.id===e.dataset.tb).comum=e.dataset.v==='1';muda()});
  q('[data-to]').forEach(e=>e.onclick=x=>{x.stopPropagation();const b=c.bens.find(b=>b.id===e.dataset.to);b.ordem=[e.dataset.g,...b.ordem.filter(g=>g!==e.dataset.g)];muda()});
  q('[data-tv]').forEach(e=>{e.onfocus=()=>e.select();e.onchange=()=>{const v=lerValor(e.value);c.valores={...c.valores};if(v===null)delete c.valores[e.dataset.tv];else c.valores[e.dataset.tv]=v;gravarTest();setTimeout(telaTestCfg,0)}});
  q('[data-tc]').forEach(e=>{e.onfocus=()=>e.select();e.onchange=()=>{const k=e.dataset.tc,v=lerValor(e.value.replace('%',''));if(v===null)delete c[k];else c[k]=v;gravarTest();setTimeout(telaTestCfg,0)}});
  q('[data-tn]').forEach(e=>e.onchange=()=>{tpes(e.dataset.tn).nome=e.value.trim();gravarTest()});
  scrollTo(0,y);
}
function textoTest(){
  const c=S.test, d=testDoc, lac=(v,n)=>v.trim()?esc(v.trim()):`<mark>[${n}]</mark>`, dt=s=>s.split('-').reverse().join('/');
  const e_=l=>l.length>1?l.slice(0,-1).join(', ')+' e '+l.at(-1):l[0]||'';
  const nm=id=>tpes(id).nome?esc(tpes(id).nome):`<mark>[nome completo: ${esc(tpes(id).curto)}]</mark>`;
  const conj=c.pessoas.find(p=>p.papel==='conjuge'), filhos=c.pessoas.filter(p=>p.papel==='filho'), pais=c.pessoas.filter(p=>p.papel==='ascendente');
  const regime={parcial:'da comunhão parcial de bens',universal:'da comunhão universal de bens',separacao:'da separação total de bens'}[c.regime];
  const G=g=>esc(tgrupo(g).nome), AO=g=>(tgrupo(g).a||'ao')+' '+G(g), DE=g=>(tgrupo(g).de||'do')+' '+G(g), ordem=o=>o.map((g,i)=>(i?'na falta de todos os anteriores, ':'')+AO(g)).join('; ');
  const cl=(t,...p)=>`<h3>${t}</h3>${p.map(x=>`<p>${x}</p>`).join('')}`;
  const outros=c.bens.filter(b=>b.fonte!=='inv');
  const mn=c.menor, grupoCur=m=>e_(m.map(nm)), terceiro=lac(c.terceiro||'','nome do terceiro curador');
  return `<h2>TESTAMENTO</h2><p style="text-align:center">Declaração de última vontade</p>
  <p>Eu, ${esc(c.testador)}, ${lac(d.nac,'nacionalidade')}, ${lac(d.prof,'profissão')}, portador do RG nº ${lac(d.rg,'RG')}, inscrito no CPF sob o nº ${lac(d.cpf,'CPF')}, residente e domiciliado em ${lac(d.end,'endereço completo')}, casado com ${nm(conj.id)} sob o regime ${regime} desde ${dt(c.casamento)}, em pleno gozo das minhas faculdades mentais e livre de qualquer coação, declaro neste documento a minha última vontade quanto à partilha dos meus bens.</p>
  ${cl('1. Revogação','Revogo todos os testamentos e documentos de partilha que fiz anteriormente.')}
  ${cl('2. Família',`Declaro que sou casado com ${nm(conj.id)}${filhos.length?`, que tenho como descendente ${e_(filhos.map(p=>nm(p.id)))}`:''}${filhos.length?'':', que não tenho filhos nem dependentes'}${pais.length?` e que são meus pais ${e_(pais.map(p=>nm(p.id)))}`:''}.`)}
  ${cl('3. Meação e legítima',`A meação sobre os bens comuns pertence exclusivamente a ${nm(conj.id)}, por direito próprio, e não aos seus descendentes. Ela não integra esta disposição e abrange os bens adquiridos durante o casamento, os rendimentos dos investimentos e o que foi poupado do salário no período.`,`Este testamento respeita a legítima dos herdeiros necessários (arts. 1.845 e 1.846). O que for atribuído a herdeiro necessário serve primeiro para compor a sua legítima. Se a divisão aqui prevista não bastar para completá-la, determino, na forma do art. 1.967, § 2º, que a diferença saia nesta ordem, sempre em proporção e só no necessário: primeiro dos investimentos destinados a quem não é herdeiro necessário; depois dos investimentos que excederem a legítima de quem é; e somente então dos demais bens.`)}
  ${cl('4. Beneficiários',...c.grupos.map(g=>`<b>${esc(g.nome)}</b>: ${g.camadas.map((k,i)=>(i?'na falta, ':'')+e_(k.m.map(nm))).join('; ')}. Os que estiverem na mesma posição dividem em partes iguais, e a parte de quem falecer antes de mim, renunciar ou não puder receber passa aos demais da mesma posição.`),'Um grupo só recebe se ao menos um de seus integrantes estiver vivo na data do meu falecimento.')}
  ${cl('5. Imóveis, veículo e outros bens',...outros.map(b=>(b.clausula||`${b.texto.includes('{matricula}')?'O '+b.nome[0].toLowerCase()+b.nome.slice(1):b.texto}: deixo ${ordem(b.ordem)}.`).replace('{resto}',()=>ordem(b.ordem.slice(1))).replace('{placa}',()=>lac(d.placa,'placa'))),conj?'O direito real de habitação do cônjuge sobre o imóvel de residência da família fica preservado (art. 1.831).':'')}
  ${cl('6. Investimentos',`Consideram-se investimentos todos os saldos em contas, aplicações, ações, fundos, moedas e demais ativos financeiros, no Brasil ou no exterior, existentes na data do meu falecimento, incluindo os mantidos em ${e_(c.instituicoes.map(esc))} e em quaisquer outras instituições. Respeitadas a meação e a legítima, a parte que me couber será assim dividida:`,
    ...(c.regime==='parcial'?[`Para esta partilha, o saldo existente em ${dt(c.corte)}, véspera do casamento, corrigido pelo IPCA até o meu falecimento, é bem particular meu (se o saldo existente for menor, considera-se o existente). O que exceder esse valor é bem comum: metade cabe a ${nm(conj.id)} como meação, e a outra metade, que é minha, segue as mesmas proporções abaixo.`]:[]),
    ...c.regras.map((r,i)=>`${String.fromCharCode(97+i)}) havendo sobrevivente ${e_(r.com.map(DE))}${r.sem.length?`, e nenhum ${e_(r.sem.map(DE))}`:''}: ${e_(Object.entries(r.pct).map(([g,p])=>`${p}% ${AO(g)}`))}${r.pctSem&&usaSem(r)&&Object.keys(r.pct).some(g=>r.pct[g]!==r.pctSem[g])?`; porém, se ${nm(conj.id)} não me sobreviver, ${e_(Object.entries(r.pctSem).map(([g,p])=>`${p}% ${AO(g)}`))}`:''};`))}
  ${cl('7. Demais bens e falta de beneficiários',`Os bens não mencionados seguem esta ordem: ${ordem(c.bens.find(b=>b.id==='outros').ordem)}.`,'Somente se faltarem todos os beneficiários deste documento, os bens passam aos meus parentes mais próximos, na ordem de vocação hereditária (art. 1.829).')}
  ${cl('8. Beneficiário menor',mn?`O único beneficiário menor de idade é ${mn.rotulo} ${nm(mn.id)}. Enquanto for menor, o que ele receber será administrado por ${mn.curadores.map((k,i)=>(i?'na falta, por ':'')+grupoCur(k.m)).join('; ')}; se todos eles faltarem, por ${terceiro}. Nomeio-os, nessa ordem, curadores especiais (art. 1.733, § 2º).`:`Os bens deixados a beneficiário menor de 18 anos serão administrados até a maioridade por ${terceiro}, que nomeio curador especial (art. 1.733, § 2º).`)}
  ${cl('9. Pedido à minha família','Quero que este documento seja cumprido mesmo que eu não o tenha registrado em cartório. Peço à minha família e a todos os beneficiários que façam valer o que está escrito aqui, inclusive formalizando por acordo entre si, no inventário, tudo o que a lei não garantir por si só.')}
  <p>${esc(c.cidade)}, ${lac(d.data,'data da assinatura')}.</p><p class="ass">______________________________<br>${esc(c.testador)}</p>`;
}
const membrosDe=g=>tgrupo(g).camadas.flatMap(k=>k.m);
const temConj=r=>{const j=S.test.pessoas.find(p=>p.papel==='conjuge');return r.com.some(g=>membrosDe(g).includes(j.id))};
function cenario(r,semConj){
  const c=S.test, salvo=c.vivos, vivos={}, j=c.pessoas.find(p=>p.papel==='conjuge');
  r.sem.forEach(g=>membrosDe(g).forEach(id=>vivos[id]=false)); if(semConj)vivos[j.id]=false;
  c.vivos=vivos; try{return calcTest()}finally{c.vivos=salvo}
}
// um percentual só por situação: o mais próximo do documento que respeita a lei (com o cônjuge vivo)
const prontoTest=()=>!!(S.inv&&S.pat&&S.irpf)&&(S.test.regime!=='parcial'||saldoCorte()>0)&&S.test.bens.some(b=>b.fonte==='inv'&&valorBem(b)>0);
const chave=sem=>sem?'pctSem':'pct';
// a situação continua valendo sem o cônjuge (o grupo dele tem substitutos)? então tem percentual próprio
function usaSem(r){
  if(Object.keys(r.pct).length<2||!temConj(r))return false;
  const c=S.test, salvo=c.vivos, vivos={}; r.sem.forEach(g=>membrosDe(g).forEach(id=>vivos[id]=false)); vivos[c.pessoas.find(p=>p.papel==='conjuge').id]=false;
  c.vivos=vivos; try{return tregra()===r}finally{c.vivos=salvo}
}
function faltaCom(r,p,sem){const g=Object.keys(r.pct), k=chave(sem), salvo=r[k]; r[k]={[g[0]]:p,[g[1]]:100-p}; try{return cenario(r,sem).falta}finally{if(salvo===undefined)delete r[k];else r[k]=salvo}}
const assinTest=()=>{const c=S.test;return JSON.stringify([VERSAO,c.regime,c.ipca,saldoCorte(),c.bens.map(b=>[b.id,valorBem(b),b.comum,b.ordem]),c.pessoas.map(p=>[p.id,p.papel]),c.grupos.map(g=>g.camadas),c.regras.map(x=>[x.com,x.sem,x.base||x.pct])])};
function pctCorreto(r,sem){
  const c=S.test, assin=assinTest(), k=c.regras.indexOf(r)+(sem?'s':'c');
  if(c.calc?.assin!==assin)c.calc={assin,r:{}};
  if(!c.calc.r[k]){c.calc.r[k]=buscaPct(r,sem);gravarTest()}
  return c.calc.r[k];
}
function buscaPct(r,sem){
  const g=Object.keys(r.pct), base=(r.base||r.pct)[g[0]];
  let melhor=base, menor=Infinity;
  for(let d=0;d<=100;d++)for(const p of d?[base-d,base+d]:[base]){
    if(p<0||p>100)continue; const f=faltaCom(r,p,sem);
    if(f<.5)return{p,falta:0};
    if(f<menor-.5){menor=f;melhor=p}
  }
  return{p:melhor,falta:menor};
}
// aplica o percentual legal nas situações que você não mexeu à mão
function adequaTest(){
  if(!prontoTest())return;
  let mudou=false;
  for(const r of S.test.regras){
    const g=Object.keys(r.pct); if(g.length<2)continue;
    if(!r.base){r.base={...r.pct};mudou=true}
    for(const sem of usaSem(r)?[false,true]:[false]){
      const k=chave(sem); if(r[sem?'manualSem':'manual']&&r[k])continue;
      const {p}=pctCorreto(r,sem); if(p!==r[k]?.[g[0]]){r[k]={[g[0]]:p,[g[1]]:100-p};mudou=true}
    }
  }
  if(mudou)gravarTest();
}
function leiRegra(r,i,sem){
  const g=Object.keys(r.pct); if(g.length<2)return'';
  if(!prontoTest())return'<div class="m">Preencha os valores para conferir a lei.</div>';
  const c=pctCorreto(r,sem), atual=(r[chave(sem)]||r.pct)[g[0]], par=p=>`${esc(tgrupo(g[0]).nome)} <b>${p}%</b> · ${esc(tgrupo(g[1]).nome)} <b>${100-p}%</b>`, botao=`<button type="button" class="tfix" data-tfix="${i}" data-sem="${sem?1:0}">Usar o correto</button>`;
  const falta=faltaCom(r,atual,sem);
  if(falta>c.falta+.5)return `<div class="talerta">⚠ Assim fere a lei. O correto seria ${par(c.p)}.${botao}</div>`;
  if(c.falta>.5)return `<div class="talerta">⚠ Só o percentual não basta: faltam ${inteiro(c.falta)}, que saem dos outros bens pela cláusula do item 3.</div>`;
  if(atual!==c.p)return `<div class="m">✓ Respeita a lei. O mais próximo do seu documento é ${par(c.p)}.${botao}</div>`;
  const b=r.base?.[g[0]];
  return `<div class="m">✓ Respeita a lei${b!=null&&b!==atual?` (no seu documento: ${b}% e ${100-b}%)`:''}</div>`;
}
// valores de hoje em cada situação do item 6 (só informativo)
// de onde vem cada valor, em forma de conta: meação, herança, reserva da lei e cada pessoa
function racionalTest(x){
  const c=S.test, $v=inteiro, cn=esc(tcurto(c.pessoas.find(p=>p.papel==='conjuge').id)), dia=c.corte.split('-').reverse().join('/');
  const ipca=c.ipca||0, legit=x.legitima, livre=x.H-legit, bens=x.bens.filter(q=>q.V>.5);
  const soma=l=>l.length>1?` <small>${l.map($v).join(' + ')}</small>`:'';
  // uma linha de conta: o que é, como se calcula e o resultado
  const L=(rot,conta,v,cls='',pq='')=>`<tr class="${cls}"><th>${rot}${conta?`<small class="cta">${conta}</small>`:''}${pq?`<small>${pq}</small>`:''}</th><td>${v==null?'':$v(v)}</td></tr>`;
  const T=linhas=>`<table class="conta">${linhas.join('')}</table>`;
  const origem=b=>c.valores?.[b.id]!=null?'valor que você informou':'valor calculado pelo portal';
  const t1=bens.map(q=>{const b=q.b, com=q.V-q.part, l=[L(`<b>${esc(b.nome)}</b>`,'',q.V,'cab',`Quanto vale hoje: ${origem(b)}.`)];
    if(b.fonte==='inv'&&c.regime==='parcial'){
      l.push(L('Seu, de antes do casamento',`saldo em ${dia}: ${$v(saldoCorte())} × ${(1+ipca/100).toLocaleString('pt-BR',{maximumFractionDigits:4})} (IPCA de ${ipca.toLocaleString('pt-BR',{maximumFractionDigits:2})}%)`,q.part,'','O que você já tinha ao casar continua só seu na comunhão parcial (art. 1.659, I). A correção pela inflação mantém o poder de compra.'));
      l.push(L('Do casal',`${$v(q.V)} − ${$v(q.part)}`,com,'','Tudo o que passou disso foi ganho no casamento, inclusive rendimentos, e é dos dois (arts. 1.658 e 1.660).'));
    }else if(com>.5)l.push(L('Bem do casal','',com,'','Está marcado como comprado no casamento, por isso é dos dois.'));
    if(x.conjV&&com>.5)l.push(L(`Meação de ${cn}`,`${$v(com)} ÷ 2`,q.me,'soma',`Metade do que é do casal já é de ${cn}. Não é herança.`));
    l.push(L('Vira herança',q.me>.5?`${$v(q.V)} − ${$v(q.me)}`:com>.5?'o valor inteiro':'o valor inteiro',q.her,'soma',q.me>.5?'É a sua parte: só ela é distribuída pelo testamento.':!x.conjV&&com>.5?`${cn} já teria falecido, então não há meação a separar.`:'Bem só seu: não há meação.'));
    return T(l)}).join('');
  const tot=T([L('Todos os bens',bens.map(q=>$v(q.V)).join(' + '),x.total,'','Soma dos valores de cada bem acima.'),
    L(`Meação de ${cn}`,x.conjV?bens.filter(q=>q.me>.5).map(q=>`${$v(q.me)} (${esc(q.b.nome)})`).join(' + ')||'não há bem do casal':`${cn} já teria falecido`,x.meacao,'soma',x.conjV?'Soma das metades calculadas bem a bem.':'Sem cônjuge vivo não há meação.'),
    L('Herança',`${$v(x.total)} − ${$v(x.meacao)}`,x.H,'soma','O que é seu para deixar: os bens menos a parte que já é do cônjuge.')]);
  const nec=x.linhas.filter(y=>y.min>.5);
  const conta=y=>{const n=nec.length; if(x.pais)return `${$v(legit)} ÷ ${x.conjV?(x.pais>1?3:2):x.pais}`; return n>1?`parte de ${$v(legit)}`:'a reserva inteira'};
  const lei=x.filhos?'Há filhos: metade da herança é deles, com a parte do cônjuge conforme o art. 1.829, I.'
    :x.pais?(x.conjV?`Sem filhos, ${cn} divide a reserva com seus pais em partes iguais (arts. 1.829, II, e 1.837).`:`Sem ${cn}, a reserva é dos seus pais (art. 1.829, II).`)
    :x.conjV?`Sem filhos nem pais, a reserva é toda de ${cn}.`:'Não há herdeiro obrigatório: toda a herança é livre.';
  const t2=`<p>${lei}</p>`+T([L('Reservado por lei',legit?`metade da herança: ${$v(x.H)} ÷ 2 (art. 1.846)`:'',legit,'soma','Metade que o testamento não pode tirar dos herdeiros obrigatórios (os necessários).'),
    ...nec.map(y=>L(`Mínimo de ${esc(tcurto(y.id))}`,conta(y),y.min,'','Fatia da reserva que a lei garante a essa pessoa. Ela não pode receber menos de herança.')),L('Livre: você dá a quem quiser',`${$v(x.H)} − ${$v(legit)}`,livre,'soma','A outra parte da herança, sem destino obrigatório.')]);
  const falta=nec.filter(y=>y.min-(y.texto-y.me)>.5), cede=x.linhas.filter(y=>y.texto-y.lei>.5);
  const t3=x.falta>.5?`<p><b>O documento não cumpre a reserva</b> em ${$v(x.falta)}. O item 3 manda completar tirando primeiro dos investimentos de quem não é herdeiro obrigatório:</p>`+T([
    ...falta.map(y=>L(`Falta para ${esc(tcurto(y.id))}`,`${$v(y.min)} − ${$v(y.texto-y.me)}`,y.min-(y.texto-y.me),'','Mínimo da lei menos o que o documento dá.')),
    ...cede.map(y=>L(`Sai de ${esc(tcurto(y.id))}`,`de ${$v(y.texto)} para ${$v(y.lei)}`,y.texto-y.lei,'','Quanto essa pessoa cede para completar o mínimo dos outros.'))]):'';
  const pessoas=x.linhas.map(y=>{
    const meu=y.texto-y.me, final=y.lei-y.me, R=y.min, teto=R+livre, nome=esc(tcurto(y.id)), partes=[], vals=[];
    if(y.me>.5){partes.push(L('Meação','calculada no quadro do começo do anexo',y.me,'','Já é dela por ter sido ganho no casamento; o testamento não mexe.'));vals.push(y.me)}
    for(const q of bens)for(const [id,v,o] of q.quem)if(id===y.id&&v>.5){vals.push(v);
      partes.push(L(esc(q.b.nome),`${$v(q.her)} × ${o.p}% (${esc(o.g)})${o.n>1?` ÷ ${o.n} pessoas`:''}`,v,'',(q.b.fonte==='inv'?`Herança dos investimentos vezes o percentual que você deu ao ${esc(o.g)} nesta situação`:`Você deixou este bem ao ${esc(o.g)}, o primeiro da sua ordem com alguém vivo`)+(o.n>1?`; dividido em partes iguais entre ${o.n}.`:'.')))}
    const res=[L('Total pelo documento',vals.length>1?vals.map($v).join(' + '):'',y.texto,'soma','Tudo o que chega a essa pessoa com o que você escreveu.')];
    const conf=[];
    if(y.me>.5)conf.push(L('Só a herança, sem a meação',`${$v(y.texto)} − ${$v(y.me)}`,meu,'','A lei compara o mínimo e o máximo só com a herança.'));
    conf.push(L('Mínimo da lei',R>.5?conta(y):'',R,'',R>.5?'Calculado em "O que a lei reserva".':'Não é herdeiro obrigatório: a lei não garante nada.'));
    conf.push(L('Máximo que pode receber de herança',R>.5?`mínimo ${$v(R)} + livre ${$v(livre)}`:'toda a parte livre',teto,'',R>.5?'O que já é garantido mais toda a parte livre, se você a desse só a essa pessoa.':'Só pode vir da parte livre, que é dividida com quem mais você quiser beneficiar.'));
    const fora=R>.5?meu<R-.5:meu-final>.5&&meu>teto+.5||meu-final>.5;
    const frase=R>.5&&meu<R-.5?`⚠ Fora da lei: faltam ${$v(R-meu)} (${$v(R)} − ${$v(meu)}).`
      :fora?`⚠ Fora da lei: ${$v(meu-final)} precisam sair para completar o mínimo de outra pessoa.`
      :`✓ Dentro da lei. ${meu>=teto-.5?'Já está no máximo.':`Ainda caberia ${$v(teto-meu)} (${$v(teto)} − ${$v(meu)}), se outra pessoa receber menos.`}`;
    const aj=Math.abs(final-meu)>.5?T([L('Total depois do ajuste da lei',`${$v(y.texto)} ${y.lei>y.texto?'+':'−'} ${$v(Math.abs(y.lei-y.texto))}`,y.lei,'soma',y.lei>y.texto?'Recebe a mais para completar o mínimo.':'Cede para completar o mínimo de outra pessoa.')]):'';
    return `<div class="rpes"><h4>${nome}</h4>${T(partes.length?[...partes,...res]:res)}${T(conf)}<p class="sit">${frase}</p>${aj}</div>`}).join('');
  return{bens:`${t1}<h4>Somando</h4>${tot}`,cena:`<div class="racional"><p><small>Meação e herança: ver o quadro ${x.conjV?`com ${cn} viva`:`sem ${cn}`}, no começo do anexo. Herança neste caso: ${$v(x.H)}.</small></p>
  <h4>1. O que a lei reserva</h4>${t2}${t3}<h4>2. Quanto cada um recebe e por quê</h4>${pessoas}<p><small>Valores arredondados para reais; a soma pode diferir em R$ 1.</small></p></div>`};
}
function anexoTest(){
  const c=S.test, conj=c.pessoas.find(p=>p.papel==='conjuge'), gn=g=>esc(tgrupo(g).nome), curto={apto:'apartamento',carro:'carro',praia:'praia',outros:'outros bens',inv:'investimentos'};
  let html=''; const quadros={};
  c.regras.forEach((r,i)=>{
    const comConj=temConj(r);
    for(const semConj of comConj?[false,true]:[false]){
      const x=cenario(r,semConj);
      const det=(y,m)=>{const l=c.bens.map(b=>[curto[b.id]||b.nome,m[b.id]||0]).filter(q=>q[1]>.5).map(([n,v])=>`${n} ${inteiro(v)}`);if(y.me)l.unshift('meação '+inteiro(y.me));return l.join(' · ')};
      const faltam=[...(semConj?[esc(tcurto(conj.id))]:[]),...r.sem.map(gn)];
      html+=`<h3>${String.fromCharCode(97+i)}${comConj?(semConj?'.2':'.1'):''}) ${faltam.length?`Faltando: ${faltam.join(', ')}`:'Todos vivos'}</h3>
      <table class="ttab"><tr><th>Quem recebe</th><th>Meu documento</th><th>Pela lei</th></tr>${x.linhas.map(y=>{const meu=det(y,y.orig), lei=det(y,y.final);return `<tr><th>${esc(tcurto(y.id))}${meu===lei?`<small>${lei}</small>`:`<small>Meu: ${meu||'nada'}</small><small>Lei: ${lei||'nada'}</small>`}</th><td>${inteiro(y.texto)}</td><td>${inteiro(y.lei)}</td></tr>`}).join('')}</table>`+(testValores===2?(k=>(quadros[x.conjV]??=k.bens,k.cena))(racionalTest(x)):'');
    }
  });
  return `<h2 class="anexo">Anexo: valores por situação</h2><p>Estimativa com os valores de ${new Date().toLocaleDateString('pt-BR')}. <b>Meu documento</b>: a divisão como está configurada. <b>Pela lei</b>: a mesma divisão depois de garantir o mínimo dos herdeiros necessários. Informativo: não faz parte das disposições. As letras são as do item 6; .1 e .2 são a mesma situação com e sem ${esc(tcurto(conj.id))}. Antes de imposto e custos de inventário. Nas situações sem ${esc(tcurto(conj.id))}, não se desconta a meação que já teria passado aos herdeiros dela.</p>${testValores===2?`<div class="racional">${[true,false].filter(k=>quadros[k]).map(k=>`<h3>Meação e herança, bem a bem: ${k?'com':'sem'} ${esc(tcurto(conj.id))}${k?' viva':''}</h3>${quadros[k]}`).join('')}</div>`:''}${html}`;
}
// folha em branco, só com pautas, para o codicilo escrito à mão (o modelo aparece na tela, não no papel)
const codiFolha=()=>`<div class="codi" aria-label="Folha pautada para o codicilo">${'<i></i>'.repeat(22)}</div>`;
const codiModelo=()=>`CODICILO

Eu, ${esc(S.test.testador)}, escrevo de próprio punho, em pleno juízo, este codicilo (art. 1.881 do Código Civil).

1. Sobre meu funeral, desejo: ________.

2. Deixo estes objetos pessoais, de pouco valor: ________ para ________.

3. Peço à minha família que respeite o documento que assinei em ___/___/____ sobre a divisão dos meus bens.

${esc(S.test.cidade)}, ___ de ________ de ____.

________________________
(assinatura)`;
const folhaTest=()=>textoTest()+(testValores?anexoTest():'')+codiFolha();
function telaTestFim(){
  if(!S.test?.pessoas)return semTest();
  adequaTest();
  const campos=[['nac','Nacionalidade'],['prof','Profissão'],['rg','RG'],['cpf','CPF'],['end','Endereço'],['placa','Placa do carro'],['data','Data da assinatura (ex.: 10 de janeiro de 2027)']];
  main.innerHTML=`${irTest('testcfg','← Voltar para Configuração')}<div class="card tavisa"><b>Atenção</b><ol class="tal"><li>Sem testemunhas e sem cartório, a lei não trata este papel como testamento. A família pode cumpri-lo por acordo, mas ninguém é obrigado.</li><li>Para obrigar, o caminho é o testamento público em cartório.</li><li>Peça a revisão de um advogado.</li></ol></div>
  <div class="card"><details><summary><b>Preencher dados para imprimir</b></summary><div class="m">Ficam só nesta tela. Não são salvos.</div>${campos.map(([k,n])=>`<label>${n}</label><input data-td="${k}" value="${esc(testDoc[k])}">`).join('')}</details></div>
  <div class="tacoes"><button type="button" class="pri" id="timp">🖨 Imprimir / salvar PDF</button><button type="button" id="tcop">Copiar texto</button></div>
  <div class="pills seg">${['Só o texto','Com valores','Com racional'].map((t,i)=>`<button type="button" data-tval="${i}" class="${testValores===i?'on':''}">${t}</button>`).join('')}</div>
  <div class="card"><label>Terceiro curador (se os indicados faltarem)</label><input id="tter" value="${esc(S.test.terceiro||'')}" placeholder="Nome completo"></div>
  <div class="card"><b>Trecho escrito à mão (codicilo)</b><div class="m">Copie o texto abaixo na última folha da impressão, que sai só com pautas. Vale para funeral e objetos de pouco valor, sem testemunhas. Não dá força de testamento ao documento digitado. Risque o item que não usar.</div><details><summary>Ver o texto para copiar</summary><p class="codim">${codiModelo()}</p></details></div>
  <div class="card" id="folha">${folhaTest()}</div>`;
  main.querySelectorAll('[data-tval]').forEach(b=>b.onclick=e=>{e.stopPropagation();testValores=+b.dataset.tval;telaTestFim()});
  $('#tter').oninput=e=>{S.test.terceiro=e.target.value.trim();$('#folha').innerHTML=folhaTest();gravarTest()};
  ligaIrTest();
  main.querySelectorAll('[data-td]').forEach(e=>e.oninput=()=>{testDoc[e.dataset.td]=e.value;$('#folha').innerHTML=folhaTest()});
  $('#tcop').onclick=async e=>{e.stopPropagation();try{await navigator.clipboard.writeText($('#folha').innerText);avisar('Texto copiado.')}catch{avisar('Não consegui copiar.')}};
  $('#timp').onclick=async e=>{e.stopPropagation();const n=$('#folha').querySelectorAll('mark').length;if(n&&!await confirmar(`Faltam ${n} campos (em amarelo). Imprimir assim mesmo, só como rascunho? Para assinar, preencha todos.`))return;setTimeout(()=>print(),300)};
}
// ---------- despesas mínimas ----------
// o que é preciso para viver: sugestão pela categoria; a escolha e os valores ajustados ficam na configuração
let minAno=null, minAvulsos=false;
// o primeiro ano vem da planilha; cada ano seguinte é o anterior com o reajuste, salvo o que for digitado nele
const ANO_MIN=2027;
const reajMin=a=>S.cfg.minimas?.reaj?.[a]??(a>ANO_MIN+1?reajMin(a-1):5);
const cfgMin=(a=anoMin())=>{const m=S.cfg.minimas||{}, b={pct:[10,15],...m};
  if(a>ANO_MIN)return{...b,itens:m.aj?.[a]?.itens||{},extras:extrasMin(a)};
  const g=m.anos?.[a]||m; return{...b,itens:g.itens||{},extras:g.extras||[]}};
function extrasMin(a){
  if(a<=ANO_MIN)return cfgMin(a).extras.map(e=>({n:e.n,val:e.val??e.v,vz:e.vz??12}));
  const {add=[],del=[],mud={}}=S.cfg.minimas?.aj?.[a]||{}, f=1+reajMin(a)/100;
  return [...extrasMin(a-1).filter(e=>!del.includes(e.n)&&!add.some(x=>x.n===e.n)).map(e=>({...e,val:r2(e.val*f)})),...add].map(e=>({...e,...mud[e.n]}));
}
function essencial(cat,sub){
  if(/manuten|presentes$|^presentes/i.test(sub)&&!/mercado/i.test(sub))return false;
  if(/^(moradia|condom[ií]nio|mercado|impostos)$/i.test(cat))return true;
  return /mercado|farm[aá]cia|consultas|plano de sa|combust|impostos e doc|seguro|transporte p[uú]blico/i.test(sub);
}
function despesasAno(ano){
  if(ano>ANO_MIN){
    const f=1+reajMin(ano)/100, {itens}=cfgMin(ano);
    return despesasAno(ano-1).map(d=>{const a=itens[d.k]||{}, autoVal=r2(d.val*f), autoVz=d.vz, val=a.val??autoVal, vz=a.vz??autoVz;
      return{...d,autoVal,autoVz,val,vz,valor:r2(val*vz/12),auto:r2(d.auto*f),on:a.on??d.on,av:d.av&&!a.on}});
  }
  const m=new Map(), cfg=cfgMin(ano);
  for(const x of S.lanc){
    if(x.tipo!=='mov'||x.sal||anoDe(x)!==ano||/^(poupan|reembolso|desconto|sal[aá]rio)/i.test(x.cat||''))continue;
    if(/^(mercado|viagens)$/i.test(x.cat||'')||/manuten|[oó]culos|farm[aá]cia|consultas|imposto de renda/i.test(x.sub||''))continue;
    if(/^compras/i.test(x.cat||'')&&!/mercado/i.test(x.sub||''))continue;
    const v=-valorDe(x); if(!(v>0))continue;
    const nome=String(x.desc||'').replace(/\s*\(?\d+\s*(\/\s*\d+)?\)?\s*$/,'').trim()||x.desc, k=semAcento(nome);
    let d=m.get(k); if(!d)m.set(k,d={k,nome,cat:x.cat||'Outros',sub:x.sub||'',total:0,meses:new Set()});
    d.total+=v; d.meses.add(x.mes);
  }
  // fora da lista: nomes marcados no arquivo de despesas e abastecimento avulso
  const fora=cfg.ocultar||[];
  return [...m.values()].filter(d=>!fora.some(t=>d.k.includes(t))&&!(/combust/i.test(d.sub)&&d.meses.size<3)).map(d=>{const a=cfg.itens[d.k]||{}, autoVz=d.meses.size, autoVal=r2(d.total/autoVz), vz=a.vz??autoVz, val=a.val??(a.v!=null?r2(a.v*12/vz):autoVal);
    return{...d,auto:r2(d.total/12),autoVz,autoVal,vz,val,valor:r2(val*vz/12),on:a.on??essencial(d.cat,d.sub),av:!essencial(d.cat,d.sub)&&d.meses.size<3&&!a.on}});
}
async function aplicarMinimas(d){
  minAno=ANO_MIN;
  const c=cfgMin(), nomes=new Set(d.extras.map(e=>e.n));
  await gravarMin({...c,itens:{...c.itens,...d.itens},extras:[...c.extras.filter(e=>!nomes.has(e.n)),...d.extras],ocultar:d.ocultar,importado:true});
  avisar(`Despesas mínimas de ${anoMin()} atualizadas.`); render();
}
const anosMin=()=>[...new Set([...anosDados(),ANO_MIN,ANO_MIN+1,ANO_MIN+2])].sort();
const anoMin=()=>anosMin().includes(minAno)?minAno:anoPadrao();
// ---------- aposentadoria: da saída até dez/29, antes do Renda+ começar ----------
const AP_FIM='2029-12';
const AP_CL={livre:'Na hora',vence:'Vence em data',liquidar:'FII a vender',fii:'FII para renda',saida:'Sai na demissão',trava:'Só depois de 2029',renda:'Renda+ (2030)',cupom:'Paga cupom',fora:'Viagem e emergência'};
const AP_PAD={saida:'2027-02',tipo:'sem',folga:10,extra:0,guarda:null,renda:0,seguro:true,carroOn:true,carroV:null,carroM:null,mercado:null,fgtsMod:'aniv',jurosRenda:6,cupom:3,metaModo:'infl',irPrev:15,prevAporte:null,fiiVendas:[],meta:500000,fiiDy:1.2,fiiDe:'2027-07',fiiAte:'2028-07',dest:{},ir:15,mesFgts:10,
  juros:{2027:13,2028:11.5,2029:10.5},ipca:{2027:5.4,2028:4.1,2029:4},pontuais:[],cls:{}};
const apCfg=()=>{const a=S.apos||{};return{...AP_PAD,...a,juros:{...AP_PAD.juros,...a.juros},ipca:{...AP_PAD.ipca,...a.ipca},pontuais:a.pontuais||[],fiiVendas:a.fiiVendas||[],cls:a.cls||{},dest:a.dest||{}}};
const gravarAp=c=>{S.apos=c;return gravar([['set','meta/aposent',c]])};
function classeAuto(x){
  const vm=(x.venc||'').slice(0,7);
  if(x.tipo==='Renda+'||/renda ?(\+|mais)/i.test(x.nome))return'renda';
  if(/previd/i.test(x.nome))return'saida';
  if(x.tipo==='Viagem'||/viagem/i.test(x.nome)||(S.viagem&&doViagem(x))||/nomad/i.test(x.inst))return'fora';
  if(x.tipo==='FII'||/\bFII\b/.test(x.nome))return/liquidar|vender/i.test(x.nome)?'liquidar':'fii';
  if(/juros ?sem/i.test(x.nome))return'cupom';
  if(/tesouro|^tes |^td /i.test(x.nome))return'livre';
  if(vm>AP_FIM)return'trava';
  return vm?'vence':'livre';
}
const classeAp=(c,x)=>c.cls[x.id]||classeAuto(x);
const difMes=(a,b)=>dist(a,b);
// para qual balde vai o dinheiro quando algo vence ou é vendido: [nome, coluna da tabela]
const AP_DEST={selic:['Selic','cx'],cdb2028:['CDB 2028','c28'],cdb2029:['CDB 2029','c29'],fii:['FII','fii'],tjs:['Tesouro juros','tjs'],renda:['Renda+','renda']};
const destVale=(d,m,tipo)=>d&&AP_DEST[d]&&!(d.startsWith('cdb')&&+d.slice(3)<=+m.slice(0,4))&&!(d==='fii'&&tipo==='fii')?d:'selic';
// o que não muda entre os cenários: despesas essenciais por ano, poupança da planilha e parcelas já assumidas
function apBase(){
  const k=ultimoFechado(), custo={}, guarda={}, parc={}, viagem={};
  for(const y of [2027,2028,2029])custo[y]=r2(despesasAno(y).filter(d=>d.on).reduce((s,d)=>s+d.valor,0)+extrasMin(y).reduce((s,e)=>s+r2(e.val*e.vz/12),0));
  for(const x of S.lanc){
    const m=anoDe(x)+'-'+String(x.mes).padStart(2,'0'), cat=x.cat||'';
    if(/^poupan/i.test(cat)){if(!/viagem/i.test((x.sub||'')+' '+x.desc))guarda[m]=r2((guarda[m]||0)-valorDe(x));else viagem[m]=r2((viagem[m]||0)-valorDe(x))}
    else if(x.parcela&&!x.pago&&/^(viage|compras)/i.test(cat)&&!/mercado/i.test(x.sub||'')&&valorDe(x)<0)parc[m]=r2((parc[m]||0)-valorDe(x));
  }
  const g=Object.entries(guarda).filter(([m])=>m.startsWith('2027')), media=g.length?r2(g.reduce((s,[,v])=>s+v,0)/g.length):0;
  const ja=new Set(despesasAno(2027).filter(d=>d.on).map(d=>d.k)); let dia=0;
  for(const x of S.lanc){
    if(x.tipo!=='mov'||anoDe(x)!==2027||!(/restaurante|lazer/i.test(x.cat||'')||/mercado/i.test((x.cat||'')+' '+(x.sub||''))))continue;
    const nome=String(x.desc||'').replace(/\s*\(?\d+\s*(\/\s*\d+)?\)?\s*$/,'').trim()||x.desc; if(!ja.has(semAcento(nome))&&valorDe(x)<0)dia-=valorDe(x);
  }
  return{k,custo,guarda,parc,viagem,media,dia:r2(dia/12)};
}
function apResc(c){
  const k=ultimoFechado(), mm=contaMulta(), meses=Math.max(0,difMes(k,c.saida)), baseMulta=(mm?saldoEm(mm,k):0)+depFgts()*.4*meses;
  const r=rescisao(c.saida,baseMulta); let {aviso,liq13,multa,dep}=r;
  if(c.tipo==='acordo'){aviso=r2(aviso/2);multa=r2(multa/2)}
  if(c.tipo==='pedido'){const f=r.d13?Math.max(0,r.d13-r.bruto*2/12)/r.d13:0; liq13=r2(liq13*f); dep=r2(r.d13*f*.08); aviso=0; multa=0}
  return{aviso,liq13,multa,dep,total:r2(aviso+liq13+multa)};
}
function apSim(c,B){
  const k=B.k, saida=c.saida, depois=somaMes(saida,1), carroM=c.carroM||somaMes(saida,2), carroV=c.carroV??mercado('carro');
  let prevNovos=0, prevIR=null, cx=0, fii=0, liq=0, prev=0, trava=0, renda=0, fora=0, cup=0, apPrev=0; const venc=[], txs={trava:[],fora:[]}, comp={};
  for(const x of ativos()){
    if(x.inst==='FGTS')continue;
    const v=saldoEm(x,k), cl=classeAp(c,x), vm=(x.venc||'').slice(0,7), tx=x.tx||0;
    if(v>.5&&!(cl==='vence'&&vm>k))(comp[cl==='vence'?'livre':cl]??=[]).push({n:x.nome,i:x.inst,v});
    if(cl==='vence'&&vm&&vm>k){if(v>.5)venc.push({id:x.id,nome:x.nome,inst:x.inst,m:vm,v,tx,data:x.venc})}
    else if(cl==='livre'||cl==='vence')cx+=v;
    else if(cl==='fii')fii+=v; else if(cl==='liquidar')liq+=v;
    else if(cl==='saida'){prev+=v; const u=Object.keys(x.ap||{}).filter(m=>x.ap[m]>0).sort().pop(); apPrev+=x.apM||(u?x.ap[u]:0)}
    else if(cl==='renda')renda+=v;
    else if(cl==='cupom')cup+=v;
    else{const o=cl==='trava'?txs.trava:txs.fora; o.push({v,tx,n:x.nome,i:x.inst,data:x.venc})}
  }
  const inicio={cx,fii,liq,prev,cup,renda,venc:venc.map(o=>({...o}))};
  const tf=contaFgts(); let fg=tf?saldoEm(tf,k):0; const dep=depFgts(), rf=Math.pow(1+(S.fgts?.taxa??4)/100,1/12)-1;
  const resc=apResc(c), meses=[]; let min=null, vendeu=null, falta=null, idx=1, def=1;
  const pico=o=>o.reduce((s,a)=>s+a.v,0);
  const foto=()=>{const cdb={2027:0,2028:0,2029:0}; for(const o of venc){const a=+o.m.slice(0,4); cdb[a]!==undefined&&(cdb[a]+=o.v)} const item=o=>({n:o.n,i:o.i,v:o.v,data:o.data});return{cx,fii,liq,prev,cup,renda,cdb,fg,trava:pico(txs.trava),fora:pico(txs.fora),lista:{venc:venc.map(o=>({n:o.nome,i:o.inst,m:o.m,v:o.v,id:o.id,data:o.data})),trava:txs.trava.map(item),fora:txs.fora.map(item)}}};
  for(let m=somaMes(k,1);m<=AP_FIM;m=somaMes(m,1)){
    const snap=foto();
    const y=+m.slice(0,4), emp=m<=saida, itens=[], notas=[];
    if(m.endsWith('-01')&&y>2027)idx*=1+c.ipca[y]/100;
    const ent=(n,v)=>{if(v>.5){itens.push([n,v]);cx+=v}}, sai=(n,v)=>{if(v>.5){itens.push([n,-v]);cx-=v}};
    const ini=cx, solta=[], fiiRenda=()=>fii; const rend=cx>0?cx*(Math.pow(1+c.juros[y]/100,1/12)-1)*(1-c.ir/100):0; cx+=rend;
    const jm=Math.pow(1+c.juros[y]/100,1/12)-1;
    const mover=(n,v,tipo,d,origem,chave,info)=>{if(d==='selic')cx+=v; else if(d==='fii')fii+=v; else if(d==='tjs')cup+=v; else if(d==='renda')renda+=v; else venc.push({id:null,nome:'Reaplicação '+AP_DEST[d][0],inst:'',m:d.slice(3)+'-12',v,tx:0,cdi:true});
      solta.push([n,v,tipo,d,origem,chave,info])};
    for(let i=venc.length-1;i>=0;i--){const o=venc[i]; o.v*=1+(o.cdi?jm:o.tx)*(1-c.ir/100); if(o.m<=m){venc.splice(i,1);mover(o.nome,o.v,'cdb',destVale(c.dest[o.id],m,'cdb'),'c'+o.m.slice(2,4),o.id,{inst:o.inst,data:o.data})}}
    for(const o of [...txs.trava,...txs.fora])o.v*=1+o.tx;
    renda*=Math.pow((1+c.ipca[y]/100)*(1+c.jurosRenda/100),1/12); def*=Math.pow(1+c.ipca[y]/100,1/12);
    if(prev){prev*=1.008; if(emp){prev+=apPrev;prevNovos+=apPrev}}
    const max=snap.cx*(Math.pow((1+c.juros[y]/100*(1-c.ir/100))/(1+c.ipca[y]/100),1/12)-1);
    ent('Dividendos dos FIIs',(fii+liq)*c.fiiDy/100);
    if(/-(01|07)$/.test(m))ent('Cupom do Tesouro',cup*c.cupom/100*(1-c.ir/100));
    const dFii=destVale(c.dest.fii,m,'fii'), vende=(n,v)=>{if(v>.5){liq-=v;mover(n,v,'fii',dFii,'liq','fii')}};
    if(c.fiiVendas.length){for(const q of c.fiiVendas)if(q.m===m)vende(q.n||'FII a vender',Math.min(q.v,liq))}
    else if(m>=c.fiiDe){const ate=c.fiiAte<c.fiiDe?c.fiiDe:c.fiiAte; vende('FII a vender',liq/(m<=ate?difMes(m,ate)+1:1))}
    fg*=1+rf; if(emp)fg+=dep;
    const vg=emp?B.viagem[m]||0:0;
    if(vg>0){const n='Aportes de viagem'; let o=txs.fora.find(q=>q.n===n); if(!o)txs.fora.push(o={v:0,tx:0,n,i:''}); o.v+=vg}
    if(emp){
      ent('Guardado do salário',c.guarda??B.guarda[m]??B.media);
      if(c.renda){renda+=c.renda;sai('Aporte no Renda+',c.renda)}
      const pc=B.parc[m]; if(pc&&c.guarda!==null)notas.push('Parcelas pagas pelo salário');
    }
    if(m===depois){fg+=resc.dep; ent('Aviso prévio',resc.aviso); ent('13º proporcional',resc.liq13); ent('Multa do FGTS',resc.multa); if(prev){const base=c.prevAporte===null?prev:Math.max(0,prev-c.prevAporte-prevNovos), ir=r2(base*c.irPrev/100); prevIR={bruto:r2(prev),base:r2(base),ir,m}; ent('Previdência da empresa',prev-ir);prev=0}
      if(c.fgtsMod==='resc'&&c.tipo!=='pedido'){const q=fg*(c.tipo==='acordo'?.8:1); fg-=q; ent('Saque do FGTS na saída',q)}}
    if(c.tipo==='sem'&&c.seguro){const n=difMes(depois,m); if(n>=1&&n<=SEGURO.parcelas)ent(`Seguro-desemprego ${n}/${SEGURO.parcelas}`,SEGURO.valor)}
    if(c.carroOn&&m===carroM)ent('Venda do carro',carroV);
    if(c.fgtsMod==='aniv'&&+m.slice(5)===+c.mesFgts&&fg>0){const q=saqueFgts(fg); fg-=q; ent('Saque-aniversário do FGTS',q)}
    for(const p of c.pontuais)if(p.m===m){p.v>0?ent(p.n,p.v):sai(p.n,-p.v)}
    if(!emp){
      sai('Despesas essenciais',r2(B.custo[y]*(1+c.folga/100)));
      sai('Mercado e lazer',r2((c.mercado??B.dia)*idx));
      sai('Gasto extra',r2(c.extra*idx));
      sai('Parcelas já assumidas',B.parc[m]||0);
    }
    if(cx<0){
      let precisa=-cx; const a=Math.min(precisa,liq); liq-=a; precisa-=a; cx+=a; if(a>.5)solta.push(['FII a vender',a,'fii','selic','liq']);
      const t=Math.min(precisa,cup); if(t>.5){cup-=t;precisa-=t;cx+=t;solta.push(['Venda do Tesouro com cupom',t,'cupv','selic','tjs'])}
      const b=Math.min(precisa,fii); if(b>.5){fii-=b;cx+=b;vendeu??={m,v:0};vendeu.v+=b;solta.push(['Venda de FII de renda',b,'venda','selic','fii'])}
      if(cx<-.5){falta??={m,v:0};falta.v=-cx}
    }
    const total=cx+pico(venc)+liq+fii+prev+cup;
    if(!emp&&(!min||cx<min.v))min={m,v:cx};
    meses.push({m,emp,vg,itens,rend,cx,total,ini,solta,snap,max,fimSnap:foto(),patr:total+pico(txs.trava)+pico(txs.fora)+renda+fg,preso:{cdb:pico(venc),liq,fg,prev,trava:pico(txs.trava),renda,fii},entra:itens.filter(i=>i[1]>0).reduce((s,i)=>s+i[1],0),sai:-itens.filter(i=>i[1]<0).reduce((s,i)=>s+i[1],0)});
  }
  const u=meses[meses.length-1]||{cx,total:cx};
  return{def,comp,prevIR,meses,resc,inicio,min,vendeu,falta,carroV,carroM,fim:{cx:u.cx,fii:fii+liq,cup,prev,venc:pico(venc),total:u.total,trava:pico(txs.trava),fora:pico(txs.fora),renda,fg}};
}
// quanto dá para gastar a mais sem faltar e ainda chegar em dez/29 com a reserva desejada
const AP_METAS=[['infl','Hoje + inflação'],['hoje','Igual a hoje'],['valor','Outro valor']];
// o dinheiro que o plano tem hoje, no mesmo critério do "quanto sobra" (sem Renda+, FGTS, travado e reserva à parte)
const apHoje=r=>{const i=r.inicio;return r2(i.cx+i.fii+i.liq+i.prev+i.cup+i.venc.reduce((t,o)=>t+o.v,0))};
const apAlvo=(c,r)=>c.metaModo==='valor'?c.meta:c.metaModo==='hoje'?apHoje(r):r2(apHoje(r)*r.def);
function apFolga(c,B){
  const serve=e=>{const r=apSim({...c,extra:e},B);return!r.falta&&r.fim.total>=apAlvo(c,r)};
  if(!serve(c.extra))return 0; let a=c.extra,b=c.extra+2e5; for(let i=0;i<22;i++){const x=(a+b)/2; serve(x)?a=x:b=x} return Math.floor((a-c.extra)/100)*100;
}
const apMil=v=>v>=1e6?'R$ '+nf(v/1e6).replace(/,?0+$/,'')+' mi':'R$ '+Math.round(v/1000)+' mil';
function apCenarios(c){
  return[['Seu plano',null],['Sair em jun/27',{saida:'2027-06'}],['Sair em dez/27',{saida:'2027-12'}],['Acordo com a empresa',{tipo:'acordo'}],['Pedido de demissão',{tipo:'pedido'}],
    c.fgtsMod==='aniv'?['FGTS em saque-rescisão',{fgtsMod:'resc'}]:['FGTS em saque-aniversário',{fgtsMod:'aniv'}],
    ['Cenário apertado',{fiiDy:.5,juros:Object.fromEntries(Object.entries(c.juros).map(([y,v])=>[y,v-3])),folga:c.folga+20},true]];
}
const apStatus=r=>r.falta?['ruim',`Falta dinheiro em ${rotMes(r.falta.m)}`]:r.vendeu?['alerta',`Chega, mas vendendo FII a partir de ${rotMes(r.vendeu.m)}`]:['bom','O dinheiro chega até dez/29'];
const AP_TIPOS=[['sem','Demitido'],['acordo','Acordo'],['pedido','Peço demissão']];
let aposAba='meses';
const segAp=(chave,lista,atual)=>`<div class="pills seg rolar">${lista.map(([k,n])=>`<button type="button" data-apk="${chave}" data-av="${k}" class="${String(k)===String(atual)?'on':''}">${n}</button>`).join('')}</div>`;
const linhaAp=(r,v,sub='',cls='')=>`<div class="apl ${cls}"><span>${r}${sub?`<small>${sub}</small>`:''}</span><b>${v}</b></div>`;
function grafAp(r,saida){
  const l=r.meses; if(l.length<2)return'';
  const liquido=x=>x.cx+x.fimSnap.fii+x.fimSnap.liq;
  const W=360,H=140,max=Math.max(1,...l.map(x=>x.total)), X=i=>6+i*(W-12)/(l.length-1), Y=v=>H-18-Math.max(0,v)/max*(H-42);
  const linha=f=>l.map((x,i)=>`${i?'L':'M'}${X(i).toFixed(1)} ${Y(f(x)).toFixed(1)}`).join('');
  const is=l.findIndex(x=>x.m===saida), u=l[l.length-1], mil=v=>Math.round(v/1000).toLocaleString('pt-BR')+' mil';
  return`<svg class="apg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Todo o dinheiro e o dinheiro líquido, mês a mês">
  <path d="${linha(x=>x.total)}L${X(l.length-1)} ${H-18}L${X(0)} ${H-18}Z" class="at"/><path d="${linha(x=>x.total)}" class="lt"/><path d="${linha(liquido)}" class="lc"/>
  ${is>=0?`<line x1="${X(is)}" x2="${X(is)}" y1="18" y2="${H-18}" class="ls"/><text x="${X(is)+3}" y="16">último salário</text>`:''}
  ${l.map((x,i)=>x.m.endsWith('-01')?`<text x="${X(i)}" y="${H-5}">${x.m.slice(0,4)}</text>`:'').join('')}
  <text x="${W-6}" y="${Y(u.total)-5}" text-anchor="end" class="v">tudo: ${mil(u.total)}</text><text x="${W-6}" y="${Y(liquido(u))+17}" text-anchor="end" class="v">líquido: ${mil(liquido(u))}</text></svg>`;
}
function visaoAp(c,B,r){
  const [cls,txt]=apStatus(r), f=r.fim, def=r.def, folga=apFolga(c,B);
  const pa=apPorAno(r), ya=pa[+c.saida.slice(0,4)+1]?String(+c.saida.slice(0,4)+1):Object.keys(pa).pop(), mm=pa[ya]||{n:1,gasto:0,saque:0,v:{}}, pont=mm.v.outros||0;
  const cen=apCenarios(c);
  const ap=mercado('imovel'), carro=c.carroOn?0:r.carroV, total=f.total+f.trava+f.fora+f.renda+f.fg+ap+carro;
  return`<div class="card apsai"><div class="apst"><button type="button" data-apm="-1" aria-label="Um mês antes">‹</button><span><small>Último mês de trabalho</small><b>${rotMes(c.saida)}</b></span><button type="button" data-apm="1" aria-label="Um mês depois">›</button></div>${segAp('tipo',AP_TIPOS,c.tipo)}<div class="m">Mude o mês ou o tipo de saída e tudo abaixo é recalculado.</div></div>
  <div class="card aph ${cls}"><div class="selo">${cls==='bom'?'✓':cls==='alerta'?'!':'✕'} ${txt}</div>
    <small>Quanto sobra em dez/29</small><div class="grande">${inteiro(f.total)}</div>
    <div class="m">Depois de pagar todas as contas até lá: o dinheiro líquido, os FIIs e o que ainda não venceu. Renda+, FGTS e apartamento ficam fora. Em dinheiro de hoje: ${inteiro(f.total/def)}.</div>
    <div class="apmeta"><small>Quero que sobre</small>${segAp('metaModo',AP_METAS,c.metaModo)}
      ${linhaAp('Tenho hoje',inteiro(apHoje(r)),'mesmo critério: sem Renda+ e FGTS')}${linhaAp('Meta em dez/29',inteiro(apAlvo(c,r)),c.metaModo==='infl'?`hoje mais ${nf((def-1)*100)}% de inflação`:c.metaModo==='hoje'?'mesmo valor em reais; perde poder de compra':'valor que você definiu em Premissas')}
      ${(d=>linhaAp(d<0?'Falta para a meta':'Passa da meta',(d<0?'−':'+')+inteiro(Math.abs(d)),'','tot '+(d<0?'neg':'pos')))(f.total-apAlvo(c,r))}</div>
    ${ya?linhaAp('Gasto por mês',inteiro((mm.gasto-pont)/mm.n),`Tudo o que sai: despesas mínimas, mercado, lazer e parcelas (média de ${ya}).`)
      +linhaAp('Saque por mês',inteiro(mm.saque/mm.n),`Média de ${ya}: o que você saca da Selic e manda para a conta. O resto é pago com dividendos e outros valores que caem na conta. Os juros ficam na aplicação.`)
      +linhaAp('Dá para gastar a mais',inteiro(folga)+'/mês',`Quanto caberia ALÉM do gasto acima, todo mês depois de sair, chegando em dez/29 com a meta de ${apMil(apAlvo(c,r))}.`):'<div class="m">Neste cenário você trabalha até dez/29: não há o que sacar.</div>'}</div>
  ${mensalAp(c,r)}
  <div class="card"><b>Como o seu dinheiro evolui</b><div class="m">Cada ponto é o fim de um mês.</div>${grafAp(r,c.saida)}
    <div class="apleg"><p><i class="c1"></i><span><b>Azul: todo o dinheiro do plano.</b> O líquido e o que ainda vai vencer.</span></p><p><i class="c2"></i><span><b>Dourada: só o líquido.</b> Selic e FIIs.</span></p><p><i class="c3"></i><span>A distância entre as duas é o que ainda está preso.</span></p></div></div>
  <div class="card"><b>Tudo o que você terá em dez/29</b>
    ${linhaAp('Selic e liquidez',inteiro(f.cx),'pode usar na hora')}${f.fii>.5?linhaAp('FIIs',inteiro(f.fii),'geram '+inteiro(f.fii*c.fiiDy/100)+' de dividendos por mês'):''}
    ${f.venc>.5?linhaAp('Aplicações ainda por vencer',inteiro(f.venc)):''}${f.cup>.5?linhaAp('Tesouro com juros semestrais',inteiro(f.cup),'paga cupom em jan e jul'):''}
    ${linhaAp('Renda+',inteiro(f.renda),`${inteiro(f.renda/def)} em dinheiro de hoje; passa a pagar por mês em jan/30`)}
    ${linhaAp('FGTS',inteiro(f.fg),r.fim.fg<1?'sacado na saída':c.fgtsMod==='aniv'?`fica retido; 3 anos fora da CLT liberam o saque (${+c.saida.slice(0,4)+3})`:'')}
    ${f.trava>.5?linhaAp('Preso até depois de 2029',inteiro(f.trava),'aplicações com vencimento mais longo'):''}${f.fora>.5?linhaAp('Viagem e emergência',inteiro(f.fora),'inclui a Nomad; não paga as contas do plano. Aportes de viagem só até a saída'):''}
    ${ap?linhaAp('Apartamento',inteiro(ap),'valor de hoje'):''}${carro?linhaAp('Carro',inteiro(carro)):''}${linhaAp('Total',inteiro(total),'','tot')}</div>
  ${rendaAp(c,r,def)}
  <div class="card"><b>E se eu fizer diferente?</b><div class="m">Cada linha muda uma coisa no seu plano. À direita, quanto sobra em dez/29 (fora o Renda+) e a diferença para o seu plano. Toque para adotar.</div>${cen.map(([n,o,fixo],i)=>{const s=i?apSim({...c,...o},B):r,[k]=apStatus(s), d=s.fim.total-f.total;
    return`<button type="button" class="apc ${k}" data-apc="${i}" ${!i||fixo?'disabled':''}><i></i><span>${n}<small>${s.falta?'falta dinheiro em '+rotMes(s.falta.m):s.vendeu?'precisa vender FII em '+rotMes(s.vendeu.m):'o dinheiro dá até dez/29'}</small></span><b>${inteiro(s.fim.total)}${i&&Math.abs(d)>1?`<small class="${d<0?'neg':'pos'}">${d<0?'−':'+'}${inteiro(Math.abs(d))}</small>`:''}</b></button>`}).join('')}
    <div class="m">Bolinha verde: dá. Laranja: dá, mas vendendo FII. Vermelha: falta. Cenário apertado: FII rendendo 0,5% ao mês, juros 3 pontos menores e gastos essenciais 20% maiores.</div></div>`;
}
const apReal=(c,m)=>r2(ativos().filter(x=>!ehMulta(x)).reduce((t,x)=>t+saldoEm(x,m),0));
const apNum=v=>Math.round(v).toLocaleString('pt-BR');
const apCurto=n=>({'Guardado do salário':'salário','Aviso prévio':'aviso','13º proporcional':'13º','Multa do FGTS':'multa FGTS','Dividendos dos FIIs':'dividendos','Venda do carro':'carro',
  'Saque-aniversário do FGTS':'FGTS','Saque do FGTS na saída':'FGTS','Previdência da empresa':'previdência','Despesas essenciais':'mínimas','Mercado e lazer':'mercado','Gasto extra':'extra',
  'Parcelas já assumidas':'parcelas','Aporte no Renda+':'Renda+','Venda de FII de renda':'FII de renda','FII a vender':'FII'}[n]||(n.startsWith('Seguro-des')?n.replace('Seguro-desemprego','seguro'):n.length>20?n.slice(0,19)+'…':n));
const apPreso=p=>[['CDB/LCA',p.cdb],['FII a vender',p.liq],['FGTS',p.fg],['previdência',p.prev]].filter(q=>q[1]>.5);
const apDepois=p=>[['Renda+',p.renda],['longo prazo',p.trava]].filter(q=>q[1]>.5);
// uma linha da tabela: o que entra, o que solta do preso, o que sai e de onde
function apLinha(x){
  const solto=/^(Saque|Previdência)/, e=[], so=x.solta.map(([n,v])=>[n,v]), g=[];
  for(const [n,v] of x.itens){if(v<0)g.push([n,-v]);else(solto.test(n)?so:e).push([n,v])}
  const sm=l=>l.reduce((s,q)=>s+q[1],0), gasto=sm(g), renda=x.emp?0:Math.min(gasto,sm(e.filter(q=>apRecorre(q[0]))));
  return{e,so,g,entra:sm(e),solta:sm(so),gasto,renda,balde:gasto-renda};
}
// detalhe da célula tocada na tabela mês a mês
let apTab=null;
const apData=d=>!d?'':d.length>7?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):rotMes(d);
function detalheAp(c,B,r,m,k){
  const {linhas,cols}=apTab, q=cols.find(q=>q[1]===k), tit=q?q[2].replace(/\u00ad/g,''):'Extrato da Selic';
  const L=(rot,v,sub='',cls='')=>linhaAp(rot,inteiro(v),sub,cls), T=(rot,v,sub='')=>L(rot,v,sub,'tot'), nota=t=>`<div class="m">${t}</div>`;
  const E=(rot,v,sub='')=>L(rot,v,sub,'pos'), S_=(rot,v,sub='')=>linhaAp(rot,'−'+inteiro(v),sub,'neg'), R=(rot,v,sub='')=>linhaAp(rot,(v<-.5?'−':'+')+inteiro(Math.abs(v)),sub,'tot '+(v<-.5?'neg':'pos'));
  const pct=v=>String(Math.round(v*100)/100).replace('.',',')+'%', nome=(n,i)=>esc(n)+(i?' · '+esc(i):'');
  const abre=(titulo,corpo)=>{dlg.innerHTML=`<div class="topo"><h2>${titulo}</h2><button type="button" data-no>✕</button></div><div class="apdet">${corpo||nota('Nada aqui neste mês.')}</div>`;dlg.querySelector('[data-no]').onclick=()=>dlg.close();dlg.showModal()};
  if(/^\d{4}$/.test(m)){ // linha de total do ano
    if(!q||q[5]!=='f')return;
    const lt=linhas.filter(l=>l.m.startsWith(m));
    const t=lt.reduce((s,l)=>s+q[4](l),0), sai=q[6]==='apsai';
    const lin=(rot,v)=>k==='res'?R(rot,v):k==='sac'?S_(rot,v):sai?S_(rot,v):q[6]==='apent'?E(rot,v):L(rot,v);
    return abre(`${tit} · ${m}`,lt.filter(l=>Math.abs(q[4](l))>.5).map(l=>lin(rotMes(l.m),q[4](l))).join('')+`<div class="apan">Total no ano</div>`+lin(k==='sac'?'Total sacado':'Total',t)+(k==='sac'?nota('Só entram os meses em que as entradas não cobriram as contas.'):''));
  }
  const fim=m==='fim', l=fim?linhas[linhas.length-1]:linhas.find(l=>l.m===m); if(!l)return;
  if(fim&&q&&q[0]!=='b')return;
  const x=l.x, s=fim?x.fimSnap:l.s, y=l.m.slice(0,4), quando=fim?'fim de '+rotMes(l.m):rotMes(l.m);
  const itens=re=>x.itens.filter(i=>re.test(i[0])), soma=a=>a.reduce((t,i)=>t+i[1],0);
  const para=d=>AP_DEST[d][0];
  const extrato=()=>L('Selic no início do mês',l.s.cx)+E('Juros (ficam aplicados)',x.rend)
    +x.solta.filter(a=>a[3]==='selic').map(a=>E(nome(a[0],a[6]?.inst),a[1],a[2]==='cdb'?'venceu':'venda')).join('')
    +x.itens.filter(i=>/^Previdência/.test(i[0])).map(i=>E(esc(i[0]),i[1])).join('')
    +(apPagamento(x).sobra>.5?E('Sobra do dinheiro do mês',apPagamento(x).sobra,'o que caiu na conta e não foi usado'):'')
    +(apPagamento(x).saque>.5?S_('Saque para a conta',apPagamento(x).saque):'')
    +x.itens.filter(i=>i[0]==='Aporte no Renda+').map(i=>S_(esc(i[0]),-i[1])).join('')
    +T('Selic no fim do mês',x.cx)+R('Resultado do mês',x.cx-l.s.cx,'quanto a Selic mudou');
  if(k==='mes'||k==='res'||(k==='cx'&&!fim))return abre(`Extrato da Selic · ${rotMes(l.m)}`,extrato());
  const contas=()=>x.itens.filter(i=>i[1]<0&&i[0]!=='Aporte no Renda+').map(i=>S_(esc(i[0]),-i[1],i[0]==='Despesas essenciais'?`Despesas Mínimas ${inteiro(B.custo[y])} + ${c.folga}% de folga`:i[0]==='Parcelas já assumidas'?'compras parceladas já feitas':'')).join('');
  const g=apPagamento(x);
  // o que sai e o que chega no balde durante o mês
  const movs=()=>fim?'':Object.entries(l.mov[k]||{}).map(([d,v])=>d==='+'?E('Chega neste mês',v):S_('Sai neste mês '+d,v)).join('');
  const comp=cl=>(r.comp[cl]||[]).map(a=>L(nome(a.n,a.i),a.v)).join('');
  const balde=(v,cl,extra='')=>T(fim?'Saldo no fim':'Saldo no início do mês',v)+movs()+extra+(r.comp[cl]?`<div class="apan">Formado por (saldo de hoje)</div>${comp(cl)}`:'');
  let h='';
  if(k==='ext'){const a=x.itens.filter(i=>i[1]>0&&!/^(Seguro|Guardado|Dividendos|Cupom|Saque(-aniversário| do FGTS))/.test(i[0])), t=x.solta.filter(a=>a[2]==='cupv');
    h=a.map(i=>E(esc(i[0]),i[1],i[0]==='Previdência da empresa'&&r.prevIR?`VGBL ${inteiro(r.prevIR.bruto)}, já sem ${inteiro(r.prevIR.ir)} de IR`:'')).join('')+t.map(a=>E(esc(a[0]),a[1])).join('');if(h)h+=T('Total',l.ext)}
  else if(k==='seg')h=itens(/^Seguro/).map(i=>E(esc(i[0]),i[1])).join('');
  else if(k==='sal')h=itens(/^Guardado/).map(i=>E(esc(i[0]),i[1],c.guarda!==null?'valor definido em Premissas':B.guarda[l.m]!=null?'da Poupança do mês na planilha':'média da planilha')).join('');
  else if(k==='cdb'){const a=x.solta.filter(a=>a[2]==='cdb');
    if(a.length){h=a.map(a=>E(nome(a[0],a[6]?.inst),a[1],`${a[6]?.data?'vence '+apData(a[6].data)+' · ':''}vai para ${para(a[3])}`)).join('')+T('Vai para a Selic',l.cdb);
      const o=a.filter(a=>a[3]!=='selic');if(o.length)h+=T('Vai para outros baldes',o.reduce((t,a)=>t+a[1],0));
      h+=nota('Valor no vencimento, com o rendimento e o IR já descontado. O destino se escolhe na aba Baldes.')}}
  else if(k==='div'){const v=soma(itens(/^Dividendos/));if(v){const base=v/(c.fiiDy/100);h=L('Saldo total de FIIs',base,'a liquidar e a manter')+linhaAp('Rendimento médio',pct(c.fiiDy)+' ao mês')+E('Dividendos do mês',v)}}
  else if(k==='vfii'){const a=x.solta.filter(a=>a[2]==='fii'||a[2]==='venda');
    if(a.length)h=a.map(a=>E(esc(a[0]),a[1],'vai para '+para(a[3]))).join('')+T('Vai para a Selic',l.vfii)+L('Saldo a liquidar depois da venda',x.fimSnap.liq)}
  else if(k==='rend'){if(x.rend>.5)h=L('Selic no início do mês',l.s.cx)+linhaAp('Juros do ano',pct(c.juros[y])+' ao ano')+linhaAp('Imposto sobre os juros',pct(c.ir))+E('Rendimento líquido do mês',x.rend)}
  else if(k==='cup'){const v=soma(itens(/^Cupom/));if(v){const base=v/(c.cupom/100*(1-c.ir/100));h=L('Saldo do Tesouro com juros',base)+linhaAp('Cupom semestral',pct(c.cupom))+L('Cupom bruto',v/(1-c.ir/100))+S_('IR',v/(1-c.ir/100)-v)+E('Cupom líquido',v)+comp('cupom')}}
  else if(k==='fgts'){const v=soma(itens(/^Saque(-aniversário| do FGTS)/));if(v)h=L('FGTS no início do mês',l.s.fg)+E('Saque do FGTS',v,esc(itens(/^Saque/)[0][0]))+L('FGTS no fim do mês',x.fimSnap.fg)}
  else if(k==='pag'){h=contas();if(!h&&x.emp)h=nota('Neste mês o salário ainda paga as contas.');else if(h)h+=`<div class="apan">Total</div>`+S_('A pagar no mês',l.pag)}
  else if(k==='aporte'){if(l.aporte)h=S_('Aporte no Renda+',l.aporte)}
  else if(k==='sac'){if(g.contas<.5)h=nota(x.emp?'Neste mês o salário ainda paga as contas.':'Nada a pagar neste mês.');else h=`<div class="apan">Contas a pagar</div>`+contas()+S_('Total a pagar',g.contas)+`<div class="apan">De onde sai o dinheiro</div>`+AP_FONTES.filter(([k])=>g.usos[k]>.5).map(([k,r])=>E(r,g.usos[k])).join('')+(g.saque>.5?S_('Saque da Selic, mandar para a conta',g.saque):'')+T('Total pago',g.contas)+(g.sobra>.5?E('Sobra, vai para a Selic',g.sobra):'')+(g.saque>.5?L('Saque máximo sustentável',l.max)+(g.saque>l.max+.5?nota('Acima do sustentável: parte sai do principal.'):''):'')+nota(`Os juros da Selic neste mês (${inteiro(x.rend)}) ficam aplicados.`)+(x.solta.some(a=>a[5]===undefined)?nota('A Selic não basta neste mês: parte vem da venda de FII ou Tesouro.'):'')}
  else if(k==='max')h=L('Selic no início do mês',l.s.cx)+linhaAp('Juros líquidos de IR',pct(c.juros[y]*(1-c.ir/100))+' ao ano')+linhaAp('Inflação',pct(c.ipca[y])+' ao ano')+T('Saque máximo no mês',l.max)+nota('É o que a Selic rende acima da inflação. Sacando até isso, ela não perde valor.');
  else if(/^c2[789]$/.test(k)){const ano='20'+k.slice(1), a=s.lista.venc.filter(o=>o.m.startsWith(ano)).sort((a,b)=>a.m.localeCompare(b.m));
    h=a.map(o=>L(nome(o.n,o.i),o.v,`vence ${apData(o.data||o.m)}${!fim&&o.m<=l.m?' · sai neste mês para '+para(destVale(c.dest[o.id],l.m,'cdb')):''}`)).join('');
    if(h)h+=T(fim?'Saldo no fim':'Saldo no início do mês',s.cdb[ano]); h+=movs()}
  else if(k==='trava'){h=s.lista.trava.map(a=>L(nome(a.n,a.i),a.v,a.data?'vence '+apData(a.data):'')).join('');if(h)h+=T('Total',s.trava)}
  else if(k==='fora'){h=s.lista.fora.map(a=>L(nome(a.n,a.i),a.v)).join('');if(h)h+=T('Total',s.fora);if(!fim)h+=movs()+nota(x.emp?'Os aportes de viagem entram só enquanto você trabalha.':'Depois da saída não há aporte de viagem.')}
  else if(k==='liq')h=balde(s.liq,'liquidar');
  else if(k==='fii')h=balde(s.fii,'fii',L('Dividendo que este balde gera por mês',s.fii*c.fiiDy/100));
  else if(k==='prev')h=balde(s.prev,'saida',r.prevIR&&!fim&&l.m===r.prevIR.m?S_('IR retido no resgate',r.prevIR.ir,`${pct(c.irPrev)} sobre ${inteiro(r.prevIR.base)}`):'');
  else if(k==='tjs')h=balde(s.cup,'cupom');
  else if(k==='renda')h=balde(s.renda,'renda',nota(`Cresce ${pct(c.jurosRenda)} ao ano acima da inflação (estimativa).`));
  else if(k==='cx')h=T('Selic no fim',x.cx);
  else if(k==='fg')h=T(fim?'Saldo no fim':'Saldo no início do mês',s.fg)+movs()+nota(`Rende ${pct(S.fgts?.taxa??4)} ao ano.`);
  else if(k==='psf'||k==='pcf'){const b=[['Selic e liquidez',s.cx],['FII a liquidar',s.liq],['FII manter',s.fii],['CDB 2027',s.cdb[2027]],['CDB 2028',s.cdb[2028]],['CDB 2029',s.cdb[2029]],['Travado',s.trava],['Previdência',s.prev],['Tesouro juros',s.cup],['Viagem e emergência',s.fora],['Renda+',s.renda],...(k==='pcf'?[['FGTS',s.fg]]:[])].filter(a=>a[1]>.5);
    h=b.map(a=>L(a[0],a[1])).join('')+T(tit+(k==='pcf'?' com FGTS':' sem FGTS'),b.reduce((t,a)=>t+a[1],0))}
  else if(k==='fixado'){if(l.fixado!==undefined)h=L('Plano fixado',l.fixado,'fim do mês, não muda')+L('Previsão de hoje',x.patr,'com as premissas atuais')+T('Diferença',x.patr-l.fixado);else h=nota('Toque em “Fixar este plano”, abaixo da tabela, para preencher esta coluna.')}
  abre(`${tit} · ${quando}`,h);
}
// mesma estrutura da planilha de aposentadoria: uma coluna por origem e uma por balde
function mesesAp(c,B,r){
  const fix=c.ref?.v===2?c.ref.m:{};
  const linhas=r.meses.map(x=>{
    const it=re=>x.itens.filter(i=>i[1]>0&&re.test(i[0])).reduce((s,i)=>s+i[1],0);
    const so=t=>x.solta.filter(q=>t.includes(q[2])&&q[3]==='selic'), sm=l=>l.reduce((s,q)=>s+q[1],0);
    const mov={}, poe=(col,k,v)=>{const o=mov[col]??={}; o[k]=(o[k]||0)+v};
    for(const [,v,,d,orig] of x.solta){const [nome,col]=AP_DEST[d]; poe(orig,'→ '+nome,v); poe(col,'+',v)}
    for(const [n,v] of x.itens){const orig=/^Previdência/.test(n)?'prev':/^Saque(-aniversário| do FGTS)/.test(n)?'fg':null; if(orig&&v>0){poe(orig,'→ Selic',v);poe('cx','+',v)}}
    if(x.vg>0)poe('fora','+',x.vg);
    const seg=it(/^Seguro/), sal=it(/^Guardado/), div=it(/^Dividendos/), cup=it(/^Cupom/), fgts=it(/^Saque(-aniversário| do FGTS)/), vf=so(['fii','venda']);
    const ext=x.itens.filter(i=>i[1]>0&&!/^(Seguro|Guardado|Dividendos|Cupom|Saque(-aniversário| do FGTS))/.test(i[0]));
    const aporte=-x.itens.filter(i=>i[0]==='Aporte no Renda+').reduce((s,i)=>s+i[1],0), custo=x.sai-aporte, s=x.snap;
    const g=apPagamento(x), pag=g.contas;
    return{x,m:x.m,s,mov,pag,usos:g.usos,sobra:g.sobra,sac:g.saque,res:x.cx-s.cx,ext:sm(ext)+sm(so(['cupv'])),extN:[...ext.map(q=>apCurto(q[0])),...so(['cupv']).map(()=>'Tes. cupom')].join(', '),seg,sal,cdb:sm(so(['cdb'])),div,
      vfii:sm(vf),vfiiN:[...new Set(vf.map(q=>q[0]).filter(n=>/11/.test(n)))].map(apCurto).join(', '),rend:x.rend,cup,fgts,custo,aporte,real:custo-div-seg-cup-fgts,max:x.max,fixado:fix[x.m]};
  });
  const tem=f=>linhas.some(l=>Math.abs(f(l)||0)>.5);
  const sf=s=>r2(s.cx+s.fii+s.liq+s.prev+s.cup+s.fora+s.renda+s.trava+s.cdb[2027]+s.cdb[2028]+s.cdb[2029]);
  // [grupo, chave, título, subtítulo, valor, tipo, classe]; tipo 'f' soma no total do ano, 'b' é saldo
  const cols=[
    ['r','pag','A pagar','contas do mês',l=>l.pag,'f','apsai'],['r','sac','Pago com','de onde sai o dinheiro',l=>l.sac,'f','apfontes'],
    ['r','res','Selic no mês','quanto muda',l=>l.res,'f'],['r','max','Saque máximo','sustentável',l=>l.max,'f','apmax'],
    ['e','ext','Extra­ordinário','rescisão e carro',l=>l.ext,'f','apent'],['e','seg','Seguro-desemprego','',l=>l.seg,'f','apent'],['e','sal','Aporte salarial','o que você guarda',l=>l.sal,'f','apent'],
    ['e','cdb','Vencimento CDB','que vai p/ Selic',l=>l.cdb,'f','apent'],['e','div','Dividendo FII',`${String(c.fiiDy).replace('.',',')}% sobre os FIIs`,l=>l.div,'f','apent'],['e','vfii','Venda FII','que vai p/ Selic',l=>l.vfii,'f','apent'],['e','rend','Rendimento Selic','líquido de IR',l=>l.rend,'f','apent'],
    ['e','cup','Cupom juros','semestrais',l=>l.cup,'f','apent'],['e','fgts','Saque FGTS','do mês',l=>l.fgts,'f','apent'],
    ['s','aporte','Aporte Renda+','',l=>l.aporte,'f','apsai'],
    ['b','liq','FII a liquidar','',l=>l.s.liq],['b','fii','FII manter','',l=>l.s.fii],['b','c27','CDB 2027','',l=>l.s.cdb[2027]],['b','c28','CDB 2028','',l=>l.s.cdb[2028]],['b','c29','CDB 2029','',l=>l.s.cdb[2029]],
    ['b','trava','Travado','2030 em diante',l=>l.s.trava],['b','prev','Previdência','',l=>l.s.prev],['b','cx','Selic','e liquidez diária',l=>l.s.cx,'','apselic'],['b','tjs','Tesouro juros','semestrais',l=>l.s.cup],
    ['b','fora','Viagem e emergência','reserva à parte',l=>l.s.fora],['b','renda','Renda+','',l=>l.s.renda],['b','psf','Patrimônio','sem FGTS',l=>sf(l.s),'','appat'],['b','fg','FGTS','',l=>l.s.fg],['b','pcf','Patrimônio','com FGTS',l=>sf(l.s)+l.s.fg,'','appat'],
    ['n','fixado','Plano fixado',c.ref?.v===2?'não mexer (fim do mês)':'fixe abaixo',l=>l.fixado,'','apfixo']
  ].filter(q=>!['cup','aporte','tjs','prev'].includes(q[1])||tem(q[4])||linhas.some(l=>q[0]==='b'&&l.mov[q[1]]));
  apTab={linhas,cols};
  const grupos={r:'Pagar e sacar',e:'Entradas do mês',s:'Sai para o Renda+',b:'Saldo de cada balde no início do mês',n:'Referência'};
  const td=(q,v,nota='',mov)=>{const [g,k,,,,,cls='']=q; const vazio=v===undefined||Math.abs(v)<.5;
    let val='<span class="z">—</span>', cor=cls;
    if(k==='sac'){}
    else if(!vazio){ if(k==='res'){cor=v<0?'apsai':'apent';val=`<b>${v<0?'−':'+'}${apNum(Math.abs(v))}</b>`}
      else val=`<b>${cls==='apsai'?'−':''}${apNum(v)}</b>`}
    const mv=Object.entries(k==='sac'?{}:mov||{}).map(([d,q])=>`<small class="mv ${d==='+'?'ent':'sai'}">${d==='+'?'+'+apNum(q):'−'+apNum(q)+' '+d}</small>`).join('');
    if(k==='sac')val=mov?pilha(mov):val;
    return`<td data-k="${k}" class="${cor}">${val}${k!=='sac'&&nota==='alto'?'<small class="mv apalto">acima do máx.</small>':nota&&nota!=='alto'&&!vazio?`<small>${esc(nota)}</small>`:''}${mv}</td>`};
  const pilha=({usos,sac,emp,alto})=>{const ln=(r,v,c='')=>`<span class="apfl ${c}"><i>${r}</i><b>${apNum(v)}</b></span>`;
    const h=AP_FONTES.filter(([k])=>usos[k]>.5).map(([k,r])=>ln(r,usos[k])).join('')+(sac>.5?ln('Sacar Selic',sac,'saq'):'');
    return(h||`<span class="z">${emp?'salário':'—'}</span>`)+(alto?'<small class="mv apalto">acima do máx.</small>':'')};
  const nota=(k,l)=>k==='ext'?l.extN:k==='vfii'?l.vfiiN:k==='sac'&&l.sac>l.max+.5?'alto':k==='pag'&&l.x.emp&&!l.pag?'':'';
  let corpo='';
  for(const y of [...new Set(r.meses.map(x=>x.m.slice(0,4)))]){
    const lt=linhas.filter(l=>l.m.startsWith(y));
    corpo+=lt.map(l=>`<tr data-l="${l.m}" class="${l.m===c.saida?'saida':''}"><th>${rotMes(l.m)}<em class="${l.x.cx<0?'neg':''}">${apNum(l.x.cx)}</em>${l.m===c.saida?'<small>último salário</small>':''}</th>${cols.map(q=>td(q,q[4](l),nota(q[1],l),q[1]==='sac'?{usos:l.usos,sac:l.sac,emp:l.x.emp,alto:l.sac>l.max+.5}:q[0]==='b'?l.mov[q[1]]:null)).join('')}</tr>`).join('');
    corpo+=`<tr data-l="${y}" class="aptot"><th>Total ${y}</th>${cols.map(q=>q[5]==='f'?td(q,lt.reduce((s,l)=>s+q[4](l),0),'',q[1]==='sac'?{usos:lt.reduce((o,l)=>{for(const [k,v] of Object.entries(l.usos))o[k]=(o[k]||0)+v;return o},{}),sac:lt.reduce((s,l)=>s+l.sac,0)}:null):'<td></td>').join('')}</tr>`;
  }
  const u=r.meses[r.meses.length-1];
  if(u)corpo+=`<tr data-l="fim" class="apfim"><th>Fim de ${rotMes(u.m)}<em>${apNum(u.cx)}</em></th>${cols.map(q=>q[0]==='b'?td(q,q[4]({s:u.fimSnap})):'<td></td>').join('')}</tr>`;
  const cab1=Object.keys(grupos).filter(g=>cols.some(q=>q[0]===g)).map(g=>`<th class="apgrp g${g}" data-g="${g}" colspan="${cols.filter(q=>q[0]===g).length}"><span>${grupos[g]}</span></th>`).join('');
  const ref=c.ref?.v===2?c.ref.m:{}, passados=Object.keys(ref).filter(m=>m<=B.k).sort();
  const hist=passados.length?`<div class="card"><b>Previsto × real</b><div class="m">Patrimônio com FGTS no fim de cada mês já fechado em Investimentos.</div>${passados.map(m=>{const v=apReal(c,m), d=v-ref[m];return linhaAp(rotMes(m),inteiro(v),`previsto ${inteiro(ref[m])} · <span class="${d<0?'neg':'pos'}">${d<0?'−':'+'}${inteiro(Math.abs(d))}</span>`)}).join('')}</div>`:'';
  return`<div class="pills seg rolar apir"><button type="button" data-apj="r">Pagar e sacar</button><button type="button" data-apj="e">Entradas</button><button type="button" data-apj="b">Saldos dos baldes</button></div>
  <div class="m apcomo"><b>Pago com</b> mostra de onde sai o dinheiro das contas. Os juros ficam aplicados: o que faltar você saca da Selic e manda para a conta. O que sobrar do mês vai para a Selic. Toque em um valor para ver os detalhes. Embaixo de cada mês, a Selic no fim dele.</div>
  <div class="apw"><table class="apm"><thead><tr><th rowspan="2">Mês<small>Selic no fim</small></th>${cab1}</tr><tr>${cols.map(q=>`<th class="g${q[0]}">${q[2]}<small>${q[3]}</small></th>`).join('')}</tr></thead><tbody>${corpo}</tbody></table></div>
  <div class="card"><b>Para acompanhar</b><div class="m">${c.ref?.v===2?`Plano fixado em ${c.ref.em.split('-').reverse().join('/')}. A coluna Plano fixado não muda quando você altera as premissas.`:'Fixe o plano atual para ter a coluna "não mexer" e comparar o previsto com o real a cada mês fechado.'}</div><button type="button" class="pri" id="apfix">${c.ref?.v===2?'Fixar de novo com os números atuais':'📌 Fixar este plano'}</button></div>${hist}`;
}
function baldesAp(c,B,r){
  const k=B.k, g={}; let fgHoje=0;
  for(const x of ativos()){const v=saldoEm(x,k); if(x.inst==='FGTS'){if(x===contaFgts())fgHoje=v;continue}
    let cl=classeAp(c,x); if(cl==='vence'&&!((x.venc||'').slice(0,7)>k))cl='livre'; g[cl]=(g[cl]||0)+v}
  const v=n=>g[n]||0, preso=v('vence')+v('liquidar')+v('saida')+fgHoje, depois=somaMes(c.saida,1);
  // quando cada coisa presa vira líquida
  const ev=[]; let fiiN=0, fiiV=0, fiiDe=null, fiiAte=null;
  for(const x of r.meses){
    for(const [n,q,t,d,,id] of x.solta){if(t==='fii'){fiiN++;fiiV+=q;fiiDe??=x.m;fiiAte=x.m}else ev.push([x.m,n,q,t==='cdb'?id:null,d,x.m,'cdb'])}
    for(const [n,q] of x.itens)if(q>0&&/^(Saque|Previdência)/.test(n))ev.push([x.m,n,q]);
  }
  if(fiiN)ev.push([fiiDe,fiiN>1?`Venda dos FII, aos poucos até ${rotMes(fiiAte)}`:'Venda dos FII',fiiV,'fii',destVale(c.dest.fii,fiiAte,'fii'),fiiAte,'fii']);
  const pílulas=(id,atual,m,tipo)=>id?`<div class="pills seg apdest">${Object.entries(AP_DEST).filter(([d])=>destVale(d,m,tipo)===d).map(([d,[n]])=>`<button type="button" data-apdk="${id}" data-apdv="${d}" class="${d===atual?'on':''}">${n}</button>`).join('')}</div>`:'';
  ev.sort((a,b)=>a[0].localeCompare(b[0]));
  const anos=[...new Set(ev.map(e=>e[0].slice(0,4)))];
  const pos=r.meses.filter(x=>!x.emp), ano1=pos.slice(0,12).reduce((s,x)=>s+x.sai,0);
  const menor=r.meses.reduce((a,x)=>!a||x.cx<a.cx?x:a,null), pode=Math.floor(Math.max(0,Math.min(v('livre'),menor?menor.cx:0)-ano1)/1000)*1000;
  return`<div class="card"><b>Seus baldes hoje</b><div class="m">Saldos de ${rotMes(k)}, de Investimentos.</div>
    ${linhaAp('💧 Líquido',inteiro(v('livre')),'É o que paga as contas: Tesouro, liquidez diária, caixinhas.')}
    ${linhaAp('🔒 Preso',inteiro(preso),'Ainda não paga conta. Vira líquido nas datas abaixo (CDB, LCA, FII a vender, FGTS, previdência).')}
    ${linhaAp('🏢 FIIs de renda',inteiro(v('fii')),'Ficam aplicados; só os dividendos caem no líquido.')}
    ${v('cupom')>.5?linhaAp('📅 Paga cupom',inteiro(v('cupom')),'Tesouro com juros semestrais. O cupom cai na Selic; o título só é vendido se faltar.'):''}
    ${linhaAp('🗓 Só a partir de 2030',inteiro(v('renda')+v('trava')),'Renda+ e o que vence depois de dez/29.')}
    ${linhaAp('✈️ Viagem e emergência',inteiro(v('fora')),'Inclui a Nomad. Fora das contas do plano.')}</div>
  <div class="card"><b>Quando vence ou vende, para onde vai</b><div class="m">Toque para escolher o balde de destino. Selic é o padrão, como na sua planilha.</div>
    ${anos.map(y=>`<div class="apan">${y}</div>${ev.filter(e=>e[0].startsWith(y)).map(([m,n,q,id,d,ult,tipo])=>`<div class="apq"><i>${MES[+m.slice(5)-1].slice(0,3)}</i><span>${esc(n)}</span><b>${inteiro(q)}</b></div>${pílulas(id,d,ult,tipo)}`).join('')}`).join('')}
    <div class="apan">2030 em diante</div>
    <div class="apq"><i>Jan</i><span>Renda+ começa a pagar todo mês</span><b></b></div>
    ${r.fim.fg>1&&c.fgtsMod==='aniv'?`<div class="apq"><i>${+c.saida.slice(0,4)+3}</i><span>FGTS retido (3 anos fora da CLT)</span><b>${inteiro(r.fim.fg)}</b></div>`:''}
    ${r.fim.trava>1?`<div class="apq"><i>—</i><span>Aplicações de vencimento longo</span><b>${inteiro(r.fim.trava)}</b></div>`:''}</div>
  ${pos.length?`<div class="card"><b>O que fazer para não faltar</b>
    ${linhaAp('1. Tenha um ano de contas líquido',inteiro(ano1),v('livre')>=ano1?`Você já tem: ${inteiro(v('livre'))} líquidos hoje.`:`Hoje há ${inteiro(v('livre'))}; a diferença precisa vir do que vence antes de ${rotMes(depois)}.`)}
    ${linhaAp('2. Ponto mais baixo do líquido',inteiro(menor.cx),`${rotMes(menor.m)}. ${menor.cx>=0?'Não fica negativo.':'Aqui falta dinheiro.'}`)}
    ${linhaAp('3. Dá para prender até',inteiro(pode),pode?'Do líquido de hoje, o que pode ir para prazos até dez/29 sem baixar de um ano de contas.':'Melhor manter tudo líquido.')}
    ${linhaAp('4. Quando algo vencer','','Cai no líquido. Pode reaplicar, respeitando o limite acima.')}
    <div class="m">Isto é uma conta de prazos, não recomendação de investimento. A escolha dos produtos é sua.</div></div>`:''}`;
}
function premissasAp(c,B,r){
  const n=v=>v==null?'':nf(v), d=v=>(+v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const din=(k,rot,v,extra='')=>`<label>${rot}</label><input data-api="${k}" data-din inputmode="numeric" value="${v}" ${extra}>`;
  const campo=(k,rot,v,extra='')=>`<label>${rot}</label><input data-api="${k}" inputmode="decimal" value="${v}" ${extra}>`;
  const mes=(k,rot,v)=>`<label>${rot}</label><input data-api="${k}" type="month" min="2027-01" max="${AP_FIM}" value="${v}">`;
  const sn=(k,rot,v)=>`<label>${rot}</label>${segAp(k,[[1,'Sim'],[0,'Não']],v?1:0)}`;
  const g27=B.media, res=r.resc, ln=ativos().filter(x=>x.inst!=='FGTS'&&saldoEm(x,B.k)>.5).sort((a,b)=>saldoEm(b,B.k)-saldoEm(a,B.k));
  return`<div class="card"><b>Trabalho</b>${mes('saida','Último mês trabalhando',c.saida)}<label>Como saio</label>${segAp('tipo',AP_TIPOS,c.tipo)}
    ${din('guarda','Quanto guardo por mês enquanto trabalho',n(c.guarda),`placeholder="da planilha (média ${inteiro(g27)})"`)}${din('renda','Disso, vai para o Renda+ por mês',n(c.renda||null),'placeholder="0,00"')}
    <div class="apres">${linhaAp('Aviso prévio',inteiro(res.aviso))}${linhaAp('13º proporcional líquido',inteiro(res.liq13))}${linhaAp('Multa do FGTS',inteiro(res.multa))}${linhaAp('Rescisão em dinheiro',inteiro(res.total),'sem férias, consideradas em dia','tot')}</div>
    ${c.tipo==='sem'?sn('seguro','Contar com seguro-desemprego',c.seguro)+'<div class="m">A lei exige não ter renda própria suficiente para se manter. Com as suas aplicações, ele pode ser negado.</div>':''}</div>
  <div class="card"><b>Gastos depois de sair</b><div class="m">Essencial vem de Despesas Mínimas: ${[2027,2028,2029].map(y=>`${y} ${inteiro(B.custo[y])}`).join(' · ')} por mês.</div>
    <label>Folga sobre o essencial</label>${segAp('folga',[0,10,15,25].map(v=>[v,v+'%']),c.folga)}${din('mercado','Mercado e lazer por mês (fora das Despesas Mínimas)',n(c.mercado),`placeholder="da planilha: ${inteiro(B.dia)}"`)}
    ${din('extra','Gasto extra por mês (viagens, outros), em valores de hoje',n(c.extra||null),'placeholder="0,00"')}
    <label>Quanto quero que sobre em dez/29</label>${segAp('metaModo',AP_METAS,c.metaModo)}${c.metaModo==='valor'?din('meta','Valor',n(c.meta)):`<div class="m">Meta: ${inteiro(apAlvo(c,r))}.</div>`}</div>
  <div class="card"><b>Entradas</b>${sn('carroOn','Vender o carro',c.carroOn)}${c.carroOn?din('carroV','Valor do carro',n(r.carroV))+mes('carroM','Mês da venda',r.carroM):'<div class="m">Sem vender, inclua os custos do carro em Despesas Mínimas.</div>'}
    ${campo('fiiDy','Rendimento médio dos FIIs (% ao mês, sobre o saldo total)',d(c.fiiDy))}<div class="m">Sobre os ${inteiro(r.inicio.fii+r.inicio.liq)} de hoje, dá ${inteiro((r.inicio.fii+r.inicio.liq)*c.fiiDy/100)} por mês.</div>${campo('cupom','Cupom do Tesouro com juros semestrais (% do saldo, em jan e jul)',d(c.cupom))}${campo('irPrev','IR no resgate do VGBL (% sobre o rendimento)',d(c.irPrev))}${din('prevAporte','Quanto do saldo de hoje do VGBL é aporte (opcional)',n(c.prevAporte),'placeholder="em branco: IR sobre tudo"')}${r.prevIR?`<div class="m">Resgate de ${inteiro(r.prevIR.bruto)}, IR de ${inteiro(r.prevIR.ir)}, entram ${inteiro(r.prevIR.bruto-r.prevIR.ir)}.</div>`:''}<label>Modalidade do FGTS</label>${segAp('fgtsMod',[['aniv','Saque-aniversário'],['resc','Saque-rescisão']],c.fgtsMod)}${c.fgtsMod==='aniv'?campo('mesFgts','Mês do saque-aniversário (1 a 12)',c.mesFgts)+'<div class="m">Na demissão sai só a multa. A volta ao saque-rescisão leva 25 meses para valer. Confira a sua modalidade no app FGTS.</div>':''}</div>
  <div class="card"><b>Juros e inflação</b><div class="apgr"><span></span><small>2027</small><small>2028</small><small>2029</small><span>Juros % a.a.</span>${[2027,2028,2029].map(y=>`<input data-api="juros.${y}" inputmode="decimal" value="${d(c.juros[y])}">`).join('')}<span>Inflação %</span>${[2027,2028,2029].map(y=>`<input data-api="ipca.${y}" inputmode="decimal" value="${d(c.ipca[y])}">`).join('')}</div>${campo('ir','Imposto sobre os juros e o cupom (%)',d(c.ir))}${campo('jurosRenda','Juro real do Renda+ (% ao ano, acima da inflação)',d(c.jurosRenda))}</div>
  <div class="card"><b>Venda dos FII a liquidar</b>${mes('fiiDe','Vender de',c.fiiDe)}${mes('fiiAte','Até',c.fiiAte)}
    <div class="m">${c.fiiVendas.length?'A lista abaixo substitui o período.':`${inteiro(r.inicio.liq)} divididos em ${Math.max(1,difMes(c.fiiDe,c.fiiAte)+1)} meses: ${inteiro(r.inicio.liq/Math.max(1,difMes(c.fiiDe,c.fiiAte)+1))} por mês. Se quiser, informe fundo por fundo abaixo.`}</div>
    ${c.fiiVendas.map((p,i)=>`<div class="apl"><span>${esc(p.n)}<small>${rotMes(p.m)}</small></span><b>${inteiro(p.v)}</b><button type="button" class="apx" data-apfx="${i}" aria-label="Excluir">✕</button></div>`).join('')}
    <label>Fundo</label><input id="apfn" placeholder="ex.: XXXX11" autocapitalize="characters"><label>Valor</label><input id="apfv" data-din inputmode="numeric" placeholder="0,00"><label>Mês</label><input id="apfm" type="month" min="2027-01" max="${AP_FIM}"><button type="button" class="pri" id="apfad">+ Incluir venda</button></div>
  <div class="card"><b>Entradas e gastos pontuais</b>${c.pontuais.map((p,i)=>`<div class="apl"><span>${esc(p.n)}<small>${rotMes(p.m)}</small></span><b class="${p.v<0?'neg':'pos'}">${p.v<0?'−':'+'}${inteiro(Math.abs(p.v))}</b><button type="button" class="apx" data-apx="${i}" aria-label="Excluir">✕</button></div>`).join('')}
    <label>Descrição</label><input id="apn" placeholder="ex.: reforma"><label>Valor</label><input id="apv" data-din inputmode="numeric" placeholder="0,00"><label>Mês</label><input id="apm" type="month" min="2027-01" max="${AP_FIM}"><div class="pills seg" id="aps"><button type="button" class="on" data-s="-1">Gasto</button><button type="button" data-s="1">Entrada</button></div><button type="button" class="pri" id="apad">+ Incluir</button></div>
  <div class="card"><b>Papel de cada aplicação</b><div class="m">Toque para mudar.</div>${ln.map(x=>`<button type="button" class="apa" data-apa="${x.id}"><span>${esc(x.nome)}<small>${esc(x.inst)} · ${inteiro(saldoEm(x,B.k))}</small></span><em>${AP_CL[classeAp(c,x)]}</em></button>`).join('')}</div>
  <button type="button" id="apzera">↺ Voltar às premissas iniciais</button>`;
}
const apRecorre=n=>/^(Dividendos|Seguro-desemprego|Cupom|Saque-aniversário)/.test(n);
// com que dinheiro as contas do mês são pagas: o que cai na conta e, se faltar, saque da Selic.
// Juros ficam aplicados; CDB vencido, venda de FII e previdência vão para um balde.
const AP_FONTES=[['sal','Salário',/^Guardado/],['seg','Seguro',/^Seguro/],['div','Dividendos',/^Dividendos/],['cup','Cupom',/^Cupom/],['fgts','FGTS',/^Saque/],['ext','Rescisão e carro',null]];
const apContas=x=>x.sai+x.itens.filter(i=>i[0]==='Aporte no Renda+').reduce((s,i)=>s+i[1],0);
function apPagamento(x){
  const contas=apContas(x), disp={};
  for(const [n,v] of x.itens)if(v>0&&!/^Previdência/.test(n)){const k=(AP_FONTES.find(f=>f[2]?.test(n))||AP_FONTES.at(-1))[0];disp[k]=(disp[k]||0)+v}
  let falta=contas, sobra=0; const usos={};
  for(const [k] of AP_FONTES){const d=disp[k]||0, u=Math.min(falta,d); if(u>.5){usos[k]=u;falta-=u} sobra+=d-u}
  return{contas,usos,saque:falta>.5?falta:0,sobra};
}
// médias por ano dos meses já sem salário
function apPorAno(r){
  const o={};
  for(const x of r.meses){if(x.emp)continue; const a=o[x.m.slice(0,4)]??={n:0,de:x.m,ate:x.m,v:{},gasto:0,saque:0,usos:{},com:0,juros:0}; a.n++; a.ate=x.m; a.gasto+=x.sai; a.juros+=x.rend; const g=apPagamento(x); for(const [k,v] of Object.entries(g.usos))a.usos[k]=(a.usos[k]||0)+v; a.saque+=g.saque; if(g.saque>.5)a.com++;
    for(const [n,v] of x.itens){const k=/^Seguro/.test(n)?'seg':/^Dividendos/.test(n)?'div':/^Cupom/.test(n)?'cup':/^Saque-aniv/.test(n)?'fgts':v<0?({'Despesas essenciais':'ess','Mercado e lazer':'dia','Gasto extra':'extra','Parcelas já assumidas':'parc'}[n]||'outros'):null; if(k)a.v[k]=(a.v[k]||0)+Math.abs(v)}}
  return o;
}
function mensalAp(c,r){
  const o=apPorAno(r), anos=Object.keys(o); if(!anos.length)return'';
  const num=v=>Math.round(v).toLocaleString('pt-BR'), med=(y,k)=>(o[y].v[k]||0)/o[y].n, tem=k=>anos.some(y=>o[y].v[k]);
  const ln=(rot,f,cls='')=>`<tr class="${cls}"><th>${rot}</th>${anos.map(y=>`<td>${f(y)}</td>`).join('')}</tr>`;
  const item=(rot,k)=>tem(k)?ln(rot,y=>num(med(y,k))):'';
  return`<div class="card"><b>Quanto gasto e quanto saco por mês</b><div class="m">Média mensal em reais, já sem salário.</div>
  <table class="apt"><tr><th></th>${anos.map(y=>`<td>${y}<small>${o[y].n<12?MES[+o[y].de.slice(5)-1].slice(0,3).toLowerCase()+'–'+MES[+o[y].ate.slice(5)-1].slice(0,3).toLowerCase():'ano todo'}</small></td>`).join('')}</tr>
    ${item(`Despesas Mínimas${c.folga?' +'+c.folga+'%':''}`,'ess')}${item('Mercado e lazer','dia')}${item('Gasto extra','extra')}${item('Parcelas já assumidas','parc')}${item('Outros gastos','outros')}
    ${ln('Você gasta',y=>num(o[y].gasto/o[y].n),'sub')}
    ${AP_FONTES.filter(([k])=>anos.some(y=>o[y].usos[k])).map(([k,rot])=>ln('Pago com '+rot.toLowerCase().replace('fgts','FGTS'),y=>`<span class="pos">${num((o[y].usos[k]||0)/o[y].n)}</span>`)).join('')}
    ${ln('Você saca da Selic',y=>num(o[y].saque/o[y].n),'saca')}
    ${ln('Saque no ano',y=>num(o[y].saque),'noano')}
    ${ln('Meses com saque',y=>`${o[y].com} de ${o[y].n}`,'noano')}
    ${ln('Juros que ficam na Selic',y=>num(o[y].juros/o[y].n),'noano')}</table>
  <div class="m">O que não é pago pelo dinheiro que cai na conta você saca da Selic. Juros, dividendos e seguro não são garantidos.</div></div>`;
}
// de onde vem o valor do Renda+ em dez/29
function rendaAp(c,r,def){
  const hoje=r.inicio.renda, fim=r.fim.renda, novos=c.renda*r.meses.filter(x=>x.emp).length; if(!(hoje>0))return'';
  const meses=r.meses.length, jr=Math.pow(1+c.jurosRenda/100,meses/12);
  return`<div class="card"><b>Por que o Renda+ chega a esse valor</b>
    ${linhaAp('Vale hoje',inteiro(hoje))}
    ${linhaAp('+ inflação do período',inteiro(hoje*def-hoje),`${nf((def-1)*100)}% só para manter o poder de compra`)}
    ${novos>.5?linhaAp('+ aportes até a saída',inteiro(novos)):''}
    ${linhaAp(`+ juro real de ${String(c.jurosRenda).replace('.',',')}% ao ano`,inteiro(fim-hoje*def-novos),`${nf((jr-1)*100)}% acumulado em ${meses} meses`)}
    ${linhaAp('Em dez/29',inteiro(fim),`${inteiro(fim/def)} em dinheiro de hoje`,'tot')}
    <div class="m">É uma estimativa: antes de 2030 o preço sobe e desce com os juros do mercado. O que o título garante é a renda mensal corrigida pela inflação. O juro real pode ser mudado em Premissas.</div></div>`;
}
const atualizaAp=()=>{if(view==='apos'&&!dlg.open&&!(document.activeElement?.tagName==='INPUT'&&main.contains(document.activeElement)))telaApos()};
function telaApos(){
  if(!S.inv||!S.pat){main.innerHTML='<div class="card">Carregando…</div>';return}
  const c=apCfg(), B=apBase(), r=apSim(c,B);
  const tela={visao:visaoAp,meses:mesesAp,guardar:baldesAp,prem:premissasAp}[aposAba];
  const w=main.querySelector('.apw'), rolagem=w?[w.scrollTop,w.scrollLeft]:null;
  main.innerHTML=`<div class="apos ${aposAba==='meses'?'larga':''}"><div class="pills seg rolar apabas">${[['visao','Visão'],['meses','Mês a mês'],['guardar','Baldes'],['prem','Premissas']].map(([k,n])=>`<button type="button" data-apt="${k}" class="${aposAba===k?'on':''}">${n}</button>`).join('')}</div>${tela(c,B,r)}</div>`;
  const q=s=>main.querySelectorAll(s), muda=o=>{gravarAp({...apCfg(),...o});telaApos()};
  q('[data-apt]').forEach(b=>b.onclick=()=>{aposAba=b.dataset.apt;telaApos();scrollTo(0,0)});
  q('[data-apm]').forEach(b=>b.onclick=()=>{let m=somaMes(c.saida,+b.dataset.apm); if(m<'2027-01')m='2027-01'; if(m>AP_FIM)m=AP_FIM; muda({saida:m})});
  q('[data-apk]').forEach(b=>b.onclick=()=>{const k=b.dataset.apk, v=b.dataset.av; muda({[k]:k==='tipo'||k==='fgtsMod'||k==='metaModo'?v:k==='folga'?+v:v==='1'})});
  q('[data-apc]').forEach(b=>b.onclick=()=>{const [,o]=apCenarios(c)[+b.dataset.apc];if(o){muda(o);scrollTo(0,0)}});
  if(rolagem){const n=main.querySelector('.apw');if(n){n.scrollTop=rolagem[0];n.scrollLeft=rolagem[1]}}
  let pend=false; const redesenha=()=>setTimeout(()=>{if(pend&&view==='apos'&&!document.activeElement?.dataset?.api){pend=false;telaApos()}},60);
  const salva=o=>{gravarAp({...apCfg(),...o});pend=true;redesenha()};
  q('[data-din]').forEach(i=>{i.oninput=()=>i.value=mascara(i.value.replace(/\D/g,'').slice(0,11))});
  q('[data-api]').forEach(i=>{i.onblur=()=>{if(i.value!==i.defaultValue)i.onchange();redesenha()};i.onfocus=()=>i.type!=='month'&&i.select();i.onchange=()=>{i.defaultValue=i.value;const [k,y]=i.dataset.api.split('.'), t=i.value.trim();
    let v=i.type==='month'?(t||null):t===''?null:lerValor(t.replace('%',''));
    if(t!==''&&v===null)return telaApos();
    if(y)return salva({[k]:{...apCfg()[k],[y]:v??AP_PAD[k][y]}});
    if(v===null&&!['guarda','carroV','carroM','mercado','prevAporte'].includes(k))v=AP_PAD[k];
    if(k==='mesFgts')v=Math.min(12,Math.max(1,Math.round(v)));
    salva({[k]:v})}});
  const fix=$('#apfix'); if(fix)fix.onclick=()=>{const m={[B.k]:apReal(c,B.k)};for(const x of r.meses)m[x.m]=r2(x.patr);const antes=c.ref||null;muda({ref:{v:2,em:new Date().toISOString().slice(0,10),m}});aviso('Plano fixado',()=>muda({ref:antes}))};
  q('[data-apfx]').forEach(b=>b.onclick=()=>muda({fiiVendas:c.fiiVendas.filter((_,i)=>i!==+b.dataset.apfx)}));
  const fa=$('#apfad'); if(fa)fa.onclick=()=>{const n=$('#apfn').value.trim().toUpperCase(), v=lerValor($('#apfv').value), m=$('#apfm').value;if(!n||!v||!m)return aviso('Preencha fundo, valor e mês',()=>{});muda({fiiVendas:[...c.fiiVendas,{n,m,v}].sort((a,b)=>a.m.localeCompare(b.m))})};
  const tb=main.querySelector('.apm tbody'); if(tb)tb.onclick=e=>{const cel=e.target.closest('td,th'), m=cel?.parentElement.dataset.l; if(!m)return; if(cel.tagName==='TH'){if(/-/.test(m))detalheAp(c,B,r,m,'mes')}else if(cel.dataset.k)detalheAp(c,B,r,m,cel.dataset.k)};
  q('[data-apdk]').forEach(b=>b.onclick=()=>muda({dest:{...c.dest,[b.dataset.apdk]:b.dataset.apdv}}));
  q('[data-apj]').forEach(b=>b.onclick=()=>{const w=main.querySelector('.apw'), h=w?.querySelector(`th[data-g="${b.dataset.apj}"]`);if(h)w.scrollTo({left:w.scrollLeft+h.getBoundingClientRect().left-w.querySelector('tbody th').getBoundingClientRect().right,behavior:'smooth'})});
  q('[data-apx]').forEach(b=>b.onclick=()=>muda({pontuais:c.pontuais.filter((_,i)=>i!==+b.dataset.apx)}));
  q('#aps button').forEach(b=>b.onclick=()=>q('#aps button').forEach(o=>o.classList.toggle('on',o===b)));
  const ad=$('#apad'); if(ad)ad.onclick=()=>{const n=$('#apn').value.trim(), v=lerValor($('#apv').value), m=$('#apm').value, s=+$('#aps .on').dataset.s;if(!n||!v||!m)return aviso('Preencha descrição, valor e mês',()=>{});muda({pontuais:[...c.pontuais,{n,m,v:s*v}].sort((a,b)=>a.m.localeCompare(b.m))})};
  q('[data-apa]').forEach(b=>b.onclick=()=>{const x=ativos().find(a=>a.id===b.dataset.apa);
    dlg.innerHTML=`<div class="topo"><h2>${esc(x.nome)}</h2><button type="button" data-no>✕</button></div><div class="m">Que papel tem no plano?</div><div class="pills aprol">${Object.entries(AP_CL).map(([k,n])=>`<button type="button" data-cl="${k}" class="${classeAp(c,x)===k?'on':''}">${n}</button>`).join('')}</div>`;
    dlg.querySelector('[data-no]').onclick=()=>dlg.close(); dlg.querySelectorAll('[data-cl]').forEach(o=>o.onclick=()=>{dlg.close();muda({cls:{...c.cls,[x.id]:o.dataset.cl}})}); dlg.showModal()});
  const z=$('#apzera'); if(z)z.onclick=async()=>{if(await confirmar('Voltar todas as premissas da aposentadoria ao início? O plano fixado é mantido.'))muda({...AP_PAD,ref:c.ref||null})};
}
function minimas(){
  const l=despesasAno(anoMin()), extras=cfgMin().extras.map((e,i)=>{const val=e.val??e.v, vz=e.vz??12;return{nome:e.n,cat:'Incluídas por você',val,vz,valor:r2(val*vz/12),on:true,extra:i}});
  return{l,extras,dentro:[...l.filter(d=>d.on),...extras],todas:l.reduce((a,d)=>a+d.auto,0)};
}
const porCat=l=>Object.entries(l.reduce((o,d)=>((o[d.cat]??=[]).push(d),o),{})).map(([c,it])=>[c,it.sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')),it.reduce((a,d)=>a+(d.on?d.valor:0),0)]).sort((a,b)=>a[0].localeCompare(b[0],'pt-BR'));
const notaMin=d=>d.val!==d.autoVal||d.vz!==d.autoVz?`${anoMin()>ANO_MIN?'com o reajuste':'na planilha'}: ${d.autoVz} × ${nf(d.autoVal)}`:'';
const pillsMin=()=>`<div class="pills seg rolar">${anosMin().map(a=>`<button type="button" data-minano="${a}" class="${a===anoMin()?'on':''}">${a}</button>`).join('')}</div>`;
function ligaMin(redesenha){
  main.querySelectorAll('[data-minano]').forEach(b=>b.onclick=e=>{e.stopPropagation();minAno=+b.dataset.minano;redesenha()});
  ligaIrTest();
}
function gravarMin(c){const m=S.cfg.minimas||{}, {itens,extras,anos,aj,...geral}=c, a=anoMin();
  S.cfg.minimas={...m,...geral,...(a>ANO_MIN?{aj:{...m.aj,[a]:{...m.aj?.[a],itens}}}:{anos:{...m.anos,[a]:{itens,extras}}})};return gravar([['set','meta/config',S.cfg]])}
// linhas incluídas à mão nos anos reajustados: guarda só o que mudou naquele ano
function ajustaExtras(f){const m=S.cfg.minimas||{}, a=anoMin(), x=JSON.parse(JSON.stringify(m.aj?.[a]||{}));
  x.add??=[];x.del??=[];x.mud??={};f(x);S.cfg.minimas={...m,aj:{...m.aj,[a]:x}};return gravar([['set','meta/config',S.cfg]])}
function telaMinCfg(){
  const {l,extras,dentro}=minimas(), total=dentro.reduce((a,d)=>a+d.valor,0), y=scrollY;
  const campos=(d,k)=>`<div class="mnum"><label><small>Valor</small><input data-minv="${k}" data-din inputmode="numeric" value="${nf(d.val)}"></label><i>×</i><label class="mvz"><small>Vezes/ano</small><input data-minn="${k}" inputmode="numeric" value="${d.vz}"></label><b><em data-minm="${k}">${nf(d.valor)}</em><small>por mês</small></b></div>`;
  const linha=d=>`<div class="min ${d.on?'on':''}"><button type="button" class="mck" data-mink="${esc(d.k)}" aria-pressed="${d.on}" aria-label="Contar ${esc(d.nome)}">✓</button><span>${esc(d.nome)}<small data-nota="${esc(d.k)}">${notaMin(d)}</small></span>${campos(d,esc(d.k))}</div>`;
  const ano=anoMin(), seg=ano>ANO_MIN, avulso=d=>d.av;
  const bloco=x=>porCat(x).map(([c,it,t])=>`<div class="card"><div class="mcab"><b>${esc(c)}</b><span data-minc="${esc(c)}">${t?brl(t)+'/mês':''}</span></div>${it.map(linha).join('')}</div>`).join('');
  main.innerHTML=`${irTest('minfim','Ver os totais →')}${pillsMin()}<div class="card"><b id="mtot">${brl(total)} por mês</b><div class="m">Marque o que é indispensável. Em cada linha, informe o valor de cada cobrança e quantas vezes ela vem no ano; a média por mês sai daí. ${seg?`Os valores de ${ano} são os de ${ano-1} com o reajuste; o que você digitar aqui vale deste ano em diante. Apague um campo para voltar ao reajustado.`:`Os números vêm de ${ano}; apague um campo para voltar ao da planilha.`}</div></div>
  ${seg?`<div class="card"><b>Reajuste</b><label>Aumento sobre ${ano-1} (%)</label><input id="mreaj" inputmode="decimal" value="${String(reajMin(ano)).replace('.',',')}"></div>`:''}
  ${cfgMin().importado||seg?'':'<div class="card"><b>Valores da aba Despesas Fixas</b><div class="m">Carregue o arquivo despesas-minimas.json.</div><input type="file" id="marq" accept=".json"></div>'}
  <div class="card"><b>Folga de segurança</b>${cfgMin().pct.map((p,i)=>`<label>Aumento ${i+1} (%)</label><input data-minp="${i}" inputmode="decimal" value="${String(p).replace('.',',')}">`).join('')}</div>
  ${bloco(l.filter(d=>!avulso(d)))}
  <div class="card"><b>Outra despesa</b><div class="m">Algo que não está na planilha, como um plano descontado do salário.</div>${extras.map(e=>`<div class="min on"><button type="button" class="mck" data-minx="${e.extra}" aria-label="Remover ${esc(e.nome)}">✕</button><span>${esc(e.nome)}</span>${campos(e,'#'+e.extra)}</div>`).join('')}<label>Nome</label><input id="mnome"><label>Valor de cada cobrança</label><input id="mval" data-din inputmode="numeric" placeholder="0,00"><label>Vezes no ano</label><input id="mvz" inputmode="numeric" value="12"><button type="button" id="mad">+ Incluir</button></div>
 <button type="button" id="mzera">↺ Voltar os valores de ${ano} ${seg?'ao reajuste':'aos da planilha'}</button>
  <details class="card" id="mavu" ${minAvulsos?'open':''}><summary><b>Gastos esporádicos fora da lista (${l.filter(avulso).length})</b></summary>${l.filter(avulso).sort((a,b)=>b.auto-a.auto).map(linha).join('')}</details>`;
  scrollTo(0,y); ligaMin(telaMinCfg);
  const rj=$('#mreaj'); if(rj){rj.onfocus=()=>rj.select();rj.onchange=()=>{const v=lerValor(rj.value.replace('%',''));if(v===null)return telaMinCfg();const c=cfgMin();c.reaj={...c.reaj,[ano]:v};gravarMin(c);telaMinCfg()}}
  const arq=$('#marq'); if(arq)arq.onchange=async e=>{try{const d=JSON.parse(await e.target.files[0].text());if(d.tipo!=='minimas')throw 0;await aplicarMinimas(d)}catch{avisar('Arquivo não reconhecido.')}};
  $('#mavu').ontoggle=e=>{minAvulsos=e.target.open};
  const muda=(k,f)=>{const c=cfgMin();c.itens={...c.itens,[k]:{...c.itens[k]}};f(c.itens[k]);gravarMin(c);telaMinCfg()};
  main.querySelectorAll('[data-minp]').forEach(e=>{e.onfocus=()=>e.select();e.onchange=()=>{const v=lerValor(e.value.replace('%',''));if(v===null)return telaMinCfg();const c=cfgMin();c.pct=c.pct.map((p,i)=>i===+e.dataset.minp?Math.abs(v):p);gravarMin(c);telaMinCfg()}});
  main.querySelectorAll('[data-mink]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.mink,on=b.getAttribute('aria-pressed')!=='true';muda(k,i=>i.on=on)});
  const atualiza=()=>{
    const {l,extras,dentro}=minimas();
    for(const d of [...l,...extras.map(e=>({...e,k:'#'+e.extra}))]){
      const q=a=>main.querySelector(`[${a}="${CSS.escape(d.k)}"]`), m=q('data-minm'); if(!m)continue;
      m.textContent=nf(d.valor);
      for(const [a,v] of [['data-minv',nf(d.val)],['data-minn',String(d.vz)]]){const i=q(a);if(i&&i!==document.activeElement)i.value=v}
      const n=q('data-nota'); if(n)n.textContent=notaMin(d);
    }
    for(const [c,,t] of porCat([...l,...extras])){const x=main.querySelector(`[data-minc="${CSS.escape(c)}"]`);if(x)x.textContent=t?brl(t)+'/mês':''}
    $('#mtot').textContent=brl(dentro.reduce((a,d)=>a+d.valor,0))+' por mês';
  };
  // muda o valor ou as vezes, de uma linha da planilha ou de uma incluída (#número)
  const poe=(k,campo,v)=>{const c=cfgMin();
    if(k[0]==='#'&&seg){const n=c.extras[+k.slice(1)].n;ajustaExtras(x=>{const o={...x.mud[n]};if(v===null)delete o[campo];else o[campo]=v;x.mud[n]=o});return atualiza()}
    if(k[0]==='#'){const i=+k.slice(1);if(v!==null)c.extras=c.extras.map((e,j)=>j===i?{n:e.n,val:e.val??e.v,vz:e.vz??12,[campo]:v}:e)}
    else{const atual=minimas().l.find(d=>d.k===k), x={...c.itens[k]}; if(x.v!=null){x.val??=atual.val;delete x.v} if(v===null)delete x[campo];else x[campo]=v; c.itens={...c.itens,[k]:x}}
    gravarMin(c);atualiza()};
  main.querySelectorAll('[data-minv]').forEach(e=>{e.onfocus=()=>e.select();e.onchange=()=>{const v=lerValor(e.value);poe(e.dataset.minv,'val',v===null?null:Math.abs(v))}});
  main.querySelectorAll('[data-minn]').forEach(e=>{e.onfocus=()=>e.select();e.onchange=()=>{const v=parseInt(e.value,10);poe(e.dataset.minn,'vz',v>0?Math.min(v,366):null)}});
  main.querySelectorAll('[data-minx]').forEach(b=>b.onclick=e=>{e.stopPropagation();const c=cfgMin();if(seg){const n=c.extras[+b.dataset.minx].n;ajustaExtras(x=>{x.del=[...new Set([...x.del,n])];x.add=x.add.filter(y=>y.n!==n);delete x.mud[n]})}else{c.extras=c.extras.filter((_,i)=>i!==+b.dataset.minx);gravarMin(c)}telaMinCfg()});
  $('#mzera').onclick=async e=>{e.stopPropagation();if(!await confirmar(`Apagar os valores e vezes que você digitou em ${ano}? As marcações continuam.`))return;
    const c=cfgMin();c.itens=Object.fromEntries(Object.entries(c.itens).map(([k,{val,vz,v,...x}])=>[k,x]));gravarMin(c);if(seg)ajustaExtras(x=>{x.mud={}});telaMinCfg()};
  $('#mad').onclick=e=>{e.stopPropagation();const n=$('#mnome').value.trim(),v=lerValor($('#mval').value),vz=parseInt($('#mvz').value,10);if(!n||!v||!(vz>0))return avisar('Informe o nome, o valor e as vezes.');const c=cfgMin(), novo={n,val:Math.abs(v),vz};if(seg)ajustaExtras(x=>{x.add=[...x.add.filter(y=>y.n!==n),novo];x.del=x.del.filter(y=>y!==n);delete x.mud[n]});else{c.extras=[...c.extras,novo];gravarMin(c)}telaMinCfg()};
}
function telaMinFim(){
  const {dentro,todas}=minimas(), total=dentro.reduce((a,d)=>a+d.valor,0), f=[1,...cfgMin().pct.map(p=>1+p/100)];
  const cels=v=>f.map(x=>`<td>${inteiro(v*x)}</td>`).join('');
  main.innerHTML=`${irTest('mincfg','← Voltar para Configuração')}${pillsMin()}<div class="card"><b>Despesas mínimas · ${anoMin()}</b><div class="m">Valores por mês.${anoMin()>ANO_MIN?` Ano de ${anoMin()-1} reajustado em ${String(reajMin(anoMin())).replace('.',',')}%.`:''} As colunas com percentual são a folga de segurança.</div>
  <table class="ttab mtab"><tr><th></th><th>Hoje</th>${cfgMin().pct.map(p=>`<th>+${String(p).replace('.',',')}%</th>`).join('')}</tr>${porCat(dentro).map(([c,it,t])=>`<tr class="tt"><th>${esc(c)}</th>${cels(t)}</tr>${it.map(d=>`<tr><th><small>${esc(d.nome)}<br>${d.vz} × ${nf(d.val)}</small></th>${cels(d.valor)}</tr>`).join('')}`).join('')}
  <tr class="tt tot"><th>Total por mês</th>${cels(total)}</tr><tr class="tt"><th>Por ano</th>${cels(total*12)}</tr><tr><th>Reserva de 6 meses</th>${cels(total*6)}</tr></table>
  <div class="m">A média de todos os gastos de ${anoMin()}${anoMin()>ANO_MIN?' (projetada pelo reajuste)':''}, sem poupança e sem as linhas retiradas, é ${inteiro(todas)} por mês.</div></div>`;
  ligaMin(telaMinFim);
}
// ---------- prestação de contas ----------
// os nomes ficam na configuração (no banco de dados), não no código
const semAcento=t=>String(t).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const VAR={a:'[aáàâã]',e:'[eéê]',i:'[ií]',o:'[oóôõ]',u:'[uúü]',c:'[cç]'};
const pessoas=()=>(S.cfg?.pessoas||[]).map(n=>{const k=semAcento(n);return[k,n,new RegExp([...k].map(l=>VAR[l]||l.replace(/[^a-z0-9 ]/g,'.')).join(''),'i')]});
let prestP='', prestM=null;
// linhas "Reembolso ..." e "Desconto ..."; desconto sem nome fica com a primeira pessoa da lista
const ehDesconto=x=>/^descontos?$/i.test(x.cat||'');
// a categoria Desconto (ou Reembolsos) com a subcategoria no nome da pessoa vale mais que a descrição
const pessoaDe=x=>{if(x.tipo!=='mov')return null; const l=pessoas();
  if(x.sub&&(ehDesconto(x)||/^reembolsos?$/i.test(x.cat||''))){const p=l.find(k=>k[2].test(x.sub));if(p)return p[0]}
  if(!/^\s*(reembolso|desconto)/i.test(x.desc))return null;
  return l.find(p=>p[2].test(x.desc))?.[0]||(/^\s*desconto/i.test(x.desc)?l[0]?.[0]:null)||null};
const nomeItem=(x,p)=>{const t=x.desc.trim().replace(/^reembolso\s+/i,'').replace(p[2],'').replace(/^[\s\-–]+|[\s\-–]+$/g,'').replace(/\s{2,}/g,' ');return (t||x.desc.trim()).replace(/^./,c=>c.toUpperCase())};
function dadosPrest(ano,m){
  const p=pessoas().find(k=>k[0]===prestP), doMes=S.lanc.filter(x=>anoDe(x)===ano&&x.mes===m);
  const itens=doMes.filter(x=>pessoaDe(x)===p[0]).map(x=>({id:x.id,nome:nomeItem(x,p),parc:x.parcela||'',v:ehDesconto(x)?-Math.abs(valorDe(x))||0:valorDe(x),cartao:!!x.auto,desconto:ehDesconto(x)||/^\s*desconto/i.test(x.desc)})).filter(i=>i.v||i.desconto); // desconto aparece mesmo zerado
  const cartao=itens.some(i=>i.cartao)?doMes.filter(x=>x.tipo==='mov'&&meio(x.meio)?.reembolsavel).sort((a,b)=>dataLinha(a).t.localeCompare(dataLinha(b).t))
    .map(x=>({id:x.id,data:dataLinha(x).t,nome:x.desc.trim(),parc:x.parcela||'',v:-valorDe(x)})):[];
  return{p,itens,cartao,total:itens.reduce((s,i)=>s+i.v,0),titulo:`${MES[m-1]} de ${ano}`};
}
const rotTotal=t=>t<0?'Tenho a te devolver':'Total a pagar';
const textoPrest=d=>[`${d.p[1]}, segue a prestação de ${d.titulo}:`,'',...d.itens.map(i=>`• ${i.nome}${i.parc?' ('+i.parc+')':''}: ${brl(i.v)}`),'',`*${rotTotal(d.total)}: ${brl(Math.abs(d.total))}*`,
  ...(d.cartao.length?['','Detalhe do cartão:',...d.cartao.map(c=>`${c.data} ${c.nome}${c.parc?' ('+c.parc+')':''}: ${brl(c.v)}`)]:[])].join('\n');
const VERM='#c0392b', VERDE='#17744b';
function imagemPrest(d){
  const L=[['h',`Prestação de contas`],['s',`${d.p[1]} · ${d.titulo}`],...d.itens.map(i=>['i',i.nome+(i.parc?` (${i.parc})`:''),brl(i.v),i.desconto?VERDE:VERM]),['t',rotTotal(d.total),brl(Math.abs(d.total)),d.total>0?VERM:VERDE],
    ...(d.cartao.length?[['s','Detalhe do cartão'],...d.cartao.map(c=>['c',`${c.data}  ${c.nome}${c.parc?` (${c.parc})`:''}`,brl(c.v),VERM])]:[])];
  const alt={h:56,s:44,i:40,t:64,c:30}, W=720, cv=document.createElement('canvas'), g=cv.getContext('2d');
  cv.width=W;cv.height=L.reduce((s,l)=>s+alt[l[0]],48); g.fillStyle='#fff';g.fillRect(0,0,W,cv.height); let y=24;
  for(const[k,a_,b,tom]of L){const h=alt[k];
    if(k==='t'){g.fillStyle=tom;g.fillRect(24,y+6,W-48,h-12)}
    g.fillStyle=k==='t'?'#fff':k==='s'?'#5a6478':'#14213d';
    g.font=`${k==='h'?'700 32':k==='s'?'600 22':k==='t'?'700 26':k==='c'?'400 18':'400 23'}px -apple-system,Helvetica,Arial,sans-serif`;g.textBaseline='middle';
    let t=a_;const max=W-80-(b?g.measureText(b).width+20:0); if(g.measureText(t).width>max){while(g.measureText(t+'…').width>max)t=t.slice(0,-1);t+='…'}
    g.textAlign='left';g.fillText(t,40,y+h/2); if(b){g.textAlign='right';if(tom&&k!=='t')g.fillStyle=tom;if(k==='i')g.font='700 24px -apple-system,Helvetica,Arial,sans-serif';g.fillText(b,W-40,y+h/2)}
    if(k==='i'||k==='c'){g.fillStyle='#e6e8ee';g.fillRect(40,y+h-1,W-80,1)}
    y+=h}
  return cv;
}
async function enviarImagem(d){
  const cv=imagemPrest(d), url=cv.toDataURL('image/png'), nome=`prestacao-${d.p[0]}-${d.titulo.replace(/ de /,'-').toLowerCase().normalize('NFD').replace(/[^a-z0-9-]/g,'')}.png`;
  try{const blob=await new Promise(r=>cv.toBlob(r,'image/png')), file=new File([blob],nome,{type:'image/png'});
    if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file]});return}}catch(e){if(e.name==='AbortError')return}
  dlg.innerHTML=`<div class="topo"><h2>Imagem pronta</h2><button type="button" data-no>✕</button></div><div class="m">Toque e segure na imagem para salvar ou compartilhar.</div><img src="${url}" alt="Prestação de contas" style="width:100%;border:1px solid var(--l);border-radius:8px">`;
  dlg.querySelector('[data-no]').onclick=()=>dlg.close(); if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}
async function copiarTexto(d){
  const t=textoPrest(d);
  try{await navigator.clipboard.writeText(t);aviso('Texto copiado');return}catch{}
  dlg.innerHTML=`<div class="topo"><h2>Texto da prestação</h2><button type="button" data-no>✕</button></div><div class="m">Selecione tudo e copie.</div><textarea rows="14" readonly style="width:100%">${esc(t)}</textarea>`;
  dlg.querySelector('[data-no]').onclick=()=>dlg.close(); if(!dlg.open)dlg.showModal(); dlg.querySelector('textarea').select();
}
function novoItemPrest(ano,m){
  const p=pessoas().find(k=>k[0]===prestP);
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>Novo item · ${p[1]}</h2><button type="button" data-no>✕</button></div><div class="m">${MES[m-1]} de ${ano}</div>
  <label>Tipo</label>${pills('tp',[['Reembolso','Ela me paga'],['Desconto','Desconto para ela']],'Reembolso')}<label>Descrição</label><input name="desc" placeholder="ex.: estacionamento"><label>Valor</label><input name="valor" inputmode="numeric" placeholder="0,00">
  <div class="acoes"><button type="button" class="pri">Salvar</button></div></form>`;
  const f=$('#f'); f.onsubmit=e=>e.preventDefault(); f.oninput=e=>{if(e.target.name==='valor')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))};
  dlg.querySelector('[data-no]').onclick=()=>dlg.close();
  dlg.querySelector('.pri').onclick=e=>{e.stopPropagation();const tp=f.querySelector('[name=tp]:checked').value, ds=f.elements.desc.value.trim(), v=num(f.elements.valor.value);
    if(!ds||!(v>0))return avisar('Informe a descrição e o valor.');
    const id=uid(); dlg.close(); gravar([['set','lanc/'+id,{id,mes:m,...(ano!==2027?{ano}:{}),q:2,dia:'',desc:`${tp} ${p[1]} - ${ds}`,...(()=>{const c=tp==='Desconto'&&S.cfg.categorias.find(k=>/^descontos?$/i.test(k.nome)),s=c&&(c.subs||[]).find(k=>p[2].test(k.nome));return c?{cat:c.nome,sub:s?.nome||''}:{cat:'Reembolsos'}})(),valor:tp==='Desconto'?-v:v,conta:'nubank',meio:'conta',parcela:'',obs:'',ord:Date.now(),tipo:'mov',pago:false}]]);telaPrest()};
  if(!dlg.open)dlg.showModal();
}
function telaPrest(){
  const PESSOAS=pessoas();
  if(!PESSOAS.length){main.innerHTML='<div class="card"><b>Prestação de contas</b><div class="m">Importe o arquivo de dados em Ajustes para carregar as pessoas.</div></div>';return}
  if(!PESSOAS.some(p=>p[0]===prestP))prestP=PESSOAS[0][0];
  const hoje=new Date(), ano=anoSel??anoPadrao(), m=prestM??(hoje.getFullYear()===ano?hoje.getMonth()+1:1), d=dadosPrest(ano,m);
  const linha=(id,esq,dir,cls)=>`<div data-e="${id}"><span>${esq}</span><b class="${cls}">${dir}</b></div>`;
  const corI=i=>i.desconto?'vd':'vm', corT=d.total>0?'vm':'vd';
  main.innerHTML=`${pillsAno(ano)}<div class="barra"><div class="pills seg">${MES.map((n,i)=>`<button data-pm="${i+1}" class="${m===i+1?'on':''}">${n.slice(0,3)}</button>`).join('')}</div></div>
  <div class="barra"><div class="pills seg">${PESSOAS.map(p=>`<button data-pp="${p[0]}" class="${prestP===p[0]?'on':''}">${p[1]}</button>`).join('')}</div></div>
  <div class="card prest"><small>Prestação de contas</small><h3>${d.p[1]} · ${d.titulo}</h3>${d.itens.length?d.itens.map(i=>linha(i.id,esc(i.nome)+(i.parc?` <small>${esc(i.parc)}</small>`:''),brl(i.v),corI(i))).join('')+`<div class="total ${corT}"><span>${rotTotal(d.total)}</span><b>${brl(Math.abs(d.total))}</b></div>`:'<div class="m">Nada lançado para este mês.</div>'}
  ${d.cartao.length?`<details><summary>Detalhe do cartão (${d.cartao.length})</summary>${d.cartao.map(c=>linha(c.id,`<small>${c.data}</small> ${esc(c.nome)}${c.parc?` <small>${esc(c.parc)}</small>`:''}`,brl(c.v),'vm')).join('')}</details>`:''}</div>
  <div class="barra">${d.itens.length?'<button class="pri" id="pimg">Enviar imagem</button><button id="ptxt">Copiar texto</button>':''}<button id="pnovo">+ Item</button></div>`;
  const clica=(s,f)=>main.querySelectorAll(s).forEach(b=>b.onclick=e=>{e.stopPropagation();f(b)});
  clica('[data-anosel]',b=>{anoSel=+b.dataset.anosel;telaPrest();avisoAno()}); clica('[data-pm]',b=>{prestM=+b.dataset.pm;telaPrest()}); clica('[data-pp]',b=>{prestP=b.dataset.pp;telaPrest()});
  clica('#pimg',()=>enviarImagem(d)); clica('#ptxt',()=>copiarTexto(d)); clica('#pnovo',()=>novoItemPrest(ano,m));
}
let catMes=0, catSel='', comPoupanca=false;
// parte do total, para a pizza e a lista ao lado
const parte=(n,t)=>{const p=t?n/t*100:0;return p>0&&p<1?'<1%':Math.round(p)+'%'};
function rosca(l,total){
  let ac=0; const R=15.915;
  return `<svg viewBox="0 0 42 42" class="rosca" role="img">${l.map(([c,v])=>{const p=v/total*100,o=25-ac;ac+=p;return `<circle data-cat="${esc(c)}" cx="21" cy="21" r="${R}" style="stroke:${cor(c)};opacity:${catSel&&catSel!==c?.3:1}" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${o}"/>`}).join('')}<text x="21" y="21">${curto(catSel?(l.find(x=>x[0]===catSel)?.[1]||0):total)}</text><text x="21" y="26" class="leg">${esc(catSel?catSel.split(' ')[0]+' · '+parte(l.find(x=>x[0]===catSel)?.[1]||0,total):'total')}</text></svg>`;
}
// de quem é o gasto: cartões marcados como reembolso são da outra pessoa; o resto é do dono
let catQuem='eu';
const donoMeio=x=>meio(x.meio)?.reembolsavel?'outro':'eu';
function nomesDonos(){
  const fim=m=>m.nome.trim().split(/\s+/).pop(), r=S.cfg.meios.filter(m=>m.reembolsavel);
  const par=S.cfg.meios.find(m=>!m.reembolsavel&&r.some(k=>k!==m&&familia(k)===familia(m)&&familia(m)!==m.nome.trim()));
  return{eu:par?fim(par):'Meus',outro:r.length?fim(r[0]):''};
}
function telaCat(){
  const volta=main.querySelector('.quadros')&&{y:scrollY,q:[...main.querySelectorAll('.quadros>.card')].map(c=>c.scrollTop),p:[...main.querySelectorAll('.pills.rolar,.matriz')].map(c=>c.scrollLeft)};
  const nomes=nomesDonos(); if(!nomes.outro)catQuem='';
  const ano=anoSel??anoPadrao();
  // só nesta aba, a poupança para viagem conta como viagem
  const viagens=S.cfg.categorias.find(c=>/^viage/i.test(c.nome))?.nome||'Viagens';
  const base=S.lanc.filter(x=>anoDe(x)===ano&&x.tipo==='mov'&&valorDe(x)<0).map(x=>x.cat==='Poupança'&&/viag/i.test(x.desc+' '+(x.sub||''))?{...x,cat:viagens}:x).filter(x=>comPoupanca||x.cat!=='Poupança');
  const ligaAno=()=>main.querySelectorAll('[data-anosel]').forEach(b=>b.onclick=e=>{e.stopPropagation();anoSel=+b.dataset.anosel;telaCat();avisoAno()});
  if(!S.lanc.some(x=>anoDe(x)===ano)){main.innerHTML=pillsAno(ano)+`<div class="card"><b>${ano}</b><div class="m">Ainda não há lançamentos de ${ano} no portal.</div></div>`;ligaAno();return}
  const todos=base.filter(x=>!catQuem||donoMeio(x)===catQuem);
  const v=x=>-valorDe(x), tot=l=>l.reduce((a,x)=>a+v(x),0);
  const agrupa=(l,chave)=>Object.entries(l.reduce((o,x)=>{const k=chave(x);o[k]=(o[k]||0)+v(x);return o},{})).sort((p,q)=>q[1]-p[1]);
  const periodo=todos.filter(x=>!catMes||x.mes===catMes), l=agrupa(periodo,x=>x.cat), total=tot(periodo);
  if(catSel&&!l.some(c=>c[0]===catSel))catSel='';
  const foco=periodo.filter(x=>!catSel||x.cat===catSel), totFoco=tot(foco), anoFoco=todos.filter(x=>!catSel||x.cat===catSel);
  const porMes=MES.map((_,i)=>tot(anoFoco.filter(x=>x.mes===i+1))), ativos_=porMes.filter(n=>n>0), pico=porMes.indexOf(Math.max(...porMes));
  const maiores=[...foco].sort((a,b)=>v(b)-v(a)), media=tot(anoFoco)/12, corFoco=catSel?cor(catSel):'var(--a)';
  const pc=n=>totFoco?Math.round(n/totFoco*100)+'%':'0%';
  // lista com barra proporcional
  const linhas=(dados,max=dados[0]?.[1]||1,c=corFoco)=>dados.map(([n,val])=>`<div class="bl" style="--k:${c}"><span>${esc(n)}</span><small>${pc(val)}</small><b>${inteiro(val)}</b><i style="width:${val/max*100}%"></i></div>`).join('')||'<div class="m">Sem gastos.</div>';
  const card=(titulo,corpo,cls='')=>`<div class="card ${cls}"><b>${titulo}</b>${corpo}</div>`;
  const tipo=x=>x.parcela?'Parcelados':vezes(x)>1||recDe(x)?'Recorrentes':'Avulsos';
  const acima=catMes?porMes[catMes-1]-media:0;
  const kpis=[
    kpi(catMes?'Gastos em '+MES[catMes-1]:'Gastos no ano',inteiro(totFoco),catSel?'só '+esc(catSel):'todas as categorias'),
    kpi('Média por mês',inteiro(media),catMes?(acima>=0?'+':'−')+inteiro(Math.abs(acima))+' neste mês':`${ativos_.length} meses com gasto`),
    kpi(catSel?'Categoria':'Maior categoria',esc(catSel||l[0]?.[0]||'—'),catSel?Math.round(total?totFoco/total*100:0)+'% do total':l[0]?pc(l[0][1])+' do total':''),
    kpi('Mês que mais pesa',ativos_.length?MES[pico]:'—',inteiro(porMes[pico]||0)),
    kpi('Lançamentos',foco.length,foco.length?'média de '+inteiro(totFoco/foco.length):''),
    kpi('Maior gasto',maiores[0]?inteiro(v(maiores[0])):'—',maiores[0]?esc(maiores[0].desc):'')].join('');
  const chips=(attr,op,sel)=>`<div class="pills seg rolar">${op.map(([k,n])=>`<button type="button" data-${attr}="${k}" class="${sel===k?'on':''}">${esc(n)}</button>`).join('')}</div>`;
  // tabela mês a mês: itens da categoria escolhida (ou as categorias, sem filtro)
  const gr=Object.values(anoFoco.reduce((o,x)=>{const k=catSel?norm(x.desc):x.cat, g=o[k]||=(o[k]={nome:catSel?x.desc.trim():x.cat,m:Array(12).fill(0),id:Array(12),n:Array(12).fill(0),t:0});
    g.m[x.mes-1]+=v(x);g.n[x.mes-1]++;g.id[x.mes-1]=x.id;g.t+=v(x);return o},{}))
    .filter(g=>!catMes||g.m[catMes-1]).sort((p_,q)=>catMes?q.m[catMes-1]-p_.m[catMes-1]:q.t-p_.t);
  const cel_=n=>n?Math.round(n).toLocaleString('pt-BR'):'', on=i=>catMes===i+1?'sel':'';
  const tabela=`<div class="card"><b>${catSel?esc(catSel)+' · todos os gastos mês a mês':'Categorias mês a mês'}${catMes?' · itens de '+MES[catMes-1]:''}</b><div class="matriz"><table><tr><th>${catSel?'Item':'Categoria'}</th>${MES.map((n,i)=>`<th class="${on(i)}" data-cm="${i+1}">${n.slice(0,3)}</th>`).join('')}<th>Total</th></tr>
  ${gr.map(g=>`<tr><th ${catSel?'':`data-cat="${esc(g.nome)}"`} title="${esc(g.nome)}">${esc(g.nome)}</th>${g.m.map((n,i)=>`<td class="${on(i)}" ${catSel&&n?`data-e="${g.id[i]}" title="${g.n[i]>1?g.n[i]+' lançamentos':''}"`:''}>${cel_(n)}</td>`).join('')}<td class="tt">${cel_(g.t)}</td></tr>`).join('')}
  <tr class="tot"><th>Total${catMes?' dos itens':''}</th>${MES.map((_,i)=>`<td class="${on(i)}">${cel_(gr.reduce((s,g)=>s+g.m[i],0))}</td>`).join('')}<td class="tt">${cel_(gr.reduce((s,g)=>s+g.t,0))}</td></tr></table></div></div>`;
  main.innerHTML=`${nomes.outro?chips('quem',[['','Todos'],['eu',nomes.eu],['outro',nomes.outro]],catQuem):''}
  ${pillsAno(ano)}
  <div class="pills seg rolar"><button data-cm="0" class="${catMes?'':'on'}">Ano</button>${MES.map((n,i)=>`<button data-cm="${i+1}" class="${catMes===i+1?'on':''}">${n.slice(0,3)}</button>`).join('')}</div>
  <div class="linhacat"><label class="chave"><input type="checkbox" id="cp" ${comPoupanca?'checked':''}> Incluir poupança</label>${catSel?`<button type="button" class="tf" data-cat="${esc(catSel)}">✕ ${esc(catSel)} · ver todas</button>`:'<span class="m">Toque numa categoria para filtrar</span>'}</div>
  <div class="kpis">${kpis}</div>
  <div class="quadros">
  ${card('Para onde vai',`<div class="dois">${total?rosca(l,total):''}<div class="rank">${l.map(([c,val])=>`<button data-cat="${esc(c)}" class="${catSel===c?'on':''}" style="--k:${cor(c)}"><span>${esc(c)}</span><em>${inteiro(val)}<small>${parte(val,total)}</small></em><i style="width:${val/l[0][1]*100}%"></i></button>`).join('')||'<span class="m">Sem gastos.</span>'}</div></div>`,'alto')}
  ${card('Maiores gastos',maiores.slice(0,15).map(x=>`<div class="row" data-e="${x.id}"><div class="d">${esc(x.desc)} <span class="m">${MES[x.mes-1].slice(0,3)}</span></div><div>${brl(v(x))}</div></div>`).join('')||'<div class="m">Sem gastos.</div>','alto')}
  ${card((catSel?esc(catSel):'Todas as categorias')+' · mês a mês',barras(porMes,porMes.map((_,i)=>catMes&&catMes!==i+1?'var(--l)':corFoco),MES.map((n,i)=>({t:n.slice(0,3),attr:`data-cm="${i+1}"`})),curto,largGraf()).replace('class="graf"','class="graf cheio"'),'larga')}
  ${card(catSel?'Por subcategoria':'Subcategorias que mais pesam',linhas(agrupa(foco,x=>x.sub||(catSel?'(sem subcategoria)':x.cat)).slice(0,catSel?20:8)),'medio')}
  ${card('Por meio de pagamento',linhas(agrupa(foco,x=>meio(x.meio)?.nome||'—')),'medio')}
  ${card('Recorrentes, parcelados e avulsos',linhas(agrupa(foco,tipo)),nomes.outro?'baixo':'baixo larga')}
  ${nomes.outro?card('Por pessoa',linhas(agrupa(base.filter(x=>(!catMes||x.mes===catMes)&&(!catSel||x.cat===catSel)),x=>nomes[donoMeio(x)])),'baixo'):''}
  </div>${tabela}`;
  if(volta){main.querySelectorAll('.quadros>.card').forEach((c,i)=>c.scrollTop=volta.q[i]||0);main.querySelectorAll('.pills.rolar,.matriz').forEach((c,i)=>c.scrollLeft=volta.p[i]||0);scrollTo(0,volta.y)}
  ligaAno();
  $('#cp').onchange=e=>{comPoupanca=e.target.checked;telaCat()};
  main.querySelectorAll('[data-quem]').forEach(b=>b.onclick=e=>{e.stopPropagation();catQuem=b.dataset.quem;telaCat()});
}
// largura do desenho de um gráfico que ocupa uma coluna
const largCol=()=>{const t=main.clientWidth-20, w=(t>=850?(t-12)/2:t)-28;return Math.round(360*Math.max(1,w/480))};
let catAberta='';
function telaConfig(){
  const opt=sel=>S.cfg.contas.map(c=>`<option value="${esc(c.id)}" ${c.id===sel?'selected':''}>${esc(c.nome)}</option>`).join('');
  main.innerHTML=`<div class="card"><b>Meios de pagamento</b><p class="m">Conta: de onde sai o dinheiro. Marque "reembolso" para somar no reembolso automático.</p>
  ${S.cfg.meios.map((m,i)=>`<div class="row"><input data-mn="${i}" value="${esc(m.nome)}"><select data-mc="${i}">${opt(m.conta)}</select><label style="margin:0"><input type="checkbox" data-mk="${i}" ${ehCartao(m)?'checked':''}> cartão</label>${ehCartao(m)?`<label style="margin:0">vence dia <input class="dia" type="number" min="1" max="31" data-mv="${i}" value="${vencDe(m)}"></label>`:''}<label style="margin:0"><input type="checkbox" data-mr="${i}" ${m.reembolsavel?'checked':''}> reembolso</label><button data-mx="${i}">✕</button></div>`).join('')}<button id="nm">+ Meio de pagamento</button></div>
  <div class="card"><b>Contas bancárias</b>${S.cfg.contas.map((c,i)=>`<div class="row"><input data-cn="${i}" value="${esc(c.nome)}"></div>`).join('')}<button id="nc">+ Conta</button></div>
  <div class="card"><b>Categorias e subcategorias</b><p class="m">A recorrência de cada subcategoria serve para o orçamento do ano seguinte. Toque na categoria para abrir.</p>${S.cfg.categorias.map((c,i)=>`<details class="catc" data-ci="${i}" ${catAberta===c.nome?'open':''}><summary>${esc(c.nome)} <small>${(c.subs||[]).length}</small></summary><label>Palavras que identificam (separadas por vírgula)</label><input data-kp="${i}" value="${esc(c.palavras)}">${(c.subs||[]).map((s,j)=>`<div class="rl"><input data-sn="${i}|${j}" value="${esc(s.nome)}" aria-label="Nome da subcategoria"><select data-sr="${i}|${j}" aria-label="Recorrência">${[['','Não repete'],['mensal','Mensal'],['anual','Anual']].map(([o,n])=>`<option value="${o}" ${o===(s.rec||'')?'selected':''}>${n}</option>`).join('')}</select><button type="button" class="sx" data-sx="${i}|${j}" aria-label="Excluir subcategoria ${esc(s.nome)}">✕</button></div>`).join('')}<button data-ns="${i}">+ Subcategoria</button></details>`).join('')}<p><button id="nk">+ Categoria</button></p></div>
  <div class="card"><b>Dados</b><label>Importar arquivo (.json)</label><input type="file" id="imp" accept=".json"><p><button id="exp">Baixar backup</button> <button id="csv">Exportar CSV</button> <button id="sair">Sair</button></p></div>`;
  const salvar=()=>gravar([['set','meta/config',S.cfg]]);
  main.querySelectorAll('[data-mn]').forEach(e=>e.onchange=()=>{S.cfg.meios[e.dataset.mn].nome=e.value;salvar()});
  main.querySelectorAll('[data-mc]').forEach(e=>e.onchange=()=>{S.cfg.meios[e.dataset.mc].conta=e.value;salvar()});
  main.querySelectorAll('[data-mk]').forEach(e=>e.onchange=()=>{S.cfg.meios[e.dataset.mk].cartao=e.checked;salvar();render()});
  main.querySelectorAll('[data-mv]').forEach(e=>e.onchange=()=>{S.cfg.meios[e.dataset.mv].venc=Math.min(31,Math.max(1,+e.value||20));salvar()});
  main.querySelectorAll('[data-mr]').forEach(e=>e.onchange=()=>{S.cfg.meios[e.dataset.mr].reembolsavel=e.checked;salvar()});
  main.querySelectorAll('[data-mx]').forEach(e=>e.onclick=()=>{const m=S.cfg.meios[e.dataset.mx];if(S.lanc.some(x=>x.meio===m.id))return avisar('Há lançamentos com este meio. Renomeie em vez de excluir.');S.cfg.meios.splice(e.dataset.mx,1);salvar();render()});
  main.querySelectorAll('[data-cn]').forEach(e=>e.onchange=()=>{S.cfg.contas[e.dataset.cn].nome=e.value;salvar()});
  main.querySelectorAll('details.catc').forEach(d=>d.ontoggle=()=>{const n=S.cfg.categorias[d.dataset.ci].nome;if(d.open)catAberta=n;else if(catAberta===n)catAberta=''});
  main.querySelectorAll('[data-sr]').forEach(e=>e.onchange=()=>{const[i,j]=e.dataset.sr.split('|');S.cfg.categorias[i].subs[j].rec=e.value;salvar()});
  main.querySelectorAll('[data-sn]').forEach(e=>e.onchange=()=>{const[i,j]=e.dataset.sn.split('|'),c=S.cfg.categorias[i],s=c.subs[j],antes=s.nome,n=e.value.trim();
    if(!n||c.subs.some(k=>k!==s&&k.nome===n)){e.value=antes;return avisar('Informe um nome que ainda não exista.')}
    s.nome=n;gravar([['set','meta/config',S.cfg],...S.lanc.filter(x=>x.cat===c.nome&&x.sub===antes).map(x=>['set','lanc/'+x.id,{...x,sub:n}])])});
  main.querySelectorAll('[data-sx]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const[i,j]=b.dataset.sx.split('|'),c=S.cfg.categorias[i],s=c.subs[j],usam=S.lanc.filter(x=>x.cat===c.nome&&x.sub===s.nome);
    if(!await confirmar(`Excluir a subcategoria "${s.nome}"?${usam.length?` ${usam.length} lançamento(s) continuam em ${c.nome}, sem subcategoria.`:''}`))return;
    c.subs=c.subs.filter(k=>k!==s);catAberta=c.nome;await gravar([['set','meta/config',S.cfg],...usam.map(x=>{const z={...x};delete z.sub;return['set','lanc/'+x.id,z]})]);render()});
  main.querySelectorAll('[data-ns]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const c=S.cfg.categorias[b.dataset.ns],n=(await pedir('Nome da subcategoria'))?.trim();if(!n)return;c.subs??=[];if(!c.subs.some(k=>k.nome===n))c.subs.push({nome:n,rec:''});catAberta=c.nome;salvar();render()});
  main.querySelectorAll('[data-kp]').forEach(e=>e.onchange=()=>{S.cfg.categorias[e.dataset.kp].palavras=e.value;salvar()});
  const novo=(t,f)=>async()=>{const n=(await pedir(t))?.trim();if(n){f(n);salvar();render()}};
  $('#nm').onclick=novo('Nome do meio de pagamento',n=>S.cfg.meios.push({id:slug(n)+'-'+uid().slice(-3),nome:n,conta:S.cfg.contas[0].id}));
  $('#nc').onclick=novo('Nome da conta',n=>S.cfg.contas.push({id:slug(n)+'-'+uid().slice(-3),nome:n}));
  $('#nk').onclick=novo('Nome da categoria',n=>S.cfg.categorias.push({nome:n,palavras:''}));
  $('#imp').onchange=e=>importar(e.target.files[0]);
  $('#exp').onclick=()=>baixar('backup-gastos-'+new Date().toLocaleDateString('sv-SE')+'.json',JSON.stringify({versao:1,geradoEm:new Date().toISOString(),saldos:S.saldos,inv:S.inv,sal:S.sal,fgts:S.fgts,viagem:S.viagem,irpf:S.irpf,testamento:S.test,rac:S.rac,pat:S.pat,apos:S.apos,milhas:S.mi,...S.cfg,lanc:S.lanc}));
  $('#csv').onclick=()=>baixar('gastos-2027.csv','\ufeffMês;Dia;Descrição;Categoria;Subcategoria;Meio;Conta;Parcela;Valor;Pago\n'+S.lanc.map(x=>[MES[x.mes-1]+'/'+anoDe(x),x.dia,x.desc,x.cat,x.sub,meio(x.meio)?.nome,nomeConta(x.conta),x.parcela,String(valorDe(x)).replace('.',','),x.pago?'sim':'não'].map(v=>{let s=String(v??'');if(/^[=+@]/.test(s))s="'"+s;return`"${s.replace(/"/g,'""')}"`}).join(';')).join('\n'));
  $('#sair').onclick=()=>db.sair();
}
function baixar(n,t){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t]));a.download=n;a.click()}
async function importar(f){
  if(!f)return; let d; try{d=JSON.parse(await f.text());if(d.tipo==='subcategorias')return classificar(d);if(d.tipo==='milhas')return aplicarMilhas(d);if(d.tipo==='testamento')return aplicarTestamento(d);if(d.tipo==='minimas')return aplicarMinimas(d);if(d.tipo==='patrimonio')return aplicarPatrimonio(d);if(d.tipo==='declaracoes')return aplicarDeclaracoes(d);if(!Array.isArray(d.lanc))throw 0}catch{return avisar('Arquivo inválido.')}
  const de=d.geradoEm?' (backup de '+new Date(d.geradoEm).toLocaleDateString('pt-BR')+')':'';
  if(S.lanc.length&&!await confirmar('Substituir TODOS os lançamentos, saldos, ajustes e demais dados pelos do arquivo'+de+'?'))return;
  // no arquivo, tudo que não é uma das áreas abaixo é configuração (inclui Despesas Mínimas e o que já foi gerado)
  const {versao,tipo,geradoEm,config,lanc,saldos,inv,sal,fgts,viagem,irpf,testamento,rac,pat,apos,milhas,...cfg}=d;
  cfg.aprendido=cfg.aprendido||{}; cfg.pessoas=cfg.pessoas||config?.pessoas||[];
  const areas=[['saldos',saldos],['invest',inv],['aposent',apos],['salario',sal],['racional',rac],['patrimonio',pat],['fgts',fgts],['viagem',viagem],['irpf',irpf],['testamento',testamento],['milhas',milhas]].filter(([,v])=>v);
  const ids=new Set(lanc.map(x=>x.id));
  if(testamento)S.test=testamento; if(apos)S.apos=apos;
  await gravar([['set','meta/config',cfg],...areas.map(([k,v])=>['set','meta/'+k,v]),...S.lanc.filter(x=>!ids.has(x.id)).map(x=>['del','lanc/'+x.id]),...lanc.map(x=>['set','lanc/'+x.id,x])]);
  avisar(lanc.length+' lançamentos importados.');
}

async function excluir(x){
  if(!await confirmar(`Excluir "${x.desc}"${x.parcela?' ('+x.parcela+')':''} de ${MES[x.mes-1]}?`))return;
  gravar([['del','lanc/'+x.id],...incs(x.aplicado,-1)]);
}

// ---------- formulário ----------
const pills=(nome,lista,sel,cores)=>`<div class="pills">${lista.map(([k,n])=>`<label class="pill" ${cores?`style="--k:${cor(k)}"`:''}><input type="radio" name="${nome}" value="${esc(k)}" ${String(k)===String(sel)?'checked':''}><span>${esc(n)}</span></label>`).join('')}</div>`;
// todo combo vira pills: o <select> continua guardando o valor, só fica escondido
function pillsDoCombo(s){
  let box=s._box;
  if(!box){box=s._box=document.createElement('div');box.className='pills psel';s.after(box);s.style.display='none';
    box.onclick=e=>{e.preventDefault();e.stopPropagation();const b=e.target.closest('button');if(!b)return;
      if(s.selectedIndex!==+b.dataset.op){s.selectedIndex=+b.dataset.op;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))}
      pillsDoCombo(s)}}
  const ops=[...s.options], sig=JSON.stringify([ops.map(o=>[o.value,o.text]),s.selectedIndex]);
  if(s._sig===sig)return; s._sig=sig;
  box.classList.toggle('muitas',ops.length>14);
  box.replaceChildren(...ops.map((o,i)=>{const b=document.createElement('button');b.type='button';b.dataset.op=i;b.textContent=o.text;b.setAttribute('aria-pressed',i===s.selectedIndex);if(i===s.selectedIndex)b.className='on';return b}));
}
const combos=()=>document.querySelectorAll('select').forEach(pillsDoCombo);
new MutationObserver(combos).observe(document.body,{childList:true,subtree:true});
document.addEventListener('change',combos);
const mascara=v=>v===''?'':(Number(v)/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const iso=(m,d,a=anoP)=>`${a}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
function dataDe(x){
  const d=String(x.dia||''); let r=d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if(r)return `${r[3]}-${r[2]}-${r[1]}`;
  if(/^\d{1,2}$/.test(d)&&+d>=1&&+d<=ultimoDia(x.mes,anoDe(x)))return iso(x.mes,+d,anoDe(x)); return '';
}
const brData=s=>s?s.split('-').reverse().join('/'):'';
function formulario(x,tipo,ini={}){
  const novo=!x, anoF=x?anoDe(x):view==='plan'?anoP:anoSel??anoPadrao(), temProx=S.lanc.some(y=>anoDe(y)===anoF+1), contas=S.cfg.contas.map(c=>[c.id,c.nome]), meses=MES.map((n,i)=>[i+1,n.slice(0,3)]), m1=S.cfg.meios[0];
  tipo=tipo||(!x?'gasto':x.tipo==='transf'?'transf':x.sal?'sal':valorDe(x)>0||(x.ent&&!valorDe(x))?'rec':'gasto');
  const t=tipo==='transf', sl=tipo==='sal', gasto=tipo==='gasto', temMeio=!t&&!sl, usd=x?.moeda==='USD';
  const irmaos=x?.grupo?S.lanc.filter(y=>y.grupo===x.grupo&&y.id!==x.id):[];
  const v0=x?Math.abs(usd?x.valorUsd:valorDe(x)):null;
  const mes0=x?.mes??ini.mes??(view==='plan'&&mesVigente()>=1&&mesVigente()<=12?mesVigente():1);
  // "Data da compra" guarda dd/mm/aaaa; "Dia recorrente" guarda só o número do dia
  const soDia=/^\d{1,2}$/.test(String(x?.dia||''));
  const data0=x?(soDia?'':dataDe(x)||''):ini.data??'', diaR0=x?(soDia?String(+x.dia):''):ini.diaR??(ini.q===2?'20':'');
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>${novo?'Novo lançamento':'Editar lançamento'}</h2><button type="button" id="fc" aria-label="Fechar">✕</button></div>
  ${pills('modo',[['gasto','Gasto'],['rec','Recebimento'],['sal','Salário'],['transf','Transferência']],tipo)}
  <label>Descrição</label><input name="desc" value="${esc(x?.desc??ini.desc??(t?'Transferência':sl?'Salário':''))}"><div id="sug"></div>
  ${x&&miPtsDe(x)?`<div class="m"><b>${miPts(miPtsDe(x))} pontos comprados</b> nesta compra.</div>`:''}
  <label>Observação</label><textarea name="obs" rows="2" placeholder="opcional">${esc(x?.obs??ini.obs??'')}</textarea>
  <label>Valor</label><div class="valor">${pills('moeda',[['BRL','R$'],['USD','US$']],usd?'USD':'BRL')}<input name="valor" inputmode="numeric" placeholder="0,00" ${x?.auto?'readonly':''} value="${v0==null?'':nf(v0)}"></div>
  <div id="cambio" hidden><label>Cotação do dólar (R$)</label><input name="cot" inputmode="decimal" value="${String(x?.cotacao??S.cfg.dolar??'').replace('.',',')}" placeholder="ex.: 5,40"><div class="conv" id="conv"></div></div>
  ${sl?`<label>Qual salário</label>${pills('q',[[1,'Dia 15'],[2,'Fim do mês']],x?.q??ini.q??1)}`:`<label>${gasto?'Data da compra':'Data'}</label><div class="datal"><input type="date" name="data" value="${data0}"><button type="button" data-dt="0">Hoje</button><button type="button" data-dt="1">Ontem</button>${data0||!x?'<button type="button" data-dt="x" aria-label="Limpar data">✕</button>':''}</div>
   <label>Dia recorrente</label><input name="diar" class="caixadia" inputmode="numeric" maxlength="2" placeholder="1–31" value="${diaR0}"><div class="m" id="qualdia"></div>`}
  ${novo?`<label>Pagamento</label>${pills('rep',[['vista','À vista'],['parc','Parcelado'],['fixo','Repete todo mês']],'vista')}
   <div id="nvz" hidden><label>Quantas vezes</label>${pills('n',[2,3,4,5,6,8,10,12].map(k=>[k,k+'x']),2)}<input name="outro" type="number" min="2" max="60" placeholder="outro número">
   <div id="vt">${pills('vtipo',[['total','O valor é o total'],['cada','O valor é de cada parcela']],'total')}</div><div class="conv" id="previa"></div></div>`:''}
  <label id="lm">Mês</label>${pills('mes',meses,mes0)}<div class="entra"><span id="onde"></span></div>
  ${t?`<label>De</label>${pills('conta',contas,x?.conta??ini.conta??DE)}<label>Para</label>${pills('para',contas,x?.para??ini.para??PARA)}`:
   `${temMeio?`<label id="lmeio">${gasto?'Meio de pagamento':'Meio (no estorno, o cartão)'} <span class="faltameio" hidden>· escolha um</span></label>${pills('meio',S.cfg.meios.map(m=>[m.id,m.nome]),x?.meio??'')}`:''}
    <label>${gasto?'Sai da conta':'Entra na conta'}</label>${pills('conta',contas,x?.conta??(gasto?m1.conta:DE))}
    ${sl?'':`<label>Categoria</label>${pills('cat',S.cfg.categorias.filter(c=>c.nome!=='Transferência').map(c=>[c.nome,c.nome]),x?.cat??(gasto?'Outros':'Reembolsos'),true)}<label>Subcategoria</label><select name="sub"></select>`}`}
  ${!novo?`<label>Parcela</label><input name="parcela" value="${esc(x.parcela)}" placeholder="à vista">`:''}
  ${irmaos.length?`<label>Aplicar a alteração em</label>${pills('alc',[['um','Só este'],['frente','Este e seguintes'],['todos','Todos']],'um')}`:''}
  <label class="chk"><input type="checkbox" name="pago" ${x?.pago?'checked':''}> ${t?'Já transferido':gasto?'Já pago':'Já recebido'}</label>
  ${x&&!x.pago?`<button type="button" class="link" data-massa="${x.id}">Alterar este item em vários meses</button>`:''}
  <div class="acoes"><button type="button" class="pri" id="ok">Salvar</button>${novo?'':'<button type="button" id="del" class="neg">Excluir</button>'}</div></form>`;
  const f=$('#f'), R=n=>f.querySelector(`[name="${n}"]:checked`)?.value, marca=(n,val)=>f.querySelectorAll(`[name="${n}"]`).forEach(r=>r.checked=r.value===String(val));
  const el=f.elements; let catManual=!novo, mudouData=false, mesManual=!novo||ini.mes!=null, autoRep=false;
  const vezes=()=>Math.max(1,Math.min(60,+el.outro?.value||+R('n')||1));
  const reais=()=>{const v=num(el.valor.value);return R('moeda')==='USD'?r2(v*num(el.cot.value)):v};
  const dataIso=()=>sl?'':el.data.value;
  const diaR=()=>sl?0:Number(el.diar.value)||0;
  // a data da compra vale mais que o dia recorrente
  const dia=()=>sl?(+R('q')===1?15:30):Number(dataIso().slice(8,10))||diaR();
  const noCartao=()=>temMeio&&ehCartao(meio(R('meio')));
  // mês sugerido pela data: compra de antes de 2027 entra em janeiro; no cartão, depois do vencimento passa ao mês seguinte
  const sugerirMes=()=>{if(mesManual||!dataIso())return; const[ano,m,d]=dataIso().split('-').map(Number);
    marca('mes',ano<anoF?1:ano>anoF?12:Math.min(12,noCartao()&&d>vencDe(meio(R('meio')))?m+1:m))};
  const q=()=>{if(sl)return +R('q'); const k=temMeio?meio(R('meio')):null;
    if(!novo&&!mudouData&&R('meio')===x.meio)return x.q;
    if(ehCartao(k))return vencDe(k)>15?2:1; if(!sl&&dataIso()&&dataIso()<iso(+R('mes'),1,anoF))return 1; return dia()?(dia()>15?2:1):ini.q??1};
  // data gravada no lançamento do mês m
  const dataEm=m=>dia()?brData(iso(m,Math.min(dia(),ultimoDia(m,anoF)),anoF)):'';
  const dataCompra=m=>sl?dataEm(m):dataIso()?brData(dataIso()):diaR()?String(diaR()):'';
  // dia gravado em cada mês de um lançamento que repete (ou de parcelas sem data da compra)
  const diaDoMes=m=>sl?dataEm(m):dia()?String(dia()):'';
  const semMeio=()=>temMeio&&!R('meio')&&!x?.meio;
  const atualizar=()=>{
    const falta=semMeio(); $('#ok').classList.toggle('falta',falta); const fm=f.querySelector('.faltameio'); if(fm)fm.hidden=!falta;
    const us=R('moeda')==='USD'; $('#cambio').hidden=!us; $('#conv').textContent=us&&isFinite(reais())?'= '+brl(reais()):'';
    const rep=novo?R('rep'):'vista', m=+R('mes'), kc=temMeio?meio(R('meio')):null;
    if(!sl)$('#qualdia').textContent=dataIso()&&diaR()?`Vale o dia ${dia()}, da data da compra.`:'';
    $('#lm').textContent=rep==='parc'?'Mês da primeira parcela':rep==='fixo'?'A partir de':noCartao()?'Mês da fatura':'Mês';
    $('#onde').textContent=`Entra em ${MES[m-1]}${ehCartao(kc)?`, vence ${dd(vencDe(kc),m)}`:''}, ${sl?(q()===1?'salário do dia 15':'salário do fim do mês'):q()===1?'1ª quinzena':'2ª quinzena'}`;
    if(novo){$('#nvz').hidden=rep==='vista';$('#vt').hidden=rep!=='parc';
      const n=rep==='vista'?1:vezes(), cada=rep==='parc'&&R('vtipo')==='total'?reais()/n:reais();
      $('#previa').textContent=rep==='vista'?'':`${n}x${isFinite(cada)?' de '+brl(cada):''}, de ${MES[m-1]} a ${MES[Math.min(12,m+n-1)-1]}${m+n-1>12?temProx?` (${m+n-13} entram em ${anoF+1})`:` (${m+n-13} ficam para ${anoF+1}: entram quando você gerar o ano)`:''}`;}
  };
  // sugestões a partir do que já foi lançado
  let sugestoes=[];
  const doTipo=y=>t?y.tipo==='transf':y.tipo==='mov'&&(sl?y.sal:!y.sal&&(gasto?valorDe(y)<0:valorDe(y)>0));
  function sugerir(){
    const termos=norm(el.desc.value).split(/\s+/).filter(Boolean), vistos=new Map();
    if(termos.length&&termos.join('').length>1) for(const y of S.lanc){const n=norm(y.desc); if(doTipo(y)&&termos.every(p=>n.includes(p)))vistos.set(n,y)}
    const txt=norm(el.desc.value);
    sugestoes=[...vistos.entries()].sort((a,b)=>b[0].startsWith(txt)-a[0].startsWith(txt)||a[0].localeCompare(b[0])).slice(0,5).map(e=>e[1]);
    $('#sug').innerHTML=sugestoes.map((y,i)=>`<button type="button" data-sug="${i}"><span>${esc(y.desc)}</span><small>${esc(t?'':y.cat)}${gasto&&meio(y.meio)?' · '+esc(meio(y.meio).nome):''} · ${brl(Math.abs(valorDe(y)))}</small></button>`).join('');
  }
  function categoriaDaDescricao(){
    if(!gasto||catManual)return; const n=norm(el.desc.value);
    const igual=n.length>2&&!S.cfg.aprendido?.[n]?S.lanc.find(y=>doTipo(y)&&norm(y.desc)===n&&y.cat!=='Outros'):null;
    const porPalavra=categorizar(el.desc.value);
    marca('cat',igual?.cat??(porPalavra!=='Outros'?porPalavra:sugestoes[0]?.cat??'Outros'));
  }
  $('#sug').onclick=e=>{const b=e.target.closest('[data-sug]');if(!b)return;e.stopPropagation();const y=sugestoes[b.dataset.sug];
    el.desc.value=y.desc; if(!t){ if(!sl)marca('cat',y.cat); if(temMeio&&!novo)marca('meio',y.meio); if(!temMeio||!novo||!R('meio'))marca('conta',y.conta) } else {marca('conta',y.conta);marca('para',y.para)}
    catManual=true; $('#sug').innerHTML=''; atualizar(); subcategoria()};
  let subManual=false;
  function subcategoria(){const el_=f.querySelector('[name=sub]');if(!el_)return;const c=R('cat'), atual=subManual?el_.value:(subDaDesc(el.desc.value,c)||(x&&x.cat===c?x.sub:''));el_.innerHTML=opSubs(c,atual)}
  f.onchange=e=>{const n=e.target.name;
    if(n==='sub'){subManual=true;return}
    if(n==='modo')return formulario(x,e.target.value,{...ini,mes:mesManual?+R('mes'):undefined,data:el.data?.value||undefined,diaR:el.diar?.value||undefined,obs:el.obs.value,desc:/^(Salário|Transferência)?$/.test(el.desc.value)?undefined:el.desc.value});
    if(n==='cat')catManual=true; if(n==='meio')marca('conta',meio(R('meio')).conta); if(n==='n')el.outro.value=''; if(n==='rep'){if(autoRep&&e.target.value==='parc')el.outro.value='';autoRep=false} if(n==='mes'&&autoRep)el.outro.value=13-+R('mes'); if(n==='mes'){mudouData=true;mesManual=true} if(n==='data'){mudouData=true} if(n==='data'||n==='meio')sugerirMes(); atualizar(); subcategoria()};
  f.oninput=e=>{const n=e.target.name;
    if(n==='valor')e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11));
    if(n==='data'){mudouData=true;sugerirMes()}
    if(n==='diar'){const d=e.target.value.replace(/\D/g,'').slice(0,2);e.target.value=d&&+d>31?'31':d;mudouData=true;
      // preencher o dia recorrente já marca "Repete todo mês", até dezembro
      if(novo&&d&&!dataIso()&&R('rep')==='vista'){marca('rep','fixo');el.outro.value=13-+R('mes');autoRep=true}
      else if(novo&&!d&&autoRep){marca('rep','vista');el.outro.value='';autoRep=false}}
    if(n==='desc'){sugerir();categoriaDaDescricao();subcategoria()} atualizar()};
  f.querySelectorAll('[data-dt]').forEach(b=>b.onclick=ev=>{ev.stopPropagation();const d=new Date();d.setDate(d.getDate()-+b.dataset.dt);
    el.data.value=b.dataset.dt==='x'?'':`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;mudouData=true;sugerirMes();atualizar()});
  $('#fc').onclick=()=>dlg.close();
  const alvos=()=>{const a=R('alc')||'um';return[x,...irmaos.filter(y=>a==='todos'||(a==='frente'&&idx(y)>idx(x)))]};
  if(!novo)$('#del').onclick=async()=>{const l=alvos();if(!await confirmar(`Excluir ${l.length} lançamento(s)? Itens pagos devolvem o valor ao saldo.`))return;
    gravar(l.flatMap(y=>[['del','lanc/'+y.id],...incs(y.aplicado,-1)]));dlg.close()};
  const salvarForm=async()=>{
    const us=R('moeda')==='USD', digitado=num(el.valor.value), cot=us?num(el.cot.value):null, val=reais();
    if(!el.desc.value.trim())return avisar('Informe a descrição.');
    if(semMeio()){$('#lmeio').scrollIntoView({block:'center'});return avisar('Escolha o meio de pagamento.')}
    if(us&&!(cot>0))return avisar('Informe a cotação do dólar.');
    if(!x?.auto&&el.valor.value&&!(val>=0))return avisar('Informe um valor válido.');
    if(t&&R('conta')===R('para'))return avisar('Escolha contas diferentes.');
    const sinal=gasto?-1:1, valor=r2(Math.abs(val||0)*sinal)||0, pago=el.pago.checked;
    const comum={tipo:t?'transf':'mov',desc:el.desc.value.trim(),valor,conta:R('conta'),cat:t?'Transferência':sl?'Salário':R('cat'),meio:temMeio?R('meio')??x?.meio:'conta',sal:sl,obs:el.obs.value.trim(),
      moeda:us?'USD':'BRL',valorUsd:us?digitado||0:null,cotacao:cot,para:t?R('para'):null,ent:!gasto&&!t};
    comum.sub=f.querySelector('[name=sub]')?.value??subDaDesc(comum.desc,comum.cat);
    const cfg={...S.cfg}; let mudouCfg=false;
    if(us&&cfg.dolar!==cot){cfg.dolar=cot;mudouCfg=true}
    if(gasto&&catManual&&comum.cat!==x?.cat&&comum.cat!==categorizar(comum.desc)){cfg.aprendido={...cfg.aprendido,[norm(comum.desc)]:comum.cat};mudouCfg=true}
    const ops=mudouCfg?[['set','meta/config',cfg]]:[];
    const marcar=(y,p)=>{ if(p){y.pago=true;y.aplicado=efeito(y,y.valor);ops.push(...incs(y.aplicado))}else y.pago=false; return y };
    if(novo){
      const rep=R('rep'), n=rep==='vista'?1:vezes(), grupo=uid(), m0=+R('mes');
      const porTotal=rep==='parc'&&R('vtipo')==='total', cent=Math.round(Math.abs(valor)*100), base=Math.floor(cent/n);
      for(let i=0;i<n&&m0+i<=(temProx?24:12);i++){
        const mm=(m0+i-1)%12+1, aa=anoF+(m0+i>12?1:0);
        const y={...comum,id:uid()+i,grupo,mes:mm,...(aa!==2027?{ano:aa}:{}),q:q(),dia:rep==='fixo'||(rep==='parc'&&!dataIso())?diaDoMes(mm):dataCompra(m0),ord:Date.now(),parcela:rep==='parc'?`${i+1}/${n}`:''};
        if(porTotal){y.valor=Math.sign(valor)*(base+(i<cent-base*n?1:0))/100; if(us)y.valorUsd=r2(digitado/n)}
        if(ehEq(y)&&y.valor)y.fixo=true;
        if(!i)destaque={id:y.id,visto:false};
        ops.push(['set','lanc/'+y.id,marcar(y,pago&&i===0)]);
      }
    }else{
      for(const y of alvos()){
        const este=y.id===x.id;
        const z={...y,tipo:comum.tipo,desc:comum.desc,cat:comum.cat,sub:comum.sub,meio:comum.meio,conta:comum.conta,sal:comum.sal,para:comum.para,ent:comum.ent};
        if(este)z.obs=comum.obs;
        if(!x.auto){z.valor=comum.valor;z.moeda=comum.moeda;z.valorUsd=comum.valorUsd;z.cotacao=comum.cotacao}
        const mudouDiaR=!sl&&!dataIso()&&el.diar.value!==diaR0;
        if(este){z.mes=+R('mes');z.q=q();z.parcela=el.parcela.value;
          if(sl){if(mudouData)z.dia=dataEm(z.mes)}
          else if(dataIso()!==data0)z.dia=dataCompra(z.mes); else if(el.diar.value!==diaR0)z.dia=dataCompra(z.mes)}
        else if(mudouDiaR)z.dia=dataCompra(z.mes); // novo dia recorrente vale para os outros meses escolhidos
        const era=y.pago, fica=este?pago:y.pago;
        if(era&&fica){ if(y.aplicado){z.aplicado=efeito(z,z.valor);ops.push(...incs(y.aplicado,-1),...incs(z.aplicado))} }
        else if(era){ops.push(...incs(y.aplicado,-1));delete z.aplicado;z.pago=false}
        else if(fica){z.valor=este&&!x.auto?comum.valor:valorDe(y);marcar(z,true)}
        if(ehEq(z)&&r2(z.valor)!==r2(y.valor))z.fixo=true;
        ops.push(['set','lanc/'+z.id,z]);
      }
    }
    gravar(ops);dlg.close();
  };
  $('#ok').onclick=salvarForm; f.onsubmit=e=>{e.preventDefault();salvarForm()};
  f.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();salvarForm()}};
  sugerirMes(); atualizar(); subcategoria(); if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}

// cópia logo abaixo do original, sempre como pendente
function duplicar(id){
  const {aplicado,...x}=S.lanc.find(y=>y.id===id), nid=uid();
  const z={...x,id:nid,grupo:uid(),pago:false,ord:(x.ord??Date.now())+.5,...(x.manG?{man:x.man+.5}:{})};
  gravar([['set','lanc/'+nid,z]]);render();
  aviso(`${x.desc}: item duplicado`,()=>{gravar([['del','lanc/'+nid]]);render()});
}
// ---------- menu suspenso da linha ----------
const fechaDrop=()=>$('#drop')?.remove(); let abriu=0;
function menuItem(botao){
  const x=S.lanc.find(y=>y.id===botao.dataset.menu), aberto=$('#drop')?.dataset.id===x.id; fechaDrop(); if(aberto)return;
  const d=document.createElement('div'); d.id='drop'; d.dataset.id=x.id; d.setAttribute('role','menu');
  d.innerHTML=`${x.fixo?`<button data-solta="${x.id}">🔓 Liberar valor automático</button>`:''}<button data-massa="${x.id}">⧉ Alteração em massa</button><button data-e="${x.id}">✎ Editar</button>${x.auto||transfFixa(x)?'':`<button data-dup="${x.id}">⎘ Duplicar item</button>`}${x.manG&&x.manG===grupoDe(x)?`<button data-od="${x.id}">⇅ Ordenar grupo por data</button>`:''}<button data-oc="${x.id}">⟳ Ver ocorrências</button><button data-p="${x.id}">✓ ${x.pago?'Reabrir':x.tipo==='transf'?'Marcar como transferido':valorDe(x)>0?'Marcar como recebido':'Marcar como pago'}</button><button data-x="${x.id}" class="neg">🗑 Excluir</button>`;
  document.body.append(d); abriu=Date.now();
  const r=botao.getBoundingClientRect(), h=d.offsetHeight;
  d.style.left=Math.max(8,Math.min(r.right-20,innerWidth-d.offsetWidth-8))+'px';
  d.style.top=(r.bottom+h+8>innerHeight?r.top-h-4:r.bottom+4)+'px';
}
addEventListener('scroll',()=>{if(Date.now()-abriu>200)fechaDrop()},true); addEventListener('keydown',e=>{if(e.key==='Escape')fechaDrop()});

// ---------- alteração em massa (só linhas pendentes) ----------
function emMassa(x){
  const anoIni=x?anoDe(x):view==='plan'?anoP:anoSel??anoPadrao(); let base=[], nomes=[];
  const doAno=a=>{base=S.lanc.filter(y=>!y.pago&&anoDe(y)===a);nomes=[...new Map(base.map(y=>[norm(y.desc),y.desc.trim()])).values()].sort((a,b)=>a.localeCompare(b))}; doAno(anoIni);
  const meses=MES.map((n,i)=>[i+1,n.slice(0,3)]);
  dlg.innerHTML=`<form id="f" autocomplete="off"><div class="topo"><h2>Alteração em massa</h2><button type="button" id="fc" aria-label="Fechar">✕</button></div>
  <label>Ano</label>${pills('ano',anos().map(a=>[a,a]),anoIni)}
  <label>Qual lançamento</label><input name="busca" placeholder="digite, ex.: cond" value="${esc(x?.desc.trim()??'')}"><div id="sug"></div>
  <label>A partir de</label>${pills('de',meses,x?.mes??1)}<label>Até</label>${pills('ate',meses,12)}
  <div id="achados"></div>
  <label>Novo valor</label><input name="valor" inputmode="numeric" placeholder="manter como está">
  <label>Novo meio de pagamento</label><select name="meio"><option value="">Manter</option>${S.cfg.meios.map(m=>`<option value="${m.id}">${esc(m.nome)}</option>`).join('')}</select>
  <label>Sai da conta <small>(ou entra, se for recebimento)</small></label><select name="conta"><option value="">Manter</option>${S.cfg.contas.map(c=>`<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select>
  <label>Nova descrição</label><input name="desc" placeholder="manter como está">
  <label>Nova observação</label><textarea name="obs" rows="2" placeholder="manter como está"></textarea>
  <label>Novo dia</label><input name="dia" class="caixadia" inputmode="numeric" maxlength="2" placeholder="—">
  <label>Nova categoria</label>${pills('cat',[['','Manter'],...S.cfg.categorias.filter(c=>c.nome!=='Transferência').map(c=>[c.nome,c.nome])],'')}
  <div id="bsub" hidden><label>Nova subcategoria</label><select name="sub"></select></div>
  <div class="acoes"><button type="button" class="pri" id="ok">Aplicar</button></div></form>`;
  const f=$('#f'), el=f.elements, R=n=>f.querySelector(`[name="${n}"]:checked`)?.value; const fora=new Set();
  if(x){
    el.desc.value=x.desc.trim(); el.obs.value=x.obs||''; el.dia.value=Number(dataLinha(x).t.slice(0,2));
    f.querySelectorAll('[name="cat"]').forEach(r=>r.checked=r.value===x.cat);
    $('#achados').insertAdjacentHTML('afterend','<div class="m">Só o que você mudar será aplicado. O que ficar como está mantém o que cada linha já tem.</div>');
  }
  const ini={obs:el.obs.value,valor:el.valor.value,desc:el.desc.value,dia:el.dia.value,cat:R('cat')??''}, mudou=n=>(n==='cat'?R('cat')??'':el[n].value)!==ini[n];
  const achados=()=>{const t=norm(el.busca.value);return t?base.filter(y=>norm(y.desc)===t&&y.mes>=+R('de')&&y.mes<=+R('ate')).sort((a,b)=>a.mes-b.mes||a.q-b.q):[]};
  const marcados=()=>achados().filter(y=>!fora.has(y.id));
  // subcategorias da categoria escolhida; em "Manter", as da categoria dos itens encontrados
  let catSub='', subAtual='';
  const subs_=()=>{const l=achados(), c=R('cat')||l[0]?.cat||'';
    if(c!==catSub){catSub=c; const comum=l.length&&l.every(y=>y.cat===c&&(y.sub||'')===(l[0].sub||''))?l[0].sub||'':'';
      subAtual=x&&x.cat===c?x.sub||'':comum;
      el.sub.innerHTML=`<option value="">Manter</option>`+subsDe(c).map(s=>`<option ${s.nome===subAtual?'selected':''}>${esc(s.nome)}</option>`).join('');
      if(el.sub.value!==subAtual)subAtual=''}
    $('#bsub').hidden=!subsDe(c).length};
  // valor: só vem preenchido quando todas as linhas têm o mesmo; se forem diferentes, cada uma mantém o seu
  let valorDigitado=false;
  const valor_=()=>{if(valorDigitado)return; const v=[...new Set(marcados().map(y=>nf(Math.abs(valorDe(y)))))];
    el.valor.value=ini.valor=v.length===1?v[0]:''; el.valor.placeholder=v.length>1?'manter o valor de cada linha':'manter como está'};
  const lista_=()=>{const l=achados(), n=marcados().length;
    $('#achados').innerHTML=l.length?`<div class="achados">${l.map(y=>`<label><input type="checkbox" data-id="${y.id}" ${fora.has(y.id)?'':'checked'}><span>${MES[y.mes-1].slice(0,3)} · ${dataLinha(y).t}${y.parcela?' · '+esc(y.parcela):''}${y.meio&&meio(y.meio)?' · '+esc(meio(y.meio).nome):''}</span><b>${brl(valorDe(y))}</b></label>`).join('')}</div>`:`<div class="m">${!base.length?'Ainda não há lançamentos pendentes em '+R('ano')+'.':el.busca.value?'Escolha uma descrição da lista.':''}</div>`;
    $('#ok').textContent=n?`Aplicar em ${n} linha(s)`:'Aplicar'; subs_(); valor_();};
  const sugerir=()=>{const t=norm(el.busca.value), l=t&&!nomes.some(n=>norm(n)===t)?nomes.filter(n=>norm(n).includes(t)).slice(0,6):[];
    $('#sug').innerHTML=l.map(n=>`<button type="button" data-nome="${esc(n)}">${esc(n)}</button>`).join('')};
  $('#sug').onclick=e=>{const b=e.target.closest('[data-nome]');if(!b)return;e.stopPropagation();el.busca.value=b.dataset.nome;fora.clear();sugerir();lista_()};
  f.oninput=e=>{const n=e.target.name;
    if(n==='busca'){fora.clear();sugerir();lista_()}
    if(n==='valor'){valorDigitado=true;e.target.value=mascara(e.target.value.replace(/\D/g,'').slice(0,11))}
    if(n==='dia'){const d=e.target.value.replace(/\D/g,'').slice(0,2);e.target.value=d&&+d>31?'31':d}};
  f.onchange=e=>{const id=e.target.dataset.id;if(id){e.target.checked?fora.delete(id):fora.add(id);lista_()}else if(e.target.name==='ano'){doAno(+e.target.value);fora.clear();sugerir();lista_()}else if(['de','ate'].includes(e.target.name))lista_();else if(e.target.name==='cat')subs_()};
  f.onsubmit=e=>e.preventDefault(); $('#fc').onclick=()=>dlg.close();
  $('#ok').onclick=async()=>{
    const l=marcados(), valor=mudou('valor')&&el.valor.value?num(el.valor.value):null, desc=mudou('desc')?el.desc.value.trim():'', dia=mudou('dia')?Number(el.dia.value)||0:0, cat=mudou('cat')?R('cat'):'', obs=mudou('obs')?el.obs.value.trim():null, sub=!$('#bsub').hidden&&el.sub.value!==subAtual?el.sub.value:'', subCat=catSub, mp=el.meio.value, ct=el.conta.value;
    if(!l.length)return avisar('Nenhuma linha selecionada.');
    if(valor===null&&!desc&&!dia&&!cat&&!sub&&!mp&&!ct&&obs===null)return avisar('Informe o que deve mudar.');
    if(mp&&!l.some(y=>y.tipo==='mov'&&!y.auto&&y.valor<=0&&!y.ent))return avisar('O meio de pagamento só muda em gastos.');
    if(valor!==null&&!(valor>=0))return avisar('Informe um valor válido.');
    const oque=[valor!==null&&'valor '+brl(valor),desc&&'descrição "'+desc+'"',dia&&'dia '+dia,cat&&'categoria '+cat,mp&&'meio de pagamento '+meio(mp).nome+(ct?'':' (sai da conta '+nomeConta(meio(mp).conta)+')'),ct&&'conta '+nomeConta(ct),sub&&'subcategoria '+sub,obs!==null&&(obs?'observação "'+obs+'"':'apagar observação')].filter(Boolean).join(', ');
    if(!await confirmar(`Alterar ${l.length} linha(s): ${oque}?`))return;
    const novas=l.map(y=>{const z={...y};
      if(valor!==null&&!y.auto){z.valor=(y.tipo==='transf'?1:Math.sign(y.valor)||(y.sal||y.ent?1:-1))*valor||0;z.moeda='BRL';z.valorUsd=null;z.cotacao=null;if(ehEq(z))z.fixo=true}
      if(mp&&y.tipo==='mov'&&!y.auto&&y.valor<=0&&!y.ent){z.meio=mp;z.conta=meio(mp).conta} if(ct&&y.tipo==='mov')z.conta=ct; // a conta escolhida vale mais que a do meio
      if(desc)z.desc=desc; if(obs!==null)z.obs=obs; if(cat&&y.tipo==='mov'){if(cat!==y.cat)delete z.sub;z.cat=cat} if(sub&&y.tipo==='mov'){z.cat=subCat;z.sub=sub} if(dia)z.dia=brData(iso(y.mes,Math.min(dia,ultimoDia(y.mes,anoDe(y))),anoDe(y)));
      return z});
    gravar(novas.map(z=>['set','lanc/'+z.id,z]));dlg.close();
    aviso(`${l.length} linha(s) alteradas`,()=>gravar(l.map(y=>['set','lanc/'+y.id,y])));
  };
  sugerir();lista_(); if(!dlg.open)dlg.showModal(); dlg.scrollTop=0;
}

document.addEventListener('click',async e=>{
  const oc_=e.target.closest('[data-oc]'); if(oc_){fechaDrop();return ocorrencias(oc_.dataset.oc)}
  const bm_=e.target.closest('[data-menu]'); if(bm_)return menuItem(bm_); fechaDrop();
 const t=e.target.closest('button,[data-m],[data-e],[data-tq],[data-cat],[data-cm]');if(!t)return;const d=t.dataset;
  if(d.temaOp){tema=d.temaOp;try{localStorage.setItem('tema',tema)}catch{}aplicaTema();render()}
  else if(t.id==='bm'||d.bm){menu(false);emMassa()}
  else if(d.massa){emMassa(S.lanc.find(y=>y.id===d.massa))}
  else if(t.id==='tf')alternarFiltros()
  else if(t.id==='eqa')alternarEq()
  else if(d.cm!==undefined){catMes=+d.cm;telaCat()}
  else if(d.cat!==undefined){catSel=catSel===d.cat?'':d.cat;telaCat()}
  else if(d.conta!==undefined){contaSel=d.conta;telaAno()}
  else if(t.id==='ham')menu(true)
  else if(t.id==='veu')menu(false)
  else if(d.o){const x=S.lanc.find(y=>y.id===d.o);avisar(x.desc+' — '+x.obs)}
  else if(d.v)abrirPagina(d.v); else if(d.m){const a=anoSel??anoPadrao();if(a!==anoP){anoP=a;posPlan=[0,0]}view='plan';render();irMes(+d.m)}
  else if(d.mh){if(view!=='plan'){view='plan';menu(false);render()}irMes(+d.mh);marcaMes()}
  else if(d.x)excluir(S.lanc.find(x=>x.id===d.x))
  else if(d.eq){const[m,q]=d.eq.split('-');equalizar(+m,+q)}
  else if(d.solta){fechaDrop();const y=S.lanc.find(z=>z.id===d.solta),{fixo,...z}=y;gravar([['set','lanc/'+z.id,z]]);render()}
  else if(d.dup){fechaDrop();duplicar(d.dup)}
  else if(d.od){fechaDrop();ordenarPorData(d.od)}
  else if(d.aj)ajustarSaldos()
  else if(d.pg)pagarFatura(d.pg)
  else if(d.tq){const[m,q]=d.tq.split('-');formulario(null,'transf',{mes:+m,q:+q})}
  else if(d.p)alternarPago(S.lanc.find(x=>x.id===d.p))
  else if(d.e)formulario(S.lanc.find(x=>x.id===d.e))
  else if(d.s){const v=r2(num(await pedirValor('Saldo atual de '+nomeConta(d.s),r2(S.saldos[d.s]||0))??''));if(isFinite(v))gravar([['set','meta/saldos',{...S.saldos,[d.s]:v}]])}
  else if(t.id==='add')formulario(null)});

// ---------- Firebase ----------
async function firebase(cfg){
  const V='https://www.gstatic.com/firebasejs/10.14.1/firebase-';
  const [A,Au,F]=await Promise.all(['app','auth','firestore'].map(n=>import(V+n+'.js')));
  const app=A.initializeApp(cfg), auth=Au.getAuth(app);
  const fs=F.initializeFirestore(app,{localCache:F.persistentLocalCache()});
  let base, offs=[];
  const ref=p=>F.doc(fs,base+'/'+p);
  return {
    iniciar(entrou,saiu){Au.onAuthStateChanged(auth,u=>{offs.forEach(f=>f());offs=[];if(!u)return saiu();base='users/'+u.uid;
      S.servidor=false;const got={};let espera=0;const pronto=k=>{got[k]=1;if(Object.keys(got).length===3&&!espera)espera=setTimeout(()=>{espera=0;entrou()},40)};
      const erro=e=>{main.innerHTML=`<div class="card">Sem acesso ao banco: ${esc(e.message)}<p>Confira as regras do Firestore (LEIA-ME, passo 3).</p><button id="s2">Sair</button></div>`;$('#s2').onclick=()=>Au.signOut(auth)};
      offs=[F.onSnapshot(ref('meta/config'),d=>{if(d.exists())S.cfg=d.data();pronto('c')},erro),
        F.onSnapshot(ref('meta/saldos'),d=>{S.saldos=d.data()||{};pronto('s')},erro),
        F.onSnapshot(ref('meta/salario'),d=>{S.sal=d.data();atualizaAp();if(view==='salario'&&!dlg.open)telaSalario()},erro),
        F.onSnapshot(ref('meta/patrimonio'),{includeMetadataChanges:true},d=>{S.pat=d.data()||{};atualizaAp();S.patOk||=!d.metadata.fromCache;if(view==='pat'&&!dlg.open&&!d.metadata.hasPendingWrites&&!main.contains(document.activeElement?.closest?.('input')))telaPat()},erro),
        F.onSnapshot(ref('meta/racional'),d=>{S.rac=d.data();atualizaAp();if(view==='racional'&&!dlg.open&&!main.contains(document.activeElement?.closest?.('input')))telaRac()},erro),
        F.onSnapshot(ref('meta/irpf'),d=>{S.irpf=d.data();if($('#menu').childElementCount)montaMenu();if(view==='irpf'&&!dlg.open)telaIrpf()},erro),
        F.onSnapshot(ref('meta/testamento'),d=>{const novo=d.data();if(d.metadata.hasPendingWrites)return;S.test=novo;if((view==='testcfg'||view==='testfim')&&!dlg.open&&!main.contains(document.activeElement?.closest?.('input')))render()},erro),
        F.onSnapshot(ref('meta/aposent'),d=>{if(d.metadata.hasPendingWrites)return;S.apos=d.data();atualizaAp()},erro),
        F.onSnapshot(ref('meta/viagem'),d=>{S.viagem=d.data();atualizaAp();if(view==='viagem'&&!dlg.open)telaViagem();if(view==='dolar'&&!dlg.open&&!main.contains(document.activeElement?.closest('input')))telaDolar()},erro),
        F.onSnapshot(ref('meta/milhas'),d=>{S.mi=d.data();if(!dlg.open){if(view==='milhas')telaMilhas();else if(view==='plan'&&S.lanc.length)render()}},erro),
        F.onSnapshot(ref('meta/fgts'),d=>{S.fgts=d.data();atualizaAp();if(view==='fgts')telaFgts()},erro),
        F.onSnapshot(ref('meta/invest'),d=>{S.inv=d.data()||{ativos:[]};atualizaAp();if(view==='invest'&&!dlg.open)telaInvest()},erro),
        F.onSnapshot(F.collection(fs,base+'/lanc'),{includeMetadataChanges:true},q=>{const antes=S.servidor;S.servidor||=!q.metadata.fromCache;if(got.l&&antes===S.servidor&&!q.docChanges().length)return;S.lanc=q.docs.map(d=>d.data());pronto('l')},erro)];
    })},
    async batch(ops){ // Firestore limita 500 operações por lote
      const ps=[];
      for(let i=0;i<ops.length;i+=450){const b=F.writeBatch(fs);
        for(const[o,p,a,v]of ops.slice(i,i+450)) o==='set'?b.set(ref(p),a):o==='del'?b.delete(ref(p)):b.set(ref(p),{[a]:F.increment(v)},{merge:true});
        ps.push(b.commit());}
      await Promise.all(ps);
    },
    entrar:()=>Au.signInWithPopup(auth,new Au.GoogleAuthProvider()).catch(e=>avisar(e.message)),
    sair:()=>Au.signOut(auth)
  };
}
function lerConfig(txt){const o={};for(const[,k,v]of txt.matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']*)["']/g))o[k]=v;return o.apiKey&&o.projectId?o:null}
(async()=>{
  let cfg=FIREBASE_CONFIG; try{cfg??=JSON.parse(localStorage.getItem('fbcfg'))}catch{}
  if(!window.__DB&&!cfg){
    main.innerHTML='<div class="card"><b>Conectar ao Firebase</b><p class="m">Cole o bloco firebaseConfig do seu projeto.</p><textarea id="tx" rows="9"></textarea><p><button class="pri" id="ok">Conectar</button></p></div>';
    $('#ok').onclick=()=>{const c=lerConfig($('#tx').value);if(!c)return avisar('Não reconheci a configuração.');localStorage.setItem('fbcfg',JSON.stringify(c));location.reload()};return;
  }
  try{db=window.__DB||await firebase(cfg)}catch(e){main.textContent='Erro ao carregar o Firebase: '+e.message;return}
  db.iniciar(()=>{ if(!dlg.open&&!main.contains(document.activeElement?.matches('input,select')?document.activeElement:null))render(); else{ if(view==='plan')lista(); mesesTopo(); agendarEq(); } },
    ()=>{usarTela(telaGeral);telaGuardada.innerHTML='';chavePlan=null;$('#add').hidden=true;$('#vai').hidden=true;$('#fora').hidden=true;saiConf();$('#conf').hidden=true;$('#menu').innerHTML='';main.innerHTML='<div class="card"><b>Controle de Gastos</b><p><button class="pri" id="lg">Entrar com Google</button></p></div>';$('#lg').onclick=db.entrar});
})();
