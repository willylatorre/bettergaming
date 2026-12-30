import React from 'react';
import {lineDiff} from './diff.mjs';
export function TextDiff({before='',after=''}){
 const rows=lineDiff(before,after);
 return <div className="text-diff" aria-label="Proposed text diff">{rows.map((r,i)=><div className={'diff-line '+r.type} key={i}><span>{r.type==='add'?'+':r.type==='remove'?'-':' '}</span><code>{r.text||' '}</code></div>)}</div>;
}
