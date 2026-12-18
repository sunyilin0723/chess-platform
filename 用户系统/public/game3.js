// 获取主题颜色
function getThemeColor(varName){return getComputedStyle(document.documentElement).getPropertyValue(varName).trim()}

function sendMove(msg){if(ws&&ws.readyState===1)ws.send(JSON.stringify(msg))}

function drawBoard(){
  if(gameType==='chess')drawChess();
  else if(gameType==='intl_chess')drawIntlChess();
  else if(gameType==='go')drawGo();
  else drawGomoku();
}
function drawGomoku(){
  const sz=boardSize;
  canvas.width=canvas.height=CELL*(sz-1)+PAD*2;
  const boardBg=getThemeColor('--board-bg');
  const boardLine=getThemeColor('--board-line');
  ctx.fillStyle=boardBg;ctx.fillRect(0,0,canvas.width,canvas.height);
  for(let i=0;i<sz;i++){
    ctx.beginPath();ctx.moveTo(PAD,PAD+i*CELL);ctx.lineTo(PAD+(sz-1)*CELL,PAD+i*CELL);ctx.strokeStyle=boardLine;ctx.lineWidth=1;ctx.stroke();
    ctx.beginPath();ctx.moveTo(PAD+i*CELL,PAD);ctx.lineTo(PAD+i*CELL,PAD+(sz-1)*CELL);ctx.stroke();
  }
  const stars=sz===15?[3,7,11]:sz===19?[3,9,15]:[2,6];
  for(const r of stars)for(const c of stars){ctx.beginPath();ctx.arc(PAD+c*CELL,PAD+r*CELL,3,0,Math.PI*2);ctx.fillStyle=boardLine;ctx.fill()}
  for(let r=0;r<sz;r++)for(let c=0;c<sz;c++){
    if(board[r]&&board[r][c]!==0){
      const x=PAD+c*CELL,y=PAD+r*CELL;
      ctx.beginPath();ctx.arc(x,y,14,0,Math.PI*2);
      const g=ctx.createRadialGradient(x-3,y-3,2,x,y,14);
      if(board[r][c]===1){g.addColorStop(0,'#555');g.addColorStop(1,'#111')}
      else{g.addColorStop(0,'#fff');g.addColorStop(1,'#bbb')}
      ctx.fillStyle=g;ctx.fill();
    }
  }
  if(lastMove){const x=PAD+lastMove[1]*CELL,y=PAD+lastMove[0]*CELL;ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle='#f44';ctx.fill()}
}
function drawGo(){
  const sz=boardSize;
  const cellW=Math.min(CELL,Math.floor((canvas.width-PAD*2)/(sz-1))||CELL);
  canvas.width=canvas.height=cellW*(sz-1)+PAD*2;
  const boardBg=getThemeColor('--board-bg');
  const boardLine=getThemeColor('--board-line');
  ctx.fillStyle=boardBg;ctx.fillRect(0,0,canvas.width,canvas.height);
  for(let i=0;i<sz;i++){
    ctx.beginPath();ctx.moveTo(PAD,PAD+i*cellW);ctx.lineTo(PAD+(sz-1)*cellW,PAD+i*cellW);ctx.strokeStyle=boardLine;ctx.lineWidth=1;ctx.stroke();
    ctx.beginPath();ctx.moveTo(PAD+i*cellW,PAD);ctx.lineTo(PAD+i*cellW,PAD+(sz-1)*cellW);ctx.stroke();
  }
  const stars=sz===19?[3,9,15]:sz===13?[3,6,9]:[2,4,6];
  for(const r of stars)for(const c of stars){ctx.beginPath();ctx.arc(PAD+c*cellW,PAD+r*cellW,3,0,Math.PI*2);ctx.fillStyle=boardLine;ctx.fill()}
  const stoneR=cellW*0.43;
  for(let r=0;r<sz;r++)for(let c=0;c<sz;c++){
    if(board[r]&&board[r][c]!==0){
      const x=PAD+c*cellW,y=PAD+r*cellW;
      ctx.beginPath();ctx.arc(x,y,stoneR,0,Math.PI*2);
      const g=ctx.createRadialGradient(x-stoneR*0.2,y-stoneR*0.2,stoneR*0.1,x,y,stoneR);
      if(board[r][c]===1){g.addColorStop(0,'#444');g.addColorStop(1,'#000')}
      else{g.addColorStop(0,'#fff');g.addColorStop(1,'#ccc')}
      ctx.fillStyle=g;ctx.fill();
    }
  }
  if(lastMove){const x=PAD+lastMove[1]*cellW,y=PAD+lastMove[0]*cellW;ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle='#f44';ctx.fill()}
}
function drawChess(){
  canvas.width=522;canvas.height=578;
  const cw=54,ch=54;
  const padX=33,padY=33;
  const ox=padX,oy=padY;
  const frameW=12;
  const boardLine=getThemeColor('--board-line');
  const isLight=document.documentElement.getAttribute('data-theme')==='light';
  ctx.fillStyle=isLight?'#5a3a1a':'#2a1800';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle=isLight?'#6b4a2a':'#3a2510';ctx.fillRect(frameW/2,frameW/2,canvas.width-frameW,canvas.height-frameW);
  const bgGrad=ctx.createLinearGradient(0,0,canvas.width,canvas.height);
  if(isLight){
    bgGrad.addColorStop(0,'#f5e6c8');bgGrad.addColorStop(0.3,'#faf0d8');bgGrad.addColorStop(0.7,'#f5e6c8');bgGrad.addColorStop(1,'#edd8b8');
  }else{
    bgGrad.addColorStop(0,'#e8d5a8');bgGrad.addColorStop(0.3,'#f0e0b8');bgGrad.addColorStop(0.7,'#e8d5a8');bgGrad.addColorStop(1,'#dcc898');
  }
  ctx.fillStyle=bgGrad;ctx.fillRect(frameW,frameW,canvas.width-frameW*2,canvas.height-frameW*2);
  ctx.strokeStyle=boardLine;ctx.lineWidth=1;
  for(let r=0;r<10;r++){ctx.beginPath();ctx.moveTo(ox,oy+r*ch);ctx.lineTo(ox+8*cw,oy+r*ch);ctx.stroke()}
  for(let c=0;c<9;c++){
    if(c===0||c===8){ctx.beginPath();ctx.moveTo(ox+c*cw,oy);ctx.lineTo(ox+c*cw,oy+9*ch);ctx.stroke()}
    else{ctx.beginPath();ctx.moveTo(ox+c*cw,oy);ctx.lineTo(ox+c*cw,oy+4*ch);ctx.stroke();
    ctx.beginPath();ctx.moveTo(ox+c*cw,oy+5*ch);ctx.lineTo(ox+c*cw,oy+9*ch);ctx.stroke()}
  }
  ctx.beginPath();ctx.moveTo(ox,oy+4*ch);ctx.lineTo(ox+8*cw,oy+5*ch);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ox+8*cw,oy+4*ch);ctx.lineTo(ox,oy+5*ch);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ox+3*cw,oy);ctx.lineTo(ox+5*cw,oy+2*ch);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ox+5*cw,oy);ctx.lineTo(ox+3*cw,oy+2*ch);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ox+3*cw,oy+7*ch);ctx.lineTo(ox+5*cw,oy+9*ch);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ox+5*cw,oy+7*ch);ctx.lineTo(ox+3*cw,oy+9*ch);ctx.stroke();
  function drawMark(cr,cc,dr,dc){
    const m=6,l=8;
    const x=ox+cc*cw,y=oy+cr*ch;
    if(cc>0){
      ctx.beginPath();ctx.moveTo(x-m,y-m);ctx.lineTo(x-m,y-m-l);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x-m,y-m);ctx.lineTo(x-m-l,y-m);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x-m,y+m);ctx.lineTo(x-m,y+m+l);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x-m,y+m);ctx.lineTo(x-m-l,y+m);ctx.stroke();
    }
    if(cc<8){
      ctx.beginPath();ctx.moveTo(x+m,y-m);ctx.lineTo(x+m,y-m-l);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x+m,y-m);ctx.lineTo(x+m+l,y-m);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x+m,y+m);ctx.lineTo(x+m,y+m+l);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x+m,y+m);ctx.lineTo(x+m+l,y+m);ctx.stroke();
    }
  }
  const marks=[[2,1],[2,7],[7,1],[7,7],[3,0],[3,2],[3,4],[3,6],[3,8],[6,0],[6,2],[6,4],[6,6],[6,8]];
  marks.forEach(([r,c])=>drawMark(r,c));
  ctx.font=`bold 22px "KaiTi","STKaiti","SimKai","FangSong",serif`;
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=boardLine;
  ctx.fillText('楚  河',ox+2*cw,oy+4.5*ch);
  ctx.fillText('漢  界',ox+6*cw,oy+4.5*ch);
  const pieceChars={K:'將',A:'士',B:'象',N:'馬',R:'車',C:'砲',P:'卒',k:'帥',a:'仕',b:'相',n:'馬',r:'車',c:'炮',p:'兵'};
  function drawPiece(x,y,piece){
    const isRed=piece===piece.toLowerCase();
    const radius=cw*0.46;
    ctx.save();
    ctx.beginPath();ctx.arc(x+2,y+3,radius,0,Math.PI*2);ctx.fillStyle='rgba(0,0,0,0.18)';ctx.fill();
    ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);
    const pg=ctx.createRadialGradient(x-radius*0.2,y-radius*0.3,radius*0.1,x+radius*0.1,y+radius*0.1,radius);
    pg.addColorStop(0,'#f5ead0');pg.addColorStop(0.4,'#ecdcb8');pg.addColorStop(0.8,'#d8c8a0');pg.addColorStop(1,'#c0a878');
    ctx.fillStyle=pg;ctx.fill();
    ctx.strokeStyle='#8b7050';ctx.lineWidth=2;ctx.stroke();
    ctx.beginPath();ctx.arc(x,y,radius-4,0,Math.PI*2);
    ctx.strokeStyle=isRed?'#c83830':'#3a5a30';ctx.lineWidth=1.8;ctx.stroke();
    ctx.fillStyle=isRed?'#c83830':'#2a3a28';
    ctx.font=`bold ${Math.floor(cw*0.42)}px "KaiTi","STKaiti","SimKai","FangSong",serif`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(pieceChars[piece]||piece,x,y+1);
    ctx.restore();
  }
  for(let r=0;r<10;r++)for(let c=0;c<9;c++){
    const p=board[r]&&board[r][c];if(!p)continue;
    drawPiece(ox+c*cw,oy+r*ch,p);
  }
  if(lastMove){
    const x=ox+lastMove[1]*cw,y=oy+lastMove[0]*ch;
    ctx.strokeStyle='rgba(220,60,30,0.85)';ctx.lineWidth=3;
    ctx.beginPath();ctx.arc(x,y,cw*0.42,0,Math.PI*2);ctx.stroke();
  }
  function chessClickHandler(e){
    if(isSpectator||gameOver||myColor!==turn||gameType!=='chess')return;
    const rect=canvas.getBoundingClientRect();
    const mx=(e.clientX-rect.left)*(canvas.width/rect.width);
    const my=(e.clientY-rect.top)*(canvas.height/rect.height);
    const c=Math.round((mx-ox)/cw),r=Math.round((my-oy)/ch);
    if(r<0||r>=10||c<0||c>=9)return;
    if(!window._chessSelected){
      const p=board[r]&&board[r][c];if(!p)return;
      const pc=p===p.toUpperCase()?2:1;if(pc!==myColor)return;
      window._chessSelected=[r,c];drawBoard();
      const x2=ox+c*cw,y2=oy+r*ch;
      ctx.strokeStyle='#5c9ded';ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(x2,y2,cw*0.48,0,Math.PI*2);ctx.stroke();
    } else {
      const [fr,fc]=window._chessSelected;window._chessSelected=null;
      if(fr===r&&fc===c){drawBoard();return}
      sendMove({type:'move',fr,fc,tr:r,tc:c});
    }
  }
  canvas.removeEventListener('click',window._chessClickBound);
  window._chessClickBound=chessClickHandler;
  canvas.addEventListener('click',chessClickHandler);
}
function drawIntlChess(){
  const cw=64,ox=40,oy=40;
  canvas.width=8*cw+ox*2;canvas.height=8*cw+oy*2;
  const isLight=document.documentElement.getAttribute('data-theme')==='light';
  ctx.fillStyle=isLight?'#f0e6d2':'#2a1800';ctx.fillRect(0,0,canvas.width,canvas.height);
  for(let r=0;r<8;r++)for(let c=0;c<8;c++){
    ctx.fillStyle=(r+c)%2===0?(isLight?'#f0d9b5':'#b58863'):(isLight?'#b58863':'#f0d9b5');
    ctx.fillRect(ox+c*cw,oy+r*cw,cw,cw);
  }
  const pieceChars={K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
  for(let r=0;r<8;r++)for(let c=0;c<8;c++){
    const p=board[r]&&board[r][c];if(!p)continue;
    const x=ox+c*cw+cw/2,y=oy+r*cw+cw/2;
    const isWhite=p===p.toUpperCase();
    ctx.font=`bold ${cw*0.65}px serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillStyle=isWhite?'#fff':'#000';
    ctx.fillText(pieceChars[p]||'',x,y+2);
  }
  if(lastMove){
    const x=ox+lastMove[1]*cw,y=oy+lastMove[0]*cw;
    ctx.strokeStyle='rgba(220,60,30,0.85)';ctx.lineWidth=3;
    ctx.strokeRect(x+2,y+2,cw-4,cw-4);
  }
}
canvas.removeEventListener('click',window._intlChessClickBound);
window._intlChessClickBound=function(e){
  if(isSpectator||gameOver||myColor!==turn||gameType!=='intl_chess')return;
  const rect=canvas.getBoundingClientRect();
  const mx=(e.clientX-rect.left)*(canvas.width/rect.width);
  const my=(e.clientY-rect.top)*(canvas.height/rect.height);
  const cw=64,ox=40,oy=40;
  const c=Math.floor((mx-ox)/cw),r=Math.floor((my-oy)/cw);
  if(r<0||r>=8||c<0||c>=8)return;
  if(!window._intlChessSelected){
    const p=board[r]&&board[r][c];if(!p)return;
    const pc=p===p.toUpperCase()?1:2;if(pc!==myColor)return;
    window._intlChessSelected=[r,c];drawBoard();
    ctx.strokeStyle='#5c9ded';ctx.lineWidth=3;
    ctx.strokeRect(ox+c*cw+2,oy+r*cw+2,cw-4,cw-4);
  } else {
    const [fr,fc]=window._intlChessSelected;window._intlChessSelected=null;
    if(fr===r&&fc===c){drawBoard();return}
    const src=board[fr]&&board[fr][fc];
    // 兵走到底线：先弹升变选择，选完再带 special 发送
    if((src==='P'&&r===0)||(src==='p'&&r===7)){openPromotionDialog(fr,fc,r,c,src==='P');return}
    sendMove({type:'move',fr,fc,tr:r,tc:c});
  }
};
canvas.addEventListener('click',window._intlChessClickBound);

// ==================== 国际象棋兵升变选择 ====================
let _promoPending=null;
window.openPromotionDialog=function(fr,fc,tr,tc,isWhite){
  _promoPending={fr,fc,tr,tc};
  const chars=isWhite?{q:'♕',r:'♖',b:'♗',n:'♘'}:{q:'♛',r:'♜',b:'♝',n:'♞'};
  const names={q:'后',r:'车',b:'象',n:'马'};
  const box=document.getElementById('promotion-choices');
  box.innerHTML='';
  ['q','r','b','n'].forEach(code=>{
    const btn=document.createElement('button');
    btn.innerHTML='<span style="font-size:30px;line-height:1.1">'+chars[code]+'</span><span style="display:block;font-size:12px;margin-top:2px">'+names[code]+'</span>';
    btn.style.cssText='flex:1;min-width:0;padding:10px 0;border:1px solid var(--border-color);border-radius:10px;background:#f0d9b5;color:'+(isWhite?'#fff':'#111')+';cursor:pointer;transition:.15s;'+(isWhite?'text-shadow:0 1px 2px rgba(0,0,0,.85);':'');
    btn.onmouseenter=function(){btn.style.borderColor='var(--accent-blue)';btn.style.transform='translateY(-2px)'};
    btn.onmouseleave=function(){btn.style.borderColor='var(--border-color)';btn.style.transform='none'};
    btn.onclick=function(){window.choosePromotion(code)};
    box.appendChild(btn);
  });
  document.getElementById('promotion-dialog').style.display='flex';
};
window.choosePromotion=function(code){
  if(!_promoPending)return;
  const m=_promoPending;_promoPending=null;
  document.getElementById('promotion-dialog').style.display='none';
  if(ws&&ws.readyState===1)ws.send(JSON.stringify({type:'move',fr:m.fr,fc:m.fc,tr:m.tr,tc:m.tc,special:code}));
};
window.cancelPromotion=function(){
  _promoPending=null;
  document.getElementById('promotion-dialog').style.display='none';
  drawBoard();
};
canvas.addEventListener('click',e=>{
  if(isSpectator||gameOver||myColor!==turn||gameType==='chess'||gameType==='intl_chess')return;
  const rect=canvas.getBoundingClientRect();
  const mx=(e.clientX-rect.left)*(canvas.width/rect.width);
  const my=(e.clientY-rect.top)*(canvas.height/rect.height);
  if(gameType==='go'){
    const sz=boardSize;
    const cellW=parseFloat(canvas.width-PAD*2)/(sz-1);
    const c=Math.round((mx-PAD)/cellW),r=Math.round((my-PAD)/cellW);
    if(r<0||r>=sz||c<0||c>=sz)return;
    if(board[r]&&board[r][c]!==0)return;
    sendMove({type:'move',r,c});
  } else {
    const sz=boardSize;
    const c=Math.round((mx-PAD)/CELL),r=Math.round((my-PAD)/CELL);
    if(r<0||r>=sz||c<0||c>=sz)return;
    if(board[r]&&board[r][c]!==0)return;
    sendMove({type:'move',r,c});
  }
});
canvas.addEventListener('mousemove',e=>{
  if(isSpectator||gameOver||myColor!==turn||gameType==='chess'||gameType==='intl_chess'){canvas.style.cursor='not-allowed';return}
  canvas.style.cursor='pointer';
});

function setupNotifs(){
  let notifOpen=false;
  window.toggleNotifPanel=function(){
    notifOpen=!notifOpen;
    document.getElementById('notif-panel').style.display=notifOpen?'block':'none';
    if(notifOpen)loadNotifs();
  };
  window.markAllRead=function(){apiFetch('/api/notifs/read',{method:'POST',body:JSON.stringify({})});loadNotifs()};
  window.loadNotifs=function(){
    apiFetch('/api/notifs').then(data=>{
      const badge=document.getElementById('notif-badge');
      if(data.unread>0){badge.style.display='block';badge.textContent=data.unread}
      else{badge.style.display='none'}
      const el=document.getElementById('notif-list');
      if(!data.notifs.length){el.innerHTML='<div style="padding:20px;text-align:center;color:var(--text-muted)">暂无消息</div>';return}
      el.innerHTML=data.notifs.map(n=>`<div class="notif-item" style="${n.read?'opacity:0.6':''}">
        <div style="font-size:13px;font-weight:bold;margin-bottom:3px">${escapeHtml(n.title)}</div>
        <div class="notif-content">${escapeHtml(n.content)}</div>
        <div class="notif-time">${new Date(n.time).toLocaleString('zh-CN')}</div>
      </div>`).join('');
    });
  };
  window.onNewNotif=function(){const b=document.getElementById('notif-badge');const c=parseInt(b.textContent)||0;b.style.display='block';b.textContent=c+1;if(notifOpen)loadNotifs()};
}
setupNotifs();

// ==================== 私信系统 ====================
let dmOpen=false, dmConvOpen=false, currentDmUser='';
window.toggleDmPanel=function(){
  dmOpen=!dmOpen;
  document.getElementById('dm-panel').style.display=dmOpen?'block':'none';
  if(dmOpen)loadDmInbox();
};
window.loadDmInbox=function(){
  apiFetch('/api/dm/inbox').then(data=>{
    const badge=document.getElementById('dm-badge');
    const totalUnread=data.conversations.reduce((s,c)=>s+c.unread,0);
    if(totalUnread>0){badge.style.display='block';badge.textContent=totalUnread}
    else{badge.style.display='none'}
    const el=document.getElementById('dm-list');
    if(!data.conversations.length){el.innerHTML='<div style="padding:20px;text-align:center;color:var(--text-muted)">暂无私信</div>';return}
    el.innerHTML=data.conversations.map(c=>{
      const time=new Date(c.lastTime).toLocaleString('zh-CN');
      const unreadBadge=c.unread>0?`<span class="notif-unread">${c.unread}</span>`:'';
      return `<div onclick="openDmConversation(${escapeHtml(JSON.stringify(c.username))})" class="notif-item" style="display:flex;justify-content:space-between;align-items:center">
        <div style="overflow:hidden">
          <div style="font-size:13px;font-weight:bold;margin-bottom:3px">${escapeHtml(c.username)}${unreadBadge}</div>
          <div class="dm-preview">${escapeHtml(c.lastContent)}</div>
        </div>
        <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;margin-left:8px">${time}</div>
      </div>`;
    }).join('');
  }).catch(()=>{});
};
window.openDmConversation=function(username){
  currentDmUser=username;
  dmConvOpen=true;
  document.getElementById('dm-conversation-dialog').style.display='flex';
  document.getElementById('dm-conv-title').textContent='与 '+username+' 的对话';
  loadDmMessages(username);
  // 标记已读
  apiFetch('/api/dm/read',{method:'POST',body:JSON.stringify({with:username})}).then(()=>loadDmInbox()).catch(()=>{});
};
window.loadDmMessages=function(username){
  apiFetch('/api/dm/conversation/'+encodeURIComponent(username)).then(data=>{
    const el=document.getElementById('dm-conv-messages');
    if(!data.messages.length){el.innerHTML='<div style="text-align:center;color:var(--text-muted);padding:20px">暂无消息</div>';return}
    el.innerHTML=data.messages.map(m=>{
      const isMe=m.from===currentUser;
      const time=new Date(m.time).toLocaleString('zh-CN');
      return `<div style="margin-bottom:10px;text-align:${isMe?'right':'left'}">
        <div class="${isMe?'dm-bubble-me':'dm-bubble-them'}">${escapeHtml(m.content)}</div>
        <div style="font-size:10px;color:var(--text-muted);margin-top:2px">${time}</div>
      </div>`;
    }).join('');
    el.scrollTop=el.scrollHeight;
  }).catch(()=>{});
};
window.sendDmMsg=function(){
  const input=document.getElementById('dm-conv-input');
  const content=input.value.trim();
  if(!content||!currentDmUser)return;
  apiFetch('/api/dm/send',{method:'POST',body:JSON.stringify({to:currentDmUser,content})}).then(()=>{
    input.value='';
    loadDmMessages(currentDmUser);
  }).catch(e=>alert(e.message));
};
window.closeDmConversation=function(){
  dmConvOpen=false;currentDmUser='';
  document.getElementById('dm-conversation-dialog').style.display='none';
};
window.openNewDmDialog=function(){
  document.getElementById('new-dm-dialog').style.display='flex';
  document.getElementById('new-dm-to').value='';
  document.getElementById('new-dm-content').value='';
};
window.closeNewDmDialog=function(){
  document.getElementById('new-dm-dialog').style.display='none';
};
window.submitNewDm=function(){
  const to=document.getElementById('new-dm-to').value.trim();
  const content=document.getElementById('new-dm-content').value.trim();
  if(!to||!content){alert('请填写收件人和内容');return}
  apiFetch('/api/dm/send',{method:'POST',body:JSON.stringify({to,content})}).then(()=>{
    closeNewDmDialog();
    if(dmOpen)loadDmInbox();
    if(dmConvOpen&&currentDmUser===to)loadDmMessages(to);
  }).catch(e=>alert(e.message));
};
window.openFeedbackDialog=function(){
  document.getElementById('feedback-dialog').style.display='flex';
  document.getElementById('feedback-input').value='';
  document.getElementById('feedback-msg').textContent='';
  ensureTurnstile('feedback','feedback-turnstile');
};
window.closeFeedbackDialog=function(){
  document.getElementById('feedback-dialog').style.display='none';
};
window.submitFeedback=function(){
  const content=document.getElementById('feedback-input').value.trim();
  const msgEl=document.getElementById('feedback-msg');
  if(!content){msgEl.textContent='请输入反馈内容';msgEl.style.color='#e74c3c';return}
  const turnstileToken=getTurnstileToken('feedback');
  if(window.turnstile&&_turnstileWidgets['feedback']!==undefined&&!turnstileToken){
    msgEl.textContent='请先完成人机验证';msgEl.style.color='#e74c3c';return;
  }
  apiFetch('/api/feedback',{method:'POST',body:JSON.stringify({content,turnstileToken})}).then(()=>{
    msgEl.textContent='反馈已提交，管理员回复后会通过站内通知告知';
    msgEl.style.color='#2ecc71';
    document.getElementById('feedback-input').value='';
    setTimeout(()=>closeFeedbackDialog(),1500);
  }).catch(e=>{
    msgEl.textContent=e.message;msgEl.style.color='#e74c3c';
    resetTurnstile('feedback');
  });
};
window.onNewDm=function(from){
  const b=document.getElementById('dm-badge');
  const c=parseInt(b.textContent)||0;
  b.style.display='block';b.textContent=c+1;
  if(dmOpen)loadDmInbox();
  if(dmConvOpen&&currentDmUser===from){
    loadDmMessages(from);
    apiFetch('/api/dm/read',{method:'POST',body:JSON.stringify({with:from})}).catch(()=>{});
  }
};

// 定期检查未读私信数
setInterval(()=>{
  if(token)apiFetch('/api/dm/unread').then(d=>{
    const b=document.getElementById('dm-badge');
    if(d.count>0){b.style.display='block';b.textContent=d.count}
    else{b.style.display='none'}
  }).catch(()=>{});
},30000);

function selectReportType(btn){document.querySelectorAll('#report-type-btns button').forEach(b=>{b.classList.remove('selected');b.style.borderColor='#333';b.style.color='#ccc'});btn.classList.add('selected');btn.style.borderColor='#e74c3c';btn.style.color='#fff'}
const reportTypeNames={boost:'刷胜率/放水',cheat:'使用外挂',abuse:'恶意行为',other:'其他'};
function showReportDialog(){
  const opp=playerNames[myColor===1?2:1];if(!opp){alert('对手尚未加入，暂无法举报');return}
  reportScreenshot='';document.getElementById('screenshot-preview').innerHTML='';document.getElementById('report-detail').value='';
  document.querySelectorAll('#report-type-btns button').forEach(b=>{b.classList.remove('selected');b.style.borderColor='#333';b.style.color='#ccc'});
  document.getElementById('report-dialog').classList.add('show');
  document.getElementById('report-target-name').textContent='举报：'+opp;
  ensureTurnstile('report','report-turnstile');
}
function closeReportDialog(){document.getElementById('report-dialog').classList.remove('show')}
function captureBoard(){reportScreenshot=canvas.toDataURL('image/png');document.getElementById('screenshot-preview').innerHTML=`<img src="${reportScreenshot}" style="max-width:100%;max-height:200px;border-radius:6px;border:1px solid #333">`}
function previewScreenshot(input){if(input.files&&input.files[0]){const r=new FileReader();r.onload=e=>{reportScreenshot=e.target.result;document.getElementById('screenshot-preview').innerHTML=`<img src="${reportScreenshot}" style="max-width:100%;max-height:200px;border-radius:6px;border:1px solid #333">`};r.readAsDataURL(input.files[0])}}
async function submitReport(){
  const target=playerNames[myColor===1?2:1];if(!target)return;
  const rt=document.querySelector('#report-type-btns button.selected');
  if(!rt){alert('请选择举报类型');return}
  if(!reportScreenshot){alert('请上传截图');return}
  const detail=document.getElementById('report-detail').value.trim();
  const turnstileToken=getTurnstileToken('report');
  if(window.turnstile&&_turnstileWidgets['report']!==undefined&&!turnstileToken){
    alert('请先完成人机验证');
    return;
  }
  console.log('[turnstile] 举报token长度:', turnstileToken.length, 'widget:', _turnstileWidgets['report']);
  try{
    await apiFetch('/api/report',{method:'POST',body:JSON.stringify({target,reason:detail||rt.dataset.type,reasonType:rt.dataset.type,screenshot:reportScreenshot,turnstileToken})});
    alert('举报已提交');closeReportDialog();
  }catch(e){
    alert(e.message);
    resetTurnstile('report');
  }
}
function loadProfile(username){
  const el=document.getElementById('profile-content');
  const isMe=username===currentUser;
  // 本人额外拉 /api/me 取绑定邮箱与无密码状态（profile 公开接口不返回 email）
  Promise.all([
    apiFetch('/api/profile/'+encodeURIComponent(username)),
    isMe?apiFetch('/api/me').catch(()=>({email:'',passwordless:false,passkeys:[],twoFA:{totp:false,email:false,passkey:false},oauth:{github:false,qq:false}})):Promise.resolve(null)
  ]).then(([u,me])=>{
    el.innerHTML=`<div class="profile-header"><div class="avatar">${escapeHtml(u.username[0].toUpperCase())}</div><div><div class="profile-name">${escapeHtml(u.username)}</div><div class="profile-date">注册于 ${new Date(u.createdAt).toLocaleDateString('zh-CN')}</div></div></div>
    <div class="stat-grid"><div class="stat-box stat-wins"><div class="stat-val">${u.wins}</div><div class="stat-label">胜</div></div><div class="stat-box stat-losses"><div class="stat-val">${u.losses}</div><div class="stat-label">负</div></div><div class="stat-box"><div class="stat-val">${u.games}</div><div class="stat-label">总场</div></div><div class="stat-box stat-rate"><div class="stat-val">${u.winRate}%</div><div class="stat-label">胜率</div></div></div>
    <div class="profile-label" style="margin-top:4px;">棋类积分</div>
    <div class="stat-grid rating-grid">${[['gomoku','五子棋'],['go','围棋'],['chess','中国象棋'],['intl_chess','国际象棋']].map(([k,label])=>{
      const r=u.ratings?.[k] ?? 1200; const ri=getRankInfo(r);
      return `<div class="stat-box"><div class="stat-val" style="font-size:18px;">${r}</div><div style="font-size:11px;color:${ri.color};margin-top:2px;">${ri.icon} ${ri.name}</div><div class="stat-label">${label}</div></div>`;
    }).join('')}</div>
    ${u.reportCount>0?`<div class="profile-warn">⚠ 该用户被举报 ${u.reportCount} 次</div>`:''}
    ${!isMe?`<button onclick="openDmConversation(${escapeHtml(JSON.stringify(u.username))})" class="profile-btn-dm">📩 发送私信</button>`:''}
    ${isMe?`
    <div style="margin-top:20px;display:flex;flex-direction:column;gap:10px;">
      <div onclick="toggleProfileSection('security')" style="display:flex;justify-content:space-between;align-items:center;padding:14px 16px;background:var(--bg-input);border-radius:10px;cursor:pointer;border:1px solid var(--border-color);">
        <span style="font-weight:bold;">🔒 账户安全</span>
        <span id="security-arrow" style="color:var(--text-muted);transition:transform 0.3s;">▶</span>
      </div>
      <div id="security-section" class="collapsible-section" style="overflow:hidden;max-height:0;opacity:0;transition:max-height 0.4s cubic-bezier(0.4,0,0.2,1),opacity 0.3s ease,padding 0.3s;padding:0 16px;background:var(--bg-input);border-radius:10px;border:1px solid var(--border-color);">
        <div>
          <div class="sec-item" data-tab="user" onclick="toggleSecurityTab('user')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>👤 修改用户名</span><span style="color:var(--text-muted);font-size:12px;">▸</span></div>
          <div id="stab-user" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <input type="text" id="new-username" placeholder="新用户名" maxlength="10" class="profile-input">
            <input type="password" id="username-pw" placeholder="输入密码确认" class="profile-input">
            <button onclick="changeUsername()" class="profile-btn-primary">修改用户名</button>
          </div>
          <div class="sec-item" data-tab="pw" onclick="toggleSecurityTab('pw')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>🔑 修改密码</span><span style="color:var(--text-muted);font-size:12px;">▸</span></div>
          <div id="stab-pw" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <input type="password" id="old-pw" placeholder="原密码" class="profile-input">
            <input type="password" id="new-pw" placeholder="新密码" class="profile-input">
            <input type="password" id="new-pw2" placeholder="确认新密码" class="profile-input">
            <button onclick="changePassword()" class="profile-btn-primary">修改密码</button>
          </div>
          <div class="sec-item" data-tab="email" onclick="toggleSecurityTab('email')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>📧 邮箱</span><span style="color:var(--text-muted);font-size:12px;">${me&&me.email?'已绑定':'未绑定'} ▸</span></div>
          <div id="stab-email" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <label class="profile-label">绑定邮箱${me&&me.email?`（${escapeHtml(me.email)}）`:''}</label>
            <input type="text" id="bind-email" placeholder="邮箱地址" maxlength="64" class="profile-input">
            <div style="display:flex;gap:8px;">
              <input type="text" id="bind-code" placeholder="验证码" maxlength="6" class="profile-input" style="flex:1;min-width:0;margin-bottom:0;">
              <button id="bind-send-btn" onclick="sendBindCode()" class="profile-btn-primary" style="width:auto;padding:0 12px;white-space:nowrap;margin-bottom:0;">发送验证码</button>
            </div>
            <div id="bind-turnstile" style="margin:8px 0"></div>
            <button onclick="bindEmail()" class="profile-btn-primary" style="margin-top:8px;">${me&&me.email?'换绑邮箱':'绑定邮箱'}</button>
          </div>
          <div class="sec-item" data-tab="pl" onclick="toggleSecurityTab('pl')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>🚫 无密码模式</span><span style="color:var(--text-muted);font-size:12px;">${me&&me.passwordless?'已开启':'已关闭'} ▸</span></div>
          <div id="stab-pl" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <p style="font-size:12px;color:var(--text-muted);margin:0 0 8px;">${me&&me.passwordless?'已禁用密码登录，仅可用邮箱+验证码登录':'绑定邮箱后即可用验证码登录；开启后将禁用密码登录'}</p>
            <input type="text" id="pl-code" placeholder="邮箱验证码（发送至绑定邮箱）" maxlength="6" class="profile-input">
            <div style="display:flex;gap:8px;">
              <button id="pl-send-btn" onclick="sendPasswordlessCode()" class="profile-btn-primary" style="flex:1;margin-bottom:0;">发送验证码</button>
            </div>
            <div id="pl-turnstile" style="margin:8px 0"></div>
            ${me&&me.passwordless?`<input type="password" id="pl-new-pw" placeholder="设置新密码（至少4位）" class="profile-input">`:''}
            <button onclick="togglePasswordless()" class="profile-btn-primary">${me&&me.passwordless?'关闭并设置新密码':'开启无密码模式'}</button>
          </div>
          <div class="sec-item" data-tab="pk" onclick="toggleSecurityTab('pk')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>🔑 Passkey</span><span style="color:var(--text-muted);font-size:12px;">${(me&&me.passkeys&&me.passkeys.length)||0} 个 ▸</span></div>
          <div id="stab-pk" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <p style="font-size:12px;color:var(--text-muted);margin:0 0 8px;">用指纹/面容/Windows Hello 登录，无需密码</p>
            ${(me&&me.passkeys||[]).map(p=>`
            <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-top:1px solid var(--border-color);font-size:13px;">
              <span>${escapeHtml(p.label||'Passkey')}<span style="color:var(--text-muted);font-size:11px;"> · ${p.createdAt?new Date(p.createdAt).toLocaleDateString('zh-CN'):''}</span></span>
              <button onclick="deletePasskey('${escapeHtml(p.credentialId)}')" style="background:none;border:none;color:var(--accent-red);cursor:pointer;font-size:12px;">删除</button>
            </div>`).join('')}
            <button onclick="addPasskey()" class="profile-btn-primary" style="margin-top:8px;">＋ 添加 Passkey</button>
          </div>
          <div class="sec-item" data-tab="2fa" onclick="toggleSecurityTab('2fa')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>🛡 两步验证</span><span style="color:var(--text-muted);font-size:12px;">${(me&&me.twoFA?((me.twoFA.totp?1:0)+(me.twoFA.email?1:0)+(me.twoFA.passkey?1:0)):0)?((me.twoFA.totp?1:0)+(me.twoFA.email?1:0)+(me.twoFA.passkey?1:0))+' 种已开启':'未开启'} ▸</span></div>
          <div id="stab-2fa" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <p style="font-size:12px;color:var(--text-muted);margin:0 0 8px;">密码登录后需再验证一步；可同时开启多种方式。操作需输入当前密码。</p>
            <input type="password" id="tfa-pw" placeholder="当前密码（操作确认）" class="profile-input">
            <div style="border-top:1px solid var(--border-color);padding-top:10px;margin-top:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;gap:8px;">
                <span>验证器 App（Google Authenticator 等）<br><span style="color:var(--text-muted);font-size:11px;">${me&&me.twoFA&&me.twoFA.totp?'已开启':'未开启'}</span></span>
                ${me&&me.twoFA&&me.twoFA.totp
                  ? `<button onclick="tfaToggle('totp',false)" class="profile-btn-danger" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">关闭</button>`
                  : `<button onclick="tfaSetup()" class="profile-btn-primary" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">设置</button>`}
              </div>
              <div id="tfa-totp-setup" style="display:none;margin-top:10px;">
                <img id="tfa-qr" alt="" style="width:150px;height:150px;display:none;border-radius:8px;background:#fff;padding:6px;">
                <p style="font-size:12px;margin:8px 0 4px;">或手动输入密钥：<code id="tfa-secret" style="word-break:break-all;font-size:11px;"></code></p>
                <input type="text" id="tfa-setup-code" placeholder="输入 App 显示的6位数字" maxlength="6" class="profile-input">
                <button onclick="tfaVerifyTotp()" class="profile-btn-primary">确认开启</button>
              </div>
            </div>
            <div style="border-top:1px solid var(--border-color);padding-top:10px;margin-top:10px;display:flex;justify-content:space-between;align-items:center;font-size:13px;gap:8px;">
              <span>邮箱验证码<br><span style="color:var(--text-muted);font-size:11px;">${me&&me.twoFA&&me.twoFA.email?'已开启':'未开启'}${me&&me.email?'':'（需先绑定邮箱）'}</span></span>
              <button onclick="tfaToggle('email',${!(me&&me.twoFA&&me.twoFA.email)})" class="${me&&me.twoFA&&me.twoFA.email?'profile-btn-danger':'profile-btn-primary'}" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">${me&&me.twoFA&&me.twoFA.email?'关闭':'开启'}</button>
            </div>
            <div style="border-top:1px solid var(--border-color);padding-top:10px;margin-top:10px;display:flex;justify-content:space-between;align-items:center;font-size:13px;gap:8px;">
              <span>Passkey<br><span style="color:var(--text-muted);font-size:11px;">${me&&me.twoFA&&me.twoFA.passkey?'已开启':'未开启'}${me&&me.passkeys&&me.passkeys.length?'':'（需先添加 Passkey）'}</span></span>
              <button onclick="tfaToggle('passkey',${!(me&&me.twoFA&&me.twoFA.passkey)})" class="${me&&me.twoFA&&me.twoFA.passkey?'profile-btn-danger':'profile-btn-primary'}" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">${me&&me.twoFA&&me.twoFA.passkey?'关闭':'开启'}</button>
            </div>
          </div>
          <div class="sec-item" data-tab="oa" onclick="toggleSecurityTab('oa')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;border-bottom:1px solid var(--border-color);font-size:14px;"><span>🔗 第三方账号</span><span style="color:var(--text-muted);font-size:12px;">${me&&me.oauth?((me.oauth.github?1:0)+(me.oauth.qq?1:0))?((me.oauth.github?1:0)+(me.oauth.qq?1:0))+' 个已绑':'未绑定':'未绑定'} ▸</span></div>
          <div id="stab-oa" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <p style="font-size:12px;color:var(--text-muted);margin:0 0 8px;">绑定后可用第三方账号直接登录（首次登录过会自动建号）</p>
            <input type="password" id="oa-pw" placeholder="解绑需输入当前密码" class="profile-input">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;gap:8px;border-top:1px solid var(--border-color);padding-top:10px;">
              <span>GitHub<br><span style="color:var(--text-muted);font-size:11px;">${me&&me.oauth&&me.oauth.github?'已绑定':'未绑定'}</span></span>
              ${me&&me.oauth&&me.oauth.github
                ? `<button onclick="oauthUnbind('github')" class="profile-btn-danger" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">解绑</button>`
                : `<button onclick="oauthBind('github')" class="profile-btn-primary" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">绑定</button>`}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;gap:8px;border-top:1px solid var(--border-color);padding-top:10px;margin-top:10px;">
              <span>QQ<br><span style="color:var(--text-muted);font-size:11px;">${me&&me.oauth&&me.oauth.qq?'已绑定':'未绑定'}</span></span>
              ${me&&me.oauth&&me.oauth.qq
                ? `<button onclick="oauthUnbind('qq')" class="profile-btn-danger" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">解绑</button>`
                : `<button onclick="oauthBind('qq')" class="profile-btn-primary" style="width:auto;padding:6px 12px;font-size:12px;margin:0;">绑定</button>`}
            </div>
          </div>
          <div class="sec-item" data-tab="del" onclick="toggleSecurityTab('del')" style="display:flex;justify-content:space-between;align-items:center;padding:11px 2px;cursor:pointer;font-size:14px;color:var(--accent-red);"><span>🗑 注销账号</span><span style="font-size:12px;">▸</span></div>
          <div id="stab-del" class="sec-panel" style="display:none;padding:12px 0 6px;">
            <p style="font-size:12px;color:var(--text-muted);margin:0 0 10px;">注销为软删除，之后凭正确密码重新登录可恢复账号。</p>
            <button onclick="deleteAccount()" class="profile-btn-danger">注销账号</button>
          </div>
        </div>
        <div id="settings-msg" style="text-align:center;font-size:13px;min-height:18px;margin-top:8px;"></div>
      </div>

      <div onclick="toggleProfileSection('games')" style="display:flex;justify-content:space-between;align-items:center;padding:14px 16px;background:var(--bg-input);border-radius:10px;cursor:pointer;border:1px solid var(--border-color);">
        <span style="font-weight:bold;">🎮 最近对局记录</span>
        <span id="games-arrow" style="color:var(--text-muted);transition:transform 0.3s;">▶</span>
      </div>
      <div id="games-section" class="collapsible-section" style="overflow:hidden;max-height:0;opacity:0;transition:max-height 0.4s cubic-bezier(0.4,0,0.2,1),opacity 0.3s ease,padding 0.3s;padding:0 16px;background:var(--bg-input);border-radius:10px;border:1px solid var(--border-color);">
        <div id="my-games-list"></div>
      </div>
    </div>
    `:''}`;
    // innerHTML 重建后旧 Turnstile widget 已失效，清掉让下次展开时重新渲染
    if(isMe&&typeof _turnstileWidgets!=='undefined'){delete _turnstileWidgets['bind'];delete _turnstileWidgets['pl'];}
  }).catch(()=>{el.innerHTML='<p style="text-align:center;color:var(--text-muted)">加载失败</p>'});
}
function toggleProfileSection(name){
  const section=document.getElementById(name+'-section');
  const arrow=document.getElementById(name+'-arrow');
  const isOpen=section.style.maxHeight&&section.style.maxHeight!=='0px';
  if(!isOpen){
    section.style.maxHeight=section.scrollHeight+'px';
    section.style.opacity='1';
    section.style.padding='16px';
    arrow.style.transform='rotate(90deg)';
    if(name==='games')loadMyGames();
    // 动画结束后放开为 none：内部二级面板/Turnstile/列表变化时自由增高，不再裁切
    clearTimeout(section._fitTimer);
    section._fitTimer=setTimeout(()=>{
      if(section.style.maxHeight&&section.style.maxHeight!=='0px')section.style.maxHeight='none';
    },450);
  }else{
    // 从 none 收起：先取实际高度，再动画到 0
    if(section.style.maxHeight==='none')section.style.maxHeight=section.scrollHeight+'px';
    section.style.opacity='0';
    section.style.padding='0 16px';
    arrow.style.transform='rotate(0deg)';
    requestAnimationFrame(()=>{section.style.maxHeight='0';});
  }
}
// 账户安全二级菜单：手风琴式，一次只开一个子面板
function toggleSecurityTab(name){
  const section=document.getElementById('security-section');
  if(!section)return;
  const panel=document.getElementById('stab-'+name);
  const willOpen=panel.style.display!=='block';
  section.querySelectorAll('.sec-panel').forEach(p=>p.style.display='none');
  section.querySelectorAll('.sec-item').forEach(it=>{const s=it.lastElementChild;if(s)s.textContent='▸';});
  if(willOpen){
    panel.style.display='block';
    const item=section.querySelector('.sec-item[data-tab="'+name+'"]');
    if(item&&item.lastElementChild)item.lastElementChild.textContent='▾';
    // 外层若仍是动画中的固定高度，立即放开，避免子面板被裁切
    if(section.style.maxHeight&&section.style.maxHeight!=='0px'&&section.style.maxHeight!=='none')section.style.maxHeight='none';
    // 面板可见后再渲染人机验证（容器必须可见；已有 widget 则保留已验证 token）
    if(name==='email'&&typeof _turnstileWidgets!=='undefined'&&_turnstileWidgets['bind']===undefined)ensureTurnstile('bind','bind-turnstile');
    if(name==='pl'&&typeof _turnstileWidgets!=='undefined'&&_turnstileWidgets['pl']===undefined)ensureTurnstile('pl','pl-turnstile');
  }
}
// 加载我的对局记录
let myGamesData = [];
async function loadMyGames(page){
  const el = document.getElementById('my-games-list');
  if(!el) return;
  try {
    const data = await apiFetch('/api/my-games?page='+(page||1)+'&limit=10');
    if(!data.games.length){el.innerHTML='<div style="color:var(--text-muted);text-align:center;padding:20px;">暂无对局记录</div>';return}
    myGamesData = data.games;
    el.innerHTML = data.games.map((g, idx) => {
      const time = new Date(g.time).toLocaleString('zh-CN');
      const gameTypeNames = {gomoku:'五子棋',go:'围棋',chess:'中国象棋',intl_chess:'国际象棋'};
      const gameName = gameTypeNames[g.gameType] || g.gameType;
      const isDraw = g.draw === true;
      const isWin = !isDraw && g.winner === currentUser;
      const opponent = g.winner === currentUser ? g.loser : g.winner;
      const result = isDraw ? '和' : (isWin ? '胜' : (g.winner === '平局' ? '平' : '负'));
      const resultColor = isDraw ? 'var(--accent-yellow)' : (isWin ? 'var(--accent-green)' : (g.winner === '平局' ? 'var(--accent-yellow)' : 'var(--accent-red)'));
      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:var(--bg-input);border-radius:8px;margin-bottom:6px;cursor:pointer;" onclick="showGameDetail(${idx})">
        <div>
          <span style="font-weight:bold;color:${resultColor};">${result}</span>
          <span style="margin-left:8px;">vs ${escapeHtml(opponent)}</span>
          <span style="margin-left:8px;color:var(--text-muted);font-size:12px;">[${gameName}]</span>
        </div>
        <div style="text-align:right;">
          <div style="font-size:12px;color:var(--text-muted);">${g.totalMoves}手</div>
          <div style="font-size:11px;color:var(--text-muted);">${time}</div>
        </div>
      </div>`;
    }).join('');
    // 分页
    if(data.totalPages > 1){
      let pageHtml = '<div style="display:flex;gap:8px;justify-content:center;margin-top:12px;">';
      if(data.page > 1) pageHtml += `<button onclick="loadMyGames(${data.page-1})" style="padding:6px 12px;background:var(--accent-blue);color:#fff;border:none;border-radius:4px;cursor:pointer;">上一页</button>`;
      pageHtml += `<span style="line-height:32px;color:var(--text-muted);font-size:13px;">${data.page}/${data.totalPages}</span>`;
      if(data.page < data.totalPages) pageHtml += `<button onclick="loadMyGames(${data.page+1})" style="padding:6px 12px;background:var(--accent-blue);color:#fff;border:none;border-radius:4px;cursor:pointer;">下一页</button>`;
      pageHtml += '</div>';
      el.innerHTML += pageHtml;
    }
  } catch(e){el.innerHTML='<div style="color:var(--accent-red);text-align:center;">加载失败</div>'}
}
// 显示对局详情（棋盘回放）
function showGameDetail(idx){
  const g = myGamesData[idx];
  if(!g || !g.moves || !g.moves.length) return;
  const dialog = document.createElement('div');
  dialog.id = 'game-detail-dialog';
  dialog.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);z-index:200;display:flex;align-items:center;justify-content:center;';
  dialog.innerHTML = `
    <div style="background:var(--bg-card);border-radius:12px;padding:24px;max-width:700px;width:95%;max-height:90vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <h3>对局详情</h3>
        <span onclick="document.getElementById('game-detail-dialog').remove()" style="cursor:pointer;font-size:20px;color:var(--text-muted);">✕</span>
      </div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;">
        <div>
          <canvas id="replay-canvas" width="320" height="320" style="border-radius:6px;"></canvas>
          <div style="display:flex;gap:8px;margin-top:8px;justify-content:center;">
            <button onclick="replayPrev()" style="padding:6px 16px;background:var(--accent-blue);color:#fff;border:none;border-radius:4px;cursor:pointer;">◀</button>
            <span id="replay-info" style="color:var(--text-muted);font-size:13px;line-height:32px;">0/0</span>
            <button onclick="replayNext()" style="padding:6px 16px;background:var(--accent-blue);color:#fff;border:none;border-radius:4px;cursor:pointer;">▶</button>
          </div>
        </div>
        <div style="flex:1;min-width:200px;max-height:300px;overflow-y:auto;font-size:12px;">
          <table style="width:100%;border-collapse:collapse;">
            <tr style="color:var(--text-muted);border-bottom:1px solid var(--border-color);"><th style="padding:4px;text-align:left;">#</th><th style="padding:4px;text-align:left;">棋手</th><th style="padding:4px;text-align:left;">走法</th></tr>
            ${g.moves.map((m,i)=>{
              const color = g.gameType==='chess'?(m.color===1?'红':'黑'):g.gameType==='intl_chess'?(m.color===1?'白':'黑'):(m.color===1?'黑':'白');
              const colorStyle = m.color===1?'color:#ddd;':'color:var(--accent-yellow);';
              let moveStr = '';
              if(g.gameType==='gomoku'||g.gameType==='go') moveStr=`(${m.r},${m.c})`;
              else if(g.gameType==='chess') moveStr=`(${m.fr},${m.fc})→(${m.tr},${m.tc})`;
              else if(g.gameType==='intl_chess') moveStr=`(${m.fr},${m.fc})→(${m.tr},${m.tc})`;
              if(m.type==='pass') moveStr='Pass';
              return `<tr style="border-bottom:1px solid var(--border-color);"><td style="padding:4px;color:var(--text-muted);">${i+1}</td><td style="padding:4px;${colorStyle}">${color}</td><td style="padding:4px;">${moveStr}</td></tr>`;
            }).join('')}
          </table>
        </div>
      </div>
    </div>`;
  document.body.appendChild(dialog);
  window._replayGame = g;
  window._replayStep = 0;
  drawReplayBoard();
}
function replayPrev(){
  let step = (window._replayStep||1)-1;
  if(step<0) step=0;
  window._replayStep=step;
  drawReplayBoard();
}
function replayNext(){
  const g=window._replayGame;
  if(!g||!g.moves) return;
  let step=(window._replayStep||0)+1;
  if(step>g.moves.length) step=g.moves.length;
  window._replayStep=step;
  drawReplayBoard();
}
function drawReplayBoard(){
  const g=window._replayGame;
  const step=window._replayStep||0;
  const canvas=document.getElementById('replay-canvas');
  if(!canvas||!g) return;
  const ctx=canvas.getContext('2d');
  const info=document.getElementById('replay-info');
  if(info) info.textContent=step+'/'+(g.moves?g.moves.length:0);
  if(g.gameType==='intl_chess'){
    const cw=36,ox=20,oy=20;
    canvas.width=8*cw+ox*2;canvas.height=8*cw+oy*2;
    ctx.fillStyle='#b58863';ctx.fillRect(0,0,canvas.width,canvas.height);
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      ctx.fillStyle=(r+c)%2===0?'#f0d9b5':'#b58863';
      ctx.fillRect(ox+c*cw,oy+r*cw,cw,cw);
    }
    const board=Array.from({length:8},()=>Array(8).fill(''));
    board[0]=['r','n','b','q','k','b','n','r'];board[1]=['p','p','p','p','p','p','p','p'];
    board[6]=['P','P','P','P','P','P','P','P'];board[7]=['R','N','B','Q','K','B','N','R'];
    for(let i=0;i<step&&i<g.moves.length;i++){
      const m=g.moves[i];
      if(m.fr!==undefined){
        const p=board[m.fr][m.fc];board[m.tr][m.tc]=p;board[m.fr][m.fc]='';
        const sp=m.special;
        if(sp==='castle_short'||sp==='castle_long'){
          const rr=m.tr,rf=sp==='castle_short'?7:0,rt=sp==='castle_short'?5:3;
          board[rr][rt]=board[rr][rf];board[rr][rf]='';
        }else if(sp==='en_passant'){
          board[m.fr][m.tc]='';
        }else if(typeof sp==='string'&&['q','r','b','n'].includes(sp.toLowerCase())){
          board[m.tr][m.tc]=m.color===1?sp.toUpperCase():sp.toLowerCase();
        }
      }
    }
    const pieceChars={K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      const p=board[r][c];if(!p)continue;
      ctx.font=`bold ${cw*0.65}px serif`;ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=p===p.toUpperCase()?'#fff':'#000';
      ctx.fillText(pieceChars[p]||'',ox+c*cw+cw/2,oy+r*cw+cw/2+2);
    }
    if(step>0&&g.moves[step-1]){
      const m=g.moves[step-1];
      ctx.strokeStyle='rgba(220,60,30,0.85)';ctx.lineWidth=3;
      ctx.strokeRect(ox+m.tc*cw+2,oy+m.tr*cw+2,cw-4,cw-4);
    }
  } else if(g.gameType==='chess'){
    const cw=30,ox=30,oy=30;
    canvas.width=8*cw+ox*2;canvas.height=9*cw+oy*2;
    ctx.fillStyle='#c8a96e';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle='#6b5230';ctx.lineWidth=1;
    for(let r=0;r<10;r++){ctx.beginPath();ctx.moveTo(ox,oy+r*cw);ctx.lineTo(ox+8*cw,oy+r*cw);ctx.stroke()}
    for(let c=0;c<9;c++){if(c===0||c===8){ctx.beginPath();ctx.moveTo(ox+c*cw,oy);ctx.lineTo(ox+c*cw,oy+9*cw);ctx.stroke()}else{ctx.beginPath();ctx.moveTo(ox+c*cw,oy);ctx.lineTo(ox+c*cw,oy+4*cw);ctx.stroke();ctx.beginPath();ctx.moveTo(ox+c*cw,oy+5*cw);ctx.lineTo(ox+c*cw,oy+9*cw);ctx.stroke()}}
    const board=Array.from({length:10},()=>Array(9).fill(''));
    board[0]=['R','N','B','A','K','A','B','N','R'];board[2][1]='C';board[2][7]='C';for(let c=0;c<9;c+=2)board[3][c]='P';
    board[9]=['r','n','b','a','k','a','b','n','r'];board[7][1]='c';board[7][7]='c';for(let c=0;c<9;c+=2)board[6][c]='p';
    for(let i=0;i<step&&i<g.moves.length;i++){
      const m=g.moves[i];if(m.fr!==undefined){board[m.tr][m.tc]=board[m.fr][m.fc];board[m.fr][m.fc]='';}
    }
    const pieceNames={K:'將',A:'士',B:'象',N:'馬',R:'車',C:'砲',P:'卒',k:'帥',a:'仕',b:'相',n:'馬',r:'車',c:'炮',p:'兵'};
    for(let r=0;r<10;r++)for(let c=0;c<9;c++){
      const p=board[r][c];if(!p)continue;
      const isRed=p===p.toLowerCase();
      ctx.beginPath();ctx.arc(ox+c*cw,oy+r*cw,13,0,Math.PI*2);ctx.fillStyle='#f5ead0';ctx.fill();ctx.strokeStyle='#8b7050';ctx.lineWidth=1.5;ctx.stroke();
      ctx.font='bold 15px "KaiTi","SimKai",serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=isRed?'#c83830':'#2a3a28';ctx.fillText(pieceNames[p]||'',ox+c*cw,oy+r*cw);
    }
    if(step>0&&g.moves[step-1]){
      const m=g.moves[step-1];
      ctx.strokeStyle='rgba(220,60,30,0.85)';ctx.lineWidth=3;
      ctx.strokeRect(ox+m.tc*cw-2,oy+m.tr*cw-2,cw+4,cw+4);
    }
  } else {
    // 五子棋/围棋
    const sz=g.gameType==='go'?19:15;
    const cellW=Math.min(16,Math.floor(300/(sz-1)));
    canvas.width=cellW*(sz-1)+56;canvas.height=canvas.width;
    ctx.fillStyle='#c8a96e';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle='#6b5230';ctx.lineWidth=1;
    for(let i=0;i<sz;i++){ctx.beginPath();ctx.moveTo(28,28+i*cellW);ctx.lineTo(28+(sz-1)*cellW,28+i*cellW);ctx.stroke();ctx.beginPath();ctx.moveTo(28+i*cellW,28);ctx.lineTo(28+i*cellW,28+(sz-1)*cellW);ctx.stroke()}
    const board=Array.from({length:sz},()=>Array(sz).fill(0));let lastR=-1,lastC=-1;
    // 围棋回放：落子后提掉无气的对方棋子
    const goRemoveDead=(r,c)=>{
      const opp=board[r][c]===1?2:1,dirs=[[1,0],[-1,0],[0,1],[0,-1]];
      const flood=(sr,sc)=>{
        const grp=[],seen=new Set(),st=[[sr,sc]];let lib=false;
        while(st.length){const[cr,cc]=st.pop(),k=cr+','+cc;if(seen.has(k))continue;seen.add(k);grp.push([cr,cc]);
          for(const[dr,dc]of dirs){const nr=cr+dr,nc=cc+dc;if(nr<0||nc<0||nr>=sz||nc>=sz)continue;const v=board[nr][nc];
            if(v===0)lib=true;else if(v===opp&&!seen.has(nr+','+nc))st.push([nr,nc]);}}
        return[grp,lib];
      };
      for(const[dr,dc]of dirs){const nr=r+dr,nc=c+dc;if(nr<0||nc<0||nr>=sz||nc>=sz)continue;
        if(board[nr][nc]===opp){const[grp,lib]=flood(nr,nc);if(!lib)for(const[gr,gc]of grp)board[gr][gc]=0;}}
    };
    for(let i=0;i<step&&i<g.moves.length;i++){
      const m=g.moves[i];if(m.r!==undefined&&m.c!==undefined){board[m.r][m.c]=m.color;if(g.gameType==='go')goRemoveDead(m.r,m.c);lastR=m.r;lastC=m.c;}
    }
    const stoneR=cellW*0.43;
    for(let r=0;r<sz;r++)for(let c=0;c<sz;c++){
      if(board[r][c]){const x=28+c*cellW,y=28+r*cellW;ctx.beginPath();ctx.arc(x,y,stoneR,0,Math.PI*2);const g2=ctx.createRadialGradient(x-stoneR*0.2,y-stoneR*0.2,stoneR*0.1,x,y,stoneR);if(board[r][c]===1){g2.addColorStop(0,'#444');g2.addColorStop(1,'#000')}else{g2.addColorStop(0,'#fff');g2.addColorStop(1,'#ccc')}ctx.fillStyle=g2;ctx.fill();}
    }
    if(lastR>=0){ctx.beginPath();ctx.arc(28+lastC*cellW,28+lastR*cellW,4,0,Math.PI*2);ctx.fillStyle='#f44';ctx.fill()}
  }
}
function settingsMsg(text,ok){const el=document.getElementById('settings-msg');if(!el)return;el.textContent=text;el.style.color=ok?'#2ecc71':'#e74c3c'}
async function changeUsername(){
  const nw=document.getElementById('new-username').value.trim();
  const pw=document.getElementById('username-pw').value;
  if(!nw||!pw)return settingsMsg('请输入新用户名和密码',false);
  try{const r=await apiFetch('/api/change-username',{method:'POST',body:JSON.stringify({newUsername:nw,password:pw})});
  if(r.error)return settingsMsg(r.error,false);
  currentUser=r.username;localStorage.setItem('gomoku_user',currentUser);
  document.getElementById('nav-username').textContent=currentUser;
  settingsMsg('用户名修改成功',true);loadProfile(currentUser);
  }catch(e){settingsMsg(e.message,false)}
}
async function changePassword(){
  const op=document.getElementById('old-pw').value;
  const np=document.getElementById('new-pw').value;
  const np2=document.getElementById('new-pw2').value;
  if(!op||!np||!np2)return settingsMsg('请输入所有字段',false);
  if(np!==np2)return settingsMsg('两次输入的新密码不一致',false);
  try{const r=await apiFetch('/api/change-password',{method:'POST',body:JSON.stringify({oldPassword:op,newPassword:np})});
  if(r.error)return settingsMsg(r.error,false);
  settingsMsg('密码修改成功',true);
  document.getElementById('old-pw').value='';document.getElementById('new-pw').value='';document.getElementById('new-pw2').value='';
  }catch(e){settingsMsg(e.message,false)}
}
// ---- 绑定 / 换绑邮箱（bind 场景同样走 Turnstile） ----
async function sendBindCode(){
  const email=document.getElementById('bind-email').value.trim();
  const d=await sendCodeFlow('bind',email,document.getElementById('bind-send-btn'),'bind');
  settingsMsg(d.error||'验证码已发送，请查收',!d.error);
}
async function bindEmail(){
  const email=document.getElementById('bind-email').value.trim();
  const code=document.getElementById('bind-code').value.trim();
  if(!email||!code)return settingsMsg('请输入邮箱和验证码',false);
  try{const r=await apiFetch('/api/bind-email',{method:'POST',body:JSON.stringify({email,code})});
  settingsMsg(r.error||'绑定成功',!r.error);
  if(!r.error){document.getElementById('bind-email').value='';document.getElementById('bind-code').value='';loadProfile(currentUser);}
  }catch(e){settingsMsg(e.message,false)}
}
// ---- 无密码模式：开/关均需邮箱验证码，关闭时必须重设密码 ----
async function sendPasswordlessCode(){
  try{
    const me=await apiFetch('/api/me');
    if(!me||!me.email)return settingsMsg('请先绑定邮箱',false);
    const d=await sendCodeFlow('passwordless',me.email,document.getElementById('pl-send-btn'),'pl');
    settingsMsg(d.error||'验证码已发送，请查收',!d.error);
  }catch(e){settingsMsg(e.message,false)}
}
async function togglePasswordless(){
  try{
    const me=await apiFetch('/api/me');
    if(!me||!me.email)return settingsMsg('请先绑定邮箱',false);
    const enable=!me.passwordless;
    const code=(document.getElementById('pl-code').value||'').trim();
    if(!code)return settingsMsg('请输入邮箱验证码',false);
    const body={enable,code};
    if(enable){
      if(!confirm('开启无密码模式？开启后将禁用密码登录，仅可用邮箱+验证码登录。'))return;
    }else{
      const np=(document.getElementById('pl-new-pw')||{}).value||'';
      if(!np||np.length<4)return settingsMsg('关闭时需设置新密码（至少4位）',false);
      if(!confirm('关闭无密码模式？将改用刚设置的新密码登录。'))return;
      body.newPassword=np;
    }
    const r=await apiFetch('/api/toggle-passwordless',{method:'POST',body:JSON.stringify(body)});
    settingsMsg(r.error||(enable?'无密码模式已开启，密码登录已禁用':'无密码模式已关闭，新密码已生效'),!r.error);
    if(!r.error)loadProfile(currentUser);
  }catch(e){settingsMsg(e.message,false)}
}
// ---- Passkey（WebAuthn）管理 ----
async function addPasskey(){
  if(!(window.PublicKeyCredential&&navigator.credentials&&navigator.credentials.create))return settingsMsg('当前浏览器不支持 Passkey',false);
  const label=prompt('给这个 Passkey 起个名字（如：我的手机）');
  if(label===null)return;
  try{
    const opts=await apiFetch('/api/passkey/register/options',{method:'POST',body:'{}'});
    let publicKey;
    if(PublicKeyCredential.parseCreationOptionsFromJSON){
      publicKey=PublicKeyCredential.parseCreationOptionsFromJSON(opts);
    }else{
      publicKey={...opts,challenge:b64urlToBuf(opts.challenge),
        user:{...opts.user,id:b64urlToBuf(opts.user.id)},
        excludeCredentials:(opts.excludeCredentials||[]).map(c=>({...c,id:b64urlToBuf(c.id)}))};
    }
    const cred=await navigator.credentials.create({publicKey});
    if(!cred)return settingsMsg('未创建 Passkey',false);
    const response={
      id:cred.id,rawId:bufToB64url(cred.rawId),type:cred.type,
      clientExtensionResults:cred.getClientExtensionResults(),
      response:{
        clientDataJSON:bufToB64url(cred.response.clientDataJSON),
        attestationObject:bufToB64url(cred.response.attestationObject),
        transports:cred.response.getTransports?cred.response.getTransports():undefined,
      },
    };
    const r=await apiFetch('/api/passkey/register/verify',{method:'POST',body:JSON.stringify({response,label:label||'Passkey'})});
    settingsMsg(r.error||'Passkey 添加成功',!r.error);
    if(!r.error)loadProfile(currentUser);
  }catch(e){settingsMsg((e&&e.name==='NotAllowedError')?'已取消或超时':(e.message||'添加失败'),false)}
}
async function deletePasskey(credentialId){
  if(!confirm('删除这个 Passkey？'))return;
  try{
    const r=await apiFetch('/api/passkey/delete',{method:'POST',body:JSON.stringify({credentialId})});
    settingsMsg(r.error||'已删除',!r.error);
    if(!r.error)loadProfile(currentUser);
  }catch(e){settingsMsg(e.message,false)}
}
// ---- 两步验证设置（验证器 App / 邮箱 / Passkey，可多选） ----
async function tfaSetup(){
  try{
    const r=await apiFetch('/api/2fa/totp/setup',{method:'POST',body:'{}'});
    if(r.error)return settingsMsg(r.error,false);
    const box=document.getElementById('tfa-totp-setup');
    box.style.display='block';
    const img=document.getElementById('tfa-qr');
    if(r.qr){img.src=r.qr;img.style.display='inline-block';}else{img.style.display='none';}
    document.getElementById('tfa-secret').textContent=r.secret;
    document.getElementById('tfa-setup-code').value='';
    settingsMsg('用验证器 App 扫码或手动输密钥，再输入6位码确认',true);
  }catch(e){settingsMsg(e.message,false)}
}
async function tfaVerifyTotp(){
  const pw=(document.getElementById('tfa-pw')||{}).value||'';
  const code=(document.getElementById('tfa-setup-code')||{}).value||'';
  if(!pw)return settingsMsg('请输入当前密码',false);
  if(!code)return settingsMsg('请输入 App 显示的6位数字',false);
  try{
    const r=await apiFetch('/api/2fa/totp/verify',{method:'POST',body:JSON.stringify({code,password:pw})});
    settingsMsg(r.error||'验证器 App 已开启',!r.error);
    if(!r.error)loadProfile(currentUser);
  }catch(e){settingsMsg(e.message,false)}
}
async function tfaToggle(method,enable){
  const pw=(document.getElementById('tfa-pw')||{}).value||'';
  if(!pw)return settingsMsg('请输入当前密码',false);
  const names={totp:'验证器 App',email:'邮箱验证码',passkey:'Passkey'};
  if(!(confirm((enable?'开启':'关闭')+'「'+names[method]+'」作为两步验证方式？')))return;
  try{
    const r=await apiFetch('/api/2fa/method',{method:'POST',body:JSON.stringify({method,enable,password:pw})});
    settingsMsg(r.error||(enable?'已开启':'已关闭'),!r.error);
    if(!r.error)loadProfile(currentUser);
  }catch(e){settingsMsg(e.message,false)}
}
// ---- OAuth 第三方账号绑定/解绑 ----
async function oauthBind(provider){
  try{
    const r=await apiFetch('/api/oauth/bind-ticket',{method:'POST',body:'{}'});
    if(r.error)return settingsMsg(r.error,false);
    // 整页跳转授权（带不上 Authorization 头，用一次性票据识别身份）
    location.href='/api/oauth/'+provider+'/start?mode=bind&bt='+encodeURIComponent(r.ticket)+'&ret='+encodeURIComponent('/profile');
  }catch(e){settingsMsg(e.message,false)}
}
async function oauthUnbind(provider){
  const pw=(document.getElementById('oa-pw')||{}).value||'';
  if(!pw)return settingsMsg('请输入当前密码',false);
  const names={github:'GitHub',qq:'QQ'};
  if(!confirm('解绑 '+names[provider]+'？'))return;
  try{
    const r=await apiFetch('/api/oauth/unbind',{method:'POST',body:JSON.stringify({provider,password:pw})});
    settingsMsg(r.error||'已解绑',!r.error);
    if(!r.error)loadProfile(currentUser);
  }catch(e){settingsMsg(e.message,false)}
}
async function deleteAccount(){
  if(!confirm('确定要注销账号吗？此操作不可撤销'))return;
  const pw=prompt('请输入密码确认注销：');if(!pw)return;
  try{const r=await apiFetch('/api/delete-account',{method:'POST',body:JSON.stringify({password:pw})});
  if(r.error)return alert(r.error);
  alert('账号已注销');token='';currentUser='';localStorage.removeItem('gomoku_token');localStorage.removeItem('gomoku_user');showView('auth');
  }catch(e){alert(e.message)}
}
async function appealReport(reportId){
  const reason=prompt('请填写申诉理由：');
  if(!reason)return;
  try{await apiFetch('/api/appeal',{method:'POST',body:JSON.stringify({reportId,reason})});alert('申诉已提交')}catch(e){alert(e.message)}
}
const LB_GAME_NAMES={gomoku:'五子棋',go:'围棋',chess:'中国象棋',intl_chess:'国际象棋'};
const LB_GAMES=['gomoku','go','chess','intl_chess'];
let lbCurrentGame='gomoku';
function toggleLbSelect(){
  const el=document.getElementById('lb-game-select');
  if(el)el.classList.toggle('open');
}
function moveLbIndicator(index){
  if(index<0)index=0;
  const indicator=document.getElementById('lb-slider-indicator');
  if(!indicator)return;
  const width=100/LB_GAMES.length;
  indicator.style.left=`calc(${index*width}% + 4px)`;
  indicator.style.width=`calc(${width}% - 6px)`;
}
function selectLbGame(game){
  if(!LB_GAMES.includes(game))return;
  lbCurrentGame=game;
  const idx=LB_GAMES.indexOf(game);
  const el=document.getElementById('lb-game-select');
  if(el)el.classList.remove('open');
  const items=document.querySelectorAll('#lb-slider .lb-slider-item');
  items.forEach((b,i)=>b.classList.toggle('selected',i===idx));
  moveLbIndicator(idx);
  const nameEl=document.getElementById('lb-current-name');
  if(nameEl)nameEl.textContent=LB_GAME_NAMES[game]||game;
  loadLeaderboard();
}
// 滑块拖拽（与大厅棋类滑块一致）
function initLbSlider(){
  const slider=document.getElementById('lb-slider');
  if(!slider)return;
  const items=slider.querySelectorAll('.lb-slider-item');
  const indicator=document.getElementById('lb-slider-indicator');
  moveLbIndicator(0);
  let dragging=false,startX=0,startIndex=0,moved=false;
  slider.addEventListener('pointerdown',e=>{
    dragging=true;moved=false;startX=e.clientX;
    startIndex=LB_GAMES.indexOf(lbCurrentGame);
    try{slider.setPointerCapture(e.pointerId)}catch(_){}
    indicator.style.transition='none';
    items.forEach(b=>b.classList.add('dragging'));
  });
  slider.addEventListener('pointermove',e=>{
    if(!dragging)return;
    const dx=e.clientX-startX;
    if(Math.abs(dx)>4)moved=true;
    const w=slider.offsetWidth,itemW=w/LB_GAMES.length;
    const offset=Math.max(0,Math.min(w-itemW,startIndex*itemW+dx));
    indicator.style.left=(offset+4)+'px';
  });
  slider.addEventListener('pointerup',e=>{
    if(!dragging)return;
    dragging=false;
    indicator.style.transition='left .3s cubic-bezier(.4,0,.2,1),background .3s';
    items.forEach(b=>b.classList.remove('dragging'));
    const w=slider.offsetWidth,itemW=w/LB_GAMES.length;
    let targetIndex;
    if(moved){
      targetIndex=Math.round((startIndex*itemW+(e.clientX-startX))/itemW);
    }else{
      const rect=slider.getBoundingClientRect();
      targetIndex=Math.floor((e.clientX-rect.left)/(rect.width/LB_GAMES.length));
    }
    targetIndex=Math.max(0,Math.min(LB_GAMES.length-1,targetIndex));
    selectLbGame(LB_GAMES[targetIndex]);
  });
}
initLbSlider();

// ==================== 天梯段位体系 ====================
const RANK_TIERS = [
  { min: 2000, name: '国手', color: '#ff6b6b', icon: '👑' },
  { min: 1800, name: '大师', color: '#f0c040', icon: '🏆' },
  { min: 1600, name: '名手', color: '#b06ef7', icon: '💎' },
  { min: 1400, name: '高手', color: '#5c9ded', icon: '⭐' },
  { min: 1200, name: '棋手', color: '#2ecc71', icon: '♟' },
  { min: 1000, name: '棋士', color: '#95a5a6', icon: '🔰' },
  { min: 0,    name: '新手', color: '#7f8c8d', icon: '🌱' },
];
function getRankInfo(rating){
  rating = Number(rating) || 0;
  for(const t of RANK_TIERS){ if(rating >= t.min) return t; }
  return RANK_TIERS[RANK_TIERS.length - 1];
}
function rankBadge(rating){
  const ri = getRankInfo(rating);
  return `<span style="color:${ri.color};font-weight:bold;white-space:nowrap;">${ri.icon} ${ri.name}</span>`;
}

function loadLeaderboard(){
  const el=document.getElementById('lb-content');
  apiFetch('/api/leaderboard?game='+lbCurrentGame).then(list=>{
    if(!list.length){el.innerHTML='<div class="lb-empty">暂无数据</div>';return}
    let html='<table><thead><tr><th>排名</th><th>用户名</th><th>段位</th><th>总场</th><th>积分</th></tr></thead><tbody>';
    list.forEach((u,i)=>{
      const rank=i<3?['🥇','🥈','🥉'][i]:(i+1);
      html+=`<tr><td class="lb-rank">${rank}</td><td>${escapeHtml(u.username)}</td><td>${rankBadge(u.rating)}</td><td>${u.games}</td><td class="lb-rate">${u.rating}</td></tr>`;
    });
    html+='</tbody></table>';el.innerHTML=html;
  }).catch(()=>{el.innerHTML='<div class="lb-empty">加载失败</div>'});
}
checkLogin();
drawBoard();
