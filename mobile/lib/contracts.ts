export type Game = {id:string;title:string;genre:string;description:string;logo?:string;release_date:string|null;document_count?:number;in_library?:boolean};
export type DocumentSummary = {path:string;revision:number;license?:string|null;updated_at?:string};
export type GameDetail = {game:Game;documents:DocumentSummary[];hubs:{title:string;url:string}[];sources:{title:string;url:string;kind:string}[]};
export type Guide = DocumentSummary & {markdown:string};
export type Player = {email:string;username?:string;admin:boolean;mode:string};
export type Entitlement = {plan:string;status:string;active:boolean;messageLimit:number|null;messagesUsed:number;features:{chat:boolean;studio:boolean;transcription:boolean}};
export type Message = {id:string|number;role:'user'|'assistant';content:string};
export type GameState = {gameId:string;messages:Message[];progress:string};
export function apiOrigin(value?:string):string {
 const url=new URL(value||'https://bettergaming.dev');
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||url.protocol!=='https:')throw new Error('API origin must be an HTTPS origin without a path.');
 return url.origin;
}
export const gamePath=(id:string)=>'/api/community/games/'+encodeURIComponent(id);
export const playerGamePath=(id:string)=>'/api/games/'+encodeURIComponent(id);
export function chatAllowed(e:Entitlement|null):boolean {
 return !!e?.active&&e.features.chat&&(e.messageLimit===null||e.messagesUsed<e.messageLimit);
}
