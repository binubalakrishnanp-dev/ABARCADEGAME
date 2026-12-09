// 1) Replace these two values with your Supabase project's URL and anon/public key.
const SUPABASE_URL = "https://qcjwjjfasfkiqqpdqdfo.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_YmOwYYVKl809PtWaddzlmQ_ZMS_Qlfq";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let authMode = "login";
let currentUser = null;
let currentProfile = null;
const $ = id => document.getElementById(id);
const say = (id, message) => { $(id).textContent = message; };

document.querySelectorAll("[data-auth]").forEach(btn => btn.addEventListener("click", () => {
  authMode = btn.dataset.auth;
  document.querySelectorAll("[data-auth]").forEach(b => b.classList.toggle("active", b === btn));
  $("usernameField").classList.toggle("hidden", authMode !== "signup");
  $("authSubmit").textContent = authMode === "signup" ? "Create my account" : "Enter the arcade";
  $("password").autocomplete = authMode === "signup" ? "new-password" : "current-password";
  say("authMessage", "");
}));

$("authForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  say("authMessage", "Please wait...");
  $("authSubmit").disabled = true;
  try {
    if (authMode === "signup") {
      const username = $("username").value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new Error("Username must be 3–20 characters: letters, numbers or underscores.");
      const { data: existing, error: searchError } = await db.from("profiles").select("id").eq("username", username).maybeSingle();
      if (searchError) throw searchError;
      if (existing) throw new Error("That username is already taken.");
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { username } } });
      if (error) throw error;
      if (!data.session) say("authMessage", "Account created! Check your email to confirm, then log in.");
      else await showApp(data.user);
    } else {
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await showApp(data.user);
    }
  } catch (err) { say("authMessage", err.message || "Something went wrong."); }
  finally { $("authSubmit").disabled = false; }
});

async function showApp(user) {
  currentUser = user;
  const { data: profile, error } = await db.from("profiles").select("*").eq("id", user.id).single();
  if (error) throw error;
  currentProfile = profile;
  $("authView").classList.add("hidden"); $("appView").classList.remove("hidden"); $("userBar").classList.remove("hidden");
  $("navUsername").textContent = "@" + profile.username;
  $("welcomeName").textContent = profile.username.toUpperCase();
  $("profileUsername").textContent = "@" + profile.username;
  updateCoins(profile.coins);
  await loadSocial();
  startFriendRequestPolling();
  await loadExchange();
  renderEquippedProfile();
  await loadProgress();
}
function updateCoins(n) { currentProfile.coins = n; $("navCoins").textContent=n; $("mainCoins").textContent=n; $("profileCoins").textContent=n; }
$("logoutBtn").addEventListener("click", async () => { await db.auth.signOut(); location.reload(); });

