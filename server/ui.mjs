import { z } from 'zod';
const card=z.object({type:z.literal('card'),title:z.string().max(160),items:z.array(z.object({label:z.string().max(150),value:z.string().max(1000)})).max(12)});
const path=z.object({type:z.literal('progression'),title:z.string().max(160),rows:z.array(z.object({name:z.string().max(100),steps:z.array(z.string().max(150)).min(1).max(8)})).max(10)});
const checklist=z.object({type:z.literal('checklist'),title:z.string().max(160),items:z.array(z.string().max(200)).max(12)});
export const uiSchema=z.array(z.discriminatedUnion('type',[card,path,checklist])).max(5);
export function parseUi(text){try{return uiSchema.parse(JSON.parse(text));}catch{return [];}}
export const uiPrompt='Optionally end the response with a fenced bettergaming-ui JSON array. Use only: {"type":"card","title":"...","items":[{"label":"...","value":"..."}]}, {"type":"progression","title":"...","rows":[{"name":"...","steps":["..."]}]}, {"type":"checklist","title":"...","items":["..."]}. Do not invent data to fill cards.';
export function splitAnswer(text){const match=text.match(/\n?```bettergaming-ui\s*([\s\S]*?)```\s*$/); return match?{content:text.slice(0,match.index).trim(),ui:parseUi(match[1])}:{content:text,ui:[]};}
