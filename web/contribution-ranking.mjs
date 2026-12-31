export function approvalRatio(item){
 const up=Number(item.upvotes)||0,down=Number(item.downvotes)||0,total=up+down;
 return total?up/total:null;
}
export function rankedContributions(items,{sort='ratio',status='pending',game='',kind='',search=''}={}){
 const needle=search.trim().toLowerCase();
 return items.filter(item=>(status==='all'||(status==='active'?['queued','running','failed','pending','review'].includes(item.status):status==='pending'?['pending','review'].includes(item.status):item.status===status))&&(!game||item.game_id===game)&&(!kind||item.kind===kind)&&(!needle||[item.summary,item.game_title,item.path,item.author].some(value=>String(value||'').toLowerCase().includes(needle)))).sort((a,b)=>{
  if(sort==='ratio'){
   const ar=approvalRatio(a),br=approvalRatio(b);
   if(ar!==br)return (br??-1)-(ar??-1);
   const count=x=>(Number(x.upvotes)||0)+(Number(x.downvotes)||0);
   if(count(a)!==count(b))return count(b)-count(a);
  }
  return (Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0)||String(a.id).localeCompare(String(b.id));
 });
}
