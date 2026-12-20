export const CATEGORIES=['All','Documents','Photos','Videos','Text','Other'];
const photo=/\.(png|jpe?g|gif|webp|avif|heic|heif|bmp|tiff?|svg|ico)$/i;
const video=/\.(mp4|mkv|mov|avi|webm|mpeg|mpg|m4v|3gp|wmv|flv|ts)$/i;
const document=/\.(pdf|docx?|xlsx?|pptx?|txt|csv|rtf|odt|ods|odp|tex|md|epub|log|json|xml)$/i;
export function category(item){
  if(!item.name)return 'Text';
  if(photo.test(item.name))return 'Photos';
  if(video.test(item.name))return 'Videos';
  if(document.test(item.name))return 'Documents';
  return 'Other';
}
export function fileType(item){
  if(!item.name)return 'note';
  if(/\.pdf$/i.test(item.name))return 'pdf';
  if(/\.(docx?|odt|rtf)$/i.test(item.name))return 'doc';
  if(/\.(xlsx?|csv|ods)$/i.test(item.name))return 'sheet';
  if(photo.test(item.name))return 'photo';
  if(video.test(item.name))return 'video';
  return 'file';
}
export function titleOf(item){
  return item.name||item.title||String(item.text||'').trim().split(/\r?\n/)[0].slice(0,90)||'Text note';
}
export function timeLabel(seconds){return new Date(seconds*1000).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});}
export function dayKey(seconds){const d=new Date(seconds*1000);return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');}
export function dayLabel(seconds,now=new Date()){
  const date=new Date(seconds*1000),today=dayKey(now.getTime()/1000),yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
  const key=dayKey(seconds);
  if(key===today)return 'Today';
  if(key===dayKey(yesterday.getTime()/1000))return 'Yesterday';
  return date.toLocaleDateString([], {day:'numeric',month:'short',year:date.getFullYear()===now.getFullYear()?undefined:'numeric'});
}
export function duration(seconds){
  if(!Number.isFinite(seconds)||seconds<0)return '—';
  const value=Math.floor(seconds),m=Math.floor(value/60),s=value%60;
  return (m>=60?String(Math.floor(m/60)).padStart(2,'0')+':':'')+String(m%60).padStart(2,'0')+':'+String(s).padStart(2,'0');
}
export function matchItem(item,filter,query){
  return (filter==='All'||category(item)===filter)&&(!query||[titleOf(item),item.text||''].some(s=>s.toLowerCase().includes(query.toLowerCase())));
}