document.querySelectorAll("[data-page]").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b===btn));
  ["games","friends","leaderboard","profile","news","exchange"].forEach(p=>$(`${p}Page`).classList.toggle("hidden",p!==btn.dataset.page));
  if(btn.dataset.page==="exchange") loadExchange();
  if(btn.dataset.page==="leaderboard") loadLeaderboard();
  if(btn.dataset.page==="profile") loadProgress();
}));
$("searchBtn").addEventListener("click", searchPlayers);
$("friendSearch").addEventListener("keydown", e=>{if(e.key==="Enter")searchPlayers();});
async function searchPlayers() {
  const q=$("friendSearch").value.trim().toLowerCase();
  if(q.length<3){$("searchResults").innerHTML='<p class="muted">Enter at least 3 characters.</p>';return;}
  const {data,error}=await db.from("profiles").select("id,username").ilike("username",`%${q}%`).neq("id",currentUser.id).limit(12);
  if(error){$("searchResults").textContent=error.message;return;}
  if(!data.length){$("searchResults").innerHTML='<p class="muted">No players found.</p>';return;}
  const {data:links}=await db.from("friendships").select("requester_id,addressee_id,status");
  $("searchResults").innerHTML="";
  data.forEach(p=>{
    const relation=(links||[]).find(x=>(x.requester_id===p.id&&x.addressee_id===currentUser.id)||(x.requester_id===currentUser.id&&x.addressee_id===p.id));
    let action='<button class="primary" data-add="'+p.id+'">Add friend</button>';
    if(relation) action=`<span class="muted tiny">${relation.status==="accepted"?"Friends":"Request pending"}</span>`;
    $("searchResults").append(personRow(p.username,action));
  });
  document.querySelectorAll("[data-add]").forEach(b=>b.addEventListener("click",()=>sendRequest(b.dataset.add,b)));
}
function personRow(username,action){const d=document.createElement("div");d.className="person";const name=document.createElement("strong");name.textContent="@"+username;const a=document.createElement("div");a.className="person-actions";a.innerHTML=action;d.append(name,a);return d;}
async function sendRequest(id,button){
  button.disabled=true;
  const {error}=await db.from("friendships").insert({requester_id:currentUser.id,addressee_id:id,status:"pending"});
  if(error){alert(error.message);button.disabled=false;}else{button.textContent="Sent";}
}
async function loadSocial(){
  const {data:incoming,error}=await db.from("friendships").select("id,requester_id").eq("addressee_id",currentUser.id).eq("status","pending");
  if(error){console.error(error);return;}
  $("requestCount").textContent=incoming.length;
  $("requestsList").innerHTML="";
  for(const r of incoming){const {data:p}=await db.from("profiles").select("username").eq("id",r.requester_id).single();if(!p)continue;
    const row=personRow(p.username,`<button class="primary" data-accept="${r.id}">Accept</button><button class="ghost" data-decline="${r.id}">Decline</button>`);$("requestsList").append(row);}
  if(!incoming.length)$("requestsList").innerHTML='<p class="muted">No requests yet.</p>';
  document.querySelectorAll("[data-accept]").forEach(b=>b.addEventListener("click",()=>respond(b.dataset.accept,"accepted")));
  document.querySelectorAll("[data-decline]").forEach(b=>b.addEventListener("click",()=>respond(b.dataset.decline,"declined")));
  const {data:accepted}=await db.from("friendships").select("requester_id,addressee_id").eq("status","accepted").or(`requester_id.eq.${currentUser.id},addressee_id.eq.${currentUser.id}`);
  $("friendsList").innerHTML="";
  for(const f of accepted||[]){const id=f.requester_id===currentUser.id?f.addressee_id:f.requester_id;const {data:p}=await db.from("profiles").select("username").eq("id",id).single();if(p)$("friendsList").append(personRow(p.username,"<span class='muted tiny'>Friend</span>"));}
  if(!accepted?.length)$("friendsList").innerHTML='<p class="muted">No friends yet. Search for someone!</p>';
}
async function respond(id,status){const {error}=await db.from("friendships").update({status}).eq("id",id);if(error)alert(error.message);else{hideFriendToast();await loadSocial();}}

// Poll incoming requests so a request appears even when the recipient is on another page.
let knownIncomingRequests = null;
let friendPollTimer = null;
async function checkIncomingRequests(){
  if(!currentUser)return;
  const {data,error}=await db.from("friendships").select("id,requester_id,created_at").eq("addressee_id",currentUser.id).eq("status","pending").order("created_at",{ascending:false});
  if(error)return;
  const ids=new Set((data||[]).map(r=>r.id));
  if(knownIncomingRequests!==null){
    const fresh=(data||[]).find(r=>!knownIncomingRequests.has(r.id));
    if(fresh){const {data:p}=await db.from("profiles").select("username").eq("id",fresh.requester_id).maybeSingle();if(p)showFriendToast(fresh.id,p.username);}
  }
  knownIncomingRequests=ids;
  if(data?.length)loadSocial();
}
function showFriendToast(id,username){
  const box=$("friendToast");box.innerHTML="";
  const title=addText(box,"strong","👋 New friend request!");
  addText(box,"p",`@${username} wants to be your friend.`);
  const actions=addText(box,"div","");actions.className="toast-actions";
  const accept=addText(actions,"button","Accept");accept.className="primary";accept.onclick=()=>respond(id,"accepted");
  const decline=addText(actions,"button","Decline");decline.className="ghost";decline.onclick=()=>respond(id,"declined");
  const close=addText(actions,"button","✕");close.className="ghost toast-close";close.onclick=hideFriendToast;
  box.classList.remove("hidden");
}
function hideFriendToast(){$("friendToast")?.classList.add("hidden");}
function startFriendRequestPolling(){
  if(friendPollTimer)clearInterval(friendPollTimer);
  knownIncomingRequests=null;checkIncomingRequests();
  friendPollTimer=setInterval(checkIncomingRequests,8000);
}

