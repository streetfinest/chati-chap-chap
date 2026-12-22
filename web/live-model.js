import {category,titleOf,dayLabel} from './model.js';
export function collectionFor(item){
  if(!item.name)return 'Text & links';
  if(/\.(apk|aab|exe|msi|dmg|pkg|ipa|appx|msix|deb|rpm)$/i.test(item.name))return 'Applications';
  const c=category(item);return c==='Other'?'Other files':c
}
export function normalizeItem(raw){
  return {id:raw.id,name:raw.name?(raw.display_name||raw.name):titleOf(raw),originalName:raw.name||'',title:raw.title||'',cat:collectionFor(raw),size:Math.max(0,Number(raw.size)||0),date:dayLabel(raw.created),created:raw.created,archived:raw.archived===true,note:!raw.name,text:String(raw.text||'')};
}
