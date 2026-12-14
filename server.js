const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const HOST_PASSWORD = process.env.HOST_PASSWORD;
if (!HOST_PASSWORD) {
  console.error("ERREUR : définis HOST_PASSWORD dans les variables d'environnement.");
  process.exit(1);
}
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname,"catalogue.json"),"utf8"));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, maxHttpBufferSize: 1e5 });
app.use(express.static(path.join(__dirname,"public")));
app.get("/health", (_req,res)=>res.json({ok:true,game:"KIZUNA : Undercover VPA"}));

const room = {
  open:false, phase:"closed", players:[], game:null, hostSocket:null,
  settings:{mode:"mixed",anime:"",difficulty:"all",underCount:1,whiteCount:1}
};
const sessions = new Map();
let hostDisconnectTimer = null;
const cleanName = s => String(s||"").trim().replace(/[<>]/g,"").slice(0,18);
const safePlayer = p => ({id:p.id,name:p.name,alive:p.alive,connected:p.connected,isHost:p.isHost});
function publicState(){
  return {
    open:room.open,phase:room.phase,
    settings:room.settings,
    players:room.players.map(safePlayer),
    game:room.game ? {
      phase:room.game.phase,round:room.game.round,
      turnIndex:room.game.turnIndex,turnPlayerId:room.game.turnPlayerId,turnEndsAt:room.game.turnEndsAt,winner:room.game.winner||null,
      votesCast:room.game.votes.size,alive:room.players.filter(p=>p.alive).length,
      maxPlayers:10,chat:room.game.chat.slice(-80),
      eliminated:room.game.lastEliminated||null
    } : null
  };
}
function broadcast(){io.emit("state",publicState());}
function fail(socket,message){socket.emit("notice",{type:"error",message});}
function makeId(){return crypto.randomBytes(12).toString("hex");}
function pairPool(){
  return room.settings.mode==="mixed" ? catalog.mixed :
    catalog.single.filter(p=>p.a.anime===room.settings.anime);
}
function shuffle(a){const x=[...a];for(let i=x.length-1;i>0;i--){const j=crypto.randomInt(i+1);[x[i],x[j]]=[x[j],x[i]];}return x;}
function sendPrivateRoles(){
  for(const p of room.players){
    const s=io.sockets.sockets.get(p.socketId);
    if(s) s.emit("secret", {role:p.role,character:p.character});
  }
}
function stopTurnTimer(){
  if(room.game?.timer) clearTimeout(room.game.timer);
  if(room.game) room.game.timer=null;
}
function startTurn(){
  const g=room.game;
  if(!g) return;
  const alive=room.players.filter(p=>p.alive);
  if(!alive.length) return endGame("draw");
  if(g.turnIndex>=alive.length) {
    g.phase="discussion"; room.phase="discussion";
    g.turnPlayerId=null; g.turnEndsAt=null;
    broadcast(); return;
  }
  const p=alive[g.turnIndex];
  g.phase="word"; room.phase="word";
  g.turnPlayerId=p.id; g.turnEndsAt=Date.now()+30000;
  broadcast();
  stopTurnTimer();
  g.timer=setTimeout(()=>{
    if(!room.game || room.game.phase!=="word") return;
    const current=room.players.find(x=>x.id===g.turnPlayerId);
    if(current) addSystem(`${current.name} n'a pas donné son mot à temps.`);
    g.turnIndex++; startTurn();
  },30000);
}
function addSystem(message){
  if(!room.game) return;
  room.game.chat.push({id:makeId(),system:true,message,at:Date.now()});
  io.emit("chat",room.game.chat[room.game.chat.length-1]);
}
function endGame(winner){
  stopTurnTimer();
  room.phase="ended"; room.game.phase="ended"; room.game.winner=winner;
  addSystem(winner==="civil"?"Les Civils ont gagné !":winner==="under"?"Les Undercover ont gagné !":winner==="white"?"Mr White a gagné !":"La partie est terminée.");
  for(const p of room.players){
    const s=io.sockets.sockets.get(p.socketId);
    if(s) s.emit("game-over",{winner,players:room.players.map(x=>({name:x.name,role:x.role,character:x.character,alive:x.alive}))});
  }
  broadcast();
}
function winnerCheck(){
  const alive=room.players.filter(p=>p.alive);
  const c=alive.filter(p=>p.role==="civil").length;
  const u=alive.filter(p=>p.role==="under").length;
  const w=alive.filter(p=>p.role==="white").length;
  if(u===0&&w===0) return "civil";
  if(u>0&&u>=c&&w===0) return "under";
  if(w>0&&w>=c&&u===0) return "white";
  if(c===0) return u&&w?"draw":u?"under":w?"white":"draw";
  return null;
}
function eliminateByVote(){
  const g=room.game, alive=room.players.filter(p=>p.alive);
  const counts=new Map();
  for(const target of g.votes.values()) counts.set(target,(counts.get(target)||0)+1);
  const max=Math.max(0,...counts.values());
  const winners=[...counts.entries()].filter(([,n])=>n===max);
  if(!max || winners.length!==1){
    addSystem("Égalité ou absence de votes : aucune élimination. La discussion reprend.");
    g.votes.clear(); g.phase="discussion"; room.phase="discussion"; broadcast(); return;
  }
  const p=room.players.find(x=>x.id===winners[0][0]&&x.alive);
  if(!p){g.votes.clear();g.phase="discussion";room.phase="discussion";broadcast();return;}
  p.alive=false;
  g.lastEliminated={name:p.name,role:p.role,character:p.character};
  addSystem(`${p.name} a été éliminé. Identité : ${p.role==="civil"?"Civil":p.role==="under"?"Undercover":"Mr White"}${p.character?" · "+p.character.name+" ("+p.character.anime+")":" · aucun personnage"}.`);
  const win=winnerCheck();
  g.votes.clear();
  if(win) return endGame(win);
  g.phase="discussion";room.phase="discussion";broadcast();
}
function resetRoom(){
  stopTurnTimer();
  room.open=false;room.phase="closed";room.players=[];room.game=null;room.hostSocket=null;
  room.settings={mode:"mixed",anime:"",difficulty:"all",underCount:1,whiteCount:1};
  broadcast();
}
io.on("connection",socket=>{
  socket.emit("state",publicState());
  socket.on("host-open",({password}={})=>{
    if(password!==HOST_PASSWORD) return fail(socket,"Mot de passe maître incorrect.");
    if(hostDisconnectTimer){clearTimeout(hostDisconnectTimer);hostDisconnectTimer=null;}
    if(room.open && room.hostSocket && room.hostSocket!==socket.id) return fail(socket,"Le salon est déjà ouvert depuis une autre session maître.");
    room.open=true;room.phase="lobby";room.hostSocket=socket.id;
    sessions.set(socket.id,{host:true});
    socket.emit("host-auth",{ok:true});
    broadcast();
  });
  socket.on("host-close",()=>{
    if(!sessions.get(socket.id)?.host) return fail(socket,"Action réservée au maître du salon.");
    resetRoom();
  });
  socket.on("join",({name}={})=>{
    if(!room.open) return fail(socket,"Le salon est fermé. Reviens lorsque le maître l'aura ouvert.");
    if(room.phase!=="lobby") return fail(socket,"Une partie est déjà en cours. Le salon n'accepte plus de nouveaux joueurs.");
    if(room.players.length>=10) return fail(socket,"Le salon est complet : 10 joueurs maximum.");
    const n=cleanName(name);
    if(n.length<2) return fail(socket,"Choisis un pseudonyme d'au moins 2 caractères.");
    if(room.players.some(p=>p.name.toLowerCase()===n.toLowerCase())) return fail(socket,"Ce pseudonyme est déjà utilisé.");
    const p={id:makeId(),socketId:socket.id,name:n,alive:true,connected:true,isHost:false};
    room.players.push(p);sessions.set(socket.id,{playerId:p.id});
    socket.emit("joined",{id:p.id});broadcast();
  });
  socket.on("rejoin",({id}={})=>{
    const p=room.players.find(x=>x.id===id);
    if(!p) return fail(socket,"Session introuvable. Demande au maître de vérifier le salon.");
    p.socketId=socket.id;p.connected=true;sessions.set(socket.id,{playerId:p.id});
    socket.emit("joined",{id:p.id});
    if(room.game && p.role) socket.emit("secret",{role:p.role,character:p.character});
    broadcast();
  });
  socket.on("configure",settings=>{
    if(!sessions.get(socket.id)?.host || room.phase!=="lobby") return fail(socket,"Configuration réservée au maître avant le lancement.");
    const mode=settings?.mode==="single"?"single":"mixed";
    const anime=String(settings?.anime||"");
    const under=Math.max(1,Math.min(3,Number(settings?.underCount)||1));
    const white=Math.max(0,Math.min(3,Number(settings?.whiteCount)||0));
    room.settings={mode,anime,difficulty:"all",underCount:under,whiteCount:white};
    broadcast();
  });
  socket.on("start-game",()=>{
    if(!sessions.get(socket.id)?.host || room.phase!=="lobby") return fail(socket,"Seul le maître peut lancer la partie.");
    const n=room.players.length, u=room.settings.underCount,w=room.settings.whiteCount;
    if(n<3 || u+w>=n) return fail(socket,"Il faut au moins 3 joueurs et au moins un Civil.");
    const pool=pairPool();
    if(!pool.length) return fail(socket,"Aucune paire disponible pour cette sélection.");
    const chosen=shuffle(pool)[0],reverse=Math.random()<.5;
    const civil=reverse?chosen.b:chosen.a,under=reverse?chosen.a:chosen.b;
    const roles=shuffle([...Array(n-u-w).fill("civil"),...Array(u).fill("under"),...Array(w).fill("white")]);
    room.players=shuffle(room.players).map((p,i)=>({...p,role:roles[i],character:roles[i]==="civil"?civil:roles[i]==="under"?under:null,alive:true}));
    room.game={phase:"reveal",round:1,turnIndex:0,turnPlayerId:null,turnEndsAt:null,votes:new Map(),chat:[],timer:null,lastEliminated:null};
    room.phase="reveal";sendPrivateRoles();addSystem("La partie commence. Consultez votre identité secrètement.");
    broadcast();
  });
  socket.on("ready-discussion",()=>{
    if(!sessions.get(socket.id)?.host || room.phase!=="reveal") return fail(socket,"Le maître doit démarrer la phase de parole.");
    room.game.turnIndex=0;startTurn();
  });
  socket.on("word-done",({word}={})=>{
    const p=room.players.find(x=>x.id===sessions.get(socket.id)?.playerId);
    const g=room.game;
    if(!p||!p.alive||!g||g.phase!=="word"||g.turnPlayerId!==p.id) return fail(socket,"Ce n'est pas ton tour.");
    const val=String(word||"").trim().slice(0,90);
    if(!val) return fail(socket,"Saisis ton mot avant de valider.");
    stopTurnTimer();addSystem(`${p.name} : ${val}`);
    g.turnIndex++;startTurn();
  });
  socket.on("chat-send",({message}={})=>{
    const p=room.players.find(x=>x.id===sessions.get(socket.id)?.playerId);
    if(!p||!p.alive||!room.game||!["word","discussion","vote"].includes(room.game.phase)) return fail(socket,"Tu ne peux pas discuter maintenant.");
    const msg=String(message||"").trim().slice(0,400);
    if(!msg) return;
    const item={id:makeId(),name:p.name,message:msg,at:Date.now()};
    room.game.chat.push(item);io.emit("chat",item);
  });
  socket.on("open-vote",()=>{
    if(!sessions.get(socket.id)?.host || !room.game || !["discussion","word"].includes(room.game.phase)) return fail(socket,"Le maître contrôle le passage au vote.");
    stopTurnTimer();room.game.phase="vote";room.phase="vote";room.game.votes.clear();broadcast();
  });
  socket.on("cast-vote",({targetId}={})=>{
    const p=room.players.find(x=>x.id===sessions.get(socket.id)?.playerId);
    const target=room.players.find(x=>x.id===targetId&&x.alive);
    if(!p||!p.alive||!target||!room.game||room.game.phase!=="vote") return fail(socket,"Vote impossible.");
    room.game.votes.set(p.id,target.id);
    socket.emit("vote-confirmed");
    broadcast();
    if(room.game.votes.size===room.players.filter(x=>x.alive).length) eliminateByVote();
  });
  socket.on("resolve-vote",()=>{
    if(!sessions.get(socket.id)?.host || room.phase!=="vote") return fail(socket,"Action réservée au maître.");
    eliminateByVote();
  });
  socket.on("continue-game",()=>{
    if(!sessions.get(socket.id)?.host || room.phase!=="discussion") return fail(socket,"Action réservée au maître.");
    room.game.turnIndex=0;startTurn();
  });
  socket.on("disconnect",()=>{
    const s=sessions.get(socket.id);sessions.delete(socket.id);
    if(s?.host){ if(room.hostSocket===socket.id) room.hostSocket=null;
      if(room.open){hostDisconnectTimer=setTimeout(()=>{if(!room.hostSocket) resetRoom();},60000);}
    }
    if(s?.playerId){
      const p=room.players.find(x=>x.id===s.playerId);
      if(p){p.connected=false;p.socketId=null;broadcast();}
    }
  });
});
server.listen(PORT,()=>console.log(`KIZUNA : Undercover VPA prêt sur le port ${PORT}`));
