// Banco e login em memória, só para testes locais (FAKE_BACKEND=1). Não vai para produção.
const DOMINIO = '@minalba-belem.app';
const PERFIS = ['portaria', 'sesmt', 'industrial', 'comercial', 'logistica'];
export const emailDoPerfil = (p) => p + DOMINIO;
export const perfilDoEmail = (email) => {
  const e = String(email || '').toLowerCase();
  if (!e.endsWith(DOMINIO)) return '';
  const p = e.slice(0, -DOMINIO.length);
  return PERFIS.includes(p) ? p : '';
};
const senhas = Object.fromEntries(PERFIS.map((p) => [emailDoPerfil(p), p + '123']));
let user = null; const authSubs = [];
const emit = () => authSubs.forEach((f) => f(user));
export const entrarEmail = async (email, senha) => {
  if (senhas[email] !== senha) { const e = new Error('x'); e.code = 'auth/invalid-credential'; throw e; }
  user = { email }; emit();
};
export const sairConta = async () => { user = null; emit(); };
export const observarAuth = (fn) => { authSubs.push(fn); setTimeout(() => fn(user), 0); return () => {}; };
export const trocarSenha = async (atual, nova) => {
  if (senhas[user.email] !== atual) { const e = new Error('x'); e.code = 'auth/wrong-password'; throw e; }
  senhas[user.email] = nova;
};
const store = {}; const subs = [];
window.__store = store;
const snap = (id, v) => ({ id, exists: !!v, data: () => v });
const notify = () => subs.forEach((f) => f());
function mkDoc(path) {
  return {
    id: path.split('/').pop(), path,
    get: async () => snap(path.split('/').pop(), store[path]),
    set: async (d) => { store[path] = JSON.parse(JSON.stringify(d)); notify(); },
    update: async (d) => { store[path] = { ...store[path], ...d }; notify(); },
    delete: async () => { delete store[path]; notify(); },
  };
}
function mkQuery(path, parts) {
  const run = () => {
    let docs = Object.entries(store)
      .filter(([k]) => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/'))
      .map(([k, v]) => snap(k.split('/').pop(), v));
    parts.filter((p) => p.t === 'w').forEach((p) => {
      docs = docs.filter((d) => { const x = d.data()[p.f]; return p.o === '>=' ? x >= p.v : p.o === '<' ? x < p.v : x === p.v; });
    });
    const o = parts.find((p) => p.t === 'o');
    if (o) docs.sort((a, b) => (o.d === 'desc' ? -1 : 1) * (a.data()[o.f] - b.data()[o.f]));
    const l = parts.find((p) => p.t === 'l');
    return l ? docs.slice(0, l.n) : docs;
  };
  const q = {
    where: (f, o, v) => mkQuery(path, [...parts, { t: 'w', f, o, v }]),
    orderBy: (f, d) => mkQuery(path, [...parts, { t: 'o', f, d: d || 'asc' }]),
    limit: (n) => mkQuery(path, [...parts, { t: 'l', n }]),
    get: async () => ({ docs: run() }),
    onSnapshot: (next) => {
      let prev = new Set();
      const fire = () => {
        const docs = run();
        next({ docs, docChanges: () => { const ch = docs.filter((d) => !prev.has(d.id)).map((d) => ({ type: 'added', doc: d })); prev = new Set(docs.map((d) => d.id)); return ch; } });
      };
      subs.push(fire); fire(); return () => { const i = subs.indexOf(fire); if (i >= 0) subs.splice(i, 1); };
    },
    doc: (id) => mkDoc(path + '/' + (id || Math.random().toString(36).slice(2, 10))),
    add: async (d) => { const r = q.doc(); await r.set(d); return r; },
  };
  return q;
}
export const db = { doc: (p) => mkDoc(p), collection: (p) => mkQuery(p, []) };
