(function(){
'use strict';
const APP_VERSION = '1.4.0';
const DB_NAME = 'financas';
const DAY = 86400000;

// ---------- small helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const mesAtual = () => hoje().slice(0, 7);
const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const SEMANA = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
function addMes(ym, n){
  let [y, m] = ym.split('-').map(Number);
  m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${y}-${pad(m)}`;
}
const diasMes = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const diaNoMes = (ym, d) => `${ym}-${pad(Math.min(d, diasMes(ym)))}`;
const addMesData = (d, n) => diaNoMes(addMes(d.slice(0, 7), n), +d.slice(8, 10));
const difMeses = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
const nomeMes = ym => { const [y, m] = ym.split('-').map(Number); return `${MESES[m - 1]} de ${y}`; };
const mesCurto = ym => { const [y, m] = ym.split('-').map(Number); return MESES[m - 1].slice(0, 3) + (m === 1 ? '/' + String(y).slice(2) : ''); };
const dataBr = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : (s || '');
const dataCurta = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '';
const diaExtenso = s => { const d = new Date(s + 'T12:00:00'); return `${SEMANA[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}`; };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

// money is kept in cents (integers)
const BRL = new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' });
const fmt = c => BRL.format((c || 0) / 100);
const NUM = new Intl.NumberFormat('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const fmtN = c => NUM.format((c || 0) / 100);
const fmtPct = (x, casas = 0) => x == null || !isFinite(x) ? '–' : x.toLocaleString('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: casas }) + '%';
function fmtEixo(c){
  const r = c / 100, a = Math.abs(r);
  if (a >= 1e6) return (r / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
  if (a >= 1e4) return (r / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil';
  return r.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
}
function parseValor(s){
  s = String(s == null ? '' : s).replace(/[R$\s\u00a0]/g, '');
  if (!s) return NaN;
  const neg = s.startsWith('-'); s = s.replace(/^[-+]/, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : NaN;
}
const valorCampo = c => c == null || c === '' ? '' : (c / 100).toFixed(2).replace('.', ',');

// ---------- storage (IndexedDB; memory if the browser blocks it) ----------
const STORES = ['contas', 'categorias', 'lancs', 'fixas', 'metas'];
const Store = (function(){
  let db = null, mem = null;
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Transação cancelada')); });
  async function open(){
    try {
      if (!window.indexedDB) throw new Error('sem IndexedDB');
      // Raising this number runs onupgradeneeded: only ever add stores there, never drop data.
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath:'id' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      db = await req(r);
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch(e){}
      return true;
    } catch(e) {
      mem = { kv:new Map() }; for (const s of STORES) mem[s] = new Map();
      return false;
    }
  }
  return {
    open,
    async all(s){ return mem ? [...mem[s].values()] : req(db.transaction(s).objectStore(s).getAll()); },
    async put(s, recs){
      if (!recs.length) return;
      if (mem) { for (const r of recs) mem[s].set(r.id, r); return; }
      const t = db.transaction(s, 'readwrite'); for (const r of recs) t.objectStore(s).put(r); return done(t);
    },
    async del(s, ids){
      if (!ids.length) return;
      if (mem) { for (const k of ids) mem[s].delete(k); return; }
      const t = db.transaction(s, 'readwrite'); for (const k of ids) t.objectStore(s).delete(k); return done(t);
    },
    async getKv(k){ return mem ? mem.kv.get(k) : req(db.transaction('kv').objectStore('kv').get(k)); },
    async setKv(k, v){
      if (mem) { mem.kv.set(k, v); return; }
      const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); return done(t);
    }
  };
})();

// ---------- data in memory ----------
const S = { contas:[], categorias:[], lancs:[], fixas:[], metas:[] };
let CONTAS = new Map(), CATS = new Map();
const CFG_PADRAO = () => ({ equipe:[], ctx:'pessoal', regra:{ essencial:50, estilo:30, investir:20 }, reservaMeses:6, orc:{}, ultimoBackup:0 });
let cfg = CFG_PADRAO();

async function carregar(){
  for (const s of STORES) S[s] = await Store.all(s);
  CONTAS = new Map(S.contas.map(c => [c.id, c]));
  CATS = new Map(S.categorias.map(c => [c.id, c]));
  S.lancs.sort((a, b) => b.data.localeCompare(a.data) || (b.criado || 0) - (a.criado || 0));
  const c = await Store.getKv('cfg');
  cfg = Object.assign(CFG_PADRAO(), c || {});
  cfg.regra = Object.assign(CFG_PADRAO().regra, cfg.regra || {});
  if (cfg.temEmpresa === false) cfg.ctx = 'pessoal';
}
const salvarCfg = () => Store.setKv('cfg', cfg);
async function gravar(store, recs){ await Store.put(store, recs); await carregar(); }
async function apagar(store, ids){ await Store.del(store, ids); await carregar(); }

const cat = (id, nome, tipo, ctx, grupo) => ({ id:'k-' + id, nome, tipo, ctx, grupo: grupo || 'essencial' });
// company categories added in 1.3.0 (also given to people who already use the app)
const CATS_EMPRESA_2 = () => [
  cat('encargos', 'Encargos trabalhistas', 'despesa', 'empresa'), cat('beneficios', 'Benefícios da equipe', 'despesa', 'empresa'),
  cat('prestadores', 'Prestadores e freelancers', 'despesa', 'empresa'), cat('contador', 'Contador', 'despesa', 'empresa'),
  cat('contas-emp', 'Luz, água e internet da empresa', 'despesa', 'empresa'), cat('equipamentos', 'Equipamentos e manutenção', 'despesa', 'empresa'),
  cat('cursos-emp', 'Cursos e congressos', 'despesa', 'empresa'), cat('deslocamento', 'Deslocamento a trabalho', 'despesa', 'empresa')
];
// what goes in each starting category: shown under the category when you pick it
const DESC_CAT = {
  'k-moradia':'Aluguel, condomínio, IPTU ou prestação da casa.', 'k-mercado':'Supermercado, feira, padaria e açougue.',
  'k-casa':'Luz, água, gás, internet e celular de casa.', 'k-transporte':'Combustível, Uber, ônibus, estacionamento, IPVA e oficina.',
  'k-saude':'Plano de saúde, farmácia, consultas, exames e academia.', 'k-educacao':'Escola, faculdade, cursos e livros.',
  'k-restaurantes':'Restaurantes, delivery, lanches e café.', 'k-lazer':'Cinema, shows, passeios e festas.',
  'k-compras':'Roupas, calçados, eletrônicos e compras on-line.', 'k-assinaturas':'Streaming, aplicativos e clubes.',
  'k-viagens':'Passagens, hotéis e passeios de viagem.', 'k-presentes':'Presentes e doações.',
  'k-impostos':'DAS do Simples, ISS, IRPJ, CSLL e outras guias de imposto da empresa.',
  'k-equipe':'Salário dos funcionários. Use Ajustes › Equipe e salários para pagar a folha.',
  'k-encargos':'FGTS, INSS patronal, férias, 13º e rescisões.', 'k-beneficios':'Vale-transporte, vale-refeição e plano de saúde da equipe.',
  'k-prestadores':'Autônomos, freelancers e serviços avulsos pagos com recibo ou nota.', 'k-contador':'Honorários do escritório de contabilidade.',
  'k-materiais':'Insumos, materiais de uso diário e fornecedores.', 'k-espaco':'Aluguel, condomínio e IPTU da sala, loja ou consultório.',
  'k-contas-emp':'Luz, água, internet e telefone do local de trabalho.', 'k-equipamentos':'Compra e conserto de aparelhos, móveis e computadores.',
  'k-marketing':'Anúncios, redes sociais, site e material gráfico.', 'k-sistemas':'Softwares, agenda on-line, prontuário e assinaturas da empresa.',
  'k-tarifas':'Tarifas do banco, taxa da maquininha e anuidade de cartão.', 'k-cursos-emp':'Cursos, congressos e livros da profissão.',
  'k-deslocamento':'Combustível, Uber, pedágio e estacionamento a trabalho.', 'k-outros-d':'O que não se encaixa nas outras.',
  'k-salario':'Salário, pró-labore recebido de outra empresa, bolsa.', 'k-rendimentos':'Juros, dividendos e rendimento de investimentos.',
  'k-faturamento':'O que os clientes pagam pelos serviços ou produtos.', 'k-outros-r':'Reembolsos, vendas de coisas usadas e outras entradas.'
};
const descCat = k => k ? (k.desc != null && k.desc !== '' ? k.desc : DESC_CAT[k.id] || '') : '';
async function atualizarCategorias(){
  if ((cfg.catsVer || 1) >= 2) return;
  const novas = CATS_EMPRESA_2().filter(k => !CATS.has(k.id));
  const renomear = [];
  const eq = CATS.get('k-equipe'); if (eq && eq.nome === 'Equipe e serviços') renomear.push(Object.assign({}, eq, { nome:'Salários da equipe' }));
  const tf = CATS.get('k-tarifas'); if (tf && tf.nome === 'Tarifas bancárias') renomear.push(Object.assign({}, tf, { nome:'Tarifas bancárias e maquininha' }));
  if (novas.length || renomear.length) await Store.put('categorias', novas.concat(renomear));
  cfg.catsVer = 2; await salvarCfg(); await carregar();
}

async function semear(){
  const contas = [
    { id:'c-pessoal', nome:'Conta pessoal', tipo:'corrente', ctx:'pessoal', saldoInicial:0 },
    { id:'c-dinheiro', nome:'Dinheiro', tipo:'carteira', ctx:'pessoal', saldoInicial:0 },
    { id:'c-cartao', nome:'Cartão de crédito', tipo:'cartao', ctx:'pessoal', saldoInicial:0, fechamento:25, vencimento:5, limite:0 },
    { id:'c-reserva', nome:'Reserva de emergência', tipo:'investimento', ctx:'pessoal', saldoInicial:0 },
    { id:'c-invest', nome:'Investimentos', tipo:'investimento', ctx:'pessoal', saldoInicial:0 },
    { id:'c-empresa', nome:'Conta da empresa', tipo:'corrente', ctx:'empresa', saldoInicial:0 },
    { id:'c-reserva-emp', nome:'Reserva da empresa', tipo:'investimento', ctx:'empresa', saldoInicial:0 }
  ];
  const categorias = CATS_EMPRESA_2().concat([
    cat('moradia', 'Moradia', 'despesa', 'pessoal'), cat('mercado', 'Mercado', 'despesa', 'pessoal'),
    cat('casa', 'Luz, água e internet', 'despesa', 'pessoal'), cat('transporte', 'Transporte', 'despesa', 'pessoal'),
    cat('saude', 'Saúde', 'despesa', 'pessoal'), cat('educacao', 'Educação', 'despesa', 'pessoal'),
    cat('restaurantes', 'Restaurantes', 'despesa', 'pessoal', 'estilo'), cat('lazer', 'Lazer', 'despesa', 'pessoal', 'estilo'),
    cat('compras', 'Compras', 'despesa', 'pessoal', 'estilo'), cat('assinaturas', 'Assinaturas', 'despesa', 'pessoal', 'estilo'),
    cat('viagens', 'Viagens', 'despesa', 'pessoal', 'estilo'), cat('presentes', 'Presentes', 'despesa', 'pessoal', 'estilo'),
    cat('impostos', 'Impostos', 'despesa', 'empresa'), cat('equipe', 'Salários da equipe', 'despesa', 'empresa'),
    cat('materiais', 'Materiais e fornecedores', 'despesa', 'empresa'), cat('espaco', 'Aluguel e espaço', 'despesa', 'empresa'),
    cat('marketing', 'Marketing', 'despesa', 'empresa'), cat('sistemas', 'Sistemas e assinaturas', 'despesa', 'empresa'),
    cat('tarifas', 'Tarifas bancárias e maquininha', 'despesa', 'ambos'), cat('outros-d', 'Outras despesas', 'despesa', 'ambos', 'estilo'),
    cat('salario', 'Salário', 'receita', 'pessoal'), cat('rendimentos', 'Rendimentos', 'receita', 'ambos'),
    cat('faturamento', 'Faturamento', 'receita', 'empresa'), cat('outros-r', 'Outras receitas', 'receita', 'ambos')
  ]);
  const metas = [{ id:'m-reserva', nome:'Reserva de emergência', tipo:'reserva', conta:'c-reserva', alvo:null, prazo:'' }];
  await Store.put('contas', contas); await Store.put('categorias', categorias); await Store.put('metas', metas);
  await Store.setKv('semeado', 1);
  await Store.setKv('cfg', Object.assign(CFG_PADRAO(), { catsVer:2 }));
}

// ---------- money rules ----------
const conta = id => CONTAS.get(id);
const ativas = () => S.contas.filter(c => !c.arquivada);
const naCtx = (c, ctx) => !!c && (ctx === 'tudo' || c.ctx === ctx);
const ROTULO_CTX = { pessoal:'Pessoal', empresa:'Empresa', tudo:'Tudo', ambos:'Pessoal e empresa' };
const TIPOS_CONTA = { corrente:'Conta corrente', carteira:'Dinheiro', cartao:'Cartão de crédito', investimento:'Investimento' };

// how a launch moves each account's balance
function efeitos(l){
  if (l.tipo === 'despesa') return [[l.conta, -l.valor]];
  if (l.tipo === 'receita') return [[l.conta, l.valor]];
  return [[l.conta, -l.valor], [l.destino, l.valor]];
}
function saldo(c){
  // cards count future instalments too: that money is already owed
  const ate = c.tipo === 'cartao' ? '9999' : hoje();
  let s = c.saldoInicial || 0;
  for (const l of S.lancs) if (l.data <= ate) for (const [id, v] of efeitos(l)) if (id === c.id) s += v;
  return s;
}
function saldoAte(c, data){
  let s = c.saldoInicial || 0;
  for (const l of S.lancs) if (l.data <= data) for (const [id, v] of efeitos(l)) if (id === c.id) s += v;
  return s;
}

// month flows for one context; transfers between contexts count as money in or out
function novoFluxo(){ return { receitas:0, despesas:0, entradas:0, saidas:0, investido:0, porCat:new Map(), porCatR:new Map(), porGrupo:{ essencial:0, estilo:0 } }; }
function somarFluxo(r, l, ctx){
  const v = l.valor;
  if (l.tipo === 'despesa' || l.tipo === 'receita') {
    if (!naCtx(conta(l.conta), ctx)) return;
    if (l.tipo === 'despesa') {
      r.despesas += v;
      r.porCat.set(l.categoria, (r.porCat.get(l.categoria) || 0) + v);
      const k = CATS.get(l.categoria);
      r.porGrupo[k && k.grupo === 'estilo' ? 'estilo' : 'essencial'] += v;
    } else {
      r.receitas += v;
      r.porCatR.set(l.categoria, (r.porCatR.get(l.categoria) || 0) + v);
    }
    return;
  }
  const o = conta(l.conta), d = conta(l.destino);
  if (!o || !d) return;
  const oi = naCtx(o, ctx), di = naCtx(d, ctx);
  if (oi && !di) r.saidas += v;
  else if (!oi && di) r.entradas += v;
  if (di && d.tipo === 'investimento' && (!oi || o.tipo !== 'investimento')) r.investido += v;
  else if (oi && di && o.tipo === 'investimento' && d.tipo !== 'investimento') r.investido -= v;
}
function fluxos(ctx, meses){
  const map = new Map(meses.map(m => [m, novoFluxo()]));
  for (const l of S.lancs) { const r = map.get(l.data.slice(0, 7)); if (r) somarFluxo(r, l, ctx); }
  return map;
}
const fluxo = (ctx, m) => fluxos(ctx, [m]).get(m);
const renda = f => f.receitas + f.entradas;
const ultimosMeses = (m, n) => Array.from({ length:n }, (_, i) => addMes(m, i - n + 1));

function patrimonio(ctx, meses){
  const first = meses[0];
  let base = 0;
  for (const c of S.contas) if (naCtx(c, ctx)) base += c.saldoInicial || 0;
  const delta = new Map(meses.map(m => [m, 0]));
  for (const l of S.lancs) for (const [id, v] of efeitos(l)) {
    if (!naCtx(conta(id), ctx)) continue;
    const m = l.data.slice(0, 7);
    if (m < first) base += v; else if (delta.has(m)) delta.set(m, delta.get(m) + v);
  }
  let acc = base;
  return meses.map(m => (acc += delta.get(m)));
}

// credit card: a statement is named by the month it is due
function faturaDe(c, data){
  const d = +data.slice(8, 10), ym = data.slice(0, 7);
  const fecha = d >= (c.fechamento || 1) ? addMes(ym, 1) : ym;
  return (c.vencimento || 10) > (c.fechamento || 1) ? fecha : addMes(fecha, 1);
}
function fatura(c, f){
  let total = 0, pago = 0;
  const itens = [];
  for (const l of S.lancs) {
    if (l.conta === c.id && l.fatura === f && l.tipo !== 'transferencia') { total += l.tipo === 'despesa' ? l.valor : -l.valor; itens.push(l); }
    else if (l.tipo === 'transferencia' && l.destino === c.id && l.fatura === f) { pago += l.valor; itens.push(l); }
  }
  return { total, pago, resta: total - pago, venc: diaNoMes(f, c.vencimento || 10), itens };
}
function faturaAPagar(c){
  const aberta = faturaDe(c, hoje());
  for (let i = -3; i <= 0; i++) { const f = addMes(aberta, i); if (fatura(c, f).resta > 0) return f; }
  return aberta;
}

// saving goals: each goal has its own account, so its progress is that account's balance
const metaReserva = () => S.metas.find(m => m.tipo === 'reserva');
function custoEssencial(){
  const m = mesAtual(), meses = ultimosMeses(addMes(m, -1), 3);
  const fs = fluxos('pessoal', meses);
  const vals = meses.map(x => fs.get(x).porGrupo.essencial).filter(v => v > 0);
  if (vals.length) return { valor: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), base:`média de ${vals.length} ${vals.length > 1 ? 'meses' : 'mês'}` };
  const fixas = S.fixas.filter(f => f.ativa !== false && f.tipo === 'despesa' && naCtx(conta(f.conta), 'pessoal') && (CATS.get(f.categoria) || {}).grupo !== 'estilo');
  const soma = fixas.reduce((a, f) => a + f.valor, 0);
  if (soma) return { valor: soma, base:'soma das suas contas fixas' };
  const atual = fluxo('pessoal', m).porGrupo.essencial;
  return { valor: atual, base: atual ? 'gastos deste mês até agora' : '' };
}
function alvoMeta(meta){
  if (meta.tipo === 'reserva' && !meta.alvo) return custoEssencial().valor * (cfg.reservaMeses || 6);
  return meta.alvo || 0;
}
function progressoMeta(meta){ const c = conta(meta.conta); return c ? saldo(c) : 0; }
function mensalMeta(meta){
  const alvo = alvoMeta(meta), m = mesAtual();
  if (!meta.prazo || !alvo) return null;
  const c = conta(meta.conta); if (!c) return null;
  const inicio = saldoAte(c, diaNoMes(addMes(m, -1), 31));
  const meses = Math.max(1, difMeses(m, meta.prazo) + 1);
  const porMes = Math.max(0, Math.ceil((alvo - inicio) / meses));
  return { porMes, falta: Math.max(0, porMes - (saldo(c) - inicio)), meses };
}
const contaPadrao = ctx => ativas().find(c => c.ctx === ctx && c.tipo === 'corrente') || ativas().find(c => c.ctx === ctx && c.tipo !== 'cartao' && c.tipo !== 'investimento') || ativas()[0];
function contaInvestLivre(){
  const usadas = new Set(S.metas.map(m => m.conta));
  return ativas().find(c => c.ctx === 'pessoal' && c.tipo === 'investimento' && !usadas.has(c.id));
}
// where the next money saved should go, in order: emergency fund, goals behind schedule, long term
function planoGuardar(valor){
  const itens = [];
  let resto = valor;
  const r = metaReserva();
  if (r && conta(r.conta)) {
    const falta = alvoMeta(r) - progressoMeta(r);
    if (falta > 0 && resto > 0) {
      const q = Math.min(resto, falta);
      itens.push({ conta:r.conta, nome:r.nome, valor:q, motivo:'Vem primeiro: segura imprevistos sem você mexer nos investimentos.' });
      resto -= q;
    }
  }
  const metas = S.metas.filter(m => m.tipo !== 'reserva' && conta(m.conta)).sort((a, b) => (a.prazo || '9999').localeCompare(b.prazo || '9999'));
  for (const m of metas) {
    const mm = mensalMeta(m);
    if (!mm || !mm.falta || resto <= 0) continue;
    const q = Math.min(resto, mm.falta);
    itens.push({ conta:m.conta, nome:m.nome, valor:q, motivo:`Para chegar em ${nomeMes(m.prazo)}.` });
    resto -= q;
  }
  const livre = contaInvestLivre();
  if (resto > 0) itens.push({ conta: livre ? livre.id : (r ? r.conta : ''), nome: livre ? livre.nome : 'Investimentos', valor:resto, motivo:'Longo prazo: o dinheiro que trabalha para você.' });
  return itens.filter(i => i.conta);
}

// ---------- UI helpers ----------
let toastTimer = 0;
function toast(msg){
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
}
function perguntar(msg, botoes){
  return new Promise(res => {
    const d = $('dlg'), box = $('dlgAcoes');
    $('dlgMsg').textContent = msg;
    box.replaceChildren();
    const fim = v => { d.close(); res(v); };
    for (const b of botoes) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'btn' + (b.tipo ? ' ' + b.tipo : ''); el.textContent = b.rotulo;
      el.onclick = () => fim(b.valor);
      box.append(el);
    }
    d.oncancel = e => { e.preventDefault(); fim(null); };
    d.showModal();
  });
}
const confirmar = (msg, sim = 'Apagar') => perguntar(msg, [{ rotulo:'Cancelar', valor:false }, { rotulo:sim, valor:true, tipo:'danger' }]);

// clickable things rendered as HTML carry data-act; their handlers live here until the next render
const ACOES = new Map(); let nAcao = 0;
const act = fn => { const k = 'a' + (++nAcao); ACOES.set(k, fn); return k; };
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACOES.get(el.dataset.act);
  if (fn) { e.preventDefault(); fn(el); }
});

const ICON = {
  lapis:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4"/><path d="M13.5 6.5l4 4"/></svg>',
  entra:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 7l-10 10"/><path d="M16 17l-9 0l0 -9"/></svg>',
  sai:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 7l-10 10"/><path d="M8 7l9 0l0 9"/></svg>',
  troca:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 17l-18 0"/><path d="M6 10l-3 -3l3 -3"/><path d="M3 7l18 0"/><path d="M18 20l3 -3l-3 -3"/></svg>',
  chev:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6l-6 6"/></svg>',
  prev:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6l6 6"/></svg>',
  next:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6l-6 6"/></svg>',
  alerta:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0"/><path d="M12 16h.01"/></svg>',
  ok:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5l10 -10"/></svg>',
  mic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1 -6 0z"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M8 21l8 0"/><path d="M12 17l0 4"/></svg>',
  relogio:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 7v5l3 3"/></svg>'
};

const temEmpresa = () => cfg.temEmpresa !== false;
function segCtx(atual, onChange, opcoes = ['pessoal', 'empresa', 'tudo']){
  if (!temEmpresa()) return '';
  return `<div class="seg" role="group" aria-label="Qual dinheiro ver">${opcoes.map(o =>
    `<button type="button" aria-pressed="${o === atual}" data-act="${act(() => onChange(o))}">${ROTULO_CTX[o]}</button>`).join('')}</div>`;
}
function mesNav(m, onChange){
  return `<div class="mesnav"><button class="iconbtn" type="button" aria-label="Mês anterior" data-act="${act(() => onChange(addMes(m, -1)))}">${ICON.prev}</button>
    <b>${cap(nomeMes(m))}</b>
    <button class="iconbtn" type="button" aria-label="Próximo mês" data-act="${act(() => onChange(addMes(m, 1)))}">${ICON.next}</button></div>`;
}
function medidor(gasto, limite){
  const p = limite > 0 ? gasto / limite : 0;
  const cls = p > 1 ? 'crit' : p >= .8 ? 'warn' : '';
  const est = p > 1 ? `<span class="estado">${ICON.alerta} Passou ${fmt(gasto - limite)}</span>`
    : p >= .8 ? `<span class="estado">${ICON.alerta} Perto do limite</span>` : `<span class="estado">Resta ${fmt(limite - gasto)}</span>`;
  return `<div class="meter" role="img" aria-label="${fmtPct(p * 100)} do limite"><i class="${cls}" style="width:${Math.min(100, p * 100).toFixed(1)}%"></i></div>${est}`;
}
function linhaLanc(l, ctx){
  const k = CATS.get(l.categoria), c = conta(l.conta), d = conta(l.destino);
  let sinal = 0;
  if (l.tipo === 'despesa') sinal = -1;
  else if (l.tipo === 'receita') sinal = 1;
  else if (ctx !== 'tudo') { const oi = naCtx(c, ctx), di = naCtx(d, ctx); sinal = oi && !di ? -1 : !oi && di ? 1 : 0; }
  const titulo = l.descricao || (l.tipo === 'transferencia' ? 'Transferência' : k ? k.nome : 'Lançamento');
  const kn = k ? k.nome : 'Sem categoria', cn = c ? c.nome : '?';
  const sub = (l.tipo === 'transferencia' ? `${cn} → ${d ? d.nome : '?'}` : l.tipo === 'receita' ? `${kn} → ${cn}` : `${cn} → ${kn}`)
    + (l.parcelas > 1 ? ` · ${l.parcela}/${l.parcelas}` : '');
  const valor = (sinal < 0 ? '− ' : sinal > 0 ? '+ ' : '') + fmt(l.valor);
  const ic = l.tipo === 'despesa' ? ['sai', 'out'] : l.tipo === 'receita' ? ['entra', 'in'] : d && d.tipo === 'investimento' ? ['entra', 'inv'] : ['troca', 'tr'];
  return `<li><button class="it" type="button" data-act="${act(() => editarLanc(l.id))}">
    <span class="ic ${ic[1]}">${ICON[ic[0]]}</span><span class="tx"><b>${esc(titulo)}</b><small>${esc(sub)}</small></span>
    <span class="vl ${sinal > 0 ? 'pos' : ''}">${valor}</span></button></li>`;
}

// ---------- charts (own SVG, no library) ----------
// series colours are the validated categorical slots 1-3; text always uses text inks
function ticks(min, max, n = 4){
  if (max === min) max = min + 1;
  const passoBruto = (max - min) / n, p10 = Math.pow(10, Math.floor(Math.log10(passoBruto)));
  const passo = [1, 2, 2.5, 5, 10].map(x => x * p10).find(x => x >= passoBruto);
  const out = []; for (let v = Math.floor(min / passo) * passo; v <= max + passo * .001; v += passo) out.push(Math.round(v));
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + passo);
  return out;
}
const largura = el => Math.max(280, Math.floor(el.clientWidth || 320));
const tipAttr = (titulo, linhas) => `data-tt="${esc(titulo)}" data-rows="${esc(JSON.stringify(linhas))}" tabindex="0" role="img" aria-label="${esc(titulo + ': ' + linhas.map(r => r[1] + ' ' + r[2]).join(', '))}"`;
function colPath(x, y, w, h){
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function barPath(x, y, w, h){
  if (w <= 0) return '';
  const r = Math.min(4, w, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}
// horizontal bars: one series, value at the tip
function graficoBarras(el, itens){
  const W = largura(el), ROW = 42, H = itens.length * ROW, plot = W - 96;
  const max = Math.max(1, ...itens.map(i => i.v));
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`;
  itens.forEach((it, i) => {
    const y = i * ROW, w = Math.max(2, it.v / max * plot);
    s += `<g><text x="0" y="${y + 14}" class="forte">${esc(it.rotulo)}</text>
      <path class="mk" d="${barPath(0, y + 20, w, 14)}" fill="var(--s1)"/>
      <text x="${w + 6}" y="${y + 32}">${esc(it.valorTxt)}</text>
      <rect class="hit" x="0" y="${y}" width="${W}" height="${ROW}" ${tipAttr(it.rotulo, it.linhas)}/></g>`;
  });
  el.innerHTML = s + '</svg>';
}
function eixoY(min, max, W, top, H, left){
  const t = ticks(min, max);
  const lo = t[0], hi = t[t.length - 1];
  const y = v => top + H - (v - lo) / (hi - lo) * H;
  let s = '';
  for (const v of t) s += `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmtEixo(v))}</text>`;
  return { s, y, lo, hi };
}
// grouped columns: months on x, two series
function graficoColunas(el, meses, series){
  const W = largura(el), top = 8, H = 160, left = 46, base = top + H;
  const max = Math.max(1, ...meses.flatMap(m => m.vals));
  const ax = eixoY(0, max, W, top, H, left);
  const slot = (W - left) / meses.length, bw = Math.min(12, (slot - 8) / 2);
  let s = `<svg viewBox="0 0 ${W} ${base + 22}" width="${W}" height="${base + 22}">` + ax.s;
  meses.forEach((m, i) => {
    const x0 = left + i * slot + (slot - bw * 2 - 2) / 2;
    m.vals.forEach((v, j) => { const y = ax.y(v); s += `<path class="mk" d="${colPath(x0 + j * (bw + 2), y, bw, base - y)}" fill="${series[j].cor}"/>`; });
    if (meses.length <= 6 || i % 2 === (meses.length - 1) % 2) s += `<text x="${left + i * slot + slot / 2}" y="${base + 16}" text-anchor="middle">${esc(m.rotulo)}</text>`;
    s += `<rect class="hit" x="${left + i * slot}" y="${top}" width="${slot}" height="${H}" ${tipAttr(m.titulo, series.map((se, j) => [se.cor, se.nome, fmt(m.vals[j])]))}/>`;
  });
  el.innerHTML = s + '</svg>';
}
// one line over months, crosshair on hover, value at the end
function graficoLinha(el, pts, o){
  const W = largura(el), top = 10, H = 150, left = 46, base = top + H, right = 54;
  const vs = pts.map(p => p.v).filter(v => v != null);
  if (!vs.length) { el.innerHTML = '<p class="vazio">Sem dados para o gráfico ainda.</p>'; return; }
  const t = ticks(Math.min(0, ...vs), Math.max(...vs, o.pct ? 10 : 100));
  const lo = t[0], hi = t[t.length - 1], y = v => top + H - (v - lo) / (hi - lo) * H;
  const slot = (W - left - right) / Math.max(1, pts.length - 1), x = i => left + i * slot;
  let s = `<svg viewBox="0 0 ${W} ${base + 22}" width="${W}" height="${base + 22}">`;
  for (const v of t) s += `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${left}" x2="${W - right + 8}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${esc(o.eixo(v))}</text>`;
  let d = '', pen = false;
  pts.forEach((p, i) => { if (p.v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i) + ',' + y(p.v); pen = true; });
  s += `<line class="cross axis" x1="0" x2="0" y1="${top}" y2="${base}" style="display:none"/>`;
  s += `<path d="${d}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  let ult = -1; pts.forEach((p, i) => { if (p.v != null) ult = i; });
  if (ult >= 0) s += `<circle cx="${x(ult)}" cy="${y(pts[ult].v)}" r="5" fill="var(--s1)" stroke="var(--paper)" stroke-width="2"/><text x="${x(ult) + 9}" y="${y(pts[ult].v) + 4}" class="forte">${esc(o.valor(pts[ult].v))}</text>`;
  pts.forEach((p, i) => {
    if (pts.length <= 6 || i % 3 === (pts.length - 1) % 3) s += `<text x="${x(i)}" y="${base + 16}" text-anchor="middle">${esc(p.rotulo)}</text>`;
    s += `<rect class="hit" data-x="${x(i)}" x="${x(i) - slot / 2}" y="${top}" width="${slot}" height="${H}" ${tipAttr(p.titulo, [['var(--s1)', o.nome, p.v == null ? 'sem dados' : o.valor(p.v)]])}/>`;
  });
  el.innerHTML = s + '</svg>';
}
// one whole split into parts (tall segmented bar) with a legend
function barraPartes(partes){
  const total = partes.reduce((a, p) => a + Math.max(0, p.v), 0);
  if (!total) return '';
  const blocos = partes.filter(p => p.v > 0).map(p => {
    const pct = p.v / total * 100;
    return `<div style="flex:${p.v} 1 0;background:${p.cor};color:${p.tinta || '#FFFFFF'}" ${tipAttr(p.nome, [[p.cor, fmtPct(pct), fmt(p.v)]])}>${pct >= 12 ? fmtPct(pct) : ''}</div>`;
  }).join('');
  const leg = partes.map(p => `<span><i style="background:${p.cor}"></i>${esc(p.nome)}</span>`).join('');
  return `<div class="segbar">${blocos}</div><div class="legenda">${leg}</div>`;
}
// tooltip: hover, tap or keyboard focus
const tip = $('tip');
function mostrarTip(el, px, py){
  const rows = JSON.parse(el.dataset.rows || '[]');
  tip.replaceChildren();
  const t = document.createElement('div'); t.className = 't'; t.textContent = el.dataset.tt; tip.append(t);
  for (const [cor, nome, val] of rows) {
    const r = document.createElement('div'); r.className = 'r';
    const i = document.createElement('i'); i.style.background = cor;
    const b = document.createElement('b'); b.textContent = val;
    const sp = document.createElement('span'); sp.textContent = nome;
    r.append(i, b, sp); tip.append(r);
  }
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, px - w / 2)) + 'px';
  tip.style.top = (py - h - 14 > 8 ? py - h - 14 : py + 18) + 'px';
  const svg = el.ownerSVGElement, cross = svg && svg.querySelector('.cross');
  if (cross && el.dataset.x) { cross.setAttribute('x1', el.dataset.x); cross.setAttribute('x2', el.dataset.x); cross.style.display = ''; }
}
function esconderTip(){
  tip.hidden = true;
  document.querySelectorAll('.cross').forEach(c => { c.style.display = 'none'; });
}
const alvoTip = e => e.target && e.target.closest ? e.target.closest('[data-tt]') : null;
document.addEventListener('pointermove', e => { const el = alvoTip(e); if (el) mostrarTip(el, e.clientX, e.clientY); else if (!tip.hidden) esconderTip(); });
document.addEventListener('pointerdown', e => { const el = alvoTip(e); if (el) mostrarTip(el, e.clientX, e.clientY); else esconderTip(); });
document.addEventListener('focusin', e => { const el = alvoTip(e); if (el) { const r = el.getBoundingClientRect(); mostrarTip(el, r.left + r.width / 2, r.top); } });
document.addEventListener('focusout', esconderTip);
addEventListener('scroll', esconderTip, { passive:true });

// ---------- navigation: four tabs, and screens that open on top of them ----------
const TABS = { inicio:'Finanças', extrato:'Extrato', guardar:'Guardar', relatorios:'Relatórios' };
let tab = 'inicio';
const pilha = [];
function mostrarView(id){
  document.querySelectorAll('main > .view').forEach(v => { v.hidden = v.id !== id; });
  esconderTip();
}
function irTab(t){
  if (pilha.length) { history.go(-pilha.length); pilha.length = 0; }
  tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === t ? 'page' : 'false'));
  mostrarTopo();
  window.scrollTo(0, 0);
}
function abrir(view, titulo, render){
  if (reconhecedor) reconhecedor.parar(true);
  pilha.push({ view, titulo, render });
  history.pushState({ n:pilha.length }, '');
  mostrarTopo();
  window.scrollTo(0, 0);
}
function mostrarTopo(){
  const top = pilha[pilha.length - 1];
  const emTab = !top;
  $('backBtn').hidden = emTab;
  $('settingsBtn').hidden = !emTab;
  document.querySelector('.tabs').hidden = !emTab;
  $('addBtn').hidden = !(emTab && (tab === 'inicio' || tab === 'extrato'));
  ACOES.clear();
  if (emTab) { $('title').textContent = TABS[tab]; mostrarView(tab); RENDER[tab](); }
  else { $('title').textContent = top.titulo; mostrarView(top.view); top.render(); }
}
let depoisDeVoltar = null;
addEventListener('popstate', () => {
  if (reconhecedor) reconhecedor.parar(true);
  if (pilha.length) pilha.pop();
  mostrarTopo();
  if (depoisDeVoltar) { const f = depoisDeVoltar; depoisDeVoltar = null; setTimeout(f, 50); }
});
const voltar = () => history.back();
$('backBtn').onclick = voltar;
document.querySelectorAll('.tabs button').forEach(b => { b.onclick = () => irTab(b.dataset.tab); });
$('addBtn').onclick = () => novoLanc({});
$('settingsBtn').onclick = () => abrir('sub', 'Ajustes', renderAjustes);
const rerender = () => mostrarTopo();
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (!pilha.length) RENDER[tab](); }, 200); });

async function mudarCtx(c){ cfg.ctx = c; await salvarCfg(); rerender(); }

// ---------- tab: Início ----------
async function avisoBackup(){
  const ultimo = cfg.ultimoBackup;
  if (!S.lancs.length || (ultimo && Date.now() - ultimo < 7 * DAY)) return '';
  return `<p class="aviso">${ultimo ? `Último backup há ${Math.floor((Date.now() - ultimo) / DAY)} dias.` : 'Você ainda não fez backup.'} <a href="#" data-act="${act(fazerBackup)}">Fazer agora</a></p>`;
}
async function renderInicio(){
  const ctx = cfg.ctx, m = mesAtual(), f = fluxo(ctx, m);
  const cs = ativas().filter(c => naCtx(c, ctx));
  const disp = cs.filter(c => c.tipo === 'corrente' || c.tipo === 'carteira').reduce((a, c) => a + saldo(c), 0);
  const inv = cs.filter(c => c.tipo === 'investimento').reduce((a, c) => a + saldo(c), 0);
  const cart = cs.filter(c => c.tipo === 'cartao').reduce((a, c) => a + saldo(c), 0);
  let h = segCtx(ctx, mudarCtx) + await avisoBackup();

  if (!S.lancs.length && !cfg.configurado) h += `<div class="card comeco"><h2>Vamos deixar o app com a sua cara</h2><p class="lbl">Leva 1 minuto: quanto você tem hoje e se usa cartão.</p>
    <button class="btn primary full" type="button" data-act="${act(abrirBoasVindas)}">Começar</button></div>`;

  const entrou = renda(f), saiu = f.despesas + f.saidas, sobra = entrou - saiu, mesNome = MESES[+m.slice(5) - 1];
  h += `<section class="painel" aria-label="Resumo">
    <div class="plbl">Disponível em contas</div>
    <div class="pval num">${fmt(disp)}</div>
    <div class="psub num">Investido ${fmt(inv)}${cs.some(c => c.tipo === 'cartao') ? ` · Cartões a pagar ${fmt(-cart)}` : ''}</div>
    <div class="pmes">Em ${mesNome}</div>
    <div class="pstats">
      <div><span>${ICON.entra} Entrou</span><b class="num">${fmt(entrou)}</b></div>
      <div><span>${ICON.sai} Saiu</span><b class="num">${fmt(saiu)}</b></div>
      <div><span>${ctx === 'empresa' ? 'Resultado' : 'Sobrou'}</span><b class="num">${fmt(sobra)}</b></div>
    </div>`;
  if (ctx === 'pessoal' && entrou > 0) {
    const alvo = Math.round(entrou * cfg.regra.investir / 100), falta = Math.max(0, alvo - f.investido);
    h += `<div class="pmeta"><div class="meter" role="img" aria-label="Investido ${fmtPct(f.investido / alvo * 100)} da meta"><i style="width:${Math.min(100, alvo ? Math.max(0, f.investido) / alvo * 100 : 0).toFixed(1)}%"></i></div>
      <div class="linha2"><span>${falta ? `Faltam ${fmt(falta)} para investir ${cfg.regra.investir}%` : ICON.ok + ' Meta de investimento cumprida'}</span>
      <button class="btn small claro" type="button" data-act="${act(() => irTab('guardar'))}">Guardar</button></div></div>`;
  }
  h += `</section>`;
  h += `<div class="acoestopo"><button class="btn primary" type="button" data-act="${act(abrirVoz)}">${ICON.mic} Falar</button>
    <button class="btn" type="button" data-act="${act(() => novoLanc({}))}">${ICON.lapis} Digitar</button></div>`;

  const vazio = !S.lancs.some(l => l.data.slice(0, 7) === m);
  const fluxoIni = cartaoFluxo(ctx, m, f, 'gFluxoIni');
  if (vazio) h += `<div class="card"><h2>Seu primeiro lançamento</h2><p class="lbl" style="margin:0 0 6px">Gastou ou recebeu dinheiro? Toque em <b>Falar</b> e diga, do seu jeito:</p>
    <ul class="exemplos"><li>“Gastei 32 reais no mercado”</li><li>“Recebi 3 mil de salário”</li><li>“Paguei 120 de luz no cartão”</li></ul>
    <p class="lbl" style="margin:6px 0 0">O app preenche tudo e você só confere. Aqui vai aparecer de onde veio e para onde foi seu dinheiro.</p></div>`;
  else h += fluxoIni.html;

  // fixed bills of the month
  const fixas = S.fixas.filter(x => x.ativa !== false && naCtx(conta(x.conta), ctx));
  if (fixas.length) {
    const pend = fixas.filter(x => !S.lancs.some(l => l.fixa === x.id && l.data.slice(0, 7) === m)).sort((a, b) => a.dia - b.dia);
    h += `<p class="sectionlabel">Contas fixas do mês</p>`;
    if (!pend.length) h += `<p class="estado" style="margin:0 16px 12px">${ICON.ok} Todas lançadas</p>`;
    else h += `<ul class="lista">${pend.map(x => {
      const venc = diaNoMes(m, x.dia), atras = venc < hoje();
      return `<li><button class="it" type="button" data-act="${act(() => lancarFixa(x))}"><span class="tx"><b>${esc(x.descricao)}</b>
        <small><span class="estado">${atras ? ICON.alerta + ' Atrasada' : ICON.relogio + ' Vence'} ${dataCurta(venc)}</span></small></span>
        <span class="vl">${fmt(x.valor)}</span></button></li>`;
    }).join('')}</ul>`;
  }

  // payroll of the month
  const eqp = ctx === 'pessoal' ? [] : equipeAtiva();
  if (eqp.length) {
    const pend = eqp.filter(f => !pagoNoMes(f, m)).sort((a, b) => a.dia - b.dia);
    h += `<p class="sectionlabel">Salários do mês</p>`;
    if (!pend.length) h += `<p class="estado" style="margin:0 4px 12px">${ICON.ok} Folha de ${MESES[+m.slice(5) - 1]} paga</p>`;
    else h += `<ul class="lista">${pend.map(f => {
      const venc = diaNoMes(m, f.dia), atras = venc < hoje();
      return `<li><button class="it" type="button" data-act="${act(() => pagarFunc(f, m))}"><span class="tx"><b>${esc(f.nome)}</b>
        <small><span class="estado">${atras ? ICON.alerta + ' Atrasado' : ICON.relogio + ' Paga'} ${dataCurta(venc)}</span></small></span>
        <span class="vl">${fmt(custoFunc(f))}</span></button></li>`; }).join('')}
      ${pend.length > 1 ? `<li><button class="it" type="button" data-act="${act(() => pagarTodos(pend, m))}"><span class="tx"><b class="pos">Pagar todos</b></span><span class="vl">${fmt(pend.reduce((a, f) => a + custoFunc(f), 0))}</span></button></li>` : ''}</ul>`;
  }

  // cards
  const cartoes = cs.filter(c => c.tipo === 'cartao');
  if (cartoes.length) {
    h += `<p class="sectionlabel">Cartões</p><ul class="lista">${cartoes.map(c => {
      const fa = faturaDe(c, hoje()), ab = fatura(c, fa), fp = faturaAPagar(c), pg = fatura(c, fp);
      const sub = fp !== fa && pg.resta > 0 ? `Fatura de ${MESES[+fp.slice(5) - 1]} fechada: ${fmt(pg.resta)}, vence ${dataCurta(pg.venc)}` : `Fatura aberta, vence ${dataCurta(ab.venc)}`;
      return `<li><button class="it" type="button" data-act="${act(() => abrirFatura(c.id, fp !== fa && pg.resta > 0 ? fp : fa))}"><span class="tx"><b>${esc(c.nome)}</b><small>${esc(sub)}</small></span><span class="vl">${fmt(ab.resta)}</span></button></li>`;
    }).join('')}</ul>`;
  }

  // budget
  const orc = Object.entries(cfg.orc).filter(([k, v]) => v > 0 && (ctx === 'tudo' || k.startsWith(ctx + '|')));
  h += `<p class="sectionlabel">Orçamento do mês</p>`;
  if (!orc.length) h += `<p class="dica">Defina limites por categoria em <a href="#" data-act="${act(() => abrir('sub', 'Orçamento', renderOrcamento))}">Ajustes › Orçamento</a> para ver aqui quanto ainda pode gastar.</p>`;
  else {
    const fs = ctx === 'tudo' ? { pessoal: fluxo('pessoal', m), empresa: fluxo('empresa', m) } : { [ctx]: f };
    h += `<div class="card">${orc.map(([k, lim]) => {
      const [cx, id] = k.split('|'), cat = CATS.get(id); if (!cat || !fs[cx]) return '';
      const g = fs[cx].porCat.get(id) || 0;
      return `<div style="margin-bottom:10px"><div class="linha2"><b>${esc(cat.nome)}${ctx === 'tudo' ? ` <span class="lbl">· ${ROTULO_CTX[cx]}</span>` : ''}</b><span class="num">${fmt(g)} <span class="lbl">de ${fmt(lim)}</span></span></div>${medidor(g, lim)}</div>`;
    }).join('')}</div>`;
  }

  const hj = hoje(), ult = S.lancs.filter(l => l.data <= hj && (naCtx(conta(l.conta), ctx) || naCtx(conta(l.destino), ctx))).slice(0, 8);
  h += `<p class="sectionlabel">Últimos lançamentos</p><ul class="lista" id="lista">${ult.map(l => linhaLanc(l, ctx)).join('')}</ul>`;
  if (!ult.length) h += `<p class="vazio">Nada lançado ainda.</p>`;
  else h += `<button class="btn full" type="button" data-act="${act(() => irTab('extrato'))}">Ver extrato</button>`;
  $('inicio').innerHTML = h;
  if (!vazio) graficoFluxo($('gFluxoIni'), fluxoIni.od);
}

// ---------- tab: Extrato ----------
let mesE = mesAtual(); const filtroE = { busca:'', conta:'', categoria:'' };
function renderExtrato(){
  const ctx = cfg.ctx;
  const cs = S.contas.filter(c => naCtx(c, ctx));
  const cats = S.categorias.filter(k => ctx === 'tudo' || k.ctx === ctx || k.ctx === 'ambos');
  let h = segCtx(ctx, mudarCtx) + mesNav(mesE, m => { mesE = m; rerender(); });
  h += `<div class="grupo"><label class="campo" for="eBusca"><span>Buscar</span><input id="eBusca" type="search" value="${esc(filtroE.busca)}" placeholder="Descrição ou nota"></label>
    <label class="campo" for="eConta"><span>Conta</span><select id="eConta"><option value="">Todas</option>${cs.map(c => `<option value="${c.id}"${filtroE.conta === c.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
    <label class="campo" for="eCat"><span>Categoria</span><select id="eCat"><option value="">Todas</option>${cats.map(k => `<option value="${k.id}"${filtroE.categoria === k.id ? ' selected' : ''}>${esc(k.nome)}</option>`).join('')}</select></label></div>`;
  h += `<div id="eLista"></div>`;
  $('extrato').innerHTML = h;
  const upd = () => { filtroE.busca = $('eBusca').value; filtroE.conta = $('eConta').value; filtroE.categoria = $('eCat').value; listaExtrato(); };
  $('eBusca').oninput = upd; $('eConta').onchange = upd; $('eCat').onchange = upd;
  listaExtrato();
}
function listaExtrato(){
  const ctx = cfg.ctx, q = filtroE.busca.trim().toLowerCase();
  const ls = S.lancs.filter(l => l.data.slice(0, 7) === mesE && (naCtx(conta(l.conta), ctx) || naCtx(conta(l.destino), ctx))
    && (!filtroE.conta || l.conta === filtroE.conta || l.destino === filtroE.conta)
    && (!filtroE.categoria || l.categoria === filtroE.categoria)
    && (!q || `${l.descricao || ''} ${l.nota || ''}`.toLowerCase().includes(q)));
  const f = novoFluxo(); ls.forEach(l => somarFluxo(f, l, ctx));
  const ent = f.receitas + f.entradas, sai = f.despesas + f.saidas;
  let h = `<div class="tiles"><div class="tile"><div class="rot">Entradas</div><div class="val pos">${fmt(ent)}</div></div>
    <div class="tile"><div class="rot">Saídas</div><div class="val">${fmt(sai)}</div></div>
    <div class="tile"><div class="rot">Resultado</div><div class="val ${ent - sai < 0 ? 'neg' : ''}">${fmt(ent - sai)}</div></div></div>`;
  if (!ls.length) h += `<p class="vazio">Nenhum lançamento neste mês${q || filtroE.conta || filtroE.categoria ? ' com esses filtros' : ''}.</p>`;
  let dia = '';
  let grupo = [];
  const fecha = () => { if (grupo.length) h += `<p class="dia"><span>${diaExtenso(dia)}</span></p><ul class="lista">${grupo.join('')}</ul>`; grupo = []; };
  for (const l of ls) { if (l.data !== dia) { fecha(); dia = l.data; } grupo.push(linhaLanc(l, ctx)); }
  fecha();
  $('eLista').innerHTML = h;
}

// ---------- tab: Guardar ----------
let mesG = mesAtual();
function renderGuardar(){
  const m = mesG, f = fluxo('pessoal', m), r = renda(f), regra = cfg.regra;
  const alvoInv = Math.round(r * regra.investir / 100), falta = Math.max(0, alvoInv - f.investido);
  let h = (temEmpresa() ? `<p class="lbl" style="margin:0 0 8px">Seu dinheiro pessoal. A empresa entra aqui pelo que você retira dela.</p>` : '') + mesNav(m, x => { mesG = x; rerender(); });

  h += `<section class="painel"><div class="plbl">Para investir em ${MESES[+m.slice(5) - 1]} (${regra.investir}% da renda)</div>
    <div class="pval num">${fmt(alvoInv)}</div>
    <div class="meter" role="img" aria-label="Investido ${fmtPct(alvoInv ? f.investido / alvoInv * 100 : 0)} da meta"><i class="${falta || !alvoInv ? '' : 'ok'}" style="width:${Math.min(100, alvoInv ? Math.max(0, f.investido) / alvoInv * 100 : 0).toFixed(1)}%"></i></div>
    <div class="pstats dois"><div><span>Já investido</span><b class="num">${fmt(f.investido)}</b></div>
    <div><span>Falta</span><b class="num">${fmt(falta)}</b></div></div></section>`;

  if (!r) h += `<p class="dica">Lance o que entrou neste mês (salário, retiradas da empresa) para o app calcular quanto investir.</p>`;
  else {
    // what to do with the money still to invest
    if (falta > 0 && m === mesAtual()) {
      const plano = planoGuardar(falta);
      h += `<p class="sectionlabel">Sugestão para guardar agora</p><ul class="lista">${plano.map(p =>
        `<li><button class="it" type="button" data-act="${act(() => novoLanc({ tipo:'transferencia', valor:p.valor, conta:(contaPadrao('pessoal') || {}).id, destino:p.conta, descricao:'Guardar: ' + p.nome }))}">
          <span class="tx"><b>${esc(p.nome)}</b><small>${esc(p.motivo)}</small></span><span class="vl">${fmt(p.valor)}</span></button></li>`).join('')}</ul>
        <p class="lbl" style="margin:-4px 16px 12px">Toque para registrar a transferência. O app não move dinheiro no banco: faça a transferência lá também.</p>`;
    }
    // how the income was split
    const livre = Math.max(0, r - f.porGrupo.essencial - f.porGrupo.estilo - Math.max(0, f.investido));
    h += `<div class="card"><h2>Como a renda foi usada <span class="sub">${fmt(r)}</span></h2>
      ${barraPartes([
        { nome:'Essenciais', v:f.porGrupo.essencial, cor:'var(--s1)' },
        { nome:'Estilo de vida', v:f.porGrupo.estilo, cor:'var(--s2)' },
        { nome:'Investido', v:Math.max(0, f.investido), cor:'var(--s3)' },
        { nome:'Ainda livre', v:livre, cor:'var(--s-rest)', tinta:'var(--ink)' }
      ])}
      <table class="tabela"><thead><tr><th>Parte</th><th>Meta</th><th>Real</th></tr></thead><tbody>
      ${[['Essenciais', 'essencial', f.porGrupo.essencial], ['Estilo de vida', 'estilo', f.porGrupo.estilo], ['Investir', 'investir', f.investido]].map(([n, k, v]) => {
        const alvo = Math.round(r * regra[k] / 100);
        const ruim = k === 'investir' ? v < alvo : v > alvo;
        return `<tr><td>${n} <span class="lbl">${regra[k]}%</span></td><td>${fmt(alvo)}</td><td>${fmt(v)} <span class="lbl">${fmtPct(v / r * 100)}</span>${ruim && (k !== 'investir' || m < mesAtual()) ? ' ' + `<span class="estado" title="${k === 'investir' ? 'Abaixo da meta' : 'Acima da meta'}">${ICON.alerta}</span>` : ''}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="lbl" style="margin:8px 0 0">Regra ${regra.essencial}/${regra.estilo}/${regra.investir}. <a href="#" data-act="${act(() => abrirRegra())}">Mudar</a></p></div>`;
  }

  // emergency fund
  const rv = metaReserva();
  if (rv) {
    const ce = custoEssencial(), alvo = alvoMeta(rv), tem = progressoMeta(rv);
    const meses = ce.valor ? tem / ce.valor : 0;
    h += `<div class="card"><h2>Reserva de emergência</h2>
      <div class="linha2"><span class="hero" style="font-size:28px">${fmt(tem)}</span><span class="lbl">de ${fmt(alvo)}</span></div>
      <div class="meter" role="img" aria-label="${fmtPct(alvo ? tem / alvo * 100 : 0)} da reserva"><i class="${alvo && tem >= alvo ? 'ok' : ''}" style="width:${Math.min(100, alvo ? Math.max(0, tem) / alvo * 100 : 0).toFixed(1)}%"></i></div>
      <p class="lbl" style="margin:4px 0 0">${ce.valor ? `Cobre ${meses.toLocaleString('pt-BR', { maximumFractionDigits:1 })} de ${cfg.reservaMeses} meses do seu custo essencial (${fmt(ce.valor)}/mês, ${ce.base}).` : 'Lance seus gastos essenciais (ou cadastre as contas fixas) para o app calcular o tamanho da reserva.'}</p></div>`;
  }

  // goals
  const metas = S.metas.filter(x => x.tipo !== 'reserva');
  h += `<p class="sectionlabel">Metas</p>`;
  if (!metas.length) h += `<p class="dica">Crie uma meta (viagem, carro, troca de equipamento) e o app diz quanto guardar por mês para chegar lá.</p>`;
  for (const mt of metas) {
    const alvo = alvoMeta(mt), tem = progressoMeta(mt), mm = mensalMeta(mt);
    h += `<div class="card"><div class="linha2"><h2>${esc(mt.nome)}</h2><a href="#" data-act="${act(() => editarMeta(mt.id))}">Editar</a></div>
      <div class="linha2"><b class="num">${fmt(tem)}</b><span class="lbl">de ${fmt(alvo)}${mt.prazo ? ' até ' + nomeMes(mt.prazo) : ''}</span></div>
      <div class="meter" role="img" aria-label="${fmtPct(alvo ? tem / alvo * 100 : 0)} da meta"><i class="${alvo && tem >= alvo ? 'ok' : ''}" style="width:${Math.min(100, alvo ? Math.max(0, tem) / alvo * 100 : 0).toFixed(1)}%"></i></div>
      <div class="linha2"><span class="estado">${alvo && tem >= alvo ? ICON.ok + ' Meta alcançada' : mm ? `Guardar ${fmt(mm.porMes)} por mês${mm.falta ? ` · faltam ${fmt(mm.falta)} este mês` : ' · mês em dia'}` : 'Sem prazo definido'}</span>
      <button class="btn small" type="button" data-act="${act(() => novoLanc({ tipo:'transferencia', valor:mm ? mm.falta || null : null, conta:(contaPadrao('pessoal') || {}).id, destino:mt.conta, descricao:'Guardar: ' + mt.nome }))}">Guardar</button></div></div>`;
  }
  h += `<button class="btn full" type="button" data-act="${act(() => editarMeta(null))}">Nova meta</button>`;

  // savings rate over 12 months
  const meses = ultimosMeses(m, 12), fs = fluxos('pessoal', meses);
  const pts = meses.map(x => { const g = fs.get(x), rr = renda(g); return { rotulo:mesCurto(x), titulo:cap(nomeMes(x)), v: rr > 0 ? Math.round((rr - g.despesas) / rr * 1000) / 10 : null }; });
  const vals = pts.map(p => p.v).filter(v => v != null);
  h += `<div class="card"><h2>Quanto da renda sobrou <span class="sub">${vals.length ? 'média ' + fmtPct(vals.reduce((a, b) => a + b, 0) / vals.length) : ''}</span></h2>
    <div class="chart" id="gPoup"></div>
    <details class="tab"><summary>Ver tabela (R$)</summary><table class="tabela"><thead><tr><th>Mês</th><th>Renda</th><th>Despesas</th><th>Sobrou</th></tr></thead><tbody>
    ${meses.map((x, i) => { const g = fs.get(x); return renda(g) || g.despesas ? `<tr><td>${cap(mesCurto(x))}</td><td>${fmtN(renda(g))}</td><td>${fmtN(g.despesas)}</td><td>${fmtPct(pts[i].v, 1)}</td></tr>` : ''; }).join('')}
    </tbody></table></details></div>`;
  $('guardar').innerHTML = h;
  graficoLinha($('gPoup'), pts, { pct:true, nome:'Sobrou', eixo: v => v + '%', valor: v => fmtPct(v, 0) });
}

// ---------- tab: Relatórios ----------
let mesR = mesAtual();
function renderRelatorios(){
  const ctx = cfg.ctx, m = mesR, f = fluxo(ctx, m);
  const r = ctx === 'pessoal' ? renda(f) : f.receitas;
  let h = segCtx(ctx, mudarCtx) + mesNav(m, x => { mesR = x; rerender(); });
  const res = ctx === 'pessoal' ? r - f.despesas : f.receitas - f.despesas;
  h += `<div class="tiles"><div class="tile"><div class="rot">${ctx === 'pessoal' ? 'Renda' : 'Receitas'}</div><div class="val">${fmt(r)}</div></div>
    <div class="tile"><div class="rot">Despesas</div><div class="val">${fmt(f.despesas)}</div></div>
    <div class="tile"><div class="rot">${ctx === 'empresa' ? 'Lucro' : 'Sobra'}</div><div class="val ${res < 0 ? 'neg' : ''}">${fmt(res)}</div></div>
    ${ctx === 'pessoal' ? `<div class="tile"><div class="rot">Sobrou da renda</div><div class="val">${r > 0 ? fmtPct(res / r * 100) : '–'}</div></div>` : ''}
    ${ctx === 'empresa' ? `<div class="tile"><div class="rot">Retiradas</div><div class="val">${fmt(f.saidas)}</div></div>` : ''}</div>`;

  const fluxoRel = cartaoFluxo(ctx, m, f, 'gFluxoRel');
  h += fluxoRel.html;
  // spending by category
  const porCat = [...f.porCat.entries()].map(([id, v]) => ({ id, v, nome:(CATS.get(id) || {}).nome || 'Sem categoria' })).sort((a, b) => b.v - a.v);
  const top = porCat.slice(0, 7), resto = porCat.slice(7).reduce((a, x) => a + x.v, 0);
  if (resto) top.push({ id:'', v:resto, nome:'Outras' });
  h += `<div class="card"><h2>Gastos por categoria</h2>`;
  if (!porCat.length) h += `<p class="vazio">Sem despesas neste mês.</p>`;
  else h += `<div class="chart" id="gCat"></div><details class="tab"><summary>Ver tabela</summary><table class="tabela"><thead><tr><th>Categoria</th><th>Valor</th><th>%</th><th>Limite</th></tr></thead><tbody>
    ${porCat.map(x => { const lim = ctx === 'tudo' ? (cfg.orc['pessoal|' + x.id] || 0) + (cfg.orc['empresa|' + x.id] || 0) : cfg.orc[ctx + '|' + x.id]; return `<tr><td>${esc(x.nome)}</td><td>${fmt(x.v)}</td><td>${fmtPct(x.v / f.despesas * 100)}</td><td>${lim ? fmt(lim) : '–'}</td></tr>`; }).join('')}
    </tbody></table></details>`;
  h += `</div>`;

  // 12 months
  const meses = ultimosMeses(m, 12), fs = fluxos(ctx, meses);
  const series = [{ nome: ctx === 'pessoal' ? 'Renda' : 'Receitas', cor:'var(--s1)' }, { nome:'Despesas', cor:'var(--s2)' }];
  h += `<div class="card"><h2>Entradas e despesas, 12 meses <span class="sub">valores em R$</span></h2><div class="legenda">${series.map(s => `<span><i style="background:${s.cor}"></i>${s.nome}</span>`).join('')}</div>
    <div class="chart" id="gMeses"></div>
    <div class="rolar"><table class="tabela"><thead><tr><th>Mês</th><th>${series[0].nome}</th><th>Despesas</th><th>Resultado</th>${ctx === 'pessoal' ? '<th>Sobrou</th>' : ''}</tr></thead><tbody>
    ${meses.slice().reverse().filter(x => { const g = fs.get(x); return g.receitas || g.despesas || g.entradas || g.saidas; }).map(x => { const g = fs.get(x), rr = ctx === 'pessoal' ? renda(g) : g.receitas, rs = rr - g.despesas;
      return `<tr><td>${cap(mesCurto(x))}</td><td>${fmtN(rr)}</td><td>${fmtN(g.despesas)}</td><td class="${rs < 0 ? 'neg' : ''}">${fmtN(rs)}</td>${ctx === 'pessoal' ? `<td>${rr > 0 ? fmtPct(rs / rr * 100) : '–'}</td>` : ''}</tr>`; }).join('')}
    </tbody></table></div></div>`;

  // net worth
  const pat = patrimonio(ctx, meses);
  h += `<div class="card"><h2>Patrimônio <span class="sub">contas + investimentos − cartões</span></h2><div class="chart" id="gPat"></div>
    <details class="tab"><summary>Ver tabela</summary><table class="tabela"><thead><tr><th>Fim do mês</th><th>Patrimônio</th></tr></thead><tbody>
    ${meses.map((x, i) => `<tr><td>${cap(mesCurto(x))}</td><td>${fmt(pat[i])}</td></tr>`).join('')}</tbody></table></details></div>`;
  $('relatorios').innerHTML = h;

  graficoFluxo($('gFluxoRel'), fluxoRel.od);
  if (porCat.length) graficoBarras($('gCat'), top.map(x => ({ rotulo:x.nome, v:x.v, valorTxt:fmt(x.v), linhas:[['var(--s1)', fmtPct(x.v / f.despesas * 100) + ' das despesas', fmt(x.v)]] })));
  graficoColunas($('gMeses'), meses.map(x => { const g = fs.get(x); return { rotulo:mesCurto(x), titulo:cap(nomeMes(x)), vals:[ctx === 'pessoal' ? renda(g) : g.receitas, g.despesas] }; }), series);
  graficoLinha($('gPat'), meses.map((x, i) => ({ rotulo:mesCurto(x), titulo:'Fim de ' + nomeMes(x), v:pat[i] })), { nome:'Patrimônio', eixo:fmtEixo, valor:v => fmtEixo(v) });
}


// ---------- team and payroll (company) ----------
const equipeAtiva = () => (cfg.equipe || []).filter(f => f.ativo !== false);
const encargosDe = f => Math.round(f.salario * (f.encargos || 0) / 100);
const custoFunc = f => f.salario + (f.beneficios || 0) + encargosDe(f);
const pagoNoMes = (f, m) => S.lancs.find(l => l.func === f.id && l.folha === m && l.categoria === 'k-equipe');
const contaFolha = f => (conta(f.conta) && !conta(f.conta).arquivada ? f.conta : (contaPadrao('empresa') || {}).id);
function renderEquipe(){
  const fs = (cfg.equipe || []).slice().sort((a, b) => (a.ativo === false) - (b.ativo === false) || a.nome.localeCompare(b.nome));
  const at = equipeAtiva(), m = mesAtual();
  let h = `<p class="lbl" style="margin:0 0 8px">Cadastre quem trabalha na empresa. Todo mês o app lembra no Início e lança salário, benefícios e encargos de uma vez.</p>`;
  if (at.length) {
    const sal = at.reduce((a, f) => a + f.salario, 0), ben = at.reduce((a, f) => a + (f.beneficios || 0), 0), enc = at.reduce((a, f) => a + encargosDe(f), 0);
    const pend = at.filter(f => !pagoNoMes(f, m));
    h += `<div class="card"><div class="lbl">Custo da equipe por mês</div><div class="hero num">${fmt(sal + ben + enc)}</div>
      <div class="linha2"><span class="lbl">Salários</span><b class="num">${fmt(sal)}</b></div>
      <div class="linha2"><span class="lbl">Benefícios</span><b class="num">${fmt(ben)}</b></div>
      <div class="linha2"><span class="lbl">Encargos</span><b class="num">${fmt(enc)}</b></div>
      ${pend.length ? `<button class="btn primary full" type="button" data-act="${act(() => pagarTodos(pend, m))}">Pagar ${pend.length === at.length ? 'a folha' : 'os que faltam'} de ${MESES[+m.slice(5) - 1]} · ${fmt(pend.reduce((a, f) => a + custoFunc(f), 0))}</button>`
        : `<p class="estado" style="margin:10px 0 0">${ICON.ok} Folha de ${MESES[+m.slice(5) - 1]} paga</p>`}</div>`;
  }
  if (fs.length) h += `<p class="sectionlabel">Funcionários</p><ul class="lista">${fs.map(f => {
    const pg = pagoNoMes(f, m);
    const sub = f.ativo === false ? 'Desligado' : [f.cargo, pg ? `Pago em ${dataCurta(pg.data)}` : `Paga dia ${f.dia}`].filter(Boolean).join(' · ');
    return `<li><button class="it" type="button" data-act="${act(() => f.ativo === false || pg ? editarFuncionario(f.id) : pagarFunc(f, m))}">
      <span class="tx"><b>${esc(f.nome)}</b><small>${esc(sub)}</small></span><span class="vl">${fmt(custoFunc(f))}</span></button></li>`; }).join('')}</ul>
    <p class="lbl" style="margin:-6px 4px 12px">Toque em quem ainda não recebeu para pagar. Para mudar os dados, use Editar.</p>`;
  h += `<button class="btn full" type="button" data-act="${act(() => editarFuncionario(null))}">Novo funcionário</button>`;
  if (fs.length) h += `<button class="btn full" type="button" data-act="${act(escolherParaEditar)}">Editar funcionário</button>`;
  $('sub').innerHTML = h;
}
async function escolherParaEditar(){
  const fs = (cfg.equipe || []).slice().sort((a, b) => a.nome.localeCompare(b.nome));
  const id = await perguntar('Editar quem?', fs.map(f => ({ rotulo:f.nome, valor:f.id })).concat([{ rotulo:'Cancelar', valor:'' }]));
  if (id) editarFuncionario(id);
}
function editarFuncionario(id){
  const f = id ? (cfg.equipe || []).find(x => x.id === id) : null;
  const v = f ? Object.assign({}, f, { ativo: f.ativo === false ? 'nao' : 'sim' }) : { nome:'', cargo:'', salario:null, beneficios:null, encargos:8, dia:5, conta:(contaPadrao('empresa') || {}).id, ativo:'sim' };
  abrirForm({ titulo: f ? 'Editar funcionário' : 'Novo funcionário', valores:v,
    campos:[
      { id:'nome', rotulo:'Nome', tipo:'texto', obrigatorio:true, placeholder:'Ex.: Maria' },
      { id:'cargo', rotulo:'Função', tipo:'texto', placeholder:'Ex.: Secretária' },
      { id:'salario', rotulo:'Salário pago por mês', tipo:'valor', obrigatorio:true, positivo:true, grande:true, ajuda: () => 'O valor que sai da conta para o funcionário.' },
      { id:'beneficios', rotulo:'Benefícios por mês', tipo:'valor', bloco:1, ajuda: () => 'Vale-transporte, vale-refeição, plano de saúde. Deixe vazio se não paga.' },
      { id:'encargos', rotulo:'Encargos (% do salário)', tipo:'inteiro', min:0, max:100, bloco:1,
        ajuda: w => `FGTS é 8%. Empresa fora do Simples, ou do Anexo IV, também paga cerca de 20% de INSS: use 28. Confirme com o contador.${w.salario > 0 ? ` Dá ${fmt(Math.round(w.salario * (w.encargos || 0) / 100))} por mês.` : ''}` },
      { id:'dia', rotulo:'Dia do pagamento', tipo:'inteiro', min:1, max:31, obrigatorio:true, bloco:2, ajuda: () => 'A lei pede até o 5º dia útil do mês.' },
      { id:'conta', rotulo:'Sai da conta', tipo:'lista', bloco:2, opcoes: () => opcoesContas(c => c.ctx === 'empresa' && c.tipo !== 'cartao' && c.tipo !== 'investimento') },
      { id:'ativo', rotulo:'Situação', tipo:'lista', bloco:2, opcoes:[['sim', 'Trabalhando'], ['nao', 'Desligado']] }
    ],
    salvar: async w => {
      const rec = Object.assign({}, f || { id:novoId() }, { nome:w.nome.trim(), cargo:(w.cargo || '').trim(), salario:w.salario, beneficios:w.beneficios || 0,
        encargos:Math.min(100, Math.max(0, w.encargos || 0)), dia:Math.min(31, Math.max(1, w.dia || 5)), conta:w.conta, ativo:w.ativo !== 'nao' });
      cfg.equipe = (cfg.equipe || []).filter(x => x.id !== rec.id).concat([rec]);
      await salvarCfg(); return 'Funcionário salvo';
    },
    apagar: f ? async () => {
      if (S.lancs.some(l => l.func === f.id)) { await perguntar(`${f.nome} já tem pagamentos lançados. Para tirar da lista, mude a situação para Desligado.`, [{ rotulo:'Entendi', valor:true, tipo:'primary' }]); return false; }
      if (!await confirmar(`Apagar ${f.nome}?`)) return false;
      cfg.equipe = cfg.equipe.filter(x => x.id !== f.id); await salvarCfg(); toast('Apagado'); return true;
    } : null });
}
// the launches one payment makes: salary, benefits and charges, each in its own category
function lancsFolha(f, m, sal, ben, enc, data, contaId){
  const base = { tipo:'despesa', conta:contaId, destino:'', data, fatura:'', nota:'', fixa:'', grupo:'', parcela:0, parcelas:1, func:f.id, folha:m };
  const t = Date.now(), out = [];
  if (sal > 0) out.push(Object.assign({}, base, { id:novoId(), criado:t, valor:sal, categoria:'k-equipe', descricao:`Salário: ${f.nome}` }));
  if (ben > 0) out.push(Object.assign({}, base, { id:novoId(), criado:t + 1, valor:ben, categoria:CATS.has('k-beneficios') ? 'k-beneficios' : 'k-equipe', descricao:`Benefícios: ${f.nome}` }));
  if (enc > 0) out.push(Object.assign({}, base, { id:novoId(), criado:t + 2, valor:enc, categoria:CATS.has('k-encargos') ? 'k-encargos' : 'k-equipe', descricao:`Encargos: ${f.nome}` }));
  return out;
}
function pagarFunc(f, m){
  abrirForm({ titulo:`Pagar ${f.nome}`, valores:{ salario:f.salario, beneficios:f.beneficios || null, encargos:encargosDe(f) || null, data:hoje(), conta:contaFolha(f) },
    aviso:`Folha de ${MESES[+m.slice(5) - 1]}. Ajuste os valores se este mês foi diferente (horas extras, faltas, férias).`,
    campos:[
      { id:'salario', rotulo:'Salário', tipo:'valor', obrigatorio:true, positivo:true, grande:true },
      { id:'beneficios', rotulo:'Benefícios', tipo:'valor', bloco:1 },
      { id:'encargos', rotulo:'Encargos (FGTS e outros)', tipo:'valor', bloco:1, ajuda: () => 'Lançado agora para o custo do mês ficar certo, mesmo que a guia seja paga depois.' },
      { id:'data', rotulo:'Data', tipo:'data', obrigatorio:true, bloco:2 },
      { id:'conta', rotulo:'Sai da conta', tipo:'lista', bloco:2, opcoes: () => opcoesContas(c => c.ctx === 'empresa' && c.tipo !== 'cartao' && c.tipo !== 'investimento') }
    ],
    salvar: async w => {
      if (!conta(w.conta)) { toast('Escolha a conta.'); return false; }
      await gravar('lancs', lancsFolha(f, m, w.salario, w.beneficios || 0, w.encargos || 0, w.data, w.conta));
      return `${f.nome}: pagamento lançado`;
    } });
}
async function pagarTodos(fs, m){
  const total = fs.reduce((a, f) => a + custoFunc(f), 0);
  const ok = await perguntar(`Lançar a folha de ${MESES[+m.slice(5) - 1]} de ${fs.length} ${fs.length > 1 ? 'pessoas' : 'pessoa'}? Total ${fmt(total)}: salários, benefícios e encargos, com data de hoje.`,
    [{ rotulo:'Lançar folha', valor:true, tipo:'primary' }, { rotulo:'Cancelar', valor:false }]);
  if (!ok) return;
  await gravar('lancs', fs.flatMap(f => lancsFolha(f, m, f.salario, f.beneficios || 0, encargosDe(f), hoje(), contaFolha(f))));
  toast('Folha lançada'); rerender();
}


// ---------- first use: one short setup, then a help page ----------
function abrirBoasVindas(){
  const cp = conta('c-pessoal'), cc = conta('c-cartao');
  abrirForm({ titulo:'Boas-vindas', aviso:'Responda o que souber. Dá para mudar tudo depois em Ajustes.',
    valores:{ banco:'', saldo:null, dinheiro:null, reserva:null, invest:null, cartao:'sim', fechamento:(cc || {}).fechamento || 25, vencimento:(cc || {}).vencimento || 5, empresa:temEmpresa() && cfg.temEmpresa !== undefined ? 'sim' : 'nao', bancoEmp:'', saldoEmp:null },
    campos:[
      { id:'banco', rotulo:'Qual seu banco principal?', tipo:'texto', placeholder:'Ex.: Nubank, Itaú', mostrar: () => !!cp },
      { id:'saldo', rotulo:'Quanto tem nele hoje?', tipo:'valor', grande:true, mostrar: () => !!cp, ajuda: () => 'Olhe o saldo no app do banco. Pode ser negativo.' },
      { id:'dinheiro', rotulo:'Dinheiro na carteira', tipo:'valor', bloco:1 },
      { id:'reserva', rotulo:'Já tem uma reserva para emergências? Quanto?', tipo:'valor', bloco:1, ajuda: () => 'Dinheiro guardado para imprevistos. Deixe vazio se não tem.' },
      { id:'invest', rotulo:'Outros investimentos hoje', tipo:'valor', bloco:1 },
      { id:'cartao', rotulo:'Usa cartão de crédito?', tipo:'seg', verRotulo:true, bloco:2, opcoes:[['sim', 'Sim'], ['nao', 'Não']] },
      { id:'fechamento', rotulo:'Dia em que a fatura fecha', tipo:'inteiro', min:1, max:31, bloco:2, mostrar: v => v.cartao === 'sim', ajuda: () => 'Aparece no app do cartão. Compras depois desse dia vão para a fatura seguinte.' },
      { id:'vencimento', rotulo:'Dia do vencimento', tipo:'inteiro', min:1, max:31, bloco:2, mostrar: v => v.cartao === 'sim' },
      { id:'empresa', rotulo:'Tem empresa ou trabalha como PJ?', tipo:'seg', verRotulo:true, bloco:3, opcoes:[['sim', 'Sim'], ['nao', 'Não']],
        ajuda: v => v.empresa === 'sim' ? 'O app separa o dinheiro pessoal do da empresa e controla salários de funcionários.' : 'Fica tudo mais simples, só com o seu dinheiro.' },
      { id:'bancoEmp', rotulo:'Banco da empresa', tipo:'texto', bloco:3, placeholder:'Ex.: Inter PJ', mostrar: v => v.empresa === 'sim' },
      { id:'saldoEmp', rotulo:'Quanto a empresa tem hoje?', tipo:'valor', bloco:3, mostrar: v => v.empresa === 'sim' }
    ],
    salvar: async v => {
      const recs = [], mex = (id, o) => { const c = conta(id); if (c) recs.push(Object.assign({}, c, o)); };
      mex('c-pessoal', Object.assign({ saldoInicial:v.saldo || 0 }, v.banco && v.banco.trim() ? { nome:v.banco.trim() } : {}));
      mex('c-dinheiro', { saldoInicial:v.dinheiro || 0 });
      mex('c-reserva', { saldoInicial:v.reserva || 0 });
      mex('c-invest', { saldoInicial:v.invest || 0 });
      mex('c-cartao', v.cartao === 'sim' ? { arquivada:false, fechamento:Math.min(31, Math.max(1, v.fechamento || 25)), vencimento:Math.min(31, Math.max(1, v.vencimento || 5)) } : { arquivada:true });
      const emp = v.empresa === 'sim';
      mex('c-empresa', Object.assign({ arquivada:!emp, saldoInicial:emp ? (v.saldoEmp || 0) : 0 }, emp && v.bancoEmp && v.bancoEmp.trim() ? { nome:v.bancoEmp.trim() } : {}));
      mex('c-reserva-emp', { arquivada:!emp });
      await gravar('contas', recs);
      cfg.temEmpresa = emp; cfg.configurado = true; if (!emp) cfg.ctx = 'pessoal';
      await salvarCfg();
      depoisDeVoltar = () => perguntar('Pronto! Para lançar um gasto, toque em Falar e diga, por exemplo, “gastei 30 no mercado”. O app preenche e você confere. Dúvidas: Ajustes › Como usar.', [{ rotulo:'Começar', valor:true, tipo:'primary' }]);
      return true;
    } });
}
async function alternarEmpresa(){
  const liga = !temEmpresa();
  const ok = await perguntar(liga ? 'Usar a parte da empresa? Aparece a escolha Pessoal, Empresa e Tudo, e a equipe com salários.' : 'Esconder a parte da empresa? Nada é apagado: as contas da empresa só ficam arquivadas.',
    [{ rotulo: liga ? 'Usar empresa' : 'Esconder', valor:true, tipo:'primary' }, { rotulo:'Cancelar', valor:false }]);
  if (!ok) return;
  const usadas = new Set(S.lancs.flatMap(l => [l.conta, l.destino]));
  const recs = S.contas.filter(c => c.ctx === 'empresa' && (liga ? c.arquivada && ['c-empresa', 'c-reserva-emp'].includes(c.id) : !c.arquivada && !usadas.has(c.id)))
    .map(c => Object.assign({}, c, { arquivada:!liga }));
  if (recs.length) await gravar('contas', recs);
  cfg.temEmpresa = liga; if (!liga) cfg.ctx = 'pessoal';
  await salvarCfg(); rerender();
}
function renderAjuda(){
  const itens = [
    ['Gastou ou recebeu?', 'Toque em Falar e diga do seu jeito: “gastei 45 no mercado com o cartão”. O app preenche e você confere antes de salvar. Prefere escrever? Toque em Digitar.'],
    ['De onde saiu, para onde foi', 'Todo lançamento diz de qual conta o dinheiro saiu e para onde foi. No Início, o gráfico mostra o mês inteiro assim.'],
    ['Início', 'Quanto você tem hoje, quanto entrou e saiu no mês, contas a pagar e os últimos lançamentos.'],
    ['Guardar', 'Quanto investir do que entrou no mês e onde colocar: primeiro a reserva de emergência, depois as metas.'],
    ['Cartão de crédito', 'Lance a compra no cartão: o app já põe na fatura certa e divide as parcelas. Na hora de pagar, toque no cartão no Início.'],
    ['Relatórios', 'Gráficos e tabelas do mês: gastos por categoria, entradas e saídas do ano e a evolução do seu patrimônio.'],
    ['Errou alguma coisa?', 'Toque no lançamento para corrigir ou apagar.'],
    ['Seus dados', 'Ficam só neste celular. Faça um backup de vez em quando em Ajustes › Cópia de segurança e guarde o arquivo.']
  ].concat(temEmpresa() ? [['Empresa', 'Use Pessoal, Empresa e Tudo no topo para ver cada dinheiro. Pró-labore é uma transferência da empresa para a conta pessoal. Salários: Ajustes › Equipe e salários.']] : []);
  $('sub').innerHTML = itens.map(([t, d]) => `<div class="card"><h2>${esc(t)}</h2><p class="lbl" style="margin:0;font-size:16px;color:var(--ink)">${esc(d)}</p></div>`).join('');
}

// ---------- voice: understand a spoken launch and fill the form ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const NUMS = { zero:0, um:1, uma:1, dois:2, duas:2, tres:3, quatro:4, cinco:5, seis:6, sete:7, oito:8, nove:9, dez:10, onze:11, doze:12, treze:13,
  quatorze:14, catorze:14, quinze:15, dezesseis:16, dezessete:17, dezoito:18, dezenove:19, vinte:20, trinta:30, quarenta:40, cinquenta:50, sessenta:60,
  setenta:70, oitenta:80, noventa:90, cem:100, cento:100, duzentos:200, duzentas:200, trezentos:300, trezentas:300, quatrocentos:400, quatrocentas:400,
  quinhentos:500, quinhentas:500, seiscentos:600, seiscentas:600, setecentos:700, setecentas:700, oitocentos:800, oitocentas:800, novecentos:900, novecentas:900 };
const PAL_NUM = Object.keys(NUMS).sort((a, b) => b.length - a.length).join('|');
const RX_EXTENSO = new RegExp(`\\b(?:${PAL_NUM}|mil)(?:\\s+(?:e\\s+)?(?:${PAL_NUM}|mil))*\\b`, 'g');
function valorExtenso(s){
  let total = 0, atual = 0;
  for (const w of s.split(/\s+/)) { if (w === 'e') continue; if (w === 'mil') { total += (atual || 1) * 1000; atual = 0; } else atual += NUMS[w] || 0; }
  return total + atual;
}
// category hints: words people say -> category id of the starting set (used only if that category still exists)
const DICAS_CAT = [
  [/\b(mercado|supermercado|feira|padaria|acougue|hortifruti|atacad)/, 'k-mercado'],
  [/\b(uber|99|taxi|gasolina|combustivel|posto|estacionamento|pedagio|onibus|metro|oficina|ipva|seguro do carro)/, 'k-transporte'],
  [/\b(restaurante|almoco|jantar|janta|lanche|ifood|pizza|cafe|bar|hamburguer|delivery|sushi)/, 'k-restaurantes'],
  [/\b(farmacia|remedio|medico|exame|plano de saude|dentista|terapia|psicolog|academia)/, 'k-saude'],
  [/\b(aluguel|condominio|iptu|financiamento da casa|prestacao da casa)/, 'k-moradia'],
  [/\b(luz|agua|internet|energia|conta de gas|celular|telefone)/, 'k-casa'],
  [/\b(netflix|spotify|assinatura|streaming|amazon prime|youtube|icloud|chatgpt|claude)/, 'k-assinaturas'],
  [/\b(cinema|show|passeio|lazer|ingresso|festa|balada)/, 'k-lazer'],
  [/\b(roupa|camisa|camiseta|calca|blusa|vestido|sapato|tenis|loja|shopping|amazon|mercado livre|shopee|celular novo|eletronico|fone)/, 'k-compras'],
  [/\b(curso|livro|escola|faculdade|mensalidade|apostila|ingles)/, 'k-educacao'],
  [/\b(viagem|hotel|passagem|aereo|airbnb|pousada)/, 'k-viagens'],
  [/\b(presente)/, 'k-presentes'],
  [/\b(fgts|inss|ferias|13o|decimo terceiro|rescisao|encargo)/, 'k-encargos'],
  [/\b(vale.?transporte|vale.?refeicao|vale.?alimentacao|beneficio)/, 'k-beneficios'],
  [/\b(imposto|das\b|simples|iss\b|darf|irpj|csll|guia)/, 'k-impostos'],
  [/\b(contador|contabilidade)/, 'k-contador'],
  [/\b(freela|freelancer|prestador|autonomo|diarista|faxina|recibo)/, 'k-prestadores'],
  [/\b(funcionari|secretaria|recepcionista|auxiliar|salario|folha)/, 'k-equipe'],
  [/\b(equipamento|conserto|manutencao|computador|notebook|impressora|cadeira)/, 'k-equipamentos'],
  [/\b(congresso|curso|livro|jornada|simposio)/, 'k-cursos-emp'],
  [/\b(uber|99|taxi|gasolina|combustivel|estacionamento|pedagio)/, 'k-deslocamento'],
  [/\b(luz|agua|internet|energia|telefone)/, 'k-contas-emp'],
  [/\b(material|materiais|insumo|fornecedor|estoque)/, 'k-materiais'],
  [/\b(aluguel da sala|aluguel do consultorio|sala|consultorio)/, 'k-espaco'],
  [/\b(marketing|anuncio|trafego|instagram|propaganda|social media)/, 'k-marketing'],
  [/\b(sistema|software|prontuario|site|dominio)/, 'k-sistemas'],
  [/\b(tarifa|taxa do banco|taxa bancaria|anuidade)/, 'k-tarifas'],
  [/\b(salario|holerite|contracheque)/, 'k-salario'],
  [/\b(rendimento|juros|dividendo|cdb|tesouro)/, 'k-rendimentos'],
  [/\b(atendimento|consulta|cirurgia|procedimento|paciente|cliente|venda|faturamento|honorario|nota fiscal)/, 'k-faturamento']
];
const RX_EMPRESA = /\b(empresa|pj|cnpj|consultorio|clinica)\b/;
function interpretar(texto){
  const orig = texto.trim().replace(/\s+/g, ' ');
  const low = orig.toLowerCase();
  // same length as `low`, accents removed, so positions line up for cutting the description
  const n = low.split('').map(ch => ch.normalize('NFD')[0]).join('');
  const mask = new Array(n.length).fill(false);
  const tira = re => {
    const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m, achou = null;
    while ((m = r.exec(n))) { if (!m[0].length) { r.lastIndex++; continue; } for (let i = m.index; i < m.index + m[0].length; i++) mask[i] = true; achou = achou || m; }
    return achou;
  };
  const v = {};
  const tem = re => re.test(n);

  // instalments and date first, so their numbers are not taken for the amount
  const parc = tira(/\b(?:parcelad[oa]\s+)?(?:em\s+)?(\d{1,2})\s*(?:x|vezes|parcelas)\b/) ||
    (() => { const m = n.match(new RegExp(`\\b(?:em\\s+)?(${PAL_NUM})\\s+(?:vezes|parcelas)\\b`)); if (m) { tira(new RegExp(m[0].replace(/\s+/g, '\\s+'))); return [m[0], String(NUMS[m[1]])]; } return null; })();
  if (parc) v.parcelas = Math.min(48, +parc[1]);
  if (tira(/\banteontem\b/)) v.data = (() => { const d = new Date(); d.setDate(d.getDate() - 2); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  else if (tira(/\bontem\b/)) v.data = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  else { tira(/\bhoje\b/); const m = tira(/\bdia\s+(\d{1,2})\b/); if (m) { const d = +m[1], h = hoje(); let ym = h.slice(0, 7); if (d > +h.slice(8)) ym = addMes(ym, -1); v.data = diaNoMes(ym, d); } }

  // amount: digits (as speech recognition usually writes them) or numbers in words
  const n2 = n.replace(RX_EXTENSO, (m, off) => {
    const prox = (n.slice(off + m.length).trim().split(/\s/)[0]) || '';
    if (/^(um|uma)$/.test(m) && !/^(real|reais|mil|centavos)/.test(prox)) return m;
    const d = String(valorExtenso(m));
    return d.length <= m.length ? d + ' '.repeat(m.length - d.length) : m;
  });
  const rv = /(?:r\$\s*)?(\d[\d.]*(?:,\d{1,2})?)(\s*mil\b)?(\s*(?:reais|real|conto|contos|pila))?(?:\s*e\s*(\d{1,2})\s*centavos)?|\bmil(\s*(?:reais|real))?\b/g;
  let mv;
  while ((mv = rv.exec(n2))) {
    if (mask[mv.index]) continue;
    let c = mv[1] ? parseValor(mv[1].replace(/\.$/, '')) : 100000;
    if (isNaN(c)) continue;
    if (mv[2]) c *= 1000;
    if (mv[4]) c += +mv[4];
    v.valor = c;
    for (let i = mv.index; i < mv.index + mv[0].length; i++) mask[i] = true;
    break;
  }
  tira(/\br\$|\breais\b|\breal\b|\bcentavos\b/);

  // accounts said by name or by kind (card, cash, company...)
  const semAcento = t => t.toLowerCase().split('').map(ch => ch.normalize('NFD')[0]).join('');
  const fun = (cfg.equipe || []).find(f => semAcento(f.nome).split(/[^a-z0-9]+/).some(t => t.length >= 3 && new RegExp(`\\b${t}\\b`).test(n)));
  const ehEmpresa = tem(RX_EMPRESA) || !!fun;
  function acharConta(trecho, filtro){
    let melhor = null, nota = 0, achados = [];
    for (const c of ativas()) {
      if (filtro && !filtro(c)) continue;
      const nome = c.nome.toLowerCase().split('').map(ch => ch.normalize('NFD')[0]).join('');
      const toks = nome.split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !/^(conta|de|da|do|das|dos)$/.test(t));
      let s = 0; const hits = [];
      for (const t of toks) if (new RegExp(`\\b${t}\\b`).test(trecho)) { s += 2; hits.push(t); }
      if (c.tipo === 'cartao' && /\b(cartao|credito)\b/.test(trecho)) { s += 2; hits.push('cartao de credito', 'cartao', 'credito'); }
      if (c.tipo === 'carteira' && /\b(dinheiro|especie|carteira)\b/.test(trecho)) { s += 2; hits.push('dinheiro', 'especie', 'carteira'); }
      if (c.tipo === 'investimento' && /\b(investimento|reserva|poupanca|caixinha|aplicacao)/.test(trecho)) { s += 1; hits.push('investimentos', 'investimento', 'poupanca', 'caixinha', 'aplicacao'); }
      if (c.ctx === 'empresa' && RX_EMPRESA.test(trecho)) { s += 1; hits.push('empresa', 'pj', 'cnpj'); }
      if (c.tipo === 'corrente' && c.ctx === 'pessoal' && /\b(pix|debito|minha conta|conta pessoal)\b/.test(trecho)) { s += 1; hits.push('pix', 'debito', 'conta pessoal', 'minha conta'); }
      for (const m of S.metas) if (m.conta === c.id) {
        const mn = m.nome.toLowerCase().split('').map(ch => ch.normalize('NFD')[0]).join('');
        for (const t of mn.split(/[^a-z0-9]+/).filter(t => t.length >= 4)) if (new RegExp(`\\b${t}\\b`).test(trecho)) { s += 2; hits.push(t); }
      }
      if (s > nota) { nota = s; melhor = c; achados = hits; }
    }
    if (melhor) for (const t of achados) tira(new RegExp(`\\b(?:(?:no|na|do|da|de|com|pelo|pela|para|pra|pro|em)\\s+)?(?:o\\s+|a\\s+|meu\\s+|minha\\s+)?(?:conta\\s+)?${t.replace(/\s+/g, '\\s+')}\\b`));
    return melhor;
  }
  const naoCartao = c => c.tipo !== 'cartao' && c.tipo !== 'investimento';
  const ctxPadrao = ehEmpresa || cfg.ctx === 'empresa' ? 'empresa' : 'pessoal';

  if (tem(/\bfatura\b/) && tem(/\b(paguei|pagar|pagamento|quitei)\b/)) {
    v.tipo = 'transferencia';
    const dest = acharConta(n, c => c.tipo === 'cartao') || ativas().find(c => c.tipo === 'cartao');
    v.destino = dest && dest.id;
    v.conta = (acharConta(n, naoCartao) || contaPadrao(dest ? dest.ctx : 'pessoal') || {}).id;
    v.descricao = 'Pagamento da fatura';
    tira(/\b(paguei|pagar|pagamento|quitei)\b|\b(?:a\s+|da\s+)?fatura\b/);
  } else if (tem(/\bpro.?labore\b|\bretirada\b/) || (tem(/\b(tirei|retirei|saquei|transferi|passei|puxei)\b/) && ehEmpresa && !tem(/\b(para|pra|pro)\s+(a\s+)?empresa\b/))) {
    v.tipo = 'transferencia';
    v.conta = (acharConta(n, c => c.ctx === 'empresa' && naoCartao(c)) || contaPadrao('empresa') || {}).id;
    const corte = n.search(/\b(para|pra|pro)\b/);
    v.destino = ((corte >= 0 && acharConta(n.slice(corte), c => c.ctx === 'pessoal' && c.tipo !== 'cartao')) || contaPadrao('pessoal') || {}).id;
    v.descricao = tem(/\bpro.?labore\b/) ? 'Pró-labore' : 'Retirada da empresa';
    tira(/\bpro.?labore\b|\bretirada\b|\b(tirei|retirei|saquei|transferi|passei|puxei)\b/);
  } else if (tem(/\b(guardei|investi|apliquei|poupei|separei|reservei|coloquei)\b/)) {
    v.tipo = 'transferencia';
    const dest = acharConta(n, c => c.tipo === 'investimento');
    const plano = planoGuardar(v.valor || 1);
    v.destino = dest ? dest.id : (plano[0] || {}).conta;
    v.conta = (acharConta(n, naoCartao) || contaPadrao(dest ? dest.ctx : 'pessoal') || {}).id;
    const d = conta(v.destino); v.descricao = d ? 'Guardar: ' + d.nome : 'Guardar';
    tira(/\b(guardei|investi|apliquei|poupei|separei|reservei|coloquei)\b/);
  } else if (tem(/\b(transferi|passei|mandei|movi|enviei)\b/)) {
    v.tipo = 'transferencia';
    const corte = n.search(/\b(para|pra|pro)\b/);
    const antes = corte >= 0 ? n.slice(0, corte) : n, depois = corte >= 0 ? n.slice(corte) : '';
    const o = acharConta(antes, naoCartao), d = depois ? acharConta(depois, c => !o || c.id !== o.id) : null;
    v.conta = (o || contaPadrao(ctxPadrao) || {}).id; v.destino = d ? d.id : '';
    v.descricao = 'Transferência';
    tira(/\b(transferi|passei|mandei|movi|enviei)\b/);
  } else if (tem(/\b(recebi|entrou|entraram|ganhei|caiu|cairam|depositaram|pagaram|faturei|vendi|recebemos)\b/)) {
    v.tipo = 'receita';
    v.conta = (acharConta(n, naoCartao) || contaPadrao(ctxPadrao) || {}).id;
    tira(/\b(recebi|entrou|entraram|ganhei|caiu|cairam|depositaram|me pagaram|pagaram|faturei|vendi|recebemos)\b/);
  } else {
    v.tipo = 'despesa';
    v.conta = (acharConta(n, c => c.tipo !== 'investimento') || contaPadrao(ctxPadrao) || {}).id;
    tira(/\b(gastei|paguei|comprei|gastamos|pagamos|compramos|foi|foram|deu|custou|torrei)\b/);
  }

  // category: a hint word first, then any category whose name was said
  if (v.tipo !== 'transferencia') {
    const cx = (conta(v.conta) || {}).ctx;
    const validas = S.categorias.filter(k => k.tipo === v.tipo && (k.ctx === 'ambos' || k.ctx === cx));
    const ok = new Set(validas.map(k => k.id));
    for (const [re, id] of DICAS_CAT) if (ok.has(id) && re.test(n)) { v.categoria = id; break; }
    if (!v.categoria) for (const k of validas) {
      const kn = k.nome.toLowerCase().split('').map(ch => ch.normalize('NFD')[0]).join('');
      if (kn.split(/[^a-z0-9]+/).some(t => t.length >= 4 && new RegExp(`\\b${t}`).test(n))) { v.categoria = k.id; break; }
    }
  }

  if (fun && v.tipo === 'despesa' && !v.categoria) v.categoria = 'k-equipe';
  if (fun && v.tipo === 'despesa' && v.categoria === 'k-equipe') { v.func = fun.id; if (!v.valor) v.valor = fun.salario; v.descricao = `Salário: ${fun.nome}`; }

  // what is left becomes the description
  if (!v.descricao) {
    tira(/\b(eu|que|hoje|agora|reais?)\b/);
    const fonte = orig.length === low.length ? orig : low;
    let resto = fonte.split('').map((ch, i) => mask[i] ? ' ' : ch).join('').replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
    const borda = /^(no|na|nos|nas|em|com|de|do|da|dos|das|o|a|os|as|um|uma|pra|para|pro|e|pelo|pela|meu|minha|num|numa)\s+|\s+(no|na|nos|nas|em|com|de|do|da|dos|das|o|a|os|as|um|uma|pra|para|pro|e|pelo|pela|meu|minha)$/i;
    let antes;
    do { antes = resto; resto = resto.replace(borda, '').trim(); } while (resto !== antes);
    if (/^(no|na|em|com|de|do|da|o|a|um|uma|e)$/i.test(resto)) resto = '';
    v.descricao = resto ? cap(resto).slice(0, 60) : ((CATS.get(v.categoria) || {}).nome || '');
  }
  return v;
}

let reconhecedor = null;
// iPhone apps added to the Home Screen often get a speech engine that never answers: there, use the keyboard's dictation.
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const NA_TELA = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const usarMicApp = () => !!SR && !(IOS && NA_TELA) && localStorage.getItem('financas-voz') !== 'teclado';
function abrirVoz(){ abrir('sub', 'Falar um lançamento', renderVoz); }
function renderVoz(){
  const exemplos = ['Gastei 45 reais no mercado com o cartão', 'Recebi 3 mil de salário', 'Comprei um fone de 900 em 3 vezes no cartão',
    'Tirei 10 mil da empresa para a conta pessoal', 'Guardei 500 na reserva', 'Paguei 120 de luz ontem'].filter(e => temEmpresa() || !/empresa/.test(e));
  const mic = usarMicApp();
  $('sub').innerHTML = `<div class="micbox"><button class="mic" id="micBtn" type="button" aria-label="${mic ? 'Começar a ouvir' : 'Ditar pelo teclado'}">${ICON.mic}</button>
      <p class="lbl" id="micEstado" role="status">${mic ? 'Toque no microfone e fale' : 'Toque no microfone, depois no microfone do teclado, e fale'}</p></div>
    <div class="grupo"><label class="campo" for="vozTxt"><span>O que você disse</span><textarea id="vozTxt" enterkeyhint="done" placeholder="Ex.: gastei 45 no mercado com o cartão"></textarea></label></div>
    <button class="btn primary full" id="vozOk" type="button">Preencher lançamento</button>
    <p class="sectionlabel">Exemplos</p><ul class="lista">${exemplos.map(e => `<li><button class="it" type="button" data-act="${act(() => { $('vozTxt').value = e; })}"><span class="tx"><small>“${esc(e)}”</small></span></button></li>`).join('')}</ul>
    <p class="lbl">Você confere tudo antes de salvar. A fala é transcrita pelo reconhecimento de voz do aparelho.</p>`;
  $('vozOk').onclick = () => preencherPorVoz($('vozTxt').value);
  $('vozTxt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); preencherPorVoz($('vozTxt').value); } };
  $('micBtn').onclick = mic ? alternarMic : ditarTeclado;
}
function ditarTeclado(){
  const t = $('vozTxt'); t.focus();
  $('micEstado').textContent = 'Agora toque no microfone do teclado, fale e toque em Preencher lançamento.';
}
function preencherPorVoz(txt){
  if (reconhecedor) reconhecedor.parar(true);
  if (!txt.trim()) { toast('Fale ou digite o lançamento primeiro.'); return; }
  let v;
  try { v = interpretar(txt); } catch(e) { v = { tipo:'despesa', descricao:cap(txt.trim()).slice(0, 60) }; }
  const faltou = [v.valor ? '' : 'o valor', v.tipo === 'transferencia' && !v.destino ? 'para onde foi' : ''].filter(Boolean);
  novoLanc(v, `Você disse: “${txt.trim()}”. ${faltou.length ? `Não entendi ${faltou.join(' nem ')}: complete abaixo.` : 'Confira e salve.'}`);
}
function alternarMic(){
  if (reconhecedor) { reconhecedor.parar(false); return; }
  const btn = $('micBtn'), est = $('micEstado');
  let r;
  try { r = new SR(); } catch(e) { falhouMic('Não consegui ligar o microfone do app.'); return; }
  r.lang = 'pt-BR'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let texto = '', erro = '', ouviu = false, acabou = false, parando = false;
  const timers = [];
  const depois = (ms, fn) => timers.push(setTimeout(fn, ms));
  // runs once, whether the engine ends by itself, errors, or never answers
  const fim = () => {
    if (acabou) return;
    acabou = true; timers.forEach(clearTimeout); reconhecedor = null;
    document.removeEventListener('visibilitychange', aoSair);
    try { r.onresult = r.onerror = r.onend = r.onstart = r.onaudiostart = null; } catch(e) {}
    const b = $('micBtn'), e2 = $('micEstado');
    if (!b) return;
    b.classList.remove('on'); b.setAttribute('aria-label', 'Começar a ouvir');
    if (erro && erro !== 'aborted' && !texto) {
      if (erro === 'no-speech') { e2.textContent = 'Não ouvi nada. Toque e fale de novo.'; return; }
      falhouMic(erro === 'not-allowed' ? 'O microfone do app foi bloqueado.' : 'O microfone do app não respondeu.');
      return;
    }
    if (!ouviu && !texto && erro === 'travou') { falhouMic('O microfone do app não respondeu.'); return; }
    e2.textContent = texto ? 'Entendi. Preenchendo…' : 'Toque no microfone e fale';
    if (texto && !parando) setTimeout(() => { if ($('micBtn')) preencherPorVoz(texto); }, 400);
  };
  const forcar = motivo => { if (acabou) return; if (motivo) erro = erro || motivo; try { r.abort(); } catch(e) {} fim(); };
  const aoSair = () => { if (document.hidden) { parando = true; forcar(); } };
  r.onstart = r.onaudiostart = () => { ouviu = true; };
  r.onresult = e => { ouviu = true; texto = [...e.results].map(x => x[0].transcript).join(' ').trim(); const t = $('vozTxt'); if (t) t.value = texto; };
  r.onerror = e => { erro = e.error || 'erro'; };
  r.onend = fim;
  reconhecedor = {
    // sair = true when leaving the screen: drop what was heard without filling the form
    parar(sair){ if (sair) parando = true; try { r.stop(); } catch(e) {} depois(1500, () => forcar()); }
  };
  try { r.start(); } catch(e) { reconhecedor = null; falhouMic('Não consegui ligar o microfone do app.'); return; }
  document.addEventListener('visibilitychange', aoSair);
  depois(5000, () => { if (!ouviu) forcar('travou'); });     // engine never started
  depois(20000, () => { if (!acabou) reconhecedor && reconhecedor.parar(false); });  // cap on one phrase
  btn.classList.add('on'); btn.setAttribute('aria-label', 'Parar de ouvir');
  est.textContent = 'Ouvindo… toque de novo para parar';
}
// the app's own microphone failed: from now on use the keyboard's dictation, which always works on iPhone
function falhouMic(msg){
  localStorage.setItem('financas-voz', 'teclado');
  const b = $('micBtn'), e = $('micEstado');
  if (!b) return;
  b.setAttribute('aria-label', 'Ditar pelo teclado'); b.onclick = ditarTeclado;
  e.textContent = msg + ' Use o microfone do teclado: toque no campo abaixo e fale.';
  $('vozTxt').focus();
}

// ---------- where the money came from and where it went ----------
function origemDestino(ctx, f){
  const nomeCat = id => (CATS.get(id) || {}).nome || 'Sem categoria';
  const dobra = (itens, max, nomeResto) => { itens.sort((a, b) => b.v - a.v); if (itens.length <= max) return itens; const resto = itens.slice(max - 1).reduce((a, x) => a + x.v, 0); return itens.slice(0, max - 1).concat([{ nome:nomeResto, v:resto, cor:itens[max - 1].cor }]); };
  let origens = [...f.porCatR.entries()].map(([id, v]) => ({ nome:nomeCat(id), v, cor:'var(--s1)' }));
  if (f.entradas) origens.push({ nome: ctx === 'empresa' ? 'Aportes do pessoal' : 'Da empresa', v:f.entradas, cor:'var(--s1)' });
  if (f.investido < 0) origens.push({ nome:'Resgate de investimentos', v:-f.investido, cor:'var(--s1)' });
  let destinos = dobra([...f.porCat.entries()].map(([id, v]) => ({ nome:nomeCat(id), v, cor:'var(--s2)' })), 6, 'Outras despesas');
  if (f.investido > 0) destinos.push({ nome:'Investido', v:f.investido, cor:'var(--s3)' });
  if (f.saidas) destinos.push({ nome: ctx === 'empresa' ? 'Retiradas para o pessoal' : 'Para a empresa', v:f.saidas, cor:'var(--s1)' });
  origens = dobra(origens, 5, 'Outras fontes');
  const E = origens.reduce((a, x) => a + x.v, 0), S2 = destinos.reduce((a, x) => a + x.v, 0);
  if (E > S2) destinos.push({ nome:'Ficou nas contas', v:E - S2, cor:'var(--s-rest)' });
  else if (S2 > E) origens.push({ nome:'Saiu do saldo', v:S2 - E, cor:'var(--s-rest)' });
  return { origens, destinos, total:Math.max(E, S2) };
}
function graficoFluxo(el, od){
  const { origens, destinos, total } = od;
  if (!total) { el.innerHTML = '<p class="vazio">Sem movimento neste mês.</p>'; return; }
  const W = largura(el), T = 24, gap = 8, nmax = Math.max(origens.length, destinos.length);
  const H = Math.max(200, nmax * 46), k = (H - gap * (nmax - 1)) / total;
  const lab = Math.round(W * 0.31), nw = 8, xL = lab, xM = Math.round(W / 2 - nw / 2), xR = W - lab - nw;
  const empilha = nos => { const alt = nos.reduce((a, x) => a + x.v * k, 0) + gap * (nos.length - 1); let y = T + (H - alt) / 2; for (const x of nos) { x.h = Math.max(1, x.v * k); x.y = y; y += x.h + gap; } };
  empilha(origens); empilha(destinos);
  const mh = total * k, my = T + (H - mh) / 2;
  const banda = (x1, y1, h, x2, y2, cor) => { const c = (x1 + x2) / 2; return `<path d="M${x1},${y1}C${c},${y1} ${c},${y2} ${x2},${y2}V${y2 + h}C${c},${y2 + h} ${c},${y1 + h} ${x1},${y1 + h}Z" fill="${cor}" fill-opacity=".25"/>`; };
  let s = `<svg viewBox="0 0 ${W} ${H + T + 8}" width="${W}" height="${H + T + 8}">`;
  let ym = my; for (const x of origens) { s += banda(xL + nw, x.y, x.h, xM, ym, x.cor); ym += x.h; }
  ym = my; for (const x of destinos) { s += banda(xM + nw, ym, x.h, xR, x.y, x.cor); ym += x.h; }
  s += `<rect x="${xM}" y="${my}" width="${nw}" height="${mh}" rx="2" fill="var(--axis)"/><text x="${xM + nw / 2}" y="${my - 8}" text-anchor="middle" class="forte">${esc(fmt(total))}</text>`;
  // labels sit at their node's middle, pushed apart when they would touch
  const rotulos = (nos, x, ancora) => {
    const ys = nos.map(n => n.y + n.h / 2);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + 30);
    const excesso = ys.length ? ys[ys.length - 1] - (T + H - 10) : 0;
    if (excesso > 0) for (let i = ys.length - 1; i >= 0; i--) { ys[i] -= excesso; if (i && ys[i] - ys[i - 1] >= 30) break; }
    for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - 30);
    return nos.map((n, i) => {
      const nome = n.nome.length > 17 ? n.nome.slice(0, 16) + '…' : n.nome;
      return `<text x="${x}" y="${ys[i] - 2}" text-anchor="${ancora}" class="forte">${esc(nome)}</text><text x="${x}" y="${ys[i] + 12}" text-anchor="${ancora}">${esc(fmtEixo(n.v))}</text>`;
    }).join('');
  };
  for (const x of origens) s += `<rect x="${xL}" y="${x.y}" width="${nw}" height="${x.h}" rx="2" fill="${x.cor}"/>`;
  for (const x of destinos) s += `<rect x="${xR}" y="${x.y}" width="${nw}" height="${x.h}" rx="2" fill="${x.cor}"/>`;
  s += rotulos(origens, xL - 6, 'end') + rotulos(destinos, xR + nw + 6, 'start');
  const hit = (x, n, w, lado) => `<rect class="hit" x="${x}" y="${n.y - Math.max(0, (24 - n.h) / 2)}" width="${w}" height="${Math.max(24, n.h)}" ${tipAttr(n.nome, [[n.cor, (lado === 'o' ? 'veio daqui · ' : 'foi para cá · ') + fmtPct(n.v / total * 100), fmt(n.v)]])}/>`;
  for (const x of origens) s += hit(0, x, xL + nw, 'o');
  for (const x of destinos) s += hit(xR, x, W - xR, 'd');
  el.innerHTML = s + '</svg>';
}
function cartaoFluxo(ctx, m, f, id){
  const od = origemDestino(ctx, f);
  const linhas = (lista, total) => lista.map(x => `<tr><td><span class="chave" style="background:${x.cor}"></span>${esc(x.nome)}</td><td>${fmtN(x.v)}</td><td>${fmtPct(x.v / total * 100)}</td></tr>`).join('');
  return { od, html: `<div class="card"><h2>De onde veio, para onde foi <span class="sub">${MESES[+m.slice(5) - 1]}</span></h2>
    <div class="legenda"><span><i style="background:var(--s1)"></i>Entrou</span><span><i style="background:var(--s2)"></i>Gastos</span><span><i style="background:var(--s3)"></i>Investido</span><span><i style="background:var(--s-rest)"></i>Saldo</span></div>
    <div class="chart" id="${id}"></div>
    ${od.total ? `<details class="tab"><summary>Ver tabela (R$)</summary><table class="tabela"><thead><tr><th>Veio de</th><th>Valor</th><th>%</th></tr></thead><tbody>${linhas(od.origens, od.total)}</tbody></table>
    <table class="tabela" style="margin-top:12px"><thead><tr><th>Foi para</th><th>Valor</th><th>%</th></tr></thead><tbody>${linhas(od.destinos, od.total)}</tbody></table></details>` : ''}</div>` };
}

const RENDER = { inicio:renderInicio, extrato:renderExtrato, guardar:renderGuardar, relatorios:renderRelatorios };

// ---------- generic form ----------
// campo: { id, rotulo, tipo: texto|valor|data|mes|inteiro|lista|seg|nota, opcoes, obrigatorio, mostrar(v), ajuda(v), grande, bloco }
let FORM = null;
function abrirForm(spec){ abrir('form', spec.titulo, () => montarForm(spec)); }
function opcoesHtml(ops, val){
  return ops.map(o => o.grupo ? `<optgroup label="${esc(o.grupo)}">${opcoesHtml(o.itens, val)}</optgroup>`
    : `<option value="${esc(o[0])}"${String(o[0]) === String(val) ? ' selected' : ''}>${esc(o[1])}</option>`).join('');
}
const planas = ops => ops.flatMap(o => o.grupo ? o.itens : [o]);
function montarForm(spec){
  FORM = spec;
  const v = spec.valores, el = $('formEl');
  const blocos = new Map();
  for (const c of spec.campos) { const b = c.bloco || 0; if (!blocos.has(b)) blocos.set(b, []); blocos.get(b).push(c); }
  let h = '';
  for (const cs of blocos.values()) {
    h += '<div class="grupo">';
    for (const c of cs) {
      const id = 'f_' + c.id, val = v[c.id], req = c.obrigatorio ? ' required' : '';
      let inp;
      if (c.tipo === 'seg') {
        h += `<div class="campo" data-campo="${c.id}" role="radiogroup" aria-label="${esc(c.rotulo)}">${c.verRotulo ? `<span>${esc(c.rotulo)}</span>` : ''}<div class="seg">${c.opcoes.map(o =>
          `<label><input type="radio" name="${c.id}" value="${o[0]}"${o[0] === val ? ' checked' : ''}><span>${esc(o[1])}</span></label>`).join('')}</div><small class="ajuda" id="${id}_aj"></small></div>`;
        continue;
      }
      if (c.tipo === 'nota') inp = `<textarea id="${id}" name="${c.id}">${esc(val)}</textarea>`;
      else if (c.tipo === 'lista') inp = `<select id="${id}" name="${c.id}"${req}>${opcoesHtml(typeof c.opcoes === 'function' ? c.opcoes(v) : c.opcoes, val)}</select>`;
      else if (c.tipo === 'valor') inp = `<input id="${id}" name="${c.id}" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" class="${c.grande ? 'grande' : ''}" value="${esc(valorCampo(val))}"${req}>`;
      else {
        const t = { data:'date', mes:'month', inteiro:'number' }[c.tipo] || 'text';
        const extra = c.tipo === 'inteiro' ? ` inputmode="numeric" step="1" min="${c.min ?? ''}" max="${c.max ?? ''}"` : '';
        inp = `<input id="${id}" name="${c.id}" type="${t}"${extra} value="${esc(val ?? '')}" placeholder="${esc(c.placeholder || '')}"${req}>`;
      }
      h += `<label class="campo" for="${id}" data-campo="${c.id}"><span>${esc(c.rotulo)}</span>${inp}<small class="ajuda" id="${id}_aj"></small></label>`;
    }
    h += '</div>';
  }
  el.innerHTML = (spec.aviso ? `<p class="dica" role="status">${esc(spec.aviso)}</p>` : '') + h;
  $('delBtn').hidden = !spec.apagar;
  $('saveBtn').textContent = spec.botao || 'Salvar';
  el.oninput = el.onchange = () => atualizarForm();
  atualizarForm();
}
function lerForm(){
  const el = $('formEl'), out = Object.assign({}, FORM.valores);
  for (const c of FORM.campos) {
    const e = el.elements[c.id]; if (!e) continue;
    const raw = e.value;
    out[c.id] = c.tipo === 'valor' ? (raw.trim() === '' ? null : parseValor(raw)) : c.tipo === 'inteiro' ? (raw === '' ? null : parseInt(raw, 10)) : raw;
  }
  return out;
}
function atualizarForm(){
  const el = $('formEl');
  let v = lerForm();
  for (const c of FORM.campos) {
    if (c.tipo !== 'lista' || typeof c.opcoes !== 'function') continue;
    const ops = c.opcoes(v), sel = el.elements[c.id], chave = JSON.stringify(ops);
    if (sel.dataset.ops !== chave) {
      const atual = sel.value;
      sel.innerHTML = opcoesHtml(ops, planas(ops).some(o => String(o[0]) === atual) ? atual : '');
      sel.dataset.ops = chave;
    }
  }
  v = lerForm();
  if (FORM.aoMudar && FORM.aoMudar(v, el)) v = lerForm();
  for (const c of FORM.campos) {
    const w = el.querySelector(`[data-campo="${c.id}"]`);
    if (w) w.hidden = c.mostrar ? !c.mostrar(v) : false;
    if (c.rotuloDe && w) { const s = w.querySelector(':scope > span'); if (s) s.textContent = c.rotuloDe(v); }
    const aj = $('f_' + c.id + '_aj');
    if (aj) aj.textContent = c.ajuda ? (c.ajuda(v) || '') : '';
  }
}
$('formEl').onsubmit = async e => {
  e.preventDefault();
  const v = lerForm(), el = $('formEl');
  for (const c of FORM.campos) {
    const w = el.querySelector(`[data-campo="${c.id}"]`);
    if (w && w.hidden) continue;
    const x = v[c.id];
    const ruim = c.tipo === 'valor' ? (c.obrigatorio && (x == null || isNaN(x) || (c.positivo && x <= 0))) || (x != null && isNaN(x)) : c.obrigatorio && (x == null || String(x).trim() === '');
    if (ruim) { toast(c.faltou ? c.faltou(v) : c.tipo === 'valor' ? `Confira o valor em ${c.rotulo.toLowerCase()}.` : `Preencha ${c.rotulo.toLowerCase()}.`); const f = el.elements[c.id]; if (f && f.focus) f.focus(); return; }
  }
  const msg = await FORM.salvar(v);
  if (msg === false) return;
  toast(typeof msg === 'string' ? msg : 'Salvo');
  voltar();
};
$('delBtn').onclick = async () => { if (FORM.apagar && await FORM.apagar()) voltar(); };

// ---------- launches ----------
function opcoesContas(filtro){
  const grupos = [];
  for (const cx of ['pessoal', 'empresa']) {
    const ordem = { corrente:0, carteira:1, cartao:2, investimento:3 };
    const itens = ativas().filter(c => c.ctx === cx && (!filtro || filtro(c))).sort((x, y) => (ordem[x.tipo] ?? 9) - (ordem[y.tipo] ?? 9)).map(c => [c.id, c.nome]);
    if (itens.length) grupos.push({ grupo: temEmpresa() ? ROTULO_CTX[cx] : 'Suas contas', itens });
  }
  return grupos;
}
function camposLanc(novo){
  const ehCartao = v => (conta(v.conta) || {}).tipo === 'cartao';
  const destCartao = v => v.tipo === 'transferencia' && (conta(v.destino) || {}).tipo === 'cartao';
  return [
    { id:'tipo', rotulo:'O que aconteceu', tipo:'seg', opcoes:[['despesa', 'Gastei'], ['receita', 'Recebi'], ['transferencia', 'Transferi']],
      ajuda: v => v.tipo === 'transferencia' ? 'Dinheiro que mudou de conta: guardar, pagar a fatura, tirar da empresa.' : '' },
    { id:'valor', rotulo:'Valor', tipo:'valor', obrigatorio:true, positivo:true, grande:true,
      ajuda: v => novo && v.tipo === 'despesa' && ehCartao(v) && v.parcelas > 1 && v.valor > 0 ? `${v.parcelas}× de ${fmt(Math.floor(v.valor / v.parcelas))}` : '' },
    { id:'descricao', rotulo:'Descrição (opcional)', tipo:'texto', placeholder:'Ex.: Mercado do mês' },
    { id:'conta', rotulo:'Conta', tipo:'lista', bloco:1, rotuloDe: v => v.tipo === 'receita' ? 'Entrou em (conta)' : 'Saiu de (conta)',
      opcoes: v => opcoesContas(c => v.tipo !== 'transferencia' || c.tipo !== 'cartao') },
    { id:'destino', rotulo:'Foi para (conta)', tipo:'lista', bloco:1, mostrar: v => v.tipo === 'transferencia',
      opcoes: v => opcoesContas(c => c.id !== v.conta) },
    { id:'categoria', rotulo:'Categoria', tipo:'lista', bloco:1, obrigatorio:true, faltou: v => v.tipo === 'receita' ? 'Escolha de onde veio o dinheiro.' : 'Escolha para onde foi o dinheiro.', mostrar: v => v.tipo !== 'transferencia', rotuloDe: v => v.tipo === 'receita' ? 'Veio de (fonte)' : 'Foi para (categoria)',
      ajuda: v => { const f = funcDaOpcao(v.categoria); return f ? `Salário combinado: ${fmt(f.salario)}.${f.beneficios || encargosDe(f) ? ' Ao salvar, pergunto se lanço também benefícios e encargos.' : ''}` : descCat(CATS.get(v.categoria)); },
      opcoes: v => {
        const cx = (conta(v.conta) || {}).ctx;
        const cats = S.categorias.filter(k => k.tipo === (v.tipo === 'receita' ? 'receita' : 'despesa') && (k.ctx === 'ambos' || k.ctx === cx)).sort((a, b) => a.nome.localeCompare(b.nome)).map(k => [k.id, k.nome]);
        const eq = v.tipo === 'despesa' && cx === 'empresa' ? equipeAtiva().concat((cfg.equipe || []).filter(f => f.ativo === false && v.categoria === 'f:' + f.id)) : [];
        const escolha = ['', v.tipo === 'receita' ? 'Escolha de onde veio…' : 'Escolha para onde foi…'];
        return eq.length ? [escolha, { grupo:'Salário de funcionário', itens:eq.sort((a, b) => a.nome.localeCompare(b.nome)).map(f => ['f:' + f.id, f.nome]) }, { grupo:'Categorias', itens:cats }] : [escolha].concat(cats);
      } },
    { id:'data', rotulo:'Data', tipo:'data', bloco:1, obrigatorio:true,
      ajuda: v => ehCartao(v) && v.tipo !== 'transferencia' && /^\d{4}-\d{2}-\d{2}$/.test(v.data || '') ? (() => { const c = conta(v.conta), f = faturaDe(c, v.data); return `Entra na fatura de ${nomeMes(f)} (vence ${dataBr(diaNoMes(f, c.vencimento || 10))}).`; })() : '' },
    { id:'parcelas', rotulo:'Parcelas', tipo:'inteiro', min:1, max:48, bloco:1, mostrar: v => novo && v.tipo === 'despesa' && ehCartao(v),
      ajuda: () => 'Cada parcela cai numa fatura seguinte.' },
    { id:'fatura', rotulo:'Fatura paga', tipo:'lista', bloco:1, mostrar: destCartao,
      opcoes: v => { const c = conta(v.destino); if (!c || c.tipo !== 'cartao') return [['', '']]; const a = faturaDe(c, hoje()); return [-3, -2, -1, 0, 1].map(i => addMes(a, i)).map(f => [f, `${cap(nomeMes(f))} · falta ${fmt(Math.max(0, fatura(c, f).resta))}`]); } },
    { id:'nota', rotulo:'Nota', tipo:'nota', bloco:2 }
  ];
}
const funcDaOpcao = val => typeof val === 'string' && val.startsWith('f:') ? (cfg.equipe || []).find(f => f.id === val.slice(2)) : null;
function aoMudarLanc(v, el){
  const f = funcDaOpcao(v.categoria);
  if (!f) return false;
  let mudou = false;
  if (!el.elements.valor.value.trim()) { el.elements.valor.value = valorCampo(f.salario); mudou = true; }
  const d = el.elements.descricao;
  if (!d.value.trim() || /^Salário: /.test(d.value)) { if (d.value !== `Salário: ${f.nome}`) { d.value = `Salário: ${f.nome}`; mudou = true; } }
  return mudou;
}
function novoLanc(pre, aviso){
  const v = Object.assign({ tipo:'despesa', valor:null, descricao:'', conta:(contaPadrao(cfg.ctx === 'tudo' ? 'pessoal' : cfg.ctx) || {}).id, data:hoje(), parcelas:1, nota:'' }, pre);
  if (v.tipo === 'transferencia' && v.destino && (conta(v.destino) || {}).tipo === 'cartao' && !v.fatura) v.fatura = faturaAPagar(conta(v.destino));
  if (v.func) v.categoria = 'f:' + v.func;
  abrirForm({ titulo:'Novo lançamento', valores:v, aviso, campos:camposLanc(true), aoMudar:aoMudarLanc, salvar: v2 => salvarLanc(v2, null) });
}
function editarLanc(id){
  const l = S.lancs.find(x => x.id === id); if (!l) return;
  const val = Object.assign({}, l); if (l.func && l.categoria === 'k-equipe') val.categoria = 'f:' + l.func;
  abrirForm({ titulo:'Editar lançamento', valores:val, campos:camposLanc(false), aoMudar:aoMudarLanc, salvar: v => salvarLanc(v, l), apagar: () => apagarLanc(l) });
}
async function salvarLanc(v, antigo){
  const c = conta(v.conta);
  const fun = funcDaOpcao(v.categoria);
  if (fun) { v.func = fun.id; v.categoria = 'k-equipe'; v.folha = v.folha || (v.data || hoje()).slice(0, 7); if (!v.descricao) v.descricao = `Salário: ${fun.nome}`; }
  else if (v.categoria !== 'k-equipe') v.func = '';
  if (!c) { toast('Escolha a conta.'); return false; }
  if (v.tipo === 'transferencia') {
    if (!conta(v.destino) || v.destino === v.conta) { toast('Escolha a conta de destino.'); return false; }
    v.categoria = '';
    v.fatura = conta(v.destino).tipo === 'cartao' ? (v.fatura || faturaAPagar(conta(v.destino))) : '';
  } else {
    v.destino = '';
    v.fatura = c.tipo === 'cartao' ? faturaDe(c, v.data) : '';
  }
  if (!v.descricao) v.descricao = v.tipo === 'transferencia' ? '' : ((CATS.get(v.categoria) || {}).nome || '');
  const base = { id:v.id, tipo:v.tipo, valor:v.valor, descricao:v.descricao.trim(), conta:v.conta, destino:v.destino, categoria:v.categoria,
    data:v.data, fatura:v.fatura, nota:(v.nota || '').trim(), fixa:v.fixa || '', grupo:v.grupo || '', parcela:v.parcela || 0, parcelas:v.parcelas || 1 };
  if (v.func && v.categoria === 'k-equipe') { base.func = v.func; base.folha = v.folha || v.data.slice(0, 7); }
  else if (antigo && antigo.func) { base.func = ''; base.folha = ''; }
  if (antigo) {
    await gravar('lancs', [Object.assign({}, antigo, base, { alterado:Date.now() })]);
    return 'Salvo';
  }
  const n = v.tipo === 'despesa' && c.tipo === 'cartao' ? Math.max(1, Math.min(48, v.parcelas || 1)) : 1;
  const recs = [];
  if (n > 1) {
    const grupo = novoId(), parte = Math.floor(v.valor / n), sobra = v.valor - parte * n;
    for (let i = 0; i < n; i++) recs.push(Object.assign({}, base, { id:novoId(), criado:Date.now() + i, grupo, parcela:i + 1, parcelas:n,
      valor: parte + (i === 0 ? sobra : 0), data:addMesData(v.data, i), fatura:addMes(base.fatura, i), descricao:`${base.descricao} (${i + 1}/${n})` }));
  } else recs.push(Object.assign({}, base, { id:novoId(), criado:Date.now(), parcelas:1, parcela:0 }));
  await gravar('lancs', recs);
  if (fun && c.ctx === 'empresa') {
    const m = base.folha, ben = fun.beneficios || 0, enc = encargosDe(fun);
    const ja = S.lancs.some(l => l.func === fun.id && l.folha === m && l.categoria !== 'k-equipe');
    if ((ben || enc) && !ja && await perguntar(`Lançar também ${[ben ? `benefícios (${fmt(ben)})` : '', enc ? `encargos (${fmt(enc)})` : ''].filter(Boolean).join(' e ')} de ${fun.nome}?`,
      [{ rotulo:'Sim, lançar', valor:true, tipo:'primary' }, { rotulo:'Só o salário', valor:false }]))
      await gravar('lancs', lancsFolha(fun, m, 0, ben, enc, v.data, v.conta));
  }
  // income entering the personal side: suggest saving a share right away
  const entraPessoal = (v.tipo === 'receita' && c.ctx === 'pessoal') || (v.tipo === 'transferencia' && c.ctx !== 'pessoal' && conta(v.destino).ctx === 'pessoal');
  if (entraPessoal && cfg.regra.investir > 0) {
    const origem = v.tipo === 'receita' ? v.conta : v.destino;
    depoisDeVoltar = () => sugerirInvestir(v.valor, origem);
  }
  return n > 1 ? `${n} parcelas lançadas` : 'Lançado';
}
async function sugerirInvestir(valor, origem){
  const pct = cfg.regra.investir, q = Math.round(valor * pct / 100);
  const plano = planoGuardar(q);
  if (!plano.length) return;
  const destino = plano[0];
  const ok = await perguntar(`Entraram ${fmt(valor)}. Pela sua regra, separe ${fmt(q)} (${pct}%) para investir agora, antes de gastar. Sugestão: ${destino.nome}.`,
    [{ rotulo:'Agora não', valor:false }, { rotulo:'Guardar agora', valor:true, tipo:'primary' }]);
  if (ok) novoLanc({ tipo:'transferencia', valor:plano.length === 1 ? q : destino.valor, conta:origem, destino:destino.conta, descricao:'Guardar: ' + destino.nome });
}
async function apagarLanc(l){
  if (l.grupo && l.parcelas > 1) {
    const r = await perguntar('Esta compra é parcelada. O que apagar?', [{ rotulo:'Cancelar', valor:null }, { rotulo:'Só esta parcela', valor:'uma', tipo:'danger' }, { rotulo:'Todas as parcelas', valor:'todas', tipo:'danger' }]);
    if (!r) return false;
    await apagar('lancs', r === 'todas' ? S.lancs.filter(x => x.grupo === l.grupo).map(x => x.id) : [l.id]);
    toast('Apagado'); return true;
  }
  if (!await confirmar('Apagar este lançamento? Não dá para desfazer.')) return false;
  await apagar('lancs', [l.id]); toast('Apagado'); return true;
}
function lancarFixa(x){
  novoLanc({ tipo:x.tipo, valor:x.valor, descricao:x.descricao, conta:x.conta, categoria:x.categoria, data:diaNoMes(mesAtual(), x.dia), fixa:x.id });
}

// credit card statement
function abrirFatura(id, f){
  let atual = f;
  const render = () => {
    const c = conta(id); if (!c) return;
    const ft = fatura(c, atual);
    ACOES.clear();
    let h = mesNav(atual, x => { atual = x; render(); });
    h += `<div class="tiles"><div class="tile"><div class="rot">Total</div><div class="val">${fmt(ft.total)}</div></div>
      <div class="tile"><div class="rot">Pago</div><div class="val">${fmt(ft.pago)}</div></div>
      <div class="tile"><div class="rot">Falta pagar</div><div class="val">${fmt(Math.max(0, ft.resta))}</div></div></div>
      <p class="lbl" style="margin:0 0 12px">Vence ${dataBr(ft.venc)}. ${atual === faturaDe(c, hoje()) ? 'Fatura aberta: ainda recebe compras.' : atual < faturaDe(c, hoje()) ? 'Fatura fechada.' : 'Fatura futura (parcelas).'}${c.limite ? ` Limite disponível: ${fmt(c.limite + saldo(c))}.` : ''}</p>`;
    if (ft.resta > 0) h += `<button class="btn primary full" type="button" data-act="${act(() => novoLanc({ tipo:'transferencia', valor:ft.resta, conta:(contaPadrao(c.ctx) || {}).id, destino:c.id, fatura:atual, descricao:'Pagamento da fatura' }))}">Pagar fatura</button>`;
    h += ft.itens.length ? `<ul class="lista">${ft.itens.map(l => linhaLanc(l, 'tudo')).join('')}</ul>` : `<p class="vazio">Nada nesta fatura.</p>`;
    $('sub').innerHTML = h;
  };
  abrir('sub', conta(id).nome, render);
}

// ---------- settings ----------
function linhaAjuste(rotulo, sub, fn){
  return `<button class="linha" type="button" data-act="${act(fn)}"><span>${esc(rotulo)}</span><span class="sub">${esc(sub || '')}</span>${ICON.chev}</button>`;
}
function renderAjustes(){
  const r = cfg.regra;
  let h = `<div class="grupo">${linhaAjuste('Como usar o app', '', () => abrir('sub', 'Como usar', renderAjuda))}</div>
    <p class="sectionlabel">Dinheiro</p><div class="grupo">
    ${linhaAjuste('Contas e cartões', `${ativas().length}`, () => abrir('sub', 'Contas', renderContas))}
    ${linhaAjuste('Categorias', `${S.categorias.length}`, () => abrir('sub', 'Categorias', renderCategorias))}
    ${linhaAjuste('Orçamento do mês', '', () => abrir('sub', 'Orçamento', renderOrcamento))}
    ${linhaAjuste('Contas fixas', `${S.fixas.length}`, () => abrir('sub', 'Contas fixas', renderFixas))}</div>
    <p class="sectionlabel">Empresa</p><div class="grupo">
    ${linhaAjuste('Tenho empresa', temEmpresa() ? 'Sim' : 'Não', alternarEmpresa)}
    ${temEmpresa() ? linhaAjuste('Equipe e salários', `${equipeAtiva().length}`, () => abrir('sub', 'Equipe e salários', renderEquipe)) : ''}</div>
    <p class="sectionlabel">Guardar</p><div class="grupo">
    ${linhaAjuste('Divisão da renda', `${r.essencial}/${r.estilo}/${r.investir}`, abrirRegra)}</div>
    <p class="sectionlabel">Cópia de segurança</p><div class="grupo">
    ${linhaAjuste('Fazer backup agora', cfg.ultimoBackup ? 'Último: ' + new Date(cfg.ultimoBackup).toLocaleDateString('pt-BR') : 'Nenhum ainda', fazerBackup)}
    ${linhaAjuste('Restaurar de um backup', '', () => $('restoreFile').click())}</div>
    <p class="sectionlabel">Aparência</p><div class="grupo"><label class="linha" for="tema"><span>Tema</span>
      <select id="tema"><option value="">Automático</option><option value="light">Claro</option><option value="dark">Escuro</option></select></label></div>
    <p class="rodape">Versão ${APP_VERSION}<br>Os dados ficam só neste aparelho.</p>`;
  $('sub').innerHTML = h;
  $('tema').value = localStorage.getItem('financas-tema') || '';
  $('tema').onchange = e => { if (e.target.value) localStorage.setItem('financas-tema', e.target.value); else localStorage.removeItem('financas-tema'); aplicarTema(); };
}
function abrirRegra(){
  const r = cfg.regra;
  abrirForm({ titulo:'Divisão da renda', valores:{ essencial:r.essencial, estilo:r.estilo, investir:r.investir, meses:cfg.reservaMeses },
    campos:[
      { id:'investir', rotulo:'Investir (%)', tipo:'inteiro', min:0, max:100, obrigatorio:true, ajuda: v => `Separado assim que o dinheiro entra. Soma atual: ${(v.essencial || 0) + (v.estilo || 0) + (v.investir || 0)}%.` },
      { id:'essencial', rotulo:'Essenciais (%)', tipo:'inteiro', min:0, max:100, obrigatorio:true, ajuda: () => 'Moradia, mercado, contas, saúde, transporte.' },
      { id:'estilo', rotulo:'Estilo de vida (%)', tipo:'inteiro', min:0, max:100, obrigatorio:true, ajuda: () => 'Restaurantes, lazer, compras, viagens.' },
      { id:'meses', rotulo:'Reserva de emergência (meses de custo essencial)', tipo:'inteiro', min:1, max:24, obrigatorio:true, bloco:1,
        ajuda: () => 'Quem tem renda variável (autônomo, empresa) costuma usar de 6 a 12 meses.' }
    ],
    salvar: async v => {
      if (v.essencial + v.estilo + v.investir !== 100) { toast('As três partes precisam somar 100%.'); return false; }
      cfg.regra = { essencial:v.essencial, estilo:v.estilo, investir:v.investir }; cfg.reservaMeses = v.meses;
      await salvarCfg(); return 'Regra salva';
    } });
}

// accounts
function renderContas(){
  let h = '';
  for (const cx of ['pessoal', 'empresa']) {
    const cs = S.contas.filter(c => c.ctx === cx);
    h += `<p class="sectionlabel">${ROTULO_CTX[cx]}</p><ul class="lista">${cs.map(c => `<li><button class="it" type="button" data-act="${act(() => editarConta(c.id))}">
      <span class="tx"><b>${esc(c.nome)}${c.arquivada ? ' <span class="lbl">(arquivada)</span>' : ''}</b><small>${TIPOS_CONTA[c.tipo]}${c.tipo === 'cartao' ? ` · fecha dia ${c.fechamento}, vence dia ${c.vencimento}` : ''}</small></span>
      <span class="vl ${saldo(c) < 0 ? 'neg' : ''}">${fmt(saldo(c))}</span></button></li>`).join('')}</ul>`;
  }
  h += `<button class="btn full" type="button" data-act="${act(() => editarConta(null))}">Nova conta ou cartão</button>`;
  $('sub').innerHTML = h;
}
function editarConta(id){
  const c = id ? conta(id) : null;
  const v = c ? Object.assign({}, c, { arquivada: c.arquivada ? 'sim' : 'nao' }) : { nome:'', tipo:'corrente', ctx: cfg.ctx === 'empresa' ? 'empresa' : 'pessoal', saldoInicial:0, fechamento:25, vencimento:5, limite:null, arquivada:'nao' };
  if (c && c.tipo === 'cartao') v.saldoInicial = -(c.saldoInicial || 0);
  const cartao = x => x.tipo === 'cartao';
  abrirForm({ titulo: c ? 'Editar conta' : 'Nova conta', valores:v,
    campos:[
      { id:'nome', rotulo:'Nome', tipo:'texto', obrigatorio:true, placeholder:'Ex.: Nubank, Itaú da empresa' },
      { id:'tipo', rotulo:'Tipo', tipo:'lista', opcoes:Object.entries(TIPOS_CONTA) },
      { id:'ctx', rotulo:'De quem é', tipo:'seg', opcoes:[['pessoal', 'Pessoal'], ['empresa', 'Empresa']] },
      { id:'saldoInicial', rotulo:'Saldo inicial', tipo:'valor', bloco:1, rotuloDe: x => cartao(x) ? 'Já devia no cartão quando começou a usar o app' : 'Saldo quando começou a usar o app',
        ajuda: x => cartao(x) ? 'Deixe 0 se for lançar as compras da fatura atual aqui.' : 'Pode ser negativo (cheque especial).' },
      { id:'fechamento', rotulo:'Dia em que a fatura fecha', tipo:'inteiro', min:1, max:31, bloco:1, mostrar:cartao },
      { id:'vencimento', rotulo:'Dia do vencimento', tipo:'inteiro', min:1, max:31, bloco:1, mostrar:cartao },
      { id:'limite', rotulo:'Limite', tipo:'valor', bloco:1, mostrar:cartao },
      { id:'arquivada', rotulo:'Arquivada', tipo:'lista', bloco:2, opcoes:[['nao', 'Não'], ['sim', 'Sim, esconder dos lançamentos']], mostrar: () => !!c }
    ],
    salvar: async x => {
      const rec = Object.assign({}, c || { id:novoId() }, { nome:x.nome.trim(), tipo:x.tipo, ctx:x.ctx, saldoInicial: (x.saldoInicial || 0) * (x.tipo === 'cartao' ? -1 : 1),
        fechamento: x.tipo === 'cartao' ? Math.min(31, Math.max(1, x.fechamento || 1)) : undefined, vencimento: x.tipo === 'cartao' ? Math.min(31, Math.max(1, x.vencimento || 10)) : undefined,
        limite: x.tipo === 'cartao' ? (x.limite || 0) : undefined, arquivada: x.arquivada === 'sim' });
      await gravar('contas', [rec]); return 'Conta salva';
    },
    apagar: c ? async () => {
      const usada = S.lancs.some(l => l.conta === c.id || l.destino === c.id) || S.metas.some(m => m.conta === c.id) || S.fixas.some(f => f.conta === c.id);
      if (usada) { await perguntar('Essa conta tem lançamentos, metas ou contas fixas. Para não bagunçar o histórico, arquive em vez de apagar.', [{ rotulo:'Entendi', valor:true, tipo:'primary' }]); return false; }
      if (!await confirmar(`Apagar a conta "${c.nome}"?`)) return false;
      await apagar('contas', [c.id]); toast('Conta apagada'); return true;
    } : null });
}

// categories
function renderCategorias(){
  let h = '<p class="lbl" style="margin:0 0 8px">Toque numa categoria para mudar o nome ou o que entra nela.</p>';
  const grupos = [['Despesas pessoais', k => k.tipo === 'despesa' && k.ctx === 'pessoal'], ['Despesas da empresa', k => k.tipo === 'despesa' && k.ctx === 'empresa'],
    ['Despesas dos dois', k => k.tipo === 'despesa' && k.ctx === 'ambos'], ['Receitas', k => k.tipo === 'receita']];
  for (const [nome, filtro] of grupos) {
    const ks = S.categorias.filter(filtro).sort((a, b) => a.nome.localeCompare(b.nome));
    if (!ks.length) continue;
    h += `<p class="sectionlabel">${nome}</p><ul class="lista">${ks.map(k => `<li><button class="it" type="button" data-act="${act(() => editarCategoria(k.id))}">
      <span class="tx"><b>${esc(k.nome)}</b><small class="quebra">${esc(descCat(k) || (k.tipo === 'despesa' ? (k.grupo === 'estilo' ? 'Estilo de vida' : 'Essencial') : ROTULO_CTX[k.ctx]))}</small></span></button></li>`).join('')}</ul>`;
  }
  h += `<button class="btn full" type="button" data-act="${act(() => editarCategoria(null))}">Nova categoria</button>`;
  $('sub').innerHTML = h;
}
function editarCategoria(id){
  const k = id ? CATS.get(id) : null;
  abrirForm({ titulo: k ? 'Editar categoria' : 'Nova categoria', valores: k ? Object.assign({}, k, { desc:descCat(k) }) : { nome:'', desc:'', tipo:'despesa', ctx:'pessoal', grupo:'essencial' },
    campos:[
      { id:'nome', rotulo:'Nome', tipo:'texto', obrigatorio:true },
      { id:'desc', rotulo:'O que entra aqui', tipo:'texto', placeholder:'Ex.: luz, água e internet da sala', ajuda: () => 'Aparece embaixo da categoria quando você lança.' },
      { id:'tipo', rotulo:'Tipo', tipo:'seg', opcoes:[['despesa', 'Despesa'], ['receita', 'Receita']] },
      { id:'ctx', rotulo:'Usada em', tipo:'lista', opcoes:[['pessoal', 'Pessoal'], ['empresa', 'Empresa'], ['ambos', 'Pessoal e empresa']] },
      { id:'grupo', rotulo:'Na divisão da renda', tipo:'lista', mostrar: v => v.tipo === 'despesa', opcoes:[['essencial', 'Essencial'], ['estilo', 'Estilo de vida']],
        ajuda: () => 'Essencial é o que você não consegue cortar de um mês para o outro. Define o tamanho da reserva de emergência.' }
    ],
    salvar: async v => { await gravar('categorias', [Object.assign({}, k || { id:novoId() }, { nome:v.nome.trim(), desc:(v.desc || '').trim(), tipo:v.tipo, ctx:v.ctx, grupo:v.grupo || 'essencial' })]); return 'Categoria salva'; },
    apagar: k ? async () => {
      if (S.lancs.some(l => l.categoria === k.id) || S.fixas.some(f => f.categoria === k.id)) { await perguntar('Essa categoria já foi usada em lançamentos ou contas fixas, então fica. Você pode renomeá-la.', [{ rotulo:'Entendi', valor:true, tipo:'primary' }]); return false; }
      if (!await confirmar(`Apagar a categoria "${k.nome}"?`)) return false;
      await apagar('categorias', [k.id]); toast('Categoria apagada'); return true;
    } : null });
}

// budget
let ctxOrc = 'pessoal';
function renderOrcamento(){
  const m = mesAtual(), f = fluxo(ctxOrc, m);
  const ks = S.categorias.filter(k => k.tipo === 'despesa' && (k.ctx === ctxOrc || k.ctx === 'ambos')).sort((a, b) => a.nome.localeCompare(b.nome));
  // the last 3 months help to choose a realistic limit
  const ms = ultimosMeses(addMes(m, -1), 3), fs = fluxos(ctxOrc, ms);
  const media = id => Math.round(ms.reduce((a, x) => a + (fs.get(x).porCat.get(id) || 0), 0) / 3);
  let h = segCtx(ctxOrc, c => { ctxOrc = c; ACOES.clear(); renderOrcamento(); }, ['pessoal', 'empresa']);
  h += `<p class="lbl" style="margin:0 0 8px">Limite de gasto por mês em cada categoria. Deixe vazio para não acompanhar.</p><form id="orcForm"><div class="grupo">${ks.map(k => {
    const id = 'o_' + k.id, md = media(k.id), gm = f.porCat.get(k.id) || 0;
    return `<label class="campo" for="${id}"><span>${esc(k.nome)}</span><input id="${id}" name="${k.id}" type="text" inputmode="decimal" placeholder="Sem limite" value="${esc(valorCampo(cfg.orc[ctxOrc + '|' + k.id]))}">
      <small class="ajuda">Este mês: ${fmt(gm)}${md ? ` · média de 3 meses: ${fmt(md)}` : ''}</small></label>`;
  }).join('')}</div><button class="btn primary full" type="submit">Salvar orçamento</button></form>`;
  $('sub').innerHTML = h;
  $('orcForm').onsubmit = async e => {
    e.preventDefault();
    for (const k of ks) {
      const raw = e.target.elements[k.id].value.trim(), v = raw ? parseValor(raw) : 0;
      if (isNaN(v)) { toast(`Confira o valor de ${k.nome}.`); return; }
      if (v > 0) cfg.orc[ctxOrc + '|' + k.id] = v; else delete cfg.orc[ctxOrc + '|' + k.id];
    }
    await salvarCfg(); toast('Orçamento salvo'); voltar();
  };
}

// fixed bills
function renderFixas(){
  const fs = S.fixas.slice().sort((a, b) => a.dia - b.dia);
  let h = `<p class="lbl" style="margin:0 0 8px">Aluguel, escola, assinaturas, impostos: o que se repete todo mês. Elas aparecem no Início até você lançar.</p>`;
  h += fs.length ? `<ul class="lista">${fs.map(x => `<li><button class="it" type="button" data-act="${act(() => editarFixa(x.id))}">
    <span class="tx"><b>${esc(x.descricao)}${x.ativa === false ? ' <span class="lbl">(pausada)</span>' : ''}</b><small>Dia ${x.dia} · ${esc((conta(x.conta) || {}).nome || '')} · ${x.tipo === 'receita' ? 'Receita' : 'Despesa'}</small></span>
    <span class="vl">${fmt(x.valor)}</span></button></li>`).join('')}</ul>` : '';
  h += `<button class="btn full" type="button" data-act="${act(() => editarFixa(null))}">Nova conta fixa</button>`;
  $('sub').innerHTML = h;
}
function editarFixa(id){
  const x = id ? S.fixas.find(f => f.id === id) : null;
  const v = x ? Object.assign({}, x, { ativa: x.ativa === false ? 'nao' : 'sim' }) : { tipo:'despesa', descricao:'', valor:null, conta:(contaPadrao(cfg.ctx === 'empresa' ? 'empresa' : 'pessoal') || {}).id, categoria:'', dia:10, ativa:'sim' };
  abrirForm({ titulo: x ? 'Editar conta fixa' : 'Nova conta fixa', valores:v,
    campos:[
      { id:'tipo', rotulo:'Tipo', tipo:'seg', opcoes:[['despesa', 'Despesa'], ['receita', 'Receita']] },
      { id:'descricao', rotulo:'Descrição', tipo:'texto', obrigatorio:true, placeholder:'Ex.: Aluguel' },
      { id:'valor', rotulo:'Valor de costume', tipo:'valor', obrigatorio:true, positivo:true, ajuda: () => 'Na hora de lançar você ajusta se o valor mudou.' },
      { id:'dia', rotulo:'Dia do vencimento', tipo:'inteiro', min:1, max:31, obrigatorio:true, bloco:1 },
      { id:'conta', rotulo:'Conta', tipo:'lista', bloco:1, opcoes: () => opcoesContas() },
      { id:'categoria', rotulo:'Categoria', tipo:'lista', bloco:1,
        opcoes: w => { const cx = (conta(w.conta) || {}).ctx; return S.categorias.filter(k => k.tipo === w.tipo && (k.ctx === 'ambos' || k.ctx === cx)).map(k => [k.id, k.nome]); } },
      { id:'ativa', rotulo:'Situação', tipo:'lista', bloco:2, opcoes:[['sim', 'Ativa'], ['nao', 'Pausada']] }
    ],
    salvar: async w => {
      await gravar('fixas', [Object.assign({}, x || { id:novoId() }, { tipo:w.tipo, descricao:w.descricao.trim(), valor:w.valor, dia:Math.min(31, Math.max(1, w.dia || 1)), conta:w.conta, categoria:w.categoria, ativa:w.ativa !== 'nao' })]);
      return 'Conta fixa salva';
    },
    apagar: x ? async () => { if (!await confirmar(`Apagar a conta fixa "${x.descricao}"? O que já foi lançado continua no extrato.`)) return false; await apagar('fixas', [x.id]); toast('Apagada'); return true; } : null });
}

// goals
function editarMeta(id){
  const mt = id ? S.metas.find(x => x.id === id) : null;
  const reserva = mt && mt.tipo === 'reserva';
  const v = mt ? Object.assign({}, mt) : { nome:'', alvo:null, prazo:addMes(mesAtual(), 12), conta:'nova' };
  const contasInv = () => [['nova', 'Criar uma caixinha só para esta meta'], ...ativas().filter(c => c.ctx === 'pessoal' && c.tipo === 'investimento' && !S.metas.some(m => m.conta === c.id && m.id !== id)).map(c => [c.id, c.nome])];
  abrirForm({ titulo: mt ? 'Editar meta' : 'Nova meta', valores:v,
    campos:[
      { id:'nome', rotulo:'Nome', tipo:'texto', obrigatorio:true, placeholder:'Ex.: Viagem de férias' },
      { id:'alvo', rotulo: reserva ? 'Valor (vazio = calcular pelo custo essencial)' : 'Quanto quer juntar', tipo:'valor', obrigatorio:!reserva, positivo:true },
      { id:'prazo', rotulo:'Até quando', tipo:'mes', mostrar: () => !reserva },
      { id:'conta', rotulo:'Onde o dinheiro fica', tipo:'lista', bloco:1, opcoes:contasInv,
        ajuda: w => w.conta === 'nova' ? 'Uma conta de investimento com o nome da meta. O que você guardar nela conta para a meta.' : 'O saldo desta conta conta como o progresso da meta.' }
    ],
    salvar: async w => {
      let contaId = w.conta;
      if (contaId === 'nova') { contaId = novoId(); await Store.put('contas', [{ id:contaId, nome:w.nome.trim(), tipo:'investimento', ctx:'pessoal', saldoInicial:0 }]); }
      await gravar('metas', [Object.assign({}, mt || { id:novoId(), tipo:'meta' }, { nome:w.nome.trim(), alvo:w.alvo || null, prazo:reserva ? '' : (w.prazo || ''), conta:contaId })]);
      return 'Meta salva';
    },
    apagar: mt && !reserva ? async () => {
      if (!await confirmar(`Apagar a meta "${mt.nome}"? A conta e o dinheiro guardado nela continuam.`)) return false;
      await apagar('metas', [mt.id]); toast('Meta apagada'); return true;
    } : null });
}

// ---------- backup ----------
async function fazerBackup(){
  const dados = { app:DB_NAME, versao:APP_VERSION, feito:new Date().toISOString(), cfg };
  for (const s of STORES) dados[s] = S[s];
  const blob = new Blob([JSON.stringify(dados)], { type:'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `financas-backup-${hoje()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  cfg.ultimoBackup = Date.now(); await salvarCfg();
  toast('Backup pronto. Guarde o arquivo num lugar seguro.');
  rerender();
}
$('restoreFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== DB_NAME || !Array.isArray(d.lancs)) throw new Error('formato');
    if (!await confirmar(`Restaurar o backup de ${new Date(d.feito).toLocaleDateString('pt-BR')} (${d.lancs.length} lançamentos)? O que estiver igual no aparelho é trocado pela versão do backup; o resto fica.`, 'Restaurar')) return;
    for (const s of STORES) if (Array.isArray(d[s])) await Store.put(s, d[s].filter(r => r && r.id));
    if (d.cfg) { await Store.setKv('cfg', Object.assign({}, d.cfg, { ultimoBackup:Date.now() })); }
    await carregar(); toast('Backup restaurado'); rerender();
  } catch(err) {
    toast('Esse arquivo não é um backup deste app.');
  }
};
function aplicarTema(){
  const t = localStorage.getItem('financas-tema');
  if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
}

// ---------- start ----------
(async function(){
  aplicarTema();
  const ok = await Store.open();
  if (!(await Store.getKv('semeado'))) await semear();
  await carregar();
  await atualizarCategorias();
  irTab('inicio');
  if (!S.lancs.length && !cfg.configurado && !cfg.boasVindasVista) { cfg.boasVindasVista = true; await salvarCfg(); abrirBoasVindas(); }
  if (!ok) toast('Este navegador não deixa guardar dados. O que você fizer some ao fechar.');
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
})();
