import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
export const hashToken = token => createHash('sha256').update(token).digest('hex');
export function passwordHash(password) {
 const salt=randomBytes(16).toString('hex');
 return salt+':'+scryptSync(password,salt,64).toString('hex');
}
export function verifyPassword(password,stored) {
 try { const [salt,hash]=stored.split(':'); return timingSafeEqual(scryptSync(password,salt,64),Buffer.from(hash,'hex')); } catch { return false; }
}
