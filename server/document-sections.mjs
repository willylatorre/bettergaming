import {fromMarkdown} from 'mdast-util-from-markdown';

// Exact source slices (not generated summaries), bounded independently of document size.
export const SECTION_MAX_CHARS=2200;
const headingText=node=>node.value??(node.children||[]).map(headingText).join('');
function sourceUrls(markdown,limit){
 const urls=new Set();
 for(const match of markdown.matchAll(/https:\/\/[^\s<>"'`]+/gu)){
  try{
   const url=new URL(match[0].replace(/[.,;!?\])]+$/u,''));
   if(!url.username&&!url.password&&url.href.length<=500)urls.add(url.href);
  }catch{}
  if(urls.size>=limit)break;
 }
 return [...urls];
}
export function chunkMarkdown(markdown){
 const headings=fromMarkdown(markdown).children.filter(node=>node.type==='heading');
 const lineStarts=[0];
 for(let i=0;i<markdown.length;i++)if(markdown[i]==='\n')lineStarts.push(i+1);
 const lineAt=offset=>{
  let lo=0,hi=lineStarts.length;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(lineStarts[mid]<=offset)lo=mid;else hi=mid;}
  return lo+1;
 };
 const sections=[],document_sources=sourceUrls(markdown,6),trail=[];
 function append(start,end,heading){
  do{
   let cut=Math.min(end,start+SECTION_MAX_CHARS);
   if(cut<end){
    const window=markdown.slice(start,cut),floor=Math.floor(SECTION_MAX_CHARS*.6);
    for(const separator of ['\n\n','\n',' ']){
     const boundary=window.lastIndexOf(separator);
     if(boundary>=floor){cut=start+boundary+separator.length;break;}
    }
    // Never cut a surrogate pair in half.
    if(/[\uD800-\uDBFF]/u.test(markdown[cut-1]||''))cut--;
   }
   const body=markdown.slice(start,cut);
   if(body.trim()||!sections.length)sections.push({section_index:sections.length,heading,markdown:body,start_line:lineAt(start),end_line:lineAt(Math.max(start,cut-1)),section_sources:sourceUrls(body,4),document_sources});
   start=cut;
  }while(start<end);
 }
 let start=0,heading='';
 for(const node of headings){
  const offset=node.position.start.offset;
  if(offset>start)append(start,offset,heading);
  trail.length=node.depth-1;
  trail[node.depth-1]=headingText(node).trim().slice(0,200);
  heading=trail.filter(Boolean).join(' > ').slice(0,300);
  start=offset;
 }
 append(start,markdown.length,heading);
 return sections;
}

export async function replaceDocumentSections(sql,game,path,revision,markdown){
 const sections=chunkMarkdown(markdown);
 await sql('DELETE FROM document_sections WHERE game_id=$1 AND path=$2',[game,path]);
 await sql(`INSERT INTO document_sections(game_id,path,revision,section_index,heading,markdown,start_line,end_line,section_sources,document_sources)
 SELECT $1,$2,$3,c.section_index,c.heading,c.markdown,c.start_line,c.end_line,c.section_sources,c.document_sources
 FROM jsonb_to_recordset($4::jsonb) AS c(section_index int,heading text,markdown text,start_line int,end_line int,section_sources jsonb,document_sources jsonb)`,
 [game,path,revision,JSON.stringify(sections)]);
}
