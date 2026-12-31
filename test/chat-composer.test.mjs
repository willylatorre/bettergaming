import test from 'node:test';
import assert from 'node:assert/strict';
import {imageDataType,MAX_IMAGE_DATA_LENGTH,visionContent} from '../shared/chat-images.mjs';
import {collectActivity,researchTopic} from '../shared/chat-activity.mjs';
import {toChatMessages} from '../web/workspace.mjs';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=';
test('vision payload uses the Responses API format and rejects arbitrary URLs or MIME types',()=>{
 assert.equal(imageDataType(png),'image/png');
 assert.equal(imageDataType('https://example.com/image.png'),null);
 assert.equal(imageDataType(png.replace('image/png','image/svg+xml')),null);
 assert.equal(imageDataType(png.replace('image/png','image/jpeg')),null);
 assert.equal(imageDataType('data:image/webp;base64,AAAAAAAAAAAAAAAA'),null);
 assert.equal(imageDataType(png+'A'.repeat(MAX_IMAGE_DATA_LENGTH)),null);
 assert.equal(visionContent('question'),'question');
 assert.deepEqual(visionContent('question',[png]),[{type:'input_text',text:'question'},{type:'input_image',imageUrl:png,detail:'auto'}]);
});
test('activity records only real, bounded tool starts and redacted completion metadata',()=>{
 const steps=[];
 collectActivity(steps,{type:'tool-start',id:'1',name:'search_knowledge',topic:researchTopic('best builds for Rain'),query:'private query'});
 collectActivity(steps,{type:'tool-start',id:'1',name:'search_knowledge'});
 collectActivity(steps,{type:'tool-start',id:'2',name:'unknown'});
 collectActivity(steps,{type:'tool-end',id:'1',ok:true,count:3,output:'private output'});
 assert.deepEqual(steps,[{id:'1',name:'search_knowledge',input:{topic:'builds'},state:'done',count:3}]);
 collectActivity(steps,{type:'tool-start',id:'3',name:'search_live',kind:'video',topic:'private value'});
 collectActivity(steps,{type:'tool-end',id:'3',ok:false,error:'private error'});
 assert.deepEqual(steps[1],{id:'3',name:'search_live',input:{kind:'video'},state:'error'});
});
test('rehydration retains attachment counts and research without embedding image bytes',()=>{
 const activity=[{id:'1',name:'read_document',state:'done',input:{}}];
 const rows=toChatMessages([{id:'1',role:'user',content:'Help',image_count:2},{id:'2',role:'assistant',content:'Answer',activity}]);
 assert.deepEqual(rows[0].parts[1],{type:'data-attachments',data:{count:2}});
 assert.deepEqual(rows[1].parts[1],{type:'data-activity',data:activity});
});
