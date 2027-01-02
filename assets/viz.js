/* ============================================================
   xai-course-visual — общие хелперы для интерактивных картинок.
   hiDPI-canvas, ресайз, перерисовка при смене темы, гаусс, точки,
   мягкая «объёмная» область (радиальный градиент вместо жёстких обводок).
   Подключать ПЕРЕД инлайновым скриптом демки:
     <script src="../assets/viz.js"></script>
   ============================================================ */
window.VIZ = (function(){

  // цвет-токен: читаем с <body> — там же живёт data-palette (палитра метода)
  function css(name){
    return getComputedStyle(document.body).getPropertyValue(name).trim();
  }

  // стандартное нормальное (Box–Muller) — для гауссовых облаков
  function gaussian(){
    let u=0,v=0;
    while(u===0) u=Math.random();
    while(v===0) v=Math.random();
    return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
  }

  /* mount(canvas, draw): draw(ctx,W,H) на старте, ресайзе и смене темы.
     W/H — CSS-пиксели (retina учтён). Возвращает { redraw() }. */
  function mount(canvas, draw){
    const ctx = canvas.getContext('2d');
    let W=0, H=0;
    function paint(){ if(W&&H) draw(ctx, W, H); }
    function resize(){
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      W = r.width; H = r.height;
      canvas.width = Math.round(W*dpr);
      canvas.height = Math.round(H*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      paint();
    }
    new ResizeObserver(resize).observe(canvas);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    (mq.addEventListener ? mq.addEventListener('change', paint) : mq.addListener(paint));
    window.addEventListener('viz-theme', paint);  // тему сменил сайт (embed=site), см. site() ниже
    resize();
    return { redraw: paint, get W(){return W}, get H(){return H} };
  }

  // #rrggbb + доля прозрачности (0..1) -> #rrggbbaa
  function alpha(hex, a){
    const v = Math.max(0, Math.min(255, Math.round(a*255)));
    return hex + v.toString(16).padStart(2,'0');
  }

  // область: мягкая заливка + жёсткая пунктирная граница (контрастный контур-кружок)
  function region(ctx, x, y, r, hue){
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2*Math.PI);
    ctx.fillStyle = alpha(hue, 0.12); ctx.fill();
    ctx.strokeStyle = hue; ctx.lineWidth = 2; ctx.setLineDash([6,7]);
    ctx.globalAlpha = 0.9; ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }

  // гауссов сгусток вокруг (cx,cy) из заранее сгенерированных смещений
  function cloud(ctx, cx, cy, offs, spread, color, dot){
    ctx.fillStyle=color;
    for(const [ox,oy] of offs){
      ctx.beginPath(); ctx.arc(cx+ox*spread, cy+oy*spread, dot, 0, 2*Math.PI); ctx.fill();
    }
  }

  // точки по полю: pts — массив [nx,ny] в нормализованных координатах [0..1]
  function scatter(ctx, pts, W, H, color, dot){
    ctx.fillStyle=color;
    for(const [nx,ny] of pts){
      ctx.beginPath(); ctx.arc(nx*W, ny*H, dot, 0, 2*Math.PI); ctx.fill();
    }
  }

  // пунктирный контур круга (ε-окрестность). o: {width, alpha, dash, fill, fillAlpha}
  function ring(ctx, x, y, r, color, o){
    o = o || {};
    if(o.fill){
      ctx.fillStyle = o.fill; ctx.globalAlpha = o.fillAlpha==null?1:o.fillAlpha;
      ctx.beginPath(); ctx.arc(x,y,r,0,2*Math.PI); ctx.fill(); ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = color; ctx.lineWidth = o.width||1.5;
    ctx.globalAlpha = o.alpha==null?0.6:o.alpha;
    ctx.setLineDash(o.dash||[5,6]);
    ctx.beginPath(); ctx.arc(x,y,r,0,2*Math.PI); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }

  // стрелка/линия между точками. o: {width, alpha, head ('end'|'both'|false), trim1, trim2, dash}
  function arrow(ctx, x1, y1, x2, y2, color, o){
    o = o || {};
    const dx=x2-x1, dy=y2-y1, len=Math.hypot(dx,dy)||1, ux=dx/len, uy=dy/len;
    const ax=x1+ux*(o.trim1||0), ay=y1+uy*(o.trim1||0);
    const bx=x2-ux*(o.trim2||0), by=y2-uy*(o.trim2||0);
    const head = o.head===undefined ? 'end' : o.head;
    const w = o.width||2, h = o.headSize||w*3.2;
    ctx.strokeStyle=color; ctx.fillStyle=color; ctx.lineWidth=w;
    ctx.globalAlpha = o.alpha==null?1:o.alpha;
    if(o.dash) ctx.setLineDash(o.dash);
    ctx.beginPath(); ctx.moveTo(ax,ay); ctx.lineTo(bx,by); ctx.stroke();
    ctx.setLineDash([]);
    const cap=(hx,hy,ang)=>{ ctx.beginPath(); ctx.moveTo(hx,hy);
      ctx.lineTo(hx-h*Math.cos(ang-0.42), hy-h*Math.sin(ang-0.42));
      ctx.lineTo(hx-h*Math.cos(ang+0.42), hy-h*Math.sin(ang+0.42));
      ctx.closePath(); ctx.fill(); };
    const ang=Math.atan2(by-ay,bx-ax);
    if(head==='end'||head==='both') cap(bx,by,ang);
    if(head==='both')               cap(ax,ay,ang+Math.PI);
    ctx.globalAlpha=1;
  }

  /* ---------- встраивание на сайт курса: ?embed=site&mod=<index>&theme=light|dark ----------
     Цвет модуля — та же формула, что web/src/lib/moduleColor.ts сайта: восемь пастельных цветов
     кругом по index % 8, оттенки из тона и насыщенности цвета. Меняется там — менять и здесь. */
  const MODULE_COLORS = ['#c6e8ca','#edc8d6','#f5d9b3','#c2e4df','#d9cee7','#f1e7a9','#f4b5a2','#c5def0'];
  function hsl(r, g, b){
    const x=r/255, y=g/255, z=b/255, max=Math.max(x,y,z), min=Math.min(x,y,z), l=(max+min)/2;
    if(max===min) return [0, 0, l*100];
    const d=max-min, s=l>0.5 ? d/(2-max-min) : d/(max+min);
    const h = max===x ? (y-z)/d+(y<z?6:0) : max===y ? (z-x)/d+2 : (x-y)/d+4;
    return [h*60, s*100, l*100];
  }
  function moduleVars(index, dark){
    const hex = MODULE_COLORS[index % MODULE_COLORS.length];
    const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2), 16));
    const [h, s0] = hsl(...rgb), s = Math.max(s0, 45), sd = Math.min(s, 42);
    if(dark) return { '--mod':`hsl(${h},${sd}%,21%)`, '--mod-soft':`hsla(${h},${sd}%,21%,0.55)`,
      '--mod-line':`hsla(${h},${s}%,72%,0.3)`, '--mod-deep':`hsl(${h},${s}%,72%)`, '--mod-ink':`hsl(${h},${s}%,86%)` };
    return { '--mod':hex, '--mod-soft':`rgb(${rgb.map(c => Math.round(255-(255-c)*0.35)).join(',')})`,
      '--mod-line':`hsla(${h},${s}%,35%,0.28)`, '--mod-deep':`hsl(${h},${s}%,36%)`, '--mod-ink':`hsl(${h},${s}%,24%)` };
  }
  function site(){
    const q = new URLSearchParams(location.search), root = document.documentElement;
    if(q.get('embed') !== 'site') return;
    root.dataset.embed = 'site';
    const mod = q.get('mod');
    function theme(t){
      root.dataset.theme = t === 'dark' ? 'dark' : 'light';
      if(mod !== null) for(const [k, v] of Object.entries(moduleVars(Number(mod), t === 'dark'))) root.style.setProperty(k, v);
      window.dispatchEvent(new Event('viz-theme'));
    }
    theme(q.get('theme'));
    // сайт присылает новую тему при переключении и получает высоту рисунка, чтобы iframe был без прокрутки
    window.addEventListener('message', e => { if(e.data && e.data.type === 'xai-viz-theme') theme(e.data.theme); });
    // Статичный рисунок (.viz-fig) — высота body: scrollHeight корня не бывает меньше окна, и iframe не сжался бы под
    // рисунок. Холстовый визуал растянут на всю высоту iframe (body height:100%), его body всегда равен окну — у него
    // высота по scrollHeight корня, иначе содержимое выше стартового height iframe уходит под край (находка
    // manual_tester 17.12.2026, interpretability_cnn/receptive-field/receptive-growth: iframe 460 при содержимом 522).
    // ИЗМЕНЕНО 01.01.2027 (helper, задача BJ от main_site: 13 холстовых визуалов модулей 03 и 05 росли без конца,
    // ~480 px/с). Корень холстового визуала тянется за iframe, его scrollHeight равен окну, и сайт, прибавив к нему запас,
    // растил рамку по кругу. Теперь холстовый визуал сообщает высоту, только когда содержимое в окно не влезло.
    // ИЗМЕНЕНО 01.01.2027 (helper, задача BK от main_site: distance-modalities на /learn/7/8/8 при 800 и 1280 px стоял в
    // рамке 660 px с пустой полосой ~80 px снизу). Рисунок без холста, но и без .viz-fig (distance-modalities,
    // permutation-idea, receptive-growth) считался холстовым: он растянут на iframe и шлет высоту, только когда не влез,
    // поэтому рамка не сжималась под него. Теперь по содержимому меряется всякий визуал без <canvas>.
    const fig = document.querySelector('.viz-fig') || !document.querySelector('canvas');
    const tell = () => {
      if (!fig && root.scrollHeight <= root.clientHeight) return;
      parent.postMessage({ type:'xai-viz-height', height: Math.ceil(fig
        ? document.body.getBoundingClientRect().height : root.scrollHeight) }, '*');
    };
    const ro = new ResizeObserver(tell);
    ro.observe(document.body);
    for (const el of document.body.children) ro.observe(el);
    tell();
  }
  site();

  return { css, gaussian, mount, region, cloud, scatter, alpha, ring, arrow, moduleVars };
})();
