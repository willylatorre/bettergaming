import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function Markdown({children}){
 return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
  a:({node,...props})=><a {...props} target="_blank" rel="noopener noreferrer"/>,
  img:({node,alt})=>alt?<span>{alt}</span>:null,
  table:({node,...props})=><div className="markdown-table-wrap" tabIndex={0} role="region" aria-label="Data table"><table {...props}/></div>,
  th:({node,...props})=><th scope="col" {...props}/>
 }}>{children}</ReactMarkdown>;
}
