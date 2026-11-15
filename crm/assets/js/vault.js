/* 加密檔（.crmv）：'CRM1' | 迭代次數 u32 BE | salt 16 | iv 12 | AES-256-GCM( gzip(JSON) )
 * 標頭（前 36 bytes）當作 AAD，被改動就解不開。金鑰由密碼經 PBKDF2-SHA256 衍生，密碼只存在記憶體。
 * 只用瀏覽器內建的 Web Crypto／Compression Streams，不載入任何第三方程式。 */
const Vault = (() => {
  const MAGIC = [0x43, 0x52, 0x4d, 0x31], ITER = 600000, HEAD = 36;
  const enc = new TextEncoder(), dec = new TextDecoder();

  async function key(pw, salt, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function pipe(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }

  async function seal(obj, pw, iter = ITER) {
    if (!pw) throw new Error('請輸入密碼');
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const head = new Uint8Array(HEAD);
    head.set(MAGIC, 0); new DataView(head.buffer).setUint32(4, iter); head.set(salt, 8); head.set(iv, 24);
    const plain = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream('gzip'));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: head }, await key(pw, salt, iter), plain));
    const out = new Uint8Array(HEAD + ct.length); out.set(head, 0); out.set(ct, HEAD);
    return out;
  }

  async function open(buf, pw) {
    buf = new Uint8Array(buf);
    if (buf.length < HEAD + 16 || MAGIC.some((b, i) => buf[i] !== b)) throw new Error('不是有效的加密資料檔');
    const iter = new DataView(buf.buffer, buf.byteOffset).getUint32(4);
    if (iter < 100000 || iter > 5000000) throw new Error('檔案標頭異常');
    const head = buf.slice(0, HEAD);
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: head.slice(24, 36), additionalData: head },
        await key(pw, head.slice(8, 24), iter), buf.slice(HEAD));
    } catch (e) { throw new Error('密碼錯誤，或檔案已損毀'); }
    return JSON.parse(dec.decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip'))));
  }

  return { seal, open, ITER };
})();
