// Nối giao diện khảo sát với Firebase: đăng nhập, lưu phiếu, lưu ảnh, tải file.
import { firebaseConfig } from './config.js';
const V = 'https://www.gstatic.com/firebasejs/10.14.1/';
const $ = i => document.getElementById(i);
const USERS = ['vhha', 'ngocpt6', 'lanhdao'], NAME = { lanhdao: 'Lãnh Đạo' }, mail = u => u + '.khaosat@example.com';
let signedIn, user = '', A, F, auth, fs, pick = '';
const ready = new Promise(ok => signedIn = ok);
const msg = t => { $('lgM').textContent = t; $('lgM').hidden = !t; };

/* ---- giao diện mà trang khảo sát gọi tới ---- */
const wrap = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
// Mất mạng: Firestore giữ lại và tự gửi khi có mạng, nên không chờ máy chủ.
const write = p => navigator.onLine ? p : (p.catch(() => {}), Promise.resolve());
const db = {
  doc: path => {
    const r = () => F.doc(fs, path);
    return {
      set: d => write(F.setDoc(r(), d)), update: d => write(F.updateDoc(r(), d)), delete: () => write(F.deleteDoc(r())),
      onSnapshot: (ok, no) => F.onSnapshot(r(), { includeMetadataChanges: true }, s => ok(wrap(s)), no)
    };
  },
  collection: path => ({
    onSnapshot: (ok, no) => F.onSnapshot(F.collection(fs, path), { includeMetadataChanges: true }, s => ok({ docs: s.docs.map(wrap), metadata: s.metadata }), no)
  })
};
const MAX = 700 * 1024; // một tài liệu Firestore chứa tối đa 1 MB
async function squeeze(blob) {
  const img = await createImageBitmap(blob);
  for (const [side, q] of [[1400, .75], [1100, .7], [900, .6], [700, .5]]) {
    const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    if (b && b.size <= MAX) return b;
  }
  throw { code: 'too_large' };
}
const assets = {
  async upload(blob, { type }) {
    if (type.startsWith('image/')) blob = await squeeze(blob);
    if (blob.size > MAX) throw { code: 'too_large' };
    const r = F.doc(F.collection(fs, 'files')), bytes = new Uint8Array(await blob.arrayBuffer());
    await write(F.setDoc(r, { type, by: user, at: Date.now(), data: F.Bytes.fromUint8Array(bytes) }));
    urls.set(r.id, Promise.resolve(URL.createObjectURL(new Blob([bytes], { type }))));
    return { id: r.id };
  },
  delete: id => write(F.deleteDoc(F.doc(fs, 'files/' + id)))
};
const downloads = {
  async save({ filename, data }) {
    const file = new File([data], filename, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') throw { code: 'declined' }; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
};
window.claude = { use: async n => { if (n === 'downloads') return downloads; await ready; return { db, assets }[n] ?? null; } };

/* ---- ảnh: đổi mã ảnh trong trang thành ảnh thật ---- */
const urls = new Map(), TAG = '#ks-file-';
const fileUrl = id => {
  if (!urls.has(id)) urls.set(id, ready.then(() => F.getDoc(F.doc(fs, 'files/' + id))).then(s => {
    if (!s.exists()) throw 0;
    const d = s.data(); return URL.createObjectURL(new Blob([d.data.toUint8Array()], { type: d.type }));
  }).catch(e => { urls.delete(id); throw e; }));
  return urls.get(id);
};
function fill(e) {
  const k = e.tagName === 'IMG' ? 'src' : 'href', v = e.getAttribute(k) || '';
  if (!v.startsWith(TAG)) return;
  if (k === 'src') e.removeAttribute('src');
  fileUrl(decodeURIComponent(v.slice(TAG.length))).then(u => e.setAttribute(k, u), () => {});
}
new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes') fill(m.target); for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('img,a')) fill(n); n.querySelectorAll('img,a').forEach(fill); } } })
  .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href'] });

/* ---- đăng nhập ---- */
// Link lần đầu: …/#moi=<mật khẩu tạm>. Đọc xong thì xóa khỏi thanh địa chỉ.
let temp = '';
if (location.hash.startsWith('#moi=')) {
  try { temp = decodeURIComponent(location.hash.slice(5)).trim(); } catch {}
  history.replaceState(null, '', location.pathname);
}
const ERR = { 'auth/invalid-credential': 'Mật khẩu chưa đúng.', 'auth/wrong-password': 'Mật khẩu chưa đúng.', 'auth/user-not-found': 'Tài khoản này chưa được tạo.', 'auth/too-many-requests': 'Nhập sai nhiều lần. Hãy đợi vài phút rồi thử lại.', 'auth/network-request-failed': 'Không có mạng. Hãy kiểm tra kết nối.', 'auth/weak-password': 'Mật khẩu này quá dễ đoán. Hãy chọn mật khẩu khác.' };
const bad = (a, b, old) => a.length < 8 ? 'Mật khẩu mới cần ít nhất 8 ký tự.' : a === old ? 'Mật khẩu mới phải khác mật khẩu cũ.' : a !== b ? 'Hai lần nhập chưa giống nhau.' : '';
function enter(n) {
  $('login').hidden = true; temp = '';
  user = n; try { localStorage.setItem('khaosat-nguoi', JSON.stringify(NAME[n] || n)); } catch {}
  dispatchEvent(new Event('ks-user')); signedIn();
}
// Lãnh Đạo chưa tự đặt mật khẩu (hồ sơ chưa có tên) thì phải đặt xong mới vào được.
function firstTime(n) {
  $('lgT').textContent = 'Tạo mật khẩu của bạn'; $('lgU').hidden = $('lgF').hidden = true; $('npF').hidden = false; $('npN').value = mail(n); msg('');
  $('npF').onsubmit = async e => {
    e.preventDefault(); const p = $('npA').value, m = bad(p, $('npB').value, temp); if (m) return msg(m);
    $('npS').disabled = true; $('npS').textContent = 'Đang lưu…'; msg('');
    try {
      await A.updatePassword(auth.currentUser, p); temp = p;
      await A.updateProfile(auth.currentUser, { displayName: NAME[n] || n });
      $('npF').reset(); enter(n);
    } catch (x) {
      if (x.code === 'auth/requires-recent-login') { await A.signOut(auth); $('npF').reset(); $('npF').hidden = true; $('lgU').hidden = false; $('lgT').textContent = 'Ai đang khảo sát?'; pick = n; tiles(); msg('Đã chờ quá lâu. Hãy mở lại link được gửi hoặc nhập lại mật khẩu tạm.'); }
      else msg(ERR[x.code] || 'Chưa lưu được mật khẩu. Hãy thử lại.');
    }
    $('npS').disabled = false; $('npS').textContent = 'Lưu và vào xem';
  };
}
function tiles() {
  $('lgU').innerHTML = USERS.map((u, i) => `<button type="button" data-u="${u}" aria-pressed="${u === pick}"><span class="${['', 'u1', 'u2'][i]}">${u[0].toUpperCase()}</span>${NAME[u] || u}${i === 2 ? '<br><small>Chỉ xem</small>' : ''}</button>`).join('');
  $('lgF').hidden = !pick; $('lgN').value = pick && mail(pick);
}
$('lgU').onclick = e => { const b = e.target.closest('button'); if (!b) return; pick = b.dataset.u; msg(''); tiles(); $('lgP').focus(); };
$('lgF').onsubmit = async e => {
  e.preventDefault(); const p = $('lgP').value; if (!p || !A) return;
  $('lgB').disabled = true; $('lgB').textContent = 'Đang đăng nhập…'; msg('');
  try { temp = p; await A.signInWithEmailAndPassword(auth, mail(pick), p); $('lgP').value = ''; }
  catch (x) {
    msg(ERR[x.code] || 'Chưa đăng nhập được. Hãy thử lại.');
  }
  $('lgB').disabled = false; $('lgB').textContent = 'Đăng nhập';
};
window.KS = {
  account() { if (!user) return; $('acN').textContent = 'Đang dùng: ' + (NAME[user] || user); $('acP').textContent = (user === 'lanhdao' ? 'Tài khoản này chỉ xem, không sửa được cửa hàng.' : 'Phiếu mới sẽ gắn tên tài khoản này.') + ' Đăng xuất sẽ xóa dữ liệu khách còn lưu trên máy.'; $('acM').hidden = true; $('acF').reset(); $('acF').hidden = true; $('acQ').hidden = $('acO').hidden = false; $('acU').value = mail(user); $('acD').showModal(); document.activeElement?.blur(); }
};
$('acX').onclick = () => $('acD').close();
$('acQ').onclick = () => { $('acF').hidden = false; $('acQ').hidden = $('acO').hidden = $('acM').hidden = true; $('acC').focus(); };
$('acF').onsubmit = async e => {
  e.preventDefault(); const say = t => { $('acM').textContent = t; $('acM').hidden = !t; }, old = $('acC').value, p = $('acA').value;
  const m = !old ? 'Hãy nhập mật khẩu đang dùng.' : bad(p, $('acB').value, old); if (m) return say(m);
  $('acS').disabled = true; $('acS').textContent = 'Đang lưu…'; say('');
  try {
    await A.reauthenticateWithCredential(auth.currentUser, A.EmailAuthProvider.credential(mail(user), old));
    await A.updatePassword(auth.currentUser, p);
    $('acF').reset(); $('acF').hidden = true; $('acQ').hidden = $('acO').hidden = false; say('Đã đổi mật khẩu. Máy khác đang dùng tài khoản này sẽ phải đăng nhập lại.');
  } catch (x) { say(/invalid-credential|wrong-password/.test(x.code) ? 'Mật khẩu đang dùng chưa đúng.' : ERR[x.code] || 'Chưa đổi được mật khẩu. Hãy thử lại.'); }
  $('acS').disabled = false; $('acS').textContent = 'Lưu mật khẩu mới';
};
$('acO').onclick = async () => {
  if (!navigator.onLine) { $('acM').textContent = 'Đang mất mạng. Hãy đợi có mạng để phiếu được gửi hết rồi đăng xuất.'; $('acM').hidden = false; return; }
  $('acO').disabled = true; $('acO').textContent = 'Đang gửi phiếu còn lại…';
  const sent = await Promise.race([F.waitForPendingWrites(fs).then(() => true), new Promise(r => setTimeout(r, 15000))]);
  if (!sent) { $('acO').disabled = false; $('acO').textContent = 'Đăng xuất, đổi người'; $('acM').textContent = 'Còn phiếu chưa gửi xong. Hãy thử lại sau.'; $('acM').hidden = false; return; }
  await A.signOut(auth);
  // xóa dữ liệu khách còn lưu trên máy
  try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch {}
  try { localStorage.removeItem('khaosat-nhap2'); localStorage.removeItem('khaosat-nguoi'); } catch {}
  location.reload();
};

(async () => {
  tiles();
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) return msg('Trang chưa được nối với kho dữ liệu. Hãy điền config.js.');
  try {
    const [app, a, f] = await Promise.all([import(V + 'firebase-app.js'), import(V + 'firebase-auth.js'), import(V + 'firebase-firestore.js')]);
    A = a; F = f; const x = app.initializeApp(firebaseConfig); auth = A.getAuth(x);
    fs = F.initializeFirestore(x, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch { return msg('Chưa tải được trang. Hãy kiểm tra mạng rồi mở lại.'); }
  let opened = false;
  A.onAuthStateChanged(auth, async u => {
    const n = USERS.find(k => mail(k) === u?.email);
    if (n) return n === 'lanhdao' && !u.displayName ? firstTime(n) : enter(n);
    $('login').hidden = false;
    if (opened || !temp) return; opened = true;
    $('lgU').hidden = true; msg('Đang mở link…');
    try { await A.signInWithEmailAndPassword(auth, mail('lanhdao'), temp); }
    catch (x) {
      temp = ''; $('lgU').hidden = false; pick = 'lanhdao'; tiles();
      msg(/invalid-credential|wrong-password|user-not-found/.test(x.code) ? 'Link này không đúng hoặc đã được dùng. Nếu đã đặt mật khẩu, hãy nhập mật khẩu đó.' : ERR[x.code] || 'Chưa mở được link. Hãy thử lại.');
    }
  });
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