// Single-player arcade games. Every title is played against the computer.
document.querySelectorAll("[data-game]").forEach(b=>b.addEventListener("click",()=>launchGame(b.dataset.game)));
$("closeGame").addEventListener("click",()=>$("gameStage").classList.add("hidden"));
function launchGame(game){
  $("gameStage").classList.remove("hidden");$("gameStage").scrollIntoView({behavior:"smooth",block:"start"});
  const content=$("gameContent");content.innerHTML="";
  if(game==="ttt")ticTacToeAI(content);
  if(game==="memory")memoryDuel(content);
  if(game==="math")mathDuel(content);
}
async function recordGameResult(game,won=false){
  const {data,error}=await db.rpc("record_game_result",{game_code:game,did_win:won});
  if(error){console.warn("Progress update unavailable:",error.message);return;}
  if(data){currentProfile={...currentProfile,...data};await loadProgress();}
}
function addText(parent,tag,text){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;}
async function claimCoins(amount){const {data,error}=await db.rpc("claim_arcade_coins",{requested_amount:amount});if(error){console.warn(error.message);return;}updateCoins(data);}
const WIN_LINES=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function boardWinner(b){for(const [a,c,d] of WIN_LINES)if(b[a]&&b[a]===b[c]&&b[a]===b[d])return b[a];return b.every(Boolean)?"draw":null;}
function minimax(board,isAI){const w=boardWinner(board);if(w==="O")return 10;if(w==="X")return -10;if(w==="draw")return 0;let best=isAI?-Infinity:Infinity;for(let i=0;i<9;i++)if(!board[i]){board[i]=isAI?"O":"X";const score=minimax(board,!isAI);board[i]="";best=isAI?Math.max(best,score):Math.min(best,score);}return best;}
async function finishArcadeGame(code,won,status){status.textContent=won?"🏆 You beat the AI! +20 XP":"Round finished — good effort!";await recordGameResult(code,won);if(won)await claimCoins(5);}
function ticTacToeAI(root){
  $("gameTitle").textContent="Tic-Tac-Toe vs AI";addText(root,"p","You're X. The computer is O. The AI will block and look for winning moves.");
  let board=Array(9).fill(""),done=false;const status=addText(root,"p","Your turn — choose a square.");
  const grid=document.createElement("div");grid.className="ai-board";root.append(grid);
  function render(){grid.innerHTML="";board.forEach((v,i)=>{const b=addText(grid,"button",v||"·");b.className="ai-cell";b.disabled=!!v||done;b.onclick=()=>{if(done||board[i])return;board[i]="X";let w=boardWinner(board);if(w){end(w);return;}status.textContent="Computer is thinking…";const moves=[];for(let j=0;j<9;j++)if(!board[j]){board[j]="O";moves.push({i:j,s:minimax(board,false)});board[j]="";}moves.sort((a,b)=>b.s-a.s);const choice=moves[0]?.i;if(choice!==undefined)board[choice]="O";w=boardWinner(board);if(w)end(w);else{status.textContent="Your turn — choose a square.";render();}};grid.append(b);});}
  function end(w){done=true;status.textContent=w==="X"?"You win!":w==="O"?"The AI wins this round.":"It's a draw.";render();finishArcadeGame("ttt",w==="X",status);}
  const reset=addText(root,"button","New round");reset.className="primary";reset.onclick=()=>{board=Array(9).fill("");done=false;status.textContent="Your turn — choose a square.";render();};render();
}
function memoryDuel(root){
  $("gameTitle").textContent="Memory Duel vs AI";addText(root,"p","Find matching pairs. The AI takes a turn after every miss. Most pairs wins.");
  const symbols=["🚀","🎮","👾","💎","⚡","🪐"];let deck=[...symbols,...symbols].sort(()=>Math.random()-.5),revealed=[],matched=new Set(),player=0,ai=0,turns=0,locked=false,done=false;
  const score=addText(root,"h3","You: 0 pairs · AI: 0 pairs");const status=addText(root,"p","Your turn — find a pair.");const grid=document.createElement("div");grid.className="memory-grid";root.append(grid);
  function draw(){grid.innerHTML="";deck.forEach((v,i)=>{const b=addText(grid,"button",matched.has(i)||revealed.includes(i)?v:"?");b.className="memory-card";b.disabled=matched.has(i)||revealed.includes(i)||locked||done; b.onclick=()=>pick(i);grid.append(b);});score.textContent=`You: ${player} pairs · AI: ${ai} pairs`; }
  function checkDone(){if(matched.size===deck.length){done=true;const won=player>ai;status.textContent=player===ai?"It's a draw!":won?"You beat the AI memory champion!":"The AI found more pairs this time.";recordGameResult("memory",won);if(won)claimCoins(5);return true;}return false;}
  function pick(i){if(locked||done||matched.has(i)||revealed.includes(i))return;revealed.push(i);draw();if(revealed.length===2){turns++;locked=true;setTimeout(()=>{const [a,b]=revealed;if(deck[a]===deck[b]){matched.add(a);matched.add(b);player++;revealed=[];locked=false;status.textContent="Match! You get another turn.";draw();if(!checkDone()){} }else{revealed=[];draw();status.textContent="AI turn…";setTimeout(aiTurn,650);}},550);}}
  function aiTurn(){if(done)return;const available=deck.map((_,i)=>i).filter(i=>!matched.has(i));if(available.length<2)return;let a=available[Math.floor(Math.random()*available.length)],b=available.find(i=>i!==a&&deck[i]===deck[a]);if(b===undefined)b=available.find(i=>i!==a);revealed=[a,b];draw();setTimeout(()=>{if(deck[a]===deck[b]){matched.add(a);matched.add(b);ai++;}revealed=[];locked=false;status.textContent="Your turn — find a pair.";draw();checkDone();},800);}
  const restart=addText(root,"button","Restart duel");restart.className="primary";restart.onclick=()=>{deck=[...symbols,...symbols].sort(()=>Math.random()-.5);revealed=[];matched=new Set();player=0;ai=0;turns=0;locked=false;done=false;status.textContent="Your turn — find a pair.";draw();};draw();
}
function mathDuel(root){
  $("gameTitle").textContent="Math Duel vs AI";addText(root,"p","Solve as many as you can in 30 seconds. The AI rival scores at a steady pace — beat its score!");
  let player=0,ai=0,left=30,active=false,timer=null;const score=addText(root,"h3","You: 0 · AI: 0");const clock=addText(root,"p","30 seconds");const question=addText(root,"h2","Press start when ready.");const input=document.createElement("input");input.type="number";input.placeholder="Your answer";input.className="math-answer";input.disabled=true;root.append(input);const feedback=addText(root,"p","");const submit=addText(root,"button","Start duel");submit.className="primary";
  let answer=0;function next(){const a=2+Math.floor(Math.random()*18),b=2+Math.floor(Math.random()*12),op=Math.random()<.5?"+":"×";answer=op==="+"?a+b:a*b;question.textContent=`${a} ${op} ${b} = ?`;input.value="";input.focus();}
  function finish(){active=false;clearInterval(timer);input.disabled=true;submit.textContent="Play again";const won=player>ai;feedback.textContent=player===ai?"Draw!":won?"You beat the AI!":"The AI won this round — try again.";recordGameResult("math",won);if(won)claimCoins(5);}
  function begin(){player=0;ai=0;left=30;active=true;input.disabled=false;submit.textContent="Submit answer";feedback.textContent="Go!";next();timer=setInterval(()=>{left--;if(left%3===0)ai++;clock.textContent=`${left} seconds left`;score.textContent=`You: ${player} · AI: ${ai}`;if(left<=0)finish();},1000);}
  function send(){if(!active){begin();return;}if(input.value.trim()==="")return;if(Number(input.value)===answer){player++;feedback.textContent="Correct! +1 point.";}else feedback.textContent=`Not quite — answer was ${answer}.`;score.textContent=`You: ${player} · AI: ${ai}`;next();}
  submit.onclick=send;input.addEventListener("keydown",e=>{if(e.key==="Enter")send();});
}
(async()=>{
  if(SUPABASE_URL.startsWith("YOUR_")){say("authMessage","Setup needed: add your Supabase URL and anon key in app.js.");return;}
  const {data:{session}}=await db.auth.getSession();
  if(session)try{await showApp(session.user);}catch(e){console.error(e);say("authMessage","Could not load your profile: "+e.message);}
})();


