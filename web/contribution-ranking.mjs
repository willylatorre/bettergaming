export function reviewState(item){
 if(item.status==='changes_requested'&&item.revised)return 'revised';
 if(!['pending','review'].includes(item.status))return item.status;
 if(item.publication_status){
  if(item.publication_status==='synced')return 'done';
  if(['conflict','error'].includes(item.publication_status))return 'publication_failed';
  return 'publishing';
 }
 if(item.kind==='edit'&&item.current_revision!=null&&Number(item.current_revision)!==Number(item.base_revision))return 'stale';
 return item.status;
}
function matchesStatus(item,status){
 const state=reviewState(item);
 if(status==='all')return true;
 if(status==='active')return ['queued','running','failed','pending','review','publishing','publication_failed','stale','changes_requested'].includes(state);
 if(status==='pending')return ['pending','review'].includes(state);
 return state===status;
}
export function approvalRatio(item){
 const up=Number(item.upvotes)||0,down=Number(item.downvotes)||0,total=up+down;
 return total?up/total:null;
}
export function rankedContributions(items,{sort='ratio',status='pending',game='',kind='',search=''}={}){
 const needle=search.trim().toLowerCase();
 return items.filter(item=>matchesStatus(item,status)&&(!game||item.game_id===game)&&(!kind||item.kind===kind)&&(!needle||[item.summary,item.game_title,item.path,item.author].some(value=>String(value||'').toLowerCase().includes(needle)))).sort((a,b)=>{
  if(sort==='ratio'){
   const ar=approvalRatio(a),br=approvalRatio(b);
   if(ar!==br)return (br??-1)-(ar??-1);
   const count=x=>(Number(x.upvotes)||0)+(Number(x.downvotes)||0);
   if(count(a)!==count(b))return count(b)-count(a);
  }
  return (Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0)||String(a.id).localeCompare(String(b.id));
 });
}
