export function googleProviderOptions(env=process.env){
 const clientId=env.GOOGLE_CLIENT_ID?.trim(),clientSecret=env.GOOGLE_CLIENT_SECRET?.trim();
 if(!clientId&&!clientSecret)return undefined;
 if(!clientId||!clientSecret)throw Error('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
 // Registration remains closed. Existing users explicitly link in Settings.
 return {clientId,clientSecret,disableSignUp:true};
}
export function identityForSession(session){
 const id=session?.user?.id;
 return typeof id==='string'&&id.length?id:null;
}
export function adminUsername(env=process.env){
 const username=env.ADMIN_USERNAME?.trim();
 if(!username)return null;
 if(!/^[a-zA-Z0-9._-]{1,64}$/.test(username))throw Error('ADMIN_USERNAME must contain only letters, numbers, dots, hyphens or underscores');
 return username;
}
export async function migratePlayerIdentity(query){
 await query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS auth_user_id text;
 ALTER TABLE players ADD COLUMN IF NOT EXISTS username text;
 CREATE UNIQUE INDEX IF NOT EXISTS players_auth_user_id_idx ON players(auth_user_id);
 UPDATE players p SET auth_user_id=u.id FROM "user" u
 WHERE p.auth_user_id IS NULL AND p.email=lower(u.email)
 AND (SELECT count(*) FROM "user" candidate WHERE lower(candidate.email)=p.email)=1
 AND NOT EXISTS(SELECT 1 FROM players bound WHERE bound.auth_user_id=u.id);`);
}