// AB EXCHANGE — catalogue is public; purchases and equipment are verified by Supabase RPCs.
const EXCHANGE_ITEMS = [
  {id:"avatar_comet",type:"avatar",name:"Comet",icon:"☄️",price:40,description:"A cosmic player icon."},
  {id:"avatar_ghost",type:"avatar",name:"Ghost",icon:"👻",price:60,description:"A mysterious arcade look."},
  {id:"avatar_dragon",type:"avatar",name:"Dragon",icon:"🐉",price:100,description:"Bring legendary energy."},
  {id:"theme_neon",type:"theme",name:"Neon Grid",icon:"▦",price:80,description:"A bright neon profile frame."},
  {id:"theme_sunset",type:"theme",name:"Sunset Pulse",icon:"🌅",price:100,description:"Warm sunset colours."},
  {id:"theme_ice",type:"theme",name:"Arctic Glow",icon:"❄️",price:120,description:"A cool icy profile look."},
  {id:"badge_pro",type:"badge",name:"Arcade Pro",icon:"✦",price:75,description:"Show off your arcade style."},
  {id:"badge_champion",type:"badge",name:"Champion",icon:"🏆",price:125,description:"A champion-style badge."},
  {id:"badge_vip",type:"badge",name:"VIP Player",icon:"💎",price:180,description:"A premium player badge."}
];
let exchangeInventory = [];

