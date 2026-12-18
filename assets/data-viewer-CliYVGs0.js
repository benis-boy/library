import{j as s,k as Ge,a6 as Je,a7 as Qe,r as i,y as Ze,L as et,a8 as xe,a9 as J,aa as tt,ab as He,n as be,ac as nt,ad as Me,I as rt,ae as at,af as ot,q as ve,t as se,ag as it,ah as Ke,ai as qe,w as ct,aj as st}from"./index-nuTaB-q1.js";function ye(t){if(!t||t.length===0)return"00000000";let a=2166136261;for(let g=0;g<t.length;g++)a^=t.charCodeAt(g),a=a*16777619>>>0;return Math.abs(a).toString(36).padStart(8,"0").slice(-8).toUpperCase()}function Q(t){return ye(t.content)}function Z(t,a){const g=a>0?t[a-1].content:"",l=a<t.length-1?t[a+1].content:"";return{prev:ye(g),next:ye(l)}}function pt(t,a,g,l){const d=g[l];if(!d)throw new Error("Cannot create paragraph location for missing paragraph.");return{bookId:t,chapterId:a,paragraphIndex:l,secondaryKey:Q(d),tertiaryKey:Z(g,l)}}function lt(t,a){if(!a||a.length===0)return null;const g=t.paragraphIndex;if(g>=0&&g<a.length){const l=a[g],d=Q(l),h=Z(a,g);if(d===t.secondaryKey&&h.prev===t.tertiaryKey.prev&&h.next===t.tertiaryKey.next)return l}return null}function dt(t,a){const g=lt(t,a);if(g)return g;const l=t.paragraphIndex;if(l>=0&&l<a.length){const c=a[l];if(Q(c)===t.secondaryKey){const w=Z(a,l);return t.tertiaryKey.prev=w.prev,t.tertiaryKey.next=w.next,c}}const d=Math.max(0,l-10),h=Math.min(a.length-1,l+10);for(let c=d;c<=h;c++){if(c===l)continue;const x=a[c];if(Q(x)===t.secondaryKey){const q=Z(a,c);return t.paragraphIndex=c,t.tertiaryKey.prev=q.prev,t.tertiaryKey.next=q.next,x}}for(let c=d;c<=h;c++){const x=Z(a,c),w=a[c],q=x.prev===t.tertiaryKey.prev&&x.next===t.tertiaryKey.next,I=x.prev===t.tertiaryKey.prev,X=x.next===t.tertiaryKey.next;if(q||I||X){const ee=Q(w);return t.paragraphIndex=c,t.secondaryKey=ee,t.tertiaryKey.prev=x.prev,t.tertiaryKey.next=x.next,w}}return null}const ut=`const paragraphCommentButtonHitArea = document.createElement('div');
paragraphCommentButtonHitArea.className = 'paragraph-comment-button-hit-area';

const paragraphCommentButton = document.createElement('button');
paragraphCommentButton.type = 'button';
paragraphCommentButton.className = 'paragraph-comment-button';
paragraphCommentButton.setAttribute('aria-label', 'Add paragraph comment');
paragraphCommentButton.textContent = 'Comment';
paragraphCommentButtonHitArea.appendChild(paragraphCommentButton);
document.body.appendChild(paragraphCommentButtonHitArea);

let paragraphCommentTimer = null;
let activeParagraph = null;
let pointerInteraction = null;
const TOUCH_TAP_MOVE_THRESHOLD = 25;
const TOUCH_TAP_MAX_DURATION_MS = 500;

function hasActiveTextSelection() {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && String(selection).trim());
}

function getParagraphFromEvent(event) {
  const target = event.target;
  if (!(target instanceof Element)) {
    return null;
  }

  return target.closest('p[data-paragraph-index]');
}

function hideParagraphCommentButton() {
  if (paragraphCommentTimer !== null) {
    window.clearTimeout(paragraphCommentTimer);
    paragraphCommentTimer = null;
  }

  if (activeParagraph) {
    activeParagraph.classList.remove('paragraph-comment-target');
  }

  activeParagraph = null;
  paragraphCommentButtonHitArea.classList.remove('is-visible');
}

function isParagraphCommentButtonTarget(target) {
  return target instanceof Element && Boolean(target.closest('.paragraph-comment-button-hit-area'));
}

function isParagraphCommentCountTarget(target) {
  return target instanceof Element && Boolean(target.closest('.paragraph-comment-count'));
}

function showParagraphCommentButton(paragraph) {
  if (activeParagraph && activeParagraph !== paragraph) {
    activeParagraph.classList.remove('paragraph-comment-target');
  }

  activeParagraph = paragraph;
  activeParagraph.classList.add('paragraph-comment-target');

  const paragraphRect = paragraph.getBoundingClientRect();
  paragraphCommentButtonHitArea.classList.add('is-visible');
  const hitAreaWidth = paragraphCommentButtonHitArea.offsetWidth || 260;
  const centeredLeft = paragraphRect.left + paragraphRect.width / 2 - hitAreaWidth / 2 + window.scrollX;
  const maxLeft = Math.max(8, document.documentElement.clientWidth - hitAreaWidth - 8 + window.scrollX);
  const left = Math.min(Math.max(8 + window.scrollX, centeredLeft), maxLeft);
  const top = Math.max(8, paragraphRect.top - 52 + window.scrollY);

  paragraphCommentButtonHitArea.style.left = left + 'px';
  paragraphCommentButtonHitArea.style.top = top + 'px';
}

function scheduleParagraphCommentButton(paragraph) {
  if (activeParagraph === paragraph && paragraphCommentButtonHitArea.classList.contains('is-visible')) {
    return;
  }

  hideParagraphCommentButton();
  activeParagraph = paragraph;
  paragraphCommentTimer = window.setTimeout(function () {
    paragraphCommentTimer = null;
    showParagraphCommentButton(paragraph);
  }, 1000);
}

Array.from(document.querySelectorAll('p')).forEach(function (paragraph, index) {
  paragraph.setAttribute('data-paragraph-index', String(index));
});

function renderParagraphCommentCounts(countsByParagraphIndex) {
  Array.from(document.querySelectorAll('.paragraph-comment-count')).forEach(function (marker) {
    marker.remove();
  });

  if (!countsByParagraphIndex || typeof countsByParagraphIndex !== 'object') {
    return;
  }

  for (const [paragraphIndex, rawCount] of Object.entries(countsByParagraphIndex)) {
    const count = Number(rawCount);
    if (!Number.isFinite(count) || count <= 0) {
      continue;
    }

    const paragraph = document.querySelector('p[data-paragraph-index="' + paragraphIndex + '"]');
    if (!paragraph) {
      continue;
    }

    const marker = document.createElement('i');
    marker.className = 'paragraph-comment-count';
    marker.textContent = String(count);
    marker.tabIndex = 0;
    marker.setAttribute('role', 'button');
    marker.setAttribute('data-paragraph-comment-index', paragraphIndex);
    marker.setAttribute('aria-label', count === 1 ? '1 paragraph comment' : count + ' paragraph comments');
    paragraph.appendChild(marker);
  }
}

function requestParagraphComments(paragraphIndex) {
  const numericParagraphIndex = Number(paragraphIndex);
  if (!Number.isFinite(numericParagraphIndex)) {
    return;
  }

  window.parent.postMessage({ type: 'paragraph-comment-requested', paragraphIndex: numericParagraphIndex }, '*');
}

window.addEventListener('message', function (event) {
  if (event.data?.type !== 'paragraph-comment-counts-updated') {
    return;
  }

  renderParagraphCommentCounts(event.data.countsByParagraphIndex);
});

document.addEventListener('pointerdown', function (event) {
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return;
  }

  if (isParagraphCommentButtonTarget(event.target) || isParagraphCommentCountTarget(event.target)) {
    return;
  }

  const paragraph = getParagraphFromEvent(event);
  if (!paragraph) {
    pointerInteraction = null;
    hideParagraphCommentButton();
    return;
  }

  pointerInteraction = {
    paragraph,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    startX: event.clientX,
    startY: event.clientY,
    startTime: Date.now(),
    moved: false,
  };
});

document.addEventListener('pointermove', function (event) {
  if (!pointerInteraction || pointerInteraction.pointerId !== event.pointerId) {
    return;
  }

  if (
    Math.abs(event.clientX - pointerInteraction.startX) > TOUCH_TAP_MOVE_THRESHOLD ||
    Math.abs(event.clientY - pointerInteraction.startY) > TOUCH_TAP_MOVE_THRESHOLD
  ) {
    pointerInteraction.moved = true;
  }
});

document.addEventListener('pointerup', function (event) {
  if (!pointerInteraction || pointerInteraction.pointerId !== event.pointerId) {
    return;
  }

  const paragraph = getParagraphFromEvent(event);
  const pressDurationMs = Date.now() - pointerInteraction.startTime;
  const selectionActive = hasActiveTextSelection();
  const shouldShowButton =
    paragraph &&
    paragraph === pointerInteraction.paragraph &&
    !pointerInteraction.moved &&
    pressDurationMs <= TOUCH_TAP_MAX_DURATION_MS &&
    !selectionActive;
  const shouldToggleOff =
    shouldShowButton &&
    activeParagraph === paragraph &&
    paragraphCommentButtonHitArea.classList.contains('is-visible');

  pointerInteraction = null;

  if (shouldToggleOff) {
    hideParagraphCommentButton();
    return;
  }

  if (shouldShowButton) {
    showParagraphCommentButton(paragraph);
    return;
  }

  hideParagraphCommentButton();
});

document.addEventListener('pointercancel', function (event) {
  if (!pointerInteraction || pointerInteraction.pointerId !== event.pointerId) {
    return;
  }

  pointerInteraction = null;
  hideParagraphCommentButton();
});

document.addEventListener('scroll', hideParagraphCommentButton, { passive: true });

paragraphCommentButton.addEventListener('pointerdown', function (event) {
  event.stopPropagation();
});

paragraphCommentButtonHitArea.addEventListener('pointerover', function (event) {
  event.stopPropagation();
});

paragraphCommentButton.addEventListener('click', function (event) {
  event.preventDefault();
  event.stopPropagation();

  if (!activeParagraph) {
    return;
  }

  const paragraphIndex = Number(activeParagraph.getAttribute('data-paragraph-index'));
  requestParagraphComments(paragraphIndex);
});

document.addEventListener('click', function (event) {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }

  const paragraphCommentCount = target.closest('.paragraph-comment-count');
  if (paragraphCommentCount) {
    event.preventDefault();
    requestParagraphComments(paragraphCommentCount.getAttribute('data-paragraph-comment-index'));
    return;
  }

  const trigger = target.closest('.chapter-image-trigger');
  if (!trigger) {
    return;
  }

  event.preventDefault();
  const imageId = trigger.getAttribute('data-image-id');
  if (!imageId) {
    return;
  }

  window.parent.postMessage({ type: 'chapter-image-clicked', imageId: imageId }, '*');
});

document.addEventListener('keydown', function (event) {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return;
  }

  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }

  const paragraphCommentCount = target.closest('.paragraph-comment-count');
  if (!paragraphCommentCount) {
    return;
  }

  event.preventDefault();
  requestParagraphComments(paragraphCommentCount.getAttribute('data-paragraph-comment-index'));
});
`,mt=()=>s.jsxs("div",{className:"mx-auto my-8 max-w-2xl rounded-2xl border border-slate-300/70 bg-white/80 p-6 font-sans shadow-sm dark:border-slate-700 dark:bg-slate-900/60",children:[s.jsx("h1",{className:"text-2xl mb-2",children:"Access Restricted"}),s.jsx("p",{className:"text-lg leading-relaxed m-0",children:"You need to log in to view this content. Please log in or create an account to continue."})]}),ht=()=>s.jsxs("div",{className:"mx-auto my-8 max-w-2xl rounded-2xl border border-slate-300/70 bg-white/80 p-6 font-sans shadow-sm dark:border-slate-700 dark:bg-slate-900/60",children:[s.jsx("h1",{className:"text-2xl mb-2",children:"Support me on Patreon"}),s.jsxs("p",{className:"text-lg leading-relaxed m-0",children:["To access the full content, please consider subscribing to me on"," ",s.jsx("a",{href:"https://www.patreon.com/BenisBoy16",target:"_blank",rel:"noopener noreferrer",className:"bg-[#872341] font-bold no-underline hover:underline",children:"Patreon"}),"."]})]}),vt=({scrollerRef:t,onNextChapter:a,saveScroll:g})=>{const l=Ge(),d=Je(),h=Qe(),{isDarkMode:c,selectedFont:x,fontSize:w}=i.useContext(Ze),q=i.useContext(et),I=i.useRef(null),X=i.useRef(null),ee=i.useRef(null),Ce=i.useRef(null),[te,we]=i.useState({}),[_,Ie]=i.useState(null),[O,ne]=i.useState(null),[F,re]=i.useState({}),[Pe,pe]=i.useState(0),[W,Se]=i.useState(!1),[le,ae]=i.useState(!1),[z,de]=i.useState(null),Y=i.useRef(null),Fe=i.useRef(1),ue=i.useRef(null),me=i.useRef(null),{libraryData:{content:B,selectedBook:P,selectedChapter:S,accessDeniedReason:T,isLoading:M,loadError:U}={content:"",selectedBook:void 0,selectedChapter:void 0,accessDeniedReason:null,isLoading:!1,loadError:null},setSelectedBook:V,setSelectedChapter:D}=q||{},oe="/library/",$=i.useMemo(()=>{const e=new URLSearchParams(d.search),n=e.get("commentId"),r=e.get("paragraphLocation");let o=null;if(r)try{o=JSON.parse(r)}catch{o=null}return n?{commentId:n,paragraphLocation:o}:null},[d.search]),[b,Te]=i.useState(null),m=i.useMemo(()=>xe(h.bookId,h.chapter),[h.bookId,h.chapter]);i.useLayoutEffect(()=>{const e=t.current;return()=>{e&&g(e,!0)}},[g,t]),i.useLayoutEffect(()=>{const e=t.current;e&&(e.dataset.readerArrival=d.pathname,(U||$)&&(e.dataset.readerHeaderAdjustTo=String(Math.max(0,e.scrollTop)),delete e.dataset.readerArrival))},[d.pathname,M,B,T,U,$,t]);const ie=i.useCallback(e=>({...e,requestId:Fe.current++}),[]);i.useEffect(()=>{if(!$)return;Te(ie($));const e=new URLSearchParams(d.search);e.delete("commentId"),e.delete("paragraphLocation");const n=e.toString();l({pathname:d.pathname,search:n?`?${n}`:""},{replace:!0})},[ie,d.pathname,d.search,l,$]),i.useEffect(()=>{const e=`${h.bookId??""}:${h.chapter??""}`;if(Y.current===null){Y.current=e;return}if(Y.current!==e){Y.current=e,Te($?ie($):null);return}Y.current=e},[ie,h.bookId,h.chapter,$]),i.useEffect(()=>{Se(T!==null)},[T,B,h.bookId,h.chapter]),i.useEffect(()=>{let e=!1;return(async()=>{if(!V||!D)return;const r=He(h.bookId);if(!r){l("/",{replace:!0});return}const o=xe(h.bookId,h.chapter);if(!o){const C=(P===r?J(S):void 0)||be(r);if(C){const k=(window.location.hash.replace(/^#/,"")||"/").split("?")[0],L=await ve(r,C).catch(()=>se(r,C));!e&&k!==L&&l(L,{replace:!0})}else{if(P===r&&(M||U))return;const k=await V(r,!0);if(e||!k)return;const L=be(r);if(!L)return;const H=(window.location.hash.replace(/^#/,"")||"/").split("?")[0],K=await ve(r,L).catch(()=>se(r,L));!e&&H!==K&&l(K,{replace:!0})}return}const p=(P===o.book?J(S):void 0)===o.chapter&&(M||B||T||U),v=p?void 0:D(o.book,o.chapter),f=(window.location.hash.replace(/^#/,"")||"/").split("?")[0],y=await ve(o.book,o.chapter).catch(()=>se(o.book,o.chapter));if(!e&&f!==y){l(`${y}${d.search}`,{replace:!0});return}if(p)return;const R=await v})(),()=>{e=!0}},[T,B,M,U,d.search,l,h.bookId,h.chapter,P,S,V,D]),i.useEffect(()=>{var R;const e=I.current,n=t.current;if(!e||!n)return;let r=e.clientWidth,o,u;const p=()=>{const C=e.contentDocument;if(!(C!=null&&C.body))return;const k=`${C.body.getBoundingClientRect().height}px`;e.style.height=k,C.documentElement.style.height=k},v=()=>{e.clientWidth===r&&!n.hasAttribute("data-reader-arrival")&&(o=it(n,e))},f=()=>{p(),window.clearTimeout(u),u=window.setTimeout(p,300)},y=new ResizeObserver(()=>{if(!(!e.clientWidth||e.clientWidth===r)){if(r=e.clientWidth,p(),o&&!n.hasAttribute("data-reader-arrival")){const C=Ke(n,e,o);C!==void 0&&(n.scrollTop=C,n.dataset.readerHeaderAdjustTo=String(n.scrollTop))}v()}});return y.observe(e),n.addEventListener("scroll",v,{passive:!0}),e.addEventListener("load",f),((R=e.contentDocument)==null?void 0:R.readyState)==="complete"&&f(),()=>{window.clearTimeout(u),y.disconnect(),n.removeEventListener("scroll",v),e.removeEventListener("load",f)}},[B,t,M]),i.useEffect(()=>{var K,Le;const e=t.current;if(!m||!e||M||P!==m.book||J(S)!==m.chapter||!B&&!T||$)return;const n=`${m.book}:${m.chapter}:${B?"content":T}:${x}:${w}:${c}`;if(ee.current===n){delete e.dataset.readerArrival;return}const r=tt(m.book),o=((K=d.state)==null?void 0:K.readerChapterArrival)===d.pathname&&Ce.current!==d.key;let u=!1,p,v,f,y=null;const R=()=>{var Re,je,Ne;if(u)return;const A=t.current;if(!A)return;const Ye=((Re=I.current)==null?void 0:Re.getBoundingClientRect().height)??0,G=(je=I.current)==null?void 0:je.contentDocument,Be=G==null?void 0:G.documentElement,Ve=encodeURIComponent(`${m.book}:${m.chapter}`);if(!T&&(Ye<=0||!G||!Be||Be.dataset.readerDocument!==Ve||!G.querySelector("style[data-reader-settings]")))return;const ke=Math.max(0,A.scrollHeight-A.clientHeight);let $e=0;if(!o&&(r==null?void 0:r.chapter)===m.chapter){const j=Math.max(1,r.scrollHeight-r.clientHeight),ce=Math.abs(A.scrollHeight-r.scrollHeight);$e=(r.passage&&I.current?Ke(A,I.current,r.passage):void 0)??(ce>8?r.scrollTop/j*ke:r.scrollTop)}const fe=Math.min(Math.max(0,$e),ke);if(A.dataset.readerRestoreUntil=String(Date.now()+200),A.dataset.readerHeaderAdjustTo=String(fe),f!==void 0&&window.clearTimeout(f),f=window.setTimeout(()=>{var j;((j=t.current)==null?void 0:j.dataset.readerRestoreUntil)===A.dataset.readerRestoreUntil&&delete A.dataset.readerRestoreUntil,f=void 0},220),A.scrollTo({top:fe,behavior:"auto"}),y=fe,ee.current=n,o){Ce.current=d.key;const j=window.history.state;if(((Ne=j==null?void 0:j.usr)==null?void 0:Ne.readerChapterArrival)===d.pathname){const ce={...j.usr};delete ce.readerChapterArrival,window.history.replaceState({...j,usr:ce},document.title,window.location.href)}}delete A.dataset.readerArrival},C=()=>{u||(p!==void 0&&window.cancelAnimationFrame(p),p=window.requestAnimationFrame(()=>{p=void 0,R()}))},k=()=>{u||(v!==void 0&&window.clearTimeout(v),v=window.setTimeout(()=>{v=void 0;const A=t.current;!A||y===null||Math.abs(A.scrollTop-y)>2||C()},350))},L=()=>{C(),k()},H=I.current;return T?C():H&&(H.addEventListener("load",L),((Le=H.contentDocument)==null?void 0:Le.readyState)==="complete"&&L()),()=>{u=!0,H&&H.removeEventListener("load",L),p!==void 0&&window.cancelAnimationFrame(p),v!==void 0&&window.clearTimeout(v),f!==void 0&&window.clearTimeout(f),e&&delete e.dataset.readerRestoreUntil}},[T,B,w,c,M,d.key,d.pathname,d.state,$,m,t,P,S,x]),i.useEffect(()=>{Oe(I,{isDarkMode:c,selectedFont:x,fontSize:w})},[B,w,c,x]),i.useEffect(()=>{let e=!1;return(async()=>{try{const r=await fetch(ct(oe));if(!r.ok)return;const o=await r.json();if(!Array.isArray(o.images))return;const u={};for(const p of o.images)typeof(p==null?void 0:p.id)!="string"||typeof(p==null?void 0:p.fullSrc)!="string"||(u[p.id]={fullSrc:p.fullSrc});e||we(u)}catch{e||we({})}})(),()=>{e=!0}},[oe]),i.useEffect(()=>{const e=m?{bookId:m.book,chapterId:m.chapter}:S?{bookId:P,chapterId:S}:null;let n=!1;return(async()=>{if(!e||T){re({});return}try{const o=await st(e);if(n)return;const u={};for(const p of o.lineThreadKeys){const v=p.match(/:paragraph:(\d+):[^:]+$/);if(!v)continue;const f=Number(v[1]);Number.isInteger(f)&&(u[f]=(u[f]??0)+(o.commentCountsByThreadKey[p]??0))}re(u)}catch{n||re({})}})(),()=>{n=!0}},[T,m,P,S]),i.useEffect(()=>{var e,n;(n=(e=I.current)==null?void 0:e.contentWindow)==null||n.postMessage({type:"paragraph-comment-counts-updated",countsByParagraphIndex:F},"*")},[B,F]),i.useEffect(()=>{const e=n=>{var o,u,p,v,f;if(n.origin.startsWith("https://benis-boy.github.io")||n.origin.startsWith("http://localhost:")||n.origin.startsWith("http://127.0.0.1:")){if(((o=n.data)==null?void 0:o.type)==="chapter-image-clicked"){const y=(u=n.data)==null?void 0:u.imageId;if(typeof y!="string"||!te[y])return;Ie(y);return}if(((p=n.data)==null?void 0:p.type)==="paragraph-comment-requested"){const y=(v=n.data)==null?void 0:v.paragraphIndex,R=(m==null?void 0:m.book)||P,C=(m==null?void 0:m.chapter)||S;if(typeof y!="number"||!R||!C||!((f=I.current)!=null&&f.contentDocument))return;const k=Array.from(I.current.contentDocument.querySelectorAll("p[data-paragraph-index]")).map(H=>{var K;return{content:((K=H.textContent)==null?void 0:K.trim())??""}});if(y<0||y>=k.length)return;const L=pt(R,C,k,y);pe(F[y]??0),ne({bookId:R,chapterId:C,paragraphLocation:L})}}};return window.addEventListener("message",e),()=>{window.removeEventListener("message",e)}},[te,F,m,P,S]);const Ae=i.useMemo(()=>{if(!_)return"";const e=te[_];return e?`${oe}${e.fullSrc.replace(/^\/+/,"")}`:""},[oe,te,_]),Ue=i.useCallback(e=>{var r;pe(e);const n=(r=O==null?void 0:O.paragraphLocation)==null?void 0:r.paragraphIndex;n!==void 0&&re(o=>{if((o[n]??0)===e)return o;if(e<=0){const u={...o};return delete u[n],u}return{...o,[n]:e}})},[O]),E=i.useMemo(()=>m?{bookId:m.book,chapterId:m.chapter}:S?{bookId:P,chapterId:S}:null,[m,P,S]),_e=E!==null&&T===null,he=E?`${E.bookId}:${E.chapterId}`:null,N=i.useMemo(()=>!b||!E?null:`${E.bookId}:${E.chapterId}:${b.commentId}:${b.paragraphLocation?JSON.stringify(b.paragraphLocation):"chapter"}:${b.requestId}`,[b,E]),We=b&&!b.paragraphLocation?b.commentId:void 0,De=b!=null&&b.paragraphLocation?b.commentId:void 0,Ee=i.useCallback((e,n)=>{const r=Array.from(e.querySelectorAll("p[data-paragraph-index]")),o=r.map(f=>{var y;return{content:((y=f.textContent)==null?void 0:y.trim())??""}}),u={...n,tertiaryKey:{...n.tertiaryKey}},p=dt(u,o);if(!p)return null;const v=o.indexOf(p);return v<0?null:r[v]??null},[]),ge=i.useCallback(()=>{if(!(b!=null&&b.paragraphLocation)||!N||z!==N)return!1;const e=I.current,n=t.current,r=e==null?void 0:e.contentDocument;if(!e||!n||!r)return!1;const o=Ee(r,b.paragraphLocation);return o?(me.current=N,r.querySelectorAll("p.paragraph-comment-target").forEach(u=>{u!==o&&u.classList.remove("paragraph-comment-target")}),o.classList.add("paragraph-comment-target"),ft(n,e,o),de(null),!0):!1},[b,N,z,Ee,t]);if(i.useEffect(()=>{ae(!1),de(null),ue.current=null,me.current=null},[he]),i.useEffect(()=>{if(!b||!E||!W||!N||ue.current===N)return;if(ue.current=N,b.paragraphLocation){const r={...E,paragraphLocation:b.paragraphLocation};ne(r),pe(F[b.paragraphLocation.paragraphIndex]??0),de(N);return}ae(!0);const e=X.current,n=t.current;e&&n&&window.requestAnimationFrame(()=>{gt(n,e)})},[b,N,E,W,F,t]),i.useEffect(()=>{if(!W||!z||me.current===z)return;const e=window.requestAnimationFrame(()=>{ge()});return()=>{window.cancelAnimationFrame(e)}},[ge,W,z]),i.useEffect(()=>{if(le||!he||!W)return;const e=X.current,n=t.current;if(!e||!n||!("IntersectionObserver"in window)){ae(!0);return}const r=new IntersectionObserver(o=>{for(const u of o)if(u.isIntersecting){ae(!0),r.disconnect();return}},{root:n,rootMargin:"800px 0px",threshold:0});return r.observe(e),()=>{r.disconnect()}},[he,W,t,le]),!q)return s.jsx(i.Fragment,{});const Xe=T?T==="login_required"?s.jsx(mt,{}):s.jsx(ht,{}):M?s.jsx("div",{role:"status",className:"w-full px-4 py-8 text-center","data-reader-load-state":"loading",children:"Loading chapter…"}):U?s.jsxs("div",{role:"alert",className:"w-full px-4 py-8 text-center","data-reader-load-state":"error",children:[s.jsx("p",{children:"This chapter could not be loaded."}),s.jsx("p",{className:"mt-2 text-sm",children:U}),s.jsx("button",{type:"button",className:"mt-4 rounded-lg bg-[#872341] px-5 py-2 font-semibold text-white",onClick:()=>{const e=(m==null?void 0:m.chapter)||S,n=(m==null?void 0:m.book)||P;e&&n&&D?D(n,e):n&&V&&V(n,!0)},children:"Retry loading chapter"})]}):s.jsx("div",{className:"w-full flex",children:s.jsx("iframe",{ref:I,onLoad:()=>{var e,n;Oe(I,{isDarkMode:c,selectedFont:x,fontSize:w},!0),Se(!0),(n=(e=I.current)==null?void 0:e.contentWindow)==null||n.postMessage({type:"paragraph-comment-counts-updated",countsByParagraphIndex:F},"*"),window.requestAnimationFrame(()=>{ge()})},srcDoc:`<html data-reader-document="${encodeURIComponent(`${P??""}:${J(S)??""}`)}"><body style="margin: 0;margin-top: -16px;margin-bottom: -16px;"><div style="height:100%">${B}</div></html></body>`,className:"block min-h-[1px] w-full flex-grow",title:"Embedded Content"})}),ze=!T;return s.jsxs(s.Fragment,{children:[s.jsxs("div",{className:"w-full px-2 lg:pl-4 lg:pr-0 pb-8",children:[Xe,ze?s.jsx("div",{className:"flex justify-center mt-4 pb-4",children:s.jsx("button",{className:"px-6 py-2 bg-[#872341] hover:scale-105 text-white font-semibold rounded-lg shadow-md transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-opacity-50",style:{maxWidth:"200px"},onClick:async e=>{if(e.currentTarget.blur(),!D)return;const n=He(h.bookId),r=xe(h.bookId,h.chapter),o=(r==null?void 0:r.book)||n||P,u=(r==null?void 0:r.chapter)||(o&&P===o?J(S):void 0)||(o?be(o):void 0);if(!o||!u)return;a();const p=await nt(o,u);if(!p){t.current&&(t.current.dataset.readerArrival="/reader/end"),l("/reader/end");return}const v=p.chapterId||p.chapter,f=se(o,v);t.current&&(t.current.dataset.readerArrival=f),l(f,{state:{readerChapterArrival:f}})},children:"Next Chapter"})}):null,_e?s.jsxs(s.Fragment,{children:[s.jsx("div",{ref:X,className:"mt-8 h-px w-full","aria-hidden":"true"}),le?s.jsx(Me,{locationId:E,className:"mb-4",highlightedCommentId:We}):s.jsxs("section",{className:`mx-auto mb-4 w-full max-w-3xl rounded-2xl border px-4 py-5 ${c?"border-slate-700 bg-slate-900":"border-slate-200 bg-slate-50"}`,children:[s.jsx("h2",{className:`text-xl font-bold ${c?"text-slate-100":"text-slate-950"}`,children:"Comments"}),s.jsx("p",{className:`mt-2 text-sm ${c?"text-slate-400":"text-slate-600"}`,children:"Comments load when this section gets near the viewport."})]})]}):null]}),s.jsx(rt,{open:!!(_&&Ae),imageSrc:Ae,imageAlt:_?`Chapter image ${_}`:"Chapter image",onClose:()=>Ie(null)}),s.jsx(at,{open:O!==null,onClose:()=>ne(null),fullWidth:!0,maxWidth:"md",slotProps:ot({isDarkMode:c,zIndex:2100,paperClassName:"mx-3 w-full max-w-3xl rounded-2xl shadow-2xl",paperAriaLabel:"Paragraph comments",paperSx:{maxHeight:"calc(100% - 48px)"}}),children:O?s.jsxs("div",{className:"max-h-[calc(100vh-3rem)] overflow-y-auto p-5",children:[s.jsxs("div",{className:"mb-1 flex items-center justify-between gap-3",children:[s.jsxs("h2",{className:`text-lg font-bold ${c?"text-slate-100":"text-slate-950"}`,children:[Pe," Paragraph Comment",Pe===1?"":"s"]}),s.jsx("button",{type:"button",className:`rounded-full px-3 py-1 text-sm font-semibold ${c?"bg-slate-800 text-slate-100 hover:bg-slate-700":"bg-slate-100 text-slate-700 hover:bg-slate-200"}`,onClick:()=>ne(null),children:"Close"})]}),s.jsx(Me,{locationId:O,hideDefaultHeader:!0,highlightedCommentId:De,onCommentCountChange:Ue})]}):null})]})},gt=(t,a)=>{const g=t.getBoundingClientRect(),l=a.getBoundingClientRect(),d=t.scrollTop+(l.top-g.top)-Math.max(24,t.clientHeight*.18);t.scrollTo({top:Math.max(0,d),behavior:"auto"})},ft=(t,a,g)=>{const l=t.getBoundingClientRect(),d=a.getBoundingClientRect(),h=g.getBoundingClientRect(),c=d.top-l.top+h.top,x=t.scrollTop+c-Math.max(24,t.clientHeight*.22);t.scrollTo({top:Math.max(0,x),behavior:"auto"})},Oe=(t,{isDarkMode:a,selectedFont:g,fontSize:l},d=!1)=>{const h=t.current;if(h){const c=h.contentDocument;if(c!=null&&c.head&&c.body){let x=c.querySelector("style[data-reader-settings]");if(x||(x=c.createElement("style"),x.dataset.readerSettings="true",c.head.appendChild(x)),x.textContent=`
        html, body {
          ${qe.selective?"touch-action: pan-y pinch-zoom;":""}
          ${qe.overscroll?"overscroll-behavior-x: none;":""}
          margin: 0;
          padding: 0;
          overflow: hidden;
        }
        body { 
          margin: 0; 
          margin-top: -16px;
          margin-bottom: -16px;
          padding: 0; 
          padding-top: 32px; 
          padding-bottom: 16px; 
          width: 100%;
        }

        p {
          position: relative;
          color: ${a?"#ddd":"black"};
          font-family: ${g};
          font-size: ${l}px;
          line-height: 1.6;
          text-align: justify;
          padding: 0.5em 10px;
        }

        p.paragraph-comment-target {
          border-radius: 10px;
          background: ${a?"rgba(148, 163, 184, 0.12)":"rgba(241, 245, 249, 0.92)"};
          box-shadow: inset 0 0 0 1px ${a?"rgba(148, 163, 184, 0.28)":"rgba(148, 163, 184, 0.45)"};
        }

        .paragraph-comment-count {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 1.6em;
          height: 1.35em;
          margin-left: 0.45em;
          padding: 0 0.45em;
          border-radius: 999px;
          background: ${a?"#334155":"#e2e8f0"};
          color: ${a?"#e2e8f0":"#334155"};
          font-family: ${g};
          font-size: ${Math.max(11,l-5)}px;
          font-style: normal;
          font-weight: 700;
          line-height: 1;
          vertical-align: 0.12em;
          cursor: pointer;
        }

        .paragraph-comment-count:hover {
          background: ${a?"#475569":"#cbd5e1"};
        }

        .paragraph-comment-count:focus {
          outline: 2px solid ${a?"#93c5fd":"#1d4ed8"};
          outline-offset: 2px;
        }

        .paragraph-comment-button-hit-area {
          position: absolute;
          z-index: 10;
          display: none;
          align-items: center;
          justify-content: center;
          width: min(260px, calc(100% - 16px));
          height: 58px;
        }

        .paragraph-comment-button-hit-area.is-visible {
          display: flex;
        }

        .paragraph-comment-button {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          height: 34px;
          padding: 0 14px;
          border: 1px solid ${a?"#64748b":"#94a3b8"};
          border-radius: 999px;
          background: ${a?"#1e293b":"#ffffff"};
          color: ${a?"#e2e8f0":"#334155"};
          font-family: ${g};
          font-size: 13px;
          font-weight: 700;
          line-height: 1;
          box-shadow: 0 8px 18px rgba(15, 23, 42, 0.22);
          cursor: pointer;
        }

        .paragraph-comment-button::after {
          content: '';
          position: absolute;
          left: 50%;
          bottom: -6px;
          width: 10px;
          height: 10px;
          border-right: 1px solid ${a?"#64748b":"#94a3b8"};
          border-bottom: 1px solid ${a?"#64748b":"#94a3b8"};
          background: ${a?"#1e293b":"#ffffff"};
          transform: translateX(-50%) rotate(45deg);
        }

        .paragraph-comment-button:hover {
          background: ${a?"#334155":"#f8fafc"};
        }

        .paragraph-comment-button:focus {
          outline: 2px solid ${a?"#93c5fd":"#1d4ed8"};
          outline-offset: 2px;
        }

        .chapter-image-trigger {
          display: flex;
          justify-content: center;
          align-items: center;
          width: fit-content;
          max-width: calc(100% - 20px);
          margin: 16px auto;
          min-height: 44px;
          padding: 8px;
          border: 1px solid ${a?"#4a596f":"#a5b4c5"};
          border-radius: 10px;
          background: ${a?"#1b2a41":"#eef2f7"};
          color: ${a?"#f5f7fa":"#1f2937"};
          font-family: ${g};
          font-size: ${Math.max(14,l-1)}px;
          text-align: left;
          cursor: pointer;
          overflow: hidden;
        }

        .chapter-image-trigger img {
          display: block;
          width: auto;
          max-width: min(100%, 320px);
          max-height: 320px;
          height: auto;
          object-fit: contain;
        }

        .chapter-image-trigger:hover {
          filter: brightness(1.05);
        }

        .chapter-image-trigger:focus {
          outline: 2px solid ${a?"#93c5fd":"#1d4ed8"};
          outline-offset: 2px;
        }
      `,d&&!c.querySelector("script[data-reader-enhancements]")){const w=c.createElement("script");w.dataset.readerEnhancements="true",w.textContent=ut,c.head.appendChild(w)}}}};export{vt as DataViewer};
