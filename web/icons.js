const ns='http://www.w3.org/2000/svg';
const paths={
  folder:['M3 7V5h7l2 3h9v12H3z'],
  upload:['M12 16V3m-5 5 5-5 5 5','M4 13v7h16v-7'],
  note:['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z','M14 2v6h6M8 13h8M8 17h8'],
  'arrow-right':['M4 12h16m-6-6 6 6-6 6'],
  'arrow-left':['M20 12H4m6-6-6 6 6 6'],
  search:['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5'],
  grid:['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  file:['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z','M14 2v6h6'],
  pdf:['M6 18c5-1 11-4 12-5-4 0-9-10-7-10 2 0 1 10-3 15-1 1-3 1-2 0zm5-6c2 5 8 6 8 3 0-2-5-1-8 0'],
  doc:['M4 6l3 12 5-8 5 8 3-12'],
  sheet:['M4 4h16v16H4zM4 10h16M4 15h16M10 4v16'],
  photo:['M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M7 8h.01'],
  video:['M3 5h18v14H3zM10 9l5 3-5 3z'],
  text:['M4 5h16M4 10h16M4 15h12M4 20h8'],
  more:['M5 12h.01M12 12h.01M19 12h.01'],
  copy:['M9 9h12v12H9zM15 9V3H3v12h6'],
  download:['M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'],
  trash:['M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7'],
  refresh:['M20 11a8 8 0 1 0-2 6M20 4v7h-7'],
  check:['m5 12 4 4L19 6']
};
export function icon(name){
  const s=document.createElementNS(ns,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');
  for(const d of paths[name]||paths.file){const p=document.createElementNS(ns,'path');p.setAttribute('d',d);s.append(p)}
  return s;
}
export function paintIcons(root=document){root.querySelectorAll('[data-icon]').forEach(n=>{if(!n.firstChild)n.append(icon(n.dataset.icon))})}