async function loadExchange(){
  if(!currentUser) return;
  $("exchangeCoins").textContent = currentProfile.coins;
  const {data,error} = await db.from("player_inventory").select("item_id").eq("user_id",currentUser.id);
  if(error){
    $("shopMessage").textContent = "AB EXCHANGE needs its database update. Run the new SQL section from supabase.sql first.";
    exchangeInventory = [];
  } else {
    exchangeInventory = (data||[]).map(row=>row.item_id);
    $("shopMessage").textContent = "";
  }
  renderShopItems();
}
function renderShopItems(){
  const targets = {avatar:$("avatarItems"),theme:$("themeItems"),badge:$("badgeItems")};
  Object.values(targets).forEach(el=>el.innerHTML="");
  EXCHANGE_ITEMS.forEach(item=>{
    const owned = exchangeInventory.includes(item.id);
    const equipped = currentProfile["equipped_"+item.type]===item.id;
    const card=document.createElement("article");
    card.className="shop-card "+(equipped?"is-equipped":"");
    const art=document.createElement("div");art.className="shop-art "+item.type+"-art";art.textContent=item.icon;
    const info=document.createElement("div");info.className="shop-info";
    const title=document.createElement("h3");title.textContent=item.name;
    const desc=document.createElement("p");desc.textContent=item.description;
    const price=document.createElement("div");price.className="shop-price";price.textContent="◆ "+item.price+" AB";
    const action=document.createElement("button");action.className=owned?"ghost shop-action":"primary shop-action";
    action.textContent=equipped?"Equipped":owned?"Equip": "Buy · "+item.price+" AB";
    action.disabled=equipped;
    action.addEventListener("click",()=>owned?equipExchangeItem(item):purchaseExchangeItem(item,action));
    info.append(title,desc,price,action);card.append(art,info);targets[item.type].append(card);
  });
}
async function purchaseExchangeItem(item,button){
  button.disabled=true;
  $("shopMessage").textContent="Processing purchase...";
  const {data,error}=await db.rpc("purchase_exchange_item",{requested_item:item.id});
  if(error){
    $("shopMessage").textContent=error.message.includes("Not enough")?"You need more AB Coins for this item.":error.message;
    button.disabled=false;return;
  }
  currentProfile.coins=data;
  updateCoins(data);
  $("exchangeCoins").textContent=data;
  $("shopMessage").textContent=item.name+" unlocked! Equip it whenever you're ready.";
  await loadExchange();
}
async function equipExchangeItem(item){
  $("shopMessage").textContent="Updating your profile...";
  const {data,error}=await db.rpc("equip_exchange_item",{requested_item:item.id});
  if(error){$("shopMessage").textContent=error.message;return;}
  currentProfile=data;
  renderEquippedProfile();
  renderShopItems();
  $("shopMessage").textContent=item.name+" equipped!";
}
function renderEquippedProfile(){
  if(!currentProfile) return;
  const avatar=EXCHANGE_ITEMS.find(x=>x.id===currentProfile.equipped_avatar);
  const theme=EXCHANGE_ITEMS.find(x=>x.id===currentProfile.equipped_theme);
  const badge=EXCHANGE_ITEMS.find(x=>x.id===currentProfile.equipped_badge);
  $("profileAvatar").textContent=avatar?avatar.icon:"AB";
  $("profileCard").className="panel profile-panel "+(theme?"profile-theme-"+theme.id.replace("theme_",""):"");
  $("profileBadge").textContent=badge?badge.icon+" "+badge.name:"";
  $("profileBadge").classList.toggle("hidden",!badge);
}


