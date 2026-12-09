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
  await loadExchange();
  renderEquippedProfile();
  await loadProgress();
}
function updateCoins(n) { currentProfile.coins = n; $("navCoins").textContent=n; $("mainCoins").textContent=n; $("profileCoins").textContent=n; }
$("logoutBtn").addEventListener("click", async () => { await db.auth.signOut(); location.reload(); });

document.querySelectorAll("[data-page]").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b===btn));
  ["games","friends","leaderboard","profile","exchange"].forEach(p=>$(`${p}Page`).classList.toggle("hidden",p!==btn.dataset.page));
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
async function respond(id,status){const {error}=await db.from("friendships").update({status}).eq("id",id);if(error)alert(error.message);else await loadSocial();}

// Games
document.querySelectorAll("[data-game]").forEach(b=>b.addEventListener("click",()=>launchGame(b.dataset.game)));
$("closeGame").addEventListener("click",()=>$("gameStage").classList.add("hidden"));
function launchGame(game){
  $("gameStage").classList.remove("hidden");$("gameStage").scrollIntoView({behavior:"smooth",block:"start"});
  const content=$("gameContent");content.innerHTML="";
  if(game==="reaction") reactionGame(content);
  if(game==="clicker") clickerGame(content);
  if(game==="ttt") ticTacToe(content);
}
async function recordGameResult(game, won=false){
  const {data,error}=await db.rpc("record_game_result",{game_code:game,did_win:won});
  if(error){console.warn("Progress update unavailable:",error.message);return;}
  if(data){currentProfile={...currentProfile,...data};await loadProgress();}
}
function addText(parent,tag,text){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;}
async function claimCoins(amount){
  const {data,error}=await db.rpc("claim_arcade_coins",{requested_amount:amount});
  if(error){alert("Coin reward unavailable: "+error.message);return;}
  updateCoins(data);
}
function reactionGame(root){
  $("gameTitle").textContent="Reaction Rush";
  addText(root,"p","Wait for the panel to turn green, then click as quickly as you can.");
  const b=addText(root,"button","Start round");b.className="primary big-action";
  const result=addText(root,"p","Your best reaction starts here.");let started=0,timer=null,ready=false;
  b.onclick=()=>{clearTimeout(timer);ready=false;b.disabled=true;b.textContent="Wait...";b.style.background="#a34b73";
    timer=setTimeout(()=>{ready=true;started=performance.now();b.disabled=false;b.textContent="CLICK NOW!";b.style.background="#168b64";},1200+Math.random()*2800);};
  b.addEventListener("click",async()=>{if(ready){const ms=Math.round(performance.now()-started);ready=false;b.disabled=false;b.textContent="Try again";b.style.background="";result.textContent=`Your reaction: ${ms} ms`;await recordGameResult("reaction",ms<600);if(ms<600)await claimCoins(5);}else if(b.textContent==="Wait..."){clearTimeout(timer);b.disabled=false;b.textContent="Too early — try again";result.textContent="Wait until it turns green!";}});
}
function clickerGame(root){
  $("gameTitle").textContent="Coin Clicker";
  addText(root,"p","Click the orb 20 times. Complete the round to earn a small coin reward.");
  let n=0;const score=addText(root,"h2","0 / 20");const b=addText(root,"button","✦");b.className="primary big-action";
  b.onclick=async()=>{if(n>=20)return;n++;score.textContent=`${n} / 20`;if(n===20){b.disabled=true;b.textContent="Round complete!";await recordGameResult("clicker",true);await claimCoins(5);}};
}
function ticTacToe(root){
  $("gameTitle").textContent="Tic-Tac-Toe";
  let board=Array(9).fill(""),turn="X",done=false;const status=addText(root,"p","Player X's turn");
  const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:repeat(3,75px);gap:7px;justify-content:center;margin:20px auto";root.append(grid);
  const cells=[];
  function winner(){for(const [a,b,c] of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]])if(board[a]&&board[a]===board[b]&&board[a]===board[c])return board[a];return board.every(Boolean)?"draw":null;}
  function render(){grid.innerHTML="";board.forEach((v,i)=>{const b=addText(grid,"button",v||" ");b.className="ghost";b.style.cssText="height:75px;font-size:25px";b.onclick=()=>{if(done||board[i])return;board[i]=turn;const w=winner();if(w){done=true;status.textContent=w==="draw"?"It's a draw!":`Player ${w} wins!`;if(w!=="draw"){recordGameResult("ttt",true);claimCoins(2);}else{recordGameResult("ttt",false);}}else{turn=turn==="X"?"O":"X";status.textContent=`Player ${turn}'s turn`; }render();};});}
  const reset=addText(root,"button","Restart");reset.className="primary";reset.onclick=()=>{board=Array(9).fill("");turn="X";done=false;status.textContent="Player X's turn";render();};render();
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
