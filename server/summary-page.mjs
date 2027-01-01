// Only summary requests opt into pagination. Existing consumers retain their array response.
export function summaryPage(params){
 if(params.get('summary')!=='1'||!params.has('offset'))return null;
 const raw=params.get('offset'),search=(params.get('q')||'').trim();
 if(!/^\d{1,9}$/.test(raw)||search.length>200)throw Object.assign(Error('Invalid contribution page or search.'),{status:400});
 return {offset:Number(raw),search,newest:params.get('sort')==='newest'};
}

const size=50;
export async function fetchSummaryPage(sql,projection,values,page,order,columns){
 const args=[...values];
 let where='';
 if(page.search){
  args.push(page.search);
  where=' WHERE '+columns.map(name=>"strpos(lower(coalesce("+name+",'')),lower($"+args.length+"::text))>0").join(' OR ');
 }
 args.push(page.offset);
 const {rows}=await sql('SELECT * FROM ('+projection+') ranked'+where+' ORDER BY '+(page.newest?'created_at DESC,id':order)+' LIMIT '+(size+1)+' OFFSET $'+args.length,args);
 return {items:rows.slice(0,size),next:rows.length>size?page.offset+size:null};
}