// PLAYER PROGRESSION: levels, stats, achievements and accepted-friends leaderboard.
function playerLevel(xp){return Math.floor(Math.sqrt(Math.max(0,xp)/100))+1;}
async function loadProgress(){
  if(!currentUser||!currentProfile)return;
  const xp=Number(currentProfile.xp||0), level=playerLevel(xp), next=level*level*100;
  $("profileLevel").textContent=level;$("profileTotalXP").textContent=xp;
  $("profileXP").textContent=`${xp-(level-1)*(level-1)*100} / ${next-(level-1)*(level-1)*100} XP to next level`;
  $("profileGames").textContent=currentProfile.games_played||0;$("profileWins").textContent=currentProfile.wins||0;
  const {data,error}=await db.from("player_achievements").select("achievement_id,unlocked_at").eq("user_id",currentUser.id);
  const defs=[ ["first_game","First Game","Play your first game","🎮"],["five_games","Getting Started","Play 5 games","⭐"],["first_win","First Victory","Win a game","🏆"],["ten_wins","On a Roll","Win 10 games","🔥"],["level_5","Rising Star","Reach level 5","🚀"] ];
  const owned=new Set((data||[]).map(a=>a.achievement_id));$("achievementList").innerHTML="";
  defs.forEach(([id,name,desc,icon])=>{const el=document.createElement("div");el.className="achievement "+(owned.has(id)?"unlocked":"locked");const b=document.createElement("b");b.textContent=icon+" "+name;const small=document.createElement("small");small.textContent=owned.has(id)?"Unlocked":desc;el.append(b,small);$("achievementList").append(el);});
  if(error)$("achievementList").prepend(Object.assign(document.createElement("p"),{className:"muted tiny",textContent:"Run the progression SQL migration to enable achievements."}));
}
async function loadLeaderboard(){
  if(!currentUser)return;const target=$("leaderboardList");target.innerHTML="<p class='muted'>Loading...</p>";
  const {data:links,error}=await db.from("friendships").select("requester_id,addressee_id").eq("status","accepted").or(`requester_id.eq.${currentUser.id},addressee_id.eq.${currentUser.id}`);
  if(error){target.textContent=error.message;return;}
  const ids=[currentUser.id,...(links||[]).map(f=>f.requester_id===currentUser.id?f.addressee_id:f.requester_id)];
  const {data:players,error:profileError}=await db.from("profiles").select("id,username,xp,games_played,wins,equipped_badge").in("id",ids);
  if(profileError){target.textContent=profileError.message;return;}
  players.sort((a,b)=>(b.xp||0)-(a.xp||0));target.innerHTML="";
  players.forEach((p,i)=>{const row=document.createElement("div");row.className="leader-row";const rank=document.createElement("strong");rank.textContent=["🥇","🥈","🥉"][i]||`#${i+1}`;const name=document.createElement("b");name.textContent="@"+p.username+(p.id===currentUser.id?" (you)":"");const stats=document.createElement("span");stats.className="muted tiny";stats.textContent=`Level ${playerLevel(p.xp||0)} · ${p.xp||0} XP · ${p.wins||0} wins`;row.append(rank,name,stats);target.append(row);});
  if(!players.length)target.innerHTML="<p class='muted'>Add friends to start your leaderboard.</p>";
}
$("refreshLeaderboard")?.addEventListener("click",loadLeaderboard);
