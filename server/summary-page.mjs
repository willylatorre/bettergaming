// Only summary requests opt into pagination. Existing consumers retain their array response.
const activeStates=['queued','running','failed','pending','review','publishing','publication_failed','stale','changes_requested'];
const statuses=['all','active',...activeStates,'approved','done','rejected','withdrawn','revised'];
const kinds=['','edit','note','report','ingestion','game','source','hub'];
export function summaryPage(params){
 if(params.get('summary')!=='1'||!params.has('offset'))return null;
 const raw=params.get('offset'),search=(params.get('q')||'').trim(),status=params.get('status')||'all',kind=params.get('kind')||'';
 if(!/^\d{1,9}$/.test(raw)||search.length>200||!statuses.includes(status)||!kinds.includes(kind))throw Object.assign(Error('Invalid contribution page or filter.'),{status:400});
 return {offset:Number(raw),search,newest:params.get('sort')==='newest',status,kind};
}
export function summaryStates(status){
 if(!status||status==='all')return null;
 if(status==='active')return activeStates;
 if(status==='pending')return ['pending','review'];
 return [status];
}
// State precedence mirrors reviewState. Git-backed current revisions are hydrated separately.
export function summaryStateSql({publication=false,revised=false,revision=false}={}){
 return 'CASE '+(revised?"WHEN status='changes_requested' AND revised THEN 'revised' ":'')+
 "WHEN status NOT IN ('pending','review') THEN status "+
 (publication?"WHEN publication_status='synced' THEN 'done' WHEN publication_status IN ('conflict','error') THEN 'publication_failed' WHEN publication_status IS NOT NULL THEN 'publishing' ":'')+
 (revision?"WHEN kind='edit' AND current_revision IS NOT NULL AND current_revision<>base_revision THEN 'stale' ":'')+'ELSE status END';
}

const size=50;
export async function fetchSummaryPage(sql,projection,values,page,order,columns,{state,states=summaryStates(page.status),accept}={}){
 const args=[...values],predicates=[];
 if(page.search){
  args.push(page.search);
  predicates.push('('+columns.map(name=>"strpos(lower(coalesce("+name+",'')),lower($"+args.length+"::text))>0").join(' OR ')+')');
 }
 if(page.kind){args.push(page.kind);predicates.push('kind=$'+args.length);}
 if(state&&states){args.push(states);predicates.push('('+state+')=ANY($'+args.length+'::text[])');}
 const statement='SELECT * FROM ('+projection+') ranked'+(predicates.length?' WHERE '+predicates.join(' AND '):'')+' ORDER BY '+(page.newest?'created_at DESC,id':order)+' LIMIT '+(size+1)+' OFFSET $'+(args.length+1);
 if(!accept){
  const {rows}=await sql(statement,[...args,page.offset]);
  return {items:rows.slice(0,size),next:rows.length>size?page.offset+size:null};
 }
 // The Git index owns the live document revision. Bound sparse scans to a
 // few batches and continue from the exact raw offset on the next request.
 const items=[];let offset=page.offset;
 for(let batch=0;batch<4;batch++){
  const {rows}=await sql(statement,[...args,offset]);
  for(let i=0;i<Math.min(rows.length,size);i++){
   offset++;
   if(accept(rows[i]))items.push(rows[i]);
   if(items.length===size)return {items,next:i+1<rows.length?offset:null};
  }
  if(rows.length<=size)return {items,next:null};
 }
 return {items,next:offset};
}
