// Call only with static, non-sensitive labels. Limit a recurring outage to
// one warning per category per minute rather than logging a provider/SQL error.
const lastWarning=new Map();
export function warnBackground(label){
 const now=Date.now(),last=lastWarning.get(label);
 if(last!==undefined&&now-last<60000)return;
 lastWarning.set(label,now);
 console.warn(label);
}
export function runBackground(label,task){
 return Promise.resolve().then(task).catch(()=>warnBackground(label));
}
