import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {EntityLink} from './entity-cards.jsx';

export function Markdown({children,allowEntities=false}){
 return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
  a:({node,...props})=>allowEntities&&/^#entity-[1-6]$/.test(props.href)
   ?<EntityLink id={props.href.slice(1)}>{props.children}</EntityLink>
   :<a {...props} target="_blank" rel="noopener noreferrer"/>,
  img:({node,alt})=>alt?<span>{alt}</span>:null,
  table:({node,...props})=><div className="markdown-table-wrap" tabIndex={0} role="region" aria-label="Data table"><table {...props}/></div>,
  th:({node,...props})=><th scope="col" {...props}/>
 }}>{children}</ReactMarkdown>;
}
