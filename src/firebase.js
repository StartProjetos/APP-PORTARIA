// Conexão com o Firebase (Authentication + Firestore).
// A configuração vem do arquivo .env (veja .env.example). Ela não é segredo:
// quem protege os dados são as regras do Firestore (firestore.rules).
import { initializeApp } from 'firebase/app';
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider,
} from 'firebase/auth';
import {
  getFirestore, doc as fsDoc, collection as fsCol, getDoc, setDoc, updateDoc, deleteDoc,
  addDoc, query, orderBy as fsOrderBy, limit as fsLimit, where as fsWhere, onSnapshot, getDocs,
} from 'firebase/firestore';

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});
const auth = getAuth(app);
const fs = getFirestore(app);

// ---- Perfis: o "usuário" de cada perfil é um e-mail fixo (criado por você no Firebase).
const DOMINIO = '@minalba-belem.app';
const PERFIS = ['portaria', 'sesmt', 'industrial', 'comercial', 'logistica'];
export const emailDoPerfil = (p) => p + DOMINIO;
export const perfilDoEmail = (email) => {
  const e = String(email || '').toLowerCase();
  if (!e.endsWith(DOMINIO)) return '';
  const p = e.slice(0, -DOMINIO.length);
  return PERFIS.includes(p) ? p : '';
};
export const entrarEmail = (email, senha) => signInWithEmailAndPassword(auth, email, senha);
export const sairConta = () => signOut(auth);
export const observarAuth = (fn) => onAuthStateChanged(auth, fn);
export async function trocarSenha(atual, nova) {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, atual));
  await updatePassword(u, nova);
}

// ---- Camada fina sobre o Firestore (mantém a interface simples usada no app).
const snap = (s) => ({ id: s.id, exists: s.exists(), data: () => s.data() });
function mkDoc(ref) {
  return {
    id: ref.id,
    path: ref.path,
    get: async () => snap(await getDoc(ref)),
    set: (d) => setDoc(ref, d),
    update: (d) => updateDoc(ref, d),
    delete: () => deleteDoc(ref),
  };
}
function mkQuery(path, parts) {
  const build = () => query(fsCol(fs, path), ...parts);
  return {
    where: (f, o, v) => mkQuery(path, [...parts, fsWhere(f, o, v)]),
    orderBy: (f, d) => mkQuery(path, [...parts, fsOrderBy(f, d || 'asc')]),
    limit: (n) => mkQuery(path, [...parts, fsLimit(n)]),
    get: async () => ({ docs: (await getDocs(build())).docs.map(snap) }),
    onSnapshot: (next, err) =>
      onSnapshot(
        build(),
        (s) => next({
          docs: s.docs.map(snap),
          docChanges: () => s.docChanges().map((c) => ({ type: c.type, doc: snap(c.doc) })),
        }),
        err,
      ),
    doc: (id) => mkDoc(id ? fsDoc(fs, path, id) : fsDoc(fsCol(fs, path))),
    add: async (d) => mkDoc(await addDoc(fsCol(fs, path), d)),
  };
}
export const db = {
  doc: (p) => mkDoc(fsDoc(fs, p)),
  collection: (p) => mkQuery(p, []),
};
