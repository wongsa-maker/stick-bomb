// ระบบบัญชี: เข้าด้วย Google เก็บเฉพาะ ID ชื่อเล่น สี และสถิติ (ไม่เก็บอีเมล)
import {initializeApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider, signInWithPopup, reauthenticateWithPopup, onAuthStateChanged, signOut, deleteUser, connectAuthEmulator, signInWithCredential} from 'firebase/auth';
import {getFirestore, connectFirestoreEmulator, doc, getDoc, writeBatch, updateDoc, increment, serverTimestamp} from 'firebase/firestore/lite';

const AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = () => [...crypto.getRandomValues(new Uint8Array(5))].map(b => AB[b % 32]).join('');

export function start(config, first, onChange, emu) {
  const app = initializeApp(config), auth = getAuth(app), db = getFirestore(app);
  if (emu) { connectAuthEmulator(auth, emu.auth, {disableWarnings: true}); connectFirestoreEmulator(db, 'localhost', emu.db); }
  const google = new GoogleAuthProvider();
  google.setCustomParameters({prompt: 'select_account'});
  let player = null;
  const mine = () => doc(db, 'players', auth.currentUser.uid);

  async function load(user) {
    const snap = await getDoc(doc(db, 'players', user.uid));
    if (snap.exists()) return snap.data();
    for (let i = 0; i < 5; i++) {
      const id = newId(), base = {id, ...first(), win: 0, loss: 0, botWin: 0, botLoss: 0};
      const batch = writeBatch(db);
      batch.set(doc(db, 'ids', id), {uid: user.uid});
      batch.set(doc(db, 'players', user.uid), {...base, created: serverTimestamp()});
      try { await batch.commit(); return base; }
      catch (e) { if (e.code !== 'permission-denied' || i === 4) throw e; } // ID ซ้ำ: สุ่มใหม่
    }
  }
  async function refresh(user) {
    if (!user) { player = null; onChange(null); return; }
    try { player = await load(user); onChange(player); }
    catch (e) { player = null; onChange(null, e.code || 'error'); }
  }
  onAuthStateChanged(auth, refresh);

  return {
    login: () => signInWithPopup(auth, google),
    logout: () => signOut(auth),
    retry: () => refresh(auth.currentUser),
    async save(name, color) { await updateDoc(mine(), {name, color}); player = {...player, name, color}; onChange(player); },
    async result(kind) { if (!player) return; await updateDoc(mine(), {[kind]: increment(1)}); player = {...player, [kind]: player[kind] + 1}; onChange(player); },
    async remove() {
      const user = auth.currentUser;
      if (Date.now() - Date.parse(user.metadata.lastSignInTime) > 240000) await reauthenticateWithPopup(user, google);
      const batch = writeBatch(db);
      batch.delete(doc(db, 'players', user.uid)); batch.delete(doc(db, 'ids', player.id));
      await batch.commit(); await deleteUser(user);
    },
    test: emu && {login: sub => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({sub, email: sub + '@example.com', email_verified: true}))), db, auth, fs: {doc, getDoc, writeBatch, updateDoc, serverTimestamp}},
  };
}
