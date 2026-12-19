import test from 'node:test';
import assert from 'node:assert/strict';
import {createSiteStore} from '../lib/site-store.js';
import {createCommunityStore} from '../lib/community-store.js';
const HOUR=3600000;
function wall(){
  const files=new Map(),memory=new Map(),count={reads:0,lists:0};let clock=Date.parse('2027-01-20T12:00:00Z'),blocked=false,cacheFails=false,during=null;
  const now=()=>clock,guard=()=>{if(blocked)throw Object.assign(Error('store suspended'),{name:'BlobStoreSuspendedError'});};
  const cache={get:async k=>structuredClone(memory.get(k)),set:async(k,v)=>{if(cacheFails)throw Error('cache');memory.set(k,structuredClone(v));},delete:async k=>{memory.delete(k);}};
  const read=async k=>{count.reads++;guard();const found=files.has(k)?structuredClone(files.get(k)):null;if(during){const work=during;during=null;await work();}return found;};
  const write=async(k,value)=>{guard();files.set(k,{value:structuredClone(value),etag:String(Math.random())});};
  const listing=async prefix=>{count.lists++;guard();return [...files.keys()].filter(k=>k.startsWith(prefix)).map(pathname=>({pathname}));};
  const site=createSiteStore({cache,read,write,listing,remove:async k=>{guard();files.delete(k);},now});
  const community=createCommunityStore({read,write,listing,presences:()=>site.presences(),cache,now});
  for(let i=0;i<8;i++)files.set('presence/p'+i+'.json',{value:{id:'guest-'+i,name:'P'+i,source:'guest',presentAt:1000+i}});
  return {files,count,site,community,viewer:{key:'k',guestId:'guest-0',isOwner:false},pass:ms=>{clock+=ms;},block:v=>{blocked=v;},failCache:v=>{cacheFails=v;},during:f=>{during=f;}};
}
const quiet=async work=>{const original=console.error;console.error=()=>{};try{return await work();}finally{console.error=original;}};
test('a full day of visits stays far below the free monthly reads',async()=>{
  const w=wall();for(let i=0;i<24*60;i++){w.pass(60000);await w.community.feed(w.viewer);}
  // 8 people: 16 reads each time. A month at this pace must fit in 10,000 reads and 2,000 lists.
  assert.ok(w.count.reads*30<3000,'reads in a day: '+w.count.reads);assert.ok(w.count.lists*30<400,'lists in a day: '+w.count.lists);
});
test('visitors keep the last good wall while storage refuses to answer, and it recovers by itself',async()=>{
  const w=wall();await w.community.feed(w.viewer);w.pass(7*HOUR);w.block(true);
  await quiet(async()=>{assert.equal((await w.community.feed(w.viewer)).length,8);const spent=w.count.lists;await w.community.feed(w.viewer);assert.equal(w.count.lists,spent,'it does not insist at every visit');});
  w.block(false);w.files.set('presence/new.json',{value:{id:'guest-new',name:'New',source:'guest',presentAt:9000}});
  w.pass(11*60000);assert.equal((await w.community.feed(w.viewer)).length,9);
});
test('without a saved copy a storage failure is still reported, never shown as an empty wall',async()=>{
  const w=wall();w.block(true);await assert.rejects(w.community.feed(w.viewer),/store suspended/);
});
test('someone who leaves the wall is gone at once, even if the copy cannot be renewed',async()=>{
  const w=wall();await w.site.presences();await w.site.removePresence('p3');
  assert.ok(!(await w.site.presences()).some(p=>p.id==='guest-3'));
  w.failCache(true);await w.site.removePresence('p4');w.failCache(false);
  assert.ok(!(await w.site.presences()).some(p=>p.id==='guest-4'));
});
// guest-7 is the newest, so its thread is the first one being read.
test('a like saved while the wall is being read is not replaced by the older reading',async()=>{
  const w=wall();await w.site.presences();
  w.during(()=>w.community.action('curtir',{id:'guest-7',liked:true},w.viewer));
  await w.community.feed(w.viewer);
  assert.equal((await w.community.feed(w.viewer)).find(r=>r.id==='guest-7').likeCount,1);
});
