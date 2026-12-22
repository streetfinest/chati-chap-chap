import assert from 'node:assert/strict';
import {normalizeItem,collectionFor} from '../web/live-model.js';
const old={id:'a'.repeat(32),name:'Study.pdf',size:1048576,text:'',created:1700000000,keep:true,expires:null};
const f=normalizeItem(old);assert.equal(f.name,'Study.pdf');assert.equal(f.size,1048576);assert.equal(f.cat,'Documents');assert.equal(f.archived,false);assert.equal(f.note,false);
const changed=normalizeItem({...old,display_name:'Updated.pdf',archived:true});assert.equal(changed.name,'Updated.pdf');assert.equal(changed.originalName,'Study.pdf');assert.equal(changed.cat,'Documents');assert.equal(changed.archived,true);
const n=normalizeItem({id:'b'.repeat(32),name:'',text:'Previous note',created:1700000000,keep:true});assert.equal(n.note,true);assert.equal(n.cat,'Text & links');assert.equal(n.name,'Previous note');
assert.equal(collectionFor({name:'Zuri.apk'}),'Applications');assert.equal(collectionFor({name:'archive.zip'}),'Other files');
console.log('Live model: existing file and note records, size, original categories, archive mapping validated.');
