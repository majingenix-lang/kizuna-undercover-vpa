const socket=io();
const $=id=>document.getElementById(id);
let state=null,isHost=false,myId=localStorage.getItem("kuvpa_player")||null,secret=null,hostPassword="",timerTick=null;
function show(id){["closed","home","lobby","game","ended"].forEach(x=>$(x).classList.toggle("hidden",x!==id));}
function notice(msg){$("notice").textContent=msg;$("notice").classList.remove("hidden");setTimeout(()=>$("notice").classList.add("hidden"),4500);}
function send(event,data){socket.emit(event,data||{});}
socket.on("connect",()=>{
 $("status").textContent="Connecté";
 if(myId) send("rejoin",{id:myId});
 if(hostPassword) send("host-open",{password:hostPassword});
});
socket.on("disconnect",()=>$("status").textContent="Hors ligne");
socket.on("notice",x=>notice(x.message));
socket.on("host-auth",x=>{if(x.ok){isHost=true;render();notice("Tu es connecté comme maître du salon.");}});
socket.on("joined",x=>{myId=x.id;localStorage.setItem("kuvpa_player",myId);render();});
socket.on("secret",x=>{secret=x;renderSecret();});
socket.on("chat",x=>appendChat(x));
socket.on("vote-confirmed",()=>{$("voteStatus").textContent="Ton vote a été enregistré.";});
socket.on("game-over",x=>{
 $("winner").textContent=({civil:"Victoire des Civils",under:"Victoire des Undercover",white:"Victoire de Mr White",draw:"Égalité"})[x.winner]||"Fin de partie";
 $("final").innerHTML=x.players.map(p=>`<div class="player"><span>${esc(p.name)} · ${esc(p.role)}</span><b>${p.character?esc(p.character.name):"—"}</b></div>`).join("");
 show("ended");
});
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function render(){
 if(!state){show("closed");return;}
 $("status").textContent=state.open?"Salon ouvert":"Salon fermé";
 if(!state.open){show("closed");return;}
 const me=state.players.find(p=>p.id===myId);
 if(!me && !isHost){show("home");return;}
 if(state.phase==="lobby"){
  show("lobby");$("count").textContent=`${state.players.length}/10`;
  $("players").innerHTML=state.players.map((p,i)=>`<div class="player"><span>${i+1}. ${esc(p.name)}</span><span class="muted">${p.connected?"Connecté":"Déconnecté"}</span></div>`).join("");
  $("hostSettings").classList.toggle("hidden",!isHost);
  $("lobbyHint").textContent=isHost?"Tu es le maître. Configure puis lance la partie.":"En attente du lancement par le maître.";
  return;
 }
 if(state.phase==="closed"){show("closed");return;}
 if(state.phase==="ended"){
  show("ended");
  $("winner").textContent=({civil:"Victoire des Civils",under:"Victoire des Undercover",white:"Victoire de Mr White",draw:"Égalité"})[state.game?.winner]||"Partie terminée";
  return;
 }
 show("game");
 $("aliveCount").textContent=`${state.game?.alive||0} joueur(s) en jeu`;
 $("phase").textContent=({reveal:"DISTRIBUTION",word:"TOUR DE PAROLE",discussion:"DISCUSSION",vote:"VOTE"})[state.phase]||state.phase;
 $("gameTitle").textContent=({reveal:"Consulte ton identité",word:"À toi de jouer",discussion:"Discussion ouverte",vote:"Qui soupçonnes-tu ?"})[state.phase]||"Partie en cours";
 $("gameHint").textContent=state.phase==="reveal"?"Regarde ta carte secrète. Le maître lancera ensuite les tours de parole.":state.phase==="word"?"Chaque joueur dispose de 30 secondes maximum pour donner son mot.":state.phase==="discussion"?"Discutez dans le chat avant le vote.": "Vote secrètement pour le joueur que tu souhaites éliminer.";
 $("hostGameControls").classList.toggle("hidden",!isHost);
 $("beginWords").classList.toggle("hidden",!(isHost&&state.phase==="reveal"));
 $("openVote").classList.toggle("hidden",!(isHost&&(state.phase==="discussion"||state.phase==="word")));
 $("resolveVote").classList.toggle("hidden",!(isHost&&state.phase==="vote"));
 $("continue").classList.toggle("hidden",!(isHost&&state.phase==="discussion"));
 $("voteBox").classList.toggle("hidden",state.phase!=="vote");
 $("turnBox").classList.toggle("hidden",state.phase!=="word"||!me||!me.alive);
 if(state.phase==="word"){
  const turn=state.players.find(p=>p.id===state.game.turnPlayerId);
  $("turnName").textContent=turn?`Au tour de ${turn.name}`:"Tour de parole";
  $("word").disabled=!turn||turn.id!==myId;
  $("wordDone").disabled=$("word").disabled;
  startCountdown(state.game.turnEndsAt);
 }
 if(state.phase!=="word"&&timerTick){clearInterval(timerTick);timerTick=null;}
 if(state.phase==="vote") renderVoteTargets(me);
 if(state.game?.eliminated){
  const e=state.game.eliminated;
  $("elimination").classList.remove("hidden");
  $("elimination").textContent=`Dernière élimination : ${e.name} — ${e.role}${e.character?" · "+e.character.name:""}`;
 } else $("elimination").classList.add("hidden");
}
function startCountdown(endAt){
 if(timerTick)clearInterval(timerTick);
 const update=()=>{const n=Math.max(0,Math.ceil((endAt-Date.now())/1000));$("timer").textContent=String(n).padStart(2,"0");};
 update();timerTick=setInterval(update,250);
}
function renderSecret(){
 if(!secret)return;
 $("secret").classList.remove("hidden");
 $("role").textContent=({civil:"CIVIL",under:"UNDERCOVER",white:"MR WHITE"})[secret.role]||secret.role;
 $("character").textContent=secret.character?.name||"AUCUN PERSONNAGE";
 $("animeName").textContent=secret.character?.anime||"Tu dois découvrir le personnage à partir des indices.";
}
function renderVoteTargets(me){
 if(!me)return;
 const targets=state.players.filter(p=>p.alive&&p.id!==myId);
 $("voteTargets").innerHTML=targets.map(p=>`<button class="vote" data-id="${p.id}">Voter contre ${esc(p.name)}</button>`).join("");
 document.querySelectorAll(".vote").forEach(b=>b.onclick=()=>send("cast-vote",{targetId:b.dataset.id}));
 $("voteStatus").textContent=`Votes enregistrés : ${state.game.votesCast}/${state.players.filter(p=>p.alive).length}`;
}
function appendChat(x){
 const div=document.createElement("div");div.className="chatline"+(x.system?" system":"");
 div.innerHTML=x.system?esc(x.message):`<b>${esc(x.name)} :</b> ${esc(x.message)}`;
 $("chat").appendChild(div);$("chat").scrollTop=$("chat").scrollHeight;
}
socket.on("state",s=>{state=s;render();});
$("joinBtn").onclick=()=>send("join",{name:$("nickname").value});
$("hostBtn").onclick=()=>{hostPassword=$("hostPassword").value;send("host-open",{password:hostPassword});};
$("mode").onchange=()=>{$("animeWrap").classList.toggle("hidden",$("mode").value!=="single");};
$("saveSettings").onclick=()=>send("configure",{mode:$("mode").value,anime:$("anime").value,underCount:$("underCount").value,whiteCount:$("whiteCount").value});
$("start").onclick=()=>send("start-game");
$("closeRoom").onclick=()=>{if(confirm("Fermer le salon officiel pour tout le monde ?"))send("host-close");};
$("beginWords").onclick=()=>send("ready-discussion");
$("openVote").onclick=()=>send("open-vote");
$("resolveVote").onclick=()=>send("resolve-vote");
$("continue").onclick=()=>send("continue-game");
$("wordDone").onclick=()=>{send("word-done",{word:$("word").value});$("word").value="";};
function sendChat(){const v=$("chatInput").value.trim();if(v){send("chat-send",{message:v});$("chatInput").value="";}}
$("sendChat").onclick=sendChat;$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter")sendChat();});
$("backLobby").onclick=()=>{show("lobby");};
fetch("/catalogue.json").then(r=>r.ok?r.json():null).catch(()=>null).then(data=>{
 if(data){$("anime").innerHTML=data.anime.map(a=>`<option>${esc(a)}</option>`).join("");}
});
