import { randomBytes, scryptSync, timingSafeEqual, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
export const hashToken = token => createHash('sha256').update(token).digest('hex');
export function passwordHash(password) {
 const salt=randomBytes(16).toString('hex');
 return salt+':'+scryptSync(password,salt,64).toString('hex');
}
export function verifyPassword(password,stored) {
 try { const [salt,hash]=stored.split(':'); return timingSafeEqual(scryptSync(password,salt,64),Buffer.from(hash,'hex')); } catch { return false; }
}
export function tokenEqual(a,b) { return typeof a==='string' && typeof b==='string' && !!b && timingSafeEqual(Buffer.from(hashToken(a)),Buffer.from(hashToken(b))); }
function secretKey() { const s=process.env.APP_SECRET; if(!s || s.length<32) throw Error('APP_SECRET must have at least 32 characters'); return createHash('sha256').update(s).digest(); }
export function encrypt(value) { const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',secretKey(),iv); const out=Buffer.concat([c.update(value,'utf8'),c.final()]); return [iv,c.getAuthTag(),out].map(x=>x.toString('base64')).join('.'); }
export function decrypt(value) { const [iv,tag,out]=value.split('.').map(x=>Buffer.from(x,'base64')); const d=createDecipheriv('aes-256-gcm',secretKey(),iv); d.setAuthTag(tag); return Buffer.concat([d.update(out),d.final()]).toString('utf8'); }
